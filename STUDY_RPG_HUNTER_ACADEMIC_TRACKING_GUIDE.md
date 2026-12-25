# Study RPG × Hunter System — Academic Tracking Guide

## Policy Matrix

All three settings default to **`false` (OFF)** and are stored locally per UID (`ff_game_mode_v1_<uid>`).

| Game Mode (`gameModeEnabled`) | Track XP While Off (`trackXpWhileOff`) | Academic Tracking (`academicTrackingEnabled`) | Academic Stats | Hunter Academic XP | Combat Progression (XP/Rank/Coins/Loot/Pomodoros) | UI Toast |
|---|---|---|---|---|---|---|
| OFF | OFF | OFF | No | No | No | No |
| OFF | OFF | ON | **Yes** | **Yes** | **No** | No |
| OFF | ON | OFF | Yes | Yes | Yes | No |
| OFF | ON | ON | Yes | Yes | Yes | No |
| ON | Any | Any | Yes | Yes | Yes | Yes |

## Separation of Currencies

- **Study RPG XP** (Academic RPG): Server-authoritative for signed-in users via `api.awardXP`. Never copied into Hunter Academic XP.
- **Hunter Academic XP**: Local-first, configured in `HUNTER_ACADEMIC_REWARDS`:
  - `topicCompleted`: `25`
  - `revisionCompleted`: `15`
  - `goalCompleted`: `40`
  - `studySessionCompleted`: `15`
  - `streakMilestone`: `30`
  - `academicLevelStepXp`: `150`
- **Hunter Combat XP / Rank / Coins**: Completely separate and never triggered by academic-only mode.

## Focus Session Rules

- Canonical verifier: `verifyFocusCompletionEvidence()` in `src/features/gamification/hunterSystemEngine.ts`.
- Accepted sources: `live_timer`, `expired_recovery`, `stopwatch`.
- Accepted mode/status: `mode === 'work'`, `status === 'completed'`, `endReason === 'completed'`, duration >= 5 min.
- Study context required for academic-only tracking: non-empty `subjectCode`, `topicId`, or `activityType`.
- Excluded: breaks, interrupted/skipped/abandoned sessions, manual logs, imports, and general non-study work sessions.

## Owner UID Resolution

All components share `resolveOwnerUid(firebaseUser?.uid, user?.id)` from `src/features/gamification/gameMode/gameModeStore.ts`:
1. `firebaseUser?.uid`
2. `user?.id`
3. `'usr_guest'`

## User Controls

- **Top bar `GameModeToggle` modal:** Independent **ACADEMIC TRACKING** switch (accessible while Game Mode is OFF). Displays `Academic: ON` on the button when enabled without Game Mode.
- **Hunter System tab (`Game Mode OFF`):** Shows the clean minimal card with **Enable Academic Tracking** when OFF, or the full `HunterAcademicProgressPanel` when ON (with toggle OFF that preserves earned progress).

## Idempotency & Retry

- Live topic completion IDs: `study_topic_completed_<uid>_<topicId>`
- Historical import IDs: `historical_topic_<uid>_<topicId>`
- Failed consumers are queued in `ff_progression_retry_queue_v1_<uid>` and retried safely without duplicating rewards in the healthy consumer.
