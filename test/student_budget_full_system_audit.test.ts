import test from 'node:test';
import assert from 'node:assert/strict';
import { StudentBudgetRepository } from '../server/repositories/studentBudgetRepository.ts';
import { StudentBudgetService } from '../server/services/studentBudgetService.ts';
import {
  allocateReceiptToPeriods,
  computePeriodCommitmentBreakdown,
  recomputePeriodsWithAutoCarryForward,
} from '../src/lib/studentBudgetEngine.ts';
import {
  buildSyncedAllowanceOverlay,
  deriveAllowanceConnectionState,
  runIntegrationConsistencyCheck,
} from '../src/lib/studentBudgetAllowanceAdapter.ts';
import { createEmptyLedger } from '../src/lib/monthlyAllowanceEngine.ts';
import type { ExpenseTransaction } from '../src/types/index.ts';

function makeService(): StudentBudgetService {
  return new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
}

test('Scenario A & B: Dynamic funding calculation across different users (₹99,200 and ₹60,000)', () => {
  const userA = allocateReceiptToPeriods({
    receivedAmountMinor: 9_920_000, // ₹99,200
    oneTimeExpensesMinor: 7_520_000, // ₹75,200
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
  });
  assert.equal(userA.availableBudgetMinor, 2_400_000); // ₹24,000
  assert.deepEqual(
    userA.allocations.map((a) => a.amountMinor),
    [800_000, 800_000, 800_000] // ₹8,000/mo
  );

  const userB = allocateReceiptToPeriods({
    receivedAmountMinor: 6_000_000, // ₹60,000
    oneTimeExpensesMinor: 3_000_000, // ₹30,000
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
  });
  assert.equal(userB.availableBudgetMinor, 3_000_000); // ₹30,000
  assert.deepEqual(
    userB.allocations.map((a) => a.amountMinor),
    [1_000_000, 1_000_000, 1_000_000] // ₹10,000/mo
  );
});

