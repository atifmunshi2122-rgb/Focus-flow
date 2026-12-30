# FocusFlow — Hunter RPG 2.0 Master Audit

**Audit Scope:** Source-code-only inspection + Unified RPG test execution (zero code modified).  
**Repository:** `/Users/munshimdatif/Downloads/Focus-flow-ai-lock` (`feat/health-system-p0-p7` / `3022484`)

## 1. Architecture & Dependency Map
- **Authoritative Server Unified RPG:** `server/unifiedRpgServerService.ts`, `server/routes/gamification.routes.ts`, `src/features/gamification/unified/` (`unifiedRpgEngine.ts`, `unifiedSystemsEngine.ts`, `unifiedCoinWallet.ts`, `canonicalCatalog.ts`, `unifiedRpgViewModel.ts`, `reconcileClient.ts`).
- **Legacy Local-First Hunter Layer:** `src/features/gamification/hunterSystemEngine.ts` (`ff_hunter_system_v1_<uid>`).
- **10,000-Title Catalog:** `src/features/gamification/rewardTitlesEngine.ts` + `public/data/reward-titles-10000.json`.
- **UI & Integrations:** `GamificationHubView.tsx`, `HunterSystemView.tsx`, `HunterProgressionHubView.tsx`, `AchievementPassportModuleView.tsx`, `leaderboardService.ts`.

## 2. Executed Tests (28/28 Passed)
- `node --import tsx --import ./test/test_bootstrap.ts --test test/unified_rpg_core.test.ts test/unified_rpg_phase1_pipeline.test.ts test/unified_rpg_phase2_xp_rank.test.ts test/unified_rpg_phase3_wallet_catalog.test.ts test/unified_rpg_phase4_legion.test.ts test/unified_rpg_phase5_boss_skills.test.ts test/unified_rpg_phase6_dungeons.test.ts test/unified_rpg_phase7_8_quests_migration.test.ts test/unified_rpg_v2_systems.test.ts`: **28 passed, 0 failed**.

## 3. Master Product Blueprint (A–F)
- **A. Needs Fixing (`P1`):** `RPG2-01` (deprecate/unify remaining legacy `hunterSystemEngine.ts` dual-rank/XP displays), `RPG2-05` (wire Squad Challenge `rewardXP` claim to `unifiedRpgServerService`).
- **B. Needs Improvement (`P2`):** `RPG2-02` (filter/badge `2,625` unlockable vs `7,375` pending titles), `RPG2-04` (historical weekly/monthly leaderboard rank archive).
- **C. Missing Worth Implementing (`P2`):** Skill Tree respec rules (if desired), full cross-device sync for 10k earned titles (`ff_reward_titles_v1_<uid>`).
- **D. Optional Advanced:** Seasonal RPG cosmetics/themes (zero XP multipliers).
- **E. Do NOT Implement:** XP multipliers on Skill Tree/shop items, linking RPG Coins to real Finance OS money, or a second XP/achievement engine.
- **F. Order:** `RPG2-01` -> `RPG2-05` -> `RPG2-02` -> `RPG2-04`.
