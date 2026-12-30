# FocusFlow Hunter RPG — XP Architecture Master Specification

**Status:** Final Design Specification — 100/100 decisions **USER APPROVED**, plus Supplemental Decisions **S1** and **S2** **USER APPROVED**  
**Approval Date:** 30 December 2026  
**Implementation Status:** **NOT IMPLEMENTED** as a whole. Only Stage A (`feat/hunter-xp-stage-a` / `2540518`) has partial server scaffolding, which currently holds a **FAIL** verdict in `STAGE_A_FINAL_CODE_REVIEW.md`. Stages B–F and the Global Fresh-Start Progression Reset are **NOT IMPLEMENTED** and **NOT AUTHORIZED** for execution.  
**Repository:** `https://github.com/atifmunshi2122-rgb/Focus-flow` (`Focus-flow-ai-lock`)  

---

## Status Legend

- **USER APPROVED**: Product rule explicitly approved by the user in the 100-decision set or supplemental decisions S1/S2.
- **IMPLEMENTED**: Verified present and passing in the repository codebase.
- **PARTIAL (STAGE A FAIL)**: Partially scaffolded in commit `2540518`, blocked by `STAGE_A_FINAL_CODE_REVIEW.md` findings.
- **NOT IMPLEMENTED**: Approved in specification only; not yet built in source code.
- **PENDING**: Engineering or remaining design detail to resolve before implementation.

---

## 1. Purpose and Implementation Boundary

This document is the single authoritative source of truth for the FocusFlow Hunter RPG XP architecture. It consolidates the 100 user-approved decisions, Supplemental Decision **S1 (Global Fresh-Start Progression Reset)**, Supplemental Decision **S2 (Dynamic Habit XP Pool)**, Double XP behaviour, Health XP cap, offline/session integrity, migration safety, and acceptance criteria.

**Boundary:** Approval of this specification is **not** permission to modify source code, database schemas, or production data, nor to execute any migration or deployment.

---

## 2. Core Principles (**USER APPROVED**)

1. One canonical, server-authoritative XP ledger. (**PARTIAL — Stage A FAIL**)
2. XP comes from verified, eligible events, with stable unique event IDs and permanent idempotent award handling. (**PARTIAL — Stage A FAIL**)
3. **Global Fresh-Start Cutover (**USER APPROVED — NOT IMPLEMENTED**):** At the new Hunter RPG cutover, every existing user receives the approved global fresh start: all current XP balance projections = `0`, Level = `1`, all current achievement unlock flags/lists = **LOCKED**, and Rank/stage recomputed from the zero-XP Level 1 baseline. Historical XP ledger entries and achievement audit records remain immutable; wallet, coins, tokens, tickets, inventory, purchases, and unrelated user data are preserved.
4. Do not double-award an activity through overlapping modules or legacy reward paths. (**NOT IMPLEMENTED**)
5. Double XP affects only its approved eligible activity allowlist. (**NOT IMPLEMENTED**)
6. The `260 XP` daily cap is a Health-only cap, never a global Hunter XP cap. (**NOT IMPLEMENTED** in canonical ledger; legacy Health bookkeeping only)
7. Offline activity may continue locally, but offline XP remains `Pending` until server validation succeeds. (**NOT IMPLEMENTED**)
8. Preserve original ledger records; corrections use compensating adjustment events rather than destructive edits. (**PARTIAL — Stage A FAIL**)
9. No global daily, weekly, or monthly Hunter XP cap. (**USER APPROVED**)
10. All daily boundaries use the account's configured timezone and server-authoritative time. (**NOT IMPLEMENTED** across all XP writers)

---

## 3. Reward Catalogue and XP Calculation

### 3.1 Pomodoro / Focus (**USER APPROVED — NOT IMPLEMENTED**)

