import type {
  BudgetAlertItem,
  CurrencyGroupSummary,
  FundingPlan,
  FundingReceipt,
  ReceiptMonthAllocation,
  RecurringExpenseFrequency,
  RecurringExpenseRule,
  SavingsMovement,
  StudentAllocationMode,
  StudentBudgetMode,
  StudentBudgetPeriod,
  StudentDashboardSummary,
  StudentExpense,
  StudentFixedCommitment,
  StudentForecast,
  StudentPlanningMetrics,
  StudentProfile,
} from '../types/studentBudget.ts';

export const MAX_SAFE_MINOR_UNITS = 1_000_000_000_000; // ₹1000 crore / 1e12 minor units

export function assertSafeMinorInt(value: number, fieldName = 'amount'): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > MAX_SAFE_MINOR_UNITS) {
    throw new Error(`${fieldName} must be a non-negative safe integer within bounds`);
  }
  return value;
}

export function assertPositiveMinorInt(value: number, fieldName = 'amount'): number {
  assertSafeMinorInt(value, fieldName);
  if (value <= 0) {
    throw new Error(`${fieldName} must be a positive integer`);
  }
  return value;
}

export function isValidMonthKey(monthKey: string): boolean {
  if (typeof monthKey !== 'string' || !/^\d{4}-\d{2}$/.test(monthKey)) return false;
  const [y, m] = monthKey.split('-').map(Number);
  return y >= 1970 && y <= 2100 && m >= 1 && m <= 12;
}

