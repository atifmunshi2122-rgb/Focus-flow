# Study RPG + Hunter System Integration — PRD

## 1. Objective
Unify **Study RPG** (Academic Progression) and **Hunter System** (Hunter Progression & Worlds) through a single verified, deterministic event pipeline so Study Topic completions, Spaced Revisions, Study Goals, and Study-tagged Focus Sessions reward both systems without merging their UIs or XP pools.

## 2. System Identity Separation
- **Study RPG (`GamificationHubView`)**: Academic XP, Academic Level, subject mastery, achievements, study streaks, revision progress, leaderboard.
- **Hunter System (`HunterSystemView`)**: Hunter Combat/Focus Rank (E–Monarch), Hunter Coins/Loot/Shadow Legion, Daily/Weekly Quests, Dungeons, Titles, plus an isolated **Academic Progression Layer** (`HunterSystemState.academic`: `academicXp`, `academicLevel`, `completedTopicsCount`, `completedRevisionsCount`, `completedGoalsCount`, `unlockedMilestones`).

## 3. Core User Flows
1. **Study Topic Completion (`StudyView.tsx`)**: Checking either the master Done button (`handleToggleTopicCompleted`) or the final `theory`/`practice` flag (`handleToggleTopicFlag`) persists the topic first, then dispatches `STUDY_TOPIC_COMPLETED` to both Study RPG (`+30 XP` server-verified) and Hunter Academic (`+25 Academic XP`, daily topic quest progress, milestone checks).
2. **Topic Reopen**: Emits `STUDY_TOPIC_REOPENED` — grants **0 negative XP** and **0 duplicate rewards**.
3. **Revision & Goal Completion**: Persisting recall feedback (`handleRecallFeedback`) or completing a goal/milestone (`handleToggleGoalMilestone`, `onUpdateGoal`) emits `STUDY_REVISION_COMPLETED` / `STUDY_GOAL_COMPLETED` with real evidence.
4. **Focus & Subject Study Sessions (`AppContext.tsx`)**: Single unified completion dispatcher awards verified focus XP + Hunter focus progression, plus `STUDY_SESSION_COMPLETED` Academic XP when `subjectCode` is attached.
5. **Cross-Navigation**: Non-intrusive links between `GamificationHubView` ↔ `HunterSystemView` ↔ `StudyView`, plus optional safe Academic aggregates in `AchievementPassportSnapshot`.
