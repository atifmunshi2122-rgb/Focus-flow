import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { StudentBudgetService } from '../server/services/studentBudgetService.ts';
import { StudentBudgetRepository } from '../server/repositories/studentBudgetRepository.ts';
import {
  computeStudentAlerts,
  computeStudentForecast,
  computeStudentPlanningMetrics,
  evaluateBudgetThreshold,
} from '../src/lib/studentBudgetEngine.ts';
import {
  flushAllowanceSyncQueueDetailed,
  loadAllowanceSyncQueue,
  runIntegrationConsistencyCheck,
} from '../src/lib/studentBudgetAllowanceAdapter.ts';

function makeStoragePolyfill() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
}

test('SB Repair (1): Moving expense between months atomically updates source and destination periods', async () => {
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const uid = 'u_sb_rep_1';
  const stu = (await svc.createProfile(uid, 'rep_stu_1', {
    displayName: 'Repair Student 1',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
  })).result;

  await svc.recordReceipt(uid, stu.id, 'rec_1', {
    receivedAmountMinor: 300_000,
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
    sourceLabel: 'Parents',
  });

  const exp = (await svc.recordExpense(uid, stu.id, '2027-01', 'exp_move_1', {
    amountMinorUnits: 40_000,
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'Groceries',
    date: '2027-01-15',
  })).result.expense;

  // Move expense to 2027-02 via date edit
  const moved = await svc.updateExpense(uid, stu.id, exp.id, {
    date: '2027-02-02',
  });
  assert.equal(moved.periodId, '2027-02');

  const jan = await svc.getPeriodDetails(uid, stu.id, '2027-01');
  const feb = await svc.getPeriodDetails(uid, stu.id, '2027-02');
  assert.equal(jan.period?.expensesTotalMinor, 0);
  assert.equal(feb.period?.expensesTotalMinor, 40_000);
});

test('SB Repair (2): Emergency Reserve protects updateExpense (increase), payFixedCommitment, and returns structured shortfall', async () => {
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const uid = 'u_sb_rep_2';
  const stu = (await svc.createProfile(uid, 'rep_stu_2', {
    displayName: 'Reserve Student',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
  })).result;

  await svc.recordReceipt(uid, stu.id, 'rec_r1', {
    receivedAmountMinor: 100_000,
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 1,
    allocationMode: 'equal',
  });
  await svc.setEmergencyReserve(uid, stu.id, 50_000); // ₹500 reserve

  const exp = (await svc.recordExpense(uid, stu.id, '2027-01', 'exp_r1', {
    amountMinorUnits: 30_000,
    currencyCode: 'INR',
    categoryName: 'Books',
    description: 'Textbooks',
    date: '2027-01-05',
  })).result.expense;

  // Increasing expense from 30k to 60k leaves 40k (< 50k reserve) -> blocked with shortfall details
  await assert.rejects(
    () => svc.updateExpense(uid, stu.id, exp.id, { amountMinorUnits: 60_000 }),
    (err: any) => err.code === 'EMERGENCY_RESERVE_CONFIRMATION_REQUIRED' && err.details?.shortfallMinor === 10_000
  );

  // Confirming reserve override succeeds
  const increased = await svc.updateExpense(uid, stu.id, exp.id, {
    amountMinorUnits: 60_000,
    useEmergencyReserve: true,
  });
  assert.equal(increased.amountMinorUnits, 60_000);

  // payFixedCommitment also enforces reserve
  const cmt = (await svc.createFixedCommitment(uid, stu.id, 'cmt_r1', {
    title: 'Lab Fee',
    categoryName: 'College',
    amountMinor: 10_000,
    currencyCode: 'INR',
    kind: 'one_time',
    dueDate: '2027-01-10',
  })).result;
  await assert.rejects(
    () => svc.payFixedCommitment(uid, stu.id, cmt.id, 'pay_cmt_1', { paidDate: '2027-01-10' }),
    (err: any) => err.code === 'EMERGENCY_RESERVE_CONFIRMATION_REQUIRED'
  );
  const paidRes = (await svc.payFixedCommitment(uid, stu.id, cmt.id, 'pay_cmt_2', {
    paidDate: '2027-01-10',
    useEmergencyReserve: true,
  })).result;
  assert.equal(paidRes.commitment.status, 'paid');
});

