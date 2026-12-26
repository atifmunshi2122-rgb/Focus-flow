# UNIFIED_RPG_QUEST_CENTER_REPORT.md

## Current Consolidation Status
- `SystemQuestsSection.tsx` now reads its progression header from the canonical `getUnifiedRpgViewModel()` (`Loading canonical progression…` while hydrating; no more `Syncing with Server — Level 1 (0 XP)` flash).
- Unified Quest Engine implemented in [unifiedSystemsEngine.ts](file:///Users/munshimdatif/Downloads/Focus-flow/src/features/gamification/unified/unifiedSystemsEngine.ts):
  - `CORE_UNIFIED_QUESTS` (`daily`, `weekly`, `personal`).
  - `advanceUnifiedQuestOnce()` deduplicates per event ID.
  - `claimUnifiedQuestRewardOnce()` guarantees idempotent claims and strictly blocks `self_reported` personal quests from minting verified XP or Coins.
- Legacy `DailyMissionsPanel.tsx` and `systemPopupStore.ts` notification preferences remain intact for rollback safety.

## Remaining Work
- Wire `DailyMissionsPanel.tsx` and `SystemQuestsSection.tsx` to a single persisted server-side Quest Center endpoint (`POST /gamification/quests/claim`) once Unified write cutover is approved.
