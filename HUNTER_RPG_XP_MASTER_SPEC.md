# FocusFlow — Hunter RPG XP Master Specification

**Document Status:** Specification Only (Zero source-code, configuration, schema, or production data changes performed).  
**Specification Update:** Preset Workout XP values explicitly approved by the user; no application source code or runtime configuration changed.  
**Repository:** `https://github.com/atifmunshi2122-rgb/Focus-flow` (`feat/health-system-p0-p7` / `d9782cb`)

---

## 1. Executive Summary
This specification consolidates all user-approved XP rules for FocusFlow Hunter RPG and compares them against the actual codebase (`reward-config.ts`, `xp-calculator.ts`, `hunterSystemEngine.ts`, `unifiedRpgEngine.ts`, `unifiedRpgServerService.ts`, `healthSystemEngine.ts`, `weeklyDungeonEngine.ts`, `fitnessEngine.ts`). It establishes a single authoritative Hunter XP economy with strict event-ID idempotency, zero duplicate awards across modules, and non-destructive migration.

---

## 2. Current XP Architecture & 3. Existing Reward System Inventory

FocusFlow currently has **three separate XP/reward pathways**:
1. **Authoritative Server Unified RPG (`server/unifiedRpgServerService.ts`, `src/features/gamification/unified/unifiedRpgEngine.ts`, `src/features/gamification/reward-config.ts`, `src/features/gamification/xp-calculator.ts`)**:
   - `XP_REWARDS` (`reward-config.ts:7-14`): `task_completion: 10`, `focus_session: 20`, `topic_completion: 30`, `daily_goal: 25`, `streak: 30`, `achievement: 50`.
   - `STREAK_REWARDS` (`reward-config.ts:16-20`): `3d: 30`, `7d: 75`, `30d: 300`.
   - `UNIFIED_EXTRA_XP_REWARDS` (`reward-config.ts:24-27`): `study_revision: 20`, `habit_completion: 5`.
   - `calculateFocusSessionXP(durationMinutes)` (`xp-calculator.ts:70-74`): currently `0.8 XP/min` (min `5` min, e.g. `25m -> 20 XP`).
   - `unifiedRpgServerService.ts:103, 111`: enforces `xpMultiplier: 0` (no multipliers).
2. **Legacy Local Hunter System (`src/features/gamification/hunterSystemEngine.ts`)**:
   - `recordVerifiedFocusCompletion` (`lines 905-907`): awards `150 + state.stats.INT * 2` XP per Pomodoro, **doubled** when `doubleXpNextSession || auraActive`.
   - `syncAndClaimDailyQuests` (`line 1104`): awards `+100 XP` for 4/4 Pomodoros.
3. **Health System & Gaming Zone (`src/lib/fitness/healthSystemEngine.ts`, `weeklyDungeonEngine.ts`, `fitnessEngine.ts`)**:
   - `DAILY_XP_CAP = 260` (`healthSystemEngine.ts:170`).
   - Store items (`lines 644, 699, 1308`): grant `xpMultiplierPct: 10` / `25` on Health System XP (`line 1314`).
   - `evaluateDailyHealthQuests` (`lines 1096-1159`): `35` (Workout), `20` (Hydration), `45` (Walking), `20` (Mobility), `20` (Recovery/7h Sleep), `15` (Custom Objective).
   - `DUNGEON_REWARDS` (`weeklyDungeonEngine.ts:47-51`): awards `coins` (`25/40/60`) and `tickets` (`2/3/4`) with **no Hunter XP bonus yet**.
   - `awardFitnessGamingBonus` (`fitnessEngine.ts:668-684`): awards Gaming Zone `bonusTokens` and `ticketsEarnedThisWeek` (separate from Hunter XP).

---

## 4. Approved XP Configuration & 5. Proposed / Unconfirmed Configuration

### A. Pomodoro XP Rules
| Rule | Status | Current Implementation | Target Behavior |
|---|---|---|---|
| `1 verified active focus minute = 1 Hunter XP` (Option A) | **USER APPROVED** | `xp-calculator.ts:70-74` (`0.8 XP/min`) & `hunterSystemEngine.ts:905` (`150 + INT*2`) | `Math.round(verifiedMinutes * 1)` (`25m = 25`, `50m = 50`) |
| 4 completed Pomodoros daily bonus = `+25 XP` (1 session per completion regardless of duration) | **USER APPROVED** | `hunterSystemEngine.ts:1104` (`+100 XP`) | `+25 XP` once per local day |
| Break duration gives `0 XP`; duplicate session rewards prohibited | **USER APPROVED** | `server/gamificationService.ts:423` & `xp-calculator.ts` | Preserved |
| 5-minute minimum & 240-minute session cap | **PENDING USER CONFIRMATION** | `xp-calculator.ts:72` (`< 5` min -> `0 XP`) | Confirm `min=5m`, `max=240m` |