export function isValidCalendarDate(dateStr: string): boolean {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (y < 1970 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function daysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

export function addMonthsToMonthKey(monthKey: string, deltaMonths: number): string {
  if (!isValidMonthKey(monthKey)) throw new Error(`Invalid monthKey: ${monthKey}`);
  const [y, m] = monthKey.split('-').map(Number);
  const totalMonths = y * 12 + (m - 1) + deltaMonths;
  const nextY = Math.floor(totalMonths / 12);
  const nextM = (totalMonths % 12) + 1;
  return `${String(nextY).padStart(4, '0')}-${String(nextM).padStart(2, '0')}`;
}

export function addMonthsClampedDate(dateStr: string, deltaMonths: number): string {
  if (!isValidCalendarDate(dateStr)) throw new Error(`Invalid calendar date: ${dateStr}`);
  const [y, m, d] = dateStr.split('-').map(Number);
  const targetMonthKey = addMonthsToMonthKey(`${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`, deltaMonths);
  const [ny, nm] = targetMonthKey.split('-').map(Number);
  const clampedDay = Math.min(d, daysInMonth(ny, nm));
  return `${targetMonthKey}-${String(clampedDay).padStart(2, '0')}`;
}

export function enumerateCoverageMonths(startMonthKey: string, coverageMonths: number): string[] {
  if (!isValidMonthKey(startMonthKey)) throw new Error(`Invalid coverageStartMonth: ${startMonthKey}`);
  if (!Number.isSafeInteger(coverageMonths) || coverageMonths < 1 || coverageMonths > 24) {
    throw new Error('coverageMonths must be an integer between 1 and 24');
  }
  return Array.from({ length: coverageMonths }, (_, idx) => addMonthsToMonthKey(startMonthKey, idx));
}

export function allocateReceiptToPeriods(params: {
  receivedAmountMinor: number;
  oneTimeExpensesMinor?: number;
  coverageStartMonth: string;
  coverageMonths: number;
  allocationMode: StudentAllocationMode;
  customAllocations?: ReceiptMonthAllocation[];
}): {
  availableBudgetMinor: number;
  allocations: ReceiptMonthAllocation[];
  unallocatedAmountMinor: number;
} {
  const received = assertPositiveMinorInt(params.receivedAmountMinor, 'receivedAmountMinor');
  const oneTime = assertSafeMinorInt(params.oneTimeExpensesMinor ?? 0, 'oneTimeExpensesMinor');
  if (oneTime > received) {
    throw new Error('One-time expenses cannot exceed receivedAmountMinor');
  }
  const availableBudgetMinor = received - oneTime;
  const months = enumerateCoverageMonths(params.coverageStartMonth, params.coverageMonths);

  if (params.allocationMode === 'equal') {
    const base = Math.floor(availableBudgetMinor / months.length);
    const remainder = availableBudgetMinor % months.length;
    const allocations = months.map((monthKey, idx) => ({
      monthKey,
      amountMinor: base + (idx < remainder ? 1 : 0),
    }));
    return { availableBudgetMinor, allocations, unallocatedAmountMinor: 0 };
  }

  const custom = params.customAllocations ?? [];
  const byMonth = new Map<string, number>();
  for (const entry of custom) {
    if (!months.includes(entry.monthKey)) {
      throw new Error(`Allocation month ${entry.monthKey} is outside coverage period`);
    }
    if (byMonth.has(entry.monthKey)) {
      throw new Error(`Duplicate custom allocation for month ${entry.monthKey}`);
    }
    byMonth.set(entry.monthKey, assertSafeMinorInt(entry.amountMinor, `allocation.${entry.monthKey}`));
  }

  const allocations = months.map((monthKey) => ({
    monthKey,
    amountMinor: byMonth.get(monthKey) ?? 0,
  }));
  const allocatedSum = allocations.reduce((sum, a) => sum + a.amountMinor, 0);
  if (allocatedSum > availableBudgetMinor) {
    throw new Error('Custom month allocations cannot exceed availableBudgetMinor');
  }
  return {
    availableBudgetMinor,
    allocations,
    unallocatedAmountMinor: availableBudgetMinor - allocatedSum,
  };
}

/**
 * Recomputes beginningCarryForwardMinor and endingUnspentMinor across all periods
 * in chronological order so unused positive balance from Month K automatically
 * carries forward to Month K+1 without creating money from negative balances.
 */
export function recomputePeriodsWithAutoCarryForward(
  periods: readonly StudentBudgetPeriod[]
): StudentBudgetPeriod[] {
  const sorted = [...periods].sort((a, b) => a.monthKey.localeCompare(b.monthKey));
  let carryIn = 0;
  return sorted.map((p) => {
    const next: StudentBudgetPeriod = {
      ...p,
      beginningCarryForwardMinor: carryIn,
    };
    const remaining = computePeriodUnspent(next);
    next.endingUnspentMinor = remaining;
    // Positive unused balance carries forward unless explicitly disabled on close; negative overspend never creates money
    carryIn = next.carryForwardDisabled ? 0 : remaining > 0 ? remaining : 0;
    return next;
  });
}

export function computePeriodSpendable(period: Pick<
  StudentBudgetPeriod,
  'fundedAllocationMinor' | 'beginningCarryForwardMinor' | 'approvedTransfersInMinor' | 'approvedTransfersOutMinor'
>): number {
  return (
    period.fundedAllocationMinor +
    period.beginningCarryForwardMinor +
    period.approvedTransfersInMinor -
    period.approvedTransfersOutMinor
  );
}

export function computePeriodUnspent(period: Pick<
  StudentBudgetPeriod,
  | 'fundedAllocationMinor'
  | 'beginningCarryForwardMinor'
  | 'approvedTransfersInMinor'
  | 'approvedTransfersOutMinor'
  | 'expensesTotalMinor'
  | 'savingsTransfersOutMinor'
>): number {
  return computePeriodSpendable(period) - period.expensesTotalMinor - period.savingsTransfersOutMinor;
}

export interface PeriodCommitmentBreakdown {
  monthKey: string;
  baseAllocationMinor: number;
  carryForwardMinor: number;
  totalAvailableMinor: number;
  unpaidCommitmentReserveMinor: number;
  paidCommitmentExpensesMinor: number;
  otherExpensesMinor: number;
  actualExpensesPaidMinor: number;
  flexibleSpendingAvailableMinor: number;
  remainingBalanceMinor: number;
}

/**
 * Computes the month-specific allocation, unpaid commitment reserve, paid
 * commitment expenses, and flexible spending headroom without double-counting
 * paid commitments against unpaid reserves.
 */
export function computePeriodCommitmentBreakdown(params: {
  period: StudentBudgetPeriod;
  expenses: readonly StudentExpense[];
  commitments: readonly StudentFixedCommitment[];
}): PeriodCommitmentBreakdown {
  const { period, expenses, commitments } = params;
  const totalAvailableMinor = computePeriodSpendable(period);
  const unpaidCommitmentReserveMinor = commitments
    .filter((c) => c.status === 'unpaid' && c.dueDate.slice(0, 7) === period.monthKey)
    .reduce((sum, c) => sum + c.amountMinor, 0);

  let paidCommitmentExpensesMinor = 0;
  let otherExpensesMinor = 0;
  for (const exp of expenses) {
    if (exp.reversedAt || exp.periodId !== period.monthKey) continue;
    if (exp.expenseKind === 'fixed_commitment') {
      paidCommitmentExpensesMinor += exp.amountMinorUnits;
    } else {
      otherExpensesMinor += exp.amountMinorUnits;
    }
  }

  const actualExpensesPaidMinor = period.expensesTotalMinor;
  const flexibleSpendingAvailableMinor = Math.max(
    0,
    totalAvailableMinor - unpaidCommitmentReserveMinor - actualExpensesPaidMinor
  );
  const remainingBalanceMinor = computePeriodUnspent(period);

  return {
    monthKey: period.monthKey,
    baseAllocationMinor: period.fundedAllocationMinor,
    carryForwardMinor: period.beginningCarryForwardMinor,
    totalAvailableMinor,
    unpaidCommitmentReserveMinor,
    paidCommitmentExpensesMinor,
    otherExpensesMinor,
    actualExpensesPaidMinor,
    flexibleSpendingAvailableMinor,
    remainingBalanceMinor,
  };
}

export function reconcilePeriod(period: StudentBudgetPeriod): number {
  const lhs =
    period.beginningCarryForwardMinor +
    period.fundedAllocationMinor +
    period.approvedTransfersInMinor;
  const rhs =
    period.expensesTotalMinor +
    period.savingsTransfersOutMinor +
    period.approvedTransfersOutMinor +
    period.endingUnspentMinor;
  return lhs - rhs;
}

export function computeProtectedFutureFunds(
  currentMonthKey: string,
  periods: readonly StudentBudgetPeriod[]
): number {
  if (!isValidMonthKey(currentMonthKey)) throw new Error(`Invalid currentMonthKey: ${currentMonthKey}`);
  let total = 0;
  for (const p of periods) {
    if (p.monthKey > currentMonthKey) {
      // Base funded allocations for upcoming months (excluding carry-in from current month)
      const baseRemaining = p.fundedAllocationMinor + p.approvedTransfersInMinor - p.approvedTransfersOutMinor - p.expensesTotalMinor - p.savingsTransfersOutMinor;
      if (baseRemaining > 0) total += baseRemaining;
    }
  }
  return total;
}

export function computeSavingsBalance(movements: readonly SavingsMovement[]): number {
  let balance = 0;
  for (const m of movements) {
    if (m.reversedAt) continue;
    if (m.type === 'deposit') balance += m.amountMinorUnits;
    else balance -= m.amountMinorUnits;
  }
  return balance;
}

export function selectSingleActivePlan(
  plans: readonly FundingPlan[],
  studentId?: string
): FundingPlan | null {
  const active = plans.filter(
    (p) => p.status === 'active' && (studentId === undefined || p.studentId === studentId)
  );
  if (active.length === 0) return null;
  if (active.length === 1) return active[0];
  return [...active].sort((a, b) => {
    const uCmp = (b.updatedAt || '').localeCompare(a.updatedAt || '');
    if (uCmp !== 0) return uCmp;
    const cCmp = (b.createdAt || '').localeCompare(a.createdAt || '');
    if (cCmp !== 0) return cCmp;
    return b.id.localeCompare(a.id);
  })[0];
}

export function computeStudentSummary(params: {
  student: StudentProfile;
  plans: readonly FundingPlan[];
  receipts: readonly FundingReceipt[];
  periods: readonly StudentBudgetPeriod[];
  expenses: readonly StudentExpense[];
  savingsMovements: readonly SavingsMovement[];
  currentMonthKey: string;
}): StudentDashboardSummary {
  const { student, plans, receipts, periods, savingsMovements, currentMonthKey } = params;
  const activePlan = selectSingleActivePlan(plans, student.id);

  const activeReceipts = receipts.filter((r) => r.studentId === student.id && !r.reversedAt);
  const totalReceivedMinor = activeReceipts.reduce((s, r) => s + r.receivedAmountMinor, 0);
  const totalOneTimeExpensesMinor = activeReceipts.reduce(
    (s, r) => s + (r.oneTimeExpensesMinor ?? 0),
    0
  );
  const unallocatedReceiptBalanceMinor = activeReceipts.reduce(
    (s, r) => s + r.unallocatedAmountMinor,
    0
  );

  const studentPeriods = recomputePeriodsWithAutoCarryForward(
    periods.filter((p) => p.studentId === student.id)
  );
  const currentPeriod = studentPeriods.find((p) => p.monthKey === currentMonthKey) ?? null;
  const nextMonthKey = addMonthsToMonthKey(currentMonthKey, 1);
  const nextPeriod = studentPeriods.find((p) => p.monthKey === nextMonthKey) ?? null;

  const currentMonthFundedMinor = currentPeriod?.fundedAllocationMinor ?? 0;
  const currentMonthCarryForwardMinor = currentPeriod?.beginningCarryForwardMinor ?? 0;
  const currentMonthSpendableMinor = currentPeriod ? computePeriodSpendable(currentPeriod) : 0;
  const currentMonthExpensesMinor = currentPeriod?.expensesTotalMinor ?? 0;
  const currentMonthUnspentMinor = currentPeriod ? computePeriodUnspent(currentPeriod) : 0;
  const nextMonthProjectedBudgetMinor = nextPeriod
    ? computePeriodSpendable(nextPeriod)
    : Math.max(0, currentMonthUnspentMinor);
  const protectedFutureFundsMinor = computeProtectedFutureFunds(currentMonthKey, studentPeriods);
  const savingsBalanceMinor = computeSavingsBalance(
    savingsMovements.filter((m) => m.studentId === student.id)
  );

  const totalRegularExpensesMinor = params.expenses
    .filter((e) => e.studentId === student.id && !e.reversedAt)
    .reduce((s, e) => s + e.amountMinorUnits, 0);
  const externalSavingsWithdrawalsMinor = savingsMovements
    .filter((m) => m.studentId === student.id && !m.reversedAt && m.type === 'withdrawal' && !m.periodId)
    .reduce((s, m) => s + m.amountMinorUnits, 0);
  const totalRemainingMoneyMinor =
    totalReceivedMinor -
    totalOneTimeExpensesMinor -
    totalRegularExpensesMinor -
    savingsBalanceMinor -
    externalSavingsWithdrawalsMinor;
  const emergencyReserveMinor = student.emergencyReserveMinor ?? 0;
  const spendableAfterReserveMinor = totalRemainingMoneyMinor - emergencyReserveMinor;

  // Exact ledger reconciliation:
  // Total Received = One-Time Expenses + Regular Expenses + Savings Balance
  //   + External Savings Withdrawals (not returned to monthly allowance)
  //   + Sum(period funded + transfersIn - transfersOut - expenses - savingsOut) + Unallocated
  const periodNetSum = studentPeriods.reduce(
    (s, p) =>
      s +
      (p.fundedAllocationMinor +
        p.approvedTransfersInMinor -
        p.approvedTransfersOutMinor -
        p.expensesTotalMinor -
        p.savingsTransfersOutMinor),
    0
  );
  const reconciliationDiffMinor =
    totalReceivedMinor -
    (totalOneTimeExpensesMinor +
      totalRegularExpensesMinor +
      savingsBalanceMinor +
      externalSavingsWithdrawalsMinor +
      periodNetSum +
      unallocatedReceiptBalanceMinor);

  return {
    student,
    activePlan,
    currentMonthKey,
    currentPeriod,
    totalReceivedMinor,
    totalOneTimeExpensesMinor,
    totalRegularExpensesMinor,
    totalRemainingMoneyMinor,
    emergencyReserveMinor,
    spendableAfterReserveMinor,
    currentMonthFundedMinor,
    currentMonthCarryForwardMinor,
    currentMonthSpendableMinor,
    currentMonthExpensesMinor,
    currentMonthUnspentMinor,
    nextMonthProjectedBudgetMinor,
    protectedFutureFundsMinor,
    unallocatedReceiptBalanceMinor,
    savingsBalanceMinor,
    expectedNextReceiptDate: activePlan?.expectedNextReceiptDate ?? null,
    expectedNextReceiptAmountMinor: activePlan
      ? activePlan.plannedMonthlyAmountMinor * activePlan.coverageMonths
      : 0,
    reconciliationDiffMinor,
  };
}

export type BudgetAlertLevel = 'ok' | 'warning_80' | 'budget_100' | 'overspent_100';

export interface YearlyStudentReportRow {
  year: string;
  monthCount: number;
  fundedMinor: number;
  expensesMinor: number;
  savingsOutMinor: number;
  netRemainingMinor: number;
}

export function evaluateBudgetThreshold(
  spendableMinor: number,
  expensesMinor: number
): { level: BudgetAlertLevel; usagePercent: number } {
  if (spendableMinor <= 0) {
    return {
      level: expensesMinor > 0 ? 'overspent_100' : 'ok',
      usagePercent: expensesMinor > 0 ? 100 : 0,
    };
  }
  const rawPct = Math.round((expensesMinor / spendableMinor) * 100);
  if (expensesMinor > spendableMinor) {
    return { level: 'overspent_100', usagePercent: Math.max(101, rawPct) };
  }
  if (expensesMinor === spendableMinor) {
    return { level: 'budget_100', usagePercent: 100 };
  }
  const usagePercent = Math.min(99, rawPct);
  if (expensesMinor * 100 >= spendableMinor * 80) {
    return { level: 'warning_80', usagePercent };
  }
  return { level: 'ok', usagePercent };
}

export function buildYearlyStudentReport(
  periods: readonly StudentBudgetPeriod[]
): YearlyStudentReportRow[] {
  const byYear = new Map<string, YearlyStudentReportRow>();
  for (const p of periods) {
    const year = p.monthKey.slice(0, 4);
    const cur = byYear.get(year) ?? {
      year,
      monthCount: 0,
      fundedMinor: 0,
      expensesMinor: 0,
      savingsOutMinor: 0,
      netRemainingMinor: 0,
    };
    cur.monthCount += 1;
    cur.fundedMinor += p.fundedAllocationMinor;
    cur.expensesMinor += p.expensesTotalMinor;
    cur.savingsOutMinor += p.savingsTransfersOutMinor;
    cur.netRemainingMinor +=
      p.fundedAllocationMinor +
      p.approvedTransfersInMinor -
      p.approvedTransfersOutMinor -
      p.expensesTotalMinor -
      p.savingsTransfersOutMinor;
    byYear.set(year, cur);
  }
  return Array.from(byYear.values()).sort((a, b) => a.year.localeCompare(b.year));
}

export function addDaysToDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function advanceRecurringDueDate(
  currentDueDate: string,
  frequency: RecurringExpenseFrequency,
  intervalDays?: number
): string {
  if (frequency === 'weekly') return addDaysToDate(currentDueDate, 7);
  if (frequency === 'monthly') return addMonthsClampedDate(currentDueDate, 1);
  if (frequency === 'quarterly') return addMonthsClampedDate(currentDueDate, 3);
  return addDaysToDate(currentDueDate, Math.max(1, intervalDays ?? 30));
}

const ROLLING_FORECAST_WINDOW_DAYS = 30;
const MIN_HISTORY_DAYS_FOR_RELIABLE_FORECAST = 7;

export function computeStudentForecast(params: {
  summary: StudentDashboardSummary;
  periods: readonly StudentBudgetPeriod[];
  expenses: readonly StudentExpense[];
  todayDate: string;
}): StudentForecast {
  const { summary, periods, expenses, todayDate } = params;
  const windowStartDate = addDaysToDate(todayDate, -(ROLLING_FORECAST_WINDOW_DAYS - 1));

  // Exclude reversed, missing-date, and future-dated expenses from historical burn rate
  const validHistorical = expenses.filter(
    (e) =>
      !e.reversedAt &&
      typeof e.date === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(e.date) &&
      e.date <= todayDate
  );

  const windowExpenses = validHistorical.filter((e) => e.date >= windowStartDate);
  const variableWindowExpenses = windowExpenses.filter(
    (e) => e.expenseKind !== 'fixed_commitment' && e.expenseKind !== 'recurring'
  );
  const recurringAndFixedWindowExpenses = windowExpenses.filter(
    (e) => e.expenseKind === 'fixed_commitment' || e.expenseKind === 'recurring'
  );

  const variableSpendingWindowMinor = variableWindowExpenses.reduce((s, e) => s + e.amountMinorUnits, 0);
  const recurringAndFixedWindowMinor = recurringAndFixedWindowExpenses.reduce(
    (s, e) => s + e.amountMinorUnits,
    0
  );

  let historyDaysCount = 0;
  if (windowExpenses.length > 0) {
    const earliest = windowExpenses.reduce(
      (min, e) => (e.date < min ? e.date : min),
      windowExpenses[0].date
    );
    const msDiff = Date.parse(`${todayDate}T00:00:00Z`) - Date.parse(`${earliest}T00:00:00Z`);
    const days = Math.floor(msDiff / 86_400_000) + 1;
    historyDaysCount = Math.max(1, Math.min(ROLLING_FORECAST_WINDOW_DAYS, Number.isFinite(days) ? days : 1));
  }

  const activeSpendDaysCount = new Set(
    variableWindowExpenses.filter((e) => e.amountMinorUnits > 0).map((e) => e.date)
  ).size;

  const hasSufficientHistory =
    windowExpenses.length > 0 && historyDaysCount >= MIN_HISTORY_DAYS_FOR_RELIABLE_FORECAST;

  const confidence: StudentForecast['confidence'] = !hasSufficientHistory
    ? 'insufficient'
    : historyDaysCount >= 30
      ? 'high'
      : historyDaysCount >= 14
        ? 'medium'
        : 'low';

  const confidenceReason =
    windowExpenses.length === 0
      ? 'No spending history yet. Add expenses to build a rolling forecast.'
      : !hasSufficientHistory
        ? `Insufficient spending history (${historyDaysCount} of ${MIN_HISTORY_DAYS_FOR_RELIABLE_FORECAST} days). A single day or short burst is not extrapolated across future months.`
        : `Based on a ${historyDaysCount}-day rolling window (${activeSpendDaysCount} active spend day${activeSpendDaysCount === 1 ? '' : 's'}).`;

  const variableDailyMinor =
    historyDaysCount > 0 ? Math.round(variableSpendingWindowMinor / historyDaysCount) : 0;

  const activeMonthsInWindow = Math.max(
    1,
    new Set(windowExpenses.map((e) => e.periodId)).size
  );
  // Overall daily burn includes variable spending + amortized fixed/recurring obligations (without double-counting)
  const fixedAndRecurringDailyMinor =
    historyDaysCount > 0
      ? Math.round(recurringAndFixedWindowMinor / Math.max(30, historyDaysCount))
      : 0;
  const averageDailySpendingMinor = variableDailyMinor + fixedAndRecurringDailyMinor;

  const averageMonthlySpendingMinor = hasSufficientHistory
    ? Math.round(
        variableDailyMinor * 30 +
          recurringAndFixedWindowMinor / activeMonthsInWindow
      )
    : variableSpendingWindowMinor + recurringAndFixedWindowMinor;

  const activeSpendableTotalMinor = Math.max(0, summary.spendableAfterReserveMinor);
  const estimatedRemainingDays = !hasSufficientHistory
    ? null
    : averageDailySpendingMinor > 0
      ? Math.floor(activeSpendableTotalMinor / averageDailySpendingMinor)
      : null;

  const [ty, tm, td] = todayDate.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  const remainingDaysInMonth = Math.max(0, daysInMonth - td);

  const projectedEndOfMonthBalanceMinor = hasSufficientHistory
    ? summary.currentMonthUnspentMinor - averageDailySpendingMinor * remainingDaysInMonth
    : summary.currentMonthUnspentMinor;

  const futureMonthsCount = periods.filter(
    (p) => p.monthKey > summary.currentMonthKey && p.status !== 'closed'
  ).length;
  const projectedFullDurationRemainingMinor = hasSufficientHistory
    ? summary.totalRemainingMoneyMinor -
      averageDailySpendingMinor * remainingDaysInMonth -
      averageMonthlySpendingMinor * futureMonthsCount
    : summary.totalRemainingMoneyMinor;

  return {
    averageDailySpendingMinor,
    averageMonthlySpendingMinor,
    estimatedRemainingDays,
    projectedEndOfMonthBalanceMinor,
    projectedFullDurationRemainingMinor,
    activeSpendableTotalMinor,
    confidence,
    hasSufficientHistory,
    historyDaysCount,
    activeSpendDaysCount,
    rollingWindowDays: ROLLING_FORECAST_WINDOW_DAYS,
    variableSpendingWindowMinor,
    recurringAndFixedWindowMinor,
    confidenceReason,
  };
}

export function computeCategoryBreakdown(
  expenses: readonly StudentExpense[]
): Array<{ categoryName: string; totalMinor: number; count: number; percent: number }> {
  const active = expenses.filter((e) => !e.reversedAt);
  const grandTotal = active.reduce((s, e) => s + e.amountMinorUnits, 0);
  const byCat = new Map<string, { totalMinor: number; count: number }>();
  for (const e of active) {
    const cur = byCat.get(e.categoryName) ?? { totalMinor: 0, count: 0 };
    cur.totalMinor += e.amountMinorUnits;
    cur.count += 1;
    byCat.set(e.categoryName, cur);
  }
  return Array.from(byCat.entries())
    .map(([categoryName, data]) => ({
      categoryName,
      totalMinor: data.totalMinor,
      count: data.count,
      percent: grandTotal > 0 ? Math.round((data.totalMinor / grandTotal) * 100) : 0,
    }))
    .sort((a, b) => b.totalMinor - a.totalMinor);
}

export function computeStudentAlerts(params: {
  summary: StudentDashboardSummary;
  recurringRules: readonly RecurringExpenseRule[];
  todayDate: string;
}): BudgetAlertItem[] {
  const { summary, recurringRules, todayDate } = params;
  const alerts: BudgetAlertItem[] = [];
  const threshold = evaluateBudgetThreshold(
    summary.currentMonthSpendableMinor,
    summary.currentMonthExpensesMinor
  );

  if (threshold.level === 'overspent_100') {
    alerts.push({
      id: `alert_overspent_${summary.currentMonthKey}`,
      kind: 'overspent',
      severity: 'danger',
      title: 'Overspending Alert (100%+)',
      message: `${summary.currentMonthKey} spending reached ${threshold.usagePercent}% of available monthly budget. Future months remain protected.`,
    });
  } else if (threshold.level === 'budget_100') {
    alerts.push({
      id: `alert_100_${summary.currentMonthKey}`,
      kind: 'budget_100',
      severity: 'warning',
      title: '100% Monthly Budget Used',
      message: `${summary.currentMonthKey} has reached 100% of its available monthly budget.`,
    });
  } else if (threshold.level === 'warning_80') {
    alerts.push({
      id: `alert_80_${summary.currentMonthKey}`,
      kind: 'budget_80',
      severity: 'warning',
      title: '80% Budget Warning',
      message: `${summary.currentMonthKey} spending is at ${threshold.usagePercent}% of your available monthly budget.`,
    });
  }

  if (
    summary.totalReceivedMinor > 0 &&
    summary.currentMonthFundedMinor > 0 &&
    summary.spendableAfterReserveMinor <= Math.round(summary.currentMonthFundedMinor * 0.2)
  ) {
    alerts.push({
      id: `alert_low_balance_${summary.student.id}`,
      kind: 'low_balance',
      severity: summary.spendableAfterReserveMinor <= 0 ? 'danger' : 'warning',
      title: 'Low Spendable Balance',
      message: 'Spendable funds after Emergency Reserve are below 20% of one monthly allocation.',
    });
  }

  if (
    summary.emergencyReserveMinor > 0 &&
    summary.totalRemainingMoneyMinor < summary.emergencyReserveMinor
  ) {
    alerts.push({
      id: `alert_emergency_${summary.student.id}`,
      kind: 'emergency_reserve',
      severity: 'danger',
      title: 'Emergency Reserve Dipped',
      message: 'Total remaining funds are below your configured Emergency Reserve target.',
    });
  }

  const reminderHorizon = addDaysToDate(todayDate, 3);
  for (const rule of recurringRules) {
    if (
      rule.status === 'active' &&
      (!rule.endDate || rule.nextDueDate <= rule.endDate) &&
      rule.nextDueDate <= reminderHorizon &&
      rule.lastConfirmedDueDate !== rule.nextDueDate
    ) {
      alerts.push({
        id: `alert_rec_${rule.id}_${rule.nextDueDate}`,
        kind: 'recurring_due',
        severity: rule.nextDueDate <= todayDate ? 'warning' : 'info',
        title: `Upcoming Bill: ${rule.title}`,
        message: `Due ${rule.nextDueDate} (${rule.categoryName}). Confirm payment to record expense.`,
      });
    }
  }

  return alerts;
}

export function getMonthEndDate(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${monthKey}-${String(lastDay).padStart(2, '0')}`;
}

export function computeRemainingCalendarDays(todayDate: string, endDate: string): number {
  const startMs = Date.parse(`${todayDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return 0;
  return Math.floor((endMs - startMs) / 86_400_000) + 1;
}

export function computeStudentPlanningMetrics(params: {
  summary: StudentDashboardSummary;
  periods: readonly StudentBudgetPeriod[];
  commitments: readonly StudentFixedCommitment[];
  todayDate: string;
}): StudentPlanningMetrics {
  const { summary, periods, commitments, todayDate } = params;
  const student = summary.student;
  const budgetMode: StudentBudgetMode = student.budgetMode ?? 'monthly_allocation';
  const sortedPeriods = [...periods].sort((a, b) => a.monthKey.localeCompare(b.monthKey));
  const planningStartMonth =
    student.planningStartMonth ??
    sortedPeriods[0]?.monthKey ??
    summary.currentMonthKey;
  const planningDurationMonths = Math.max(
    1,
    student.planningDurationMonths ??
      summary.activePlan?.coverageMonths ??
      (sortedPeriods.length || 1)
  );
  const endMonthKey =
    student.planningDurationMonths
      ? addMonthsToMonthKey(planningStartMonth, planningDurationMonths - 1)
      : sortedPeriods.length > 0 && sortedPeriods[sortedPeriods.length - 1].monthKey >= planningStartMonth
        ? sortedPeriods[sortedPeriods.length - 1].monthKey
        : addMonthsToMonthKey(planningStartMonth, planningDurationMonths - 1);
  const planningStartDate = `${planningStartMonth}-01`;
  const planningEndDate = getMonthEndDate(endMonthKey);
  const rawRemainingDays = computeRemainingCalendarDays(todayDate, planningEndDate);
  const planStatus: StudentPlanningMetrics['planStatus'] =
    todayDate < planningStartDate
      ? 'upcoming'
      : rawRemainingDays === 0
        ? 'expired'
        : todayDate === planningEndDate
          ? 'ending_today'
          : 'active';
  const remainingDaysInPlan = planStatus === 'expired' ? 0 : Math.max(1, rawRemainingDays);

  const unpaidCommitmentsMinor = commitments
    .filter((c) => c.status === 'unpaid')
    .reduce((sum, c) => sum + c.amountMinor, 0);

  const availableDiscretionaryMinor = Math.max(
    0,
    summary.totalRemainingMoneyMinor - unpaidCommitmentsMinor - summary.emergencyReserveMinor
  );

  // Count remaining active/upcoming months from currentMonthKey through endMonthKey
  const remainingMonths =
    planStatus === 'expired'
      ? 0
      : Math.max(
          1,
          periods.filter(
            (p) => p.monthKey >= summary.currentMonthKey && p.monthKey <= endMonthKey && p.status !== 'closed'
          ).length || planningDurationMonths
        );

  const recommendedMonthlyMinor =
    planStatus === 'expired' || remainingMonths === 0
      ? 0
      : budgetMode === 'full_balance'
        ? Math.floor(availableDiscretionaryMinor / remainingMonths)
        : summary.currentMonthSpendableMinor > 0
          ? summary.currentMonthSpendableMinor
          : Math.floor(availableDiscretionaryMinor / remainingMonths);

  const recommendedDailyMinor =
    planStatus === 'expired' || remainingDaysInPlan === 0
      ? 0
      : Math.floor(availableDiscretionaryMinor / remainingDaysInPlan);
  const finalMonthRoundingMinor =
    planStatus === 'expired' || remainingMonths === 0
      ? 0
      : availableDiscretionaryMinor - Math.floor(availableDiscretionaryMinor / remainingMonths) * (remainingMonths - 1);

  return {
    budgetMode,
    planningDurationMonths,
    planningStartMonth,
    planningEndDate,
    planStatus,
    remainingDaysInPlan,
    unpaidCommitmentsMinor,
    availableDiscretionaryMinor,
    recommendedMonthlyMinor,
    recommendedDailyMinor,
    finalMonthRoundingMinor,
  };
}

export function buildCombinedCurrencyOverview(
  summaries: readonly StudentDashboardSummary[]
): CurrencyGroupSummary[] {
  const byCurrency = new Map<CurrencyGroupSummary['currencyCode'], CurrencyGroupSummary>();
  for (const s of summaries) {
    if (s.student.status === 'archived') continue;
    const code = s.student.currencyCode;
    const cur = byCurrency.get(code) ?? {
      currencyCode: code,
      studentCount: 0,
      totalReceivedMinor: 0,
      totalCurrentSpendableMinor: 0,
      totalCurrentExpensesMinor: 0,
      totalProtectedFutureMinor: 0,
      totalSavingsBalanceMinor: 0,
    };
    cur.studentCount += 1;
    cur.totalReceivedMinor += s.totalReceivedMinor;
    cur.totalCurrentSpendableMinor += s.currentMonthSpendableMinor;
    cur.totalCurrentExpensesMinor += s.currentMonthExpensesMinor;
    cur.totalProtectedFutureMinor += s.protectedFutureFundsMinor;
    cur.totalSavingsBalanceMinor += s.savingsBalanceMinor;
    byCurrency.set(code, cur);
  }
  return Array.from(byCurrency.values());
}
