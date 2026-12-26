# FocusFlow Unified RPG — Master Pack Phase 0 Read-Only Audit

> **STRICT READ-ONLY AUDIT:** Zero application files, server files, `firestore.rules`, Firebase configs, or production data were modified. This document establishes an evidence-based baseline before any Phase 1–10 implementation begins.

*(Filename note: User prompt specifies `docs/unified-rpg/MASTER_PACK_PHASE_0_AUDIT.md`; Master Pack `prompts/PHASE_0_READ_ONLY_AUDIT.md` referenced `UNIFIED_RPG_PHASE_0_READ_ONLY_AUDIT.md`. This file is the single canonical Phase 0 output.)*

---

## 1. Repository Baseline & Working-Tree State

| Field | Value |
|---|---|
| Repository | `https://github.com/atifmunshi2122-rgb/Focus-flow` |
| Master Pack baseline reference | `93b568a074ef699bc6a2152c2933dd658a94fe00` (`main`) |
| **Actual current `HEAD`** | `f0d4d0245f6491e37a1106454e4cc137f64fda7e` (branch `feat/prod-readiness-p0`, also pointing at `main`, `origin/main`, tag `v2.1.0`) |
| Diff `93b568a..HEAD` | 5 files only (`10 insertions, 11 deletions`): `README.md`, `package.json`, `server/serverless.ts`, `api/index.js`, `test/vercel_serverless_coldstart.test.ts` (v2.1.0 release bump) |
| **Pre-existing uncommitted work** (NOT modified by this audit) | Modified: `api/index.js`, `server.ts`, `server/security.ts`, `server/serverless.ts`, `src/lib/api.ts` (`+510 / -97`) · Untracked: `server/observability.ts`, `server/version.ts`, `src/lib/apiRequestPolicy.ts`, `test/prod_readiness_p0.test.ts` |
| Browser QA executed in this audit | **No** (read-only code inspection only) |
| Automated tests run in this audit | **No** (read-only audit; test file counts verified statically via `grep`) |

> [!WARNING]
> Do not overwrite or discard the pre-existing uncommitted `feat/prod-readiness-p0` working-tree files (`server.ts`, `server/security.ts`, `server/serverless.ts`, `src/lib/api.ts`, `api/index.js`, and 4 untracked files). Reconcile/commit or stash them separately before starting Phase 1 edits.

---

## 2. Master Pack Documents Reviewed (35 / 35)

All 35 files extracted from `FocusFlow_Unified_RPG_Master_Pack_v1.0.zip` were read in full:

- **Root (3):** `README.md`, `FILE_INDEX.md`, `manifest.json`
- **Specs & Audits (14):** `docs/01_PRD.md` through `docs/14_DECISION_LOG.md`
- **Prompts (11):** `prompts/MASTER_EXECUTION_PROMPT.md`, `prompts/PHASE_0_READ_ONLY_AUDIT.md` through `prompts/PHASE_9_FINAL_QA.md`
- **QA (2):** `qa/PHASE_HANDOFF_TEMPLATE.md`, `qa/RELEASE_CHECKLIST.md`
- **Starter Code (5):** `canonicalCatalog.contract.ts`, `habitEventMapping.ts`, `operationRequestId.ts`, `serverVerificationRules.ts`, `unifiedEventOutbox.contract.ts`

### Conflicts Found Between Master Pack Docs & Actual Repo Source

| Topic | Master Pack Statement | Actual Source Code |
|---|---|---|
| Daily focus quest target | `docs/04_GAMEPLAY_RULEBOOK.md` §8 says *"one verified focus/study session"* | `src/features/gamification/unified/unifiedSystemsEngine.ts:450-457` (`q_daily_focus_1`): **`target: 2`**, `rewardCoins: 30`, `rewardXp: 0` |
| Relic Exchange vs Consumable Allowlist | `docs/04_GAMEPLAY_RULEBOOK.md` §4 lists the two catalogs | Confirmed **and worse**: `HunterSystemView.tsx` actually loops over **legacy** `SHOP_CATALOG` (`streak_freeze_scroll`, `revision_elixir_2x`, `sound_aura_pack`, `shadow_stone`) when calling `api.purchaseUnifiedRelic()`, and loops over **legacy** `LOOT_CATALOG` when calling `api.useUnifiedRelic()`. Zero enabled Relic Vault buttons match the server allowlist. |
| Audit output filename | `prompts/PHASE_0_READ_ONLY_AUDIT.md` names `UNIFIED_RPG_PHASE_0_READ_ONLY_AUDIT.md` | User prompt names `docs/unified-rpg/MASTER_PACK_PHASE_0_AUDIT.md` |
| `UNIFIED_RPG_FINAL_INTEGRATION_REPORT.md` | `docs/13_CURRENT_REPO_AUDIT_BASELINE.md` flags stale report wording | Confirmed in `UNIFIED_RPG_FINAL_INTEGRATION_REPORT.md:5,44`: still claims baseline `18dad15` (`v2.0.0`) and *"Local uncommitted changes; no commit, push, or deploy performed."* |
| `docs/04_GAMEPLAY_RULEBOOK.md` streak milestones | Mentions `STREAK_REWARDS` (`3, 7, 30`) | `hunterSystemEngine.ts:276` also defines `STUDY_STREAK_MILESTONES = [3, 7, 14, 21, 30, 60, 100]` |

---

## 3. Repository Files Inspected (33 Files)

