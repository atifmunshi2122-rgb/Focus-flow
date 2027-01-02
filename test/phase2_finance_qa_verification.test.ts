import test from 'node:test';
import assert from 'node:assert/strict';
import { StudentBudgetService } from '../server/services/studentBudgetService.ts';
import {
  StudentBudgetRepository,
  clearMemoryStudentBudgetStore,
} from '../server/repositories/studentBudgetRepository.ts';
import {
  computePeriodCommitmentBreakdown,
} from '../src/lib/studentBudgetEngine.ts';
import {
  buildSyncedAllowanceOverlay,
  reconcileCrossModuleLedgers,
  runIntegrationConsistencyCheck,
} from '../src/lib/studentBudgetAllowanceAdapter.ts';
import {
  buildUnifiedFinanceLedger,
  computeUnifiedFinanceSummary,
} from '../src/lib/unifiedFinanceLedger.ts';
import {
  buildSmartAllowanceDashboard,
  createEmptyLedger,
} from '../src/lib/monthlyAllowanceEngine.ts';
import type { ExpenseCategory, ExpenseTransaction } from '../src/types/index.ts';

const CATEGORIES: ExpenseCategory[] = [
  { id: 'cat_food', userId: 'u_qa', name: 'Food', color: '#10b981', icon: 'utensils', type: 'variable' },
  { id: 'cat_housing', userId: 'u_qa', name: 'Housing', color: '#3b82f6', icon: 'home', type: 'fixed' },
];

