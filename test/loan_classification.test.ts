import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLoanSummary,
  getOrdinarySpendingPaise,
  reclassifyTransactionWithConfirmation,
  recordLoanRepaymentIdempotent,
  resolveTransactionKind,
} from '../src/lib/loanClassificationEngine.ts';
import {
  appendDepositToLedger,
  buildSmartAllowanceDashboard,
  createEmptyLedger,
} from '../src/lib/monthlyAllowanceEngine.ts';
import type { ExpenseTransaction } from '../src/types/index.ts';

function makeTx(overrides: Partial<ExpenseTransaction> & { id: string; amountPaise: number }): ExpenseTransaction {
  return {
    userId: 'u1',
    billId: null,
    type: 'variable',
    categoryId: 'cat_general',
    date: '2027-01-01',
    description: 'Borrow Money',
    paymentMethod: 'upi_bank',
    notes: '',
    createdAt: '2027-01-01T10:00:00.000Z',
    ...overrides,
  };
}

test('Legacy transaction with "Borrow Money" description is NOT auto-reinterpreted and preserves backward compatibility', () => {
  const legacyTx = makeTx({ id: 'exp_legacy', amountPaise: 100_000 });
  assert.equal(resolveTransactionKind(legacyTx), 'expense');
  assert.equal(getOrdinarySpendingPaise(legacyTx), 100_000);

  // Changing existing classification without explicit confirmation must throw
  assert.throws(
    () =>
      reclassifyTransactionWithConfirmation({
        tx: legacyTx,
        nextKind: 'money_borrowed',
        confirmed: false,
      }),
    /Explicit user confirmation is required/
  );

  // With explicit confirmation, reclassifying updates to money_borrowed without losing amount/id
  const confirmed = reclassifyTransactionWithConfirmation({
    tx: legacyTx,
    nextKind: 'money_borrowed',
    confirmed: true,
    counterparty: 'Friend',
  });
  assert.equal(confirmed.transactionKind, 'money_borrowed');
  assert.equal(getOrdinarySpendingPaise(confirmed), 0);
});

test('Loan lifecycle: borrowing, lending, partial repayment with interest, reversal, and duplicate request idempotency', () => {
  const borrowed = makeTx({
    id: 'tx_borrow',
    amountPaise: 100_000, // ₹1,000 borrowed
    transactionKind: 'money_borrowed',
    description: 'Borrowed from friend',
  });
  const lent = makeTx({
    id: 'tx_lend',
    amountPaise: 50_000, // ₹500 lent
    transactionKind: 'money_lent',
    description: 'Lent to colleague',
  });
  const recovery = makeTx({
    id: 'tx_rec',
    amountPaise: 20_000, // ₹200 recovered
    transactionKind: 'loan_recovery',
    description: 'Partial recovery',
  });
  const normalExpense = makeTx({
    id: 'tx_food',
    amountPaise: 30_000, // ₹300 real spending
    transactionKind: 'expense',
    description: 'Lunch',
  });

  // Partial repayment: ₹450 total (₹400 principal + ₹50 interest)
  const repayment1 = makeTx({
    id: 'tx_repay_1',
    amountPaise: 45_000,
    interestPaise: 5_000,
    transactionKind: 'loan_repayment',
    idempotencyKey: 'repay_key_1',
    description: 'Partial loan repayment',
  });

  const repRes1 = recordLoanRepaymentIdempotent({
    existingTransactions: [borrowed, lent, recovery, normalExpense],
    repayment: repayment1,
    outstandingBorrowedPaise: 100_000,
  });
  assert.equal(repRes1.ok, true);
  assert.equal(repRes1.duplicate, false);

  // Duplicate repayment request with same idempotencyKey must NOT create a duplicate entry
  const repResDup = recordLoanRepaymentIdempotent({
    existingTransactions: repRes1.transactions,
    repayment: repayment1,
    outstandingBorrowedPaise: 60_000,
  });
  assert.equal(repResDup.ok, true);
  assert.equal(repResDup.duplicate, true);
  assert.equal(repResDup.transactions.length, repRes1.transactions.length);

  // Excessive principal repayment beyond outstanding borrowed balance is rejected
  const excessiveRepay = recordLoanRepaymentIdempotent({
    existingTransactions: repRes1.transactions,
    repayment: makeTx({
      id: 'tx_repay_excess',
      amountPaise: 80_000,
      interestPaise: 0,
      transactionKind: 'loan_repayment',
      idempotencyKey: 'repay_key_excess',
    }),
    outstandingBorrowedPaise: 60_000,
  });
  assert.equal(excessiveRepay.ok, false);

  const summary = computeLoanSummary(repRes1.transactions);
  assert.equal(summary.totalBorrowedPrincipalPaise, 100_000);
  assert.equal(summary.totalRepaidPrincipalPaise, 40_000);
  assert.equal(summary.outstandingBorrowedPaise, 60_000);
  assert.equal(summary.totalInterestPaidPaise, 5_000);
  assert.equal(summary.totalLentPrincipalPaise, 50_000);
  assert.equal(summary.totalRecoveredPrincipalPaise, 20_000);
  assert.equal(summary.outstandingLentPaise, 30_000);
  // Ordinary spending = ₹300 lunch + ₹50 interest = ₹350 (loan principal NOT counted!)
  assert.equal(summary.ordinarySpendingPaise, 35_000);

  // Reversing/soft-deleting the repayment restores outstanding borrowed balance to ₹1,000
  const afterReversal = repRes1.transactions.map((t) =>
    t.id === 'tx_repay_1' ? { ...t, deletedAt: '2027-01-02T00:00:00.000Z' } : t
  );
  const summaryAfterReversal = computeLoanSummary(afterReversal);
  assert.equal(summaryAfterReversal.outstandingBorrowedPaise, 100_000);
  assert.equal(summaryAfterReversal.ordinarySpendingPaise, 30_000);
});

test('Monthly Allowance excludes loan principal from spending while preserving reconciliation', () => {
  const jan1 = new Date('2027-01-01T06:00:00.000Z');
  let ledger = createEmptyLedger('u1', jan1);
  const dep = appendDepositToLedger(ledger, {
    amountPaise: 500_000, // ₹5,000
    date: '2027-01-01',
    idempotencyKey: 'jan_dep',
    now: jan1,
  });
  ledger = dep.ledger;

  const txs: ExpenseTransaction[] = [
    makeTx({
      id: 't_borrow',
      amountPaise: 100_000,
      transactionKind: 'money_borrowed',
    }),
    makeTx({
      id: 't_spend',
      amountPaise: 25_000,
      transactionKind: 'expense',
    }),
  ];

  const dash = buildSmartAllowanceDashboard({ ledger, expenses: txs, now: jan1 });
  // Only ₹250 actual spending counted, NOT ₹1,000 borrowed!
  assert.equal(dash.todaySpentPaise, 25_000);
  assert.equal(dash.currentMonth.totalSpentPaise, 25_000);
  assert.equal(dash.reconciliationDiffPaise, 0);
});