- **Server (3):** `server/unifiedRpgServerService.ts` (full, 1852 lines), `server/routes/gamification.routes.ts` (full, 645 lines), `server/gamificationFirestoreStore.ts` (lines 215–298 + collection paths)
- **Unified RPG Domain (7):** `unifiedRpgEngine.ts` (full, 493), `unifiedRpgStore.ts` (full, 313), `unifiedRpgTypes.ts` (full, 203), `unifiedSystemsEngine.ts` (full, 723), `unifiedCoinWallet.ts` (full, 310), `unifiedRpgViewModel.ts` (full, 453), `unifiedMigrationPreview.ts` (full, 161)
- **Progression & Legacy Hunter (9):** `progressionDispatcher.ts` (full, 358), `progressionEvents.ts` (full, 203), `studyRpgConsumer.ts` (full, 196), `hunterSystemEngine.ts` (full, 2401), `hunterRankArtwork.ts` (lines 1–120), `xp-calculator.ts` (full, 75), `reward-config.ts` (lines 1–120), `gameMode/gameModeStore.ts` (lines 1–120), `worlds/worldRegistry.ts` (lines 1–140)
- **UI & Client Bridges (10):** `HunterSystemView.tsx` (lines 140–370, 475–620, 1540–2070 + targeted grep), `UnifiedRpgOverviewPanel.tsx` (full, 472), `SystemQuestsSection.tsx` (lines 1–320), `AchievementPassportModuleView.tsx` (lines 1–260), `DailyMissionsPanel.tsx`, `RankEvolutionSection.tsx`, `GamificationHubView.tsx` (targeted sections), `HabitTrackerView.tsx` (lines 90–160, 210–345), `AppContext.tsx` (lines 120–210), `src/lib/api.ts` (lines 4170–4430)
- **Passport, Docs & Metadata (4):** `src/features/achievement-passport/publicProjection.ts` (lines 1–250), `UNIFIED_RPG_FINAL_INTEGRATION_REPORT.md` (full, 44), `package.json`, `server/serverless.ts`

---

## 4. Architecture & Dependency Map (Current Real Flow)

```mermaid
flowchart TD
  subgraph Producers["FocusFlow Source UIs"]
    HT["HabitTrackerView.tsx"]
    FL["AppContext.tsx (Focus Timer)"]
    SO["StudyView / TaskManager / Sheets"]
  end

  subgraph LegacyLocal["Local Hunter State (ff_hunter_system_v1_)"]
    HS["hunterSystemEngine.ts"]
    LR["recordVerifiedFocusCompletion()"]
  end

  subgraph Dispatcher["progressionDispatcher.ts"]
    PD["emitVerifiedProgressionEvent()"]
    RQ["ff_progression_retry_queue_v1_ (Study+Hunter ONLY)"]
  end

  subgraph API["src/lib/api.ts"]
    A1["POST /gamification/award"]
    A2["POST /gamification/unified-event (fire-and-forget, catch->null)"]
    A3["GET /gamification/unified-profile"]
  end

  subgraph Server["Express + Firestore"]
    FS1["users/{uid}/gamification/state (unifiedState + legacy)"]
    FS2["users/{uid}/gamificationEvents/{id}"]
    FS3["hydrateGamificationSourceFromFirestore (topics, tasks, focus ONLY)"]
    SR["unifiedRpgServerService.ts"]
  end

  subgraph UI["UI Surfaces"]
    UV["UnifiedRpgOverviewPanel (Unified VM)"]
    HV["HunterSystemView (MIXED: Server Boss/Coins + Local Legion/Gates/Loot/Shop)"]
    SQ["SystemQuestsSection (Unified VM + Local Personal Quests)"]
    AP["AchievementPassportModuleView (LEGACY Hunter 7-Rank/Level/XP!)"]
  end

  FL --> LR
  FL --> PD
  HT --> PD
  SO --> PD
  PD --> A1
  PD -.->|"swallows errors, races A1"| A2
  PD -.-> RQ
  A1 -->|"syncLegacyAwardIntoUnifiedState (0 XP mirror)"| SR
  A2 --> SR
  SR --> FS1
  A1 --> FS2
  SR --> FS3
  A3 --> UV
  A3 --> HV
  A3 --> SQ
  HS --> HV
  HS --> AP
```

### Persisted Storage & Firestore Path Inventory

- **Firestore paths (`server/gamificationFirestoreStore.ts`, `server/unifiedRpgServerService.ts`):**
  - `users/{uid}/gamification/state` — holds legacy gamification profile + `unifiedState` (`UnifiedServerState`).
  - `users/{uid}/gamificationEvents/{eventId}` — legacy XP transaction events.
  - Source hydration reads (`hydrateGamificationSourceFromFirestore`): `users/{uid}/study_topics/{id}`, `users/{uid}/tasks/{id}`, `users/{uid}/focus_sessions/{id}` **only** (missing `habits`, `studyRevisions`, `studyGoals`).
- **Client `localStorage` prefixes (10 keys):**
  - `ff_unified_rpg_v1_<uid>` (`unifiedRpgStore.ts:26`)
  - `ff_unified_server_snapshot_v1_<uid>` (`unifiedRpgStore.ts:27`)
  - `ff_unified_auth_xp_cache_v1_<uid>` (`unifiedRpgViewModel.ts:103`)
  - `ff_hunter_system_v1_<uid>` (`hunterSystemEngine.ts:440`)
  - `ff_study_rpg_processed_events_v1_<uid>` (`studyRpgConsumer.ts:12`)
  - `ff_progression_retry_queue_v1_<uid>` (`progressionDispatcher.ts:36`)
  - `ff_system_popup_v1_<uid>` (`systemPopupStore.ts:97`)
  - `ff_game_mode_v1_<uid>` (`gameModeStore.ts:306`)
  - `ff_reward_titles_v1_<uid>` (`rewardTitlesEngine.ts:156`)
  - *(Plus `ff_study_os_*` / `clientDataCache` outside this grep.)*

