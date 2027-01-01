import type { ExpenseTransaction, FinancialTransactionKind, IncomeTransaction } from '../types/index.ts';

export interface LoanSummary {
  totalBorrowedPrincipalPaise: number;
  totalRepaidPrincipalPaise: number;
  totalInterestPaidPaise: number;
  outstandingBorrowedPaise: number;
  totalLentPrincipalPaise: number;
  totalRecoveredPrincipalPaise: number;
  outstandingLentPaise: number;
  ordinarySpendingPaise: number;
}

export interface PeriodFinancialBreakdown {
  earnedIncomePaise: number;
  loanCashInPaise: number;
  totalCashInPaise: number;
  totalCashOutPaise: number;
  netCashBalancePaise: number;
  ordinarySpendingPaise: number;
  fixedOrdinarySpendingPaise: number;
  variableOrdinarySpendingPaise: number;
  loanSummary: LoanSummary;
}

export type BurnHistoryConfidence = 'insufficient' | 'low' | 'moderate' | 'high';

export interface HistoryAwareBurnSummary {
  totalVariableOrdinaryPaise: number;
  avgDailyVariableBurnPaise: number;
  observedSpanDays: number;
  activeSpendDays: number;
  confidence: BurnHistoryConfidence;
}

/**
 * Returns cash inflow/outflow impact for a transaction without counting debt principal as spending.
 */
export function getCashMovementPaise(
  tx: Pick<ExpenseTransaction, 'transactionKind' | 'amountPaise'>
): { cashInPaise: number; cashOutPaise: number } {
  const amount = Math.max(0, Math.round(tx.amountPaise || 0));
  const kind = resolveTransactionKind(tx);
  if (kind === 'money_borrowed' || kind === 'loan_recovery') {
    return { cashInPaise: amount, cashOutPaise: 0 };
  }
  return { cashInPaise: 0, cashOutPaise: amount };
}

/**
 * Centralized Finance OS period accounting:
 * separates earned income, loan cash inflows/outflows, ordinary spending, and debt balances.
 */
export function computePeriodFinancialBreakdown(
  transactions: readonly ExpenseTransaction[],
  incomes: readonly Pick<IncomeTransaction, 'amountPaise' | 'deletedAt'>[]
): PeriodFinancialBreakdown {
  const earnedIncomePaise = incomes
    .filter((i) => !i.deletedAt)
    .reduce((acc, i) => acc + Math.max(0, Math.round(i.amountPaise || 0)), 0);

  let loanCashInPaise = 0;
  let totalCashOutPaise = 0;
  let fixedOrdinarySpendingPaise = 0;
  let variableOrdinarySpendingPaise = 0;

  for (const tx of transactions) {
    if (tx.deletedAt) continue;
    const { cashInPaise, cashOutPaise } = getCashMovementPaise(tx);
    loanCashInPaise += cashInPaise;
    totalCashOutPaise += cashOutPaise;

    const ordinaryPaise = getOrdinarySpendingPaise(tx);
    if (ordinaryPaise > 0) {
      if (tx.type === 'fixed') {
        fixedOrdinarySpendingPaise += ordinaryPaise;
      } else {
        variableOrdinarySpendingPaise += ordinaryPaise;
      }
    }
  }

  const loanSummary = computeLoanSummary(transactions);
  const totalCashInPaise = earnedIncomePaise + loanCashInPaise;
  const netCashBalancePaise = totalCashInPaise - totalCashOutPaise;

  return {
    earnedIncomePaise,
    loanCashInPaise,
    totalCashInPaise,
    totalCashOutPaise,
    netCashBalancePaise,
    ordinarySpendingPaise: fixedOrdinarySpendingPaise + variableOrdinarySpendingPaise,
    fixedOrdinarySpendingPaise,
    variableOrdinarySpendingPaise,
    loanSummary,
  };
}

/**
 * Computes daily variable ordinary burn using observed history span instead of blindly dividing by 30.
 */
