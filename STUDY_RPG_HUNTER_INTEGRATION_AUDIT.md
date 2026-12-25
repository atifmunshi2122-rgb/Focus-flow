# Study RPG + Hunter System Integration Audit

## 1. Pre-Implementation Gaps Resolved
1. **Individual Flag Completion Gap**: In `StudyView.tsx`, `handleToggleTopicFlag` toggled `theory`/`practice` to completed without awarding Study RPG XP or Hunter progression. Both `handleToggleTopicCompleted` and `handleToggleTopicFlag` now emit `STUDY_TOPIC_COMPLETED` / `STUDY_TOPIC_REOPENED` through `emitVerifiedProgressionEvent` after persistence.
2. **Disconnected Academic Hunter Progression**: Added an isolated `HunterSystemState.academic` layer (`academicXp`, `academicLevel`, counts, and `unlockedMilestones`) with its own configurable reward table and independent `processedAcademicEventIds` idempotency ledger.
3. **Revision & Goal Completion Silence**: Connected `handleRecallFeedback`, `handleToggleGoalMilestone`, and `StudyGoalsTab.onUpdateGoal` using real saved completion evidence.
4. **Achievement Cross-Referencing**: `GamificationHubView` calls `crossReferenceStudyRpgAchievements` once per data load (no circular triggers, preserves original `unlockedAt` dates, omits missing dates).
5. **Subject Focus Continuity**: `AppContext.notifyHunterVerifiedFocusCompletion` remains the single verified focus dispatcher and also records `STUDY_SESSION_COMPLETED` when `subjectCode` is attached.

## 2. Known Limitations
- Hunter progression (`HunterSystemState`, including `academic`) remains local-first per browser profile/UID (`ff_hunter_system_v1_<uid>`) to guarantee zero Firestore cost on the Spark plan, and is explicitly labelled `owner-published` (not server-verified) on the Achievement Passport.
- If a user switches to a brand new device without exporting/restoring local storage, Study RPG retains server-verified XP & Firestore achievements while Hunter's local XP/academic counters start fresh unless synced via backup.