---

## 5. Exact Source-Extracted Reference Values (No Guesswork)

### 5.1 Canonical 21-Stage Rank Ladder (`src/features/gamification/unified/unifiedRpgEngine.ts:32-56`)

| Order | Stage ID | Tier | Label | Min Lv | Min Acad | Min Combat | Trial Req |
|---:|---|---|---|---:|---:|---:|---|
| 1 | `E_MINUS` | `E` | `E−` | 1 | 0 | 0 | No |
| 2 | `E` | `E` | `E` | 4 | 2 | 2 | No |
| 3 | `E_PLUS` | `E` | `E+` | 8 | 5 | 5 | **Yes** |
| 4 | `D_MINUS` | `D` | `D−` | 12 | 10 | 10 | No |
| 5 | `D` | `D` | `D` | 18 | 18 | 18 | No |
| 6 | `D_PLUS` | `D` | `D+` | 26 | 28 | 28 | **Yes** |
| 7 | `C_MINUS` | `C` | `C−` | 35 | 40 | 40 | No |
| 8 | `C` | `C` | `C` | 45 | 55 | 55 | No |
| 9 | `C_PLUS` | `C` | `C+` | 55 | 70 | 70 | **Yes** |
| 10 | `B_MINUS` | `B` | `B−` | 68 | 90 | 90 | No |
| 11 | `B` | `B` | `B` | 82 | 115 | 115 | No |
| 12 | `B_PLUS` | `B` | `B+` | 96 | 140 | 140 | **Yes** |
| 13 | `A_MINUS` | `A` | `A−` | 112 | 170 | 170 | No |
| 14 | `A` | `A` | `A` | 130 | 205 | 205 | No |
| 15 | `A_PLUS` | `A` | `A+` | 150 | 245 | 245 | **Yes** |
| 16 | `S_MINUS` | `S` | `S−` | 172 | 290 | 290 | No |
| 17 | `S` | `S` | `S` | 196 | 340 | 340 | No |
| 18 | `S_PLUS` | `S` | `S+` | 222 | 400 | 400 | **Yes** |
| 19 | `MONARCH_I` | `MONARCH` | `Monarch I` | 251 | 475 | 475 | No |
| 20 | `MONARCH_II` | `MONARCH` | `Monarch II` | 290 | 560 | 560 | No |
| 21 | `MONARCH_III` | `MONARCH` | `Monarch III` | 335 | 650 | 650 | **Yes** |

- **XP Curve:** Lv 1–10 matches `xp-calculator.ts` (`500 + (L-1)*250`, Lv 10 = `13,500 XP`); Lv 11+ = `2750 + (L-10)*60` per gap (`unifiedRpgEngine.ts:24-28`).
- **Branch Counts:** `academic = topicsMastered + goalsCompleted + revisionsCompleted + studySessionsCompleted`; `combat = verifiedFocusSessions + floor(tasksCompleted / 2) + streakMilestones` (`unifiedRpgEngine.ts:127-135`).
- **Skill Points:** `computeRetroactiveSkillPoints(L) = floor(L / 2)` (`unifiedRpgEngine.ts:122-125`).
- **Artwork Mapping:** 5 worlds (`solo_leveling`, `jujutsu_kaisen`, `soulsborne`, `cyberpunk`, `minimal_rpg`) × 7 tiers (`tier_0..tier_6`), all `assetAvailable: true` (`hunterRankArtwork.ts:104-110`); `resolveUnifiedStageArtwork()` maps all 21 stages to `tier_0..tier_6` (`unifiedSystemsEngine.ts:340-360`).

### 5.2 XP & Coin Policies Found Across Engines

| Activity | Legacy Study RPG (`reward-config.ts` / `xp-calculator.ts`) | Unified Engine (`unifiedRpgEngine.ts`) | Legacy Hunter Academic (`hunterSystemEngine.ts:266`) | Legacy Hunter Combat (`hunterSystemEngine.ts:912`) | Unified Coins (`unifiedRpgServerService.ts:660`) |
|---|---:|---:|---:|---:|---:|
| Task completed | `10` | `10` (`XP_REWARDS`) | — | +1 daily task | `10` |
| Focus session (25m) | `20` (`0.8 * min`, min 5m) | `calculateFocusSessionXP` | — | `150 + INT*2` (×2 buff!) | `25` |
| Study session (25m) | — (via Focus) | `calculateFocusSessionXP` | `15` AXP | — | `25` |
| Topic mastered | `30` | `30` (`XP_REWARDS`) | `25` AXP | — | `20` |
| Revision completed | — | `20` **(inline)** | `15` AXP | — | `10` |
| Study goal completed | `25` (`daily_goal`) | `25` (`XP_REWARDS`) | `40` AXP | — | `25` |
| Habit completed | — | `5` **(inline)** | — | — | `0` (none) |
| Streak milestone | `3:30, 7:75, 30:300` | `STREAK_REWARDS` | `30` AXP (`[3,7,14,21,30,60,100]`) | — | `0` (none) |
| Achievement unlocked | Per-entry `rewardXP` (e.g. `25`, `30`) | `50` (`XP_REWARDS.achievement`) | — | — | `0` (none) |

### 5.3 Four-Way Item Catalog Mismatch Matrix

