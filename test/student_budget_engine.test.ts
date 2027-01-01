import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonthsClampedDate,
  advanceRecurringDueDate,
  allocateReceiptToPeriods,
  buildCombinedCurrencyOverview,
  buildYearlyStudentReport,
  computeCategoryBreakdown,
  computePeriodSpendable,
  computePeriodUnspent,
  computeProtectedFutureFunds,
  computeStudentAlerts,
  computeStudentForecast,
  computeStudentPlanningMetrics,
  computeStudentSummary,
  evaluateBudgetThreshold,
  isValidCalendarDate,
  recomputePeriodsWithAutoCarryForward,
  reconcilePeriod,
} from '../src/lib/studentBudgetEngine.ts';
import type {
  FundingPlan,
  FundingReceipt,
  SavingsMovement,
  StudentBudgetPeriod,
  StudentExpense,
  StudentProfile,
} from '../src/types/studentBudget.ts';

test('Student A quarterly ₹30,000 receipt allocates ₹10,000/month and protects Feb+Mar', () => {
  const res = allocateReceiptToPeriods({
    receivedAmountMinor: 3_000_000,
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
  });
  assert.equal(res.unallocatedAmountMinor, 0);
  assert.deepEqual(res.allocations, [
    { monthKey: '2027-01', amountMinor: 1_000_000 },
    { monthKey: '2027-02', amountMinor: 1_000_000 },
    { monthKey: '2027-03', amountMinor: 1_000_000 },
  ]);

  const periods: StudentBudgetPeriod[] = res.allocations.map((a, idx) => ({
    id: a.monthKey,
    studentId: 'stu_a',
    ownerUid: 'u1',
    monthKey: a.monthKey,
    currencyCode: 'INR',
    fundedAllocationMinor: a.amountMinor,
    plannedAllocationMinor: 1_000_000,
    beginningCarryForwardMinor: 0,
    approvedTransfersInMinor: 0,
    approvedTransfersOutMinor: 0,
    expensesTotalMinor: idx === 0 ? 700_000 : 0, // ₹7,000 spent in Jan
    savingsTransfersOutMinor: 0,
    endingUnspentMinor: idx === 0 ? 300_000 : a.amountMinor,
    status: idx === 0 ? 'active' : 'upcoming',
    version: 1,
    updatedAt: '2027-01-15T00:00:00Z',
  }));

  assert.equal(computePeriodUnspent(periods[0]), 300_000); // ₹3,000 unspent
  assert.equal(computeProtectedFutureFunds('2027-01', periods), 2_000_000); // ₹20,000 protected
  assert.equal(reconcilePeriod(periods[0]), 0);
});

test('Equal allocation deterministic remainder distributes paise to earliest months', () => {
  const res = allocateReceiptToPeriods({
    receivedAmountMinor: 3_000_001, // ₹30,000.01 across 3 months
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
  });
  assert.deepEqual(res.allocations, [
    { monthKey: '2027-01', amountMinor: 1_000_001 },
    { monthKey: '2027-02', amountMinor: 1_000_000 },
    { monthKey: '2027-03', amountMinor: 1_000_000 },
  ]);
  const sum = res.allocations.reduce((s, a) => s + a.amountMinor, 0);
  assert.equal(sum, 3_000_001);
});

test('Custom allocation rejects over-allocation and preserves unallocated remainder', () => {
  assert.throws(() =>
    allocateReceiptToPeriods({
      receivedAmountMinor: 1_000_000,
      coverageStartMonth: '2027-01',
      coverageMonths: 2,
      allocationMode: 'custom',
      customAllocations: [
        { monthKey: '2027-01', amountMinor: 600_000 },
        { monthKey: '2027-02', amountMinor: 500_000 },
      ],
    })
  );

  const partial = allocateReceiptToPeriods({
    receivedAmountMinor: 1_000_000,
    coverageStartMonth: '2027-01',
    coverageMonths: 2,
    allocationMode: 'custom',
    customAllocations: [
      { monthKey: '2027-01', amountMinor: 400_000 },
      { monthKey: '2027-02', amountMinor: 400_000 },
    ],
  });
  assert.equal(partial.unallocatedAmountMinor, 200_000);
});