test('SB Repair (3): Archived Student Profile blocks all mutations while preserving read-only access and restore', async () => {
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const uid = 'u_sb_rep_3';
  const stu = (await svc.createProfile(uid, 'rep_stu_3', {
    displayName: 'Archived Student',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
  })).result;

  await svc.recordReceipt(uid, stu.id, 'rec_a1', {
    receivedAmountMinor: 100_000,
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 2,
    allocationMode: 'equal',
  });
  const exp = (await svc.recordExpense(uid, stu.id, '2027-01', 'exp_a1', {
    amountMinorUnits: 10_000,
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'Lunch',
    date: '2027-01-02',
  })).result.expense;

  await svc.archiveProfile(uid, stu.id);

  // All mutations rejected
  await assert.rejects(() => svc.updateProfile(uid, stu.id, { displayName: 'Hack' }), (e: any) => e.code === 'PROFILE_ARCHIVED');
  await assert.rejects(() => svc.updateExpense(uid, stu.id, exp.id, { amountMinorUnits: 20_000 }), (e: any) => e.code === 'PROFILE_ARCHIVED');
  await assert.rejects(() => svc.reverseExpense(uid, stu.id, exp.id, 'test'), (e: any) => e.code === 'PROFILE_ARCHIVED');
  await assert.rejects(() => svc.setEmergencyReserve(uid, stu.id, 10_000), (e: any) => e.code === 'PROFILE_ARCHIVED');
  await assert.rejects(() => svc.closePeriod(uid, stu.id, '2027-01', true), (e: any) => e.code === 'PROFILE_ARCHIVED');

  // Read-only report still works
  const report = await svc.getStudentReport(uid, stu.id);
  assert.equal(report.summary.student.status, 'archived');

  // Restore re-enables mutations
  const restored = await svc.restoreProfile(uid, stu.id);
  assert.equal(restored.status, 'active');
  const updated = await svc.updateProfile(uid, stu.id, { displayName: 'Restored Name' });
  assert.equal(updated.displayName, 'Restored Name');
});