| Item ID | Legacy `SHOP_CATALOG` (`hunterSystemEngine.ts:442`) | Legacy `LOOT_CATALOG` (`hunterSystemEngine.ts:465`) | Server `RELIC_EXCHANGE_CATALOG` (`unifiedRpgServerService.ts:88`) | Server `ALLOWED_CONSUMABLE_RELICS` (`unifiedRpgServerService.ts:1624`) | Conflict |
|---|---|---|---|---|---|
| `shadow_stone` | **120** Coins | Summon Soldiers | **100** Coins | **Accepted (BUG: silently deletes stone!)** | Price mismatch (120 vs 100) + destructive no-op consume |
| `streak_freeze_scroll` | 80 Coins | — | — | — | UI calls `purchaseUnifiedRelic` → **404 silent fail** |
| `revision_elixir_2x` | 100 Coins (2× XP!) | — | — | — | **404 silent fail** + violates `xpMultiplier: 0` |
| `sound_aura_pack` | 150 Coins | — | — | — | **404 silent fail** |
| `focus_elixir` | — | — | 75 Coins | — | Server sells it, UI cannot buy/use it |
| `streak_shield` | — | — | 150 Coins | — | Server sells it, UI cannot buy/use it |
| `hidden_dungeon_key` | — | Red Gate (12p S-Rank) | 120 Coins | — | Server sells `hidden_dungeon_key`, consume/Dungeons check `dungeon_key` (**400 invalid!**) |
| `dungeon_key` | — | — | — | Accepted (+no-op text) | Never sold anywhere; mismatches `hidden_dungeon_key` |
| `health_potion` | — | — | — | Accepted (+10 boss dmg) | Never sold anywhere |
| `recovery_potion` | — | +5m break | — | — | UI calls `useUnifiedRelic` → **400 invalid** |
| `mana_crystal` | — | 2× EXP next Pomodoro | — | — | **400 invalid** + violates `xpMultiplier: 0` |
| `monarchs_dagger` | — | +50% task EXP (24h) | — | — | **400 invalid** + violates `xpMultiplier: 0` |
| `stat_tome` | — | +1 Stat Point | — | — | **400 invalid** |

### 5.4 Legacy Dungeon/Gate, Boss & Soldier Details

- **Gates (`hunterSystemEngine.ts:1185-1240, 1295-1315`):** `normal = 4` Pomodoros, `hard = 8`, `s_rank = 12`. `S_RANK_MIN_POMODOROS = 300` (Rank A+) OR consumes 1 `hidden_dungeon_key`. Supports **multiple active Gates**; advances **first active** Gate on each verified Pomodoro. No reward payout implemented on Gate clear (only status `'cleared'` + notification).
- **Boss (`hunterSystemEngine.ts:154, 932-941` vs `unifiedRpgServerService.ts:207, 646, 1701`):**
  - Legacy `weekendBoss`: `recommendedPomodoros: 20`, `rewardItem: "Vulcan's Armor"`, weekly `weekKey` reset, **no coin/XP/item payout** when status flips to `'defeated'`.
  - Server `activeBoss`: `maxHp: 10`, `-1 HP` per qualifying event (no skill bonuses applied!), `health_potion` deals `+10` dmg, **no defeat reward payout**, `spawnNextServerBoss` scales `round(maxHp * 1.35)` capped at `2000`.
- **Soldiers (`hunterSystemEngine.ts:118` vs `unifiedRpgServerService.ts:95, 1551`):**
  - Legacy `ShadowSoldier`: `rank: Knight|Commander|General|Marshal`, **5 stats** (`STR, AGI, INT, VIT, LUK`), increments `state.stats[bonusStat]`, has `state: active|near_death`.
  - Server `UnifiedLegionAlly`: `rank: currentStageId`, **6 stats** (`STR, INT, VIT, AGI, SEN, LUK` — `SEN` does not exist in `HunterStatKey`!), no `state` field, does not increment any stat.

### 5.5 Serialized `UnifiedServerState` Size Measurements (Read-Only Simulation)

| Scenario | Serialized JSON Size | Risk vs 1 MiB Firestore Doc Limit |
|---|---:|---|
| Empty default state | `1,478 B` (~1.4 KB) | Safe |
| Full bounded caps + `1,000` `lifetimeUniqueSourceKeys` | `256,103 B` (~250 KB) | Moderate (shared with legacy profile in same doc) |
| Full bounded caps + `5,000` `lifetimeUniqueSourceKeys` | `402,103 B` (~393 KB) | High for power users |
| Marginal growth per `10,000` `lifetimeUniqueSourceKeys` | **`+350,000 B` (+342 KB)** | **Will exceed 1 MiB hard limit** over multi-year daily use |

*(Note: `character.processedEventIds`, `wallet.processedEventIds`, `wallet.transactions`, `activeBoss.appliedEventIds`, and `activeDungeon.clearedEventIds` are capped at `500`; `legionSoldiers` at `100`; quest `appliedEventIds` at `200`/quest. `character.lifetimeUniqueSourceKeys` in `unifiedRpgEngine.ts:379` is **unbounded**, and local `hunter.academic.completedTopicIds` in `hunterSystemEngine.ts:258` is also **unbounded**.)*

---

## 6. Feature-by-Feature Integration Matrix (14 Critical Areas)