- Reward: **1 XP per completed verified active minute**. (Current legacy `xp-calculator.ts`: `0.8 XP/min`; `hunterSystemEngine.ts`: `150 + INT*2` — **NOT IMPLEMENTED**).
- Minimum qualifying completed session: **5 verified active minutes**.
- Maximum duration: **unlimited**; no arbitrary 240-minute cap.
- Whole-minute rule: Only whole completed active minutes count. Discard remaining seconds; do not round and do not award fractional XP. Formula: `floor(verified_active_seconds / 60)`, subject to the 5-minute minimum.
- Explicit pause time, break time, sleep/suspend time, and unverified crash/disconnect gaps earn `0 XP`.
- Unlimited explicit pause/resume cycles are allowed.
- A valid running timer may continue earning in a background tab. Do not auto-pause solely because there is no keyboard/mouse input.
- If stopped early, actual verified whole active minutes still earn Base XP if `>= 5` minutes qualify.
- A stopped-early session counts toward the daily four-session bonus only when the user explicitly marks it completed and it meets the 5-minute minimum.
- Pomodoro and Focus sessions both count as qualifying sessions for the daily session bonus.
- Four qualifying completed Pomodoro/Focus sessions in one account-local day award **+25 XP once per day**, automatically on completion of the fourth qualifying session (legacy `+100 XP` in `hunterSystemEngine.ts` must be retired).
- Eight or more qualifying sessions do not create another daily bonus; `+25 XP` is awarded at most once per local day.

### 3.2 Study (**USER APPROVED — NOT IMPLEMENTED**)

- Reward: **1 XP per completed verified active minute** (minimum **1 whole verified active minute**; discard leftover seconds).
- Valid Study sessions may earn XP in a background tab; stopping early earns actual verified whole active minutes.
- First-time mastery of a unique topic: **+30 XP**, once per unique Topic ID (`reward-config.ts:10` already uses `30`, but must route through canonical Stage B ledger).
- Verified scheduled revision occurrence: **+10 XP** per genuine scheduled occurrence (current `reward-config.ts:25` has `study_revision: 20` — **NOT IMPLEMENTED**). Overdue scheduled revisions still earn `+10 XP` when actually completed.
- Daily Study Goal completion: **+25 XP**, once per local day across all subjects; target is snapshotted at the start of the local day.
- Study streak day requirement: at least **5 verified active minutes** in the local day.
- Study streak rewards: 3 days = **30 XP**; 7 days = **75 XP**; 30 days = **300 XP** (may recur in a new streak cycle).
- **Shared-Event Rule:** If a Pomodoro is linked to Study OS, the canonical activity event is `pomodoro:<sessionId>` and active-minute XP is awarded **once** (never both Focus and Study minute XP).

### 3.3 Preset Workouts (**USER APPROVED — NOT IMPLEMENTED**)

Award one fixed category reward per completed preset session, regardless of duration or number of exercises, only when all required exercises are complete:

| Preset Category | XP per Completed Session | Status |
|---|---:|---|
| Strength Training | 40 | **USER APPROVED / NOT IMPLEMENTED** |
| Home Workout | 15 | **USER APPROVED / NOT IMPLEMENTED** |
| Cardio (including walking) | 25 | **USER APPROVED / NOT IMPLEMENTED** |
| Mobility & Stretching | 5 | **USER APPROVED / NOT IMPLEMENTED** |
| Planned Recovery Day | 0 | **USER APPROVED / NOT IMPLEMENTED** |

- Incomplete preset workouts earn `0 XP`; planned recovery days award `0 Exercise XP` and never penalize.
- Pressing Complete alone is insufficient if prescribed exercises/structure are unmet.
- Modifying a preset's prescribed structure/exercises converts it into a Custom Workout; cloning a preset creates a Custom Workout unless it retains the official preset ID.
- One workout activity cannot receive both Preset and Custom workout rewards.

### 3.4 Custom Workouts (**USER APPROVED — NOT IMPLEMENTED**)

Custom XP is calculated from completed exercise units only. Incomplete exercises/sets earn `0`. Manual reps, sets, durations, and distances are accepted with server-side sanity validation (GPS optional).

