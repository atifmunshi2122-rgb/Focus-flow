# Study RPG + Hunter System Integration Audit

## 1. Verified Pre-Implementation & Post-Audit Fixes Resolved
1. **Individual Flag Completion & Task Sync**: Both `StudyView.handleToggleTopicCompleted`, `StudyView.handleToggleTopicFlag`, and `TaskManager.syncStudyProgressFromTask` now emit `STUDY_TOPIC_COMPLETED` / `STUDY_TOPIC_REOPENED` after persistence, ensuring no missing or duplicate topic awards.
2. **Firebase Serverless Topic/Task/Session Verification**: Audited `server/routes/gamification.routes.ts` and `server/gamificationFirestoreStore.ts` and found `/api/gamification/award` only hydrated `gamification/state` (failing serverless topic verification when `db.studyTopics` was empty). Added single-doc point hydration (`hydrateGamificationSourceFromFirestore`) when credentials are present and the record is missing from `db`.
3. **Disconnected Hunter Academic Layer & Daily Quest Links**: Added `HunterSystemState.academic` with independent rewards (`HUNTER_ACADEMIC_REWARDS`), `processedAcademicEventIds`, Study OS Daily Directives (`Open Study OS →`, `Start Focus →`, `Open Tasks →`), and interactive milestone source links.
4. **Streaks, Skill Tree Units & Failed-Consumer Retry Queue**: Wired `STUDY_STREAK_MILESTONE`, `crossReferenceStudySkillNodes`, and `retryPendingProgressionEvents` (`ff_progression_retry_queue_v1_<uid>`) without adding Firestore collections or automatic startup reads.
5. **UI Attribution & Passport Preview Parity**: Added verified source attribution in `AchievementDetailModal.tsx` and Academic Level / Milestones live preview in `AchievementPassportModuleView.tsx`.

## 2. Known Limitations
- Hunter progression (`HunterSystemState`, including `academic`) remains local-first per browser UID (`ff_hunter_system_v1_<uid>`) to keep additional Firestore reads/writes minimal on Firebase Spark, and is disclosed as `owner-published` on public Passports.
- Live Firestore / browser interactive E2E tests require an active Firebase emulator/browser environment; without emulators running locally, Firestore emulator rule tests skip automatically.
