# Unified Memory Migration Audit

## 1. Verified Source-to-Destination Matrix

| Legacy Source | Storage Location | Migration Method | Cloud / Spark Impact |
|---|---|---|---|
| **Personal Memory OS** | IndexedDB (`focusflow_personal_memory_os_db`) + `ff_personal_memory_os_v2_<uid>` | Local hydrate & index | 0 Firestore ops |
| **Lesson Memory** | `PersonalMemoryStore.lessons` | Local migration → `Lesson Learned` | 0 Firestore ops |
| **Memory Inbox** | `PersonalMemoryStore.inbox` | Local migration → `Memory Inbox` (deduped against classified PM fingerprints) | 0 Firestore ops |
| **Personal Diary** | `localStorage` (`ff_personal_diary_v1_<uid>`) | Local migration → `Personal Diary` (drafts skipped; attachment metadata refs only, no base64 bytes; no `locationLabel`) | 0 Firestore ops |
| **Mistake Memory** | `localStorage` (`ff_mistake_memory_v1_<uid>`) | Local migration → `Study Mistake` / `Repeated Mistake` (`system_error` excluded) | 0 Firestore ops |
| **Decision Journal (Local)** | `localStorage` (`focusflow_<uid>_decision_journal_v1`) | Local migration → `Decision` | 0 Firestore ops |
| **Nightly Shutdown Journal** | `localStorage` (`ff_nightly_journal_v1_<uid>`) | Local migration → `Journal` | 0 Firestore ops |
| **Time Capsule (Local)** | `localStorage` (`focusflow_<uid>_time_capsules_v1`) | Local migration of unlocked letters only (sealed letters skipped) | 0 Firestore ops |
| **Study Mistakes (Cloud)** | Firestore via `api.getStudyMistakes()` | **Explicit user-confirmed** one-time import (uses `clientDataCache` first) | 0 auto reads; 0–1 explicit read |
| **Decision Journal (Cloud)** | Firestore via `api.getDecisionEntries()` | **Explicit user-confirmed** one-time import | 0 auto reads; 1 explicit read |
| **Time Capsule (Cloud)** | Firestore via `api.getTimeCapsules()` | **Explicit user-confirmed** one-time import (unlocked only) | 0 auto reads; 1 explicit read |