| Exercise | Rate | Status |
|---|---:|---|
| Push-up | 0.8 XP / rep | **USER APPROVED / NOT IMPLEMENTED** |
| Squat | 0.6 XP / rep | **USER APPROVED / NOT IMPLEMENTED** |
| Sit-up | 0.6 XP / rep | **USER APPROVED / NOT IMPLEMENTED** |
| Pull-up | 1.5 XP / rep | **USER APPROVED / NOT IMPLEMENTED** |
| Lunge | 0.5 XP / rep | **USER APPROVED / NOT IMPLEMENTED** |
| Burpee | 1.2 XP / rep | **USER APPROVED / NOT IMPLEMENTED** |
| Jumping Jack | 0.25 XP / rep | **USER APPROVED / NOT IMPLEMENTED** |
| Mountain Climber | 0.2 XP / rep | **USER APPROVED / NOT IMPLEMENTED** |
| Plank | 0.1 XP / second | **USER APPROVED / NOT IMPLEMENTED** |
| Wall Sit | 0.1 XP / second | **USER APPROVED / NOT IMPLEMENTED** |
| Stretching | 0.5 XP / minute | **USER APPROVED / NOT IMPLEMENTED** |
| Yoga | 0.5 XP / minute | **USER APPROVED / NOT IMPLEMENTED** |
| Running | 10 XP / km | **USER APPROVED / NOT IMPLEMENTED** |
| Cycling | 3 XP / km | **USER APPROVED / NOT IMPLEMENTED** |
| Walking | 2 XP / km | **USER APPROVED / NOT IMPLEMENTED** |

- Sum all completed exercise units with full floating-point precision and **round once at the final workout total** (do not round each set independently).
- Any positive completed exercise units qualify (no 5 XP minimum).
- Each workout uses exactly one reward method: Preset OR Custom. Store the reward-rate version used by each workout for reproducibility.

### 3.5 Daily Health Quest Bonuses (**USER APPROVED — NOT IMPLEMENTED in Canonical Ledger**)

Quest XP is an additional bonus on top of underlying eligible activity XP, claimable once per account-local day:

| Quest | Bonus XP | Status |
|---|---:|---|
| Complete Workout | 35 | **USER APPROVED / NOT IMPLEMENTED in canonical ledger** |
| Walking Goal | 45 | **USER APPROVED / NOT IMPLEMENTED in canonical ledger** |
| Hydration Target | 20 | **USER APPROVED / NOT IMPLEMENTED in canonical ledger** |
| Mobility Session | 20 | **USER APPROVED / NOT IMPLEMENTED in canonical ledger** |
| Recovery / 7h Sleep | 20 | **USER APPROVED / NOT IMPLEMENTED in canonical ledger** |
| Custom Objective | 15 | **USER APPROVED / NOT IMPLEMENTED in canonical ledger** |

- Self-report/check-in is accepted with server plausibility checks (wearables/sensors optional).
- Walking Goal is configurable by steps or distance; Hydration uses ml; Custom Objective/target is fixed at start of local day.
- Mobility requires a qualifying Mobility preset or `>= 5` minutes verified Custom Mobility/Yoga/Stretching.
- Recovery/Sleep quest remains eligible on planned recovery days even though exercise XP is `0`.

### 3.6 Weekly Dungeon Rewards (**USER APPROVED — Hunter XP NOT IMPLEMENTED**)

Preserve existing currencies (`weeklyDungeonEngine.ts:47-51`) and add the approved Hunter XP bonus:

| Difficulty | Qualifying Workouts Required | Hunter XP Bonus | Existing Tokens | Existing Tickets | Status |
|---|---:|---:|---:|---:|---|
| Normal | 2 | 25 | 25 | 2 | **XP NOT IMPLEMENTED** |
| Hard | 3 | 50 | 40 | 3 | **XP NOT IMPLEMENTED** |
| Elite | 4 | 75 | 60 | 4 | **XP NOT IMPLEMENTED** |

- Each Workout ID counts once per weekly cycle; difficulty locks after the first qualifying workout; incomplete progress does not carry across Monday `00:00` local reset.
- Auto-awards on completion; attributed to completion date; excluded from Double XP, INT multipliers, and the 260 Health XP cap.

### 3.7 Dynamic Habit Tracker XP (**USER APPROVED — Supplemental S2 — NOT IMPLEMENTED**)

Replaces legacy flat `5 XP` (`UNIFIED_EXTRA_XP_REWARDS.habit_completion: 5`):

