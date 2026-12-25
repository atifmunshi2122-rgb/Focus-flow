# Unified Memory Migration Audit

## 1. Discovered Legacy Sources & Storage Matrix

| Legacy Source | Existing Storage | Eligible Records | Migration Method | Cloud / Spark Impact |
|---|---|---|---|---|
| **Personal Memory OS** | IndexedDB (`focusflow_personal_memory_os_db`) + `ff_personal_memory_os_v2_<uid>` | All active/archived memories scoped to `uid` | Hydrate & index into `unifiedMemories` | 0 Firestore reads/writes |
| **Mistake Memory OS** | `localStorage` (`ff_mistake_memory_v1_<uid>`) | Learning mistakes, repeated mistakes, missed commitments (`system_error` excluded) | Deterministic local import preserving `firstOccurredAt`, `lastOccurredAt`, `occurrenceCount` | 0 Firestore reads/writes |
| **Decision Journal** | `localStorage` (`focusflow_<uid>_decision_journal_v1`) | Strategic decisions, rationale, expected/actual outcomes | Compatible migration into `Decision` category | 0 Firestore reads/writes |
| **Nightly Shutdown Journal** | `localStorage` (`ff_nightly_journal_v1_<uid>`) | Non-empty daily wins, blockers, tomorrow priorities, energy | Compatible migration into `Journal` category | 0 Firestore reads/writes |
| **Time Capsule** | `localStorage` (`focusflow_<uid>_time_capsules_v1`) | Unlocked letters (`isUnlocked === true`) only; sealed letters skipped | Compatible migration into `Reflection` / `Lesson Learned` | 0 Firestore reads/writes |
| **Legacy Study Mistake Notebook** | Firestore (`users/<uid>/study_mistakes`) via `api.getStudyMistakes()` | Non-deleted study mistakes | **Explicit user-confirmed one-time cloud import** (`importCloudStudyMistakesWithConsent`) | 0 automatic reads; 1 explicit read only on user click |

## 2. Firebase Spark & Safety Guarantees

- No new Firestore collections, listeners, or startup reads.
- `firestore.rules` untouched.
- Legacy records are never deleted or overwritten during migration.
- Cross-UID records are strictly rejected by `ownerUid !== uid` checks.
