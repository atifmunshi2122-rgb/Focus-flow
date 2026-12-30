# FocusFlow — Missing Personal Finance & Multi-Currency Features

**Audit Scope:** Source-code-only inspection (zero code modifications).

## 1. Personal Finance Requirements Coverage

| Requirement | Current FocusFlow Support | Gap / Missing Piece |
|---|---|---|
| 1. Daily food expense tracking | **Partial** (`NutritionBudgetTab.tsx` + `DailyExpenseTracker.tsx`) | Meal logs live in Fitness (`FitnessStore`), hardcoded to `INR` (`costInr`). |
| 2. Breakfast, lunch & dinner records | **Implemented** (`MealSlot`: `breakfast`, `lunch`, `snack`, `dinner`, `late_night`) | Lives in Fitness Diet tab rather than Finance OS; cannot filter Finance meals by slot natively. |
| 3. Meal descriptions & individual food costs | **Implemented** (`name`, `portion`, `costInr`, `calories`, `proteinGrams`) | No currency selector (`BDT` unsupported). |
| 4. Free meal tracking | **Implemented** (`costInr: 0` skips Finance expense creation at `NutritionBudgetTab.tsx:159`) | No explicit "Free / Zero-cost" filter badge in Finance reports. |
| 5. Food provided by another person | **Missing** | No `sponsoredBy` / `mealSource: 'self' | 'host' | 'family' | 'free'` field on `MealLogEntry` or `ExpenseTransaction`. |
| 6. Monthly food budget | **Partial** | `NutritionBudgetTab` tracks **daily** food budget (`dailyFoodBudgetInr`); Finance Budgets tracks monthly `Food & Dining` category budget separately (not synced). |
| 7. Hostel rent & utility tracking | **Implemented** (via Fixed Expenses, Bills, and `MonthlyAllowanceView`) | No dedicated hostel/utility template preset, though underlying fixed-bill engine works. |
| 8. Daily & monthly savings targets | **Implemented** (`MonthlyAllowanceView` daily savings + `SavingsGoal` monthly/target) | Works for single currency only. |
| 9. Emergency fund management | **Partial** | Emergency fund goal supported in `BudgetSavingsManager.tsx` (`SavingsGoal`), plus `EmergencyAssetSummary.tsx` (emergency contacts/sheet); no dedicated locked Emergency Vault rule. |
| 10. Personal lending & borrowing (IOU) | **Partial** (`RefundIouTrackerCard.tsx`) | `localStorage`-only, single `iou` type (does not clearly separate `lent` vs `borrowed` liability), no partial repayments. |

## 2. Missing INR + BDT Multi-Currency Capabilities
- `BDT` (`৳`) symbol and `bn-BD` / `en-BD` formatting in `src/lib/currency.ts`.
- Per-wallet and per-transaction `currency` field (`INR` vs `BDT`).
- Exchange rate table + historical rate snapshot on cross-currency transactions.
- Currency-segregated dashboard summaries and analytics charts.
