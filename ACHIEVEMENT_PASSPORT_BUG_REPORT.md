# FocusFlow — Comprehensive Codebase Bug Audit

**Repository:** `/Users/munshimdatif/Downloads/Focus-flow` (`HEAD: 4953b4e`)  
**Scope:** End-to-end audit of:
1. **Part 1 — Achievement Passport** (routing, Service Worker caching, Express/Vercel API routes, projection schema, owner controls, standalone module UI)
2. **Part 2 — Study RPG + Hunter Integration, Unified Memory Migration & Server Runtime** (recent commits `b408943` and `4953b4e`)

---

## Summary by Severity (20 Verified Bugs Total)

| Severity | Part 1 (Passport) | Part 2 (RPG / Memory / Server) | Total | Primary Impact |
|---|---:|---:|---:|---|
| **Critical** | 2 | 0 | **2** | Public `/passport/:token` blank-screen crash on stale chunk or 404 on trailing punctuation |
| **High** | 3 | 3 | **6** | SW caching capability URLs, missing `publishedAt`, preview drift, stale serverless XP cache, dead-unless-opened retry queue, streak event spam |
| **Medium** | 5 | 4 | **9** | Uncaught 25 KB crash, missing `isBusy` guard, empty date UI, stale Academic badge, checkpoint double-count, `originalDate.slice` crash, skipped `localStorage` fallback |
| **Low** | 2 | 1 | **3** | Missing `referrerPolicy`, contradictory `"Sharing Off"` badge, unhydrated `/api/gamification/leaderboard` |

---

# Part 1 — Achievement Passport Bugs (#1–#12)

## Critical Bugs

