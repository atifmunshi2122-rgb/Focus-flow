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
| `schemaVersion` | `1` | Fixed schema version |

## 2. Dual-Consumer Reward Matrix

| Event Type | Study RPG Consumer | Hunter System Consumer |
|---|---|---|
| `STUDY_TOPIC_COMPLETED` | `POST /api/gamification/award` (`topic_completion`, `+30 XP` server-verified) | `+25 Academic XP`, `completedTopicsCount +1`, threshold milestone (`1/5/10/25/50/100`) |
| `STUDY_TOPIC_REOPENED` | No-op (0 negative/duplicate XP) | No-op (0 negative/duplicate XP) |
| `STUDY_REVISION_COMPLETED` | Reflected via `computeGamificationFromRealData` | `+15 Academic XP` (requires `repetition > 0` or `status === 'mastered'`) |
| `STUDY_GOAL_COMPLETED` | Reflected via `computeGamificationFromRealData` | `+40 Academic XP`, `completedGoalsCount +1`, named milestone |
| `FOCUS_SESSION_COMPLETED` | Existing `focus_session` XP (`>= 5m` work) | Existing Combat/Focus XP + Pomodoro/Loot/Dungeon progression |
| `STUDY_SESSION_COMPLETED` | Covered by `FOCUS_SESSION_COMPLETED` (no double XP) | `+15 Academic XP`, `studySessionsCount +1` (when `subjectCode` present) |
| `TASK_COMPLETED` | `task_completion` (`+10 XP`) | Daily Quest task verification sync |
| `STUDY_STREAK_MILESTONE` | `streak` milestone XP (`3/7/30d`) | `+30 Academic XP` + streak milestone |