test('Overspend produces negative unspent without mutating future month until transfer', () => {
  const jan: StudentBudgetPeriod = {
    id: '2027-01',
    studentId: 'stu_a',
    ownerUid: 'u1',
    monthKey: '2027-01',
    currencyCode: 'INR',
    fundedAllocationMinor: 1_000_000,
    plannedAllocationMinor: 1_000_000,
    beginningCarryForwardMinor: 0,
    approvedTransfersInMinor: 0,
    approvedTransfersOutMinor: 0,
    expensesTotalMinor: 1_150_000, // ₹11,500 spent
    savingsTransfersOutMinor: 0,
    endingUnspentMinor: -150_000,
    status: 'active',
    version: 1,
    updatedAt: '2027-01-20T00:00:00Z',
  };
  assert.equal(computePeriodSpendable(jan), 1_000_000);
  assert.equal(computePeriodUnspent(jan), -150_000);
  assert.equal(reconcilePeriod(jan), 0);
});

test('Student B expected schedule does not create funded cash; combined overview separates currencies', () => {
  const stuA: StudentProfile = {
    id: 'stu_a',
    ownerUid: 'u1',
    displayName: 'Student A',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
    status: 'active',
    schemaVersion: 1,
    createdAt: '2027-01-01T00:00:00Z',
    updatedAt: '2027-01-01T00:00:00Z',
  };
  const stuUsd: StudentProfile = {
    ...stuA,
    id: 'stu_usd',
    displayName: 'Student USD',
    currencyCode: 'USD',
  };
  const planB: FundingPlan = {
    id: 'plan_b',
    studentId: 'stu_usd',
    ownerUid: 'u1',
    cadence: 'monthly',
    coverageMonths: 1,
    plannedMonthlyAmountMinor: 800_000,
    currencyCode: 'USD',
    effectiveFromMonth: '2027-01',
    expectedNextReceiptDate: '2027-02-01',
    allocationMode: 'equal',
    status: 'active',
    version: 1,
    createdAt: '2027-01-01T00:00:00Z',
    updatedAt: '2027-01-01T00:00:00Z',
  };
  const receipts: FundingReceipt[] = [
    {
      id: 'rcpt_a',
      studentId: 'stu_a',
      ownerUid: 'u1',
      receivedAmountMinor: 3_000_000,
      currencyCode: 'INR',
      receivedDate: '2027-01-01',
      coverageStartMonth: '2027-01',
      coverageMonths: 3,
      allocationMode: 'equal',
      allocations: [
        { monthKey: '2027-01', amountMinor: 1_000_000 },
        { monthKey: '2027-02', amountMinor: 1_000_000 },
        { monthKey: '2027-03', amountMinor: 1_000_000 },
      ],
      unallocatedAmountMinor: 0,
      idempotencyKey: 'k1',
      createdAt: '2027-01-01T00:00:00Z',
    },
  ];
  const periodsA: StudentBudgetPeriod[] = receipts[0].allocations.map((a, idx) => ({
    id: a.monthKey,
    studentId: 'stu_a',
    ownerUid: 'u1',
    monthKey: a.monthKey,
    currencyCode: 'INR',
    fundedAllocationMinor: a.amountMinor,
    plannedAllocationMinor: 1_000_000,
    beginningCarryForwardMinor: 0,
    approvedTransfersInMinor: 0,
    approvedTransfersOutMinor: 0,
    expensesTotalMinor: idx === 0 ? 700_000 : 0,
    savingsTransfersOutMinor: 0,
    endingUnspentMinor: idx === 0 ? 300_000 : a.amountMinor,
    status: idx === 0 ? 'active' : 'upcoming',
    version: 1,
    updatedAt: '2027-01-01T00:00:00Z',
  }));
  const expenses: StudentExpense[] = [
    {
      id: 'exp_1',
      studentId: 'stu_a',
      ownerUid: 'u1',
      periodId: '2027-01',
      date: '2027-01-10',
      amountMinorUnits: 700_000,
      currencyCode: 'INR',
      categoryName: 'Food',
      description: 'Groceries',
      idempotencyKey: 'e1',
      createdAt: '2027-01-10T00:00:00Z',
      updatedAt: '2027-01-10T00:00:00Z',
    },
  ];
  const savings: SavingsMovement[] = [];

  const sumA = computeStudentSummary({
    student: stuA,
    plans: [],
    receipts,
    periods: periodsA,
    expenses,
    savingsMovements: savings,
    currentMonthKey: '2027-01',
  });
  const sumUsd = computeStudentSummary({
    student: stuUsd,
    plans: [planB],
    receipts: [], // expected only, no actual receipt
    periods: [],
    expenses: [],
    savingsMovements: [],
    currentMonthKey: '2027-01',
  });

  assert.equal(sumA.reconciliationDiffMinor, 0);
  assert.equal(sumUsd.totalReceivedMinor, 0);
  assert.equal(sumUsd.expectedNextReceiptAmountMinor, 800_000);

  const grouped = buildCombinedCurrencyOverview([sumA, sumUsd]);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].currencyCode, 'INR');
  assert.equal(grouped[1].currencyCode, 'USD');
});