test('Scenario C, D & E: Jan expenses leave Feb/Mar base at ₹8,000; commitments reserve & pay without double deduction', async () => {
  const svc = makeService();
  const uid = 'uid_full_audit_cde';
  const { result: profile } = await svc.createProfile(uid, 'idem_prof_cde', {
    displayName: 'Student A',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
    budgetMode: 'monthly_allocation',
    planningDurationMonths: 3,
    planningStartMonth: '2027-01',
  });

  await svc.recordReceipt(uid, profile.id, 'idem_rcpt_cde', {
    receivedAmountMinor: 9_920_000,
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
    sourceLabel: 'Family',
    oneTimeItems: [{ categoryName: 'College Fee', description: 'Tuition', amountMinor: 7_520_000 }],
  });

  const { result: rent } = await svc.createFixedCommitment(uid, profile.id, 'idem_cmt_rent', {
    title: 'Room Rent',
    categoryName: 'Housing',
    amountMinor: 275_000, // ₹2,750
    currencyCode: 'INR',
    kind: 'recurring',
    dueDate: '2027-01-05',
  });

  const { result: elec } = await svc.createFixedCommitment(uid, profile.id, 'idem_cmt_elec', {
    title: 'Electricity',
    categoryName: 'Utilities',
    amountMinor: 50_000, // ₹500
    currencyCode: 'INR',
    kind: 'recurring',
    dueDate: '2027-01-10',
  });

  // Scenario D: ₹8,000 - ₹2,750 - ₹500 = ₹4,750 flexible before any payment
  let report = await svc.getStudentReport(uid, profile.id);
  const janPeriodBefore = report.periods.find((p) => p.monthKey === '2027-01')!;
  const beforeBreakdown = computePeriodCommitmentBreakdown({
    period: janPeriodBefore,
    expenses: report.expenses,
    commitments: report.commitments,
  });
  assert.equal(beforeBreakdown.baseAllocationMinor, 800_000);
  assert.equal(beforeBreakdown.unpaidCommitmentReserveMinor, 325_000); // ₹3,250
  assert.equal(beforeBreakdown.flexibleSpendingAvailableMinor, 475_000); // ₹4,750

  // Scenario E: Pay Room Rent (₹2,750). Reserve releases & expense records once; flexible stays ₹4,750!
  await svc.payFixedCommitment(uid, profile.id, rent.id, 'idem_pay_rent', {
    paidDate: '2027-01-05',
  });
  report = await svc.getStudentReport(uid, profile.id);
  const janPeriodAfterPay = report.periods.find((p) => p.monthKey === '2027-01')!;
  const afterPayBreakdown = computePeriodCommitmentBreakdown({
    period: janPeriodAfterPay,
    expenses: report.expenses,
    commitments: report.commitments,
  });
  assert.equal(afterPayBreakdown.unpaidCommitmentReserveMinor, 50_000); // only ₹500 electricity left
  assert.equal(afterPayBreakdown.paidCommitmentExpensesMinor, 275_000); // ₹2,750 paid once
  assert.equal(afterPayBreakdown.flexibleSpendingAvailableMinor, 475_000); // unchanged ₹4,750
  assert.equal(afterPayBreakdown.remainingBalanceMinor, 525_000); // ₹8,000 - ₹2,750 = ₹5,250

  // Add ₹185,500 minor = ₹1,855 variable spend so total Jan spend = ₹2,750 + ₹1,855 = ₹4,605
  await svc.recordExpense(uid, profile.id, '2027-01', 'idem_var_jan', {
    date: '2027-01-12',
    amountMinorUnits: 185_500,
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'Groceries',
  });
  report = await svc.getStudentReport(uid, profile.id);
  const janFinal = report.periods.find((p) => p.monthKey === '2027-01')!;
  const febFinal = report.periods.find((p) => p.monthKey === '2027-02')!;
  const marFinal = report.periods.find((p) => p.monthKey === '2027-03')!;

  // Scenario C: Jan spent ₹4,605 -> remaining ₹3,395; Feb & Mar base allocations remain ₹8,000
  assert.equal(janFinal.expensesTotalMinor, 460_500);
  assert.equal(janFinal.endingUnspentMinor, 339_500);
  assert.equal(febFinal.fundedAllocationMinor, 800_000);
  assert.equal(marFinal.fundedAllocationMinor, 800_000);

  // Also verify Monthly Allowance overlay reflects ₹8,000 base, unpaid ₹500 reserve (elec), and fixed type for rent!
  const link = await svc.connectAllowanceLink(uid, profile.id);
  const overlay = buildSyncedAllowanceOverlay({
    link,
    summary: report.summary,
    currentPeriod: janFinal,
    studentExpenses: report.expenses,
    commitments: report.commitments,
    planningMetrics: report.planningMetrics,
    fundingSource: 'Family',
    baseLedger: createEmptyLedger('2027-01'),
    baseExpenses: [],
  });
  assert.ok(overlay.context);
  assert.equal(overlay.context.baseMonthlyBudgetMinor, 800_000);
  assert.equal(overlay.context.unpaidCommitmentReserveMinor, elec.amountMinor);
  const rentProjected = overlay.effectiveExpenses.find((e) => e.description.includes('Room Rent'));
  assert.equal(rentProjected?.type, 'fixed');
});

