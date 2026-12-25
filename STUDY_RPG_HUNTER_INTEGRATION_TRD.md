# Study RPG + Hunter System Integration — TRD

## 1. Files Created & Modified
- **Created:**
  - `src/features/gamification/progressionEvents.ts`: Shared event contract (`VerifiedProgressionEvent`), schema validator (`validateProgressionEvent`), deterministic event ID builder (`buildStableProgressionEventId`), and isolated per-consumer dispatcher (`dispatchVerifiedProgressionEvent`).
  - `src/features/gamification/studyRpgConsumer.ts`: Study RPG consumer adapter (`processStudyRpgProgressionEvent`, `mapProgressionEventToStudyRpgAward`) backed by `api.awardXP` + UID-scoped local ledger (`ff_study_rpg_processed_events_v1_<uid>`).
  - `src/features/gamification/progressionDispatcher.ts`: Unified entry point (`emitVerifiedProgressionEvent`) + UI update event (`ff-progression-updated`).
  - `test/study_rpg_hunter_integration.test.ts`: Automated 18-requirement integration & anti-exploit test suite.
- **Modified:**
  - `src/features/gamification/hunterSystemEngine.ts`: Added `HunterAcademicProgression`, `HUNTER_ACADEMIC_REWARDS`, `recordVerifiedHunterProgressionEvent`, and `crossReferenceStudyRpgAchievements`.
  - `src/components/study/StudyView.tsx`: Wired topic completion/reopen, revision recall, and goal completion after persistence.
  - `src/context/AppContext.tsx` & `src/components/tasks/TaskManager.tsx`: Wired `STUDY_SESSION_COMPLETED` and `TASK_COMPLETED` into the unified progression pipeline.
  - `src/components/gamification/GamificationHubView.tsx` & `src/components/gamification/HunterSystemView.tsx`: Live refresh listener, achievement cross-reference, and cross-navigation controls.
  - `src/features/achievement-passport/types.ts`, `publicProjection.ts`, `AchievementPassportModuleView.tsx`, `PublicAchievementPassportView.tsx`: Optional owner-consented `academicLevel` & `academicMilestones`.

## 2. Firebase Spark & Storage Impact
- **New Firestore collections**: **0**.
- **Additional automatic Firestore reads/writes/listeners**: **0**.
- Hunter progression remains UID-scoped in `localStorage` (`ff_hunter_system_v1_<uid>`); Study RPG continues using existing `POST /api/gamification/award` (`awardAuthoritativeXP`) and real-data compute for authenticated users, and local-only calculation for Guests.

## 3. Anti-Exploit & Failure Recovery
- Events are dispatched **only after** `await api.saveStudyTopic`, `await api.recordStudyRecall`, `await api.saveStudyGoal`, `await api.updateTask`, or focus session save resolves.
- Failed `api.awardXP` does **not** record the event in Study RPG's local processed ledger, allowing safe retry without duplicating rewards in Hunter System (whose independent `processedAcademicEventIds` ledger rejects duplicates).
- Google Sheets writeback runs in background and never invalidates Study OS / RPG / Hunter completions on failure.