test('Phase 2 QA (Req 1 & 2): Finance Expense create ₹1,000 -> edit ₹1,500 -> delete -> retry idempotency across Student Budget, Monthly Allowance & Finance Overview', async () => {
  clearMemoryStudentBudgetStore();
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const uid = 'uid_qa_1';

  const { result: profile } = await svc.createProfile(uid, 'idem_qa_prof', {
    displayName: 'QA Student',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
  });
  await svc.recordReceipt(uid, profile.id, 'idem_qa_rcpt', {
    receivedAmountMinor: 9_920_000,
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
    sourceLabel: 'Family',
    oneTimeItems: [{ categoryName: 'College Fee', description: 'Tuition', amountMinor: 7_520_000 }],
  });
  const link = await svc.connectAllowanceLink(uid, profile.id);

  // 1. Create ₹1,000 expense in Finance OS / Expense Tracker
  const exp1000: ExpenseTransaction = {
    id: 'exp_qa_1000',
    userId: uid,
    billId: null,
    type: 'variable',
    transactionKind: 'expense',
    categoryId: 'cat_food',
    categoryName: 'Food',
    amountPaise: 100_000,
    date: '2027-01-10',
    description: 'QA Lunch',
    paymentMethod: 'upi_bank',
    notes: '',
    createdAt: '2027-01-10T09:00:00.000Z',
  };

  // Sync to Student Budget (with retry using same idempotencyKey)
  await svc.syncAllowanceExpense(uid, 'idem_sync_1000', {
    externalExpenseId: exp1000.id,
    action: 'upsert',
    expectedStudentId: profile.id,
    revision: 1,
    date: exp1000.date,
    amountMinorUnits: exp1000.amountPaise,
    currencyCode: 'INR',
    categoryName: exp1000.categoryName,
    description: exp1000.description,
  });
  await svc.syncAllowanceExpense(uid, 'idem_sync_1000', {
    externalExpenseId: exp1000.id,
    action: 'upsert',
    expectedStudentId: profile.id,
    revision: 1,
    date: exp1000.date,
    amountMinorUnits: exp1000.amountPaise,
    currencyCode: 'INR',
    categoryName: exp1000.categoryName,
    description: exp1000.description,
  });

  let report = await svc.getStudentReport(uid, profile.id);
  let janPeriod = report.periods.find((p) => p.monthKey === '2027-01')!;
  assert.equal(report.expenses.filter((e) => !e.reversedAt).length, 1);
  assert.equal(janPeriod.expensesTotalMinor, 100_000);
  assert.equal(janPeriod.endingUnspentMinor, 700_000); // ₹8,000 - ₹1,000 = ₹7,000

  // Verify Monthly Allowance overlay & Finance Overview unified ledger
  let overlay = buildSyncedAllowanceOverlay({
    link,
    summary: report.summary,
    currentPeriod: janPeriod,
    studentExpenses: report.expenses,
    commitments: report.commitments,
    baseLedger: createEmptyLedger('2027-01'),
    baseExpenses: [exp1000],
  });
  assert.equal(overlay.effectiveExpenses.length, 1);
  assert.equal(overlay.effectiveExpenses[0].amountPaise, 100_000);

  let unified = buildUnifiedFinanceLedger({
    financeExpenses: [exp1000],
    financeIncomes: [],
    studentReports: [{ student: report.summary.student, receipts: report.receipts, expenses: report.expenses }],
  });
  let overview = computeUnifiedFinanceSummary({
    expenses: unified.expenses,
    incomes: unified.incomes,
    bills: unified.bills,
    categories: CATEGORIES,
    filter: 'custom',
    customStart: '2027-01-01',
    customEnd: '2027-01-31',
  });
  // ₹75,200 one-time fee + ₹1,000 variable expense = ₹76,200 ordinary spending; Food category = ₹1,000
  assert.equal(overview.categoryBreakdown.find((c) => c.name === 'Food')?.amountPaise, 100_000);
  assert.equal(unified.integrationMeta.deduplicatedMaCount, 1);

  // 2. Edit ₹1,000 -> ₹1,500
  const exp1500: ExpenseTransaction = { ...exp1000, amountPaise: 150_000 };
  await svc.syncAllowanceExpense(uid, 'idem_sync_1500', {
    externalExpenseId: exp1000.id,
    action: 'upsert',
    expectedStudentId: profile.id,
    revision: 2,
    date: exp1500.date,
    amountMinorUnits: exp1500.amountPaise,
    currencyCode: 'INR',
    categoryName: exp1500.categoryName,
    description: exp1500.description,
  });

  report = await svc.getStudentReport(uid, profile.id);
  janPeriod = report.periods.find((p) => p.monthKey === '2027-01')!;
  assert.equal(report.expenses.filter((e) => !e.reversedAt).length, 1);
  assert.equal(janPeriod.expensesTotalMinor, 150_000);
  assert.equal(janPeriod.endingUnspentMinor, 650_000);

  unified = buildUnifiedFinanceLedger({
    financeExpenses: [exp1500],
    financeIncomes: [],
    studentReports: [{ student: report.summary.student, receipts: report.receipts, expenses: report.expenses }],
  });
  overview = computeUnifiedFinanceSummary({
    expenses: unified.expenses,
    incomes: unified.incomes,
    bills: unified.bills,
    categories: CATEGORIES,
    filter: 'custom',
    customStart: '2027-01-01',
    customEnd: '2027-01-31',
  });
  assert.equal(overview.categoryBreakdown.find((c) => c.name === 'Food')?.amountPaise, 150_000);

  // 3. Delete expense -> reversed in Student Budget, removed from active Monthly Allowance & Finance Overview
  const expDeleted: ExpenseTransaction = { ...exp1500, deletedAt: '2027-01-10T12:00:00.000Z' };
  await svc.syncAllowanceExpense(uid, 'idem_sync_del', {
    externalExpenseId: exp1000.id,
    action: 'delete',
    expectedStudentId: profile.id,
    revision: 3,
    currencyCode: 'INR',
  });

  report = await svc.getStudentReport(uid, profile.id);
  janPeriod = report.periods.find((p) => p.monthKey === '2027-01')!;
  assert.equal(report.expenses.filter((e) => !e.reversedAt).length, 0);
  assert.equal(janPeriod.expensesTotalMinor, 0);
  assert.equal(janPeriod.endingUnspentMinor, 800_000);

  const consistency = runIntegrationConsistencyCheck({
    link,
    summary: report.summary,
    studentExpenses: report.expenses,
    maExpenses: [expDeleted],
  });
  assert.equal(consistency.healthy, true);
  assert.equal(consistency.conflictingCount, 0);
});

