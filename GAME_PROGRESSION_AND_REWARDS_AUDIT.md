# FocusFlow — Game Progression & Rewards Audit

**Audit Scope:** `gamingZoneEngine.ts:325-420`, `GamingZoneView.tsx:248-330`. Zero code modified.

## 1. Current Progression & Economy
- **Token Earning (`computeArcadeTokenBalance` at `gamingZoneEngine.ts:329`):** Derives tokens from Focus Sessions (`+2`), Tasks (`+1`), and Mastered Topics (`+1`) + `bonusTokens`, minus `tokensSpent`. `dailyTargetPct >= 100` unlocks Free Play.
- **Tickets & Weekly Boss:** Game completion awards `Math.max(5, Math.min(45, Math.floor(finalScore / 8)))` Tickets (`GamingZoneView.tsx:287`), deals `0.5x` Boss Strike DMG, and unlocks Shop themes, titles, Token Packs, and Streak Shields.
- **Integration Note:** Gaming Zone uses its own `ticketsBalance` + `bonusTokens` in `localStorage` (`ff_gaming_zone_v1_<uid>`), separate from Unified RPG Coins (`unifiedCoinWallet.ts`) and Hunter XP. Keeping Tickets separate from Hunter XP prevents arcade farming from inflating canonical Study/Focus Ranks!

## 2. Confirmed Progression & Anti-Abuse Gaps
- **`GSEC-01` (P1) — Instant-Death Ticket Farming & Free In-Game Restarts:**
  - **Files:** `GamingZoneView.tsx:287`, `ArcadeGames.tsx:36` (`runId`)
  - **Problem:** Dying at score `0` still awards `+5 Tickets`, and clicking Restart inside `ArcadeGameStage` resets `runId` without calling `handleLaunchGame` (never spending another token, yet calling `onGameEnd` on every death).
  - **Recommended Fix:** Require minimum score/duration (e.g. `finalScore > 0`) for ticket rewards, enforce a daily ticket cap, and either deduct a token on Restart (when not in Free Play) or cap tickets per launched session.
- **`GDATE-01` (P2):** `getLocalDateKey()` (`gamingZoneEngine.ts:272`) uses browser local clock instead of `settings.timezone` (`getTodayDateString`).