test('Calendar date validation and month-end clamping (Jan 31 + 1m -> Feb 28 / leap Feb 29)', () => {
  assert.equal(isValidCalendarDate('2027-02-30'), false);
  assert.equal(isValidCalendarDate('2028-02-29'), true);
  assert.equal(addMonthsClampedDate('2027-01-31', 1), '2027-02-28');
  assert.equal(addMonthsClampedDate('2028-01-31', 1), '2028-02-29');
});

test('Auto monthly budget + carry-forward: ₹99,200 - ₹75,200 = ₹24,000 / 3 = ₹8,000/mo with cascading carry-forward', () => {
  const res = allocateReceiptToPeriods({
    receivedAmountMinor: 9_920_000,
    oneTimeExpensesMinor: 7_520_000,
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
  });
  assert.equal(res.availableBudgetMinor, 2_400_000);
  assert.deepEqual(res.allocations, [
    { monthKey: '2027-01', amountMinor: 800_000 },
    { monthKey: '2027-02', amountMinor: 800_000 },
    { monthKey: '2027-03', amountMinor: 800_000 },
  ]);

  const rawPeriods: StudentBudgetPeriod[] = res.allocations.map((a, idx) => ({
    id: a.monthKey,
    studentId: 'stu_a',
    ownerUid: 'u1',
    monthKey: a.monthKey,
    currencyCode: 'INR',
    fundedAllocationMinor: a.amountMinor,
    plannedAllocationMinor: 800_000,
    beginningCarryForwardMinor: 0,
    approvedTransfersInMinor: 0,
    approvedTransfersOutMinor: 0,
    expensesTotalMinor: idx === 0 ? 600_000 : idx === 1 ? 700_000 : 0,
    savingsTransfersOutMinor: 0,
    endingUnspentMinor: 0,
    status: idx === 0 ? 'active' : 'upcoming',
    version: 1,
    updatedAt: '2027-01-01T00:00:00Z',
  }));

  const periods = recomputePeriodsWithAutoCarryForward(rawPeriods);
  // Month 1: 8,000 base - 6,000 spent = 2,000 remaining
  assert.equal(periods[0].beginningCarryForwardMinor, 0);
  assert.equal(periods[0].endingUnspentMinor, 200_000);
  // Month 2: 8,000 base + 2,000 carry = 10,000 available - 7,000 spent = 3,000 remaining
  assert.equal(periods[1].beginningCarryForwardMinor, 200_000);
  assert.equal(computePeriodSpendable(periods[1]), 1_000_000);
  assert.equal(periods[1].endingUnspentMinor, 300_000);
  // Month 3: 8,000 base + 3,000 carry = 11,000 available
  assert.equal(periods[2].beginningCarryForwardMinor, 300_000);
  assert.equal(computePeriodSpendable(periods[2]), 1_100_000);
  assert.equal(periods[2].endingUnspentMinor, 1_100_000);

  const stu: StudentProfile = {
    id: 'stu_a',
    ownerUid: 'u1',
    displayName: 'Student A',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
    status: 'active',
    schemaVersion: 1,
    createdAt: '2027-01-01T00:00:00Z',
    updatedAt: '2027-01-01T00:00:00Z',
  };
  const receipt: FundingReceipt = {
    id: 'rcpt_1',
    studentId: 'stu_a',
    ownerUid: 'u1',
    receivedAmountMinor: 9_920_000,
    oneTimeExpensesMinor: 7_520_000,
    availableBudgetMinor: 2_400_000,
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
    allocations: res.allocations,
    unallocatedAmountMinor: 0,
    idempotencyKey: 'k1',
    createdAt: '2027-01-01T00:00:00Z',
  };
  const expenses: StudentExpense[] = [
    {
      id: 'exp_m1',
      studentId: 'stu_a',
      ownerUid: 'u1',
      periodId: '2027-01',
      date: '2027-01-10',
      amountMinorUnits: 600_000,
      currencyCode: 'INR',
      categoryName: 'Food',
      description: 'Month 1 food',
      idempotencyKey: 'k_m1',
      createdAt: '2027-01-10T00:00:00Z',
      updatedAt: '2027-01-10T00:00:00Z',
    },
    {
      id: 'exp_m2',
      studentId: 'stu_a',
      ownerUid: 'u1',
      periodId: '2027-02',
      date: '2027-02-10',
      amountMinorUnits: 700_000,
      currencyCode: 'INR',
      categoryName: 'Books',
      description: 'Month 2 books',
      idempotencyKey: 'k_m2',
      createdAt: '2027-02-10T00:00:00Z',
      updatedAt: '2027-02-10T00:00:00Z',
    },
  ];
  const summary = computeStudentSummary({
    student: stu,
    plans: [],
    receipts: [receipt],
    periods,
    expenses,
    savingsMovements: [],
    currentMonthKey: '2027-01',
  });
  assert.equal(summary.reconciliationDiffMinor, 0);
  assert.equal(summary.totalOneTimeExpensesMinor, 7_520_000);
  assert.equal(summary.totalRegularExpensesMinor, 1_300_000);
  assert.equal(summary.totalRemainingMoneyMinor, 1_100_000);
  assert.equal(summary.nextMonthProjectedBudgetMinor, 1_000_000);
});

