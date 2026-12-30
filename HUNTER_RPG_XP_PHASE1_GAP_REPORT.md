# FocusFlow Hunter RPG — Phase 1 Read-Only Gap Report

**Audit Boundary:** Phase 1 Read-Only Inspection Only (zero source-code, schema, config, test, or production data changes).  
**Reference Specification:** `HUNTER_RPG_XP_MASTER_SPEC_FINAL.md` (Decisions 1–100)  
**Repository:** `https://github.com/atifmunshi2122-rgb/Focus-flow` (`feat/health-system-p0-p7` / `bc4f4b7`)

---

## 1. Current Architecture & XP Writer Inventory

| Pathway | Writer / Function | Storage | Current Behavior |
|---|---|---|---|
| **Server Legacy Award** | `awardAuthoritativeXP` (`server/gamificationService.ts:332`) + `/gamification/award` (`gamification.routes.ts:128`) | Firestore + `db.json` | Mirrors into Unified RPG via `syncLegacyAwardIntoUnifiedState` (`unifiedRpgServerService.ts:1519`, zero-XP mirror). |
| **Server Unified RPG** | `recordServerUnifiedEvent` (`server/unifiedRpgServerService.ts:1312`) + `/gamification/unified-event` (`gamification.routes.ts:363`) | Firestore + `unifiedRpgEngine.ts:344` | Option A XP curve (`xp-calculator.ts`), `xpMultiplier: 0`, DB-derived eligibility, permanent `eventId` dedupe. |
| **Client Unified Outbox** | `progressionDispatcher.ts:361`, `unifiedRpgStore.ts:345` | `localStorage` (`ff_firestore_outbox_v1_` in `offlineOutbox.ts:3`) + `offlineSyncIdb.ts:19` | Retries transient `5xx`/`408`/`425`/`429` errors; no 15s offline session checkpoint or `Needs Attention` self-recovery UI yet. |
| **Legacy Local Hunter** | `recordVerifiedFocusCompletion` (`hunterSystemEngine.ts:862, 905-907`), called from `AppContext.tsx:167` | `localStorage` (`ff_hunter_system_v1_<uid>`) | Awards `150 + INT*2` XP (`*2` if `doubleXpNextSession || monarchAuraActiveUntil`), plus `+100 XP` 4/4 Pomodoro bonus (`line 1104`). |
| **Health System & Dungeons** | `healthSystemEngine.ts:170, 644, 699, 1096-1159, 1308`, `weeklyDungeonEngine.ts:47-51` | `localStorage` (`ff_health_system_v2_<uid>`) | `DAILY_XP_CAP = 260`, Store `xpMultiplierPct: 10/25`, Daily Quests `35/45/20/20/20/15`, Dungeons `coins/tickets` only (`0` Hunter XP). |
| **Fitness Gaming Bonus** | `awardFitnessGamingBonus` (`fitnessEngine.ts:681`) | `localStorage` (`ff_gaming_zone_v1_<uid>`) | Awards Gaming Zone `bonusTokens` and `ticketsEarnedThisWeek` (separate from Hunter XP). |

---

## 2. Current vs Target Matrix (Decisions 1–100)