| # | Area | Status | Current Source of Truth | UI Call-Site | API / Server | Persistence | Tests (static count) | Key Gap / Risk |
|---|---|---|---|---|---|---|---|---|
| 1 | Shared XP & progression pipeline | **Partially integrated / Duplicated** | Dual: `/gamification/award` (auth) + `/gamification/unified-event` | `progressionDispatcher.ts:218`, `AppContext.tsx:165` | `gamification.routes.ts:90,178` | `gamification/state` + `gamificationEvents` | `unified_rpg_cutover` (10) | Concurrent race between `/award` and `/unified-event`; `api.recordUnifiedRpgEvent` swallows errors; no Unified outbox |
| 2 | Overall Rank & Level | **Partially integrated** | Server (`unifiedRpgServerService.ts:925`) | `UnifiedRpgOverviewPanel`, `HunterSystemView:213`, **`AchievementPassportModuleView:80`** | `GET /gamification/unified-profile` | `unifiedState.character` | `unified_rpg_live_cutover` (4) | **Passport still uses legacy 7-rank Pomodoro Hunter rank/XP**; `HunterSystemView:321` still computes legacy `rankInfo` |
| 3 | Academic & Combat branches | **Partially integrated** | Server `branchStats` (mirror + unified-event) | `UnifiedRpgOverviewPanel`, `HunterAcademicProgressPanel` | `unifiedRpgServerService.ts:331,1111` | `unifiedState.character.branchStats` | `study_rpg_hunter_integration` (14) | Legacy `hunter.academic` still runs separately; `hydrateGamificationSourceFromFirestore` skips revisions/goals/habits |
| 4 | Rank evolution & Promotion Trials | **Partially integrated** | Server `completeServerPromotionTrial` | `UnifiedRpgOverviewPanel:137`, `RankEvolutionSection` | `POST /gamification/unified-trial/complete` | `completedTrialStageIds` | `unified_rpg_cutover` Test 5 | Trial grants instant promotion on button click with no challenge/evidence step if product requires one |
| 5 | Universal Coin Wallet & Catalog | **Incorrectly duplicated / Broken** | Server `wallet` + legacy `hunter.coins` | `HunterSystemView:1840,1966`, `UnifiedRpgOverviewPanel` | `GET /unified-wallet`, `POST /purchase`, `POST /purchase-relic` | `unifiedState.wallet` | `unified_rpg_cutover` Test 3, 9 | 4-way item catalog mismatch; 3/4 Relic Exchange buttons silently 404; `api.ts` swallows HTTP status codes |
| 6 | Relic purchase, inventory & consume | **Broken (signed-in)** | Server `RELIC_EXCHANGE_CATALOG` vs `ALLOWED_CONSUMABLE_RELICS` | `HunterSystemView:582,1689` | `POST /use-relic` | `rpgState.relicInventory` | `unified_rpg_cutover` Test 10 | **0 enabled Vault items match server allowlist**; `shadow_stone` is destructively consumable; `hidden_dungeon_key` ≠ `dungeon_key` |
| 7 | Legion summon, roster & stats | **Partially integrated** | Split: server `legionSoldiers` vs local `hunter.soldiers` | `HunterSystemView:526,1705,1765` | `POST /unified-rpg/summon-ally` | `rpgState.legionSoldiers` | `unified_rpg_cutover` Test 9, 10 | `handleSummon` never refreshes `unifiedServerSnap`; Plinth Hall reads local `hunter.soldiers`; Stone badge reads local; `requestId` collides on same name+stat; `SEN` mismatch |
| 8 | Boss damage, skills, defeat & spawn | **Partially integrated** | Server `activeBoss` (signed-in) | `HunterSystemView:640,1095` | `POST /spawn-next-boss` | `rpgState.activeBoss` | `unified_rpg_cutover` Test 9, 10 | Server applies flat `1` dmg (ignores `resolveUnlockedSkillEffects()`); **no defeat reward payout**; no `previousBossId` param |
| 9 | Dungeon Gate lifecycle | **Local-only (generic server counter)** | Local `hunter.dungeons` | `HunterSystemView:507,1540` | **Missing Gate APIs** | `hunterSystem` localStorage + generic `activeDungeon` | `hunter_system` (6) | Server `activeDungeon` auto-advances on any focus/study session; lacks named Gates, grades, keys, S-Rank eligibility, history & rewards |
| 10 | Skill Tree unlocks & effects | **Backend-only resolver** | Server `unlockedSkillIds` | `UnifiedRpgOverviewPanel:206` | `POST /unified-skills/unlock` | `rpgState.unlockedSkillIds` | `unified_rpg_cutover` Test 10 | `resolveUnlockedSkillEffects()` is never called in `advanceRpgStateForActivity()`; `skill_ult_sovereign` skips combat prereq |
| 11 | Quest completion & claims | **Partially integrated** | Server `quests` + local `systemPopupStore` | `SystemQuestsSection`, `DailyMissionsPanel` | `GET /unified-quests`, `POST /unified-quests/claim` | `unifiedState.quests` | `unified_rpg_audit_cutover` (7) | `self_reported_no_verified_reward` still triggers Firestore write; `q_daily_focus_1` target=2 vs doc text; client swallows error status |
| 12 | Habit completion & historical dates | **Partially integrated (bug)** | `HabitTrackerView` → `progressionDispatcher` | `HabitTrackerView:298` | `POST /unified-event` | Server `db.habits` *(NOT hydrated from Firestore!)* | `unified_rpg_cutover` Test 7 | `mapVerifiedEventToUnifiedEvent` **drops `evidence.dateStr` → `metadata.habitDate`**; slices UTC `occurredAt`; `hydrateGamificationSourceFromFirestore` skips `habits` |
| 13 | Offline delivery, retries & idempotency | **Missing for Unified** | `ff_progression_retry_queue_v1_` (Study+Hunter only) | `progressionDispatcher.ts:218,252` | `api.ts` returns `null` on all errors | localStorage | `study_rpg_hunter_integration` | Unified server event failures are dropped silently; no HTTP error classification (400/403 vs 503/network) |
| 14 | Legacy compatibility & migration | **Read-only preview only** | `unifiedMigrationPreview.ts` + server coin cap | `UnifiedRpgOverviewPanel:161` | `POST /unified-wallet/migrate-legacy` | `wallet.migratedLegacyCoins` | `unified_rpg_core` (5) | Missing migration preview for **Soldiers, Loot/Relics, Boss history, and Dungeons/Gates** |

