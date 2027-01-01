import test from 'node:test';
import assert from 'node:assert/strict';
import { StudentBudgetService } from '../server/services/studentBudgetService.ts';
import {
  StudentBudgetRepository,
  clearMemoryStudentBudgetStore,
} from '../server/repositories/studentBudgetRepository.ts';
import { createEmptyLedger } from '../src/lib/monthlyAllowanceEngine.ts';
import {
  buildSyncedAllowanceOverlay,
  runIntegrationConsistencyCheck,
} from '../src/lib/studentBudgetAllowanceAdapter.ts';
import { StudentBudgetApiError } from '../server/validators/studentBudgetValidators.ts';

test('Student Budget <-> Monthly Allowance Integration: auto sync, no duplicates, edit/delete, carry-forward, isolation & disconnect', async () => {
  clearMemoryStudentBudgetStore();
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const owner = 'owner_int_1';
  const otherOwner = 'owner_int_2';

  // 1. Create Student A & Student B; Student A receives ₹30,000 for 3 months -> ₹10,000/mo
  const stuA = (
    await svc.createProfile(owner, 'k_int_a', {
      displayName: 'Student A',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
    })
  ).result;
  const stuB = (
    await svc.createProfile(owner, 'k_int_b', {
      displayName: 'Student B',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
    })
  ).result;

  await svc.recordReceipt(owner, stuA.id, 'k_int_rcpt1', {
    receivedAmountMinor: 3_000_000, // ₹30,000
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 3,
    allocationMode: 'equal',
    sourceLabel: 'Family',
  });

  // Connect Student A to Monthly Allowance
  const link = await svc.connectAllowanceLink(owner, stuA.id);
  assert.equal(link.connected, true);
  assert.equal(link.studentId, stuA.id);

  // 2. Sync Month 1 expense (₹8,000) from Monthly Allowance -> updates Student A & carries ₹2,000 to Month 2 (₹12,000)
  const sync1 = await svc.syncAllowanceExpense(owner, 'ma_sync_1', {
    externalExpenseId: 'ma_exp_101',
    action: 'upsert',
    date: '2027-01-10',
    amountMinorUnits: 800_000,
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'Monthly mess',
  });
  assert.equal(sync1.result.synced, true);
  assert.equal(sync1.result.action, 'created');

  // 3. Replay with same idempotencyKey -> no duplicate expense
  const syncReplay = await svc.syncAllowanceExpense(owner, 'ma_sync_1', {
    externalExpenseId: 'ma_exp_101',
    action: 'upsert',
    date: '2027-01-10',
    amountMinorUnits: 800_000,
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'Monthly mess',
  });
  assert.equal(syncReplay.replayed, true);

  // Even with a DIFFERENT idempotencyKey, same externalExpenseId updates instead of creating a duplicate
  const syncEdit = await svc.syncAllowanceExpense(owner, 'ma_sync_edit_1', {
    externalExpenseId: 'ma_exp_101',
    action: 'upsert',
    date: '2027-01-10',
    amountMinorUnits: 750_000, // edited from ₹8,000 to ₹7,500
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'Monthly mess updated',
  });
  assert.equal(syncEdit.result.action, 'updated');

  let repA = await svc.getStudentReport(owner, stuA.id);
  assert.equal(repA.expenses.length, 1);
  assert.equal(repA.periods.find((p) => p.monthKey === '2027-01')!.endingUnspentMinor, 250_000);
  assert.equal(repA.periods.find((p) => p.monthKey === '2027-02')!.beginningCarryForwardMinor, 250_000);
  assert.equal(repA.summary.reconciliationDiffMinor, 0);

  // 4. Verify adapter overlay projects Month 2 base ₹10,000 + carry-forward ₹2,500 = ₹12,500 without duplicating ma_exp_101
  const baseLedger = createEmptyLedger(owner);
  const febPeriod = repA.periods.find((p) => p.monthKey === '2027-02')!;
  const overlay = buildSyncedAllowanceOverlay({
    link,
    summary: {
      ...repA.summary,
      currentMonthKey: '2027-02',
      currentPeriod: febPeriod,
      currentMonthFundedMinor: febPeriod.fundedAllocationMinor,
      currentMonthCarryForwardMinor: febPeriod.beginningCarryForwardMinor,
      currentMonthSpendableMinor: 1_250_000,
    },
    currentPeriod: febPeriod,
    studentExpenses: repA.expenses,
    fundingSource: 'Family',
    baseLedger,
    baseExpenses: [
      {
        id: 'ma_exp_101',
        userId: owner,
        billId: null,
        type: 'variable',
        categoryId: 'cat_food',
        categoryName: 'Food',
        amountPaise: 750_000,
        date: '2027-01-10',
        description: 'Monthly mess updated',
        paymentMethod: 'upi_bank',
        notes: '',
        createdAt: '2027-01-10T00:00:00Z',
      },
    ],
  });
  assert.equal(overlay.context?.availableMonthlyBudgetMinor, 1_250_000);
  assert.equal(overlay.effectiveLedger.deposits.length, 1);
  assert.equal(overlay.effectiveLedger.deposits[0].amountPaise, 1_250_000);
  assert.equal(overlay.effectiveExpenses.length, 1); // No duplicate!

  // 5. Delete synced expense -> reverses in Student Budget Manager and recalculates carry-forward
  const syncDel = await svc.syncAllowanceExpense(owner, 'ma_sync_del_1', {
    externalExpenseId: 'ma_exp_101',
    action: 'delete',
    date: '2027-01-10',
    amountMinorUnits: 0,
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'Deleted',
  });
  assert.equal(syncDel.result.action, 'reversed');
  repA = await svc.getStudentReport(owner, stuA.id);
  assert.equal(repA.periods.find((p) => p.monthKey === '2027-01')!.endingUnspentMinor, 1_000_000);
  assert.equal(repA.periods.find((p) => p.monthKey === '2027-02')!.beginningCarryForwardMinor, 1_000_000);
  assert.equal(repA.summary.reconciliationDiffMinor, 0);

  // 6. Student B remains isolated
  const repB = await svc.getStudentReport(owner, stuB.id);
  assert.equal(repB.summary.totalReceivedMinor, 0);
  assert.equal(repB.expenses.length, 0);

  // 7. Disconnect preserves historical transactions & stops future syncs
  const disc = await svc.disconnectAllowanceLink(owner);
  assert.equal(disc?.connected, false);
  const afterDisc = await svc.syncAllowanceExpense(owner, 'ma_sync_after_disc', {
    externalExpenseId: 'ma_exp_999',
    action: 'upsert',
    date: '2027-01-15',
    amountMinorUnits: 100_000,
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'Should not sync',
  });
  assert.equal(afterDisc.result.synced, false);
  assert.equal(afterDisc.result.reason, 'NOT_CONNECTED');

  // 8. Cross-owner isolation
  await assert.rejects(
    () => svc.connectAllowanceLink(otherOwner, stuA.id),
    (err: unknown) => err instanceof StudentBudgetApiError && err.status === 404
  );
});

