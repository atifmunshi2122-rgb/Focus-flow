# FocusFlow — Gameplay Improvement Report

**Audit Scope:** `ArcadeGames.tsx` & `gamingZoneEngine.ts`. Zero code modified.

1. **`GAME-01` (P2) — Unified Pause/Resume Across All 7 Games:**
   - **File:** `src/components/gamification/ArcadeGames.tsx` (lines 862, 1010, 1211 + `Game2048`)
   - **Problem:** Snake, Breakout, and Pong support Spacebar + button Pause/Resume, while `2048`, `Memory Matrix`, `Code Sprint` (60s timer), and `Binary & Math Blitz` (30s timer) keep ticking if the user switches away.
   - **Recommended Improvement:** Add Pause/Resume support to `CodeSprintGame`, `BinaryMathBlitzGame`, `MemoryMatrixGame`, and `Game2048` (with hidden board while paused for timed/memory games so pausing isn't abused).
2. **`GAME-02` (P2) — Per-Difficulty Personal Best Separation:**
   - **File:** `src/lib/gamingZoneEngine.ts:242` (`highScores: Partial<Record<ArcadeGameId, number>>`)
   - **Problem:** `highScores` stores one score per game regardless of `chill` vs `normal` vs `turbo`.
   - **Recommended Improvement:** Track `highScoresByDifficulty` alongside overall `highScores` so Turbo achievements are distinguishable from Chill runs.
3. **`GAME-03` (P3) — Streak & Combo Feedback:**
   - **File:** `src/components/gamification/GamingZoneView.tsx`
   - **Recommended Improvement:** Surface active streaks/combos in `Code Sprint` and `Binary & Math Blitz` and track `recentPlayed` + `playHistory` (last 20 runs).