test('Auto carry-forward clamps negative overspend to 0 and rejects one-time > received', () => {
  assert.throws(() =>
    allocateReceiptToPeriods({
      receivedAmountMinor: 100_000,
      oneTimeExpensesMinor: 200_000,
      coverageStartMonth: '2027-01',
      coverageMonths: 2,
      allocationMode: 'equal',
    })
  );

  const overspent = recomputePeriodsWithAutoCarryForward([
    {
      id: '2027-01',
      studentId: 'stu_a',
      ownerUid: 'u1',
      monthKey: '2027-01',
      currencyCode: 'INR',
      fundedAllocationMinor: 800_000,
      plannedAllocationMinor: 800_000,
      beginningCarryForwardMinor: 0,
      approvedTransfersInMinor: 0,
      approvedTransfersOutMinor: 0,
      expensesTotalMinor: 950_000,
      savingsTransfersOutMinor: 0,
      endingUnspentMinor: 0,
      status: 'active',
      version: 1,
      updatedAt: '2027-01-01T00:00:00Z',
    },
    {
      id: '2027-02',
      studentId: 'stu_a',
      ownerUid: 'u1',
      monthKey: '2027-02',
      currencyCode: 'INR',
      fundedAllocationMinor: 800_000,
      plannedAllocationMinor: 800_000,
      beginningCarryForwardMinor: 0,
      approvedTransfersInMinor: 0,
      approvedTransfersOutMinor: 0,
      expensesTotalMinor: 0,
      savingsTransfersOutMinor: 0,
      endingUnspentMinor: 0,
      status: 'upcoming',
      version: 1,
      updatedAt: '2027-01-01T00:00:00Z',
    },
  ]);
  assert.equal(overspent[0].endingUnspentMinor, -150_000);
  assert.equal(overspent[1].beginningCarryForwardMinor, 0);
  assert.equal(overspent[1].endingUnspentMinor, 800_000);
});

