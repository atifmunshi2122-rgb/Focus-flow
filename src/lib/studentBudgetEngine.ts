import type {
  CurrencyGroupSummary,
  FundingPlan,
  FundingReceipt,
  ReceiptMonthAllocation,
  SavingsMovement,
  StudentAllocationMode,
  StudentBudgetPeriod,
  StudentDashboardSummary,
  StudentExpense,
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
  coverageStartMonth: string;
  coverageMonths: number;
  allocationMode: StudentAllocationMode;
  customAllocations?: ReceiptMonthAllocation[];
}): {
  allocations: ReceiptMonthAllocation[];
  unallocatedAmountMinor: number;
} {
  const received = assertPositiveMinorInt(params.receivedAmountMinor, 'receivedAmountMinor');
  const months = enumerateCoverageMonths(params.coverageStartMonth, params.coverageMonths);

  if (params.allocationMode === 'equal') {
    const base = Math.floor(received / months.length);
    const remainder = received % months.length;
    const allocations = months.map((monthKey, idx) => ({
      monthKey,
      amountMinor: base + (idx < remainder ? 1 : 0),
    }));
    return { allocations, unallocatedAmountMinor: 0 };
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
  if (allocatedSum > received) {
    throw new Error('Custom month allocations cannot exceed receivedAmountMinor');
  }
  return {
    allocations,
    unallocatedAmountMinor: received - allocatedSum,
  };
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
      const remaining = computePeriodUnspent(p);
      if (remaining > 0) total += remaining;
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
  const activePlan =
    plans.find((p) => p.studentId === student.id && p.status === 'active') ?? null;

  const activeReceipts = receipts.filter((r) => r.studentId === student.id && !r.reversedAt);
  const totalReceivedMinor = activeReceipts.reduce((s, r) => s + r.receivedAmountMinor, 0);
  const unallocatedReceiptBalanceMinor = activeReceipts.reduce(
    (s, r) => s + r.unallocatedAmountMinor,
    0
  );

  const studentPeriods = periods.filter((p) => p.studentId === student.id);
  const currentPeriod = studentPeriods.find((p) => p.monthKey === currentMonthKey) ?? null;

  const currentMonthFundedMinor = currentPeriod?.fundedAllocationMinor ?? 0;
  const currentMonthSpendableMinor = currentPeriod ? computePeriodSpendable(currentPeriod) : 0;
  const currentMonthExpensesMinor = currentPeriod?.expensesTotalMinor ?? 0;
  const currentMonthUnspentMinor = currentPeriod ? computePeriodUnspent(currentPeriod) : 0;
  const protectedFutureFundsMinor = computeProtectedFutureFunds(currentMonthKey, studentPeriods);
  const savingsBalanceMinor = computeSavingsBalance(
    savingsMovements.filter((m) => m.studentId === student.id)
  );

  const periodEndingSum = studentPeriods.reduce((s, p) => s + computePeriodUnspent(p), 0);
  const activeExpensesSum = params.expenses
    .filter((e) => e.studentId === student.id && !e.reversedAt)
    .reduce((s, e) => s + e.amountMinorUnits, 0);
  const reconciliationDiffMinor =
    totalReceivedMinor -
    (activeExpensesSum + savingsBalanceMinor + periodEndingSum + unallocatedReceiptBalanceMinor);

  return {
    student,
    activePlan,
    currentMonthKey,
    currentPeriod,
    totalReceivedMinor,
    currentMonthFundedMinor,
    currentMonthSpendableMinor,
    currentMonthExpensesMinor,
    currentMonthUnspentMinor,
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
