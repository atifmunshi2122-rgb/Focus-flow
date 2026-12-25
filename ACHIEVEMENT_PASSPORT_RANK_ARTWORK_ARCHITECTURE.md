# Achievement Passport — Future Rank Artwork Architecture

No rank artwork images are generated in this phase. This document describes the complete plug-and-play architecture prepared for future artwork integration.

## Asset Structure

```
public/assets/passport/ranks/<world-id>/<rank-id>.webp
```

- **Worlds (5):** `solo_leveling`, `jujutsu_kaisen`, `soulsborne`, `cyberpunk`, `minimal_rpg`
- **Canonical Rank IDs (7):** `tier_0` through `tier_6` (mapped deterministically from `GAME_THEME_SKINS[i].ranks`)
- **Total unique slots:** `35`

## Component Responsibilities

1. `RankArtworkManifest.ts` — Single source of truth containing all 35 `RankArtworkManifestEntry` records. Every entry currently has `assetAvailable: false`.
2. `RankArtworkFallback.tsx` — Procedural geometric SVG/CSS rank emblem styled per world palette and fallback tier (`novice` .. `sovereign`). Zero external URLs, zero broken image icons.
3. `RankArtworkLoader.tsx` — Only renders `<img loading="lazy" decoding="async" />` when `entry.assetAvailable === true` and `entry.assetPath` passes safe local `/assets/` validation (rejects `..` and external URLs). Automatically falls back to `RankArtworkFallback` on `onError`.
4. `RankArtworkFrame.tsx` — Holographic container with explicit `aspect-square` dimensions, world-matched bevels, and corner ticks (zero layout shift).

## How to Add Real Rank Artwork Later

1. Place transparent-background `1:1` WebP images at `public/assets/passport/ranks/<world-id>/<rank-id>.webp`.
2. Set `assetAvailable: true` for those entries in `src/components/gamification/passport/artwork/RankArtworkManifest.ts` (and bump `artworkVersion` if replacing an existing asset).
3. Run `npm run typecheck && npm run build` — no component refactoring required.