- Let `H` = number of qualifying Habits **actually completed** by the user on one account-local day (never created/configured habits).
- **Per-habit XP:** `min(5, 100 / H)` when `H > 0`; otherwise `0`.
- **Total daily Habit XP:** `min(5 * H, 100)` (daily maximum **100 XP**).
- **Examples:** `H=1 -> 5 XP`; `H=10 -> 50 XP`; `H=20 -> 100 XP`; `H=25 -> 100 XP total (4 XP/habit)`; `H=100 -> 100 XP total (1 XP/habit)`.
- **Rules:**
  - Duplicate completion of one Habit on the same local day cannot award XP twice.
  - Habit tracking itself has no artificial limit.
  - Habit Completion is **excluded from Double XP** and is **separate from the 260 XP Health cap** (uses its own 100 XP local-day pool).
  - Habit Streak rewards must remain distinct from Study Streak rewards unless separately approved (no Habit Streak milestone XP values are currently approved).
  - **Append-Only Settlement Requirement (**PENDING engineering precision spec**):** Provisional intra-day XP may be shown in UI, but final daily allocation must settle deterministically against the full qualifying completion count for that account-local day (`habit_daily_pool:<YYYY-MM-DD>` / `habit_completion:<YYYY-MM-DD>:<habitId>`) using append-only ledger/adjustment mechanics without rewriting confirmed rows or altering the `100 XP` maximum.

---

## 4. Double XP Power-Up (**USER APPROVED — NOT IMPLEMENTED**)

### 4.1 Duration & Allowlist
- Duration: **30 accumulated eligible active minutes** (not wall-clock time).
- **Eligible Allowlist (exact):** (1) Pomodoro / Focus sessions, (2) Study sessions, (3) Preset Workouts, (4) Custom Workouts.
- **Excluded:** Task Completion, Habit Completion, Topic Mastery, Study Revision, Daily Study Goal, Daily Health Quests, Achievement bonuses, Streak bonuses, Weekly Dungeon bonuses.
- No multiplier stacking permitted.

### 4.2 State Machine & Splitting
- Activation sets boost to `READY` (consumes `0` duration). Countdown starts when first eligible activity begins.
- If activated mid-session, only eligible active time *after* activation timestamp is doubled.
- If boost expires mid-session, session continues uninterrupted and reward splits proportionally (`boosted_mins * 2 + unboosted_mins * 1`).
- Pause/break/sleep/suspend time never consumes boost.
- Only one charge may be `READY` or `ACTIVE` at a time; unused charges are retained, never auto-activated.
- Carries across local midnight; continues consuming during eligible Health workouts even if the 260 Health cap is full.

### 4.3 Persistence & Global Concurrency
- Store `READY`/`ACTIVE` state and remaining accumulated duration server-side; survive refresh, restart, and device changes.
- Only one eligible activity may be active globally per account across devices (**PARTIAL — Stage A FAIL** in `acquireGlobalActiveSessionLock` / `transitionGlobalActiveSessionLock`).

### 4.4 Legacy Multiplier Retirement (**USER APPROVED — NOT IMPLEMENTED**)
- Retire `INT * 2` XP effect (preserve INT stat); Monarch Aura remains cosmetic only (`0 XP`).
- Retire `doubleXpNextSession`.
- Retire Health Store `10%` / `25%` XP multiplier effects and convert to equivalent non-XP utility perks while preserving tier, ownership, and purchase history. No future XP multiplier items in Health Store.

---

## 5. Health XP Cap & Date Attribution (**USER APPROVED — NOT IMPLEMENTED in Canonical Ledger**)

- `DAILY_XP_CAP = 260` applies **only** to Health XP (Preset Workouts + Custom Workouts + Daily Health Quest bonuses).
- Pomodoro/Focus, Study, Habits, Streaks, and Weekly Dungeon XP are **outside** the 260 cap.
- Order: `Base XP -> Double XP (if eligible) -> Remaining Health Cap` (chronological completion order). If remaining cap < reward, award remaining capacity.
- Resets at account-local midnight using server-authoritative time. Entire Workout, Pomodoro, and Health Quest rewards attribute to their completion local day.

---

## 6. Offline Activity, Sync & Recovery (**USER APPROVED — NOT IMPLEMENTED**)

