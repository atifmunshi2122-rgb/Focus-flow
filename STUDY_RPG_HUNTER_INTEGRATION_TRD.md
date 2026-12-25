# Study RPG + Hunter System Integration — TRD

## 1. Files Created & Modified
- **Created:**
  - `src/features/gamification/progressionEvents.ts`: Shared event contract (`VerifiedProgressionEvent`), schema validator (`validateProgressionEvent`), deterministic ID builder (`buildStableProgressionEventId`), and isolated per-consumer dispatcher (`dispatchVerifiedProgressionEvent`).
  - `src/features/gamification/studyRpgConsumer.ts`: Study RPG consumer adapter (`processStudyRpgProgressionEvent`, `mapProgressionEventToStudyRpgAward`) backed by `api.awardXP` + UID-scoped local ledger (`ff_study_rpg_processed_events_v1_<uid>`), aligning streak RPC calls strictly with `STREAK_REWARDS` (`3, 7, 30` days).
  - `src/features/gamification/progressionDispatcher.ts`: Single entry point (`emitVerifiedProgressionEvent`), UID-scoped local failed-consumer retry queue (`ff_progression_retry_queue_v1_<uid>`, `retryPendingProgressionEvents`), and live refresh broadcaster (`ff-progression-updated`).
  - `test/study_rpg_hunter_integration.test.ts`: Automated 22-scenario regression & integration test suite.
- **Modified:**
  - `src/features/gamification/hunterSystemEngine.ts`: Added `HunterAcademicProgression`, `HUNTER_ACADEMIC_REWARDS`, `STUDY_STREAK_MILESTONES`, `recordVerifiedHunterProgressionEvent`, `crossReferenceStudyRpgAchievements`, and `crossReferenceStudySkillNodes`.
  - `server/gamificationFirestoreStore.ts` & `server/routes/gamification.routes.ts`: Added single-doc point hydration (`hydrateGamificationSourceFromFirestore`) for verified Firebase-stored `study_topics`, `tasks`, and `focus_sessions` when absent from in-memory DB during `POST /api/gamification/award`.
  - `src/components/study/StudyView.tsx`: Wired topic completion/reopen, completed Skill Tree unit cross-referencing, revision recall, and goal completion after persistence.
  - `src/components/tasks/TaskManager.tsx` & `src/context/AppContext.tsx`: Unified `TASK_COMPLETED`, linked syllabus topic completions via `syncStudyProgressFromTask`, and `STUDY_SESSION_COMPLETED` through the shared progression pipeline without duplicate focus listeners.
  - `src/components/gamification/GamificationHubView.tsx`, `AchievementCard.tsx`, `AchievementDetailModal.tsx`, `HunterSystemView.tsx`, `SystemQuestsSection.tsx`: Retry reconciliation, real-data streak milestone dispatch, skill-node cross-reference, source badges, and Study OS / Hunter cross-navigation.
  - `src/features/achievement-passport/types.ts`, `publicProjection.ts`, `AchievementPassportModuleView.tsx`, `PublicAchievementPassportView.tsx`: Opt-in `academicLevel` & `academicMilestones` preview & public rendering.

## 2. Firebase Spark & Storage Impact
- **New Firestore collections**: **0**.
- **Permanent snapshot listeners / background polling added**: **0**.
- **Startup reads added**: **0** (retry reconciliation reads only local `ff_progression_retry_queue_v1_<uid>` and calls RPC only when failed items exist).
- **Explicit XP Award (`POST /api/gamification/award`) reads**: Reuses existing `hydrateUserGamificationFromFirestore` (`1` read on `gamification/state`), plus at most `1` point read on `users/{uid}/study_topics|tasks|focus_sessions/{sourceId}` ONLY when the source entity is missing from Express DB.
- Hunter state and Academic progression remain UID-scoped in `localStorage` (`ff_hunter_system_v1_<uid>`), explicitly labelled `owner-published` on public Passports.

## 3. Anti-Exploit & Failure Recovery
- Persistence-before-reward: Events fire only after `api.saveStudyTopic`, `api.recordStudyRecall`, `api.saveStudyGoal`, `api.updateTask`, or focus session persistence resolves.
- Failed consumer isolation: If Study RPG fails while Hunter succeeds, Study RPG does not mark `ff_study_rpg_processed_events_v1_<uid>` and `progressionDispatcher` queues the event locally; `retryPendingProgressionEvents` safely replays only the failed consumer while Hunter's `processedAcademicEventIds` ledger rejects duplicates.
- Google Sheets writeback runs in background and never rolls back persisted Study OS or progression state on failure.
