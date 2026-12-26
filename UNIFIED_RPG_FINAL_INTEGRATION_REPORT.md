# UNIFIED_RPG_FINAL_INTEGRATION_REPORT.md

## 1. Base Commit
- **Branch:** `main`
- **Base Commit:** `52a5f00` (`feat(unified-rpg): live view-model cutover, minimal-rpg 35/35 rank art & unified-profile API`)

## 2. P0 Bugs Fixed in This Pass
1. **`WorldHeroBanner` Dual Progression Eliminated (`HunterSystemView.tsx`):**
   - Previously passed legacy `hunter.level`, `hunter.xp`, `xpCap`, `xpPct`, `rankInfo.current/next`, and `hunter.coins`.
   - Now receives `unifiedVm.overallLevel`, `unifiedVm.currentLevelXp`, `unifiedVm.levelXpRequired`, `unifiedVm.progressPercent`, `unifiedRankCurrent` (canonical 21-stage theme label + `Stage X/21`), `unifiedRankNext`, and `unifiedVm.coins`.
2. **Game Mode OFF No Longer Hides Character (`HunterSystemView.tsx`):**
   - Both Game Mode OFF branches (with `academicTrackingEnabled || trackXpWhileOff`, and without) now mount `<UnifiedRpgOverviewPanel />` at the top so the user's Unified character identity stays visible regardless of Game Mode.
3. **Live Server Hydration Wired (`HunterSystemView.tsx`):**
   - Calls `api.getUnifiedRpgProfile()` once per UID/refresh (zero polling, zero new Firestore listeners, `cancelled` guard on UID switch, saves higher authoritative XP to cache).

## 3. Safety Confirmations
- `firestore.rules`: **Untouched**
- Firebase project configuration: **Untouched**
- Production migration: **NOT executed** (`writePerformed: false`)
- Penalty System: **Inactive**
- Commit / Push / Deploy: **NOT performed**

## 4. Remaining Unverified / Follow-Up Items
- Interactive authenticated browser QA at 360×800 / 390×844 / 768px / 1024px / 1440px.
- Full Firestore Emulator `npm test` run.
- Server-authoritative Unified Coin Wallet & Quest Center write endpoints.
