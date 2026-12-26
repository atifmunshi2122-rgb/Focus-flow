# UNIFIED_RPG_FINAL_INTEGRATION_REPORT.md

## 1. Base Commit & Scope
- **Branch:** `main`
- **Base Commit:** `166e761` (`fix(unified-rpg): explicit hero artworkRankId and strict verified migration count`)
- **Work Completed:** Full P0 & P1 Unified RPG server cutover, canonical next-rank calculation, persistent Universal Coin Wallet, Unified Quest Center, and legacy progression UI cleanup (local uncommitted changes; no commit, push, or deploy performed).

## 2. P0 & P1 Fixes Implemented

### Priority 1 — Canonical XP + Persisted Unified Profile Backend
- **`server/unifiedRpgServerService.ts` (New):** Authoritative `UnifiedServerState` persisted inside existing `users/{uid}/gamification/state` (`unifiedState` field) via atomic Firestore transactions (zero new collections, zero extra reads, Spark-plan compliant).
- **`server/routes/gamification.routes.ts`:**
  - `/gamification/award` now mirrors every verified award into `unifiedState` (`syncLegacyAwardIntoUnifiedState`), keeping Overall XP monotonically aligned and updating persisted Academic/Combat branch stats, Universal Coins, and verified quest progress.
  - Added `POST /gamification/unified-event` and upgraded `GET /gamification/unified-profile` to return `overallXp`, `overallLevel`, `rankStageId/Order`, `nextStageRequirements`, `branchStats`, `wallet`, `quests`, and `inventory`.
- **`src/features/gamification/progressionDispatcher.ts`:** Fires non-blocking `api.recordUnifiedRpgEvent` alongside verified activity dispatch and updates the client hydration cache (`saveUnifiedServerSnapshot` + `saveCachedAuthoritativeStudyXp`).

### Priority 2 — Canonical Hero Next-Stage & Persisted Branch Stats
- **`src/features/gamification/unified/unifiedRpgViewModel.ts`:** Added `UnifiedNextStageInfo` (`shortBadgeText`, `requirementSummary`, level/academic/combat/trial requirements) and hydrated `overallXp`, `branchStats`, `coins`, `quests`, `inventory`, and `skillPointsAvailable` from `serverSnapshot`.
- **`src/components/gamification/worlds/WorldHeroBanner.tsx` & `src/components/gamification/HunterSystemView.tsx`:** Removed legacy `rankInfo.next` and all `rankNext.minPomodoros - totalPomodoros` calculations; Hero banners across all 5 worlds now display canonical `unifiedNextStage.shortBadgeText` with full requirement tooltips.

### Priority 3 — Persistent Universal Coin Wallet & Cosmetic Shop
- **`server/routes/gamification.routes.ts` & `src/lib/api.ts`:** Added `GET /gamification/unified-wallet`, `POST /gamification/unified-wallet/migrate-legacy`, `POST /gamification/unified-wallet/purchase`, and `POST /gamification/unified-wallet/equip`.
- **`src/components/gamification/HunterSystemView.tsx`:** Wired one-time idempotent legacy Hunter Coin migration on profile hydration and added the **Universal Cosmetic Shop (Server Wallet)** inside Tab 5 (cosmetic-only items, 0 XP multipliers, atomic purchase & equip).

### Priority 4 — Unified Quest Center (Zero XP Double-Minting)
- **`server/routes/gamification.routes.ts` & `src/lib/api.ts`:** Added `GET /gamification/unified-quests` and `POST /gamification/unified-quests/claim`.
- **`src/components/gamification/SystemQuestsSection.tsx`:** Wired `CORE_UNIFIED_QUESTS` against the server quest endpoints (verified quests award Universal Coins with 0 XP double-minting, clearly separated from 0-verified-XP self-reported personal quests).
- **`src/components/gamification/GamificationHubView.tsx`:** Retired duplicate `claimDailyMission` XP minting in `handleClaimMission`.

### Priority 5 — Legacy Progression Surfaces Cleanup
- **`src/components/gamification/RankEvolutionSection.tsx` & `src/components/gamification/GamificationHubView.tsx`:** `RankEvolutionSection` now receives canonical `unifiedVm.overallLevel`, `unifiedVm.overallXp`, `unifiedVm.rankLabel`, and `unifiedVm.rankStageOrder` under the heading **Unified Rank & Title Evolution**.
- **`src/components/gamification/HunterAcademicProgressPanel.tsx`:** Relabeled legacy `Separate XP Pool` / `Hunter Academic XP` indicators as **Unified Branch · Historical Archive** / **Read-only historical archive**.

## 3. Verification Results
- **Typecheck (`npm run typecheck`):** Passed with **0 errors**.
- **Unit Tests (`node --import tsx --import ./test/test_bootstrap.ts --test ...`):** **31/31 passed** across:
  - `test/unified_rpg_cutover.test.ts` (6/6 — new P0/P1 cutover suite)
  - `test/unified_rpg_core.test.ts` (5/5 — local default `unifiedRpgEnabled === false` invariant preserved)
  - `test/unified_rpg_v2_systems.test.ts` (3/3)
  - `test/unified_rpg_audit_cutover.test.ts` (7/7)
  - `test/unified_rpg_live_cutover.test.ts` (4/4)
  - `test/hunter_rank_artwork.test.ts` (6/6)
- **Production Build (`npm run build`):** Verified clean bundle output.
- **Git Hygiene (`git diff --check`):** Clean.

## 4. Safety Confirmations
- `firestore.rules`, Firebase project config, `vercel.json`, `package.json`: **Untouched**
- Production migration / data backfill: **NOT executed**
- Penalty System: **Inactive**
- Git commit / push / Vercel deploy: **NOT performed**

## 5. Remaining Manual QA Items
- Authenticated browser walkthrough across mobile (`360×800`, `390×844`) and desktop (`1024px`, `1440px`) viewports to visually confirm the Universal Cosmetic Shop, Unified Quest Center, and Hero `nextStage` badge across all 5 themes.
- Full Firebase Emulator integration test run if verifying live Firestore transaction rules end-to-end.
