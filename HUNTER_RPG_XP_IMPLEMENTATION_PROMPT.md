# FocusFlow Hunter RPG XP Architecture — Implementation Prompt

**Authoritative Specification:** `HUNTER_RPG_XP_MASTER_SPEC_FINAL.md`  
**Reset Addendum:** `HUNTER_RPG_GLOBAL_PROGRESSION_RESET_ADDENDUM.md`  
**Level Curve Proposal (`PENDING USER APPROVAL — NOT IMPLEMENTED`):** `HUNTER_RPG_PROGRESSIVE_LEVEL_CURVE_DESIGN.md`, `HUNTER_RPG_LEVEL_1_TO_335_TABLE.md`, `HUNTER_RPG_LEVEL_CURVE_SIMULATION.md`, `HUNTER_RPG_LEVEL_CURVE_REVIEW.md`  
**Stage A Review:** `STAGE_A_FINAL_CODE_REVIEW.md`  
**Repository:** `https://github.com/atifmunshi2122-rgb/Focus-flow` (`Focus-flow-ai-lock`)  

---

## 1. Current State and Authorization Boundary

- **Stage A (`feat/hunter-xp-stage-a` / `2540518`) currently has a `FAIL` verdict** in `STAGE_A_FINAL_CODE_REVIEW.md`.
- **Do NOT start Stage B while Stage A has a `FAIL` verdict.**
- The next authorized implementation step (when separately invoked) is **Stage A remediation only**.
- **Global Fresh-Start Progression Reset** is approved as a specification/cutover requirement, but **production reset execution is NOT authorized**. Never execute a production migration, reset live user progression, or deploy without separate explicit user authorization.

---

## 2. Mandatory Implementation Order

1. **Stage A — Unified XP Ledger + Global Session Lock + Remediation (CURRENT GATE: FAIL):**
   - Fix all Critical/High findings in `STAGE_A_FINAL_CODE_REVIEW.md`:
     - Remove `db.gamificationProfiles` mutation inside `adminDb.runTransaction`; sync `profile.totalXP` atomically with `unifiedState.character.overallXp`.
     - Pass `xpLedgerCheckEventId` in `recordServerUnifiedEvent`.
     - Validate `adjustsEventId` existence and reconcile `skillPointsTotal` in `recordServerCompensatingXpAdjustment`.
     - Use deterministic `entryId`s derived from `eventId`; paginate archived `xp_ledger` entries in `getServerXpLedgerHistory`.
     - Enforce explicit state transition matrix in `transitionGlobalActiveSessionLock` and validate `activityType`/`deviceId` in `acquireGlobalActiveSessionLock`.
     - Harden `isProductionRuntime()` for non-Vercel `NODE_ENV=production` and make `firestore.rules` `match /gamification/{document=**}` recursive.
     - Add real Firestore Emulator integration tests (concurrency, archival idempotency >500 events, cross-UID isolation, invalid session transitions).
2. **Stage B — Pomodoro + Study + Dynamic Habit XP (BLOCKED until Stage A PASS):**
   - Pomodoro: `1 XP` per whole verified active minute (`floor`), min `5m`, unlimited max, +25 XP 4-session daily bonus.
   - Study: `1 XP` per whole verified active minute (min `1m`), topic mastery `+30`, revision `+10`, daily goal `+25`, streaks `30/75/300`, shared `pomodoro:<sessionId>` dedupe.
   - Dynamic Habit XP: For `H` qualifying completed Habits on an account-local day, per-habit `min(5, 100 / H)`, daily total `min(5 * H, 100)`, excluded from Double XP and the 260 Health cap, deterministic append-only settlement, no invented Habit Streak milestones.
3. **Stage C — Preset/Custom Workouts + Health Quests + Weekly Dungeon + 260 Health XP Cap:**
   - Preset category rewards (`40 / 15 / 25 / 5 / 0`) vs Custom per-unit rates with single final rounding (mutually exclusive).
   - Daily Health Quest bridges (`35 / 45 / 20 / 20 / 20 / 15`) and Weekly Dungeon Hunter XP (`25 / 50 / 75`) preserving existing tokens/tickets.
   - Enforce `DAILY_XP_CAP = 260` strictly for Health XP (Workouts + Health Quests).
4. **Stage D — Double XP + Legacy Multiplier Retirement:**
   - 30 accumulated eligible active minutes (`READY -> ACTIVE`), proportional mid-session splitting, exact 4-activity allowlist, cross-midnight/cross-device persistence.
   - Retire `INT * 2`, Monarch Aura XP, `doubleXpNextSession`, and Health Store `10%`/`25%` XP multipliers (converting Store items to non-XP perks while preserving purchases).
5. **Stage E — Offline Checkpoints + Recovery + Security:**
   - 15-second IndexedDB checkpoints, durable retry/backoff queue, multi-signal clock validation, `Needs Attention`, restricted self-recovery, crash/interrupted recovery, and global session lock recovery.
6. **Stage F — Shadow Validation + Global Progression Reset + Safe Cutover:**
   - Shadow validation comparing new-ledger outcomes with zero duplicate writers.
   - Dedicated, versioned, idempotent **Global Fresh-Start Progression Reset** prerequisite (`progression_reset:<migrationVersion>:<uid>`): `Total XP = 0`, `Level = 1`, all achievements **LOCKED**, Rank/stage recomputed from Level 1 / `0 XP`, while preserving historical XP ledger entries, achievement audit history, wallet/coins, Gaming Tokens, Boss Tickets, inventory, purchases, and unrelated user data.
   - **Execute production reset/cutover ONLY after separate explicit user authorization.**

---

## 3. Global Fresh-Start Migration & Safety Rules

- Supersedes all prior rules requiring preservation of old XP, Level, Rank, or achievement unlock states.
- Preserve immutable historical XP ledger entries, permanent event-ID/idempotency archives, achievement audit history, coins/wallet, Gaming Tokens, Boss Tickets, Shadow Stones, inventory, purchases, accounts, settings/timezone, INT, and cosmetic ownership.
- Prevent pre-reset historical XP or old achievement rewards from replaying into the new progression epoch; use epoch-scoped new achievement event IDs.
- Require dry-run report (zero writes), verified recoverable backup/snapshot, bounded resumable per-user atomic batches, legacy writer shutdown, post-migration invariant checks, and rollback plan.

---

## 4. Acceptance & Verification Requirements

- **Stage A Remediation Gate:** `npm run typecheck`, Stage A unit + Firestore Emulator concurrency/archival/transition tests, and `npm run test:rules` must all pass before Stage B begins.
- **Global Reset Acceptance Tests (Isolated Test Fixtures Only):** Zero XP, Level 1, locked achievements, recomputed Rank/stage, independent per-user reset, idempotency on rerun, resumability, immutable pre-reset history, zero replay of old XP/rewards, unchanged wallet/tokens/tickets/inventory/purchases, legacy writer block, and dry-run zero-write verification.
- **Strict Rules:** Never claim emulator verification from in-memory mock tests; never commit, push, deploy, or touch production user data without explicit authorization.
