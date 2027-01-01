# Student Budget ↔ Finance OS Unified Ledger Integration

**Status:** Active (`unifiedFinanceLedger.ts` + `studentBudgetAllowanceAdapter.ts`)

---

## 1. Transaction Ownership & Source-of-Truth Rules

- **Finance OS (`users/{uid}/expenses`, `incomes`, `bills`, `subscriptions`, `savingsGoals`)**: Authoritative owner of general Finance OS transactions and Monthly Allowance expenses.
- **Student Budget (`users/{uid}/studentBudgets/{studentId}/...`)**: Authoritative owner of student profiles, funding plans, funding receipts (including one-time fee deductions), budget periods, student expenses, fixed commitments, recurring rules, savings goals/movements, transfers, and audit events.
- **No Silent Record Duplication:** Finance OS modules do **not** write Student Budget records into `users/{uid}/expenses` on dashboard load. Instead, `src/lib/unifiedFinanceLedger.ts` projects Student Budget records into a deduplicated, integer-minor-unit read model (`buildUnifiedFinanceLedger` + `computeUnifiedFinanceSummary`).

---

## 2. Data-Flow Architecture

```
Student Budget Repository (Firestore / Guest Memory)
  ├── FundingReceipt (receivedAmountMinor, oneTimeItems) ──► Unified Income + One-Time Expense
  ├── StudentExpense (variable / fixed_commitment / recurring) ──► Unified Expense (`sb_exp_<id>`)
  ├── StudentFixedCommitment (status: 'unpaid') ──► Upcoming Bill (`sb_cmt_<id>`)
  └── RecurringExpenseRule (status: 'active') ──► Upcoming Bill (`sb_rec_<id>`)
          │
          ▼  (buildUnifiedFinanceLedger — deduplicates `ma_exp:<id>` & respects currency isolation)
  Unified Finance Read Model (`src/lib/unifiedFinanceLedger.ts`)
          ├──► Backend `GET /api/finance/summary`
          ├──► `FinanceOverview` (KPIs, Breakdown Modal, AnalyticsCharts)
          ├──► `BudgetSavingsManager` (Monthly & Category Utilization)
          ├──► `CashflowForecastCard` (Daily burn + unpaid obligations)
          ├──► `NoSpendAndRunwayCard` (Ordinary variable spend + runway)
          ├──► `SmartSpendingInsightsCard` (Finance Intelligence)
          └──► `FinancialReportsView` & `exportReports.ts` (CSV/Print)
```

---

## 3. Identity & Deduplication Rules

1. **Monthly Allowance → Student Budget Sync:** When an expense is created/updated/deleted in Monthly Allowance/Finance OS (`exp_123`), `enqueueAndSyncAllowanceExpense()` syncs it to Student Budget with `externalSourceId = "ma_exp:exp_123"` and `sourceModule = "monthly_allowance"`.
2. **Unified Read-Model Deduplication:** When `buildUnifiedFinanceLedger()` combines `financeExpenses` and `studentExpenses`:
   - If `se.reversedAt` is set: excluded from active totals.
   - If `se.sourceModule === 'monthly_allowance'` and `se.externalSourceId` starts with `'ma_exp:'`: the adapter checks whether the original `origId` exists in `financeExpenses` (active or deleted). In both cases, `se` is skipped so the transaction is counted **at most once** and deleted Monthly Allowance expenses are never resurrected.
   - Student Budget-originated expenses (`sb_exp_<id>`) and one-time fees (`sb_onetime_<rcptId>_<itemId>`) carry `sourceModule: 'student_budget'`, `sourceRecordId`, `sourceStudentId`, and `sourceRevision`.

---

## 4. Transaction Classification Matrix

| Record Type | Ordinary Spending | Cash-Flow Impact |
|---|---|---|
| Student Budget ordinary / one-time / recurring / paid-commitment expense | Yes (`getOrdinarySpendingPaise`) | Cash outflow |
| Funding Receipt (`FundingReceipt`) | No | Cash inflow (`receivedAmountMinor`) |
| Unpaid Fixed Commitment / Active Recurring Rule | No (until paid) | Upcoming obligation in Cashflow Forecast & Runway |
| Internal Period Transfer / Savings Deposit | No | Internal allocation (not ordinary spending) |
| Loan Borrowed / Lent / Principal Repayment | No (`getOrdinarySpendingPaise = 0`) | Cash inflow / outflow via `getCashMovementPaise` |
| Loan Repayment Interest | Yes (`interestPaise`) | Cash outflow |
| Reversed / Deleted Transaction | No active contribution | Excluded from active totals |

---

## 5. Currency, Security & Profile Isolation

- **Currency Isolation:** `buildUnifiedFinanceLedger()` only merges Student Budget profiles whose `currencyCode` matches `targetCurrency` (default `'INR'`), recording skipped multi-currency profiles in `integrationMeta.excludedMultiCurrencyProfiles`.
- **Owner & Profile Isolation:** Backend `GET /api/finance/summary` and `studentBudgetService` scope every query by authenticated `userId` (`ownerUid`). Offline Monthly Allowance queue entries are scoped by `ownerUid` and `studentId` and quarantined on `STUDENT_PROFILE_MISMATCH`.
- **7-State Connection Model:** `deriveAllowanceConnectionState()` classifies `not_connected`, `connecting`, `connected`, `sync_pending`, `partially_synchronized`, `connection_error`, and `disconnected`.
