# FocusFlow Hunter RPG — Progressive Level Curve Design

**Status:** `PENDING USER APPROVAL — NOT IMPLEMENTED`  
**Repository:** `https://github.com/atifmunshi2122-rgb/Focus-flow` (`Focus-flow-ai-lock`)  
**Date:** 2026-12-30  

---

## 1. Preserved 21-Stage Rank System & Architecture Compatibility

This design preserves the complete canonical 21-stage Rank ladder (`UNIFIED_RANK_STAGES` in `src/features/gamification/unified/unifiedRpgEngine.ts:36-64`), all 21 `UnifiedRankStageId` values, Academic & Combat milestone counts, Promotion Trials (`E+`, `D+`, `C+`, `B+`, `A+`, `S+`, `Monarch III`), all 5 visual themes (`solo_leveling`, `jujutsu_kaisen`, `cyberpunk`, `soulsborne`, `minimal_rpg` in `unifiedSystemsEngine.ts:336-399`), and infinite Level progression past Monarch III (`prestigeLevelOffset`).

| Tier | Stages | Minimum Levels | Academic / Combat Milestones | Promotion Trials |
|---|---|---|---|---|
| **E** | `E−`, `E`, `E+` | `1, 4, 8` | `0/0, 2/2, 5/5` | `E+` |
| **D** | `D−`, `D`, `D+` | `12, 18, 26` | `10/10, 18/18, 28/28` | `D+` |
| **C** | `C−`, `C`, `C+` | `35, 45, 55` | `40/40, 55/55, 70/70` | `C+` |
| **B** | `B−`, `B`, `B+` | `68, 82, 96` | `90/90, 115/115, 140/140` | `B+` |
| **A** | `A−`, `A`, `A+` | `112, 130, 150` | `170/170, 205/205, 245/245` | `A+` |
| **S** | `S−`, `S`, `S+` | `172, 196, 222` | `290/290, 340/340, 400/400` | `S+` |
| **MONARCH** | `Monarch I, II, III` | `251, 290, 335` | `475/475, 560/560, 650/650` | `Monarch III` |

---

## 2. Recommended Mathematical Model (`Model B — Smooth Polynomial`)

**`PENDING USER APPROVAL — NOT IMPLEMENTED`**

- **XP Needed for Next Level (`L -> L + 1`):**
  ```ts
  xpForNextLevel(L) = 100 + 25 * (L - 1) + Math.floor(((L - 1) ** 2) / 12)
  ```
- **Cumulative XP to Reach Level `L`:**
  ```ts
  cumulativeXp(1) = 0
  cumulativeXp(L) = sum_{k=1}^{L-1} xpForNextLevel(k)
  ```
- **Infinite Progression (`L > 335`):**
  The exact same closed-form polynomial continues unbounded for `L >= 336` (`prestigeLevelOffset = L - 335`).
- **Properties:**
  1. **Strictly Monotonic:** `xpForNextLevel(L + 1) - xpForNextLevel(L) = 25 + floor((2L - 1)/12) >= 25 > 0` for all `L >= 1`. Every successive level strictly requires more XP.
  2. **Integer-Exact & Overflow-Safe:** Uses pure integer arithmetic; at Level `1,000`, cumulative XP is `40,215,120` (well below `Number.MAX_SAFE_INTEGER = 9.007e15`).
  3. **O(log L) Lookup Compatible:** Works directly with the existing binary search in `calculateUnifiedLevelProgress(overallXp)` (`unifiedRpgEngine.ts:95-129`).

---

## 3. Level-Up UX Presentation Rules (`PENDING USER APPROVAL — NOT IMPLEMENTED`)

- **Core Fields:** `overallLevel`, `overallXp` (Current XP), `nextLevelXp` (Total XP for next level), `remainingXp = nextLevelXp - overallXp`, `levelXpRequired` (current level gap), `currentLevelXp = overallXp - levelStartXp`, `progressPercent` (0–100%, 1 decimal place), `currentStageId` / themed rank label, and `prestigeLevelOffset` when `overallLevel > 335`.
- **Promotion Trial Progress:** Display next stage's `minLevel`, `minAcademicCount`, `minCombatCount`, and `trialRequired` badge when eligible (preserved from `unifiedRpgViewModel.ts`).
- **Multi-Level Jumps:** When a single verified XP event spans multiple levels (e.g., Lv 1 -> Lv 4 on a large session), emit one consolidated level-up summary (`Lv 1 -> Lv 4`) while recording the exact `overallLevel` and `skillPointsTotal = floor(overallLevel / 2)` delta.
- **Level-Up History:** Derive level-up milestones from the append-only post-reset XP ledger (`xpLedger`) without mutating historical pre-reset entries.

---

## 4. Global Fresh-Start Compatibility

- At the separately authorized Stage F cutover (`Total XP = 0`, `Level = 1`, all achievements `LOCKED`), `cumulativeXp(1) = 0` places every user cleanly at **Level 1 (`E−`)** with `0 / 100 XP` toward Level 2.
- Pre-reset historical XP ledger entries and achievement audit records remain immutable and never feed into `calculateUnifiedLevelProgress`.
- Wallet, coins, Gaming Tokens, Boss Tickets, Shadow Stones, inventory, and purchases remain untouched.
