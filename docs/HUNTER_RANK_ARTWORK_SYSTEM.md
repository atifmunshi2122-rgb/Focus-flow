# FocusFlow — Multi-World Hunter Rank Artwork System

## 1. Architecture Overview

The Multi-World Hunter Rank Artwork System adds visual rank emblems across all **5 FocusFlow worlds** (`5 worlds × 7 ranks = 35 slots`) while preserving the existing rank calculation engine (`src/features/gamification/gameMode/gameModeStore.ts` + `src/features/gamification/hunterSystemEngine.ts`) as the **single source of truth**.

Key architectural layers:

| Layer | File | Responsibility |
| --- | --- | --- |
| **Engine (Single Source of Truth)** | `src/features/gamification/gameMode/gameModeStore.ts` | Defines `GAME_THEME_SKINS`, exact 7 ranks per world, Pomodoro thresholds (`0, 10, 50, 150, 300, 500, 1000`), and `resolveThemeRank()`. Unchanged. |
| **Artwork Registry** | `src/features/gamification/hunterRankArtwork.ts` | Typed 35-slot manifest (`HUNTER_RANK_ARTWORK`), safe resolvers (`resolveHunterRankArtwork`, `listWorldRankArtwork`, `resolveWorldRankProgression`), path sanitization, and disk inventory tracking. |
| **Reusable UI Component** | `src/components/gamification/HunterRankArtwork.tsx` | Displays rank artwork with WebP → PNG → procedural SVG placeholder fallback, module-level failed-URL cache, fixed 1:1 aspect ratio (zero CLS), lazy loading, and reduced-motion support. |
| **Passport Manifest Adapter** | `src/components/gamification/passport/artwork/RankArtworkManifest.ts` | Bridges Achievement Passport artwork components (`RankArtworkFrame`, `RankArtworkLoader`) directly to `HUNTER_RANK_ARTWORK` with zero duplicated definitions. |
| **Hunter System UI** | `src/components/gamification/worlds/WorldHeroBanner.tsx`, `src/components/gamification/HunterSystemView.tsx` | Displays active rank artwork in every world hero and upgrades the Rank Monument into a full 7-rank progression gallery. |
| **Public Achievement Passport** | `src/components/gamification/passport/HunterRankShowcase.tsx` | Renders the read-only Current → Next rank showcase plus the 7-rank world ladder using the exact same artwork system. |

---

## 2. Five-World Exact Mapping

All 5 worlds share the canonical rank IDs (`tier_0` .. `tier_6`), ascending order (`1` .. `7`), and Pomodoro thresholds (`0, 10, 50, 150, 300, 500, 1000`). Switching worlds updates only the active visual presentation—never XP, level, verified Pomodoros, or rank progress.

| Order | Rank ID | Engine Code | Min Pomodoros | Solo Leveling (`solo-leveling`) | Jujutsu Kaisen (`jujutsu-inspired`) | Soulsborne (`soulsborne-inspired`) | Cyberpunk (`cyberpunk`) | Minimal RPG (`minimal-rpg`) |
| :---: | :---: | :---: | :---: | --- | --- | --- | --- | --- |
| 1 | `tier_0` | `E` | 0 | **E** — Awakened Apprentice | **Grade 4** — First-Year Sorcerer | **Tarnished** — Maidenless Wanderer | **Script Kiddie** — Street Deck Rookie | **Lv.1** — Novice |
| 2 | `tier_1` | `D` | 10 | **D** — Official Hunter | **Grade 3** — Field Sorcerer | **Ashen One** — Ember Seeker | **Runner** — Sub-Net Intruder | **Lv.2** — Apprentice |
| 3 | `tier_2` | `C` | 50 | **C** — Skilled Hunter | **Semi-2** — Vow Keeper | **Kindled** — Oathbound Knight | **Fixer** — Contract Specialist | **Lv.3** — Practitioner |
| 4 | `tier_3` | `B` | 150 | **B** — Elite Hunter | **Grade 2** — Domain Tactician | **Champion** — Cinder Slayer | **Breacher** — Blackwall Diver | **Lv.4** — Specialist |
| 5 | `tier_4` | `A` | 300 | **A** — High-Level Hunter | **Semi-1** — Cursed Technique Master | **Demigod** — Shardbearer | **Cyberdeck Ace** — Overclock Architect | **Lv.5** — Expert |
| 6 | `tier_5` | `S` | 500 | **S** — Nation-Level Power | **Grade 1** — Apex Sorcerer | **Lord of Cinder** — Heir of Fire | **Legend** — Afterlife Icon | **Lv.6** — Master |
| 7 | `tier_6` | `Monarch` | 1000 | **Monarch** — Monarch of Shadows | **Special Grade** — Honored One | **Elden Lord** — Monarch of the Erdtree | **Netrunner Legend** — Ghost in the Grid | **Grandmaster** — Focus Grandmaster |