---

## 7. Prioritized Confirmed Issue List (P0 / P1 / P2)

### P0 — Critical Correctness, Data Integrity & Broken User Journeys

1. **`P0-01` — Habit historical date metadata dropped in mapper:** `src/features/gamification/unified/unifiedRpgStore.ts:252-279` (`mapVerifiedEventToUnifiedEvent`) does not copy `event.evidence.dateStr` into `metadata.habitDate` and uses UTC `event.occurredAt.slice(0, 10)` for `sourceKey`. Combined with `server/unifiedRpgServerService.ts:863` silently falling back to *today* in user timezone, historical completions get rejected (`403 unverified_habit_date`) or mis-keyed.
2. **`P0-02` — Firestore source hydration missing for Habits, Revisions & Study Goals:** `server/gamificationFirestoreStore.ts:222-298` (`hydrateGamificationSourceFromFirestore`) only loads `study_topics`, `tasks`, and `focus_sessions`. On Vercel serverless cold start (ephemeral `/tmp`), `POST /gamification/unified-event` cannot verify `HABIT_COMPLETED`, `STUDY_REVISION_COMPLETED`, or `STUDY_GOAL_COMPLETED` from Firestore.
3. **`P0-03` — Four-way Relic / Shop / Loot / Consumable catalog mismatch (broken UI actions):** `HunterSystemView.tsx:1689,1966` submits legacy `LOOT_CATALOG` and `SHOP_CATALOG` IDs to `api.useUnifiedRelic` / `api.purchaseUnifiedRelic`, while `server/unifiedRpgServerService.ts:88,1624` defines incompatible sets (`RELIC_EXCHANGE_CATALOG` vs `ALLOWED_CONSUMABLE_RELICS`). 3/4 Relic Exchange buy buttons silently 404; **0** enabled Relic Vault use buttons succeed.
4. **`P0-04` — Destructive `shadow_stone` consume bug:** `server/unifiedRpgServerService.ts:1624` includes `'shadow_stone'` in `ALLOWED_CONSUMABLE_RELICS`, allowing API callers to burn a Shadow Stone for zero effect (`"Consumed 1 shadow stone."`).
5. **`P0-05` — No durable Unified outbox + swallowed HTTP error codes:** `src/features/gamification/progressionDispatcher.ts:218-235` fires `api.recordUnifiedRpgEvent` without queuing failures; `src/lib/api.ts:4170-4430` catches all errors and returns `null`, preventing retry vs permanent-rejection handling and misreporting `"Sign in..."` errors to signed-in users.
6. **`P0-06` — Achievement Passport displays wrong Rank, Level & XP:** `src/components/gamification/AchievementPassportModuleView.tsx:80-83,171-199` reads legacy `hunter.totalPomodoros`, `resolveThemeRank()`, `hunter.level`, `hunter.xp`, and `xpNeededForLevel()` instead of `getUnifiedRpgViewModel()` / `loadUnifiedServerSnapshot()`.
7. **`P0-07` — Unbounded `lifetimeUniqueSourceKeys` growth risk:** `src/features/gamification/unified/unifiedRpgEngine.ts:379` appends indefinitely inside `users/{uid}/gamification/state` (~350 KB per 10,000 keys on top of ~250 KB bounded arrays), risking Firestore's 1 MiB document size ceiling.

### P1 — Major Integration & Gameplay Parity Gaps

8. **`P1-01` — Legion UI disconnected from server snapshot:** `HunterSystemView.tsx:526-560` does not update `unifiedServerSnap` after `api.summonUnifiedLegionAlly()`; lines `1705` and `1765` render local `hunter.loot.shadow_stone` and `hunter.soldiers`.
9. **`P1-02` — Legion summon `requestId` collision:** `HunterSystemView.tsx:531` derives `requestId` deterministically from `uid + name + stat`, permanently blocking a second legitimate summon with the same ally name & stat.
10. **`P1-03` — Legion stat/rank schema mismatch:** `server/unifiedRpgServerService.ts:1551` accepts `'SEN'` (not in `HunterStatKey`), uses `currentStageId` for `rank`, omits `state`, and does not apply ally stat bonuses.
11. **`P1-04` — Skill Tree effects unconnected + no Boss defeat reward:** `server/unifiedRpgServerService.ts:646` hardcodes Boss damage `1`, never calling `resolveUnlockedSkillEffects()`; neither server nor legacy awards Coins/items on Boss defeat.
12. **`P1-05` — Concurrent `/gamification/award` + `/gamification/unified-event` redundancy:** `progressionDispatcher.ts:218` calls `/unified-event` even when `studyRpgConsumer` calls `/gamification/award` (which already executes `syncLegacyAwardIntoUnifiedState()`).
13. **`P1-06` — Dungeon/Gate system remains local-only:** `HunterSystemView.tsx:507,1540` calls local `createHunterDungeon()` and renders `hunter.dungeons`; server `activeDungeon` is a generic single-floor counter missing named Gates, grades, key checks, S-Rank eligibility, multiple run history, and rewards. `HunterSystemView.tsx:1546` also checks `relicInventory?.dungeon_key` instead of `hidden_dungeon_key`.
14. **`P1-07` — Missing legacy migration preview for Soldiers, Relics, Boss & Gates:** `unifiedMigrationPreview.ts` covers XP, topics, goals, focus, tasks, coins, achievements, and titles — not `soldiers`, `loot`/`shopInventory`, `weekendBoss`, or `dungeons`.

