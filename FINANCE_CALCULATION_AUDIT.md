# FocusFlow — Financial Calculation Audit

**Audit Scope:** Source-code-only inspection (zero code modifications).  
**Repository:** `/Users/munshimdatif/Downloads/Focus-flow-ai-lock` (`feat/health-system-p0-p7` / `3022484`)

---

## 1. Calculation & Precision Assessment

| Area | Status | Evidence |
|---|---|---|
| Integer Minor-Unit Representation (`paise`) | **PASS** | `src/lib/currency.ts:10-20, 70-104` — `toPaise` uses deterministic string/half-up rounding at 3rd decimal place; `isValidPaise` enforces `Number.isInteger` and `<= MAX_SAFE_PAISE` (`1_000_000_000_000`). |
| Floating-Point Drift Protection | **PASS** | `test/finance_accuracy_comprehensive.test.ts` verifies 0 drift across 10,000 operations. |
| Monthly Allowance Rollover & Carryover | **PASS** | `test/monthly_allowance.test.ts` verifies IST timezone boundary, ₹0.00 month start, overspending carryover, fixed rent deduction, and vault withdrawal. |
| Duplicate Spend Detection (`financePowerPack.ts`) | **PASS** | `src/lib/financePowerPack.ts:62-95` detects same-amount/similar-description expenses within 1 day. |

---

## 2. Confirmed Calculation & Multi-Currency Findings

### FCAL-01 (P0 for Multi-Currency) — `BDT` Currency & Exchange-Rate Conversion Completely Missing
- **File:** `src/lib/currency.ts` (lines 3–8, 26–65)
- **Problem:** `CURRENCY_SYMBOLS` only defines `INR`, `USD`, `EUR`, and `GBP`. Bangladeshi Taka (`BDT`, `৳`) is absent, `Intl.NumberFormat` only switches between `en-IN` and `en-US`, and there is no exchange-rate table, exchange-rate history, or cross-currency conversion helper anywhere in the codebase.
- **Real-World Impact:** Users in Bangladesh or users holding both `INR` and `BDT` wallets cannot record `BDT` amounts, convert between `INR` and `BDT`, or view currency-segregated reports without corrupting totals (summing 100 INR + 100 BDT as 200).
- **Recommended Solution:** Add `BDT: '৳'` to `CURRENCY_SYMBOLS`, attach explicit `currency: CurrencyCode` to wallets and transactions, store `exchangeRate` / `baseCurrencyAmountPaise` on cross-currency entries, and segregate or convert totals before summing.
- **Dependencies:** `CurrencyCode` type update in `src/types/index.ts`.
- **Acceptance Criteria:** `INR` and `BDT` totals never mix un-converted; `formatCurrency(10000, 'BDT')` formats `৳` accurately.

### FCAL-02 (P2) — Partial Payments Missing on IOU / Debt Tracker
- **File:** `src/components/finance/RefundIouTrackerCard.tsx` (lines 10–25)
- **Problem:** `RefundIouEntry` only supports binary `status: 'pending' | 'received'`. If a friend repays ₹500 of a ₹1,500 IOU, the user must manually edit the amount or split entries; there is no `paidPaise` / `installments` history.
- **Real-World Impact:** Partial repayments cannot be tracked accurately with timestamps.
- **Recommended Solution:** Add `settledPaise` and `payments: Array<{ id, amountPaise, date }>` to `RefundIouEntry` so remaining balance equals `amountPaise - settledPaise`.
- **Dependencies:** `FIN-01`.
- **Acceptance Criteria:** Partial repayments reduce pending balance accurately and preserve payment history.

### FCAL-03 (P2) — `computePaydaySplit` Operates in Whole Rupees Instead of Paise
- **File:** `src/lib/financePowerPack.ts` (lines 11–26)
- **Problem:** `computePaydaySplit` accepts `amountRupees` and calls `Math.round()`, discarding fractional paise.
- **Real-World Impact:** Minor rounding discrepancies on fractional paycheck splits (acceptable for planning preview, unsafe if used for ledger posting).
- **Recommended Solution:** Add a paise-exact variant if ever wired to automatic ledger transfers.
- **Dependencies:** None.
- **Acceptance Criteria:** Sum of `needs + wants + savings` equals exact input paise with 0 remainder loss.
