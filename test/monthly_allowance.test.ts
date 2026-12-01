import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendDepositToLedger,
  buildAllowanceDashboardView,
  createEmptyLedger,
  formatINRPaise,
  getKolkataDateString,
  getKolkataMonthKey,
  getPreviousMonthKey,
  reconcileMonthlyRenewal,
} from '../src/lib/monthlyAllowanceEngine.ts';
import type { ExpenseTransaction } from '../src/types/index.ts';

function makeExpense(overrides: Partial<ExpenseTransaction>): ExpenseTransaction {
  return {
    id: `exp_${Math.random().toString(36).slice(2, 7)}`,
    userId: 'usr_1',
    billId: null,
    type: 'variable',
    categoryId: 'cat_food',
    amountPaise: 50000,
    date: '2026-11-15',
    description: 'Lunch',
    paymentMethod: 'upi_bank',
    notes: '',
    createdAt: '2026-11-15T10:00:00.000Z',
    ...overrides,
  };
}

test('Asia/Kolkata timezone boundary — 2026-11-30T19:00:00Z is already 2026-12-01 IST', () => {
  const utcEvening = new Date('2026-11-30T19:00:00.000Z'); // 00:30 AM IST on Dec 1
  assert.equal(getKolkataDateString(utcEvening), '2026-12-01');
  assert.equal(getKolkataMonthKey(utcEvening), '2026-12');
  assert.equal(getPreviousMonthKey('2026-01'), '2025-12');
});

test('New month starts at ₹0.00 with zero rollover and preserves previous month unused money', () => {
  const novDate = new Date('2026-11-10T10:00:00.000Z');
  let ledger = createEmptyLedger('usr_1', novDate);

  // User adds ₹11,000 in November
  const dep = appendDepositToLedger(ledger, {
    amountPaise: 1100000,
    date: '2026-11-02',
    note: 'November allowance',
    idempotencyKey: 'nov_dep_1',
    now: novDate,
  });
  assert.equal(dep.ok, true);
  ledger = dep.ledger;

  const expenses: ExpenseTransaction[] = [
    makeExpense({ id: 'e1', date: '2026-11-05', amountPaise: 300000, description: 'Mess' }),
    makeExpense({ id: 'e2', date: '2026-11-20', amountPaise: 150000, description: 'Books' }),
    makeExpense({ id: 'e_del', date: '2026-11-21', amountPaise: 999900, deletedAt: '2026-11-22T00:00:00Z' }),
  ];

  // December 1st arrives in IST
  const dec1 = new Date('2026-12-01T06:00:00.000Z');
  const firstRun = reconcileMonthlyRenewal({ ledger, expenses, now: dec1 });
  assert.equal(firstRun.mutated, true);
  assert.deepEqual(firstRun.newlyClosedMonths, ['2026-11']);

  // Second run on same day is idempotent (no duplicate closure)
  const secondRun = reconcileMonthlyRenewal({ ledger: firstRun.ledger, expenses, now: dec1 });
  assert.equal(secondRun.mutated, false);
  assert.deepEqual(secondRun.newlyClosedMonths, []);

  const view = buildAllowanceDashboardView({ ledger: firstRun.ledger, expenses, now: dec1 });
  // Previous month (Nov): 11,000 - 4,500 = 6,500 unused
  assert.equal(view.previousMonth.monthKey, '2026-11');
  assert.equal(view.previousMonth.totalReceivedPaise, 1100000);
  assert.equal(view.previousMonth.totalSpentPaise, 450000);
  assert.equal(view.previousMonth.unusedPaise, 650000);
  assert.equal(formatINRPaise(view.previousMonth.unusedPaise), '₹6,500.00');

  // Current month (Dec): MUST start at ₹0.00 (no rollover!)
  assert.equal(view.currentMonth.monthKey, '2026-12');
  assert.equal(view.currentMonth.totalReceivedPaise, 0);
  assert.equal(view.currentMonth.unusedPaise, 0);
  assert.equal(formatINRPaise(view.currentMonth.unusedPaise), '₹0.00');
});

test('Multi-month gap closes all skipped months accurately and supports multiple deposits per month', () => {
  const augDate = new Date('2026-08-05T10:00:00.000Z');
  let ledger = createEmptyLedger('usr_1', augDate);

  // Two deposits in August
  const d1 = appendDepositToLedger(ledger, {
    amountPaise: 500000,
    date: '2026-08-01',
    note: 'First installment',
    idempotencyKey: 'aug_1',
    now: new Date('2026-08-01T10:00:00.000Z'),
  });
  const d2 = appendDepositToLedger(d1.ledger, {
    amountPaise: 600000,
    date: '2026-08-15',
    note: 'Second installment',
    idempotencyKey: 'aug_2',
    now: new Date('2026-08-15T10:00:00.000Z'),
  });
  // Duplicate idempotency key is rejected
  const dup = appendDepositToLedger(d2.ledger, {
    amountPaise: 600000,
    date: '2026-08-15',
    note: 'Second installment',
    idempotencyKey: 'aug_2',
    now: new Date('2026-08-15T10:05:00.000Z'),
  });
  assert.equal(dup.ok, false);
  assert.equal(dup.duplicate, true);
  ledger = d2.ledger;

  // User doesn't open app until December 2026
  const dec5 = new Date('2026-12-05T10:00:00.000Z');
  const rec = reconcileMonthlyRenewal({ ledger, expenses: [], now: dec5 });
  assert.equal(rec.ledger.activeMonthKey, '2026-12');
  assert.deepEqual(rec.newlyClosedMonths, ['2026-08', '2026-09', '2026-10', '2026-11']);
  assert.equal(rec.ledger.closedMonths['2026-08'].totalReceivedPaise, 1100000);
  assert.equal(rec.ledger.closedMonths['2026-08'].unusedPaise, 1100000);
  assert.equal(rec.ledger.closedMonths['2026-09'].unusedPaise, 0);
});