test('Budget threshold alerts (80% warning & 100% overspending) and yearly financial report aggregation', () => {
  assert.deepEqual(evaluateBudgetThreshold(1_000_000, 790_000), { level: 'ok', usagePercent: 79 });
  assert.deepEqual(evaluateBudgetThreshold(1_000_000, 800_000), { level: 'warning_80', usagePercent: 80 });
  assert.deepEqual(evaluateBudgetThreshold(1_000_000, 1_000_000), { level: 'budget_100', usagePercent: 100 });
  assert.deepEqual(evaluateBudgetThreshold(1_000_000, 1_050_000), { level: 'overspent_100', usagePercent: 105 });

  const yearly = buildYearlyStudentReport([
    {
      id: '2027-01',
      studentId: 'stu_a',
      ownerUid: 'u1',
      monthKey: '2027-01',
      currencyCode: 'INR',
      fundedAllocationMinor: 800_000,
      plannedAllocationMinor: 800_000,
      beginningCarryForwardMinor: 0,
      approvedTransfersInMinor: 0,
      approvedTransfersOutMinor: 0,
      expensesTotalMinor: 600_000,
      savingsTransfersOutMinor: 100_000,
      endingUnspentMinor: 100_000,
      status: 'active',
      version: 1,
      updatedAt: '2027-01-01T00:00:00Z',
    },
    {
      id: '2028-01',
      studentId: 'stu_a',
      ownerUid: 'u1',
      monthKey: '2028-01',
      currencyCode: 'INR',
      fundedAllocationMinor: 900_000,
      plannedAllocationMinor: 900_000,
      beginningCarryForwardMinor: 0,
      approvedTransfersInMinor: 0,
      approvedTransfersOutMinor: 0,
      expensesTotalMinor: 400_000,
      savingsTransfersOutMinor: 0,
      endingUnspentMinor: 500_000,
      status: 'upcoming',
      version: 1,
      updatedAt: '2027-01-01T00:00:00Z',
    },
  ]);
  assert.equal(yearly.length, 2);
  assert.deepEqual(yearly[0], {
    year: '2027',
    monthCount: 1,
    fundedMinor: 800_000,
    expensesMinor: 600_000,
    savingsOutMinor: 100_000,
    netRemainingMinor: 100_000,
  });
  assert.deepEqual(yearly[1], {
    year: '2028',
    monthCount: 1,
    fundedMinor: 900_000,
    expensesMinor: 400_000,
    savingsOutMinor: 0,
    netRemainingMinor: 500_000,
  });
});

