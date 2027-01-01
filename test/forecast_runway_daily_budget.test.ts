import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeStudentSummary,
  computeStudentForecast,
} from '../src/lib/studentBudgetEngine.ts';
import {
  appendDepositToLedger,
  buildSmartAllowanceDashboard,
  createEmptyLedger,
  updateBudgetConfigInLedger,
} from '../src/lib/monthlyAllowanceEngine.ts';
import type {
  FundingReceipt,
  StudentBudgetPeriod,
  StudentExpense,
  StudentProfile,
} from '../src/types/studentBudget.ts';
import type { ExpenseTransaction } from '../src/types/index.ts';

function makeStudent(): StudentProfile {
  return {
    id: 'stu_1',
    ownerUid: 'u1',
    schemaVersion: 1,
    displayName: 'Atif',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
    status: 'active',
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
}

function makePeriods(months: string[], fundedMinor: number): StudentBudgetPeriod[] {
  return months.map((monthKey) => ({
    id: monthKey,
    studentId: 'stu_1',
    ownerUid: 'u1',
    monthKey,
    currencyCode: 'INR',
    fundedAllocationMinor: fundedMinor,
    plannedAllocationMinor: fundedMinor,
    beginningCarryForwardMinor: 0,
    approvedTransfersInMinor: 0,
    approvedTransfersOutMinor: 0,
    expensesTotalMinor: 0,
    savingsTransfersOutMinor: 0,
    endingUnspentMinor: fundedMinor,
    status: 'active',
    version: 1,
    updatedAt: '2027-01-01T00:00:00.000Z',
  }));
}

function makeReceipts(totalMinor: number): FundingReceipt[] {
  return [
    {
      id: 'rcpt_1',
      studentId: 'stu_1',
      ownerUid: 'u1',
      receivedAmountMinor: totalMinor,
      availableBudgetMinor: totalMinor,
      currencyCode: 'INR',
      receivedDate: '2027-01-01',
      coverageStartMonth: '2027-01',
      coverageMonths: 3,
      allocationMode: 'equal',
      allocations: [
        { monthKey: '2027-01', amountMinor: Math.floor(totalMinor / 3) },
        { monthKey: '2027-02', amountMinor: Math.floor(totalMinor / 3) },
        { monthKey: '2027-03', amountMinor: totalMinor - 2 * Math.floor(totalMinor / 3) },
      ],
      unallocatedAmountMinor: 0,
      idempotencyKey: 'k_rcpt_1',
      createdAt: '2027-01-01T00:00:00.000Z',
      reversedAt: null,
    },
  ];
}

function makeExpense(overrides: Partial<StudentExpense> & { id: string; date: string; amountMinorUnits: number }): StudentExpense {
  return {
    studentId: 'stu_1',
    ownerUid: 'u1',
    periodId: overrides.date.slice(0, 7),
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'Daily meal',
    idempotencyKey: `k_${overrides.id}`,
    createdAt: `${overrides.date}T10:00:00.000Z`,
    updatedAt: `${overrides.date}T10:00:00.000Z`,
    reversedAt: null,
    ...overrides,
  };
}

test('Forecast: 1 day of ₹4,605 spending marks insufficient history and does not extrapolate to -₹1,34,755', () => {
  const periods = makePeriods(['2027-01', '2027-02', '2027-03'], 1_000_000);
  periods[0].expensesTotalMinor = 460_500;
  periods[0].endingUnspentMinor = 539_500;
  const expenses = [makeExpense({ id: 'e1', date: '2027-01-01', amountMinorUnits: 460_500 })];

  const summary = computeStudentSummary({
    student: makeStudent(),
    plans: [],
    receipts: makeReceipts(3_000_000),
    periods,
    expenses,
    savingsMovements: [],
    currentMonthKey: '2027-01',
  });

  const forecast = computeStudentForecast({
    summary,
    periods,
    expenses,
    todayDate: '2027-01-01',
  });

  assert.equal(forecast.confidence, 'insufficient');
  assert.equal(forecast.hasSufficientHistory, false);
  assert.equal(forecast.historyDaysCount, 1);
  assert.equal(forecast.estimatedRemainingDays, null);
  assert.equal(forecast.projectedEndOfMonthBalanceMinor, summary.currentMonthUnspentMinor);
  assert.equal(forecast.projectedFullDurationRemainingMinor, summary.totalRemainingMoneyMinor);
});

test('Forecast: 7 days and 30 days rolling window, zero-spend days, reversed, future-dated, and negative projection', () => {
  const periods = makePeriods(['2027-01', '2027-02', '2027-03'], 1_000_000);
  // 7-day history (Jan 1 -> Jan 7) with ₹700 total = ₹100/day across 7 days (includes zero-spend days)
  const sevenDayExpenses = [
    makeExpense({ id: 'e1', date: '2027-01-01', amountMinorUnits: 70_000 }),
    makeExpense({ id: 'e_rev', date: '2027-01-02', amountMinorUnits: 500_000, reversedAt: '2027-01-02T12:00:00Z' }),
    makeExpense({ id: 'e_future', date: '2027-01-15', amountMinorUnits: 900_000 }),
  ];
  const summary7 = computeStudentSummary({
    student: makeStudent(),
    plans: [],
    receipts: makeReceipts(3_000_000),
    periods,
    expenses: sevenDayExpenses,
    savingsMovements: [],
    currentMonthKey: '2027-01',
  });
  const forecast7 = computeStudentForecast({
    summary: summary7,
    periods,
    expenses: sevenDayExpenses,
    todayDate: '2027-01-07',
  });
  assert.equal(forecast7.hasSufficientHistory, true);
  assert.equal(forecast7.confidence, 'low');
  assert.equal(forecast7.historyDaysCount, 7);
  assert.equal(forecast7.averageDailySpendingMinor, 10_000); // ₹100/day

  // 30-day rolling window ignores expenses older than 30 days
  const thirtyDayExpenses = [
    makeExpense({ id: 'e_old', date: '2026-12-01', amountMinorUnits: 5_000_000 }),
    makeExpense({ id: 'e_win', date: '2027-01-01', amountMinorUnits: 3_000_000 }),
  ];
  const forecast30 = computeStudentForecast({
    summary: summary7,
    periods,
    expenses: thirtyDayExpenses,
    todayDate: '2027-01-30',
  });
  assert.equal(forecast30.confidence, 'high');
  assert.equal(forecast30.historyDaysCount, 30);
  assert.equal(forecast30.averageDailySpendingMinor, 100_000); // 3,000,000 / 30

  // Negative projection IS shown when backed by sufficient high-spend history
  const highBurnExpenses = [makeExpense({ id: 'e_high', date: '2027-01-01', amountMinorUnits: 1_500_000 })];
  periods[0].expensesTotalMinor = 1_500_000;
  periods[0].endingUnspentMinor = -500_000;
  const highSummary = computeStudentSummary({
    student: makeStudent(),
    plans: [],
    receipts: makeReceipts(3_000_000),
    periods,
    expenses: highBurnExpenses,
    savingsMovements: [],
    currentMonthKey: '2027-01',
  });
  const highForecast = computeStudentForecast({
    summary: highSummary,
    periods,
    expenses: highBurnExpenses,
    todayDate: '2027-01-10',
  });
  assert.equal(highForecast.hasSufficientHistory, true);
  assert.ok(highForecast.projectedEndOfMonthBalanceMinor < 0);
});

test('Forecast: separates fixed commitments and recurring expenses from variable daily burn rate without double-counting', () => {
  const periods = makePeriods(['2027-01', '2027-02', '2027-03'], 2_000_000);
  const expenses: StudentExpense[] = [
    makeExpense({
      id: 'e_var',
      date: '2027-01-01',
      amountMinorUnits: 100_000, // ₹1,000 variable over 10 days = ₹100/day
      expenseKind: 'variable',
    }),
    makeExpense({
      id: 'e_fix',
      date: '2027-01-01',
      amountMinorUnits: 1_000_000, // ₹10,000 fixed commitment (must NOT be inflated 30x!)
      expenseKind: 'fixed_commitment',
      description: 'Hostel Fee (Fixed Commitment)',
    }),
    makeExpense({
      id: 'e_rec',
      date: '2027-01-02',
      amountMinorUnits: 100_000, // ₹1,000 recurring Wi-Fi
      expenseKind: 'recurring',
      description: 'Wi-Fi (Recurring)',
    }),
  ];

  const summary = computeStudentSummary({
    student: makeStudent(),
    plans: [],
    receipts: makeReceipts(6_000_000),
    periods,
    expenses,
    savingsMovements: [],
    currentMonthKey: '2027-01',
  });

  const forecast = computeStudentForecast({
    summary,
    periods,
    expenses,
    todayDate: '2027-01-10',
  });

  assert.equal(forecast.averageDailySpendingMinor, 46_667); // Variable (₹100/day) + amortized fixed/recurring (₹366.67/day)
  assert.equal(forecast.variableSpendingWindowMinor, 100_000);
  assert.equal(forecast.recurringAndFixedWindowMinor, 1_100_000);
});

test('Forecast: handles no expense history safely', () => {
  const periods = makePeriods(['2027-01'], 1_000_000);
  const summary = computeStudentSummary({
    student: makeStudent(),
    plans: [],
    receipts: makeReceipts(1_000_000),
    periods,
    expenses: [],
    savingsMovements: [],
    currentMonthKey: '2027-01',
  });
  const forecast = computeStudentForecast({
    summary,
    periods,
    expenses: [],
    todayDate: '2027-01-05',
  });
  assert.equal(forecast.confidence, 'insufficient');
  assert.equal(forecast.hasSufficientHistory, false);
  assert.equal(forecast.averageDailySpendingMinor, 0);
  assert.equal(forecast.estimatedRemainingDays, null);
});

test('Monthly Allowance: runway scope, insufficient history flag, leap-year Feb 29, and Daily Budget persistence', () => {
  const feb1 = new Date('2028-02-01T06:00:00.000Z');
  const feb10 = new Date('2028-02-10T06:00:00.000Z');
  let ledger = createEmptyLedger('u1', feb1);
  const dep = appendDepositToLedger(ledger, {
    amountPaise: 1_000_000, // ₹10,000 for Feb 2028
    date: '2028-02-01',
    idempotencyKey: 'feb_2028_dep',
    now: feb1,
  });
  assert.equal(dep.ok, true);
  ledger = dep.ledger;

  const cfgRes = updateBudgetConfigInLedger(
    ledger,
    {
      mode: 'fixed',
      fixedDailyBudgetPaise: 0, // Not configured yet
      overspendingMode: 'smart_auto_adjust',
      deductOverspendingFromNextDay: false,
      excludeFixedAndBillsFromDailyLimit: true,
      reservedBillsPaise: 0,
    },
    [],
    feb1
  );
  assert.equal(cfgRes.ok, true);
  ledger = cfgRes.ledger;

  const expenses: ExpenseTransaction[] = [
    {
      id: 'exp_1',
      userId: 'u1',
      billId: null,
      type: 'variable',
      amountPaise: 460_500,
      categoryId: 'cat_food',
      date: '2028-02-01',
      description: 'Groceries',
      paymentMethod: 'upi_bank',
      notes: '',
      createdAt: '2028-02-01T09:00:00.000Z',
    },
  ];

  // Day 1 in leap-year February (29 days) with no daily budget configured
  const day1 = buildSmartAllowanceDashboard({
    ledger,
    expenses,
    now: feb1,
  });
  assert.equal(day1.daysRemainingInMonth, 29);
  assert.equal(day1.configuredDailyBudgetPaise, 0);
  assert.equal(day1.todayAllocatedPaise, 0);
  assert.equal(day1.hasSufficientRunwayHistory, false);
  assert.equal(day1.runwayHistoryDays, 1);
  assert.equal(day1.reconciliationDiffPaise, 0);

  // Configure daily budget ₹300/day and reload
  const updatedRes = updateBudgetConfigInLedger(
    ledger,
    { fixedDailyBudgetPaise: 30_000 },
    expenses,
    feb10
  );
  assert.equal(updatedRes.ok, true);
  const day10 = buildSmartAllowanceDashboard({
    ledger: updatedRes.ledger,
    expenses,
    now: feb10,
  });
  assert.equal(day10.configuredDailyBudgetPaise, 30_000);
  assert.equal(day10.hasSufficientRunwayHistory, true);
  assert.equal(day10.runwayHistoryDays, 10);
  assert.equal(day10.reconciliationDiffPaise, 0);
});