test('Scenario G & H: Carry-forward enabled vs disabled & multi-user isolation', async () => {
  const svc = makeService();
  const { result: pA } = await svc.createProfile('uid_alpha', 'idem_a', {
    displayName: 'Alpha',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
  });
  await svc.createProfile('uid_beta', 'idem_b', {
    displayName: 'Beta',
    currencyCode: 'USD',
    timezone: 'America/New_York',
  });

  await svc.recordReceipt('uid_alpha', pA.id, 'idem_ra', {
    receivedAmountMinor: 1_600_000,
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 2,
    allocationMode: 'equal',
    sourceLabel: 'Family',
  });
  await svc.recordExpense('uid_alpha', pA.id, '2027-01', 'idem_ea', {
    date: '2027-01-10',
    amountMinorUnits: 460_500,
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'Alpha Spend',
  });

  // Close Jan with carryForwardUnspent = false -> Feb carry-forward must be 0
  await svc.closePeriod('uid_alpha', pA.id, '2027-01', false);
  const repNoCarry = await svc.getStudentReport('uid_alpha', pA.id);
  const febNoCarry = repNoCarry.periods.find((p) => p.monthKey === '2027-02')!;
  assert.equal(febNoCarry.beginningCarryForwardMinor, 0);

  // Recompute with carryForwardDisabled = false -> Feb carry-forward is ₹3,395
  const withCarry = recomputePeriodsWithAutoCarryForward(
    repNoCarry.periods.map((p) => ({ ...p, carryForwardDisabled: false }))
  );
  assert.equal(withCarry[1].beginningCarryForwardMinor, 339_500);

  // User Beta remains completely isolated
  const betaProfiles = await svc.listProfilesWithSummaries('uid_beta');
  assert.equal(betaProfiles.length, 1);
  assert.equal(betaProfiles[0].totalReceivedMinor, 0);
  await assert.rejects(() => svc.getStudentReport('uid_beta', pA.id), /not found|404/i);
});

test('Scenario J: Integration consistency distinguishes synced vs pending MA transactions', async () => {
  const svc = makeService();
  const uid = 'uid_sync_j';
  const { result: profile } = await svc.createProfile(uid, 'idem_pj', {
    displayName: 'Sync Student',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
  });
  const link = await svc.connectAllowanceLink(uid, profile.id);
  const report = await svc.getStudentReport(uid, profile.id);

  const fiveMaExpenses: ExpenseTransaction[] = [1, 2, 3, 4, 5].map((i) => ({
    id: `ma_${i}`,
    userId: uid,
    billId: null,
    type: 'variable',
    categoryId: 'cat_food',
    categoryName: 'Food',
    amountPaise: 10_000,
    date: '2027-01-05',
    description: `MA Item ${i}`,
    paymentMethod: 'upi_bank',
    notes: '',
    createdAt: '2027-01-05T00:00:00.000Z',
  }));

  const consistencyBefore = runIntegrationConsistencyCheck({
    link,
    summary: report.summary,
    studentExpenses: report.expenses,
    maExpenses: fiveMaExpenses,
    pendingQueueCount: 5,
  });
  assert.equal(consistencyBefore.healthy, false);
  assert.equal(consistencyBefore.syncedCount, 0);
  assert.equal(consistencyBefore.maActiveCount, 5);
  assert.equal(consistencyBefore.missingInStudentBudgetCount, 5);

  const statusBefore = deriveAllowanceConnectionState({
    link,
    pendingCount: 5,
    consistency: consistencyBefore,
  });
  assert.equal(statusBefore.state, 'sync_pending');

  // Sync all 5 expenses idempotently
  for (const ma of fiveMaExpenses) {
    await svc.syncAllowanceExpense(uid, `idem_sync_${ma.id}`, {
      externalExpenseId: ma.id,
      action: 'upsert',
      expectedStudentId: profile.id,
      date: ma.date,
      amountMinorUnits: ma.amountPaise,
      currencyCode: 'INR',
      categoryName: ma.categoryName,
      description: ma.description,
    });
  }
  const afterReport = await svc.getStudentReport(uid, profile.id);
  const consistencyAfter = runIntegrationConsistencyCheck({
    link,
    summary: afterReport.summary,
    studentExpenses: afterReport.expenses,
    maExpenses: fiveMaExpenses,
    pendingQueueCount: 0,
  });
  assert.equal(consistencyAfter.healthy, true);
  assert.equal(consistencyAfter.syncedCount, 5);
  assert.equal(consistencyAfter.maActiveCount, 5);
  assert.equal(consistencyAfter.missingInStudentBudgetCount, 0);
});
