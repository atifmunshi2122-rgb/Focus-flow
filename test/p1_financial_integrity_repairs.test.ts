import test from 'node:test';
import assert from 'node:assert/strict';
import { StudentBudgetService } from '../server/services/studentBudgetService.ts';
import {
  StudentBudgetRepository,
  clearMemoryStudentBudgetStore,
} from '../server/repositories/studentBudgetRepository.ts';
import { computePeriodSpendable, computeStudentPlanningMetrics } from '../src/lib/studentBudgetEngine.ts';
import {
  buildSyncedAllowanceOverlay,
  flushAllowanceSyncQueue,
  getLocalAllowanceLinkCurrency,
  isLocalAllowanceLinkFlagSet,
  loadAllowanceSyncQueue,
  setLocalAllowanceLinkFlag,
} from '../src/lib/studentBudgetAllowanceAdapter.ts';
import { dbService } from '../server/db.ts';

function ensureLocalStorageMock() {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
  return store;
}

test('P1 Fix 1 & 4: Student Personal Savings YES credits Monthly Allowance and both YES/NO reconcile to 0 diff', async () => {
  clearMemoryStudentBudgetStore();
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const ownerUid = 'u_sav_rec_1';

  const student = (
    await svc.createProfile(ownerUid, 'id_p1', {
      displayName: 'Savings Student',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
    })
  ).result;
  await svc.recordReceipt(ownerUid, student.id, 'id_rcpt1', {
    receivedAmountMinor: 1200_00,
    oneTimeExpensesMinor: 0,
    currencyCode: 'INR',
    coverageMonths: 2,
    coverageStartMonth: '2027-01',
    allocationMode: 'equal',
    receivedDate: '2027-01-01',
    sourceLabel: 'Family',
    note: 'Initial',
  });

  // Deposit ₹200 (20,000 minor) from 2027-01
  await svc.recordSavingsMovement(ownerUid, student.id, 'id_dep1', {
    periodId: '2027-01',
    type: 'deposit',
    amountMinorUnits: 200_00,
    date: '2027-01-05',
    note: 'Save 200',
  });
  let report = await svc.getStudentReport(ownerUid, student.id);
  assert.equal(report.summary.savingsBalanceMinor, 200_00);
  assert.equal(report.summary.reconciliationDiffMinor, 0);
  const spendableBefore = computePeriodSpendable(report.periods.find((p) => p.monthKey === '2027-01')!);
  assert.equal(spendableBefore, 600_00);

  // Withdraw ₹100 WITH creditToMonthlyAllowance: true -> spendable increases by ₹100 to ₹700 and diff === 0
  await svc.recordSavingsMovement(ownerUid, student.id, 'id_wdr_yes', {
    periodId: '2027-01',
    type: 'withdrawal',
    creditToMonthlyAllowance: true,
    amountMinorUnits: 100_00,
    date: '2027-01-06',
    note: 'YES [Added to Monthly Allowance]',
  });
  report = await svc.getStudentReport(ownerUid, student.id);
  assert.equal(report.summary.savingsBalanceMinor, 100_00);
  assert.equal(report.summary.reconciliationDiffMinor, 0);
  const spendableAfterYes = computePeriodSpendable(report.periods.find((p) => p.monthKey === '2027-01')!);
  assert.equal(spendableAfterYes, 700_00);

  // Withdraw ₹50 WITHOUT creditToMonthlyAllowance -> spendable remains ₹700 and diff === 0
  await svc.recordSavingsMovement(ownerUid, student.id, 'id_wdr_no', {
    periodId: null,
    type: 'withdrawal',
    creditToMonthlyAllowance: false,
    amountMinorUnits: 50_00,
    date: '2027-01-07',
    note: 'NO [Withdrawn without adding]',
  });
  report = await svc.getStudentReport(ownerUid, student.id);
  assert.equal(report.summary.savingsBalanceMinor, 50_00);
  assert.equal(report.summary.reconciliationDiffMinor, 0);
  const spendableAfterNo = computePeriodSpendable(report.periods.find((p) => p.monthKey === '2027-01')!);
  assert.equal(spendableAfterNo, 700_00);
});

test('P1 Fix 2: Offline allowance sync queue is UID-isolated and refuses flush when unlinked', async () => {
  ensureLocalStorageMock();
  setLocalAllowanceLinkFlag(true, 'INR', 'user_a', 'stu_a');
  localStorage.setItem(
    'ff_sb_ma_sync_queue_v2:user_a',
    JSON.stringify([
      {
        idempotencyKey: 'k_a_1',
        ownerUid: 'user_a',
        studentId: 'stu_a',
        externalExpenseId: 'exp_1',
        action: 'upsert',
        amountMinorUnits: 1000,
        currencyCode: 'INR',
      },
    ])
  );
  assert.equal(loadAllowanceSyncQueue('user_a').length, 1);
  assert.equal(loadAllowanceSyncQueue('user_b').length, 0);

  // Unlinked user (expectedStudentId = null) must not flush or drop queue
  const flushed = await flushAllowanceSyncQueue('user_a', null);
  assert.equal(flushed, 0);
  assert.equal(loadAllowanceSyncQueue('user_a').length, 1);
});

