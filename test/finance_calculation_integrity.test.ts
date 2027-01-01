import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePeriodFinancialBreakdown,
  computeHistoryAwareDailyBurn,
} from '../src/lib/loanClassificationEngine.ts';
import { computeSpendingInsights } from '../src/lib/financeIntelligence.ts';
import {
  computeNoSpendSummary,
  computeCashflowRunway,
} from '../src/lib/noSpendAndRunwayEngine.ts';
import type { ExpenseTransaction, IncomeTransaction } from '../src/types/index.ts';

function makeTx(overrides: Partial<ExpenseTransaction>): ExpenseTransaction {
  return {
    id: `tx_${Math.random().toString(36).slice(2, 8)}`,
    userId: 'u_fin_test',
    categoryId: 'cat_food',
    categoryName: 'Food',
    amountPaise: 0,
    date: '2027-01-02',
    type: 'variable',
    description: 'Test',
    paymentMethod: 'upi_bank',
    billId: null,
    notes: '',
    createdAt: '2027-01-02T00:00:00.000Z',
    ...overrides,
  };
}

test('Finance Integrity (1): Loan-aware cash balance vs ordinary spending (Borrowed ₹10k - Expense ₹1k - Repayment ₹2k w/ ₹200 interest = ₹7k cash, ₹1.2k spend)', () => {
  const txs: ExpenseTransaction[] = [
    makeTx({ id: 'tx_borrow', transactionKind: 'money_borrowed', amountPaise: 1_000_000, categoryName: 'Loan' }),
    makeTx({ id: 'tx_exp', transactionKind: 'expense', amountPaise: 100_000, categoryName: 'Food' }),
    makeTx({
      id: 'tx_repay',
      transactionKind: 'loan_repayment',
      amountPaise: 200_000,
      principalPaise: 180_000,
      interestPaise: 20_000,
      categoryName: 'Loan',
    }),
  ];
  const incomes: IncomeTransaction[] = [];

  const breakdown = computePeriodFinancialBreakdown(txs, incomes);
  assert.equal(breakdown.totalCashInPaise, 1_000_000);
  assert.equal(breakdown.totalCashOutPaise, 300_000);
  assert.equal(breakdown.netCashBalancePaise, 700_000); // ₹7,000
  assert.equal(breakdown.ordinarySpendingPaise, 120_000); // ₹1,000 + ₹200 interest
  assert.equal(breakdown.loanSummary.outstandingBorrowedPaise, 820_000); // ₹8,200
});

test('Finance Integrity (2): Finance Intelligence excludes loan principal from monthly, category, daily, and weekly spending', () => {
  const todayStr = '2027-01-10';
  const txs: ExpenseTransaction[] = [
    makeTx({ id: 't1', date: '2027-01-10', transactionKind: 'money_borrowed', amountPaise: 1_000_000, categoryName: 'Borrow' }),
    makeTx({ id: 't2', date: '2027-01-10', transactionKind: 'money_lent', amountPaise: 500_000, categoryName: 'Lent' }),
    makeTx({ id: 't3', date: '2027-01-10', transactionKind: 'expense', amountPaise: 45_000, categoryName: 'Groceries' }),
    makeTx({
      id: 't4',
      date: '2027-01-09',
      transactionKind: 'loan_repayment',
      amountPaise: 200_000,
      principalPaise: 180_000,
      interestPaise: 20_000,
      categoryName: 'Interest',
    }),
  ];

  const insights = computeSpendingInsights({
    expenses: txs,
    incomes: [],
    settings: {
      timezone: 'UTC',
      monthlyBudgetPaise: 200_000,
    } as any,
    todayStr,
  });

  assert.equal(insights.thisMonthExpensesPaise, 65_000); // 45k + 20k interest only
  assert.equal(insights.todaySpending.totalPaise, 45_000);
  assert.equal(insights.todaySpending.yesterdayPaise, 20_000);
  assert.equal(insights.weeklySpending.totalPaise, 65_000);
  assert.equal(insights.topCategory?.name, 'Groceries');
  assert.equal(insights.topCategory?.pctShare, 69); // 45000 / 65000
});

test('Finance Integrity (3): No-Spend Day Challenge ignores loan inflows/outflows and principal repayments', () => {
  const txs: ExpenseTransaction[] = [
    makeTx({ id: 'ns_borrow', date: '2027-01-02', transactionKind: 'money_borrowed', amountPaise: 500_000 }),
    makeTx({ id: 'ns_lent', date: '2027-01-03', transactionKind: 'money_lent', amountPaise: 300_000 }),
    makeTx({
      id: 'ns_repay_zero_int',
      date: '2027-01-04',
      transactionKind: 'loan_repayment',
      amountPaise: 100_000,
      principalPaise: 100_000,
      interestPaise: 0,
    }),
    makeTx({ id: 'ns_spend', date: '2027-01-05', transactionKind: 'expense', amountPaise: 25_000 }),
  ];

  const noSpend = computeNoSpendSummary(txs, '2027-01-05');
  assert.equal(noSpend.elapsedDays, 5);
  assert.equal(noSpend.noSpendCount, 4); // Days 1, 2, 3, 4 are all no-spend!
  assert.equal(noSpend.days[4].isNoSpend, false);
});

test('Finance Integrity (4): History-aware daily burn & runway avoids /30 dilution on new 3-day accounts', () => {
  // 3 days of spending: ₹300/day -> ₹900 total (90,000 paise)
  const txs: ExpenseTransaction[] = [
    makeTx({ id: 'd1', date: '2027-01-08', transactionKind: 'expense', amountPaise: 30_000 }),
    makeTx({ id: 'd2', date: '2027-01-09', transactionKind: 'expense', amountPaise: 30_000 }),
    makeTx({ id: 'd3', date: '2027-01-10', transactionKind: 'expense', amountPaise: 30_000 }),
    // Borrowed ₹10,000 on same window must NOT inflate burn
    makeTx({ id: 'd4', date: '2027-01-10', transactionKind: 'money_borrowed', amountPaise: 1_000_000 }),
  ];

  const burn = computeHistoryAwareDailyBurn(txs, '2027-01-10', '2026-12-12', 30);
  assert.equal(burn.observedSpanDays, 3);
  assert.equal(burn.activeSpendDays, 3);
  assert.equal(burn.avgDailyVariableBurnPaise, 30_000); // ₹300/day, NOT ₹30/day
  assert.equal(burn.confidence, 'low');

  const runway = computeCashflowRunway({
    availableBalancePaise: 300_000, // ₹3,000
    expenses: txs,
    bills: [],
    subscriptions: [],
    todayStr: '2027-01-10',
  });
  assert.equal(runway.avgDailyVariableBurnPaise, 30_000);
  assert.equal(runway.runwayDays, 10); // ₹3,000 / ₹300/day = 10 days (not 100 days!)
  assert.equal(runway.observedSpanDays, 3);
  assert.equal(runway.historyConfidence, 'low');
});