test('Phase 2 QA (Req 3): Future-month recurring commitment reservations pre-populate across all active budget months without duplicates', async () => {
  clearMemoryStudentBudgetStore();
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const uid = 'uid_qa_rec';
  const { result: profile } = await svc.createProfile(uid, 'idem_qa_rec_p', {
    displayName: 'Recurring Student',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
  });
  await svc.recordReceipt(uid, profile.id, 'idem_qa_rec_r', {
    receivedAmountMinor: 2_400_000, // ₹24,000 -> ₹8,000/mo x 3 months
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
    sourceLabel: 'Family',
  });

  const { result: rent } = await svc.createFixedCommitment(uid, profile.id, 'idem_qa_rent', {
    title: 'Room Rent',
    categoryName: 'Housing',
    amountMinor: 275_000,
    currencyCode: 'INR',
    kind: 'recurring',
    dueDate: '2027-01-05',
  });
  await svc.createFixedCommitment(uid, profile.id, 'idem_qa_elec', {
    title: 'Electricity',
    categoryName: 'Utilities',
    amountMinor: 50_000,
    currencyCode: 'INR',
    kind: 'recurring',
    dueDate: '2027-01-10',
  });

  const beforePay = await svc.getStudentReport(uid, profile.id);
  const janB = computePeriodCommitmentBreakdown({
    period: beforePay.periods.find((p) => p.monthKey === '2027-01')!,
    expenses: beforePay.expenses,
    commitments: beforePay.commitments,
  });
  const febB = computePeriodCommitmentBreakdown({
    period: beforePay.periods.find((p) => p.monthKey === '2027-02')!,
    expenses: beforePay.expenses,
    commitments: beforePay.commitments,
  });
  const marB = computePeriodCommitmentBreakdown({
    period: beforePay.periods.find((p) => p.monthKey === '2027-03')!,
    expenses: beforePay.expenses,
    commitments: beforePay.commitments,
  });

  // All 3 months immediately reserve ₹3,250 (₹2,750 rent + ₹500 electricity)
  assert.equal(janB.unpaidCommitmentReserveMinor, 325_000);
  assert.equal(febB.unpaidCommitmentReserveMinor, 325_000);
  assert.equal(marB.unpaidCommitmentReserveMinor, 325_000);
  assert.equal(beforePay.commitments.length, 6);

  // Pay Jan Room Rent -> only Jan reserve drops to ₹500; Feb & Mar remain ₹3,250 with zero duplicate commitments
  await svc.payFixedCommitment(uid, profile.id, rent.id, 'idem_pay_jan_rent', {
    paidDate: '2027-01-05',
  });
  const afterPay = await svc.getStudentReport(uid, profile.id);
  assert.equal(afterPay.commitments.length, 6);
  const janAfter = computePeriodCommitmentBreakdown({
    period: afterPay.periods.find((p) => p.monthKey === '2027-01')!,
    expenses: afterPay.expenses,
    commitments: afterPay.commitments,
  });
  const febAfter = computePeriodCommitmentBreakdown({
    period: afterPay.periods.find((p) => p.monthKey === '2027-02')!,
    expenses: afterPay.expenses,
    commitments: afterPay.commitments,
  });
  const marAfter = computePeriodCommitmentBreakdown({
    period: afterPay.periods.find((p) => p.monthKey === '2027-03')!,
    expenses: afterPay.expenses,
    commitments: afterPay.commitments,
  });
  assert.equal(janAfter.unpaidCommitmentReserveMinor, 50_000);
  assert.equal(febAfter.unpaidCommitmentReserveMinor, 325_000);
  assert.equal(marAfter.unpaidCommitmentReserveMinor, 325_000);

  // Cross-module reconciliation matches across Student Budget, Monthly Allowance & Finance Overview
  const link = await svc.connectAllowanceLink(uid, profile.id);
  const ov = buildSyncedAllowanceOverlay({
    link,
    summary: afterPay.summary,
    currentPeriod: afterPay.periods.find((p) => p.monthKey === '2027-01')!,
    studentExpenses: afterPay.expenses,
    commitments: afterPay.commitments,
    baseLedger: createEmptyLedger('2027-01'),
    baseExpenses: [],
  });
  const unified = buildUnifiedFinanceLedger({
    financeExpenses: [],
    financeIncomes: [],
    studentReports: [{ student: afterPay.summary.student, receipts: afterPay.receipts, expenses: afterPay.expenses }],
  });
  const recon = reconcileCrossModuleLedgers({
    monthKey: '2027-01',
    period: afterPay.periods.find((p) => p.monthKey === '2027-01')!,
    studentExpenses: afterPay.expenses,
    commitments: afterPay.commitments,
    allowanceContext: ov.context,
    allowanceExpenses: ov.effectiveExpenses,
    financeOverviewExpenses: unified.expenses,
  });
  assert.equal(recon.reconciled, true);
  assert.deepEqual(recon.diffs, []);
});

