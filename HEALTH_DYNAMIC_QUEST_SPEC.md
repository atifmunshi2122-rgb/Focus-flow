# FocusFlow Health System — Dynamic Quest Generator Specification

**Engine:** `src/lib/fitness/dynamicQuestEngine.ts`  
**UI:** `src/components/fitness/system/DynamicQuestBoard.tsx`  
**Persistence:** `HealthSystemState.dynamicQuestsByDate` (`ff_health_system_v2_${uid}`)

## 1. Deterministic Generation & Lifecycle
- Generated once per `todayStr` and persisted in `dynamicQuestsByDate[todayStr]` so React re-renders never regenerate or duplicate quests.
- Categories: `training`, `focus`, `health`, `discipline`.
- Difficulty (`EASY`, `NORMAL`, `CHALLENGING`) adapts deterministically from recent 7-day workouts, claimed quests, experience level, and planned rest days (`recoveryPlannedToday` swaps intense training for `EASY` mobility/recovery).
- Lifecycle states: `GENERATED`, `AVAILABLE`, `ACCEPTED`, `IN_PROGRESS`, `COMPLETED`, `CLAIMED`, `DISMISSED`, `EXPIRED`.

## 2. Verification & Reward Integrity
- Users cannot manually mark quests complete; progress and `COMPLETED` status are computed strictly from real `FitnessStore`, `HomeWorkoutStore`, `MobilityStore`, `FocusSessions`, and `Tasks`.
- Claiming a `COMPLETED` directive updates status to `CLAIMED` (preventing duplicate claims) and credits Gaming Tokens + 1 Boss Ticket via `awardFitnessGamingBonus` + `fitnessStore.totalFitnessTokensEarned`.