- Offline eligible sessions continue locally with **15-second IndexedDB checkpoints** and monotonic + wall-clock signals.
- XP displays as `Pending` until server sequence/plausibility validation and ledger confirmation succeed.
- Durable queue retries with exponential backoff; persistent/validation failures or >30-day queued records move to `Needs Attention` (never silently deleted).
- Restricted user self-recovery cannot alter Start/Pause/Resume/Complete timestamps, verified active duration, XP amount, or `eventId`.
- Crash recovery shows `Interrupted Session`; requires explicit manual Resume (no auto-resume); crash gap earns `0 XP` and consumes `0` Double XP; abandonment awards Base XP if `>= 5` verified active minutes (no daily completed-session bonus).

---

## 7. Approved Decisions 1–100 + Supplemental Decisions S1–S2

All 100 base decisions (1–100) and Supplemental Decisions S1–S2 are **USER APPROVED**:

### Decisions 1–10 — Core Reward Model & Double XP
1. Pomodoro/Focus: 1 XP/verified active min, min 5m, no max cap; 4 qualifying sessions = +25 XP once/local day.
2. Study: 1 XP/verified active min; topic mastery +30; revision +10; daily goal +25 once/day; streaks 30/75/300 (3/7/30d).
3. Preset workouts: Strength 40, Home 15, Cardio 25, Mobility 5, Planned Recovery 0 XP.
4. Custom workout rates per Section 3.4; sum completed units and round once at workout total.
5. Daily Health Quests: Workout 35, Walking 45, Hydration 20, Mobility 20, Recovery/Sleep 20, Custom 15 XP.
6. Weekly Dungeon bonus XP: Normal 25, Hard 50, Elite 75 (preserving existing currencies).
7. Double XP: 30 accumulated eligible active minutes; `READY` until eligible activity starts.
8. Mid-session expiry splits boosted vs normal active minutes; session continues.
9. Mid-session activation applies only to post-activation eligible active time.
10. Allowlist: Pomodoro/Focus, Study, Preset Workout, Custom Workout only.

### Decisions 11–20 — Legacy XP, Caps & Date Boundaries
11. Retire `INT * 2` XP; preserve INT; Monarch Aura cosmetic only.
12. Retire `doubleXpNextSession`; 30m Double XP is sole boost system; no stacking.
13. Convert Health Store 10%/25% XP items to non-XP perks; preserve purchases/ownership.
14. Minute-based XP uses `floor` (whole completed active minutes only).
15. Daily Health cap = 260 XP (Health-only, not global).
16. Health cap includes Preset/Custom Workouts & Daily Health Quests only.
17. Partial cap capacity awarded when remaining cap < reward.
18. Apply Double XP before Health cap enforcement.
19. Double XP consumes during eligible Health activity even when Health cap is full.
20. Health cap resets at account-local midnight using server time.

### Decisions 21–30 — Attribution, Double XP Lifecycle, Offline & Crash
21. Entire Workout XP attributed to completion local day.
22. Daily Pomodoro count attributed to completion local day.
23. Entire Pomodoro Base XP attributed to completion local day.
24. Double XP carries across midnight; daily counters/cap reset separately.
25. At most one Double XP charge `READY`/`ACTIVE`; unused charges retained.
26. `READY` state has no wall-clock expiry.
27. `READY`/`ACTIVE` state persists server-side across refresh/restart/devices.
28. One global eligible active session per account across devices.
29. Offline eligible activity queues locally and syncs when online.
30. Server validates offline Start/Pause/Resume/Complete sequence, plausibility, and IDs.

### Decisions 31–40 — Recovery & Offline Session Security
31. Recovered Pomodoro retains same session ID; verified minutes aggregate.
32. Manual Resume required; no auto-resume.
33. Resolve interrupted session before starting another eligible session.
34. Abandonment awards Base XP if `>= 5` verified minutes; no daily completion bonus.
35. Offline checkpoints persist every 15 seconds.
36. Validate per-session sequence; missing events require wait/recovery.
37. Offline records >30 days move to `Needs Attention` (no auto-delete).
38. Adaptive multi-signal clock validation (monotonic + wall + history).
39. Global session lock persists until sync or explicit recovery/abandon.
40. Interrupted sessions have no automatic expiry.

