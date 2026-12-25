# Achievement Passport Final Audit

**Date**: 2026-12-25  
**Baseline**: `main` (commit `421adc5` + final fixes)

## 1. Accuracy Fixes Implemented

| Metric | Previous Issue | Fixed Implementation |
|---|---|---|
| **Total Focus Minutes** | Used `Math.max(replay, totalPomodoros * 25)` | Uses accumulated `HunterSystemState.verifiedFocusSeconds` (from `actualDurationSeconds` / verified work-session `durationMinutes`) or reconstructs from cached `FocusSession[]` work sessions. Excludes breaks, manual logs, imports, and interrupted/abandoned sessions. Leaves `totalFocusMinutes` `undefined` when historical durations were not recorded. |
| **Completed Quests** | Used `hunter.dailyQuests.pomodorosDone` | Tracks `HunterSystemState.totalCompletedQuests` on genuine quest claims (`syncAndClaimDailyQuests`, `recordVerifiedFocusCompletion` 4/4 bonus, `markDailyStretchQuest`). Separates `todayVerifiedPomodoros`. Omits `completedQuestsCount` if historical data is absent. |
| **Study Aggregate** | Not populated | `computeCompletedStudyTopicsCount(clientDataCache.getStudyTopics())` counts non-deleted, deduplicated topics where `theory && practice`. Zero extra Firestore reads. |
| **Habit Aggregate** | Not populated | `computeHabitAggregateMetrics(clientDataCache.getHabits(), timezone, todayStr)` uses canonical `computeHabitStreak` and 30-day scheduled completion consistency. Never fabricates `0%` when empty. |
| **Unlock & Clear Dates** | Substituted current publication month | Records real `titleUnlockDates[id]` on unlock and `d.clearedAt` on dungeon clear. Historical records without recorded timestamps omit the month and render `Date not recorded`. |
| **Achievement Rarity** | Derived from `equipped` status | Defined authoritatively on `HUNTER_TITLES` (`common`, `uncommon`, `rare`, `epic`) and projected via `t.rarity`. |

## 2. Standalone Module & UX

- `AchievementPassportModuleView.tsx` (`achievement_passport` tab) works even when Game Mode is OFF, supports all 5 `GameThemeId` previews, and keeps `metricTrust: 'owner-published'`.
- Public route `/passport/:token` mounts `PublicAchievementPassportView.tsx` directly before `AppProvider` with zero private app shell or client Firestore SDK usage.
