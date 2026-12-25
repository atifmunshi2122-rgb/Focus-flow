# Study RPG + Hunter System Integration — Technical Requirements Document (TRD)

## 1. Architecture Overview
The integration uses a local-first, idempotent verified event bridge (`src/features/gamification/studyHunterBridge.ts`) connecting Study OS mutations and live focus completions to both `studyRpgEngine` and `hunterSystemEngine` without adding a second focus listener or extra Firestore reads.

## 2. Event Schema & Idempotency
Every verified event includes:
- `eventId` (deterministic composite key tied to `ownerUid` + `sourceRecordId` + event type)
- `ownerUid`
- `eventType` (`STUDY_TOPIC_COMPLETED`, `STUDY_TOPIC_REOPENED`, `STUDY_REVISION_COMPLETED`, `STUDY_GOAL_COMPLETED`, `STUDY_SESSION_COMPLETED`, `FOCUS_SESSION_COMPLETED`, `TASK_COMPLETED`, `STUDY_STREAK_MILESTONE`)
- `sourceModule`, `sourceRecordId`, `occurredAt`, `evidence`, `schemaVersion`

Both engines maintain bounded processed-event ledgers (`HUNTER_PROCESSED_EVENT_LIMIT = 500`) so duplicate dispatches and retries are strict no-ops.

## 3. Failure Isolation & Durable Retry Queue
- Topic state persistence executes before reward emission.
- Partial downstream failures (e.g., one consumer throws) enqueue a durable per-UID retry record so recovery replays only the failed consumer without double-awarding the succeeded consumer.
- Google Sheets writeback runs asynchronously and cannot invalidate an already saved Study OS topic.

## 4. Verification Summary
Verified by `test/study_rpg_hunter_integration.test.ts` (7 test groups / 22 scenarios), `test/hunter_integrity_acceptance.test.ts` (9 tests), `test/hunter_system.test.ts` (6 tests), and `test/gamification_phase5.test.ts` (4 tests) — all passing (`0` failures).