test('Integration Hardening: conflict detection, currency isolation, closed period guard, reconnect preservation & consistency check', async () => {
  clearMemoryStudentBudgetStore();
  const svc = new StudentBudgetService(new StudentBudgetRepository({ forceMemory: true }));
  const owner = 'owner_hard_1';

  const stu = (
    await svc.createProfile(owner, 'k_h_stu', {
      displayName: 'Hardened Student',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
    })
  ).result;

  await svc.recordReceipt(owner, stu.id, 'k_h_rcpt', {
    receivedAmountMinor: 1_000_000,
    currencyCode: 'INR',
    receivedDate: '2027-01-01',
    coverageStartMonth: '2027-01',
    coverageMonths: 1,
    allocationMode: 'equal',
  });

  const link = await svc.connectAllowanceLink(owner, stu.id);

  // Currency mismatch is rejected safely without mutating balances
  const curMismatch = await svc.syncAllowanceExpense(owner, 'k_h_usd', {
    externalExpenseId: 'ma_usd_1',
    action: 'upsert',
    date: '2027-01-05',
    amountMinorUnits: 10_000,
    currencyCode: 'USD',
    categoryName: 'Food',
    description: 'USD meal',
  });
  assert.equal(curMismatch.result.synced, false);
  assert.equal(curMismatch.result.reason, 'CURRENCY_MISMATCH');

  // Sync valid INR expense
  await svc.syncAllowanceExpense(owner, 'k_h_inr_1', {
    externalExpenseId: 'ma_inr_1',
    action: 'upsert',
    date: '2027-01-05',
    amountMinorUnits: 200_000,
    currencyCode: 'INR',
    categoryName: 'Food',
    description: 'Groceries',
  });

  // Stale expectedUpdatedAt triggers 409 SYNC_CONFLICT instead of silently overwriting
  await assert.rejects(
    () =>
      svc.syncAllowanceExpense(owner, 'k_h_conflict', {
        externalExpenseId: 'ma_inr_1',
        action: 'upsert',
        date: '2027-01-05',
        amountMinorUnits: 250_000,
        currencyCode: 'INR',
        categoryName: 'Food',
        description: 'Groceries stale edit',
        expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
      }),
    (err: unknown) => err instanceof StudentBudgetApiError && err.code === 'SYNC_CONFLICT'
  );

  // Disconnect & Reconnect preserves historical transactions
  await svc.disconnectAllowanceLink(owner);
  const reconnected = await svc.connectAllowanceLink(owner, stu.id);
  assert.equal(reconnected.connected, true);
  const repAfterReconnect = await svc.getStudentReport(owner, stu.id);
  assert.equal(repAfterReconnect.expenses.length, 1);
  assert.equal(repAfterReconnect.summary.reconciliationDiffMinor, 0);

  // Consistency check: healthy when matched, flags missing MA expenses
  const healthyCheck = runIntegrationConsistencyCheck({
    link,
    summary: repAfterReconnect.summary,
    studentExpenses: repAfterReconnect.expenses,
    maExpenses: [
      {
        id: 'ma_inr_1',
        userId: owner,
        billId: null,
        type: 'variable',
        categoryId: 'cat_food',
        categoryName: 'Food',
        amountPaise: 200_000,
        date: '2027-01-05',
        description: 'Groceries',
        paymentMethod: 'upi_bank',
        notes: '',
        createdAt: '2027-01-05T00:00:00Z',
      },
    ],
  });
  assert.equal(healthyCheck.healthy, true);
  assert.equal(healthyCheck.syncedCount, 1);
  assert.equal(healthyCheck.duplicateCount, 0);

  const missingCheck = runIntegrationConsistencyCheck({
    link,
    summary: repAfterReconnect.summary,
    studentExpenses: repAfterReconnect.expenses,
    maExpenses: [
      {
        id: 'ma_missing_1',
        userId: owner,
        billId: null,
        type: 'variable',
        categoryId: 'cat_food',
        categoryName: 'Food',
        amountPaise: 50_000,
        date: '2027-01-06',
        description: 'Missing meal',
        paymentMethod: 'upi_bank',
        notes: '',
        createdAt: '2027-01-06T00:00:00Z',
      },
    ],
    pendingQueueCount: 1,
  });
  assert.equal(missingCheck.healthy, false);
  assert.equal(missingCheck.missingInStudentBudgetCount, 1);
  assert.equal(missingCheck.pendingQueueCount, 1);

  // Closed period blocks synced edits
  await svc.closePeriod(owner, stu.id, '2027-01', false);
  await assert.rejects(
    () =>
      svc.syncAllowanceExpense(owner, 'k_h_closed', {
        externalExpenseId: 'ma_inr_2',
        action: 'upsert',
        date: '2027-01-20',
        amountMinorUnits: 10_000,
        currencyCode: 'INR',
        categoryName: 'Food',
        description: 'Late meal',
      }),
    (err: unknown) => err instanceof StudentBudgetApiError && err.code === 'PERIOD_CLOSED'
  );
});
