# FocusFlow Hunter RPG — Level Curve Mathematical Comparison & Player Simulation

**Status:** `PENDING USER APPROVAL — NOT IMPLEMENTED`  
**Date:** 2026-12-30  

---

## 1. Approved XP Economy Assumptions (No Double-Counting)

All simulations use the user-approved XP economy in `HUNTER_RPG_XP_MASTER_SPEC_FINAL.md` (with linked Pomodoro + Study minutes counted **once**):

| Hunter Profile | Daily Activity Assumptions | Estimated Daily XP | Weekly XP | Monthly XP (30d) |
|---|---|---:|---:|---:|
| **Casual Hunter** | 45m Study/Focus (`45 XP`), 3 Habits (`15 XP`), ~2x/wk Home Workout + Quest (`~14 XP/d`), occasional Hydration/Sleep/Topic (`~21 XP/d`) | **95 XP/day** | **665 XP/wk** | **2,850 XP/mo** |
| **Regular Hunter** | 150m Study/Focus across 4 sessions (`150 + 25 = 175 XP`), 6 Habits (`30 XP`), Daily Study Goal (`25 XP`), 2 Revisions (`20 XP`), Topics + Streaks amortized (`~24 XP/d`), ~4x/wk Strength + Quests + Hard Dungeon (`~126 XP/d`, under 260 Health cap) | **400 XP/day** | **2,800 XP/wk** | **12,000 XP/mo** |
| **Power Hunter** | 360m Study/Focus across 6+ sessions (`360 + 25 = 385 XP`), 20+ Habits (`min(5*H, 100) = 100 XP`), Daily Study Goal (`25 XP`), 4 Revisions (`40 XP`), Topics + 30d Streaks (`~32 XP/d`), Daily Health capped at `260 XP`, Elite Dungeon (`+75/wk ≈ 11 XP/d`), 1x Double XP on eligible activity (`+30–35 XP/d`) | **880 XP/day** | **6,160 XP/wk** | **26,400 XP/mo** |

*(Note: Estimates are mathematical projections under steady daily habits, not guaranteed player outcomes.)*

---

## 2. Three Mathematical Models Compared

1. **Model A — Progressive Linear Growth:** `gap(L) = 120 + 65 * (L - 1)`
2. **Model B — Smooth Polynomial Growth (RECOMMENDED):** `gap(L) = 100 + 25 * (L - 1) + Math.floor(((L - 1) ** 2) / 12)`
3. **Model C — Controlled Exponential Growth:** `gap(L) = Math.round(100 * (1.015 ** (L - 1))) + (L - 1)`

### Milestone Comparison Across Models

| Level (Rank) | Model A Cum. XP | Model B Cum. XP | Model C Cum. XP | Model B Days (Casual / Regular / Power) |
|---|---:|---:|---:|---|
| **Lv 1 (`E−`)** | 0 | 0 | 0 | 0d / 0d / 0d |
| **Lv 10** | 3,420 | 1,815 | 992 | 19.1d / 4.5d / 2.1d |
| **Lv 20** | 13,395 | 6,346 | 2,351 | 66.8d / 15.9d / 7.2d |
| **Lv 50** | 82,320 | 37,456 | 8,336 | 394.3d / 93.6d / 42.6d |
| **Lv 68 (`B−`)** | 151,755 | 70,126 | 13,620 | 738.2d / 175.3d / 79.7d |
| **Lv 100** | 327,195 | 157,695 | 27,290 | 1,659.9d / 394.2d / 179.2d (~5.9 mo Power) |
| **Lv 200** | 1,304,445 | 729,631 | 142,049 | 7,680d / 1,824d / 829.1d (~2.3 yr Power) |
| **Lv 251 (`Monarch I`)** | 2,053,125 | 1,234,486 | 300,147 | 12,995d / 3,086d / 1,402.8d (~3.8 yr Power) |
| **Lv 290 (`Monarch II`)** | 2,739,720 | 1,736,236 | 527,658 | 18,276d / 4,341d / 1,973.0d (~5.4 yr Power) |
| **Lv 335 (`Monarch III`)** | 3,654,795 | 2,453,935 | 1,011,808 | 25,831d / 6,135d / 2,788.6d (~7.6 yr Power) |
| **Lv 500 (Infinite)** | 8,136,195 | 6,597,106 | 11,349,754 | — / 16,493d / 7,496.7d |
| **Lv 1000 (Infinite)** | 32,522,445 | 40,215,120 | **19,208,615,699** | Model C explodes exponentially |

---

## 3. Why Model B (Smooth Polynomial) Is Recommended

- **Model A (Linear)** makes early levels (`Lv 10 = 3,420 XP`) 2x slower than Model B, yet flattens relative difficulty in the late game (`gap` grows by a fixed `+65 XP` forever).
- **Model C (Exponential)** is far too fast in mid-game (`Lv 100` in 31 days for Power Hunter, `Lv 200` in 161 days) and then explodes catastrophically past Lv 335 (`19.2 billion XP` at Lv 1000).
- **Model B (Smooth Polynomial)** delivers a fast, motivating early game (`Lv 10` in ~2–19 days), meaningful mid-game (`Lv 100` in ~6–13 months for Power/Regular), prestigious `Monarch I–III` multi-year milestones (`3.8–7.6 years` for Power Hunters), and smooth, overflow-safe infinite progression past Level 335.
