# FocusFlow — Finance OS Fix Roadmap

**Audit Scope:** Prioritized remediation plan (zero code changes made during audit).

---

## P0 / P1 — High Priority (Currency Foundation, Idempotency & Data Persistence)

1. **`FCAL-01` — Add `BDT` (`৳`) Support & Currency-Aware Formatting/Tagging**
   - **Files:** `src/types/index.ts`, `src/lib/currency.ts`
   - **Dependencies:** None.
   - **Recommended Fix:** Add `BDT` to `CurrencyCode` and `CURRENCY_SYMBOLS`, support per-transaction/per-wallet currency tags, and prevent un-converted summing across currencies.
   - **Acceptance Criteria:** `INR` and `BDT` records format accurately and never sum raw minor units across different currencies.

2. **`FSEC-01` — Add `idempotencyKey` Deduplication to All Finance Creation Endpoints**
   - **Files:** `server/routes/finance.routes.ts`
   - **Dependencies:** None.
   - **Recommended Fix:** Accept optional `idempotencyKey` on `POST /finance/income`, `/finance/expenses`, `/finance/recurring`, `/finance/savings-goals`, and `/envelopes`.
   - **Acceptance Criteria:** Retried POST requests with the same `idempotencyKey` return the original record without duplicating balances.

3. **`FIN-01` — Persist Multi-Account Wallets & IOU/Refund Tracker to Firestore**
   - **Files:** `src/components/finance/MultiAccountWalletCard.tsx`, `src/components/finance/RefundIouTrackerCard.tsx`, `server/routes/finance.routes.ts`, `firestore.rules`
   - **Dependencies:** `FCAL-01` (if per-wallet currency is included).
   - **Recommended Fix:** Back wallets, transfers, and IOU/refund records with user-scoped API/Firestore storage and distinguish `lent` (asset) vs `borrowed` (liability).
   - **Acceptance Criteria:** Wallets and IOUs persist across devices and clear cleanly on account deletion.

---

## P2 — Medium Priority (Consistency, Meal Sync & Partial Payments)

4. **`FIN-02` — Guard In-Memory `db` Mutation on `dbService.save()` Failure**
   - **Files:** `server/routes/finance.routes.ts`
   - **Recommended Fix:** Roll back in-memory pushes/unshifts in `catch` if `await dbService.save()` fails.
   - **Acceptance Criteria:** Failed saves leave zero phantom items in memory.

5. **`FIN-03` — Bidirectional Meal-to-Finance Cleanup & `mealSource` Tagging**
   - **Files:** `src/components/fitness/NutritionBudgetTab.tsx`, `src/lib/fitnessEngine.ts`
   - **Recommended Fix:** Store `syncedExpenseId` on `MealLogEntry` so deleting a meal cleans up its linked Finance expense; add `mealSource: 'self' | 'provided_by_other' | 'free'`.
   - **Acceptance Criteria:** Free and provided meals log `0` cost cleanly, and deleting a paid meal removes its linked expense.

6. **`FCAL-02` — Partial Repayments on IOU / Debt Tracker**
   - **Files:** `src/components/finance/RefundIouTrackerCard.tsx`
   - **Recommended Fix:** Track `settledPaise` and installment entries instead of binary `pending`/`received`.
   - **Acceptance Criteria:** Partial repayments update remaining IOU balance deterministically.

---

## P3 — Low Priority (Cleanup & Testing Gaps)

7. **`FSEC-02` / `FSEC-03` — Local Receipt Purge on Sign-Out & Exact Category Matching**
   - **Files:** `src/components/finance/TransactionsLedger.tsx`, `server/routes/finance.routes.ts`
   - **Recommended Fix:** Purge `receiptsByTxId` on logout/delete and prioritize exact category matches before aliases.
   - **Acceptance Criteria:** Zero residual local receipt data after logout; deterministic category resolution.

8. **Missing Automated Test Coverage to Add Later:**
   - Multi-user Finance API isolation tests, `INR`/`BDT` currency conversion tests, concurrent `POST /finance/expenses` idempotency tests, and Playwright E2E for Wallet + IOU + Meal-to-Finance flows.
