# FocusFlow — RPG UI/UX Redesign Blueprint

**Audit Scope:** `GamificationHubView.tsx`, `HunterSystemView.tsx`, `HunterIdentityHeroFrame.tsx`, `TitleCollectionView.tsx`. Zero code modified.

- **Already Strong (`PASS`):** Hero-first hierarchy, `SystemQuestsSection`, `RankEvolutionSection`, `DailyMissionsPanel`, 5-world rank artwork (`hunterRankArtwork.ts`), `prefers-reduced-motion` + visibility pausing (`hunter_system_redesign.test.ts`), and `SYNC MISMATCH` diagnostics.
- **Targeted Improvements (`P2`):**
  1. Surface `Unlockable Now (2,625)` vs `Upcoming Sources (7,375)` filter in `TitleCollectionView.tsx` (`RPG2-02`).
  2. Ensure all RPG cards respect Light Theme Studio modes rather than hardcoded `#0B1021` navy backgrounds where Light themes are active.
  3. Add clear Skill Tree branch visualizer & optional respec modal (`RPG2-03`).
