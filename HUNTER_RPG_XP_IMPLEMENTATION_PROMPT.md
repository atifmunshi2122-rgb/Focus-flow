# FocusFlow — Hunter RPG XP Implementation Prompt

**Document Status:** Executable Implementation Blueprint Only (Do NOT execute until pending items in Section 8 of `HUNTER_RPG_XP_MASTER_SPEC_FINAL.md` are confirmed).  
**Repository:** `https://github.com/atifmunshi2122-rgb/Focus-flow`

---

## 1. Files to Inspect & Modify (Incremental Scope)
- `src/features/gamification/xp-calculator.ts` (Pomodoro `1 XP/min`, min `5m`, no upper cap)
- `src/features/gamification/reward-config.ts` (`UNIFIED_EXTRA_XP_REWARDS.study_revision: 10`)
- `src/features/gamification/unified/unifiedRpgEngine.ts` & `server/unifiedRpgServerService.ts` (central XP ledger, Double XP boost state, 4-Pomodoro `+25 XP` daily bonus, Custom/Preset workout calculators, Health Quest & Weekly Dungeon XP bridges)
- `server/routes/gamification.routes.ts` (server-derived validation for workouts, health quests, weekly dungeons, and Double XP activation)
- `src/lib/fitness/weeklyDungeonEngine.ts` (`+25 / +50 / +75` Hunter XP on `DUNGEON_REWARDS`)
- `src/lib/fitness/healthSystemEngine.ts` & `src/lib/fitnessEngine.ts` (Custom & Preset workout calculators, Quest claim -> Unified ledger)
- `src/features/gamification/hunterSystemEngine.ts` (gradual deprecation of `150 + INT*2` and `+100 XP` 4-Pomodoro bonus under feature flag)

---

## 2. Central XP Ledger & Event ID Design
All XP awards route through `server/unifiedRpgServerService.ts` with deterministic `eventId` keys stored in the idempotency ledger:
- Pomodoro: `pomodoro:<sessionId>` (prevents Study-minute double count)
- Pomodoro 4-Session Daily Bonus: `pomodoro_daily_bonus:<YYYY-MM-DD>`
- Study Topic Mastery: `study_topic_mastery:<topicId>`
- Study Revision: `study_revision:<topicId>:<occurrenceId>`
- Aggregate Daily Study Goal: `study_daily_goal:<YYYY-MM-DD>`
- Preset / Custom Workout: `workout:<workoutId>` (mutually exclusive: preset OR custom)
- Daily Health Quest: `health_quest:<YYYY-MM-DD>:<questId>`
- Weekly Dungeon: `weekly_dungeon:<weekStart>`

---

## 3. Incremental Implementation Tasks & Acceptance Criteria

1. **Pomodoro & Study XP (`xp-calculator.ts`, `reward-config.ts`):**
   - Update `calculateFocusSessionXP(mins)` to `mins < 5 ? 0 : Math.round(mins)` (no upper cap).
   - Update `study_revision` from `20` to `10`.
   - Add 4-session daily bonus (`+25 XP`, once/day regardless of duration) in `unifiedRpgServerService.ts`.
   - *Acceptance Criteria:* 25m = 25 XP; 300m = 300 XP; 4x25m = 125 XP; Study-linked Pomodoro awards `1 XP/min` once.
2. **Custom & Preset Workout Calculators (`fitnessEngine.ts`, `unifiedRpgServerService.ts`):**
   - Implement exact per-exercise rates (`Push-up 0.8`, `Squat 0.6`, `Pull-up 1.5`, `Plank 0.1/s`, `Running 10/km`, etc.), summing floating-point exercise XP and rounding once at workout total.
   - Implement Preset category rewards (`Strength 40`, `Home 15`, `Cardio 25`, `Mobility 5`, `Recovery 0`).
   - *Acceptance Criteria:* A workout cannot claim both preset and custom XP; incomplete exercises earn `0`.
3. **Daily Health Quests & Weekly Dungeon XP (`healthSystemEngine.ts`, `weeklyDungeonEngine.ts`):**
   - Bridge Daily Health Quest claims (`35/45/20/20/20/15`) and Weekly Dungeon clears (`+25/+50/+75` XP) to `unifiedRpgServerService` without altering Gaming Tokens or Boss Tickets.
   - *Acceptance Criteria:* `DAILY_XP_CAP = 260` applies only to Health System bookkeeping; Weekly Dungeon XP ignores INT/Double XP.
4. **Double XP Power-Up & Legacy Deprecation (After Confirming Pending Decisions):**
   - Implement `READY -> ACTIVE (30m)` boost state in `unifiedRpgServerService`, excluding Dungeons, Achievements, and Health Quests.
   - Gate legacy `hunterSystemEngine.ts` XP grants behind `UNIFIED_XP_ECONOMY_V2` feature flag with rollback capability.
   - *Acceptance Criteria:* Existing user XP, levels, ranks, achievements, tokens, stones, tickets, and loot remain 100% intact; historical events never re-award.

---

## 4. Verification & Test Suite Requirements
- **Unit Tests:** Fractional Custom Workout rounding, Preset vs Custom mutual exclusion, Pomodoro `1 XP/min` + `+25 XP` 4-session bonus, Study shared-event dedupe, Weekly Dungeon XP, Double XP exclusions.
- **Integration & Emulator Tests:** Concurrent/offline retry idempotency on `eventId`, cross-UID isolation, Firestore index verification for `unifiedRpgLedger` queries.
- **Browser E2E:** Complete Pomodoro, Custom Workout, and Health Quest flows verifying updated UI XP without regressions.
