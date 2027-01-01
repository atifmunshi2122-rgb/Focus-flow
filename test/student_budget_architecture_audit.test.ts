import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveAllowanceConnectionState,
  flushAllowanceSyncQueueDetailed,
  getAllowanceSyncQueueStatus,
  setLocalAllowanceLinkFlag,
} from '../src/lib/studentBudgetAllowanceAdapter.ts';
import { selectSingleActivePlan } from '../src/lib/studentBudgetEngine.ts';
import { computePeriodFinancialBreakdown, getOrdinarySpendingPaise } from '../src/lib/loanClassificationEngine.ts';
import type { ExpenseTransaction, IncomeTransaction } from '../src/types/index.ts';
import type { FundingPlan, StudentAllowanceLink } from '../src/types/studentBudget.ts';

function ensureLocalStorageMock(): void {
  if (typeof globalThis.localStorage !== 'undefined') return;
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  };
}

test('deriveAllowanceConnectionState accurately classifies all 7 connection states', () => {
  const baseLink: StudentAllowanceLink = {
    ownerUid: 'u1',
    studentId: 'stu_1',
    studentName: 'Alex',
    currencyCode: 'INR',
    connected: true,
    connectedAt: '2027-01-01T00:00:00.000Z',
    disconnectedAt: null,
    lastSyncedAt: '2027-01-01T01:00:00.000Z',
    lastSyncError: null,
  };

  assert.equal(deriveAllowanceConnectionState({ link: null }).state, 'not_connected');
  assert.equal(deriveAllowanceConnectionState({ link: null, connecting: true }).state, 'connecting');
  assert.equal(deriveAllowanceConnectionState({ link: baseLink }).state, 'connected');
  assert.equal(
    deriveAllowanceConnectionState({ link: baseLink, pendingCount: 2 }).state,
    'sync_pending'
  );
  assert.equal(
    deriveAllowanceConnectionState({ link: baseLink, quarantinedCount: 1 }).state,
    'partially_synchronized'
  );
  assert.equal(
    deriveAllowanceConnectionState({
      link: { ...baseLink, lastSyncError: 'Currency mismatch' },
    }).state,
    'connection_error'
  );
  assert.equal(
    deriveAllowanceConnectionState({
      link: { ...baseLink, connected: false, disconnectedAt: '2027-01-01T02:00:00.000Z' },
    }).state,
    'disconnected'
  );
});

test('getAllowanceSyncQueueStatus separates pending vs quarantined items and flush falls back to stored studentId', async () => {
  ensureLocalStorageMock();
  const uid = 'audit_user_queue_test';
  setLocalAllowanceLinkFlag(true, 'INR', uid, 'stu_active');

  const queueKey = `ff_sb_ma_sync_queue_v2:${uid}`;
  localStorage.setItem(
    queueKey,
    JSON.stringify([
      {
        idempotencyKey: 'k_other',
        ownerUid: uid,
        studentId: 'stu_other',
        externalExpenseId: 'exp_other',
        action: 'upsert',
        currencyCode: 'INR',
      },
      {
        idempotencyKey: 'k_q',
        ownerUid: uid,
        studentId: 'stu_other_2',
        externalExpenseId: 'exp_other_2',
        action: 'upsert',
        currencyCode: 'INR',
        quarantinedReason: 'STUDENT_PROFILE_MISMATCH',
      },
    ])
  );

  const initialStatus = getAllowanceSyncQueueStatus(uid);
  assert.equal(initialStatus.pendingCount, 1);
  assert.equal(initialStatus.quarantinedCount, 1);
  assert.equal(initialStatus.totalCount, 2);

  // Calling flushAllowanceSyncQueueDetailed without explicit expectedStudentId should still resolve stu_active
  const flushRes = await flushAllowanceSyncQueueDetailed(uid);
  assert.equal(flushRes.quarantined, 2);
  assert.equal(flushRes.remaining, 2);
  const afterStatus = getAllowanceSyncQueueStatus(uid);
  assert.equal(afterStatus.pendingCount, 0);
  assert.equal(afterStatus.quarantinedCount, 2);
});

