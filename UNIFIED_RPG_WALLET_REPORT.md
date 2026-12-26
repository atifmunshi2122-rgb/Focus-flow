# UNIFIED_RPG_WALLET_REPORT.md

## Architecture
- Pure domain foundation: [unifiedCoinWallet.ts](file:///Users/munshimdatif/Downloads/Focus-flow/src/features/gamification/unified/unifiedCoinWallet.ts)
- Single balance across all 5 themes (`legacyCoins` surfaced in `getUnifiedRpgViewModel()` as read-only compatibility until explicit one-time migration).
- Permanent `legacyCoinsMigrated` flag prevents duplicate migration even after 500+ subsequent transactions while ensuring `0` initial coins never blocks a later genuine import.
- Non-negative balance invariant, duplicate `sourceEventId` rejection, and cosmetic-only shop catalog (`xpMultiplier: 0`).
- **Penalty System:** Completely **inactive** (`penalty_redemption` reason type reserved only).

## Remaining Work
- Server-authoritative Express/Admin endpoints for wallet earn/spend/shop purchase persistence (currently pure client/domain helpers; production migration NOT executed).
