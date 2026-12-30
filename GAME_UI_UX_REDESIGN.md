# FocusFlow — Game Zone UI/UX Redesign Blueprint

**Audit Scope:** `GamingZoneView.tsx` (888 lines) & `MyHomeArcadeModal.tsx`. Zero code modified.

## 1. Current UI/UX Gaps
- **`GUX-01` (P2) — Missing Search, Favourites, Recently Played & Play History:** `GamingZoneView.tsx:235` supports only `categoryFilter` (`All`, `Classic`, `Puzzle`, `Brain`, `Speed`). No search box, favourite star toggle, recently played shelf, or play history log exists.
- **`GUX-02` (P2) — Mobile Canvas Touch Gestures:** `BreakoutGame` relies on mouse/arrows and `2048` relies on swipe buttons rather than native touch-drag/swipe on the board.
- **`GUX-03` (P2) — Theme Studio Hardcoding:** `GamingZoneView.tsx` uses `VIRUS_UI` dark hex constants (`#182238`, `#0B1020`, `#F4F5FA`) rather than adapting cleanly to Light Theme Studio modes.
- **`GUX-04` (P3) — Duplicated Arcade Launcher:** `MyHomeArcadeModal.tsx` duplicates game launching inside My Home; keep it as a thin wrapper around `GamingZoneView` / `ArcadeGameStage`.

## 2. Proposed Game Zone Layout
- **Top Strip:** Search input + Category pills (`All`, `Classic`, `Puzzle`, `Brain`, `Speed`, `Favourites`) + Token/Ticket balance + Daily Challenge progress pill.
- **Continue / Recently Played Row:** Up to 3 recently played games with 1-click Play and personal bests.
- **Game Grid (`1/2/3` cols responsive):** SVG cover artwork (preserved), Favourite toggle, Difficulty badge, Personal Best, and "How to Play" popover.
- **Tabs:** `Arcade` | `Weekly Boss` | `Ticket Shop` | `Stats & History`.
