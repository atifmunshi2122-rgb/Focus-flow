# FocusFlow — Unified RPG XP Sync Diagnostics & Safe Repair Report

## 1. Repository & Branch Status
- **Starting `HEAD`:** `95c8311ea8b8fd8b21e8406f7bcb2da9106c5b3d`
- **Repair Branch:** `fix/unified-xp-sync-diagnostics` (created directly from `95c8311`, preserving all existing modified and untracked working-tree files with zero reset/clean/stash)
- **Commit / Push / Deploy performed?** **No.**
- **`firestore.rules` or Firebase configuration modified?** **No.**
- **Production Firestore changes or XP migration executed?** **No.**

---

## 2. Part 0 — Deployed Authenticated Endpoint Status
- **Target endpoint:** `GET /api/gamification/unified-profile` (`https://focus-flow-by-atif.vercel.app/api/gamification/unified-profile`)
- **Result:** **Unavailable / not captured from this environment.** There is no authenticated Firebase session for the deployed app available here.
- **Classification:** Cannot be honestly classified as `200 + 0`, `200 + positive XP`, `401`, `503`, or `500` until captured from a signed-in browser session (DevTools → Network → `unified-profile`, redacting `Authorization` header / ID token).
- **Stop condition triggered for Part B:** Per the repair rules, **Part B (server baseline migration/repair) was NOT executed**.

---

## 3. Part A — Before vs After UI Sync Behavior

| Area | Before (`95c8311`) | After (`fix/unified-xp-sync-diagnostics`) |
|---|---|---|
| `api.getUnifiedRpgProfile()` | Caught every error and returned `null` | Propagates HTTP/auth/network errors directly with status & message |
| `api.getGamificationProfile()` | Caught every error and returned `null` | Propagates errors directly (`MyHomeView.tsx` already handles `.catch(() => null)`) |
| `GamificationHubView.tsx` | No `.catch()`, no loading/verified tracking; silently reused cached snapshot as `Server Synced` | Tracks `unifiedProfileError`, `unifiedProfileLoading`, `unifiedProfileVerified`, and retry sequence; validates `ownerUid === firebaseUser.uid` and finite `overallXp >= 0` before saving snapshot or marking verified |
| `HunterSystemView.tsx` | Passed Unified `profile.overallXp` as `authoritativeStudyXp` and cached it into `saveCachedAuthoritativeStudyXp()` | Fetches `api.getGamificationProfile()` independently (`progress.totalXP` → `studyRpgXp`), validates `profile.userId === uid`, never substitutes Unified XP for Study RPG XP, and tracks `unifiedProfileError`/`Loading`/`Verified` separately across all 3 `<UnifiedRpgOverviewPanel />` mounts |
| `unifiedRpgViewModel.ts` | No `serverSynced`, `xpSyncMismatch`, `serverXp`, `studyRpgXp`, or `serverUpdatedAt` | Exposes all 5 fields from both server and local fallback branches; requires `serverSnapshotVerified === true` for `serverSynced`; never overwrites, sums, or takes `Math.max` |
| `UnifiedRpgOverviewPanel.tsx` | Showed `Server Synced` whenever `localStorage` contained a matching snapshot | Shows exact state badges (`Server Synced`, `Checking Server`, `Stale Snapshot`, `Sync Failed`, `Local / Offline`, plus `SYNC MISMATCH`), explicit `SYNC MISMATCH` and `SYNC FAILED` / `SYNC FAILED — STALE SNAPSHOT` banners with **Retry**, disables wallet/server mutation buttons (`Complete Promotion Trial`, `Confirm Reviewed Import`, `Unlock Skill`) when a cached snapshot is unverified, and notes when the independent Study RPG baseline is unavailable |

---

## 4. Exact Mismatch Calculation & Independent Baseline Source
- **View-model parity formula (`src/features/gamification/unified/unifiedRpgViewModel.ts`):**
  ```ts
  const serverSynced =
    hasServerAuthority && params.serverSnapshotVerified === true;

  const xpSyncMismatch =
    hasServerAuthority &&
    params.authoritativeHydrated !== false &&
    hasExplicitAuthXp &&
    Math.floor(serverSnap.overallXp) !== Math.floor(params.authoritativeStudyXp!);
  ```
