# UNIFIED_RPG_MIGRATION_SAFETY_REPORT.md

## Safety Guarantees
1. **No blind XP summing:** `getUnifiedRpgViewModel()` and `buildUnifiedMigrationPreview()` strictly use the authoritative Study RPG `totalXP` baseline and NEVER add `hunter.exp` or `hunter.academic.academicXp`.
2. **Stale lower overwrite blocked:** `saveCachedAuthoritativeStudyXp()` ignores any lower value than the previously verified authoritative XP for that UID.
3. **Strict UID isolation:** Cache keys are scoped by UID (`ff_unified_auth_xp_cache_v1_<uid>`); another UID never inherits cached progress.
4. **One-time Coin migration:** `migrateLegacyHunterCoins()` uses a permanent `legacyCoinsMigrated` flag; `0` initial coins does not block a later genuine import, and `>0` cannot repeat even after 500+ transactions.
5. **No production migration executed:** `writePerformed: false`, `requiresApproval: true`. Legacy Study RPG and Hunter stores remain intact for instant rollback.