test('SB Repair (4): Sync profile isolation, stale revision rejection, and consistency conflict detection', async () => {
  (globalThis as any).localStorage = makeStoragePolyfill();

  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const uid = 'u_sb_rep_4';
  const stuA = (await svc.createProfile(uid, 'rep_stu_a', { displayName: 'A', currencyCode: 'INR', timezone: 'Asia/Kolkata' })).result;
  const stuB = (await svc.createProfile(uid, 'rep_stu_b', { displayName: 'B', currencyCode: 'INR', timezone: 'Asia/Kolkata' })).result;

  await svc.connectAllowanceLink(uid, stuA.id);

  // Sync rev 1 -> succeeds
  const s1 = (await svc.syncAllowanceExpense(uid, 'sync_r1', {
    externalExpenseId: 'ma_1',
    action: 'upsert',
    expectedStudentId: stuA.id,
    revision: 1,
    date: '2027-01-05',
    amountMinorUnits: 15_000,
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'Dinner',
  })).result;
  assert.equal(s1.synced, true);

  // Sync rev 2 with updated amount -> succeeds (not ignored!)
  const s2 = (await svc.syncAllowanceExpense(uid, 'sync_r2', {
    externalExpenseId: 'ma_1',
    action: 'upsert',
    expectedStudentId: stuA.id,
    revision: 2,
    date: '2027-01-05',
    amountMinorUnits: 25_000,
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'Dinner Updated',
  })).result;
  assert.equal(s2.synced, true);

  // Stale rev 1 after rev 2 -> rejected with 409 STALE_SYNC_REVISION
  await assert.rejects(
    () =>
      svc.syncAllowanceExpense(uid, 'sync_stale_r1', {
        externalExpenseId: 'ma_1',
        action: 'upsert',
        expectedStudentId: stuA.id,
        revision: 1,
        date: '2027-01-05',
        amountMinorUnits: 10_000,
        currencyCode: 'INR',
      }),
    (e: any) => e.code === 'STALE_SYNC_REVISION'
  );

  // Switch link to Student B -> queued op for Student A is rejected on server AND quarantined on client
  await svc.connectAllowanceLink(uid, stuB.id);
  await assert.rejects(
    () =>
      svc.syncAllowanceExpense(uid, 'sync_wrong_stu', {
        externalExpenseId: 'ma_2',
        action: 'upsert',
        expectedStudentId: stuA.id,
        revision: 1,
        date: '2027-01-05',
        amountMinorUnits: 10_000,
        currencyCode: 'INR',
      }),
    (e: any) => e.code === 'STUDENT_PROFILE_MISMATCH'
  );

  localStorage.setItem(
    `ff_sb_ma_sync_queue_v2:${uid}`,
    JSON.stringify([
      {
        idempotencyKey: 'q_stu_a',
        ownerUid: uid,
        studentId: stuA.id,
        externalExpenseId: 'ma_queued_a',
        action: 'upsert',
        amountMinorUnits: 5000,
        currencyCode: 'INR',
      },
    ])
  );
  const flushRes = await flushAllowanceSyncQueueDetailed(uid, stuB.id);
  assert.equal(flushRes.flushed, 0);
  assert.equal(flushRes.quarantined, 1);
  assert.equal(loadAllowanceSyncQueue(uid)[0]?.quarantinedReason, 'STUDENT_PROFILE_MISMATCH');

  // Consistency check detects conflicting values on matching externalSourceId
  const reportA = await svc.getStudentReport(uid, stuA.id);
  const consistency = runIntegrationConsistencyCheck({
    link: {
      ownerUid: uid,
      studentId: stuA.id,
      studentName: 'A',
      currencyCode: 'INR',
      connected: true,
      connectedAt: '2027-01-01T00:00:00Z',
    },
    summary: reportA.summary,
    studentExpenses: reportA.expenses,
    maExpenses: [
      {
        id: 'ma_1',
        userId: uid,
        categoryId: 'c1',
        categoryName: 'Food',
        amountPaise: 99_999, // differs from 25_000 in Student Budget!
        date: '2027-01-05',
        type: 'variable',
        description: 'Dinner',
        paymentMethod: 'upi_bank',
        billId: null,
        notes: '',
        createdAt: '2027-01-05T00:00:00Z',
      },
    ],
  });
  assert.equal(consistency.healthy, false);
  assert.equal(consistency.conflictingCount, 1);
});

