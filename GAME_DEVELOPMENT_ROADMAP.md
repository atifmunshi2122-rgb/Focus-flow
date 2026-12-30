# FocusFlow — Game Zone Development Roadmap

**Audit Scope:** Prioritized roadmap (zero code modified during audit).

## Phase 1 — Fair Play, Timezone & Test Foundation (`P1`)
1. **`GSEC-01`:** Require `finalScore > 0` (or minimum play duration) for ticket rewards, enforce a daily ticket cap, and prevent free token-bypass restarts.
2. **`GTEST-01`:** Add unit tests for `gamingZoneEngine.ts` (tokens, daily challenge, weekly boss, UID isolation) and core game rules.

## Phase 2 — Gameplay & UX Polish (`P2`)
3. **`GDATE-01`:** Replace `getLocalDateKey()` with timezone-aware `getTodayDateString(timezone)` so daily challenges match user timezone.
4. **`GAME-01` / `GAME-02`:** Add Pause/Resume (with hidden board for timed/memory games) to `2048`, `Memory Matrix`, `Code Sprint`, and `Binary & Math Blitz`, plus per-difficulty high scores.
5. **`GUX-01` / `GUX-02`:** Add Search, Favourites, Recently Played, Play History, and native canvas touch/swipe controls for `Breakout` and `2048`.
6. **`GUX-03`:** Replace hardcoded `VIRUS_UI` dark colors where needed so Light Theme Studio modes look cohesive.

## Phase 3 — Optional Cloud & Social (`P3`)
7. **`GSEC-02` / `GPERF-01` / `GAUD-01`:** Optional Firestore sync for high scores/shop unlocks, debounce `localStorage` writes on `handleScoreChange`, add SFX volume slider, and opt-in "Share High Score" to `SocialActivityEvent`.
8. **Not Recommended:** Real-time multiplayer WebSockets for arcade games or merging Arcade Tickets into canonical Hunter RPG XP.