### Decisions 41–50 — Pomodoro / Focus Behaviour
41. Early Stop earns verified whole active minutes if `>= 5m`.
42. Early-stopped session counts toward daily bonus only if explicitly marked completed and `>= 5m`.
43. Unlimited explicit pauses; paused time earns `0 XP` and consumes `0` Double XP.
44. Valid running Pomodoro earns in background tab.
45. Sleep/suspend time excluded.
46. No inactivity auto-pause from lack of input alone.
47. +25 daily bonus auto-awards on 4th qualifying session completion.
48. +25 daily bonus awarded at most once per local day.
49. Both Pomodoro and Focus count toward 4-session bonus.
50. Custom Pomodoro duration allowed from 5m upward, no max cap.

### Decisions 51–60 — Study Behaviour
51. Study minimum = 1 completed verified active minute.
52. Valid Study earns in background tab.
53. Early-stopped Study earns verified whole active minutes.
54. Topic mastery requires user mark + server verification.
55. Topic mastery pays once per unique Topic ID.
56. Revision XP applies to verified completed scheduled occurrences.
57. Overdue revision remains eligible for +10 XP.
58. Daily Study Goal target snapshotted at start of local day.
59. Study streak day requires `>= 5` verified active minutes.
60. 3/7/30d streak bonuses can recur in a new streak cycle.

### Decisions 61–70 — Workout Behaviour
61. Preset completes only when all required exercises complete.
62. Incomplete Preset earns `0` fixed category XP.
63. Modifying preset structure/exercises makes it Custom Workout.
64. Cloned preset is Custom unless retaining official preset ID.
65. Custom Workout rewards completed units only.
66. Manual reps/sets/duration/distance accepted with server sanity checks.
67. Manual distance accepted; GPS optional.
68. Any positive completed custom units qualify (no 5 XP min).
69. Each activity uses Preset OR Custom, never both.
70. Save reward-rate version with each Workout.

### Decisions 71–80 — Health Quest Behaviour
71. Self-report accepted with server plausibility checks; sensors optional.
72. Complete Workout Quest satisfied by any qualifying Preset or Custom workout.
73. Walking goal configurable by steps or distance.
74. Hydration target in ml, user-configurable.
75. Mobility Quest: Mobility preset or `>= 5m` Custom Mobility/Yoga/Stretching.
76. Sleep Quest accepts manual check-in.
77. Custom Objective/target fixed at start of local day.
78. Health Quest XP attributed to completion local day cap.
79. One workout may satisfy multiple distinct quests if independently qualified.
80. Cap contention resolved in chronological completion order.

### Decisions 81–90 — Store & Weekly Dungeon
81. Convert Store XP multipliers to non-XP utility perks; preserve tier/ownership.
82. Replacement perks may include cosmetic/convenience/quest utility/customization.
83. Same non-XP effect does not stack; duration may extend.
84. No XP multiplier items in future Health Store sales.
85. Weekly Dungeon resets Monday `00:00` local time.
86. Dungeon difficulty locks after first qualifying workout.
87. Each Workout ID counts once toward dungeon requirements.
88. Dungeon rewards auto-award on completion.
89. Dungeon XP attributed to completion date.
90. Incomplete weekly progress does not carry to next cycle.

### Decisions 91–100 — Ledger, Migration & Cutover
91. XP ledger is append-only; old events are never directly edited/deleted.
92. Unique event IDs retained permanently for deduplication.
93. Unsynced XP displayed separately as `Pending`; confirmed only after server commit.
94. If ledger unavailable, keep XP pending; never show client XP as confirmed.
95. Keep historical XP ledger entries immutable and **never replay** historical awards into the new progression balance; new progression starts from the zero-XP baseline (`S1`).
96. At global fresh-start cutover, set every existing user to `Total XP = 0`, `Level = 1`, recompute Rank/stage from Level 1 / `0 XP`, and set all achievements **LOCKED** while preserving achievement audit history (`S1`).
97. Use a defined cutover timestamp and stop legacy duplicate writers at cutover.
98. Correct invalid awards using compensating adjustment events; retain original row.
99. XP history shows source, base XP, multiplier, cap deduction, and final XP, clearly distinguishing pre-reset and post-reset epochs.
100. Deploy via shadow validation first, then verified versioned Global Progression Reset and cutover; preserve historical ledgers and unrelated assets/records, and prevent duplicate awards.