| Decisions | Area | Current State | Gap to Target |
|---|---|---|---|
| **1, 14, 41–50** | Pomodoro / Focus XP | `xp-calculator.ts:70-74` uses `0.8 XP/min` (`Math.round`); `hunterSystemEngine.ts:905` uses `150 + INT*2` and `1104` uses `+100` | Switch to `floor(activeSeconds/60)` (`1 XP/min`, `5m` min, unlimited max), `+25 XP` auto-award on 4th qualifying session, completion-date attribution, global single active session lock. |
| **2, 51–60** | Study XP | `reward-config.ts:25` sets `study_revision: 20`; daily goal not snapshotted at day start | Change `study_revision` `20 -> 10`, add `1 XP/min` (`>=1m`), snapshot daily goal, enforce `>=5m` for streak days & recurring cycle milestones. |
| **3, 4, 61–70** | Preset & Custom Workouts | Fixed category XP (`40/15/25/5/0`) & Custom per-exercise rates (`Push-up 0.8`, `Plank 0.1/s`, `Running 10/km`, etc.) **not implemented** | Implement server-validated Preset vs Custom calculators, `rewardRateVersion`, mutation/clone -> Custom classification, and single final rounding. |
| **5, 71–80** | Daily Health Quests | `healthSystemEngine.ts:1096-1159` has `35/45/20/20/20/15` locally only | Bridge verified quest claims to server ledger (`health_quest:<YYYY-MM-DD>:<questId>`), snapshot Custom Objective at start of day, enforce chronological `260` Health cap. |
| **6, 85–90** | Weekly Dungeon | `weeklyDungeonEngine.ts:47-51` awards `25/40/60` coins & `2/3/4` tickets; `0` Hunter XP | Add `+25 / +50 / +75` Hunter XP on auto-award, lock difficulty after 1st workout, reset Monday `00:00` account timezone. |
| **7–13, 24–27, 81–84** | Double XP & Legacy Multipliers | `doubleXpNextSession`, `monarchAuraActiveUntil` (`hunterSystemEngine.ts:902-906`), Store `xpMultiplierPct: 10/25` (`healthSystemEngine.ts:644, 699`) | Retire legacy multipliers (convert Store perks to non-XP utility), implement server-persisted 30 accumulated eligible active-min Double XP (`READY -> ACTIVE`, mid-session start/expiry split). |
| **15–23** | Health Cap & Attribution | `DAILY_XP_CAP = 260` in `healthSystemEngine.ts:170` (client clock/local) | Enforce `260` cap server-side for Health XP only (after Double XP, remaining-capacity-only), using server time + account timezone. |
| **28–40, 91–100** | Offline, Sync, Recovery & Migration | `offlineOutbox.ts` + `offlineSyncIdb.ts` retry transient errors; `HUNTER_PROCESSED_EVENT_LIMIT = 500` | Add 15s IndexedDB checkpoints, adaptive clock/sequence validation, `Needs Attention` restricted self-recovery, crash `Interrupted Session` manual resume, append-only ledger + shadow validation before cutover. |

---

## 3. Executed Read-Only Checks
- `npm run typecheck` (`tsc --noEmit`): **0 errors**.
- `node --import tsx --import ./test/test_bootstrap.ts --test test/unified_rpg_core.test.ts test/unified_rpg_phase1_pipeline.test.ts test/unified_rpg_phase2_xp_rank.test.ts test/hunter_integrity_acceptance.test.ts`: **24 passed, 0 failed**.

---

## 4. Proposed Staged Phase 2 Implementation Plan (Awaiting Authorization)
1. **Stage A (Ledger, Timezone & Global Lock):** Extend `server/unifiedRpgServerService.ts` with append-only XP ledger, permanent `eventId` dedupe, compensating adjustments, account-local-day attribution, and global active-session lock.
2. **Stage B (Pomodoro & Study Rules):** Update `xp-calculator.ts` (`1 XP/min` floor, `5m` min, no max), `reward-config.ts` (`study_revision: 10`), 4-session `+25 XP` bonus, and Study daily goal snapshot.
3. **Stage C (Workouts, Health Quests, Weekly Dungeons & `260` Cap):** Implement Preset/Custom workout calculators, Health Quest & Weekly Dungeon (`+25/+50/+75`) bridges, and chronological `260` Health cap.
4. **Stage D (Double XP & Legacy Multiplier Retirement):** Implement 30m accumulated active-min Double XP state machine + mid-session split; convert Store `xpMultiplierPct` perks; retire `INT*2` & `doubleXpNextSession`.
5. **Stage E (Offline Checkpoints, Crash Recovery & `Needs Attention`):** Add 15s IndexedDB checkpoints, adaptive clock/sequence validation, and restricted self-recovery UI.
6. **Stage F (Shadow Validation & Cutover):** Run shadow-mode comparison, verify zero double awards, and cut over via feature flag.
