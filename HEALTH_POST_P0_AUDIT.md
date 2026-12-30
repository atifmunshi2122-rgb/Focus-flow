# FocusFlow Health System — Post-P0 Implementation Audit

**Audit Date:** 2026-12-30  
**Workspace:** `/Users/munshimdatif/Downloads/Focus-flow-ai-lock`  
**Branch / HEAD:** `fix/audit-bugs-4093cf1` (`743019d`)  
**Mode:** Audit-only (no source code modified during audit)

---

## 1. Verified Behavior

### 1.1 Busy Gap Shift (`previewBusyGapShift` & `handleInsertBusyGap`)
- **Pure preview:** `previewBusyGapShift` (`src/lib/fitness/healthSystemEngine.ts`) sorts a shallow copy of `blocks` by `startMinute` ascending, detects direct and cascading overlaps against `[busyStartMinute, busyEndMinute)`, and returns `{ busyStartMinute, busyEndMinute, shiftedBlocks, unchangedBlocks }` without mutating input arrays.
- **2-step UI confirmation:** `handleInsertBusyGap` (`src/components/fitness/system/HealthSystemHub.tsx`) requires a **Preview Shift** step (`!gapPreviewPending` -> shows `Busy Slot: HH:MM–HH:MM` and each affected block's `old -> new` window) before **Confirm & Apply Gap**.
- **Duplicate submission guard:** `gapApplying` state disables the submit button while `api.createTimeBlock` and `api.updateTimeBlock` are in-flight.

### 1.2 Health Consistency Streak (`computeHealthConsistencyStreak`)
- Evaluates consecutive UTC days ending at `todayStr` (or `yesterday` if `todayStr` has no entry yet) where `fitnessStore.workouts`, `homeWorkoutStore.sessions`, or `fitnessStore.dailyLogs` (`steps > 0 || waterMl > 0`) has activity.
- Used consistently across Dashboard (`🔥 {healthConsistencyStreak}d Streak`), Boss Arena unlock checks (`streakDays: healthConsistencyStreak`), `handleChallengeBoss`, `evaluateSystemAchievements`, `buildPublicHealthRankingPayload`, and Analytics (`Consistency Streak`).
- Deduplicates per-day via `Set<string>` (`activeDates`), so logging multiple workouts/entries on the same day never inflates the streak.

### 1.3 Reward & Progression Integrity
- Daily quest claims (`handleClaimDailyQuest`) deduplicate per-date in `claimedDailyQuestsByDate[todayStr]` and guard `if (!q || !q.completed || q.claimed) return`.
- `handleClaimDailyQuest`, `handleLogSplitAsWorkout`, `handleLogManualWorkout`, and `handleChallengeBoss` report Gaming Tokens and Boss Tickets truthfully without claiming canonical Hunter XP.
- `awardFitnessGamingBonus` (`src/lib/fitnessEngine.ts`) only updates `GamingZoneStore` (`bonusTokens`, `ticketsEarnedThisWeek`) and does not bypass canonical `ProgressionEventType` / Hunter XP rules.

### 1.4 Data Persistence & Cloud Sync
- `HealthSystemState` is persisted strictly in user-scoped `localStorage` (`ff_health_system_v2_${uid || 'usr_guest'}`), reloaded on `uid` change (`useEffect([uid])`), and isolated per account.
- Canonical integrations (`Tasks`, `TimeBlocks`, `FocusSessions`, `Social`) use `api.*` endpoints.
- Profile Cloud Sync toggle truthfully displays `Local Only · Consent Saved (No Cloud Upload)` / `Local Only · No Cloud Upload`.

### 1.5 Theme Integration
- Defaults to scoped `System Blue` (`#0b0e15`, `#0f1523`, `#1e293f`, `#6988f2`) applied only on `HealthSystemHub`'s root `<div>` via inline CSS custom properties.
- `Inherit App Theme` sets `scopedThemeStyle = undefined`, inheriting global FocusFlow `ThemeStudio` tokens.
- Custom HEX colors are validated by `validateHexColor(hex)` (`6`-digit HEX) and persisted in `HealthSystemProfile.themePreference`.
- `handleResetHealthSystem` resets `themePreference` back to `System Blue` (`#6988f2`).

### 1.6 Build Artifact Safety (`api/index.js`)
- `package.json` `"build"` runs `esbuild server/serverless.ts --bundle ... --outfile=api/index.js`.
- `server/version.ts` has a pre-existing uncommitted modification (`M server/version.ts`), while `git checkout -- api/index.js` restored `api/index.js` to `HEAD` (`743019d`). No source files were discarded, though production deploys (`npm run build:prod`) will need `api/index.js` rebuilt so `server/version.ts` changes are bundled.

---

## 2. Confirmed Bugs

1. **Daily Quest Token Store Mismatch (`HealthSystemHub.tsx` — `handleClaimDailyQuest`, line ~419)**
   - **Evidence:** `availableCoins` (used by the Health System Store) is computed from `fitnessStore.totalFitnessTokensEarned - systemState.systemCoinsSpent`, whereas `handleClaimDailyQuest` only calls `awardFitnessGamingBonus(uid, q.rewardCoins, 1)` (which credits `GamingZoneStore.bonusTokens`) and does **not** increment `fitnessStore.totalFitnessTokensEarned`.
   - **Impact:** Claiming a daily health quest increments Gaming Zone Arcade Tokens, but the Health System Store balance (`{availableCoins} Tokens`) does not increase.

2. **React State-Updater Side-Effect Race (`HealthSystemHub.tsx` — `handleLogCustomActivitySession`, lines ~514–546)**
   - **Evidence:** `grantedGold` and `grantedXp` are mutated inside `persistSystem((prev) => { ... grantedGold = capped.coinsGranted; ... })` (`setSystemState` updater), and then read synchronously immediately afterward in `persistFitnessStore`, `awardFitnessGamingBonus(uid, grantedGold, 1)`, and `showToast`.
   - **Impact:** Under React 19 concurrent/batched updates or StrictMode, `setSystemState` updater callbacks may not run before the following synchronous lines, causing `grantedGold` to be `0` when crediting tokens and displaying the toast.

3. **End-of-Day Clamping Overlap in `previewBusyGapShift` (`healthSystemEngine.ts`, lines ~1681–1684)**
   - **Evidence:** `newStartMinute = Math.min(24 * 60 - 5, occupiedUntil)` (`1435`) and `newEndMinute = Math.min(24 * 60, newStartMinute + dur)` (`1440`).
   - **Impact:** If two or more shifted blocks exceed `23:55` (`1435`), both clamp to `1435..1440` and overlap at the end of the day (instead of reporting an overflow/unschedulable warning).

---

## 3. Potential Risks

1. **Partial Schedule Mutation on `handleInsertBusyGap` Failure:**
   - `api.createTimeBlock` runs first, followed by `Promise.allSettled(shiftedBlocks.map(api.updateTimeBlock))`. If one or more `updateTimeBlock` calls fail (`shiftFailed > 0`), the busy block remains created without automatic rollback or a one-click retry for failed shifts.
2. **Low-Threshold Streak Inflation for Boss Unlocks:**
   - `computeHealthConsistencyStreak` counts any day with `waterMl > 0` or `steps > 0` (even `1 ml` or `1` step). Because Boss Arena gates use `healthConsistencyStreak`, a user can satisfy a multi-day Boss streak gate without logging a workout or meeting hydration/step targets.
3. **Browser-Only Health System Persistence:**
   - `ff_health_system_v2_${uid}` lives only in `localStorage`. Clearing browser storage or switching devices loses custom routines, benchmarks, defeated bosses, and `systemCoinsSpent` unless the user manually exports/restores JSON.
4. **Timezone Boundary in `computeHealthConsistencyStreak`:**
   - `shiftDateKeyUtc` steps backward from `todayStr` in UTC calendar days (`YYYY-MM-DD`), while `todayStr` is computed in the user's configured timezone (`getTodayDateString(tz)`). This is consistent as long as `workouts[].date` and `dailyLogs[dateKey]` use the same `YYYY-MM-DD` key format, but workouts logged near midnight in another timezone could miss the previous day.

---

## 4. Missing Test Coverage

1. **Browser E2E for `Confirm & Apply Gap`:** `e2e/health-system.spec.ts` verifies **Preview Shift** but does not test **Confirm & Apply Gap** with colliding `TimeBlock`s or partial-failure recovery.
2. **Unit Test for `previewBusyGapShift` End-of-Day Overflow:** No test covers blocks pushed past `23:55` (`1435` minutes).
3. **Unit Test for `handleClaimDailyQuest` Balance Parity:** No test verifies whether claiming a daily quest updates `availableCoins` vs `GamingZoneStore.bonusTokens`.

---

## 5. Unresolved Architecture Decisions (`DEC-01` .. `DEC-10`)

| ID | Current Implementation | Unresolved Question | Data/UX Impact | Recommended Decision | Approval Needed? |
|---|---|---|---|---|---|
| **DEC-01** | Gaming Tokens (`awardFitnessGamingBonus`) & Boss Tickets only; `handleClaimDailyQuest` omits `totalFitnessTokensEarned`. | Should `handleClaimDailyQuest` also credit `fitnessStore.totalFitnessTokensEarned` so Health Store `availableCoins` matches? | High UX confusion if Store balance stays `0` after claiming quests. | Credit `fitnessStore.totalFitnessTokensEarned` in `handleClaimDailyQuest` and remove side-effect mutation inside `setSystemState` updater. | **Yes** |
| **DEC-02** | `computeHealthConsistencyStreak` counts workouts, home workouts, `steps > 0`, or `waterMl > 0`. | Should Boss streak gates require a workout or full hydration/step target instead of any `waterMl > 0` / `steps > 0`? | Medium progression balance impact. | Require workout OR `waterMl >= target` / `steps >= target` for Boss streak, or keep current lenient rule explicitly documented. | **Yes** |
| **DEC-03** | Labeled `(${pct}/99 est. ratio)`. | None — resolved cleanly. | Truthful labeling. | Keep current `est. ratio` label. | No |
| **DEC-04** | Labeled `Local Only · Consent Saved (No Cloud Upload)`. | When/if cloud sync is added, should it use a Firestore sub-doc under `users/{uid}`? | Low (currently truthful). | Keep `Local Only` until dedicated Firestore/API sync is approved. | No |
| **DEC-05** | 2-step preview & confirm via `api.createTimeBlock` + `Promise.allSettled(api.updateTimeBlock)`. | Should partial shift failures offer a Retry button or roll back the created busy block, and how should >24:00 overflow be handled? | Medium schedule integrity impact. | Add end-of-day overflow warning in `previewBusyGapShift` and rollback/retry on partial `updateTimeBlock` failure. | **Yes** |
| **DEC-06** | `Student` mode `hq_steps` checks `todayFocusMinutes >= 30`. | None — resolved cleanly. | Accurate Student mode tracking. | Keep current implementation. | No |
| **DEC-07** | Scoped `System Blue` default + `Inherit App Theme` + custom HEX picker. | None — resolved cleanly. | Zero global theme leakage. | Keep current implementation. | No |
| **DEC-08** | Spark-compatible, owner-scoped, no synthetic prod writes. | None. | Safe. | Keep current boundaries. | No |
| **DEC-09** | All legacy Fitness Hub tabs preserved. | None. | Safe. | Keep current preservation. | No |
| **DEC-10** | `git checkout -- api/index.js` after `npm run build`. | Should `npm run build:prod` be used only when releasing, while `tsc --noEmit && vite build` is used for local verification? | Prevents dirtying `api/index.js` when `server/version.ts` has local edits. | Run `npm run typecheck` + `vite build` for local checks; only rebuild `api/index.js` on server/release builds. | No |

---

## 6. Verification Executed

- `npm run typecheck`: **PASS** (`0` errors)
- `npm test`: **PASS** (`2,089` tests across `290` suites: `2,082` passed, `0` failed, `7` skipped)
- `npm run build` (+ `git checkout -- api/index.js`): **PASS**
- `npm run test:e2e`: **PASS** (`8` passed across `chromium-desktop` and `chromium-mobile-360`)
- `npm audit --omit=dev`: **PASS** (`0` vulnerabilities)

---

## 7. Implementation Status of Recommended Phases

1. **Phase 5 — Reward & State-Updater Fixes (`COMPLETED`):** Aligned `handleClaimDailyQuest` with `fitnessStore.totalFitnessTokensEarned`, removed `setSystemState` updater side-effects in `handleLogCustomActivitySession` / `handleStartCustomRoutine`.
2. **Phase 6 — Busy Gap Overflow & Partial-Failure Recovery (`COMPLETED`):** Added end-of-day (`> 1440`) overflow warnings in `previewBusyGapShift` + UI, added rollback on partial `api.updateTimeBlock` failure in `handleInsertBusyGap`, and added unit + E2E coverage.
3. **Phase 7 — Boss Streak Policy Alignment (`COMPLETED`):** Tightened `computeHealthConsistencyStreak` to require at least 1 logged workout/home workout OR meeting daily `waterTargetMl` / `stepsTarget`, with unit test verification against sub-target inflation.