---

## 3. Asset Directory & Naming Conventions

```text
public/assets/hunter-ranks/
  solo-leveling/          rank-01.webp .. rank-07.webp  (7/7 present)
  jujutsu-inspired/       rank-01.webp .. rank-07.webp  (7/7 present)
  soulsborne-inspired/    rank-01.webp .. rank-07.webp  (7/7 present)
  cyberpunk/              rank-01.webp .. rank-07.webp  (7/7 present)
  minimal-rpg/            rank-01.webp .. rank-07.webp  (0/7 present — placeholders active)
```

- **Format priority:** WebP primary (`rank-0X.webp`), PNG fallback (`rank-0X.png`), procedural world-themed SVG emblem (`RankArtworkFallback`) when unavailable or on error.
- **Recommended export:** `512×512` WebP at quality `85` (~24–64 KB per image; total for 28 images is `1.2 MB`).

---

## 4. Adding Artwork & Replacing Placeholders (`minimal-rpg`)

1. Generate the 7 Minimal RPG emblems (`rank-01.webp` through `rank-07.webp`, or `.png`).
2. Optimize to 512px WebP (optional but recommended):
   ```bash
   cwebp -q 85 -resize 512 0 input.png -o public/assets/hunter-ranks/minimal-rpg/rank-01.webp
   ```
3. Place all 7 files in `public/assets/hunter-ranks/minimal-rpg/`.
4. Open `src/features/gamification/hunterRankArtwork.ts` and change:
   ```ts
   export const WORLD_ARTWORK_AVAILABILITY: Readonly<Record<GameThemeId, boolean>> = {
     solo_leveling: true,
     jujutsu_kaisen: true,
     soulsborne: true,
     cyberpunk: true,
     minimal_rpg: true, // <-- flip from false to true
   };
   ```
5. Update `test/hunter_rank_artwork.test.ts` inventory assertion (`availableCount: 35`, `missingCount: 0`) and run `npm run typecheck && npm run build`.

---

## 5. Component Usage Examples

```tsx
import { HunterRankArtwork } from './components/gamification/HunterRankArtwork';

// Active hero emblem (eager loaded)
<HunterRankArtwork
  worldId="solo_leveling"
  rankId="tier_4"
  size="md"
  variant="emblem"
  isCurrent
  priority
/>

// Locked rank card inside a progression gallery (lazy loaded)
<HunterRankArtwork
  worldId="cyberpunk"
  rankId="rank-07"
  size="xs"
  variant="card"
  locked
  showGlow={false}
/>
```

Supported props: `worldId`, `rankId` (`tier_0`..`tier_6`, `rank-01`..`rank-07`, `1`..`7`, engine code, or world rank name), `size` (`xs | sm | md | lg | xl`), `variant` (`card | badge | emblem | showcase`), `showGlow`, `showBorder`, `animation` (`none | subtle | float | pulse`), `fallback`, `locked`, `isCurrent`, `priority`, `reducedMotion`, `displayLabel`, `className`.

---

## 6. Achievement Passport Integration

- Public Achievement Passport (`PassportIdentityHero` and `HunterRankShowcase`) consumes the exact same registry via `RankArtworkManifest.ts` and `HunterRankArtwork.tsx`.
- Strictly **read-only**: renders only the public snapshot's permitted world, active rank, next rank progress, and 7-rank visual ladder.
- **Zero private leaks**: no emails, UIDs, expenses, notes, or private Study OS records are accessed or rendered.
- **Zero extra Firestore reads**: all 35 rank definitions and static WebP assets are bundled/served as static files from `public/assets/hunter-ranks/`.

