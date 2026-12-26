# UNIFIED_RPG_CUTOVER_PLAN.md

## Staged Cutover Strategy (Zero Big-Bang Risk)

### Stage 0 — Current State (SAFE)
- `unifiedRpgEnabled` defaults to `false`.
- Live Study RPG, Hunter Combat, and Hunter Academic continue operating unchanged.
- Read-only `UnifiedRpgOverviewPanel.tsx` and `buildUnifiedMigrationPreview()` are available for opt-in verification.

### Stage 1 — Shadow Mode Verification (1–2 weeks)
- Enable `unifiedRpgEnabled: true` on a test account only.
- Compare live Study RPG / Hunter events against `ff_unified_rpg_v1_<uid>` shadow state.
- Confirm zero duplicate XP awards, zero missed transitions, and clean retry behavior across StudyView, Sheets sync, Tasks, Pomodoro, Stopwatch, Goals, Revisions, Habits, and Streaks.

### Stage 2 — Authoritative Persistence & Single-Source Cutover
- Persist Unified `overallXp` & Universal Coin Wallet transactions through an authenticated Express/Admin endpoint (reusing existing `server/gamificationService.ts` patterns — zero new `firestore.rules` changes required).
- Disable legacy dual-XP awarding for Unified-owned event types so one real activity mints XP **exactly once**.
- Keep legacy Study RPG / Hunter stores as read-only archive projections for rollback safety.

### Stage 3 — Full UI Replacement
- Mount `UnifiedRpgOverviewPanel` as the primary header plate across `GamificationHubView` & `HunterSystemView`, consolidating `DailyMissionsPanel` + `SystemQuestsSection` into the single Quest Center backed by `CORE_UNIFIED_QUESTS`.

### Rollback Plan
1. Flip `unifiedRpgEnabled` back to `false` (instant, zero data loss).
2. Legacy Study RPG, Hunter Combat, and Hunter Academic balances remain intact and unmodified throughout Stages 0–1.
3. No `firestore.rules`, production Firebase config, or source records are overwritten during rollback.
