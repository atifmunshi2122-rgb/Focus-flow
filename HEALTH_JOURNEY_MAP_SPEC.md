# FocusFlow Health System — Hunter Journey Map Specification

**Engine:** `src/lib/fitness/hunterJourneyEngine.ts`  
**UI (Lazy-Loaded):** `src/components/fitness/system/HunterJourneyMapView.tsx`  
**Persistence:** `HealthSystemState.persistedMilestoneDates` (`ff_health_system_v2_${uid}`)

## 1. Stages & Milestones (18 Canonical Milestones)
- **Stage 01 — Awakening:** `jm_init` (System Calibration), `jm_awakened` (Hunter Awakening), `jm_first_activity` (First Signal Recorded)
- **Stage 02 — First Steps:** `jm_first_workout`, `jm_first_focus`, `jm_first_quest`
- **Stage 03 — Training Development:** `jm_workouts_5`, `jm_benchmark`, `jm_mobility`
- **Stage 04 — Discipline:** `jm_streak_3`, `jm_quests_10`, `jm_recovery`
- **Stage 05 — Boss Challenges:** `jm_boss_1`, `jm_boss_3`, `jm_boss_all`
- **Stage 06 — Hunter Advancement:** `jm_level_5`, `jm_rank_d`, `jm_ach_5`

## 2. Data Integrity Guarantees
- Derives status strictly from canonical `FitnessStore`, `HomeWorkoutStore`, `MobilityStore`, `RecoveryStore`, `FocusSessions`, `HunterState`, and `HealthSystemState`.
- Never fabricates historical dates (`completedAt: null` when unrecorded).
- Preserves completed milestones in `persistedMilestoneDates` so ordinary page refreshes never regress completed nodes.
- Never awards XP, tokens, or achievements simply by rendering a node.