### B. Study XP Rules
| Activity | Target XP | Status | Current Implementation |
|---|---:|---|---|
| Verified active study minute | `1` | **USER APPROVED** | `calculateFocusSessionXP` (`0.8/min`) |
| Master a new topic (`theory && practice` first time) | `30` | **USER APPROVED** | `reward-config.ts:10` (`30 XP`) — **CURRENT IMPLEMENTATION** |
| Complete a verified revision occurrence | `10` | **USER APPROVED** | `reward-config.ts:25` (`study_revision: 20` — requires change `20 -> 10`) |
| Aggregate daily study goal (once/day across all subjects) | `25` | **USER APPROVED** | `reward-config.ts:11` (`daily_goal: 25`) |
| 3-day / 7-day / 30-day study streak | `30 / 75 / 300` | **USER APPROVED** | `reward-config.ts:16-20` (`3: 30, 7: 75, 30: 300`) |

**Shared-Event Accounting Rule (Study + Pomodoro):** A Pomodoro session linked to Study OS carries one canonical `sourceSessionId` / `eventId` and awards `1 XP/min` **once** (never both Focus XP and Study-minute XP for the same minutes).

---

## 6. Custom Workout XP Rules (**USER APPROVED**)
- **Strength & Bodyweight (XP/rep):** Push-up `0.8`, Squat `0.6`, Sit-up `0.6`, Pull-up `1.5`, Lunge `0.5`, Burpee `1.2`, Jumping Jack `0.25`, Mountain Climber `0.2`.
- **Static (XP/sec):** Plank `0.1/s`, Wall Sit `0.1/s`.
- **Mobility (XP/min):** Stretching `0.5/min`, Yoga `0.5/min`.
- **Cardio (XP/km):** Running `10/km`, Cycling `3/km`, Walking `2/km`.
- **Formula:** `Exercise XP = Completed Units * Approved Rate` (multiply `sets * reps` for rep exercises). Sum all completed exercises in the workout with full floating-point precision and **round only once at the final workout total**.
- **Current Status:** **NOT IMPLEMENTED** in `fitnessEngine.ts` / `healthSystemEngine.ts`.

---

## 7. Preset Workout XP Rules (**USER APPROVED**)
- **Categories (**USER APPROVED**):** `Strength Training`, `Home Workout`, `Cardio`, `Mobility & Recovery`, `Custom Workout`.
- **Approved Preset XP:** Strength Training `40 XP`, Home Workout `15 XP`, Cardio `25 XP`, Mobility & Stretching `5 XP` per verified completed preset workout session.
- **Rules (**USER APPROVED**):** Walking belongs to Cardio; planned Recovery Days award `0 Exercise XP` and never penalize; an activity cannot earn both Preset and Custom Workout XP.
- **Reward model:** Preset workouts receive one fixed category reward per verified completed session, regardless of session duration or number of exercises. The approved per-exercise formula applies only to user-created Custom Workouts.
- **Current Status:** These values are user-approved in this specification but **NOT IMPLEMENTED** in the application. Existing preset workout templates and their Gaming Token / Boss Ticket rewards must be preserved and reconciled with the canonical Hunter XP ledger during implementation.

---

## 8. Daily Health Quest Rewards
- **Separation Rule (**USER APPROVED** — Option A):** Activity XP and Daily Health Quest bonus XP are separate rewards; Hydration is a Health Quest (not Exercise); Recovery/Sleep Quest remains eligible on planned Recovery Days.
- **Proposed Quest Bonuses (**PROVISIONALLY ACCEPTED** / **CURRENT IMPLEMENTATION** in `healthSystemEngine.ts:1096-1159`):** Workout `35 XP`, Walking Goal `45 XP`, Hydration Target `20 XP`, Mobility Session `20 XP`, Recovery / 7h Sleep `20 XP`, Custom Objective `15 XP`.
- **Required Change:** Wire verified Daily Health Quest claims into the single authoritative XP ledger instead of local-only `HealthSystemState` XP.

---

## 9. Weekly Dungeon Rewards (**USER APPROVED**)
- **Difficulty Tiers (`weeklyDungeonEngine.ts:47-51`):**
  - `NORMAL` (2 workouts): `+25 Hunter XP` (**NOT IMPLEMENTED** in `DUNGEON_REWARDS`) + `25 Gaming Tokens`, `2 Boss Tickets` (**CURRENT IMPLEMENTATION**)
  - `HARD` (3 workouts): `+50 Hunter XP` (**NOT IMPLEMENTED**) + `40 Gaming Tokens`, `3 Boss Tickets`
  - `ELITE` (4 workouts): `+75 Hunter XP` (**NOT IMPLEMENTED**) + `60 Gaming Tokens`, `4 Boss Tickets`
- **Rules:** Once per weekly cycle, uses verified workout IDs, zero Double XP or INT multipliers, no difficulty manipulation, planned recovery days never penalize.

---