test('Phase 2 QA (Req 4): Exact ₹8,000 / ₹4,750 / ₹3,750 / ₹3,250 / ₹4,750 / pay Rent verification across Student Budget & Monthly Allowance', async () => {
  clearMemoryStudentBudgetStore();
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const uid = 'uid_qa_math';
  const { result: profile } = await svc.createProfile(uid, 'idem_math_p', {
    displayName: 'Math Student',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
  });
  await svc.recordReceipt(uid, profile.id, 'idem_math_r', {
    receivedAmountMinor: 9_920_000,
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
    sourceLabel: 'Family',
    oneTimeItems: [{ categoryName: 'College Fee', description: 'Tuition', amountMinor: 7_520_000 }],
  });
  const link = await svc.connectAllowanceLink(uid, profile.id);
  const { result: rent } = await svc.createFixedCommitment(uid, profile.id, 'idem_math_rent', {
    title: 'Room Rent',
    categoryName: 'Housing',
    amountMinor: 275_000,
    currencyCode: 'INR',
    kind: 'recurring',
    dueDate: '2027-01-05',
  });
  await svc.createFixedCommitment(uid, profile.id, 'idem_math_elec', {
    title: 'Electricity',
    categoryName: 'Utilities',
    amountMinor: 50_000,
    currencyCode: 'INR',
    kind: 'recurring',
    dueDate: '2027-01-10',
  });

  const checkFlexible = async (expectedFlexible: number, expectedReserve: number) => {
    const rep = await svc.getStudentReport(uid, profile.id);
    const jan = rep.periods.find((p) => p.monthKey === '2027-01')!;
    const bd = computePeriodCommitmentBreakdown({
      period: jan,
      expenses: rep.expenses,
      commitments: rep.commitments,
    });
    const ov = buildSyncedAllowanceOverlay({
      link,
      summary: rep.summary,
      currentPeriod: jan,
      studentExpenses: rep.expenses,
      commitments: rep.commitments,
      baseLedger: createEmptyLedger('2027-01'),
      baseExpenses: [],
    });
    const dash = buildSmartAllowanceDashboard({
      ledger: ov.effectiveLedger,
      expenses: ov.effectiveExpenses,
      now: new Date('2027-01-15T12:00:00Z'),
    });
    assert.equal(bd.flexibleSpendingAvailableMinor, expectedFlexible);
    assert.equal(ov.context!.flexibleSpendingAvailableMinor, expectedFlexible);
    assert.equal(bd.unpaidCommitmentReserveMinor, expectedReserve);
    assert.equal(dash.spendableMonthlyPaise, expectedFlexible);
  };

  // Base ₹8,000 - ₹2,750 - ₹500 = ₹4,750
  await checkFlexible(475_000, 325_000);

  // +₹1,000 variable expense -> ₹3,750
  const { result: varExpRes } = await svc.recordExpense(uid, profile.id, '2027-01', 'idem_math_v1', {
    date: '2027-01-11',
    amountMinorUnits: 100_000,
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'Variable 1000',
  });
  await checkFlexible(375_000, 325_000);

  // Edit to ₹1,500 -> ₹3,250
  await svc.updateExpense(uid, profile.id, varExpRes.expense.id, { amountMinorUnits: 150_000 });
  await checkFlexible(325_000, 325_000);

  // Reverse/Delete -> returns to ₹4,750
  await svc.reverseExpense(uid, profile.id, varExpRes.expense.id, 'Reverted');
  await checkFlexible(475_000, 325_000);

  // Pay Room Rent -> ₹2,750 becomes actual expense, reserve drops to ₹500, flexible remains ₹4,750
  await svc.payFixedCommitment(uid, profile.id, rent.id, 'idem_math_pay_rent', {
    paidDate: '2027-01-05',
  });
  await checkFlexible(475_000, 50_000);
});