### 1. No ErrorBoundary Around `/passport/:token` Lazy Route (Blank Screen on Stale Chunks)
- **File:** `src/App.tsx` (lines 1392–1402)
- **What happens:** The main app wraps lazy-loaded tabs in `<LazyChunkErrorBoundary>`, but `/passport/:token` renders `<Suspense><PublicAchievementPassportView /></Suspense>` with **no error boundary**. After a fresh Vercel deployment, if a browser loads a cached `index.html` referencing an old Vite chunk hash, the dynamic import fails and React crashes to an unhandled blank screen.
- **Fix:** Wrap `<PublicAchievementPassportView />` in `<LazyChunkErrorBoundary>` (with a reload action instead of `setCurrentTab('dashboard')`) and exclude `/passport/` from Service Worker caching (Bug #3).

### 2. Trailing Punctuation in Shared/Pasted URLs Causes Immediate 404
- **Files:** `src/App.tsx` (lines 1378–1386), `server/routes/achievementPassport.routes.ts` (lines 169–173)
- **What happens:** `extractPublicPassportToken` uses `/^\/passport\/([^/?#]+)\/?$/` and passes the raw segment directly to `/api/public/achievement-passport/:token`. When messaging apps or users append trailing punctuation (e.g. `.../ffp_dW0f9JFGhaHWSxlMga-k84OpqY2WJQngtI8UQKLEmKk.`), `isValidPassportToken` rejects the `.` character and returns `404 ("Passport unavailable")`.
- **Fix:** Trim trailing sentence punctuation (`[.,!?;:]+$`) and whitespace in `extractPublicPassportToken` (and/or normalize before fetching) while keeping strict `isValidPassportToken` validation on the server.

## High-Severity Bugs

### 3. Service Worker Caches `/passport/<token>` Navigation Responses (Stale HTML + Capability URL Leak)
- **File:** `public/sw.js` (lines 72–91)
- **What happens:** The Service Worker's `navigate` handler intercepts **every** non-`/api/` route—including `/passport/:token`—and writes the response (keyed by the full URL containing the secret token) into `focusflow-shell-v3` Cache Storage. This both:
  1. Risks serving stale `index.html` after a Vercel deploy (triggering chunk load failures on `/passport/:token`), and
  2. Persists private capability URLs in browser Cache Storage despite the server's `Cache-Control: no-store` design.
- **Fix:** Add an early bypass in `public/sw.js` right next to the `/api/` check:
  ```js
  if (url.pathname.startsWith('/passport/')) {
    return;
  }
  ```

### 4. `publishedAt` Is Never Written to Owner Metadata Doc (`GET /status` Always Omits It)
- **File:** `server/routes/achievementPassport.routes.ts` (lines 254–258, 285–291, 376)
- **What happens:** `GET /api/achievement-passport/status` reads `data?.publishedAt` from `users/{uid}/privateSettings/achievementPassport`, but `handlePublishOrRotate` only writes `{ active: true, tokenHash, updatedAt: nowIso }` to `ownerRef` (and `/update` only merges `{ updatedAt: nowIso }`). As a result, `status.publishedAt` is always `undefined`.
- **Fix:** Store `publishedAt: snapshot.publishedAt` on `ownerRef` inside both `handlePublishOrRotate` and `/update`.

### 5. Preview vs. Live Public Page Drift (`academicLevel`, `academicMilestones`, `todayVerifiedPomodoros` Missing on Public Page)
- **Files:** `src/components/gamification/PublicAchievementPassportView.tsx` vs. `src/components/gamification/AchievementPassportModuleView.tsx`
- **What happens:** `publicProjection.ts` serializes `academicLevel`, `academicMilestones`, and `todayVerifiedPomodoros`, and `AchievementPassportModuleView.tsx` renders all three under *"Exact view seen when QR is scanned"*. However, `PublicAchievementPassportView.tsx` never reads or renders any of those three fields.
- **Fix:** Render `academicLevel`, `academicMilestones`, and `todayVerifiedPomodoros` (when present on `snapshot`) inside `PublicAchievementPassportView.tsx` so the live public page matches the owner preview.

## Medium-Severity Bugs

### 6. Uncaught Render Crash in `AchievementPassportModuleView` If Snapshot Exceeds 25 KB
- **File:** `src/components/gamification/AchievementPassportModuleView.tsx` (lines 162–170)
- **What happens:** `buildPublicPassportProjection(...)` throws an `Error` if the serialized snapshot exceeds `25 * 1024` bytes. `AchievementPassportQrCard.tsx` wraps it in `try/catch`, but `AchievementPassportModuleView.tsx` calls it directly inside `useMemo` without `try/catch`, crashing the entire module view if the cap is hit.
- **Fix:** Wrap `buildPublicPassportProjection(...)` in `try/catch` and render a clean size-limit warning if it throws.

### 7. Unused `resolvePublicOrigin(req)` Call Can Cause False `400` Failures on `POST /update`
- **File:** `server/routes/achievementPassport.routes.ts` (lines 329–336)
- **What happens:** `POST /api/achievement-passport/update` calls `resolvePublicOrigin(req)` and returns `400` on untrusted host headers even though `shareOrigin` is never used in the `/update` handler (which keeps the existing token/URL).
- **Fix:** Remove the unused `resolvePublicOrigin(req)` call from the `/update` handler.

### 8. Missing `isBusy` Re-Entry Guard in `handleUpdate`
- **File:** `src/components/gamification/AchievementPassportQrCard.tsx` (lines 215–236)
- **What happens:** `handlePublish`, `handleCheckStatus`, `handleRotate`, and `handleRevoke` all begin with `if (isBusy) return;`, but `handleUpdate` does not, allowing duplicate concurrent `POST /achievement-passport/update` requests on rapid double-clicks.
- **Fix:** Add `if (isBusy || !storedShare) return;` at the top of `handleUpdate`.

### 9. Empty Date Spans / Orphaned Calendar Icon on Public Page When Historical Dates Are Omitted
- **File:** `src/components/gamification/PublicAchievementPassportView.tsx` (lines 421–423, 464–467)
- **What happens:** `unlockedAtMonth` and `occurredAtMonth` are optional in `types.ts` (for legacy items without recorded timestamps). When `undefined`, `PublicAchievementPassportView.tsx` renders an empty `<span>` on achievement cards and an orphaned `<Calendar />` icon with blank text on timeline items.
- **Fix:** Conditionally render the date badge/row only when `unlockedAtMonth` / `occurredAtMonth` is defined (or display `'Date not recorded'` consistently with the preview).

### 10. Hardcoded `resolvedMistakesCount: 0` Drops Mistake-Based Titles in Standalone Module
- **File:** `src/components/gamification/AchievementPassportModuleView.tsx` (line 86)
- **What happens:** Calls `getTitleEligibility(hunter, { resolvedMistakesCount: 0 })` instead of counting resolved mistakes from `clientDataCache.getStudyMistakes()`. Users who earned mistake-resolution titles will see them omitted from their Passport achievements.
- **Fix:** Derive `resolvedMistakesCount` from `clientDataCache.getStudyMistakes()` (still zero Firestore reads).

## Low-Severity Bugs

### 11. Missing `referrerPolicy="no-referrer"` on Public Avatar `<img>`
- **File:** `src/components/gamification/PublicAchievementPassportView.tsx` (lines 239–246)
- **What happens:** Unlike `AchievementPassportModuleView.tsx`, the public view's avatar `<img>` does not specify `referrerPolicy="no-referrer"`.
- **Fix:** Add `referrerPolicy="no-referrer"` to the avatar `<img>` tag.

### 12. Contradictory `"Sharing Off"` Status Pill After Detecting an Active Server Passport
- **File:** `src/components/gamification/AchievementPassportQrCard.tsx` (lines 310–318)
- **What happens:** When `storedShare` is `null` (new device / cleared storage) and **Check Passport Status** detects `serverStatus.active === true`, the top-right status badge still reads **`Sharing Off`** while the amber recovery banner right below says **`Active Passport detected on server`**.
- **Fix:** Display **`Active (On Server)`** in amber when `!storedShare && serverStatus?.active`.

---

# Part 2 — Study RPG + Hunter Integration, Unified Memory Migration & Server Bugs (#13–#20)

## High-Severity Bugs

### 13. Stale In-Memory Cache Causes Silent XP Rejection on Warm Serverless Instances
- **File:** `server/gamificationFirestoreStore.ts` (lines 224–261)
- **What happens:** `hydrateGamificationSourceFromFirestore` short-circuits with `return true` as soon as `db.studyTopics`, `db.tasks`, or `db.focusSessions` contains **any** record matching `id === sourceId && userId === userId`—without checking whether that cached record is actually completed or refreshing from Firestore. On a warm serverless instance holding an earlier `in_progress` / uncompleted copy of a topic, task, or focus session, `POST /api/gamification/award` skips the Firestore read and `awardAuthoritativeXP` silently rejects the award as unverified.
- **Fix:** Only skip the Firestore point lookup if the cached record already satisfies the completion condition (or overwrite the existing array entry in place when hydrating from Firestore).

### 14. Progression Retry Queue Never Auto-Flushes on App Startup or Network Reconnect
- **Files:** `src/components/gamification/GamificationHubView.tsx` (lines 628–630), `src/features/gamification/progressionDispatcher.ts` (lines 167–192)
- **What happens:** `retryPendingProgressionEvents(currentUserId)` is **only** called inside `GamificationHubView.tsx`. If a user completes a task, focus session, or study topic while offline or during a transient backend failure and stays in Tasks / Study OS / Focus without visiting the Study RPG tab, failed XP events stay stuck in `localStorage` (`ff_progression_retry_queue_v1_<uid>`) indefinitely.
- **Fix:** Call `retryPendingProgressionEvents(uid)` once on authenticated app boot in `AppContext.tsx` and register a `window.addEventListener('online', ...)` handler to flush pending retries when connectivity returns.

### 15. `STUDY_STREAK_MILESTONE` Re-Emits on Every `GamificationHubView` Load When Game Mode Tracking Is Off
- **Files:** `src/components/gamification/GamificationHubView.tsx` (lines 454–475), `src/features/gamification/progressionDispatcher.ts` (lines 140–159)
- **What happens:** `GamificationHubView.tsx` gates streak milestone emission using `hunterBeforeStreak.academic?.processedAcademicEventIds`. When Game Mode tracking is disabled (`!gmDecision.recordState`), `hunterConsumer` returns early without adding the event ID to `processedAcademicEventIds`. On every subsequent `loadProfile()`, every achieved streak milestone (3, 7, 14, 30, …) is re-emitted and dispatches `PROGRESSION_UPDATED_EVENT` repeatedly.
- **Fix:** Check **both** `isStudyRpgEventProcessed(currentUserId, streakEventId)` and (when Game Mode tracking is enabled) `processedAcademicSet.has(streakEventId)` before emitting, and use `buildStableProgressionEventId` instead of hand-building the string.

## Medium-Severity Bugs

### 16. `hunterAcademicSummary` Header Badge Goes Stale After Live Progression Updates
- **File:** `src/components/gamification/GamificationHubView.tsx` (lines 642–649)
- **What happens:** `hunterAcademicSummary` is memoized with dependencies `[currentUserId, todayStr, refreshKey, achievements.length]`. Because `achievements.length` is a fixed catalog size (`110`), when `PROGRESSION_UPDATED_EVENT` fires and `loadProfile()` updates state, the `"Hunter Acad. Lv.X (Y AXP)"` button never recomputes until a full page reload or tab switch.
- **Fix:** Increment a local `progressionVersion` counter inside the `PROGRESSION_UPDATED_EVENT` listener (or include `transactions.length` / `progress.totalXP`) in the `useMemo` dependency array.

### 17. `ImportOlderMemoriesDialog` Double-Counts Interrupted Checkpoint Records in UI
- **File:** `src/features/personal-memory/components/ImportOlderMemoriesDialog.tsx` (line 213)
- **What happens:** Line 213 computes `const totalPendingToCommit = (summary?.newRecords || 0) + pendingCheckpointCount;`. Because interrupted checkpoint items are not yet in `store.unifiedMemories`, `migrateAllLegacyRecords` already scans them from local storage and counts them in `summary.newRecords`. Adding `pendingCheckpointCount` double-counts those records in the `"New to Import"` tile and confirmation checkbox (e.g., displaying 20 when `executeChunkedMigrationWithCheckpoint` deduplicates and commits 10).
- **Fix:** Compute the deduplicated union count of `previewReport.migratedItems` and `store.migrationCheckpoint.pendingItems` (or use `Math.max(summary?.newRecords || 0, pendingCheckpointCount)` when resuming).

### 18. Runtime Crash in `UnifiedMemoryLibraryView` If Any Record Has Missing `originalDate`
- **File:** `src/features/personal-memory/components/UnifiedMemoryLibraryView.tsx` (lines 60, 75, 183, 231)
- **What happens:** Sorting on line 86 safely guards `(b.originalDate || '')`, but rendering on lines 183 and 231 calls `rec.originalDate.slice(0, 10)` directly. Any legacy or migrated record missing `createdAt`/`originalCreatedAt` throws `TypeError: Cannot read properties of undefined (reading 'slice')` and crashes the library view.
- **Fix:** Normalize `originalDate: m.createdAt || ''` / `u.originalCreatedAt || u.createdAt || ''` in `buildUnifiedDisplayRecords` and guard `(rec.originalDate || 'Unknown date').slice(0, 10)` in JSX.

### 19. `loadLegacyLessonMemoryRecords` & `loadLegacyMemoryInboxRecords` Skip `localStorage` When IndexedDB Is Initialized
- **File:** `src/features/personal-memory/engine/migrationEngine.ts` (lines 63–74, 123–134)
- **What happens:** `loadLegacyPersonalMemoryRecords` (lines 77–120) reads and merges **both** IndexedDB and `localStorage`. In contrast, `loadLegacyLessonMemoryRecords` and `loadLegacyMemoryInboxRecords` call `loadPersonalMemoryStoreRaw(uid)`, which returns immediately whenever `idbRes.ok && idbRes.store` exists—even if `idbRes.store.lessons` / `idbRes.store.inbox` are empty while legacy records still sit in `localStorage`.
- **Fix:** Merge and deduplicate by `id` across both IndexedDB and `localStorage` for `lessons` and `inbox`, matching `loadLegacyPersonalMemoryRecords`.

## Low-Severity Bugs

### 20. `GET /api/gamification/leaderboard` Never Hydrates From Firestore on Serverless
- **File:** `server/routes/gamification.routes.ts` (lines 173–190)
- **What happens:** Unlike `/gamification/profile` and `/gamification/award`, `GET /api/gamification/leaderboard` reads directly from `dbService.getRawDatabase()` without hydrating from Firestore, returning an empty leaderboard on Vercel serverless cold starts. (The main UI reads Firestore directly, so this affects API consumers of `/api/gamification/leaderboard`.)
- **Fix:** Either hydrate leaderboard profiles from Firestore or explicitly document/route it to the Firestore leaderboard collection.

---

## Verification Snapshot (After Fixes)
- **Status:** All 20 bugs resolved (#5, #8, #9, #11 were already resolved in the `IdentityRevealPanel` / `AchievementPassportQrCard` refactor and verified in code; the remaining 16 were patched directly).
- `npm run typecheck` (`tsc --noEmit`) — **PASS** (`0` errors)
- `test/achievement_passport.test.ts` + `test/study_rpg_hunter_integration.test.ts` + `test/unified_memory_migration.test.ts` + `test/hunter_integrity_acceptance.test.ts` + `test/hunter_system.test.ts` + `test/gamification_phase5.test.ts` + `test/personal_memory_os.test.ts` — **58 / 58 PASS** (`0` failed)
- `npm run build` (Vite client + `esbuild` `api/index.js`) — **PASS** (`exit 0`)
