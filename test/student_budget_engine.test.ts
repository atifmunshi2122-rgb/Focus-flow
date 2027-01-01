import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonthsClampedDate,
  allocateReceiptToPeriods,
  buildCombinedCurrencyOverview,
  computePeriodSpendable,
  computePeriodUnspent,
  computeProtectedFutureFunds,
  computeStudentSummary,
  isValidCalendarDate,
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
