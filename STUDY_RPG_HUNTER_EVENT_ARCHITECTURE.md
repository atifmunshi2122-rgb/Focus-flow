# Study RPG + Hunter System — Shared Event Architecture

## 1. Event Contract (`VerifiedProgressionEvent` v1)

| Field | Type | Description |
|---|---|---|
| `eventId` | `string` | Deterministic key (`<event_type>_<uid>_<recordId>[_<suffix>]`) |
| `ownerUid` | `string` | Strict UID ownership key |
| `eventType` | `ProgressionEventType` | `STUDY_TOPIC_COMPLETED`, `STUDY_TOPIC_REOPENED`, `STUDY_REVISION_COMPLETED`, `STUDY_GOAL_COMPLETED`, `STUDY_SESSION_COMPLETED`, `FOCUS_SESSION_COMPLETED`, `TASK_COMPLETED`, `STUDY_STREAK_MILESTONE` |
| `sourceModule` | `'study_os' \| 'focus_lab' \| 'tasks' \| 'streak_engine'` | Authoritative module origin |
| `sourceRecordId` | `string` | Persisted database record ID |
| `occurredAt` | `string` | Real ISO-8601 completion timestamp |
| `evidence` | `object` | `title`, `subjectCode`, `durationMinutes`, `actualDurationSeconds`, `repetition`, `streakDays`, `goalTarget`, `verified` |
| `schemaVersion` | `1` | Fixed schema version (`validateProgressionEvent`) |

## 2. Dual-Consumer Reward Matrix

| Event / Cross-Reference | Study RPG Consumer | Hunter System Consumer |
|---|---|---|
| `STUDY_TOPIC_COMPLETED` | `POST /api/gamification/award` (`topic_completion`, `+30 XP` server-verified) | `+25 Academic XP`, `completedTopicsCount +1`, `completedTopicQuestsToday +1`, milestone (`1/5/10/25/50/100`) |
| `STUDY_TOPIC_REOPENED` | No-op (`0` negative or duplicate XP) | No-op (`0` negative or duplicate XP) |
| `STUDY_REVISION_COMPLETED` | Reflected via `computeGamificationFromRealData` | `+15 Academic XP` (requires `repetition > 0` or `status === 'mastered'`) |
| `STUDY_GOAL_COMPLETED` | Reflected via `computeGamificationFromRealData` | `+40 Academic XP`, `completedGoalsCount +1`, named milestone |
| `FOCUS_SESSION_COMPLETED` | Existing `focus_session` XP (`>= 5m` verified work) | Existing Combat/Focus EXP + Coins + Loot + Dungeon + Daily Quest |
| `STUDY_SESSION_COMPLETED` | Covered by `FOCUS_SESSION_COMPLETED` (zero double XP) | `+15 Academic XP`, `studySessionsCount +1` when `subjectCode` present |
| `TASK_COMPLETED` | `task_completion` (`+10 XP` server-verified) | Daily Quest task verification sync + linked topic mastery emit |
| `STUDY_STREAK_MILESTONE` | `streak` RPC for `3/7/30d` (`STREAK_REWARDS`); habit streaks sync via `computeGamificationFromRealData` | `+30 Academic XP` + streak milestone for `3/7/14/21/30/60/100d` |
| Skill Node / Study Achievement Link | Authoritative syllabus mastery / Study RPG unlock | `crossReferenceStudySkillNodes` & `crossReferenceStudyRpgAchievements` (`0` duplicate XP, non-circular) |
