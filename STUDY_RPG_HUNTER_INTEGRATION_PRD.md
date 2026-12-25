# Study RPG + Hunter System Integration — PRD

## 1. Objective
Unify **Study RPG** (Academic Progression) and **Hunter System** (Hunter Progression & Worlds) through one verified, deterministic event architecture so Study Topic completions, Spaced Revisions, Study Goals, Study Streaks, Study Skill unlocks, and Study-tagged Focus Sessions reward both systems cleanly without merging their UIs or XP pools.

## 2. System Identity Separation
- **Study RPG (`GamificationHubView`)**: Academic XP, Academic Level, Subject Mastery, Skill Tree (`SkillTreeLab`), 110+ Achievements with verified source attribution, Study Streaks, Revision progress, and Multiplayer Leaderboard.
- **Hunter System (`HunterSystemView`)**: Hunter Combat/Focus Rank (E–Monarch), Combat EXP/Coins/Loot/Shadow Legion, Daily/Weekly Quests with Study OS quick actions, Dungeons, Titles, plus an isolated **Academic Progression Layer** (`HunterSystemState.academic`: `academicXp`, `academicLevel`, `completedTopicsCount`, `completedRevisionsCount`, `completedGoalsCount`, `studySessionsCount`, `completedTopicQuestsToday`, `unlockedMilestones`).

## 3. Core User Flows
1. **Study Topic Completion (`StudyView.tsx` & `TaskManager.tsx`)**: Marking a topic done (`handleToggleTopicCompleted`), toggling the final `theory`/`practice` checkbox (`handleToggleTopicFlag`), or completing a study-linked task/subtask (`syncStudyProgressFromTask`) persists the Study OS record first, then dispatches `STUDY_TOPIC_COMPLETED` through `emitVerifiedProgressionEvent` to both Study RPG (`+30 XP` server-verified) and Hunter Academic (`+25 Academic XP`, daily Study OS directive progress, threshold milestones).
2. **Topic Reopening**: Emits `STUDY_TOPIC_REOPENED` — grants **0 negative XP** and **0 duplicate rewards** in either system.
3. **Revision, Study Goal, Study Streak & Skill Mastery**:
   - `handleRecallFeedback` emits `STUDY_REVISION_COMPLETED` (requires `repetition > 0` or `status === 'mastered'`).
   - `handleToggleGoalMilestone` / `onUpdateGoal` emits `STUDY_GOAL_COMPLETED` on genuine incomplete -> complete transitions.
   - `GamificationHubView` emits `STUDY_STREAK_MILESTONE` for canonical verified streak thresholds (`3, 7, 14, 21, 30, 60, 100`) and cross-references completed Skill Tree units (`crossReferenceStudySkillNodes`) plus Study RPG achievements (`crossReferenceStudyRpgAchievements`) without duplicate XP or fabricated unlock dates.
4. **Focus & Subject Study Sessions (`AppContext.tsx`)**: Single unified completion dispatcher awards verified focus XP + Hunter focus progression, and emits `STUDY_SESSION_COMPLETED` for subject-tagged sessions.
5. **Cross-Navigation & Public Passport**:
   - Study RPG header -> Hunter Academic Profile; Achievement detail modal -> Verified Source badge + jump link (`Study OS`, `Tasks`, `Focus`, `Habits`, `Finance`, or `Hunter Academic Profile`).
   - Hunter System Daily Directives -> `Open Study OS →`, `Start Focus →`, `Open Tasks →`, and Academic Milestones -> Study RPG / Study OS; System Quests -> `Open Study OS →`.
   - Public Achievement Passport renders `completedStudyTopicsCount`, `academicLevel`, and `academicMilestones` strictly under owner opt-in (`visibility.studyAggregate === true`) with `metricTrust: 'owner-published'`.
