# FocusFlow — Finance OS Deep Audit

**Audit Scope:** Source-code-only inspection (zero code modifications).  
**Repository:** `/Users/munshimdatif/Downloads/Focus-flow-ai-lock` (`feat/health-system-p0-p7` / `3022484`)

---

## 1. Finance Module Implementation Matrix

| Feature | Status | Storage / Authority | Notes |
|---|---|---|---|
| Finance Dashboard (`FinanceOverview.tsx`) | **Fully Implemented** | Backend API + Firestore | Date-filter race guard, stale cache indicator, KPI summary |
| Income & Expense Tracking (`finance.routes.ts`) | **Fully Implemented** | Backend API + Firestore | Integer `amountPaise`, soft-delete, category resolution |
| Monthly Allowance (`monthlyAllowanceEngine.ts`) | **Fully Implemented** | Backend API + Firestore | Daily budget, overspending carryover, savings vault, idempotencyKey |
| Budgets & Envelopes (`BudgetSavingsManager.tsx`, `EnvelopeBudgetManager.tsx`) | **Fully Implemented** | Backend API + Firestore | Envelope transfers, allocation arithmetic |
| Bills, Subscriptions & Recurring (`finance.routes.ts`) | **Fully Implemented** | Backend API + Firestore | `POST /finance/bills/:id/pay` supports `idempotencyKey` and undo |
| Multi-Account Wallets (`MultiAccountWalletCard.tsx`) | **Partial (Local-Only)** | `localStorage` (`ff_wallet_accounts_v1_`) | Not synced to Firestore; not linked to Expense/Income ledger |
| Refund & IOU Tracker (`RefundIouTrackerCard.tsx`) | **Partial (Local-Only)** | `localStorage` (`ff_refund_iou_tracker_v1_`) | No partial-payment ledger; marking received does not create Income |
| Financial Reports & CSV (`AnalyticsCharts.tsx`) | **Fully Implemented** | Derived from verified records | Cashflow, savings rate, CSV export |
| Google Sheets Integration (`sheets.routes.ts`, `SheetHubView.tsx`) | **Fully Implemented** | Backend OAuth + Workers | Two-way sync & import |
| Receipt Photos (`TransactionsLedger.tsx:65`) | **Partial (Local-Only)** | `localStorage` (`receiptsByTxId`) | Not synced across devices or backed up to cloud |

---

## 2. Confirmed Architectural Findings

### FIN-01 (P1) — Multi-Account Wallets & IOU/Refund Tracker Are `localStorage`-Only and Disconnected From Ledger
- **Files:** `src/components/finance/MultiAccountWalletCard.tsx` (lines 37–46), `src/components/finance/RefundIouTrackerCard.tsx` (lines 47–51)
- **Problem:** Wallet balances (`ff_wallet_accounts_v1_`), internal transfers (`ff_wallet_transfers_v1_`), and Refund/IOU entries (`ff_refund_iou_tracker_v1_`) exist only in `localStorage`. Logging an expense does not deduct from a selected wallet, and marking a refund/IOU received does not credit a wallet or create an `IncomeTransaction`.
- **Real-World Impact:** Switching devices or clearing browser storage loses wallet balances and IOU history.
- **Recommended Solution:** Persist wallets, transfers, and IOU/refund records in user-scoped Firestore subcollections via `finance.routes.ts`, with optional atomic ledger links.
- **Dependencies:** Firestore rules additions for `/wallets` and `/ious`.
- **Acceptance Criteria:** Wallet balances and IOU records survive browser reset and sync across devices.

### FIN-02 (P2) — In-Memory Database Mutation Before `dbService.save()` Without Rollback
- **File:** `server/routes/finance.routes.ts` (lines 576–586)
- **Problem:** `db.expenseTransactions.unshift(newExpense)` mutates the in-memory store before `await dbService.save()`. If `save()` throws, the handler returns `500` while the unsaved expense remains in memory until server restart.
- **Real-World Impact:** Subsequent reads on the same server instance can show phantom transactions that never persisted.
- **Recommended Solution:** Roll back the in-memory insertion in the `catch` block (or persist before mutating memory).
- **Dependencies:** None.
- **Acceptance Criteria:** Failed `dbService.save()` leaves zero phantom records in `db.expenseTransactions`.

### FIN-03 (P2) — Meal-to-Finance Sync Is One-Way (`NutritionBudgetTab.tsx`)
- **File:** `src/components/fitness/NutritionBudgetTab.tsx` (lines 157–175, 240–246)
- **Problem:** Logging a meal with `costInr > 0` calls `api.createExpense(...)`, but deleting that meal (`handleDeleteMeal`) only removes it from `FitnessStore.mealLogs` and does not delete the synced Finance expense.
- **Real-World Impact:** Users who delete a duplicate/mistaken meal still see the expense in Finance OS.
- **Recommended Solution:** Store `syncedExpenseId` on `MealLogEntry` and prompt/delete the linked expense when removing a synced meal.
- **Dependencies:** None.
- **Acceptance Criteria:** Deleting a synced meal cleanly removes or prompts to remove its linked `ExpenseTransaction`.