test('Recurring commitment delete supports single-month removal vs stopping series while preserving paid history', async () => {
  clearMemoryStudentBudgetStore();
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const uid = 'uid_qa_rec_del';
  const { result: profile } = await svc.createProfile(uid, 'idem_rd_p', {
    displayName: 'Recurring Delete Student',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
    planningDurationMonths: 3,
    budgetMode: 'monthly_allocation',
  });
  await svc.recordReceipt(uid, profile.id, 'idem_rd_r', {
    receivedDate: '2027-01-01',
    receivedAmountMinor: 2_400_000,
    currencyCode: 'INR',
    coverageMonths: 3,
    coverageStartMonth: '2027-01',
    allocationMode: 'equal',
  });
  const { result: rentJan } = await svc.createFixedCommitment(uid, profile.id, 'idem_rd_c1', {
    title: 'Room Rent',
    categoryName: 'Housing',
    amountMinor: 275_000,
    currencyCode: 'INR',
    kind: 'recurring',
    dueDate: '2027-01-05',
  });
  const { result: wifiJan } = await svc.createFixedCommitment(uid, profile.id, 'idem_rd_c2', {
    title: 'Wi-Fi',
    categoryName: 'Utilities',
    amountMinor: 50_000,
    currencyCode: 'INR',
    kind: 'recurring',
    dueDate: '2027-01-10',
  });

  // 1. Single-month delete of Wi-Fi in Jan leaves Feb & Mar Wi-Fi intact
  const singleRes = await svc.deleteFixedCommitment(uid, profile.id, wifiJan.id, 'single');
  assert.equal(singleRes.deletedCount, 1);
  let rep = await svc.getStudentReport(uid, profile.id);
  const wifiRemaining = rep.commitments.filter((c) => c.title === 'Wi-Fi');
  assert.deepEqual(
    wifiRemaining.map((c) => c.dueDate.slice(0, 7)).sort(),
    ['2027-02', '2027-03']
  );

  // 2. Pay Jan Room Rent, then stop Room Rent series from Feb -> Jan paid stays, Feb & Mar unpaid removed
  await svc.payFixedCommitment(uid, profile.id, rentJan.id, 'idem_rd_pay', {
    paidDate: '2027-01-05',
  });
  rep = await svc.getStudentReport(uid, profile.id);
  const rentFeb = rep.commitments.find((c) => c.title === 'Room Rent' && c.dueDate.slice(0, 7) === '2027-02')!;
  const seriesRes = await svc.deleteFixedCommitment(uid, profile.id, rentFeb.id, 'series');
  assert.equal(seriesRes.deletedCount, 2);

  rep = await svc.getStudentReport(uid, profile.id);
  const rentAfter = rep.commitments.filter((c) => c.title === 'Room Rent');
  assert.equal(rentAfter.length, 1);
  assert.equal(rentAfter[0].dueDate.slice(0, 7), '2027-01');
  assert.equal(rentAfter[0].status, 'paid');
});

test('reconcileCrossModuleLedgers catches independent Finance Overview divergences', async () => {
  clearMemoryStudentBudgetStore();
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const uid = 'uid_qa_recon_diff';
  const { result: profile } = await svc.createProfile(uid, 'idem_rcd_p', {
    displayName: 'Recon Diff Student',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
    planningDurationMonths: 1,
    budgetMode: 'monthly_allocation',
  });
  await svc.recordReceipt(uid, profile.id, 'idem_rcd_r', {
    receivedDate: '2027-01-01',
    receivedAmountMinor: 800_000,
    currencyCode: 'INR',
    coverageMonths: 1,
    coverageStartMonth: '2027-01',
    allocationMode: 'equal',
  });
  const link = await svc.connectAllowanceLink(uid, profile.id);
  const rep = await svc.getStudentReport(uid, profile.id);
  const period = rep.periods.find((p) => p.monthKey === '2027-01')!;
  const ov = buildSyncedAllowanceOverlay({
    link,
    summary: rep.summary,
    currentPeriod: period,
    studentExpenses: rep.expenses,
    commitments: rep.commitments,
    baseLedger: createEmptyLedger('2027-01'),
    baseExpenses: [],
  });

  // Deliberately pass a diverging Finance Overview snapshot
  const recon = reconcileCrossModuleLedgers({
    monthKey: '2027-01',
    period,
    studentExpenses: rep.expenses,
    commitments: rep.commitments,
    allowanceContext: ov.context,
    allowanceExpenses: ov.effectiveExpenses,
    financeOverviewExpenses: [],
    financeOverviewSummary: {
      monthlyBudgetLimitPaise: 500_000,
      reservedBillsPaise: 100_000,
    },
  });
  assert.equal(recon.reconciled, false);
  assert.ok(recon.diffs.some((d) => d.metric === 'Original Monthly Base' && d.financeOverviewValue === 500_000));
  assert.ok(recon.diffs.some((d) => d.metric === 'Unpaid Reserves' && d.financeOverviewValue === 100_000));
});
