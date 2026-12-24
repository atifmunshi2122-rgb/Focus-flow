# Fitness & Home Workout 2.0 — Initial System Audit

**Date:** 2026-12-24  
**Repository:** `https://github.com/atifmunshi2122-rgb/Focus-flow.git`  
**Target Branch:** `main`  
**Scope:** Audit existing Fitness & Home Workout modules before implementing Fitness Studio 2.0 (Phases 0–7).

## 1. Existing Functionality
- **Home Workout Hub (`HomeWorkoutHubView.tsx`)**:
  - 3-Ring Activity Hero & Readiness Score (`ActivityRingsHero.tsx`)
  - Interactive Muscle Recovery Body Map (`MuscleRecoveryBodyMap.tsx`)
  - 5 built-in zero-equipment guided routines (`HOME_ROUTINES`)
  - Full-screen Guided Workout Player (`GuidedWorkoutPlayer.tsx`) with Web Audio beeps & Web Speech API offline voice coach
  - Pure SVG Animated Posture Demos (`ExerciseVisualSvg.tsx`)
  - Custom Routine Builder (`HomeWorkoutExtras.tsx` → `CustomRoutineBuilder`) backed by 24 moves (`NO_GEAR_EXERCISE_LIBRARY`)
  - Weekly Split Planner & 12-Week Consistency Heatmap (`WeeklySplitAndHeatmap`)
  - Calisthenics Progression Ladder (`CALISTHENICS_LADDERS`)
  - 30-Day Home Challenges (`THIRTY_DAY_CHALLENGES`: Pushup, Plank, Squat)
  - Benchmark & Breathing (`BenchmarkAndBreathing`)
  - Nutrition & Sleep tracker (water, steps, sleep cycles, Indian meal presets)
  - Import Log Sheet modal (`UniversalSheetImportModal`)
- **Fitness Hub (`FitnessHubView.tsx`)**:
  - Diet / Nutrition Budget tab (`NutritionBudgetTab.tsx`)
  - Gym / Workout Logger, Rest Timer, HIIT/Tabata Timer, Desk Stretch Guide, Body Metrics, Sweat Equity savings goal integration, PR detection.

## 2. Existing Engines & Storage Contracts
| Engine | Storage Key Prefix | Notes |
|---|---|---|
| `src/lib/homeWorkoutEngine.ts` | `ff_home_workout_v1_<uid>` | Stores `sessions`, `calisthenicsPRs`, `challengeProgress`, `dailyLogs`, `waterGoalMl`, `stepsGoal`, `bodyProfile`, `soundMuted`, `voiceCoachEnabled`, `customRoutines`, `weeklyPlan`, `benchmarks`. |
| `src/lib/fitnessEngine.ts` | `ff_fitness_v1_<uid>` | Stores gym workouts, daily logs, weight/waist history, meal logs, sweat equity. |
| `src/lib/gamingZoneEngine.ts` | UID-scoped | Receives workout rewards via `creditWorkoutToGamingZone(uid, tokenReward, bossDmgTickets)` and `awardFitnessGamingBonus`. |

## 3. Missing Capabilities (Fitness 2.0 Scope)
1. **Smart Workout Studio (Phase 1)**: Environment/equipment-aware routine filtering, session duration calculator from actual steps, structured 6-stage flow preview, completion summary with skipped/completed counts, notes & idempotent session recording.
2. **Exercise Academy (Phase 2)**: Dedicated educational catalog with detailed form guides (starting position, sequence, breathing, common mistakes, safety notes, alternatives), search + multi-filter, bookmarks, personal notes, recently viewed, step-by-step SVG playback controls, and `Add to Custom Routine` integration.
3. **Mobility & Posture Studio (Phase 3)**: 7 mobility categories, short guided sessions, configurable desk-break reminder system with quiet hours / focus pause, mobility history calendar, and non-medical workstation ergonomics guide.
4. **Sports Activity Center (Phase 4)**: 12 sports categories + custom activities, optional sport-specific fields (Football, Badminton, Cricket, Cycling), session logger, weekly timeline, category breakdown, kept distinct from guided workout sessions.
5. **Fitness Quest & Achievement World (Phase 5)**: 5 quest categories, deterministic progress calculation, idempotent reward event tracking (`awardedEventIds`), Trophy Room / Gamification integration without duplicate XP economy.
6. **Recovery & Relaxation Center (Phase 6)**: Recovery dashboard reusing existing Muscle Recovery Map & sleep logs, Rest-Day Planner (no penalties for rest days), optional subjective recovery check-ins, Relaxation Studio with breathing/cool-down timer, unified chronological timeline.
7. **Offline Fitness Studio (Phase 7)**: Offline exercise/routine readiness indicator, UID-scoped offline session outbox with idempotency keys, reconnection detection & sync status, retry & conflict-safe deduplication.

## 4. Compatibility Risks & Mitigations
- **Risk:** Duplicate workout/reward counting when completing Studio sessions or Sports activities.  
  **Mitigation:** Use deterministic `sessionId` idempotency guards and keep `sportsSessions` / `mobilitySessions` separate from `HomeWorkoutStore.sessions`.
- **Risk:** Cross-user data leak on account switch.  
  **Mitigation:** Every new store uses `ff_fit2_<module>_v1_<uid>` and reloads when `activeUid` changes.
- **Risk:** Existing `HomeWorkoutHubView` tabs broken.  
  **Mitigation:** All 7 existing tabs (`workouts`, `builder`, `planner`, `ladder`, `challenges`, `benchmark`, `wellness`) remain untouched and accessible.
- **Risk:** Health/safety claims.  
  **Mitigation:** Zero medical claims, no body-size/weight achievements, clear "stop if you feel pain/dizziness" guidance, rest days celebrated with zero penalty.

## 5. Verification Note
- `node_modules` is not installed in the current local environment (`tsc`/`vite`/`tsx` binaries unavailable locally), so unit tests for all new deterministic engines will be executed directly via Node v22 (`node --input-type=module`), and full `npm run typecheck`, `npm test`, and `npm run build` will be explicitly reported as requiring `node_modules` / CI execution.
