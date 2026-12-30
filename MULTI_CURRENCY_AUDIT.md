# FocusFlow — Multi-Currency (`INR` + `BDT`) & Food/Hostel Audit

**Audit Scope:** Source-code-only inspection (zero code modifications).

## REQ-01: INR + BDT Multi-Currency Finance
- **Status:** **NOT IMPLEMENTED** | **Priority:** **P0**
- **Relevant Files & Lines:** `src/lib/currency.ts:3-8, 26-65`, `src/components/finance/MultiAccountWalletCard.tsx:10-46`, `src/components/finance/BudgetSavingsManager.tsx`
- **Reusable Components:** `toPaise`, `fromPaise`, `isValidPaise` integer minor-unit helpers (`src/lib/currency.ts:14-114`).
- **Missing Functionality:** `BDT` (`৳`) symbol in `CURRENCY_SYMBOLS`, `bn-BD`/`en-BD` formatting, per-wallet & per-transaction `currency` field, exchange-rate history, cross-currency conversion, and currency-segregated reports/savings goals.
- **Database & API Requirements:** Add `currency: 'INR' | 'BDT' | ...` to `WalletAccount`, `ExpenseTransaction`, `IncomeTransaction`, and `SavingsGoal`; add `/finance/exchange-rates` or snapshot `exchangeRate` + `baseAmountPaise` on cross-currency transfers.
- **Security Considerations:** Reject unknown currency codes server-side and prevent mixing raw `INR` and `BDT` minor units in `SUM()` aggregations.
- **Recommended Solution:** Extend `CurrencyCode` with `'BDT'`, persist wallets in Firestore (`server/routes/finance.routes.ts`), and segregate dashboard totals by currency.
- **Acceptance Criteria:** Users can maintain separate INR and BDT wallets, log expenses in either currency, and never see un-converted sums across INR + BDT.

## REQ-02: Daily Food & Mess Tracker
- **Status:** **PARTIALLY IMPLEMENTED** | **Priority:** **P1**
- **Relevant Files & Lines:** `src/components/fitness/NutritionBudgetTab.tsx:39-46, 157-246`, `src/components/finance/DailyExpenseTracker.tsx:71`
- **Reusable Components:** `MealSlot` (`breakfast`, `lunch`, `snack`, `dinner`, `late_night`), `NutritionBudgetTab` daily food budget & presets, `api.createExpense` Finance sync (`NutritionBudgetTab.tsx:159-174`).
- **Missing Functionality:** Currency support (`BDT` vs `INR`), monthly food analytics rollups inside Finance OS, and bidirectional delete sync (deleting a meal does not delete the synced Finance expense).
- **Recommended Solution:** Store `syncedExpenseId` and `currency` on `MealLogEntry` and expose a Food & Mess rollup view in Finance OS.
- **Acceptance Criteria:** Breakfast/lunch/dinner logs support INR or BDT, free meals (`0`), monthly totals, and clean deletion.

## REQ-03: Kaku Meal Expense Tracker (Meals Provided by Another Person)
- **Status:** **NOT IMPLEMENTED** | **Priority:** **P1**
- **Relevant Files & Lines:** `src/components/fitness/NutritionBudgetTab.tsx:157-190`, `src/components/finance/RefundIouTrackerCard.tsx:47-90`
- **Missing Functionality:** No `providerName` (e.g., "Kaku"), `quantity`, `mealSource: 'self' | 'provided_by_other' | 'free'`, or monthly per-provider contribution report.
- **Database & API Requirements:** Add `mealSource`, `providerName`, and `quantity` fields to meal/food entries (reusing `MealLogEntry` or `ExpenseTransaction` metadata).
- **Recommended Solution:** Extend meal logging with `Provided by` + `Quantity` + `Free` toggle and add a monthly contribution summary grouped by `providerName`.
- **Acceptance Criteria:** Logging a meal provided by "Kaku" records item, quantity, cost (or free), and generates a monthly Kaku contribution report without distorting personal cash outflow when free/covered.

## REQ-10: Hostel Expense Manager
- **Status:** **PARTIALLY IMPLEMENTED** | **Priority:** **P1**
- **Relevant Files & Lines:** `server/routes/finance.routes.ts:962-1175` (Bills), `src/components/finance/MonthlyAllowanceView.tsx` (tested with "Room Rent ₹2,500"), `src/components/finance/RefundIouTrackerCard.tsx:10-48`
- **Reusable Components:** Bills & Recurring engine, `MonthlyAllowanceView`, Budget categories.
- **Missing Functionality:** Shared roommate split-expense ledger (persisted in Firestore) and a unified Hostel category/preset group (Rent, Electricity, Water, Wi-Fi, Household) with BDT/INR support.
- **Recommended Solution:** Reuse existing Bills & Recurring APIs with a Hostel preset template and move shared/IOU splitting to Firestore.
- **Acceptance Criteria:** Hostel rent, electricity, water, Wi-Fi, and shared bills track due dates, reminders, monthly budget, and payment history without duplicating the Bills engine.