### Supplemental Approved Decisions (30 December 2026)
- **S1 — Global Fresh-Start Progression Reset (**USER APPROVED — NOT IMPLEMENTED / NOT EXECUTED**):** Every user starts the new Hunter RPG progression at `Total XP = 0`, `Level = 1`, all achievements **LOCKED**, and Rank/stage recomputed from the new Level 1 baseline. Historical XP ledger entries, permanent idempotency archives, achievement audit history, wallet/coins, Gaming Tokens, Boss Tickets, inventory, purchases, accounts, settings, and unrelated user data are preserved.
- **S2 — Dynamic Habit XP Pool (**USER APPROVED — NOT IMPLEMENTED**):** For `H` qualifying Habits completed on an account-local day, per-habit XP = `min(5, 100 / H)` and total daily Habit XP = `min(5 * H, 100)`. Excluded from Double XP and the 260 Health cap; Habit Streaks remain distinct from Study Streaks.

---

## 8. Canonical Event IDs & Idempotency

| Event | Canonical ID Pattern | Implementation Status |
|---|---|---|
| Pomodoro / Focus session | `pomodoro:<sessionId>` | **NOT IMPLEMENTED** (Stage B) |
| Daily four-session bonus | `pomodoro_daily_bonus:<YYYY-MM-DD>` | **NOT IMPLEMENTED** (Stage B) |
| Topic mastery | `study_topic_mastery:<topicId>` | **NOT IMPLEMENTED** (Stage B) |
| Revision occurrence | `study_revision:<topicId>:<occurrenceId>` | **NOT IMPLEMENTED** (Stage B) |
| Daily Study Goal | `study_daily_goal:<YYYY-MM-DD>` | **NOT IMPLEMENTED** (Stage B) |
| Habit completion | `habit_completion:<YYYY-MM-DD>:<habitId>` | **NOT IMPLEMENTED** (Stage B) |
| Daily Habit XP settlement | `habit_daily_pool:<YYYY-MM-DD>` | **NOT IMPLEMENTED** (Stage B) |
| Workout (Preset or Custom) | `workout:<workoutId>` | **NOT IMPLEMENTED** (Stage C) |
| Daily Health Quest | `health_quest:<YYYY-MM-DD>:<questId>` | **NOT IMPLEMENTED** (Stage C) |
| Weekly Dungeon | `weekly_dungeon:<weekStart>` | **NOT IMPLEMENTED** (Stage C) |
| Global Progression Reset | `progression_reset:<migrationVersion>:<uid>` | **NOT IMPLEMENTED** (Stage F) |

---

## 9. Global Fresh-Start Progression Reset & Migration Requirements (**USER APPROVED — NOT IMPLEMENTED**)

- **Non-Authorization:** Production execution is **NOT** authorized by this specification. Requires separate explicit user authorization after Stages A–F pass verification.
- **Reset Scope:** `Total XP = 0`, `Level = 1`, all current achievement unlock flags/lists = **LOCKED**, Rank/stage recomputed from `Level 1 / 0 XP`.
- **Preserved Scope:** Historical XP ledger entries, permanent event-ID/idempotency archives, achievement definitions & audit history, coins/wallet balances, Gaming Tokens, Boss Tickets, Shadow Stones, inventory, purchases, INT, cosmetic ownership, accounts, settings/timezone, and unrelated Health/Study/Habit/Finance/Focus records.
- **Ledger & Epoch Safety:** Append-only `progression_reset:<migrationVersion>:<uid>` transition recording `previousBalance`, `newBalance: 0`, `migrationVersion`, and `cutoverAt`. Current progression reads evaluate only the post-reset epoch so pre-reset awards are never replayed. New-epoch achievement unlocks use epoch-scoped event IDs that cannot collide with permanently deduplicated pre-reset IDs.
- **Cutover Controls:** Full writer inventory, privacy-safe dry-run report (zero writes), verified recoverable backup/snapshot, bounded resumable per-user atomic batches, legacy writer shutdown, post-migration invariant verification, and rollback plan without replaying historical XP.

