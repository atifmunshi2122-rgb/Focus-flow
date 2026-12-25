# Achievement Passport — Data & Resilience Repair Report

## 1. Root Causes Diagnosed
1. **Focus Sessions & Focus Minutes displaying `0` despite recorded activity:**
   - In `src/features/achievement-passport/passportMetrics.ts`, `totalFocusSessions` read only `hunter.totalPomodoros`, and `totalFocusMinutes` returned `0` immediately whenever `hunter.totalPomodoros === 0`, even when verified completed `live_timer` work sessions existed in `clientDataCache.getFocusSessions()`.
2. **Legacy Duration Honesty:**
   - Unrecorded legacy durations must never be estimated via `totalPomodoros * 25`.
3. **Public Portal Loading & Timeout Resilience:**
   - `PublicAchievementPassportView.tsx` previously showed a basic spinner with no fetch timeout and collapsed `503` service outages and network timeouts into a single generic error.

## 2. Repairs Implemented
- **`src/features/achievement-passport/passportMetrics.ts`:**
  - Added `computeVerifiedFocusSessionsCount(sessions)` filtering strictly for `mode === 'work'`, `status === 'completed'`, `endReason === 'completed'`, and `source === 'live_timer'` (excluding breaks, manual logs, imports, and interrupted sessions).
  - Updated `computeVerifiedPassportMetrics` so `totalFocusSessions` uses `Math.max(hunter.totalPomodoros, cachedVerifiedSessionCount)` and `totalFocusMinutes` resolves from `hunter.verifiedFocusSeconds` or verified cached session durations without short-circuiting on `hunter.totalPomodoros === 0`. Returns `undefined` (`focusMinutesStatus: 'incomplete'`) when legacy durations cannot be proven.
  - Preserved truthful `completedStudyTopicsCount` (deduplicated, excluding deleted/incomplete topics), `completedQuestsCount`, and `clearedDungeonsCount` (completed gates only).
- **`src/components/gamification/PublicAchievementPassportView.tsx`:**
  - Added `PUBLIC_PASSPORT_TIMEOUT_MS = 12_000` with `AbortController` cleanup.
  - Added a cinematic skeleton loader (Hero Identity Chamber + 6 telemetry card skeletons).
  - Separated error handling into distinct states: `unavailable` (`404`), `service_unavailable` (`502/503`), `timeout`, and `error` with an interactive Retry action.

## 3. Integrity & Parity Verification
- Preview (`AchievementPassportModuleView.tsx`) and public view (`PublicAchievementPassportView.tsx`) share `IdentityRevealPanel.tsx`, configured achievement rarities, real unlock months (omitted when unrecorded — never fabricating the current month), and the `Owner-published FocusFlow snapshot` disclosure.
- All 17 unit tests in `test/achievement_passport.test.ts` pass (`0` failures).
