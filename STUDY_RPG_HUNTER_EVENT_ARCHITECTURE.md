# Study RPG + Hunter System — Shared Verified Event Architecture

## 1. Event Lifecycle
```
[Study OS / Focus Timer / Tasks]
        │
        ▼ (1. Persist primary record first)
[Verified Event Builder]
  - eventId, ownerUid, eventType
  - sourceModule, sourceRecordId, occurredAt
  - evidence (duration, completion flags, live_timer check)
        │
        ├──► [Study RPG Consumer]
        │      • Academic XP & Level
        │      • Subject Progression & Skill Tree
        │      • Study Achievements (separate IDs)
        │
        └──► [Hunter System Consumer]
               • Hunter Academic XP (separate from Combat XP)
               • Verified Focus Counter & Seconds
               • Daily/Weekly Quests & Dungeons
               • Hunter Titles & Achievements (real timestamps)
```

## 2. Guardrails Enforced
| Guardrail | Enforcement Mechanism |
|---|---|
| No duplicate rewards | Deterministic `eventId` checked against bounded processed-event ledger |
| No fake focus sessions | Rejects `mode !== 'work'`, `source !== 'live_timer'`, `status !== 'completed'`, `endReason !== 'completed'` |
| No reopen exploit | `STUDY_TOPIC_REOPENED` awards `0` XP |
| No circular loops | Achievements emit UI notifications only, never re-enter XP event bus |
| UID & Guest isolation | Storage keys namespaced per `ownerUid`; guest state isolated |
| Zero extra Firestore load | Pure client-side engine execution; no new listeners or collections |
