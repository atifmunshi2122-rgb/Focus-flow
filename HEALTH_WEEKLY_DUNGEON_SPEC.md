# FocusFlow Health System — Weekly Dungeon Challenge Specification

**Engine:** `src/lib/fitness/weeklyDungeonEngine.ts`  
**UI (Lazy-Loaded):** `src/components/fitness/system/WeeklyDungeonView.tsx`  
**Persistence:** `HealthSystemState.weeklyDungeonsByWeek` (`ff_health_system_v2_${uid}`)

## 1. Weekly Boundaries & Difficulty
- Uses `getStartOfWeek(todayStr, tz)` (Monday) and `getEndOfWeek(todayStr, tz)` (Sunday) from `src/lib/dateTime.ts`.
- Difficulty (`NORMAL`, `HARD`, `ELITE`) is selected deterministically from verified prior-week workouts and Focus minutes (`resolveWeeklyDungeonDifficulty`).
- Never increases difficulty for missed goals and never requires daily exercise.

## 2. Objectives (4 Canonical Categories)
1. **Training Clearances:** Verified workouts (`2` / `3` / `4` per week).
2. **Focus Concentration:** Verified Focus Timer work minutes (`60` / `120` / `180` min).
3. **Health Consistency:** Active days with workout OR meeting `waterTargetMl` / `stepsTarget` (`3` / `4` / `5` days).
4. **Recovery Discipline:** `1` planned rest day (`RecoveryStore.restDays`) OR `7h+` sleep log.

## 3. Lifecycle & Rewards
- States: `LOCKED`, `AVAILABLE`, `ACTIVE`, `COMPLETED`, `FAILED`, `EXPIRED`. Past incomplete weeks transition to `EXPIRED` (never `FAILED` for missing a target).
- Rewards (`+25/+40/+60` Gaming Tokens and `+2/+3/+4` Boss Tickets) are granted once via `awardFitnessGamingBonus` + `fitnessStore.totalFitnessTokensEarned` when `status === 'COMPLETED' && !rewardClaimed`.