test('SB Repair (5): Threshold boundaries (80%, 100%, >100%), overall forecast burn, and expired plan metrics', () => {
  assert.equal(evaluateBudgetThreshold(100_000, 79_999).level, 'ok');
  assert.equal(evaluateBudgetThreshold(100_000, 80_000).level, 'warning_80');
  assert.equal(evaluateBudgetThreshold(100_000, 99_900).level, 'warning_80');
  assert.equal(evaluateBudgetThreshold(100_000, 99_900).usagePercent, 99);
  assert.equal(evaluateBudgetThreshold(100_000, 100_000).level, 'budget_100');
  assert.equal(evaluateBudgetThreshold(100_000, 100_000).usagePercent, 100);
  assert.equal(evaluateBudgetThreshold(100_000, 100_001).level, 'overspent_100');

  const alerts100 = computeStudentAlerts({
    summary: {
      student: { id: 's1', currencyCode: 'INR' } as any,
      activePlan: null,
      currentMonthKey: '2027-01',
      currentPeriod: null,
      totalReceivedMinor: 100_000,
      totalOneTimeExpensesMinor: 0,
      totalRegularExpensesMinor: 100_000,
      totalRemainingMoneyMinor: 0,
      emergencyReserveMinor: 0,
      spendableAfterReserveMinor: 0,
      currentMonthFundedMinor: 100_000,
      currentMonthCarryForwardMinor: 0,
      currentMonthSpendableMinor: 100_000,
      currentMonthExpensesMinor: 100_000,
      currentMonthUnspentMinor: 0,
      nextMonthProjectedBudgetMinor: 0,
      protectedFutureFundsMinor: 0,
      unallocatedReceiptBalanceMinor: 0,
      savingsBalanceMinor: 0,
      expectedNextReceiptDate: null,
      expectedNextReceiptAmountMinor: 0,
      reconciliationDiffMinor: 0,
    },
    recurringRules: [],
    todayDate: '2027-01-15',
  });
  assert.equal(alerts100.some((a) => a.kind === 'budget_100'), true);
  assert.equal(alerts100.some((a) => a.kind === 'budget_80'), false);
  assert.equal(alerts100.some((a) => a.kind === 'overspent'), false);

  // Expired planning period -> 0 remaining days & 0 daily/monthly recommendation
  const expiredMetrics = computeStudentPlanningMetrics({
    summary: {
      student: {
        id: 's1',
        currencyCode: 'INR',
        budgetMode: 'full_balance',
        planningStartMonth: '2026-10',
        planningDurationMonths: 3,
      } as any,
      activePlan: null,
      currentMonthKey: '2027-01',
      currentPeriod: null,
      totalReceivedMinor: 100_000,
      totalOneTimeExpensesMinor: 0,
      totalRegularExpensesMinor: 50_000,
      totalRemainingMoneyMinor: 50_000,
      emergencyReserveMinor: 0,
      spendableAfterReserveMinor: 50_000,
      currentMonthFundedMinor: 0,
      currentMonthCarryForwardMinor: 0,
      currentMonthSpendableMinor: 0,
      currentMonthExpensesMinor: 0,
      currentMonthUnspentMinor: 0,
      nextMonthProjectedBudgetMinor: 0,
      protectedFutureFundsMinor: 0,
      unallocatedReceiptBalanceMinor: 0,
      savingsBalanceMinor: 0,
      expectedNextReceiptDate: null,
      expectedNextReceiptAmountMinor: 0,
      reconciliationDiffMinor: 0,
    },
    periods: [],
    commitments: [],
    todayDate: '2027-01-15',
  });
  assert.equal(expiredMetrics.planStatus, 'expired');
  assert.equal(expiredMetrics.remainingDaysInPlan, 0);
  assert.equal(expiredMetrics.recommendedDailyMinor, 0);
  assert.equal(expiredMetrics.recommendedMonthlyMinor, 0);

  // Forecast includes fixed + recurring obligations alongside variable spend
  const forecast = computeStudentForecast({
    summary: {
      student: { id: 's1' } as any,
      currentMonthKey: '2027-01',
      spendableAfterReserveMinor: 300_000,
      currentMonthUnspentMinor: 100_000,
    } as any,
    periods: [{ monthKey: '2027-01', status: 'active' } as any],
    expenses: [
      { id: 'e1', periodId: '2027-01', date: '2027-01-01', amountMinorUnits: 30_000, expenseKind: 'variable', reversedAt: null } as any,
      { id: 'e2', periodId: '2027-01', date: '2027-01-10', amountMinorUnits: 60_000, expenseKind: 'fixed_commitment', reversedAt: null } as any,
    ],
    todayDate: '2027-01-15',
  });
  assert.equal(forecast.confidence, 'medium');
  assert.equal(forecast.averageDailySpendingMinor, 4000); // 2000 variable + 2000 fixed amortized
});

