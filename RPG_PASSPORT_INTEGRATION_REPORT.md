# FocusFlow — Hunter RPG & Achievement Passport Integration Report

**Audit Scope:** Source-code-only inspection (zero code modifications).  
**Repository:** `/Users/munshimdatif/Downloads/Focus-flow-ai-lock` (`feat/health-system-p0-p7` / `ccd41d1`)

---

## 1. Integration Verification Summary

| Integration Point | Status | Evidence |
|---|---|---|
| Verified Focus Minutes & Sessions (`passportMetrics.ts`) | **PASS** | `computeVerifiedFocusMinutesFromSessions` (`src/features/achievement-passport/passportMetrics.ts:26-49`) excludes breaks, manual logs, imports, and interrupted/deleted sessions. |
| Study & Habit Aggregates (`passportMetrics.ts`) | **PASS** | `computeCompletedStudyTopicsCount` & `computeHabitAggregateMetrics` (`lines 55-120`) exclude deleted/archived/duplicate records and avoid fabricating `0%` when unscheduled. |
| Unified RPG <-> Passport Sync (`unified_rpg_sync_diagnostics.test.ts`) | **PASS** | Tests 1–20 confirm server-synced vs stale-snapshot distinction, wrong-UID rejection, Study RPG mismatch detection, and zero duplicate XP on migration retry. |
| Account Switching & Cross-User Isolation | **PASS** | Local stores are keyed by `uid` (`ff_hunter_system_v1_<uid>`, `ff_reward_titles_v1_<uid>`), and Passport owner endpoints enforce `owner.uid` scoping. |
| Titles vs Achievements Separation | **PASS** | `test/achievement_passport.test.ts` test 21 verifies `Titles` vs `Achievements` separation, 21-stage canonical progress, and loadout gating. |

---

## 2. Confirmed Integration Issues

### INT-01 (P1) — Local-Only Hunter Milestones & 10k Titles Do Not Auto-Refresh Published Passport Snapshots
- **File:** `server/routes/achievementPassport.routes.ts` (lines 350–410) & `src/features/gamification/rewardTitlesEngine.ts` (lines 1–15)
- **Problem:** Published Passports are static snapshots stored in `publicAchievementPassports/{tokenHash}`. Unlocking a new achievement, rank, or 10k-catalog title does not automatically refresh an already-published public Passport until the user clicks **Update Public Passport**; additionally, `earned` 10k titles live only in `localStorage`.
- **Evidence:** `POST /achievement-passport/update` is explicit user-triggered; `rewardTitlesEngine.ts` stores earned titles in `ff_reward_titles_v1_<uid>`.
- **Recommended Fix:** Surface a clear "Outdated Snapshot — Update Public Passport" indicator in `AchievementPassportModuleView.tsx` whenever local/server rank or achievement count exceeds `snapshot.publishedAt` state.
- **Acceptance Criteria:** Users see a clear prompt when new achievements/ranks are unlocked after their last Passport publish/update.

### INT-02 (P2) — Dual Rank System Labels Can Confuse Users Between Hunter Hub and Passport
- **File:** `src/features/gamification/hunterSystemEngine.ts` (lines 17–84) vs `src/features/gamification/unified/unifiedRpgEngine.ts` (lines 38–60)
- **Problem:** Legacy Hunter uses 7 Pomodoro-count ranks (`E`..`Monarch`), while Unified RPG & Passport 3.0 use 21 XP/milestone/trial stages (`E−`..`Monarch III`).
- **Recommended Fix:** Standardize rank badges across Hunter System UI to consume `unifiedRpgViewModel.ts` when Unified RPG is active, keeping Pomodoro-count tiers as a secondary "Focus Mastery Tier" subtitle if retained.
- **Acceptance Criteria:** Hunter Hub and Achievement Passport always display identical primary rank and level.

---

## 3. UI/UX & Responsive Audit Notes
- **Desktop & Mobile:** `AchievementPassportModuleView.tsx`, `PublicAchievementPassportView.tsx`, and `HunterSystemView.tsx` use responsive Tailwind grid/flex layouts, `prefers-reduced-motion` support (`passportMotion.ts`), and zero Firestore listeners on public routes.
- **Empty & Error States:** `unified_rpg_sync_diagnostics.test.ts` verifies visible error states for HTTP `401`, `503`, `500`, and network failures with stale-snapshot fallback + Retry button.
