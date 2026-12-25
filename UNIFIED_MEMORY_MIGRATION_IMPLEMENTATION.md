# Unified Memory Migration Implementation

## 1. Storage Architecture

- **Primary Store**: IndexedDB (`focusflow_personal_memory_os_db`, store `memory_stores`) via `personalMemoryIndexedDb.ts` with `localStorage` (`ff_personal_memory_os_v2_<uid>`) migration fallback.
- **Unified Schema Additions** (`src/features/personal-memory/types/personalMemory.ts`):
  - `UnifiedMemoryItem`: preserves `id`, `ownerUid`, `originalTitle`, `originalContent`, `category`, `originalCreatedAt`, `originalUpdatedAt`, `subjectId`, `sourceModule`, `sourceRecordId`, `tags`, `importance`, `resolved`, `migrationStatus`, and `originalMetadata`.
  - `MigrationLogEntry` & `MigrationCheckpoint`: stored on `PersonalMemoryStore` for auditability and resumable recovery after interruption.

## 2. Migration Engine (`src/features/personal-memory/engine/migrationEngine.ts`)

- `migrateAllLegacyRecords(uid, existingStore, onProgress, options)`:
  - Scans all local legacy sources without mutating them.
  - Excludes `system_error` mistake records, empty entries, sealed Time Capsule letters, and cross-UID records.
  - Produces per-source breakdown (`sourceBreakdown`), `migratedItems`, `duplicatesSkipped`, `skipped`, and `errors`.
- `commitUnifiedMigrationToStore(store, uid, report)`:
  - Merges `migratedItems` and any pending items from `store.migrationCheckpoint` into `store.unifiedMemories`.
  - Appends a `MigrationLogEntry` and clears `migrationCheckpoint`.
  - Persists to IndexedDB-first store via `savePersonalMemoryStore`.
- `importCloudStudyMistakesWithConsent(...)`:
  - Refuses execution unless `userConfirmedCloudRead === true`.
  - Reuses `api.getStudyMistakes()` only when explicitly triggered by the user.

## 3. Duplicate Protection & Idempotency

- Deterministic primary key: `(ownerUid, sourceModule, sourceRecordId)` via `generateDedupKey` + `recordExistsInStore`.
- Fallback content fingerprint (`computeContentFingerprint`) used only when `sourceRecordId` is absent.
- Repeated migrations skip already-imported records (`duplicatesSkipped`) and never merge distinct records solely due to similar text.

## 4. UI Components

- `ImportOlderMemoriesDialog.tsx`: "Import Older Memories" trigger, pre-migration JSON backup export, real per-source preview, explicit confirmation checkbox, optional one-time Cloud Study Mistakes import, and final import report.
- `UnifiedMemoryLibraryView.tsx`: Unified filterable/searchable library (`All`, `Study Mistakes`, `Personal Memories`, `Decisions`, `Lessons Learned`, `Journals & Reflections`, `Imported Memories`) with original source/date badges and detail modal showing `originalMetadata`.
- Integrated into `PersonalMemoryOSView.tsx` without altering existing Mistake Memory or Personal Memory OS workflows.
