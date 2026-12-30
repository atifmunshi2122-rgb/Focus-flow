# FocusFlow — Hunter RPG Deep Audit

**Audit Scope:** Source-code-only inspection (zero code modifications).  
**Repository:** `/Users/munshimdatif/Downloads/Focus-flow-ai-lock` (`feat/health-system-p0-p7` / `ccd41d1`)

---

## 1. Executive Summary & Architecture Split

FocusFlow currently runs **two parallel RPG progression layers**:
1. **Authoritative Server Unified RPG** (`server/unifiedRpgServerService.ts`, `server/routes/gamification.routes.ts`, `src/features/gamification/unified/unifiedRpgEngine.ts`):
   - Option A XP curve (`500 + (L-1)*250` for Lv 1–10; `2750 + (L-10)*60` for Lv 11+), 21-stage Rank ladder (`E_MINUS` .. `MONARCH_III`), server-derived event eligibility, `eventId` deduplication, and Firestore persistence.
2. **Local-First Hunter System** (`src/features/gamification/hunterSystemEngine.ts`):
   - Stored per-UID in `localStorage` (`ff_hunter_system_v1_<uid>`), with its own XP formula (`xpNeededForLevel(level) = 100 + (level - 1) * 50`), its own 7-tier Rank ladder (`resolveHunterRank(totalPomodoros)` at `0, 10, 50, 150, 300, 500, 1000`), Shadow Soldiers, Dungeons, Penalty/Recovery Zone, and Shop.

---

## 2. 10,000-Title Reward Catalog Exact Counts

Inspected `public/data/reward-titles-10000.json` and `src/features/gamification/rewardTitlesEngine.ts`:
- **Declared Total (`total`):** `10,000`
- **Actual Item Count (`items.length`):** `10,000`
- **Activatable / Unlockable (`act === 1`):** `2,625`
- **Pending-Source (`act === 0`, cannot be falsely unlocked):** `7,375`
- **Secret Titles (`sec === 1`):** `625`
- **Storage:** Static JSON lazy-loaded from `/data/reward-titles-10000.json`; earned titles + equipped title ID stored per-UID in `localStorage` (`ff_reward_titles_v1_<uid>`). Zero Firestore documents consumed.

---

## 3. Feature & Event Verification

| Area | Status | Notes |
|---|---|---|
| Server Unified XP & Level Curve (`unifiedRpgEngine.ts`) | **Working** | Deterministic Option A curve, `O(log L)` level lookup |
| Server Event Deduplication (`gamification.routes.ts`) | **Working** | Derives duration/eligibility from DB, rejects client-spoofed `verified`/`occurredAt`, deduplicates `eventId` |
| Hunter Pomodoro Verification (`hunterSystemEngine.ts:835-920`) | **Working** | Rejects breaks, interrupted/manual/imported sessions; bounded `processedEventIds` (`HUNTER_PROCESSED_EVENT_LIMIT = 500`) |
| Daily Quests (`hunterSystemEngine.ts:1082-1165`) | **Working** | Claimed once per local day; resets on next local day |
| Recovery Zone (`hunterSystemEngine.ts:1385-1511`) | **Working** | Enforces 900s elapsed, rejects backward clock & duplicate claims |
| 10k Title Catalog (`rewardTitlesEngine.ts`) | **Partial** | `2,625` titles have live metrics; `7,375` remain `act: 0` (pending source metrics) |
| Local Hunter State (`hunterSystemEngine.ts`) | **Partial / Risk** | Stored in client `localStorage` only; no server authority for Shadow Soldiers / local Hunter coins |

---

## 4. Confirmed Issues & Risks

### RPG-01 (P1) — Dual Rank & Level Formulas Between Hunter Engine and Unified RPG
- **File:** `src/features/gamification/hunterSystemEngine.ts` (lines 458–485) vs `src/features/gamification/unified/unifiedRpgEngine.ts` (lines 38–120)
- **Problem:** `hunterSystemEngine.ts` computes Level via `100 + (level - 1) * 50` and Rank from `totalPomodoros` (`E`..`Monarch`), whereas `unifiedRpgEngine.ts` computes Level via `500 + (L-1)*250` (and post-Lv10 curve) and 21-stage Rank (`E_MINUS`..`MONARCH_III`) using XP + academic/combat counts + trials.
- **Evidence:** `xpNeededForLevel(level)` at line 458 vs `getUnifiedXpForLevelGap(level)` at line 61.
- **Recommended Fix:** Clearly label local Pomodoro Rank vs Unified Canonical Rank in all UI surfaces and progressively route Hunter level/rank displays to `unifiedRpgViewModel.ts`.
- **Acceptance Criteria:** No screen displays conflicting level/rank numbers for the same concept without explicit scope labels.

### RPG-02 (P2) — 7,375 Titles in 10k Catalog Are Pending (`act: 0`) Without Metric Producers
- **File:** `public/data/reward-titles-10000.json` & `src/features/gamification/rewardTitlesEngine.ts` (lines 11, 297)
- **Problem:** Out of 10,000 titles, `7,375` have `act: 0` (pending) and cannot be unlocked by any live metric.
- **Evidence:** Direct inspection of `public/data/reward-titles-10000.json` (`activatable: 2625`, `pending: 7375`).
- **Recommended Fix:** Wire verified metric aggregators for Finance, Time Blocks, and Long-Term Dedication, or clearly filter/badge pending titles in `TitleCollectionView.tsx`.
- **Acceptance Criteria:** Users can distinguish unlockable (`2,625`) vs upcoming/pending (`7,375`) titles immediately.

### RPG-03 (P2) — Local Hunter Coins/Loot/Dungeons Lack Cross-Device Cloud Sync
- **File:** `src/features/gamification/hunterSystemEngine.ts` (lines 592–765)
- **Problem:** `loadHunterState` / `saveHunterState` persist `ff_hunter_system_v1_<uid>` only in `localStorage`. Clearing browser storage or switching devices loses local Hunter coins, Shadow Soldiers, and dungeon runs (outside Unified Wallet / Unified Dungeons).
- **Evidence:** `saveHunterState` writes only to `localStorage`.
- **Recommended Fix:** Complete migration of remaining local Hunter subsystems into the authoritative Unified RPG server service (`unifiedRpgServerService.ts`).
- **Acceptance Criteria:** Switching devices preserves Shadow Soldiers, dungeons, and currencies identically.

### RPG-04 (P3) — Bounded `HUNTER_PROCESSED_EVENT_LIMIT = 500`
- **File:** `src/features/gamification/hunterSystemEngine.ts` (line 86)
- **Problem:** The local processed-event ledger caps at 500 IDs. While practical for daily sessions, replaying an old session ID (>500 events ago) in `localStorage` would no longer be in the dedupe set.
- **Recommended Fix:** Keep date/timestamp floor check alongside bounded ID ring buffer.
- **Acceptance Criteria:** Events older than the oldest retained ledger timestamp are rejected from replay.

---

## 5. Executed Tests
- Ran `node --import tsx --import ./test/test_bootstrap.ts --test test/hunter_system.test.ts test/hunter_system_redesign.test.ts test/reward_titles_10000.test.ts test/hunter_integrity_acceptance.test.ts test/unified_rpg_sync_diagnostics.test.ts test/gamification_baseline_reconciliation.test.ts` (together with `achievement_passport.test.ts`): **65 passed, 0 failed**.
- **Unexecuted:** Live multi-user Firebase Emulator sync stress tests and live browser E2E for 10k-title equip flows.