test('Forecast, recurring due-date advancement, category breakdown, and deduplicated alerts', () => {
  assert.equal(advanceRecurringDueDate('2027-01-31', 'monthly'), '2027-02-28');
  assert.equal(advanceRecurringDueDate('2027-01-01', 'weekly'), '2027-01-08');
  assert.equal(advanceRecurringDueDate('2027-01-15', 'quarterly'), '2027-04-15');

  const stu: StudentProfile = {
    id: 'stu_f',
    ownerUid: 'u1',
    displayName: 'Forecast Student',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
    status: 'active',
    emergencyReserveMinor: 400_000,
    schemaVersion: 1,
    createdAt: '2027-01-01T00:00:00Z',
    updatedAt: '2027-01-01T00:00:00Z',
  };
  const summary = computeStudentSummary({
    student: stu,
    plans: [],
    receipts: [
      {
        id: 'r1',
        studentId: 'stu_f',
        ownerUid: 'u1',
        receivedAmountMinor: 2_400_000,
        currencyCode: 'INR',
        receivedDate: '2027-01-01',
        coverageStartMonth: '2027-01',
        coverageMonths: 3,
        allocationMode: 'equal',
        allocations: [
          { monthKey: '2027-01', amountMinor: 800_000 },
          { monthKey: '2027-02', amountMinor: 800_000 },
          { monthKey: '2027-03', amountMinor: 800_000 },
        ],
        unallocatedAmountMinor: 0,
        idempotencyKey: 'k1',
        createdAt: '2027-01-01T00:00:00Z',
      },
    ],
    periods: [
      {
        id: '2027-01',
        studentId: 'stu_f',
        ownerUid: 'u1',
        monthKey: '2027-01',
        currencyCode: 'INR',
        fundedAllocationMinor: 800_000,
        plannedAllocationMinor: 800_000,
        beginningCarryForwardMinor: 0,
        approvedTransfersInMinor: 0,
        approvedTransfersOutMinor: 0,
        expensesTotalMinor: 650_000,
        savingsTransfersOutMinor: 0,
        endingUnspentMinor: 150_000,
        status: 'active',
        version: 1,
        updatedAt: '2027-01-10T00:00:00Z',
      },
    ],
    expenses: [
      {
        id: 'e1',
        studentId: 'stu_f',
        ownerUid: 'u1',
        periodId: '2027-01',
        date: '2027-01-01',
        amountMinorUnits: 650_000,
        currencyCode: 'INR',
        categoryName: 'Food',
        description: 'Meals',
        idempotencyKey: 'ke1',
        createdAt: '2027-01-01T00:00:00Z',
        updatedAt: '2027-01-01T00:00:00Z',
      },
    ],
    savingsMovements: [],
    currentMonthKey: '2027-01',
  });

  assert.equal(summary.emergencyReserveMinor, 400_000);
  assert.equal(summary.spendableAfterReserveMinor, 1_350_000);

  const forecast = computeStudentForecast({
    summary,
    periods: [summary.currentPeriod!],
    expenses: [
      {
        id: 'e1',
        studentId: 'stu_f',
        ownerUid: 'u1',
        periodId: '2027-01',
        date: '2027-01-01',
        amountMinorUnits: 650_000,
        currencyCode: 'INR',
        categoryName: 'Food',
        description: 'Meals',
        idempotencyKey: 'ke1',
        createdAt: '2027-01-01T00:00:00Z',
        updatedAt: '2027-01-01T00:00:00Z',
      },
    ],
    todayDate: '2027-01-10',
  });
  assert.equal(forecast.averageDailySpendingMinor, 65_000);
  assert.equal(forecast.estimatedRemainingDays, Math.floor(1_350_000 / 65_000));

  const alerts = computeStudentAlerts({
    summary,
    recurringRules: [
      {
        id: 'rec1',
        studentId: 'stu_f',
        ownerUid: 'u1',
        title: 'Wi-Fi',
        categoryName: 'Utilities',
        amountMinor: 100_000,
        currencyCode: 'INR',
        frequency: 'monthly',
        startDate: '2027-01-12',
        nextDueDate: '2027-01-12',
        status: 'active',
        createdAt: '2027-01-01T00:00:00Z',
        updatedAt: '2027-01-01T00:00:00Z',
      },
    ],
    todayDate: '2027-01-10',
  });
  assert.ok(alerts.some((a) => a.kind === 'budget_80'));
  assert.ok(alerts.some((a) => a.kind === 'recurring_due'));

  const cats = computeCategoryBreakdown([
    {
      id: 'e1',
      studentId: 'stu_f',
      ownerUid: 'u1',
      periodId: '2027-01',
      date: '2027-01-01',
      amountMinorUnits: 300_000,
      currencyCode: 'INR',
      categoryName: 'Food',
      description: 'Meals',
      idempotencyKey: 'ke1',
      createdAt: '2027-01-01T00:00:00Z',
      updatedAt: '2027-01-01T00:00:00Z',
    },
    {
      id: 'e2',
      studentId: 'stu_f',
      ownerUid: 'u1',
      periodId: '2027-01',
      date: '2027-01-02',
      amountMinorUnits: 100_000,
      currencyCode: 'INR',
      categoryName: 'Books',
      description: 'Textbooks',
      idempotencyKey: 'ke2',
      createdAt: '2027-01-02T00:00:00Z',
      updatedAt: '2027-01-02T00:00:00Z',
    },
  ]);
  assert.equal(cats[0].categoryName, 'Food');
  assert.equal(cats[0].percent, 75);
});