---

## 7. Performance & Accessibility Notes

- **Zero CLS:** Every `HunterRankArtwork` container enforces `aspect-square` with explicit width/height attributes.
- **Zero repeated 404s:** `FAILED_ARTWORK_URLS` caches failed image URLs in memory for the session; worlds with `assetAvailable: false` (`minimal_rpg`) never issue image network requests at all.
- **Reduced Motion:** Honors both `prefers-reduced-motion` (`useReducedMotion()`) and explicit `reducedMotion` props.
- **Security:** `isSafeLocalArtworkPath()` allows only relative `/assets/...` image paths and rejects external URLs or path traversal.

---

## 8. Testing Instructions

```bash
node --import tsx --import ./test/test_bootstrap.ts --test test/hunter_rank_artwork.test.ts
npm run typecheck
npm run build
```

---

## 9. Complete 35-File Asset Checklist

### World 1 — Solo Leveling (`public/assets/hunter-ranks/solo-leveling/`) — 7/7 Present
- [x] `rank-01.webp` — E (Awakened Apprentice)
- [x] `rank-02.webp` — D (Official Hunter)
- [x] `rank-03.webp` — C (Skilled Hunter)
- [x] `rank-04.webp` — B (Elite Hunter)
- [x] `rank-05.webp` — A (High-Level Hunter)
- [x] `rank-06.webp` — S (Nation-Level Power)
- [x] `rank-07.webp` — Monarch (Monarch of Shadows)

### World 2 — Jujutsu Kaisen-Inspired (`public/assets/hunter-ranks/jujutsu-inspired/`) — 7/7 Present
- [x] `rank-01.webp` — Grade 4 (First-Year Sorcerer)
- [x] `rank-02.webp` — Grade 3 (Field Sorcerer)
- [x] `rank-03.webp` — Semi-2 (Vow Keeper)
- [x] `rank-04.webp` — Grade 2 (Domain Tactician)
- [x] `rank-05.webp` — Semi-1 (Cursed Technique Master)
- [x] `rank-06.webp` — Grade 1 (Apex Sorcerer)
- [x] `rank-07.webp` — Special Grade (Honored One)

### World 3 — Soulsborne-Inspired (`public/assets/hunter-ranks/soulsborne-inspired/`) — 7/7 Present
- [x] `rank-01.webp` — Tarnished (Maidenless Wanderer)
- [x] `rank-02.webp` — Ashen One (Ember Seeker)
- [x] `rank-03.webp` — Kindled (Oathbound Knight)
- [x] `rank-04.webp` — Champion (Cinder Slayer)
- [x] `rank-05.webp` — Demigod (Shardbearer)
- [x] `rank-06.webp` — Lord of Cinder (Heir of Fire)
- [x] `rank-07.webp` — Elden Lord (Monarch of the Erdtree)

### World 4 — Cyberpunk (`public/assets/hunter-ranks/cyberpunk/`) — 7/7 Present
- [x] `rank-01.webp` — Script Kiddie (Street Deck Rookie)
- [x] `rank-02.webp` — Runner (Sub-Net Intruder)
- [x] `rank-03.webp` — Fixer (Contract Specialist)
- [x] `rank-04.webp` — Breacher (Blackwall Diver)
- [x] `rank-05.webp` — Cyberdeck Ace (Overclock Architect)
- [x] `rank-06.webp` — Legend (Afterlife Icon)
- [x] `rank-07.webp` — Netrunner Legend (Ghost in the Grid)

### World 5 — Minimal RPG (`public/assets/hunter-ranks/minimal-rpg/`) — 0/7 Present (Styled Fallbacks Active)
- [ ] `rank-01.webp` — Lv.1 (Novice)
- [ ] `rank-02.webp` — Lv.2 (Apprentice)
- [ ] `rank-03.webp` — Lv.3 (Practitioner)
- [ ] `rank-04.webp` — Lv.4 (Specialist)
- [ ] `rank-05.webp` — Lv.5 (Expert)
- [ ] `rank-06.webp` — Lv.6 (Master)
- [ ] `rank-07.webp` — Grandmaster (Focus Grandmaster)