test('SB Repair (6): Single active plan invariant on updatePlan, concurrent reserve race protection, savings reserve guard, and receipt/one-time no-double-count', async () => {
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const uid = 'u_sb_rep_6';
  const stu = (await svc.createProfile(uid, 'rep_stu_6', {
    displayName: 'Deep Audit Student',
    currencyCode: 'INR',
    timezone: 'Asia/Kolkata',
  })).result;

  // 1. Multiple active plan prevention across createFundingPlan & updatePlan
  const p1 = (await svc.createPlan(uid, stu.id, 'pln_1', {
    cadence: 'monthly',
    coverageMonths: 3,
    plannedMonthlyAmountMinor: 100_000,
    currencyCode: 'INR',
    effectiveFromMonth: '2027-01',
    allocationMode: 'equal',
  })).result;
  const p2 = (await svc.createPlan(uid, stu.id, 'pln_2', {
    cadence: 'quarterly',
    coverageMonths: 3,
    plannedMonthlyAmountMinor: 150_000,
    currencyCode: 'INR',
    effectiveFromMonth: '2027-01',
    allocationMode: 'equal',
  })).result;
  assert.equal(p2.status, 'active');

  // Re-activating p1 must atomically archive p2 (never 2 active plans)
  await svc.updatePlan(uid, stu.id, p1.id, { status: 'active' });
  const allPlans = await svc.listPlans(uid, stu.id);
  const activePlans = allPlans.filter((p) => p.status === 'active');
  assert.equal(activePlans.length, 1);
  assert.equal(activePlans[0].id, p1.id);

  // 2. Receipt + one-time expense accounting (₹10k receipt w/ ₹5k one-time -> ₹5k spendable, no double count)
  const rcpt = (await svc.recordReceipt(uid, stu.id, 'rcpt_6', {
    receivedAmountMinor: 1_000_000, // ₹10,000
    oneTimeExpensesMinor: 500_000, // ₹5,000 one-time
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 1,
    allocationMode: 'equal',
    sourceLabel: 'Parents',
  })).result;
  const sumAfterRcpt = await svc.getProfileSummary(uid, stu.id);
  assert.equal(sumAfterRcpt.totalReceivedMinor, 1_000_000);
  assert.equal(sumAfterRcpt.totalOneTimeExpensesMinor, 500_000);
  assert.equal(sumAfterRcpt.totalRemainingMoneyMinor, 500_000); // ₹5,000 available

  // 3. Concurrent reserve protection: ₹5,000 available, ₹3,000 reserve; Op A = ₹1,500, Op B = ₹1,000 -> only ONE can pass
  await svc.setEmergencyReserve(uid, stu.id, 300_000); // ₹3,000 reserve
  const [resA, resB] = await Promise.allSettled([
    svc.recordExpense(uid, stu.id, '2027-01', 'conc_a', {
      amountMinorUnits: 150_000,
      currencyCode: 'INR',
      categoryName: 'Food',
      description: 'Op A',
      date: '2027-01-05',
    }),
    svc.recordExpense(uid, stu.id, '2027-01', 'conc_b', {
      amountMinorUnits: 100_000,
      currencyCode: 'INR',
      categoryName: 'Books',
      description: 'Op B',
      date: '2027-01-05',
    }),
  ]);
  const fulfilledCount = [resA, resB].filter((r) => r.status === 'fulfilled').length;
  const rejectedCount = [resA, resB].filter((r) => r.status === 'rejected').length;
  assert.equal(fulfilledCount, 1);
  assert.equal(rejectedCount, 1);

  // 4. Recurring expense confirmation reserve protection
  const recRule = (await svc.createRecurringRule(uid, stu.id, 'rec_rule_blk', {
    title: 'Hostel Wi-Fi',
    categoryName: 'Utilities',
    amountMinor: 200_000,
    currencyCode: 'INR',
    frequency: 'monthly',
    startDate: '2027-01-06',
  })).result;
  await assert.rejects(
    () => svc.confirmRecurringExpense(uid, stu.id, recRule.id, 'rec_conf_blk', { dueDate: '2027-01-06' }),
    (e: any) => e.code === 'EMERGENCY_RESERVE_CONFIRMATION_REQUIRED'
  );

  // 5. Receipt reversal restores period & totals cleanly
  await svc.reverseReceipt(uid, stu.id, rcpt.id, 'Entered in error');
  const sumAfterRev = await svc.getProfileSummary(uid, stu.id);
  assert.equal(sumAfterRev.totalReceivedMinor, 0);
  assert.equal(sumAfterRev.totalOneTimeExpensesMinor, 0);
});
