# UNIFIED_RPG_RANK_MAPPING_REPORT.md

## Canonical 21-Stage Rank Ladder → 7 Artwork Tiers (`tier_0`..`tier_6`)
Mapped explicitly by `resolveUnifiedStageArtwork(worldId, stageId)` in [unifiedSystemsEngine.ts](file:///Users/munshimdatif/Downloads/Focus-flow/src/features/gamification/unified/unifiedSystemsEngine.ts) — **105/105 combinations verified**, zero guessing from display labels, zero silent fallback to E-Rank.

| Canonical Tier | Substages | Artwork Slot | Disk Asset (`public/assets/hunter-ranks/<world>/`) |
| :--- | :--- | :--- | :--- |
| **E** | `E−`, `E`, `E+` (1–3/21) | `tier_0` | `rank-01.webp` (5/5 worlds present) |
| **D** | `D−`, `D`, `D+` (4–6/21) | `tier_1` | `rank-02.webp` (5/5 worlds present) |
| **C** | `C−`, `C`, `C+` (7–9/21) | `tier_2` | `rank-03.webp` (5/5 worlds present) |
| **B** | `B−`, `B`, `B+` (10–12/21) | `tier_3` | `rank-04.webp` (5/5 worlds present) |
| **A** | `A−`, `A`, `A+` (13–15/21) | `tier_4` | `rank-05.webp` (5/5 worlds present) |
| **S** | `S−`, `S`, `S+` (16–18/21) | `tier_5` | `rank-06.webp` (5/5 worlds present) |
| **Monarch** | `Monarch I`, `II`, `III` (19–21/21) | `tier_6` | `rank-07.webp` (5/5 worlds present) |

## Gallery Status
- Old 7-rank Pomodoro gallery in `HunterSystemView.tsx` replaced with canonical **21-stage Unified Rank Gallery** (`data-unified-rank-gallery="21-stage"`).
- Switching any of the 5 worlds (`solo_leveling`, `jujutsu_kaisen`, `cyberpunk`, `soulsborne`, `minimal_rpg`) changes presentation labels & art only — never XP, Level, Rank, or Coins.