export function computeHistoryAwareDailyBurn(
  expenses: readonly ExpenseTransaction[],
  todayStr: string,
  cutoffStr: string,
  windowDays = 30
): HistoryAwareBurnSummary {
  let totalVariableOrdinaryPaise = 0;
  let earliestDate: string | null = null;
  const activeDates = new Set<string>();

  for (const e of expenses) {
    if (e.deletedAt || e.type === 'fixed') continue;
    if (!e.date || e.date < cutoffStr || e.date > todayStr) continue;
    const ordinaryPaise = getOrdinarySpendingPaise(e);
    if (ordinaryPaise <= 0) continue;
    totalVariableOrdinaryPaise += ordinaryPaise;
    activeDates.add(e.date);
    if (!earliestDate || e.date < earliestDate) {
      earliestDate = e.date;
    }
  }

  let observedSpanDays = 0;
  if (earliestDate) {
    const startMs = Date.parse(`${earliestDate}T00:00:00Z`);
    const endMs = Date.parse(`${todayStr}T00:00:00Z`);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
      observedSpanDays = Math.min(windowDays, Math.floor((endMs - startMs) / 86_400_000) + 1);
    } else {
      observedSpanDays = 1;
    }
  }

  const activeSpendDays = activeDates.size;
  const avgDailyVariableBurnPaise =
    observedSpanDays > 0 ? Math.round(totalVariableOrdinaryPaise / observedSpanDays) : 0;

  let confidence: BurnHistoryConfidence = 'insufficient';
  if (activeSpendDays < 3 && observedSpanDays < 7) {
    confidence = 'insufficient';
  } else if (observedSpanDays < 7) {
    confidence = 'low';
  } else if (observedSpanDays < 14) {
    confidence = 'moderate';
  } else {
    confidence = 'high';
  }

  return {
    totalVariableOrdinaryPaise,
    avgDailyVariableBurnPaise,
    observedSpanDays,
    activeSpendDays,
    confidence,
  };
}

/**
 * Resolves the explicit transaction classification.
 * Never infers or mutates classification from free-text descriptions.
 */
export function resolveTransactionKind(
  tx: Pick<ExpenseTransaction, 'transactionKind'>
): FinancialTransactionKind {
  return tx.transactionKind ?? 'expense';
}

/**
 * Returns the amount that counts as ordinary spending:
 * - 'expense': full amountPaise
 * - 'loan_repayment': only interestPaise (principal repayment is a liability reduction, not spending)
 * - 'money_borrowed' | 'money_lent' | 'loan_recovery': 0
 */
export function getOrdinarySpendingPaise(
  tx: Pick<ExpenseTransaction, 'transactionKind' | 'amountPaise' | 'interestPaise'>
): number {
  const amount = Math.max(0, Math.round(tx.amountPaise || 0));
  const kind = resolveTransactionKind(tx);
  if (kind === 'expense') return amount;
  if (kind === 'loan_repayment') {
    const interest = Math.max(0, Math.round(tx.interestPaise ?? 0));
    return Math.min(amount, interest);
  }
  return 0;
}

