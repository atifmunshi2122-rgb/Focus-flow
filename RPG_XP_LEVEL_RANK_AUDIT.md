# FocusFlow — RPG XP, Level & Rank Audit

**Audit Scope:** `unifiedRpgEngine.ts`, `hunterSystemEngine.ts`, `gamification.routes.ts`. Zero code modified.

- **Unified XP Curve (`unifiedRpgEngine.ts:61-120`):** Matches legacy `xp-calculator.ts` for Lv 1–10 (`500 + (L-1)*250`, Lv 10 = `13,500 XP`), then `2750 + (L-10)*60` for Lv 11+ using `O(log L)` binary search. Zero XP multipliers (`xpMultiplier === 0`).
- **Unified 21-Stage Rank (`UNIFIED_RANK_STAGES`):** `E_MINUS` .. `MONARCH_III` gated by Level + Academic count + Combat count + Promotion Trials (`trialRequired: true` at `+` stages), with zero demotions.
- **Confirmed Issue (`RPG2-01`, P1):** `hunterSystemEngine.ts:458-485` still carries `xpNeededForLevel(level) = 100 + (level-1)*50` and Pomodoro-count `resolveHunterRank` (`E`..`Monarch`). Signed-in users use Unified RPG authority (`unifiedRpgViewModel.ts`), while Guest/local views can still surface legacy numbers if not clearly labeled.
  - **Acceptance Criteria:** Every RPG badge/bar displays canonical Unified Level & Rank for signed-in users and clearly labels Guest/local fallback.