### P2 — Polish, Consistency & Hygiene

15. **`P2-01` — Hardcoded inline XP & streak list drift:** `STUDY_REVISION_COMPLETED` (`20`) and `HABIT_COMPLETED` (`5`) are hardcoded in `unifiedRpgEngine.ts:219,259`; `STUDY_STREAK_MILESTONES` (`[3,7,14,21,30,60,100]`) diverges from `STREAK_REWARDS` (`[3,7,30]`).
16. **`P2-02` — Self-reported quest claim unnecessary Firestore write:** `claimServerUnifiedQuest` (`unifiedRpgServerService.ts:1828`) sets `changed: true` even when `status === 'self_reported_no_verified_reward'`.
17. **`P2-03` — `HunterSystemView.tsx:321` dead/legacy `rankInfo` & `rankProgression` memos** remain computed from `hunter.totalPomodoros`.
18. **`P2-04` — Stale report:** `UNIFIED_RPG_FINAL_INTEGRATION_REPORT.md` still references `18dad15` (`v2.0.0`) and uncommitted state.
19. **`P2-05` — Skill prereq check:** `skill_ult_sovereign` in `unifiedSystemsEngine.ts:214` requires only `skill_acad_synthesis` (not combat branch prereq).
20. **`P2-06` — `studyRpgConsumer.ts:75-85`** skips `/gamification/award` for `STUDY_GOAL_COMPLETED` even though `/gamification/award` accepts `daily_goal`.
21. **`P2-07` — Legacy `penaltyZone` naming:** Optional Recovery Sprint (`hunterSystemEngine.ts:1449-1595`) is active locally under `penaltyZone` identifiers (no automatic deductions exist; Penalty System remains inactive).

---

## 8. Unresolved Product / Balance Decisions (Do Not Invent — Requires Owner Approval)

1. **Shadow Stone price:** Legacy `SHOP_CATALOG` = `120` Coins vs server `RELIC_EXCHANGE_CATALOG` = `100` Coins. Which is authoritative going forward?
2. **Item catalog & XP-multiplier conflict:** `revision_elixir_2x`, `mana_crystal`, and `monarchs_dagger` grant XP multipliers (`2×` / `+50%`), conflicting with Unified RPG's `xpMultiplier: 0` rule. Confirm exact approved effect mapping for all 13 items in §5.3.
3. **Boss damage & defeat rewards:** Current server deals flat `1` dmg per event with `0` defeat payout; `maxHp * 1.35` capped at `2000`. Confirm base damage per activity, how `resolveUnlockedSkillEffects()` bonuses apply, and exact defeat rewards.
4. **Dungeon/Gate lifecycle rules:** Confirm whether multiple simultaneous active Gates remain allowed, what defines a qualifying Pomodoro (any verified ≥5m focus session vs ≥25m), and exact Gate clear rewards.
5. **Legion stats:** Keep 5 stats (`STR, AGI, INT, VIT, LUK`) or expand `HunterStatKey` to include `SEN`? Should server allies add passive stat points?
6. **Streak milestone allowlist:** Keep `[3, 7, 30]` (`STREAK_REWARDS`) or expand to `[3, 7, 14, 21, 30, 60, 100]` (`STUDY_STREAK_MILESTONES`)?
7. **Promotion Trial evidence:** Keep one-click promotion when stat gates are met, or require an explicit trial challenge/session?
8. **Legacy unverified coin excess:** Keep unverified excess (`local - cap`) read-only in a discrepancy archive (recommended)?
9. **Quest `q_daily_focus_1` target:** Keep code's `target: 2` (`30` Coins) or change to `1` per `docs/04_GAMEPLAY_RULEBOOK.md`?
10. **Bounded `lifetimeUniqueSourceKeys` strategy:** Confirm approved dedupe compaction/archival strategy within Spark (without adding unapproved collections).

---

## 9. Dependency-Aware 10-Phase Implementation Roadmap