export function computeLoanSummary(
  transactions: readonly ExpenseTransaction[]
): LoanSummary {
  let totalBorrowedPrincipalPaise = 0;
  let totalRepaidPrincipalPaise = 0;
  let totalInterestPaidPaise = 0;
  let totalLentPrincipalPaise = 0;
  let totalRecoveredPrincipalPaise = 0;
  let ordinarySpendingPaise = 0;

  for (const tx of transactions) {
    if (!tx || tx.deletedAt) continue;
    const amount = Math.max(0, Math.round(tx.amountPaise || 0));
    const kind = resolveTransactionKind(tx);

    if (kind === 'money_borrowed') {
      totalBorrowedPrincipalPaise += Math.max(0, Math.round(tx.principalPaise ?? amount));
    } else if (kind === 'loan_repayment') {
      const interest = Math.min(amount, Math.max(0, Math.round(tx.interestPaise ?? 0)));
      const principal = Math.max(0, Math.round(tx.principalPaise ?? (amount - interest)));
      totalRepaidPrincipalPaise += principal;
      totalInterestPaidPaise += interest;
      ordinarySpendingPaise += interest;
    } else if (kind === 'money_lent') {
      totalLentPrincipalPaise += Math.max(0, Math.round(tx.principalPaise ?? amount));
    } else if (kind === 'loan_recovery') {
      totalRecoveredPrincipalPaise += Math.max(0, Math.round(tx.principalPaise ?? amount));
    } else {
      ordinarySpendingPaise += amount;
    }
  }

  return {
    totalBorrowedPrincipalPaise,
    totalRepaidPrincipalPaise,
    totalInterestPaidPaise,
    outstandingBorrowedPaise: Math.max(0, totalBorrowedPrincipalPaise - totalRepaidPrincipalPaise),
    totalLentPrincipalPaise,
    totalRecoveredPrincipalPaise,
    outstandingLentPaise: Math.max(0, totalLentPrincipalPaise - totalRecoveredPrincipalPaise),
    ordinarySpendingPaise,
  };
}

export function reclassifyTransactionWithConfirmation(params: {
  tx: ExpenseTransaction;
  nextKind: FinancialTransactionKind;
  confirmed: boolean;
  interestPaise?: number;
  counterparty?: string;
}): ExpenseTransaction {
  const { tx, nextKind, confirmed, interestPaise, counterparty } = params;
  const currentKind = resolveTransactionKind(tx);
  if (currentKind !== nextKind && !confirmed) {
    throw new Error('Explicit user confirmation is required before changing an existing transaction classification.');
  }

  const amount = Math.max(0, Math.round(tx.amountPaise || 0));
  if (nextKind === 'loan_repayment') {
    const cleanInterest = Math.min(amount, Math.max(0, Math.round(interestPaise ?? 0)));
    return {
      ...tx,
      transactionKind: nextKind,
      interestPaise: cleanInterest,
      principalPaise: amount - cleanInterest,
      ...(counterparty !== undefined ? { counterparty: counterparty.trim() } : {}),
    };
  }

  return {
    ...tx,
    transactionKind: nextKind,
    principalPaise: nextKind === 'expense' ? undefined : amount,
    interestPaise: nextKind === 'expense' ? undefined : 0,
    ...(counterparty !== undefined ? { counterparty: counterparty.trim() } : {}),
  };
}

export function recordLoanRepaymentIdempotent(params: {
  existingTransactions: readonly ExpenseTransaction[];
  repayment: ExpenseTransaction;
  outstandingBorrowedPaise?: number;
}): { ok: boolean; duplicate?: boolean; error?: string; transactions: ExpenseTransaction[] } {
  const { existingTransactions, repayment, outstandingBorrowedPaise } = params;
  if (
    repayment.idempotencyKey &&
    existingTransactions.some(
      (t) => !t.deletedAt && t.idempotencyKey && t.idempotencyKey === repayment.idempotencyKey
    )
  ) {
    return {
      ok: true,
      duplicate: true,
      transactions: [...existingTransactions],
    };
  }

  const amount = Math.max(0, Math.round(repayment.amountPaise || 0));
  const interest = Math.min(amount, Math.max(0, Math.round(repayment.interestPaise ?? 0)));
  const principal = Math.max(0, Math.round(repayment.principalPaise ?? (amount - interest)));

  if (
    typeof outstandingBorrowedPaise === 'number' &&
    outstandingBorrowedPaise > 0 &&
    principal > outstandingBorrowedPaise
  ) {
    return {
      ok: false,
      error: 'Principal repayment cannot exceed outstanding borrowed balance.',
      transactions: [...existingTransactions],
    };
  }

  const normalizedRepayment: ExpenseTransaction = {
    ...repayment,
    transactionKind: 'loan_repayment',
    interestPaise: interest,
    principalPaise: principal,
  };

  return {
    ok: true,
    duplicate: false,
    transactions: [normalizedRepayment, ...existingTransactions],
  };
}