test('selectSingleActivePlan deterministically chooses most recently updated active plan', () => {
  const plans: FundingPlan[] = [
    {
      id: 'plan_old',
      studentId: 'stu_1',
      ownerUid: 'u1',
      cadence: 'monthly',
      coverageMonths: 1,
      plannedMonthlyAmountMinor: 100000,
      currencyCode: 'INR',
      effectiveFromMonth: '2027-01',
      expectedNextReceiptDate: '2027-01-01',
      allocationMode: 'equal',
      status: 'active',
      version: 1,
      createdAt: '2027-01-01T00:00:00.000Z',
      updatedAt: '2027-01-01T00:00:00.000Z',
    },
    {
      id: 'plan_new',
      studentId: 'stu_1',
      ownerUid: 'u1',
      cadence: 'quarterly',
      coverageMonths: 3,
      plannedMonthlyAmountMinor: 200000,
      currencyCode: 'INR',
      effectiveFromMonth: '2027-01',
      expectedNextReceiptDate: '2027-01-02',
      allocationMode: 'equal',
      status: 'active',
      version: 1,
      createdAt: '2027-01-01T00:00:00.000Z',
      updatedAt: '2027-01-02T00:00:00.000Z',
    },
  ];
  const chosen = selectSingleActivePlan(plans, 'stu_1');
  assert.equal(chosen?.id, 'plan_new');
});

test('Finance OS ordinary spending & period breakdown exclude borrowed/lent principal and count only repayment interest', () => {
  const incomes: IncomeTransaction[] = [
    {
      id: 'inc_1',
      userId: 'u1',
      source: 'Allowance',
      category: 'Allowance',
      amountPaise: 1000000,
      date: '2027-01-01',
      notes: '',
      createdAt: '2027-01-01T00:00:00.000Z',
    },
  ];
  const expenses: ExpenseTransaction[] = [
    {
      id: 'exp_1',
      userId: 'u1',
      billId: null,
      type: 'variable',
      categoryId: 'food',
      categoryName: 'Food',
      amountPaise: 50000,
      date: '2027-01-02',
      description: 'Lunch',
      paymentMethod: 'upi_bank',
      transactionKind: 'expense',
      notes: '',
      createdAt: '2027-01-02T00:00:00.000Z',
    },
    {
      id: 'exp_2',
      userId: 'u1',
      billId: null,
      type: 'variable',
      categoryId: 'loan',
      categoryName: 'Loan',
      amountPaise: 100000,
      date: '2027-01-02',
      description: 'Borrow Money',
      paymentMethod: 'upi_bank',
      transactionKind: 'money_borrowed',
      notes: '',
      createdAt: '2027-01-02T00:00:00.000Z',
    },
    {
      id: 'exp_3',
      userId: 'u1',
      billId: null,
      type: 'variable',
      categoryId: 'loan',
      categoryName: 'Loan',
      amountPaise: 60000,
      date: '2027-01-03',
      description: 'Repay Friend',
      paymentMethod: 'upi_bank',
      transactionKind: 'loan_repayment',
      principalPaise: 50000,
      interestPaise: 10000,
      notes: '',
      createdAt: '2027-01-03T00:00:00.000Z',
    },
  ];

  assert.equal(getOrdinarySpendingPaise(expenses[0]), 50000);
  assert.equal(getOrdinarySpendingPaise(expenses[1]), 0);
  assert.equal(getOrdinarySpendingPaise(expenses[2]), 10000);

  const breakdown = computePeriodFinancialBreakdown(expenses, incomes);
  assert.equal(breakdown.earnedIncomePaise, 1000000);
  assert.equal(breakdown.ordinarySpendingPaise, 60000);
  assert.equal(breakdown.loanCashInPaise, 100000);
  assert.equal(breakdown.loanSummary.totalRepaidPrincipalPaise, 50000);
  assert.equal(breakdown.netCashBalancePaise, 990000);
});