- **Independent Study RPG baseline sources:**
  - `GamificationHubView.tsx`: `progress.totalXP` (computed from the Hub's Study RPG profile data)
  - `HunterSystemView.tsx`: `api.getGamificationProfile()` → `progress.totalXP` (stored separately in `studyRpgXp`; never taken from `api.getUnifiedRpgProfile().overallXp`)
- **Non-mutation guarantee:** When `xpSyncMismatch` is `true`, the view model keeps `serverSnap.overallXp` as the server readout and displays both numbers plus `serverUpdatedAt`. No XP number is replaced, added, or maximized.

---

## 5. Files Changed for Part A (+ Test & Report)
- [src/lib/api.ts](file:///Users/munshimdatif/Downloads/Focus-flow/src/lib/api.ts) — `getUnifiedRpgProfile()` and `getGamificationProfile()` no longer swallow errors into `null`.
- [src/features/gamification/unified/unifiedRpgViewModel.ts](file:///Users/munshimdatif/Downloads/Focus-flow/src/features/gamification/unified/unifiedRpgViewModel.ts) — Added `serverSnapshotVerified` input and `serverSynced`, `serverXp`, `studyRpgXp`, `xpSyncMismatch`, `serverUpdatedAt` outputs.
- [src/components/gamification/UnifiedRpgOverviewPanel.tsx](file:///Users/munshimdatif/Downloads/Focus-flow/src/components/gamification/UnifiedRpgOverviewPanel.tsx) — Added `serverSnapshotVerified`, `serverProfileError`, `serverProfileLoading`, `studyRpgError`, `onRetryServerProfile`; truthful status badges; `SYNC MISMATCH` and `SYNC FAILED` / `SYNC FAILED — STALE SNAPSHOT` panels; mutation guards when unverified.
- [src/components/gamification/GamificationHubView.tsx](file:///Users/munshimdatif/Downloads/Focus-flow/src/components/gamification/GamificationHubView.tsx) — Verified hydration state, UID/finite-XP guards, retry trigger, and prop propagation.
- [src/components/gamification/HunterSystemView.tsx](file:///Users/munshimdatif/Downloads/Focus-flow/src/components/gamification/HunterSystemView.tsx) — Independent `api.getGamificationProfile()` Study RPG baseline, verified Unified hydration state, retry trigger, and prop propagation to all 3 `<UnifiedRpgOverviewPanel />` mounts (all hooks placed above the Game Mode early return).
- [test/unified_rpg_sync_diagnostics.test.ts](file:///Users/munshimdatif/Downloads/Focus-flow/test/unified_rpg_sync_diagnostics.test.ts) — Dedicated 12-test suite covering scenarios 1–15.
- [docs/unified-rpg/UNIFIED_XP_SYNC_REPAIR_REPORT.md](file:///Users/munshimdatif/Downloads/Focus-flow/docs/unified-rpg/UNIFIED_XP_SYNC_REPAIR_REPORT.md) — This report.

*(Pre-existing uncommitted UI polish fixes from the prior turn remain preserved on this branch in `src/index.css`, `src/styles/themes.css`, `Header.tsx`, `NotificationCenter.tsx`, `AmbientMixerPopover.tsx`, `CinemaZenOverlay.tsx`, `PomodoroTimer.tsx`, `FocusWellbeingMonitor.tsx`, `UnifiedDashboard.tsx`, `GamificationHUD.tsx`, `AchievementCard.tsx`, `SystemQuestsSection.tsx`, `AchievementPassportModuleView.tsx`, `HunterRankShowcase.tsx`, `GameModeToggle.tsx`, `FloatingMiniChat.tsx`, and `test/hunter_rank_artwork.test.ts`.)*

---

## 6. Verification Results

| Check | Result | Evidence |
|---|---|---|
| `npm run typecheck` | **PASS** | `tsc --noEmit` exit `0` |
| Full `npm test` (repo-wide, prior to fixing new test shim) | **1,421 pass, 0 existing failures, 43 emulator-skipped** | All 7 failures in the initial run were exclusively in the newly added `test/unified_rpg_sync_diagnostics.test.ts` (missing `window.localStorage` shim, missing `onRetryServerProfile` test prop, and baseline pre-seeding `task_replay_1`). |
| `test/unified_rpg_sync_diagnostics.test.ts` (after test-setup fix) | **12 / 12 PASS** | Combined repo total: **1,428 pass, 0 fail, 43 skipped** across `1,471` tests. |
| `npm run build:prod` | **PASS** | Vite client built in `6.67s`; `api/index.js` bundled (`1.1mb`, `26ms`). |
| `git diff --check` | **PASS** | Exit `0` (no whitespace or conflict markers). |

### Test Cases Executed (`test/unified_rpg_sync_diagnostics.test.ts`)
1. `1. Fresh matching server profile -> serverSynced=true and renders "Server Synced"` — **PASS**
2. `2. Cached snapshot alone (unverified) -> never serverSynced, renders "Stale Snapshot"` — **PASS**
3. `3. Successful response with wrong owner UID -> rejected by view model and callers` — **PASS**
4. `4-6. HTTP 401, 503, and 500 propagate through api helpers and display clear visible errors` — **PASS**
5. `7. Network failure with cached snapshot -> "SYNC FAILED — STALE SNAPSHOT" and Retry` — **PASS**
6. `8. Loading while cached snapshot exists -> "Checking Server", Retry success -> "Server Synced"` — **PASS**
7. `9. Server XP 0 vs Study RPG XP 14,103 -> SYNC MISMATCH displayed, no automatic correction` — **PASS**
8. `10. Matching positive totals -> no mismatch` — **PASS**
9. `11. Study RPG baseline loading/failure -> no fabricated comparison or mismatch` — **PASS**
10. `12. Switching accounts -> no cross-user snapshot leakage` — **PASS**
11. `13. Switching RPG worlds -> no XP, level, rank, or coin reset` — **PASS**
12. `14-15. Migration retry & replayed activity event mint no duplicate XP or coins` — **PASS**

---

## 7. Firestore Changes, Migration Preview & Remaining Blockers
- **Firestore changes:** None.
- **Migration preview / execution:** Not created or executed (Part B is intentionally halted until authenticated endpoint evidence proves a persisted data mismatch).
- **Remaining blockers before Part B:**
  1. Capture an authenticated `GET /api/gamification/unified-profile` response (HTTP status, masked `ownerUid`, `overallXp`, `overallLevel`, `sourceAuthority`, `updatedAt`, error message if any — never the token).
  2. If `200` with `overallXp: 0`, inspect the signed-in UID's `users/{uid}/gamification/state` document (`profile.totalXP`, `unifiedState.character.overallXp`, `unifiedState.updatedAt`) to verify whether a server-side reconciliation is actually warranted.
  3. Complete live browser re-verification once Chrome's remote-debugging prompt is approved (note: the local dev server was canceled and is not currently running).
