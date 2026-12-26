# UNIFIED_RPG_EVENT_PIPELINE_AUDIT.md

## Canonical Event Pipeline Status
| Stage | Implementation | Status |
|---|---|---|
| Activity Persistence Before Event | `topicProgressionBridge.ts` P0 save order (`RetryableTopicProgressionError` when `before` missing, skip deleted) | ✅ Verified |
| Deterministic Event Identity | `buildStableProgressionEventId()` + `mapVerifiedEventToUnifiedEvent()` lifetime `sourceKey` | ✅ Verified |
| Consumer-Specific Retry Guard | `progressionDispatcher.ts` per-UID single-flight retry + snapshotted `hunterEligibleAtEmit` | ✅ Verified |
| Lifetime Duplicate Block | `completedTopicIds` (Hunter) + `lifetimeUniqueSourceKeys` (Unified) + `legacyCoinsMigrated` (Wallet) | ✅ Verified |
| Authoritative Read Endpoint | `GET /gamification/unified-profile` (`api.getUnifiedRpgProfile()`) | ✅ Verified |
| Server-Side Unified Write Cutover | Shadow-flagged (`unifiedRpgEnabled: false` default); legacy `/gamification/award` stays authoritative | ⏳ Pending explicit cutover approval |
