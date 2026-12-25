# Unified Memory Migration Implementation

## 1. Architecture & Storage

- **Primary Store**: IndexedDB (`focusflow_personal_memory_os_db`, `memory_stores`) with `localStorage` (`ff_personal_memory_os_v2_<uid>`) fallback.
- **Unified Records**: Stored in `PersonalMemoryStore.unifiedMemories` with `sourceModule`, `sourceRecordId`, `ownerUid`, `originalCreatedAt`, `originalUpdatedAt`, and `originalMetadata`.
- **Legacy Preservation**: Original stores (`memories`, `lessons`, `inbox`, `ff_personal_diary_v1_<uid>`, `ff_mistake_memory_v1_<uid>`, `focusflow_<uid>_decision_journal_v1`, `ff_nightly_journal_v1_<uid>`, `focusflow_<uid>_time_capsules_v1`) are never modified or deleted.

## 2. Chunked Checkpoint & Resume

- `executeChunkedMigrationWithCheckpoint` (`src/features/personal-memory/engine/migrationEngine.ts`) processes records in batches (`batchSize = 25`), updates `PersonalMemoryStore.migrationCheckpoint` after each batch, and persists compact status in `ff_unified_migration_ckpt_v1_<uid>`.
- If a batch fails or `report.errors.length > 0`, the checkpoint is **retained** so `ImportOlderMemoriesDialog.tsx` surfaces a **Resume Interrupted Migration** prompt on reload.
- Duplicate protection checks `(ownerUid, sourceModule, sourceRecordId)` and content fingerprints so resumed/repeated imports never create duplicates.

## 3. Privacy & Public Isolation

- Personal Diary `locationLabel` and unsaved `DiaryDraft`s are never migrated.
- Diary attachment base64 `dataUrl` bytes are never duplicated; only `attachmentRefs` metadata (`attachmentId`, `fileName`, `mimeType`, `sizeBytes`, `uploadedAt`, `caption`) is stored.
- Private diary/journal/memory records are never exposed in `AchievementPassportSnapshot`.
