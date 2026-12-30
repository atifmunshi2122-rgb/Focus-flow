# FocusFlow — Hunter RPG XP Master Specification (Final)

**Document Status:** Final Specification Only (Zero source-code, XP config, schema, or production data changes performed).  
**Repository:** `https://github.com/atifmunshi2122-rgb/Focus-flow` (`feat/health-system-p0-p7` / `d9782cb`)

---

## 1. Executive Summary
This document is the final, authoritative Hunter RPG XP economy specification for FocusFlow. Every rule is classified using strictly verified statuses (`USER APPROVED`, `PENDING USER CONFIRMATION`, `CURRENT IMPLEMENTATION`, `NOT IMPLEMENTED`, `NEEDS SOURCE VERIFICATION`) and mapped to exact source files and line numbers.

---

## 2. Final Approved Pomodoro XP (**USER APPROVED**)

| Rule | Approved Value | Status | Current Code (`file:line`) |
|---|---|---|---|
| XP Rate | `1 XP` per verified active minute | **USER APPROVED** | `xp-calculator.ts:70-74` (`0.8 XP/min`), `hunterSystemEngine.ts:905` (`150 + INT*2`) |
| Minimum Qualifying Duration | `5 minutes` | **USER APPROVED** | `xp-calculator.ts:72` (`safeMins < 5 -> 0`) — **CURRENT IMPLEMENTATION** |
| Maximum Duration | **Unlimited** (no upper cap) | **USER APPROVED** | `xp-calculator.ts:70-74` (no upper cap) |
| 4 Completed Sessions Daily Bonus | `+25 XP` (1 session per completion regardless of duration) | **USER APPROVED** | `hunterSystemEngine.ts:1104` (`+100 XP` for 4/4 Pomodoros) |
| Break Time & Paused Time | `0 XP` | **USER APPROVED** | `server/gamificationService.ts:423` (work mode only) |

---

## 3. Final Approved Study XP (**USER APPROVED**)

| Activity | Approved XP | Status | Current Code (`file:line`) |
|---|---:|---|---|
| Verified active study minute | `1 XP` | **USER APPROVED** | `calculateFocusSessionXP` (`0.8/min`) |
| First-time topic mastery (`theory && practice`) | `30 XP` | **USER APPROVED** | `reward-config.ts:10` (`30`) — **CURRENT IMPLEMENTATION** |
| Verified completed revision occurrence | `10 XP` | **USER APPROVED** | `reward-config.ts:25` (`study_revision: 20` — requires `20 -> 10`) |
| Aggregate daily study goal (once/day across all subjects) | `25 XP` | **USER APPROVED** | `reward-config.ts:11` (`daily_goal: 25`) — **CURRENT IMPLEMENTATION** |
| 3-day / 7-day / 30-day study streak | `30 / 75 / 300 XP` | **USER APPROVED** | `reward-config.ts:16-20` — **CURRENT IMPLEMENTATION** |

**Shared-Event Accounting:** A Pomodoro session linked to Study OS uses a single canonical `eventId` (`pomodoro:<sessionId>`) and awards `1 XP/min` once — never both Pomodoro XP and Study-minute XP.

---

## 4. Approved Preset Workout XP (**USER APPROVED**)

| Category | Approved XP / Completed Session | Status |
|---|---:|---|
| Strength Training | `40 XP` | **USER APPROVED** (**NOT IMPLEMENTED**) |
| Home Workout | `15 XP` | **USER APPROVED** (**NOT IMPLEMENTED**) |
| Cardio (includes Walking) | `25 XP` | **USER APPROVED** (**NOT IMPLEMENTED**) |
| Mobility & Stretching | `5 XP` | **USER APPROVED** (**NOT IMPLEMENTED**) |
| Planned Recovery Day | `0 XP` (never penalizes) | **USER APPROVED** |

Preset workouts receive one fixed category reward per verified completed session regardless of duration/exercise count; an activity cannot earn both Preset and Custom Workout XP.

---

## 5. Approved Custom Workout XP (**USER APPROVED**)
- **Strength & Bodyweight (XP/rep):** Push-up `0.8`, Squat `0.6`, Sit-up `0.6`, Pull-up `1.5`, Lunge `0.5`, Burpee `1.2`, Jumping Jack `0.25`, Mountain Climber `0.2`.
- **Static (XP/sec):** Plank `0.1/s`, Wall Sit `0.1/s`.
- **Mobility (XP/min):** Stretching `0.5/min`, Yoga `0.5/min`.
- **Cardio (XP/km):** Running `10/km`, Cycling `3/km`, Walking `2/km`.
- **Formula:** `Exercise XP = Completed Sets * Reps * Rate` (or measured seconds/minutes/km). Sum all completed exercises and **round once at the final workout total** (`NOT IMPLEMENTED`).

---

