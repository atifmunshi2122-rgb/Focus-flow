# Hunter RPG Documentation Update Report

**Date:** 2026-12-30  
**Repository:** `/Users/munshimdatif/Downloads/Focus-flow-ai-lock`  
**Scope:** Documentation-only update (zero application source code, database schemas, migrations, or production data modified; Stage B not started).

---

## 1. Updated Documentation Files

1. [`HUNTER_RPG_XP_MASTER_SPEC_FINAL.md`](file:///Users/munshimdatif/Downloads/Focus-flow-ai-lock/HUNTER_RPG_XP_MASTER_SPEC_FINAL.md) — Consolidated all 100 approved decisions, Supplemental Decisions S1 & S2, Dynamic Habit XP, Global Fresh-Start Progression Reset, explicit implementation status tags (`USER APPROVED`, `IMPLEMENTED`, `PARTIAL (STAGE A FAIL)`, `NOT IMPLEMENTED`, `PENDING`), and Stage A gap summary from `STAGE_A_FINAL_CODE_REVIEW.md`.
2. [`HUNTER_RPG_XP_IMPLEMENTATION_PROMPT.md`](file:///Users/munshimdatif/Downloads/Focus-flow-ai-lock/HUNTER_RPG_XP_IMPLEMENTATION_PROMPT.md) — Enforced staged order (Stage A Remediation -> Stage B -> Stage C -> Stage D -> Stage E -> Stage F), explicitly blocked Stage B while Stage A has a `FAIL` verdict, and added Dynamic Habit XP and Global Progression Reset requirements.
3. [`HUNTER_RPG_GLOBAL_PROGRESSION_RESET_ADDENDUM.md`](file:///Users/munshimdatif/Downloads/Focus-flow-ai-lock/HUNTER_RPG_GLOBAL_PROGRESSION_RESET_ADDENDUM.md) — Authoritative Global Fresh-Start Progression Reset specification and Dynamic Habit XP rules.
4. [`HUNTER_RPG_DOCUMENTATION_UPDATE_REPORT.md`](file:///Users/munshimdatif/Downloads/Focus-flow-ai-lock/HUNTER_RPG_DOCUMENTATION_UPDATE_REPORT.md) — This verification report.

*(Note: `HUNTER_RPG_PHASE1_GAP_REPORT.md` and `HUNTER_RPG_PHASE_PLAN.md` were not present in `/Users/munshimdatif/Downloads/Focus-flow-ai-lock`.)*

---

## 2. Approved Decisions Incorporated

- **All 100 Base Decisions (1–100):** Pomodoro `1 XP/min` (`floor`, min `5m`, unlimited max, `+25 XP` 4-session daily bonus), Study `1 XP/min` (min `1m`, `+30` mastery, `+10` revision, `+25` daily goal, `30/75/300` streaks, shared `pomodoro:<sessionId>` dedupe), Preset Workouts (`40/15/25/5/0`), Custom Workouts (exact per-unit rates, single final rounding, mutually exclusive with Preset), Daily Health Quests (`35/45/20/20/20/15`), Weekly Dungeon (`25/50/75` Hunter XP preserving tokens/tickets), Double XP (`30` accumulated eligible active mins, `READY -> ACTIVE`, 4-activity allowlist, proportional splitting), `DAILY_XP_CAP = 260` Health-only cap, legacy multiplier retirement (`INT*2`, `doubleXpNextSession`, Store `10%/25%` conversion), offline 15s IndexedDB checkpoints + `Needs Attention` + restricted self-recovery + crash/interrupted handling, and append-only ledger rules.
- **Supplemental S1 (Global Fresh-Start Progression Reset):** `Total XP = 0`, `Level = 1`, all achievements `LOCKED`, Rank/stage recomputed from Level 1 / `0 XP`, while preserving historical ledger/audit/wallet/tokens/tickets/inventory/purchases/accounts/unrelated data.
- **Supplemental S2 (Dynamic Habit XP Pool):** `min(5, 100 / H)` per qualifying habit, `min(5 * H, 100)` daily total.

---

## 3. Contradictory Old Rules Removed

- Removed all instructions requiring preservation of old `totalXP`, `level`, `rankStageId`, or current achievement unlock states during migration (including old opening-balance migration wording in Decisions 95–96, Section 14, and Implementation Prompt Stage F acceptance criteria).
- Removed flat `5 XP` habit completion assumption in favor of the Dynamic Habit XP pool (`min(5 * H, 100)`).
- Clarified that approved design decisions are **NOT IMPLEMENTED** yet and that Stage A (`2540518`) holds a **FAIL** verdict in `STAGE_A_FINAL_CODE_REVIEW.md`.

---

## 4. Global Reset Migration Requirements

- Dedicated, versioned, idempotent migration prerequisite (`progression_reset:<migrationVersion>:<uid>`) executed only in Stage F after separate explicit user authorization.
- Preserves immutable pre-reset XP ledger entries, permanent event-ID archives, achievement-earned audit history, coins/wallet, Gaming Tokens, Boss Tickets, Shadow Stones, inventory, purchases, INT, cosmetic ownership, accounts, settings, and unrelated user data.
- Prevents historical XP or old achievement rewards from replaying into the new progression epoch; uses epoch-scoped new achievement event IDs.
- Requires writer inventory, privacy-safe dry-run report (zero writes), verified recoverable backup/snapshot, bounded resumable per-user atomic batches, legacy writer block, post-migration invariant verification, and safe rollback plan.

---

## 5. Dynamic Habit XP Formula & Settlement Requirements

- `H` = qualifying Habits **actually completed** on an account-local day (created/configured habits do not count; duplicate same-day completions of one habit award `0`).
- Per-habit XP: `min(5, 100 / H)` (`0` when `H = 0`); total daily Habit XP: `min(5 * H, 100)`.
- Excluded from Double XP and the `260 XP` Health cap; Habit Streaks remain distinct from Study Streaks.
- Must use deterministic fractional precision, server-derived account-local timezone boundaries, and append-only daily settlement (`habit_daily_pool:<YYYY-MM-DD>` / `habit_completion:<YYYY-MM-DD>:<habitId>`) without rewriting confirmed ledger rows or exceeding the `100 XP` maximum.

---

## 6. Remaining Unresolved Engineering Details

1. **Dynamic Habit XP fractional precision & settlement:** Exact deterministic handling when `100 / H` is fractional (`H > 20`) and intra-day provisional display vs end-of-day append-only settlement.
2. **Global Reset dependent progression & epoch schema:** Exact disposition of `skillPointsTotal`, `unlockedSkillIds`, `titles`, `cosmetics`, `stats`, `profile.totalXP` sync, reset-baseline/epoch storage format, and new-epoch achievement reward payload + event-ID format.
3. **Health Store non-XP replacement perks:** Exact utility perk mapping for legacy `10%` / `25%` XP Store items.
4. **Manual workout sanity limits & browser sleep/background detection limits:** Safe upper bounds and DST/timezone edge handling.

---

## 7. Non-Mutation & Safety Confirmation

- **Zero application source code files modified.**
- **Zero database schemas modified.**
- **Zero migrations executed and zero production user data reset or altered.**
- **Stage B not started; nothing committed, pushed, or deployed.**