---

## 10. Current Codebase Gap Summary (As of `2540518` / `STAGE_A_FINAL_CODE_REVIEW.md`)

- **Stage A (`server/unifiedRpgServerService.ts`, `server/routes/gamification.routes.ts`):** **PARTIAL — FAIL**. Blocked on: `db.gamificationProfiles` mutation inside `runTransaction`, `profile.totalXP` divergence, missing `xpLedgerCheckEventId` in `recordServerUnifiedEvent`, unvalidated `adjustsEventId` in compensating adjustments, non-deterministic `entryId`, missing archived `xp_ledger` pagination, missing `transitionGlobalActiveSessionLock` state matrix, `acquireGlobalActiveSessionLock` `activityType`/`deviceId` check, `isProductionRuntime()` non-Vercel check, and zero Firestore Emulator integration tests.
- **Stages B–F:** **NOT IMPLEMENTED**.

---

## 11. Acceptance Criteria & Test Plan

- **Stage A Remediation:** Firestore Emulator concurrency, archival idempotency (>500 events), cross-UID isolation, archived history pagination, adjustment validation, strict session lock state transitions, and `npm run typecheck` + `npm run test:rules` passing.
- **Stage B (Pomodoro, Study, Dynamic Habit XP):** Exact 1 XP/min (`floor`), 5m min / unlimited max Pomodoro, +25 4-session daily bonus, Study +30/+10/+25/streaks, shared-event dedupe, Dynamic Habit XP for `H = 0, 1, 10, 20, 25, 50, 100` with idempotency and no Double XP.
- **Stage C–E (Health, Double XP, Offline):** Preset vs Custom mutual exclusion, single final rounding, 260 Health-only cap, 30m accumulated Double XP allowlist & splitting, 15s IndexedDB checkpoints, crash/interrupted recovery.
- **Stage F (Global Progression Reset):** All 12 reset acceptance criteria (zero XP, Level 1, locked achievements, recomputed Rank/stage, preserved historical ledgers/audit/wallet/tokens/tickets/inventory/purchases, per-user isolation, idempotency, resumability, legacy writer block, dry-run zero writes).

---

## 12. Remaining Unresolved Engineering Details (**PENDING**)

1. **Dynamic Habit XP fractional precision & settlement:** Define exact deterministic handling when `100 / H` is fractional (`H > 20`) and intra-day progressive vs end-of-day append-only settlement without mutating confirmed ledger entries or exceeding `100 XP`.
2. **Global Progression Reset dependent progression & epoch schema:** Confirm disposition of dependent fields (`skillPointsTotal`, `unlockedSkillIds`, `titles`, `cosmetics`, `stats`, `profile.totalXP` sync), exact epoch/reset-baseline storage structure, and new-epoch achievement reward payload + event-ID format.
3. **Health Store non-XP replacement perks:** Define exact replacement utility perks for legacy `10%` / `25%` XP Store items while preserving tier/ownership.
4. **Manual workout sanity bounds & timezone/DST/sleep detection limits:** Define server sanity limits for manual reps/distance/hydration/sleep and document browser background vs device sleep detection boundaries.
5. **Proposed Level & XP Curve (`PENDING USER APPROVAL — NOT IMPLEMENTED`):** Replace the current `unifiedRpgEngine.ts` piecewise curve (`Lv 1–10: 500 + 250*(L-1)`, `Lv 11+: 2750 + 60*(L-10)`) with the recommended Smooth Polynomial curve (`xpForNextLevel(L) = 100 + 25*(L-1) + floor((L-1)^2 / 12)`, preserving all 21 Rank Stages, Promotion Trials, and 5 Themes; see `HUNTER_RPG_PROGRESSIVE_LEVEL_CURVE_DESIGN.md`, `HUNTER_RPG_LEVEL_1_TO_335_TABLE.md`, `HUNTER_RPG_LEVEL_CURVE_SIMULATION.md`, and `HUNTER_RPG_LEVEL_CURVE_REVIEW.md`). **Do not implement until explicitly approved by the user.**
