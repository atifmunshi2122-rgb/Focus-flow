# Study RPG × Hunter System — Historical Academic Progress Import Report

## Overview

`src/features/gamification/hunterAcademicImport.ts` provides an explicit, user-confirmed, Hunter-only import path (`HUNTER_ACADEMIC_IMPORT_VERSION = 1`) for pre-existing completed Study OS topics.

## Safety Guarantees

- **Never automatic:** Does not run at startup or trigger Firestore reads.
- **Zero Study RPG XP duplication:** Never calls `api.awardXP` or modifies Study RPG XP history.
- **Zero combat mutation:** Does not modify `xp`, `level`, `coins`, `totalPomodoros`, `loot`, or `soldiers`.
- **Canonical mastery predicate:** `isTopicCompletedForHistoricalImport()` excludes soft-deleted topics (`!topic.deletedAt`) and matches `Boolean(topic.theory && topic.practice) || status === 'mastered' || status === 'completed' || completed === true`.
- **Timestamp integrity:** `extractTrustworthyCompletedAt()` uses `topic.completedAt` only. It never substitutes `updatedAt`, `createdAt`, or `Date.now()`. Milestones imported without a trustworthy date omit `unlockedAt` and display `"Date not recorded"`.
- **Idempotency & Resume:** Checks both `importCheckpoint.importedTopicIds` and `processedAcademicEventIds` (both `historical_topic_<uid>_<topicId>` and `study_topic_completed_<uid>_<topicId>`). Supports resumable batch execution via `maxBatchSize` and persists `importCheckpoint` (`importedAt` stored separately from completion dates).
- **UID Isolation:** Scoped strictly to `resolveOwnerUid(rawUid, null)`.

## User Flow

1. Open **Hunter System** (with Academic Tracking ON or Game Mode ON).
2. Click **Import Completed Topics**.
3. Review preview counts (total cached topics reviewed, genuinely completed, already imported, eligible now, with trustworthy dates, missing dates, expected Hunter Academic XP).
4. Confirm explicitly to import. Repeated runs are safe no-ops.

## Limitations

- Reads only locally cached Study OS topics (`clientDataCache.getStudyTopics()`).
- Local Hunter progress does not automatically sync across devices.
