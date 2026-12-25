# Study RPG + Hunter System Integration — Product Requirements Document (PRD)

## 1. Objective
Unify verified academic and focus activity across **Study RPG** and the **Hunter System** without conflating their progression currencies, overwriting existing Academic XP (e.g., 14,103 XP), or fabricating historical events.

## 2. Progression Currency Separation
- **Study RPG owns:** Academic XP, Academic Level, Subject progression, Study Skill Tree, Study Achievements, Academic Milestones, and Study Leaderboard.
- **Hunter System owns:** Hunter Combat XP, Hunter Rank (`E` to `Monarch`), Hunter Academic XP (`AXP`), Daily/Weekly Quests, Dungeons/Gates, Titles, and Hunter Achievements.
- **Rule:** Study RPG XP and Hunter XP are independent currencies and are never 1:1 converted.

## 3. Core User Flows
1. **Topic Completion:** Marking a Study OS topic Done persists the topic first, emits one deterministic verified event (`STUDY_TOPIC_COMPLETED`), awards Study RPG Academic XP and Hunter Academic XP independently, updates eligible quests/achievements, and refreshes UI state.
2. **Topic Reopening & Persistence Failure:** Reopening a topic (`STUDY_TOPIC_REOPENED`) awards zero XP. Failed persistence emits no reward event. Google Sheets sync failures never roll back or invalidate a saved Study OS topic.
3. **Focus Session Completion:** Only verified completed `live_timer` work sessions (`FOCUS_SESSION_COMPLETED`) update progression. Breaks, interrupted/skipped sessions, manual logs, and unverified imports are excluded.
4. **Historical Data Integrity:** Existing Study RPG progression is preserved intact. Historical backfill is forbidden without trustworthy source records, unique IDs, and genuine timestamps.

## 4. Acceptance Criteria
- One event ID per verified completion; repeated clicks are strict no-ops.
- Separate achievement IDs, separate XP tables, real unlock timestamps only, and zero circular reward chains.
- Strict UID and Guest-mode isolation.
- Zero additional Firestore listeners or background writes on Firebase Spark.