## 6. Daily Health Quest XP (**USER APPROVED**)
Separate from underlying activity XP (`healthSystemEngine.ts:1096-1159` already matches these values locally, but needs canonical server ledger wiring):
- Complete a Workout: `35 XP`
- Walking Goal: `45 XP`
- Hydration Target: `20 XP`
- Mobility Session: `20 XP`
- Recovery / 7h Sleep: `20 XP` (remains eligible on planned recovery days)
- Custom Objective: `15 XP`

---

## 7. Weekly Dungeon XP (**USER APPROVED**)

| Tier | Workouts | Hunter XP Bonus | Gaming Tokens (`CURRENT`) | Boss Tickets (`CURRENT`) |
|---|---:|---:|---:|---:|
| Normal | 2 | `+25` (**NOT IMPLEMENTED**) | `25` | `2` |
| Hard | 3 | `+50` (**NOT IMPLEMENTED**) | `40` | `3` |
| Elite | 4 | `+75` (**NOT IMPLEMENTED**) | `60` | `4` |

Source: `weeklyDungeonEngine.ts:47-51`. Zero INT or Double XP multipliers; 1 reward per weekly cycle.

---

## 8. Double XP Power-Up & 9. Legacy Multipliers & Caps

### Approved Double XP Power-Up Rules (**USER APPROVED**)
- Duration: `30 minutes`. Activation sets state to `READY`; timer starts when the first eligible activity begins.
- Doubles eligible activity XP only. Excludes Weekly Dungeon, Achievement, and Daily Health Quest bonuses. Zero multiplier stacking (`INT` must not stack).

### Double XP Open Questions (**PENDING USER CONFIRMATION**)
1. Does the `30-minute` timer measure **elapsed wall-clock time** or **accumulated active-activity time**?
2. How is a long-running Pomodoro session split if it starts inside the 30m window and ends after it?
3. Exact allowlist of eligible activity event types (Pomodoro, Study minutes, Preset/Custom Workouts, Tasks, Habits?).
4. Whether an activity already in progress when the power-up is activated qualifies.

### Legacy Multipliers & Caps
- **Caps (**USER APPROVED**):** `DAILY_XP_CAP = 260` (`healthSystemEngine.ts:170`) applies **only** to Health System bookkeeping; **no global weekly or monthly Hunter XP cap**.
- **Legacy Modifiers Inspected:**
  - `hunterSystemEngine.ts:905-907`: `150 + state.stats.INT * 2` and `doubleXpNextSession || auraActive` (`2x`) — **PENDING USER CONFIRMATION** on deprecation/migration of `INT * 2` and `monarchAuraActiveUntil` (`line 902`).
  - `healthSystemEngine.ts:644, 699, 1308, 1314`: Store `xpMultiplierPct` (`+10%` / `+25%`) — **PENDING USER CONFIRMATION** on whether to convert to non-XP perks (e.g. Boss damage/cosmetic) to match `unifiedRpgServerService.ts:103` (`xpMultiplier: 0`).

---

## 10. Single Authoritative XP Ledger & 11. User Data Preservation
- **Single Server Ledger (`server/unifiedRpgServerService.ts`):** Deterministic `eventId` keys (`pomodoro:<id>`, `study_topic:<id>`, `revision:<occId>`, `workout:<id>`, `health_quest:<date>:<id>`, `weekly_dungeon:<weekStart>`).
- **Separate Currencies:** `Hunter XP`, `Gaming Tokens`, `Shadow Stones`, `Boss Tickets`, `Loot`, and `Skill Points` are never added or converted into one another.
- **Preservation:** Existing XP, levels, ranks, achievements, tokens, stones, tickets, and inventory are preserved verbatim; new rules apply forward-only with feature flags and rollback support.

---

## 12. Verified Example Calculations

| # | Scenario | Calculation | Total Hunter XP |
|---|---|---|---:|
| 1 | 25m Pomodoro | `25 * 1` | **25 XP** |
| 2 | Four 25m Pomodoros + Daily Bonus | `(4 * 25) + 25` | **125 XP** |
| 3 | 1h Study (Pomodoro-linked) + Topic Mastery + Revision | `60 (shared) + 30 + 10` | **100 XP** |
| 4 | Custom Workout: 3x15 Push-ups (`36`), 3x20 Squats (`36`), 60s Plank (`6`), 15m Yoga (`7.5`) | `85.5 -> round once` | **86 XP** |
| 5 | Preset Strength Workout + Workout Daily Quest | `40 + 35` | **75 XP** |
| 6 | Weekly Hard Dungeon (3 workouts) | `+50 XP` (+40 Tokens, +3 Tickets separate) | **+50 XP** |
| 7 | Mobility Session (20m Stretching custom) + Mobility Quest | `(20 * 0.5) + 20` | **30 XP** |
| 8 | Walking 3 km + Walking Goal Quest | `(3 * 2) + 45` | **51 XP** |
| 9 | Double XP (`READY` -> 25m Pomodoro, assuming eligible) | `25 * 2` (0 stacking with INT/Health mult) | **50 XP** |
