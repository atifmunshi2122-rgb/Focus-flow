# FocusFlow Hunter RPG — Level Curve Review & Trade-Off Analysis

**Status:** `PENDING USER APPROVAL — NOT IMPLEMENTED`  
**Current Codebase Curve Reviewed:** `src/features/gamification/unified/unifiedRpgEngine.ts:24-129`  
**Date:** 2026-12-30  

---

## 1. Critique of Existing Curve (`unifiedRpgEngine.ts`)

1. **Discontinuous Slope Drop at Level 10 -> 11:**
   - Levels `1–10` grow by `+250 XP/level` (`500` -> `2,750` gap; `13,500` cumulative at Lv 10).
   - Levels `11+` drop to `+60 XP/level` (`2,810`, `2,870`, ...), making Lv 10->11 feel disproportionately slow for new users while later ranks scale too flatly.
2. **Slow Onboarding for Casual Users:**
   - `500 XP` for Lv 1 -> 2 takes a Casual Hunter (`~95 XP/day`) over 5 days just to reach Level 2, and ~142 days to reach Level 10 (`13,500 XP`).
3. **Excessive Total XP at Monarch III:**
   - Reaching Level 335 currently requires `4,218,375 XP` (~13.1 years even for a Power Hunter at `880 XP/day`), largely front-loaded by the legacy Lv 1–10 jump.

---

## 2. Proposed Curve Assessment (`Model B — Smooth Polynomial`)

- **Formula:** `xpForNextLevel(L) = 100 + 25 * (L - 1) + Math.floor(((L - 1) ** 2) / 12)`
- **Strengths:**
  - Zero discontinuity from Level 1 through Infinite Levels (`L >= 1`).
  - Fast, rewarding onboarding (Lv 2 at `100 XP`, Lv 10 at `1,815 XP`).
  - Meaningful milestone pacing: `Lv 100` (`157,695 XP`), `Lv 200` (`729,631 XP`), `Monarch I / Lv 251` (`1,234,486 XP`), `Monarch III / Lv 335` (`2,453,935 XP`).
  - Safe for infinite levels (`Lv 1000` = `40.2M XP`, zero overflow risk).
- **Risks & Trade-Offs:**
  - Casual Hunters (`~95 XP/day`) will plateau around `C−` to `B−` (`Lv 35–68`) over 6–24 months unless they increase daily engagement; this is intentional so `S+` and `Monarch` tiers remain prestigious.
  - Because `calculateUnifiedLevelProgress` is O(log L) binary search, switching the formula in `unifiedRpgEngine.ts` requires **zero schema changes**—only updating `getUnifiedXpForLevelGap` and `getUnifiedTotalXpForLevel` (after explicit user approval and coordinated with the Global Fresh-Start Reset).