| Phase | Scope | Expected Files | Key Exit Gate |
|---|---|---|---|
| **Phase 1 — Canonical Progression Engine** | Fix Habit `metadata.habitDate` mapping (UTC→explicit `dateStr`), hydrate `habits`/`studyRevisions`/`studyGoals` from Firestore, return structured HTTP errors from `api.ts`, add Unified retry outbox, stop redundant `/unified-event` when `/award` mirrors | `unifiedRpgStore.ts`, `progressionDispatcher.ts`, `src/lib/api.ts`, `server/gamificationFirestoreStore.ts`, `server/unifiedRpgServerService.ts` | Historical/forged habit, cold-start hydration, outbox 503-vs-403, replay tests pass |
| **Phase 2 — XP, Rank, Promotion & Reward Consistency** | Centralize inline XP (`20`, `5`) into shared config; switch `AchievementPassportModuleView` to `getUnifiedRpgViewModel()`; remove redundant `rankInfo` memos; confirm Promotion Trial & `q_daily_focus_1` policy; align streak list | `reward-config.ts`, `unifiedRpgEngine.ts`, `AchievementPassportModuleView.tsx`, `HunterSystemView.tsx` | Zero double-mint parity + Passport matches Hub/Hunter 21-stage Rank |
| **Phase 3 — Unified Wallet & Item Catalog** | Single shared `canonicalCatalog.ts` imported by server + UI (using starter contract); resolve `shadow_stone` destructive consume bug + `hidden_dungeon_key`/`dungeon_key` split; atomic buy/use/equip snapshots | New shared catalog module, `server/unifiedRpgServerService.ts`, `server/routes/gamification.routes.ts`, `HunterSystemView.tsx`, `src/lib/api.ts` | Catalog parity test passes; every UI buy/use button hits a valid server ID |
| **Phase 4 — Legion & Summon Integration** | Generate fresh `requestId` per intent (retained across retries); update `unifiedServerSnap` on summon; render server `legionSoldiers` + `relicInventory.shadow_stone`; align `ALLOWED_ALLY_BONUS_STATS` | `HunterSystemView.tsx`, `server/unifiedRpgServerService.ts`, `src/lib/api.ts` | Same-name new intent works; retry dedupes; roster & stone count match server |
| **Phase 5 — Boss Battle & Skill Effects** | Wire `resolveUnlockedSkillEffects()` into server Boss damage (`advanceRpgStateForActivity`); add versioned damage policy, atomic defeat payout (approved values), `previousBossId` spawn guard; keep Local Practice Raid isolated | `server/unifiedRpgServerService.ts`, `unifiedSystemsEngine.ts`, `HunterSystemView.tsx` | Unlocking a skill measurably increases server Boss damage; defeat pays once |
| **Phase 6 — Dungeon Gate Lifecycle** | Add `UnifiedDungeonRun[]` model + server create/enter/advance/claim routes porting exact `createHunterDungeon` semantics; remove blind generic floor auto-increment; migrate UI | `server/unifiedRpgServerService.ts`, `server/routes/gamification.routes.ts`, `src/lib/api.ts`, `HunterSystemView.tsx` | Standard/Hard/S-Rank Gate creation, key consumption, session dedupe & clear reward pass |
| **Phase 7 — Unified Quest Center** | Avoid no-op write on self-reported quest claims; display server timezone period key clearly; complete Daily Missions → Quest Center polish | `server/unifiedRpgServerService.ts`, `SystemQuestsSection.tsx`, `DailyMissionsPanel.tsx` | IST midnight rollover (18:29/18:31 UTC), claim-once, self-reported 0-reward pass |
| **Phase 8 — Legacy Compatibility & Safe Migration** | Extend `unifiedMigrationPreview.ts` for Soldiers, Relics/Loot, Boss & Gates; add bounded/compacted `lifetimeUniqueSourceKeys` strategy; prove idempotent dry-run (`writePerformed: false`) + rollback | `unifiedMigrationPreview.ts`, `unifiedRpgEngine.ts`, `UnifiedRpgOverviewPanel.tsx` | Dry-run zero writes; second run zero delta; doc size well under 1 MiB |
| **Phase 9 — UI, Responsive & Animation Integration** | Gate animations/toasts strictly on server `applied` (never `duplicate`/failure); explicit `Local/Offline` vs `Server Synced` badges; reduced-motion & safe-area polish | `HunterSystemView.tsx`, `UnifiedRpgOverviewPanel.tsx`, `SystemQuestsSection.tsx`, `AchievementPassportModuleView.tsx` | Consistent motion & copy truthfulness across all 5 worlds |
| **Phase 10 — End-to-End Testing & Release Verification** | Full `typecheck`, unit/integration suites, Firestore Emulator rules suite, `build:prod`, `git diff --check`, Secret Scan, and authenticated browser QA at `360×800`, `390×844`, `768px`, `1024px`, `1440px` | `UNIFIED_RPG_RELEASE_READINESS_REPORT.md`, `UNIFIED_RPG_FINAL_INTEGRATION_REPORT.md` | All gates in Master Pack `qa/RELEASE_CHECKLIST.md` verified with evidence |

---

## 10. Test Strategy & Verification Commands (Local / Emulator)

- Static check & build: `npm run typecheck`, `npm run build:prod`, `git diff --check`
- Focused RPG & integration suites (`96` static `test(...)` blocks found across 11 files):
  - `test/unified_rpg_core.test.ts` (5), `test/unified_rpg_v2_systems.test.ts` (3), `test/unified_rpg_audit_cutover.test.ts` (7), `test/unified_rpg_live_cutover.test.ts` (4), `test/unified_rpg_cutover.test.ts` (10)
  - `test/study_rpg_hunter_integration.test.ts` (14), `test/hunter_integrity_acceptance.test.ts` (9), `test/hunter_system.test.ts` (6), `test/hunter_rank_artwork.test.ts` (6), `test/hunter_world_presentation.test.ts` (3), `test/achievement_passport.test.ts` (19)
- Full suite & Firestore rules emulator: `npm test`, `npm run test:all-rules`
- **Missing tests to add in Phases 1–8:**
  1. Historical Habit date through `mapVerifiedEventToUnifiedEvent` → API → server verification (including missing/forged date & IST boundary).
  2. Cold-start Firestore source hydration for `habits`, `studyRevisions`, `studyGoals`.
  3. Outbox recovery distinguishing `503`/network retry from `400`/`403`/`404` permanent rejection.
  4. Catalog parity (`assertCatalogParity`) across client UI & server buy/use/equip allowlists.
  5. Legion same-name new-intent summon vs retry duplicate + UI snapshot update assertion.
  6. Server Boss damage changing before/after Skill unlock + atomic defeat reward + concurrent final hits.
  7. Server Dungeon/Gate create/enter/advance/clear/claim + multi-run history + key consumption.
  8. Document size regression test keeping `UnifiedServerState` safely below Firestore's 1 MiB limit.
  9. Passport projection reading Unified 21-stage Rank/Level/XP.
  10. Migration preview covering Soldiers, Relics, Boss, and Gates (dry-run idempotency).