test('Financial Planning Metrics: ₹1,00,000 - ₹30,000 = ₹70,000 over 3m, unpaid commitment reservation & actual calendar daily rate', () => {
  const stu: StudentProfile = {
    id: 'stu_plan',
    ownerUid: 'u1',
    displayName: 'My Plan',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
    status: 'active',
    budgetMode: 'full_balance',
    planningDurationMonths: 3,
    planningStartMonth: '2027-01',
    schemaVersion: 1,
    createdAt: '2027-01-01T00:00:00Z',
    updatedAt: '2027-01-01T00:00:00Z',
  };
  const alloc = allocateReceiptToPeriods({
    receivedAmountMinor: 10_000_000, // ₹1,00,000
    oneTimeExpensesMinor: 3_000_000, // ₹30,000 college fee
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
  });
  assert.equal(alloc.availableBudgetMinor, 7_000_000);
  assert.equal(
    alloc.allocations.reduce((s, a) => s + a.amountMinor, 0),
    7_000_000
  );

  const periods: StudentBudgetPeriod[] = alloc.allocations.map((a, idx) => ({
    id: a.monthKey,
    studentId: 'stu_plan',
    ownerUid: 'u1',
    monthKey: a.monthKey,
    currencyCode: 'INR',
    fundedAllocationMinor: a.amountMinor,
    plannedAllocationMinor: a.amountMinor,
    beginningCarryForwardMinor: 0,
    approvedTransfersInMinor: 0,
    approvedTransfersOutMinor: 0,
    expensesTotalMinor: 0,
    savingsTransfersOutMinor: 0,
    endingUnspentMinor: a.amountMinor,
    status: idx === 0 ? 'active' : 'upcoming',
    version: 1,
    updatedAt: '2027-01-01T00:00:00Z',
  }));

  const summary = computeStudentSummary({
    student: stu,
    plans: [],
    receipts: [
      {
        id: 'r_plan',
        studentId: 'stu_plan',
        ownerUid: 'u1',
        receivedAmountMinor: 10_000_000,
        oneTimeExpensesMinor: 3_000_000,
        availableBudgetMinor: 7_000_000,
        currencyCode: 'INR',
        receivedDate: '2027-01-01',
        coverageStartMonth: '2027-01',
        coverageMonths: 3,
        allocationMode: 'equal',
        allocations: alloc.allocations,
        unallocatedAmountMinor: 0,
        idempotencyKey: 'k_plan',
        createdAt: '2027-01-01T00:00:00Z',
      },
    ],
    periods,
    expenses: [],
    savingsMovements: [],
    currentMonthKey: '2027-01',
  });

  // Unpaid ₹10,000 hostel commitment reserves ₹10,000 -> ₹60,000 discretionary over Jan 1..Mar 31 (90 days)
  const metrics = computeStudentPlanningMetrics({
    summary,
    periods,
    commitments: [
      {
        id: 'c1',
        studentId: 'stu_plan',
        ownerUid: 'u1',
        title: 'Hostel Fee',
        categoryName: 'Hostel & Rent',
        amountMinor: 1_000_000,
        currencyCode: 'INR',
        kind: 'one_time',
        dueDate: '2027-02-01',
        status: 'unpaid',
        createdAt: '2027-01-01T00:00:00Z',
        updatedAt: '2027-01-01T00:00:00Z',
      },
    ],
    todayDate: '2027-01-01',
  });

  assert.equal(metrics.budgetMode, 'full_balance');
  assert.equal(metrics.remainingDaysInPlan, 90); // Jan (31) + Feb (28) + Mar (31) = 90
  assert.equal(metrics.unpaidCommitmentsMinor, 1_000_000);
  assert.equal(metrics.availableDiscretionaryMinor, 6_000_000);
  assert.equal(metrics.recommendedMonthlyMinor, 2_000_000);
  assert.equal(metrics.recommendedDailyMinor, Math.floor(6_000_000 / 90));
});