## 10. Achievement & Streak Rewards
- `ACHIEVEMENT_CATALOG` (`reward-config.ts:95+`): 110 deterministic achievements (**PROVISIONALLY ACCEPTED**).
- **Conflicts Identified:**
  1. `hunterSystemEngine.ts:905-906` applies `INT * 2` and `doubleXpNextSession` (`2x`) multipliers, conflicting with Unified RPG (`xpMultiplier: 0`).
  2. `healthSystemEngine.ts:644, 699, 1308, 1314` applies Store `xpMultiplierPct` (`+10%` / `+25%`) and `DAILY_XP_CAP = 260`.

---

## 11. Verified XP Calculation Examples

| Scenario | Calculation | Total Hunter XP |
|---|---|---:|
| 1. One 25m Pomodoro | `25 min * 1 XP/min` | **25 XP** |
| 2. Four 25m Pomodoros + Daily Bonus | `(4 * 25) + 25 bonus` | **125 XP** |
| 3. 1h Study (Pomodoro-linked) + 1 New Topic Mastery + 1 Revision | `60 (shared active mins) + 30 (topic) + 10 (revision)` | **100 XP** (zero double-count of 60m) |
| 4. Custom Workout: 3x15 Push-ups (`45 * 0.8 = 36`), 3x20 Squats (`60 * 0.6 = 36`), 60s Plank (`60 * 0.1 = 6`), 15m Yoga (`15 * 0.5 = 7.5`) | `36 + 36 + 6 + 7.5 = 85.5 -> round once` | **86 XP** |
| 5. Preset Strength Workout + Workout Daily Quest | `40 (user-approved preset) + 35 (quest bonus)` | **75 XP** (independently eligible) |
| 6. Weekly Dungeon Cleared (Hard, 3 workouts) | `+50 Hunter XP` (+ `40 Tokens`, `3 Boss Tickets` separate) | **+50 XP** (on top of workout XP) |
| 7. Mobility Session (20m Stretching custom vs preset) | Custom `20 * 0.5 = 10 XP` (or Preset `5 XP`) + Mobility Quest `20 XP` | **30 XP** (or **25 XP**) |
| 8. Walking 3 km + Walking Goal Quest | `3 * 2 = 6 XP` (Cardio) + `45 XP` (Quest bonus) | **51 XP** (independently eligible) |

---

## 12. Duplicate Reward Prevention & 13. Legacy vs Unified Conflicts
- **Mandatory Single Ledger (`server/unifiedRpgServerService.ts`):** Every award must use deterministic `eventId` keys (`pomodoro:<sessionId>`, `study_topic:<topicId>`, `revision:<occurrenceId>`, `workout:<workoutId>`, `health_quest:<date>:<questId>`, `weekly_dungeon:<weekStart>`).
- **Currency Separation:** Never add or convert between `Hunter XP`, `Gaming Tokens`, `Shadow Stones`, `Boss Tickets`, `Loot`, and `Skill Points`.

---

## 14. Security, 15. Database/Events, 16. Migration & 17. Testing
- **Security:** Server derives durations, completion status, and exercise/quest eligibility from persisted records (`gamification.routes.ts:324-385`), never trusting client-supplied `xp` or `verified` flags.
- **Migration Strategy:** Preserve existing `totalXP`, `level`, `rankStageId`, achievements, tokens, tickets, and loot verbatim; apply new XP rates forward-only using `eventId` idempotency so historical events never re-award; maintain rollback via feature flag.
- **Testing Requirements:** Unit tests for fractional custom workout rounding, Pomodoro `1 XP/min` + 4-session `+25 XP`, Study shared-event dedupe, Weekly Dungeon XP, and emulator tests for concurrent/offline retries.

---

## 18. Unresolved Decisions (**PENDING USER CONFIRMATION**)
1. Finalize Pomodoro minimum qualifying duration (`5 min`) and maximum single-session cap (`240 min`).
2. Confirm deprecation or redesign of `doubleXpNextSession` (`2x`), `INT * 2` XP bonus, and Health Store `xpMultiplierPct` (`+10%` / `+25%`).
3. Confirm whether `DAILY_XP_CAP = 260` applies only to Health System quests/workouts or globally.
4. Confirm weekly/monthly XP caps (if any) and Achievement XP vs Activity XP stacking rules.

---

## 19. Final Implementation Roadmap
1. Resolve the remaining pending decisions in Section 18 (Preset Workout XP is already user-approved).
2. Update `xp-calculator.ts` (`1 XP/min`), `reward-config.ts` (`study_revision: 10`), and `weeklyDungeonEngine.ts` (`+25/+50/+75 XP`).
3. Implement Custom Workout rate calculator & Health Quest -> Unified RPG `eventId` bridge.
4. Route legacy `hunterSystemEngine.ts` XP grants through Unified RPG server ledger (`xpMultiplier: 0`) with non-destructive baseline preservation.
5. Add unit + integration + emulator regression tests.