test('P1 Fix 3 & P2 Fix 8: Couple Vault blocks contribution reversal after withdrawal and blocks archiving with pending withdrawal', () => {
  const ts = Date.now();
  const uidA = `u_rev_a_${ts}`;
  const uidB = `u_rev_b_${ts}`;
  const vault = dbService.createJointVault(
    { name: 'Reversal Guard Vault', targetPaise: 200_000, monthlyTargetPaise: 20_000, currency: 'INR' },
    { id: uidA, name: 'A' }
  );
  const inv = dbService.createVaultInvitation(vault.id, { id: uidA, name: 'A' });
  dbService.acceptVaultInvitation(inv.inviteCode, { id: uidB, name: 'B' });
  const contrib = dbService.addVaultContribution(vault.id, { id: uidA, name: 'A' }, {
    amountPaise: 100_000,
    description: 'Deposit 1000',
  });

  // Partner A requests ₹800 withdrawal -> pending
  const { request: wReq } = dbService.createVaultWithdrawalRequest(vault.id, { id: uidA, name: 'A' }, {
    amountPaise: 80_000,
    reason: 'Trip',
  });

  // Archiving while pending exists must fail with 409
  assert.throws(
    () => dbService.archiveVault(vault.id, uidA),
    /pending withdrawal requests exist/i
  );

  // Reversing contribution while pending/approved withdrawal relies on it must fail
  assert.throws(
    () => dbService.reverseVaultContribution(vault.id, contrib.id, uidA, 'Test'),
    /withdrawn or reserved/i
  );

  // Approve withdrawal -> still cannot reverse contribution
  dbService.approveVaultWithdrawalRequest(vault.id, wReq.id, { id: uidB, name: 'B' });
  assert.throws(
    () => dbService.reverseVaultContribution(vault.id, contrib.id, uidA, 'Test'),
    /withdrawn or reserved/i
  );

  // Now no pending requests remain -> archive succeeds
  const archived = dbService.archiveVault(vault.id, uidA);
  assert.equal(archived.status, 'archived');
});

test('P2 Fix 5, 6 & 7: Full Balance overlay, shortened plan duration metrics, and recurring commitment auto-scheduling', async () => {
  clearMemoryStudentBudgetStore();
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const ownerUid = 'u_p2_fixes';

  const student = (
    await svc.createProfile(ownerUid, 'id_p2_prof', {
      displayName: 'Full Balance Student',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
      budgetMode: 'full_balance',
    })
  ).result;
  await svc.recordReceipt(ownerUid, student.id, 'id_p2_rcpt', {
    receivedAmountMinor: 6000_00,
    oneTimeExpensesMinor: 0,
    currencyCode: 'INR',
    coverageMonths: 6,
    coverageStartMonth: '2027-01',
    allocationMode: 'equal',
    receivedDate: '2027-01-01',
    sourceLabel: 'Parents',
    note: '6m plan',
  });

  // Shorten from 6 months to 3 months
  await svc.reallocatePlanDuration(ownerUid, student.id, { coverageMonths: 3, startMonth: '2027-01' });
  const report = await svc.getStudentReport(ownerUid, student.id);
  const metrics = computeStudentPlanningMetrics({
    summary: report.summary,
    periods: report.periods,
    commitments: report.commitments,
    todayDate: '2027-01-01',
  });
  assert.equal(metrics.planningDurationMonths, 3);
  assert.equal(metrics.planningEndDate, '2027-03-31');
  assert.equal(metrics.recommendedMonthlyMinor, 2000_00);

  // Full Balance overlay uses recommendedMonthlyMinor (2000_00)
  const overlay = buildSyncedAllowanceOverlay({
    link: {
      ownerUid,
      studentId: student.id,
      studentName: 'Full Balance Student',
      currencyCode: 'INR',
      connected: true,
      connectedAt: '2027-01-01T00:00:00.000Z',
    },
    summary: report.summary,
    currentPeriod: report.summary.currentPeriod,
    studentExpenses: report.expenses,
    planningMetrics: metrics,
    baseLedger: { activeMonthKey: '2027-01', deposits: [], closedMonths: {}, currencyCode: 'INR' } as any,
    baseExpenses: [],
  });
  assert.equal(overlay.context?.availableMonthlyBudgetMinor, 2000_00);

  // Recurring commitment auto-schedules next month unpaid commitment on pay
  const cmt = (
    await svc.createFixedCommitment(ownerUid, student.id, 'id_cmt_rec', {
      title: 'Hostel Rent',
      categoryName: 'Rent',
      amountMinor: 500_00,
      currencyCode: 'INR',
      kind: 'recurring',
      dueDate: '2027-01-05',
    })
  ).result;
  await svc.payFixedCommitment(ownerUid, student.id, cmt.id, 'id_pay_cmt', { paidDate: '2027-01-05' });
  const afterPay = await svc.getStudentReport(ownerUid, student.id);
  const nextMonthUnpaid = afterPay.commitments.find(
    (c) => c.title === 'Hostel Rent' && c.status === 'unpaid' && c.dueDate === '2027-02-05'
  );
  assert.ok(nextMonthUnpaid, 'Recurring fixed commitment must schedule next month unpaid installment');
});

