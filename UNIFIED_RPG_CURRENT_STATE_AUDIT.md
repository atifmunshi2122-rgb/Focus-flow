# UNIFIED_RPG_CURRENT_STATE_AUDIT.md

## Baseline
- **Repository:** `https://github.com/atifmunshi2122-rgb/Focus-flow`
- **Branch / Commit:** `main` at `3c349fe`
- **Working Tree:** Clean prior to this audit/integration pass
- **Firebase Rules / Config:** Unchanged (Spark plan compliant)

## Verified Architecture Gap Analysis (Commit `3c349fe` → Now)
| Area | Previous State (`3c349fe`) | Status After This Pass |
|---|---|---|
| Overall XP & Infinite Level | Pure helper (`linear loop` from Lv 1) | Optimized **O(log L) binary search** (`calculateUnifiedLevelProgress`), exact parity through Level 1,000+ |
| 21-Stage Rank Ladder & Theme Labels | Only 7 broad tier names mapped per world | **105/105 distinct substage labels** (`getUnifiedStageDisplayLabel`, 5 worlds × 21 stages) |
| Unified Quest Engine | Mentioned in header comment only | Real state machine (`CORE_UNIFIED_QUESTS`, `advanceUnifiedQuestOnce`, `claimUnifiedQuestRewardOnce`) separating `verified_event` vs `self_reported` |
| Inventory / Equipment | Catalog array only (`ownedItemIds`) | Real slot-based state machine (`createDefaultInventoryState`, `equipInventoryItem`, `unequipInventorySlot`, `xpMultiplier: 0`) |
| Universal Coin Wallet | `processedEventIds` uncapped & no lifetime migration flag | Bounded `processedEventIds` + permanent `legacyCoinsMigrated` flag (`0` initial coins does NOT block later genuine migration; `>0` never repeats even after 500+ txs) |
| Habit Completion Event | Missing from `ProgressionEventType` | `'HABIT_COMPLETED'` added cleanly to `progressionEvents.ts`, `unifiedRpgStore.ts`, `studyRpgConsumer.ts` |
| QR Achievement Passport Rarity | Only `common..legendary` (`mythic`/`divine` downgraded to `common`) | Extended to `mythic` & `divine` in `types.ts`, `publicProjection.ts`, and `AchievementTrophyCard.tsx` |
| Unified RPG Overview UI | Not yet created | Added opt-in read-only `UnifiedRpgOverviewPanel.tsx` (single Player Status Plate, stats-only branch cards, shadow flag toggle, zero Firestore ops) |
| Production Cutover | Shadow-only (`unifiedRpgEnabled: false`) | **Still safely OFF** (awaiting explicit approval before live cutover) |

## Feature Maturity Matrix
| Feature | Pure Logic | Persisted | Wired to Real Event | UI Mounted | Automated Test |
|---|---|---|---|---|---|
| Unified XP / Level / 21-Stage Rank | ✅ | Local shadow (`ff_unified_rpg_v1_<uid>`) | ✅ via `progressionDispatcher.ts` (flag-gated) | Panel created (not replacing live UI yet) | ✅ |
| Universal Coin Wallet & Cosmetic Shop | ✅ | Pure helper (no server route yet) | Manual/migration ready | Pending Phase 3 UI | ✅ |
| Unified Quest Engine | ✅ | Pure helper | Pending live event cutover | Pending Phase 3 UI | ✅ |
| Boss 4-Phase & Dungeon Floors | ✅ | Pure helper | Pending live event cutover | Pending Phase 3 UI | ✅ |
| Skill Tree & Inventory/Equipment | ✅ | Pure helper | N/A | Pending Phase 3 UI | ✅ |
| Focus-Safe Animation Queue | ✅ | Pure helper | N/A | Pending Phase 3 UI | ✅ |
| QR Achievement Passport (Mythic/Divine) | ✅ | Existing secure server route | ✅ | ✅ | ✅ |
| Data Migration | Read-only preview | ❌ (`writePerformed: false`) | N/A | Preview data ready | ✅ |