test('P2 Fix: legacy v1 allowance sync queue & link flags migrate once to v2:<UID> and clear v1 keys', () => {
  const store = ensureLocalStorageMock();
  store.set('ff_sb_allowance_link_connected', '1');
  store.set('ff_sb_allowance_link_currency', 'INR');
  store.set(
    'ff_sb_ma_sync_queue_v1',
    JSON.stringify([
      {
        idempotencyKey: 'idem_v1_1',
        externalExpenseId: 'exp_v1_1',
        action: 'upsert',
        date: '2027-01-02',
        amountMinorUnits: 120_00,
        currencyCode: 'INR',
      },
    ])
  );

  assert.equal(isLocalAllowanceLinkFlagSet('uid_a'), true);
  assert.equal(getLocalAllowanceLinkCurrency('uid_a'), 'INR');
  const queueA = loadAllowanceSyncQueue('uid_a');
  assert.equal(queueA.length, 1);
  assert.equal(queueA[0].idempotencyKey, 'idem_v1_1');
  assert.equal(queueA[0].ownerUid, 'uid_a');

  // Legacy v1 keys were removed so uid_b does not inherit uid_a's queue or link
  assert.equal(store.has('ff_sb_ma_sync_queue_v1'), false);
  assert.equal(isLocalAllowanceLinkFlagSet('uid_b'), false);
  assert.equal(loadAllowanceSyncQueue('uid_b').length, 0);
});

test('P2 Fix: POST /finance/student-budgets/profiles/:studentId/savings-movements accepts boolean creditToMonthlyAllowance and rejects non-boolean', async () => {
  const { financeRouter } = await import('../server/routes/finance.routes.ts');
  const { default: express } = await import('express');
  const { createServer } = await import('node:http');
  const { studentBudgetService } = await import('../server/services/studentBudgetService.ts');

  const uid = `u_sb_route_${Date.now()}`;
  const prevRepo = (studentBudgetService as any).repo;
  (studentBudgetService as any).repo = new StudentBudgetRepository({ forceMemory: true });
  try {
    const prof = (
      await studentBudgetService.createProfile(uid, `id_prof_${Date.now()}`, {
        displayName: 'Route Test Student',
        currencyCode: 'INR',
        timezone: 'Asia/Kolkata',
      })
    ).result;
    await studentBudgetService.recordReceipt(uid, prof.id, `id_rcpt_${Date.now()}`, {
      receivedAmountMinor: 1000_00,
      oneTimeExpensesMinor: 0,
      currencyCode: 'INR',
      coverageMonths: 1,
      coverageStartMonth: '2027-01',
      allocationMode: 'equal',
      receivedDate: '2027-01-01',
      sourceLabel: 'Parents',
      note: 'Init',
    });
    await studentBudgetService.recordSavingsMovement(uid, prof.id, `id_dep_${Date.now()}`, {
      periodId: '2027-01',
      type: 'deposit',
      amountMinorUnits: 500_00,
      date: '2027-01-02',
      note: 'Save',
    });

    const app = express();
    app.use(express.json());
    app.use((req: any, _res, next) => {
      req.auth = { userId: uid };
      next();
    });
    app.use('/api', financeRouter);
    const server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as any).port;
    const endpoint = `http://127.0.0.1:${port}/api/finance/student-budgets/profiles/${prof.id}/savings-movements`;

    try {
      // 1. creditToMonthlyAllowance: true succeeds
      const resTrue = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          periodId: '2027-01',
          type: 'withdrawal',
          creditToMonthlyAllowance: true,
          amountMinorUnits: 100_00,
          date: '2027-01-03',
          note: 'Withdraw YES',
          idempotencyKey: `w_true_${Date.now()}`,
        }),
      });
      assert.equal(resTrue.status, 201);

      // 2. creditToMonthlyAllowance: false succeeds
      const resFalse = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          periodId: '2027-01',
          type: 'withdrawal',
          creditToMonthlyAllowance: false,
          amountMinorUnits: 100_00,
          date: '2027-01-03',
          note: 'Withdraw NO',
          idempotencyKey: `w_false_${Date.now()}`,
        }),
      });
      assert.equal(resFalse.status, 201);

      // 3. Non-boolean creditToMonthlyAllowance returns 400
      const resBad = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          periodId: '2027-01',
          type: 'withdrawal',
          creditToMonthlyAllowance: 'yes',
          amountMinorUnits: 100_00,
          date: '2027-01-03',
          note: 'Withdraw Bad',
          idempotencyKey: `w_bad_${Date.now()}`,
        }),
      });
      assert.equal(resBad.status, 400);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    (studentBudgetService as any).repo = prevRepo;
  }
});
