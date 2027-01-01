/**
 * Virus — Smart Daily Allowance & Auto Savings Accounting Engine
 *
 * Strictly deterministic, timezone-aware (Asia/Kolkata), integer-paise financial engine.
 *
 * Core Invariants:
 * 1. Cycle renews on the 1st of every month in Asia/Kolkata.
 * 2. New month ALWAYS starts at ₹0.00 — previous month's unallocated money NEVER rolls over.
 * 3. Monthly allowance is NEVER added automatically — user manually logs deposits.
 * 4. Integrates directly with existing ExpenseTransaction[] records (zero duplicate expense system).
 * 5. Daily Spending Wallet receives up to the configured daily budget from Unallocated Monthly Balance.
 * 6. End-of-day unused daily allocation is transferred atomically to the persistent Auto Savings Vault.
 * 7. Core Reconciliation Equation (every paise accounted for, zero double-counting):
 *      (Monthly Deposits + Savings Withdrawals)
 *        === Monthly Expenses + Swept Auto Savings + Today's Daily Wallet Remaining + Unallocated Balance + Reserved Bills
 * 8. Overspending deducts from Unallocated Monthly Balance (never from Savings Vault), with optional next-day deduction.
 */

import type { ExpenseTransaction } from '../types/index.ts';
import { getOrdinarySpendingPaise } from './loanClassificationEngine.ts';

export const ALLOWANCE_TIMEZONE = 'Asia/Kolkata';

export type DistributionMode = 'fixed' | 'smart';

export type OverspendingMode = 'smart_auto_adjust' | 'next_day_adjustment' | 'fixed_daily_budget';

export interface AllowanceDeposit {
  id: string;
  monthKey: string; // 'YYYY-MM'
  amountPaise: number; // positive integer paise
  date: string; // 'YYYY-MM-DD'
  note: string;
  idempotencyKey: string;
  createdAt: string; // ISO timestamp
}

export interface DailyAllocationRecord {
  date: string; // 'YYYY-MM-DD'
  monthKey: string; // 'YYYY-MM'
  allocatedPaise: number; // paise allocated to Daily Spending Wallet
  overspendCarryoverDeductedPaise: number;
  closed: boolean;
  sweptToSavingsPaise: number; // internal transfer to Savings Vault on close
  overspendPaise: number; // max(0, spentPaise - allocatedPaise)
  createdAt: string;
  closedAt?: string;
}

export type SavingsTransactionType = 'daily_auto_sweep' | 'manual_deposit' | 'withdrawal';

export interface SavingsTransaction {
  id: string;
  type: SavingsTransactionType;
  amountPaise: number; // positive integer paise
  date: string; // 'YYYY-MM-DD'
  monthKey: string; // 'YYYY-MM'
  note: string;
  creditToMonthlyAllowance?: boolean;
  idempotencyKey: string;
  createdAt: string;
}

export function isWithdrawalCreditedToAllowance(
  tx: Pick<SavingsTransaction, 'type' | 'creditToMonthlyAllowance'>
): boolean {
  return tx.type === 'withdrawal' && tx.creditToMonthlyAllowance !== false;
}

export interface SavingsVaultState {
  balancePaise: number;
  goalPaise: number;
  goalTitle: string;
  transactions: SavingsTransaction[];
}

export interface AllowanceBudgetConfig {
  mode: DistributionMode;
  fixedDailyBudgetPaise: number;
  overspendingMode: OverspendingMode;
  deductOverspendingFromNextDay: boolean;
  excludeFixedAndBillsFromDailyLimit: boolean;
  reservedBillsPaise: number;
}

export interface ClosedMonthSummary {
  monthKey: string;
  label: string;
  totalReceivedPaise: number;
  totalSpentPaise: number;
  unusedPaise: number;
  totalDailySavingsPaise?: number;
  totalManualSavingsPaise?: number;
  totalWithdrawalsPaise?: number;
  remainingUnallocatedPaise?: number;
  avgDailySpendPaise?: number;
  budgetAdherencePct?: number;
  depositCount: number;
  expenseCount: number;
  transactionCount: number;
  closedAt: string;
}

export interface MonthlyAllowanceLedger {
  schemaVersion: 1 | 2;
  userId: string;
  activeMonthKey: string;
  deposits: AllowanceDeposit[];
  closedMonths: Record<string, ClosedMonthSummary>;
  budgetConfig?: AllowanceBudgetConfig;
  dailyAllocations?: Record<string, DailyAllocationRecord>;
  savingsVault?: SavingsVaultState;
  updatedAt: string;
}

export interface MonthAccountingSummary {
  monthKey: string;
  label: string;
  isCurrent: boolean;
  isClosed: boolean;
  totalReceivedPaise: number;
  totalSpentPaise: number;
  unusedPaise: number; // totalReceivedPaise - totalSpentPaise
  totalDailySavingsPaise: number;
  totalManualSavingsPaise: number;
  totalWithdrawalsPaise: number;
  remainingUnallocatedPaise: number;
  avgDailySpendPaise: number;
  budgetAdherencePct: number;
  depositCount: number;
  expenseCount: number;
  transactionCount: number;
  deposits: AllowanceDeposit[];
  expenses: ExpenseTransaction[];
  closedAt?: string;
}

export interface SmartWarning {
  id: string;
  severity: 'info' | 'success' | 'warning' | 'danger';
  message: string;
}

export interface SmartAllowanceDashboardSnapshot {
  todayKey: string;
  currentMonthKey: string;
  daysInMonth: number;
  dayOfMonth: number;
  daysRemainingInMonth: number; // inclusive of today
  daysRemainingAfterToday: number;
  budgetConfig: AllowanceBudgetConfig;
  overspendingMode: OverspendingMode;
  adjustedDailyRecommendationPaise: number;
  tomorrowProjectedDeductionPaise: number;
  pendingCarryoverPaise: number;
  overspendGuidanceMessage: string;
  // Core Monthly Balances
  totalReceivedPaise: number;
  totalWithdrawalsInMonthPaise: number;
  totalSpentPaise: number;
  totalSweptSavingsInMonthPaise: number;
  reservedBillsPaise: number;
  unallocatedMonthlyPaise: number;
  spendableMonthlyPaise: number; // unallocatedMonthlyPaise + dailyRemainingPaise
  // Daily Budget & Wallet
  configuredDailyBudgetPaise: number;
  smartSuggestedDailyBudgetPaise: number;
  todayAllocatedPaise: number;
  todaySpentPaise: number;
  todayFixedSpentPaise: number;
  monthFixedSpentPaise: number;
  todayRemainingPaise: number;
  todayProjectedSavingsPaise: number;
  todayOverspendPaise: number;
  dailyProgressPct: number;
  // Money Runway
  budgetCoverageDays: number; // Spendable Monthly Balance / Daily Budget
  avgDailySpendPaise: number; // Actual avg daily spend across elapsed days
  actualRunwayDays: number | null; // Spendable Monthly Balance / avgDailySpendPaise
  hasSufficientRunwayHistory: boolean;
  runwayHistoryDays: number;
  willExhaustBeforeMonthEnd: boolean;
  // Savings Vault
  savingsVaultBalancePaise: number;
  savingsGoalPaise: number;
  savingsGoalTitle: string;
  todaySavingsPaise: number;
  weekSavingsPaise: number;
  monthSavingsPaise: number;
  previousMonthsSavingsPaise: number;
  savingsHistory: SavingsTransaction[];
  // Reconciliation Check
  reconciliationDiffPaise: number;
  warnings: SmartWarning[];
  // Standard monthly summaries
  currentMonth: MonthAccountingSummary;
  previousMonth: MonthAccountingSummary;
  history: MonthAccountingSummary[];
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function defaultBudgetConfig(): AllowanceBudgetConfig {
  return {
    mode: 'fixed',
    fixedDailyBudgetPaise: 0,
    overspendingMode: 'smart_auto_adjust',
    deductOverspendingFromNextDay: false,
    excludeFixedAndBillsFromDailyLimit: true,
    reservedBillsPaise: 0,
  };
}

export function defaultSavingsVault(): SavingsVaultState {
  return {
    balancePaise: 0,
    goalPaise: 0,
    goalTitle: 'Smart Savings Vault',
    transactions: [],
  };
}

/** Validates a calendar date string 'YYYY-MM-DD' strictly (rejects 2026-02-31, etc.). */
export function isValidCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/** Returns YYYY-MM-DD in Asia/Kolkata for a given Date. */
export function getKolkataDateString(now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: ALLOWANCE_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value || String(now.getUTCFullYear());
    const m = parts.find((p) => p.type === 'month')?.value || String(now.getUTCMonth() + 1).padStart(2, '0');
    const d = parts.find((p) => p.type === 'day')?.value || String(now.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  } catch {
    const istMs = now.getTime() + 330 * 60_000;
    return new Date(istMs).toISOString().slice(0, 10);
  }
}

/** Returns YYYY-MM in Asia/Kolkata for a given Date. */
export function getKolkataMonthKey(now: Date = new Date()): string {
  return getKolkataDateString(now).slice(0, 7);
}

/** Returns number of calendar days in a given 'YYYY-MM' month. */
export function getDaysInMonth(monthKey: string): number {
  const [y, m] = monthKey.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return 30;
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Adds/subtracts calendar days on a 'YYYY-MM-DD' string safely in UTC. */
export function shiftCalendarDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/** Normalizes any YYYY-MM-DD or ISO timestamp string into its Asia/Kolkata YYYY-MM-DD date key. */
export function extractDateKeyInKolkata(dateOrIso: string): string | null {
  if (!dateOrIso || typeof dateOrIso !== 'string') return null;
  const trimmed = dateOrIso.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = Date.parse(trimmed);
  if (Number.isFinite(parsed)) {
    return getKolkataDateString(new Date(parsed));
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10);
  }
  return null;
}

/** Normalizes any YYYY-MM-DD or ISO timestamp string into its Asia/Kolkata YYYY-MM month key. */
export function extractMonthKeyInKolkata(dateOrIso: string): string | null {
  if (!dateOrIso || typeof dateOrIso !== 'string') return null;
  const trimmed = dateOrIso.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed.slice(0, 7);
  }
  const parsed = Date.parse(trimmed);
  if (Number.isFinite(parsed)) {
    return getKolkataMonthKey(new Date(parsed));
  }
  if (/^\d{4}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 7);
  }
  return null;
}

export function getPreviousMonthKey(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  let y = Number(yStr) || 2026;
  let m = (Number(mStr) || 1) - 1;
  if (m < 1) {
    m = 12;
    y -= 1;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}

export function getNextMonthKey(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  let y = Number(yStr) || 2026;
  let m = (Number(mStr) || 1) + 1;
  if (m > 12) {
    m = 1;
    y += 1;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}

export function listMonthsBetween(startKey: string, endKeyExclusive: string): string[] {
  if (!/^\d{4}-\d{2}$/.test(startKey) || !/^\d{4}-\d{2}$/.test(endKeyExclusive)) return [];
  if (startKey >= endKeyExclusive) return [];
  const result: string[] = [];
  let cursor = startKey;
  let guard = 0;
  while (cursor < endKeyExclusive && guard < 120) {
    result.push(cursor);
    cursor = getNextMonthKey(cursor);
    guard += 1;
  }
  return result;
}

export function formatMonthLabel(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return monthKey;
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

export function formatINRPaise(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  const neg = safe < 0;
  const rupees = Math.abs(safe) / 100;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rupees);
  return `${neg ? '-' : ''}₹${formatted}`;
}

export function normalizeLedger(userId: string, raw?: Partial<MonthlyAllowanceLedger> | null): MonthlyAllowanceLedger {
  const base = createEmptyLedger(userId);
  if (!raw || typeof raw !== 'object') return base;
  const cfg = raw.budgetConfig && typeof raw.budgetConfig === 'object' ? raw.budgetConfig : undefined;
  const vault = raw.savingsVault && typeof raw.savingsVault === 'object' ? raw.savingsVault : undefined;
  return {
    schemaVersion: 2,
    userId,
    activeMonthKey:
      typeof raw.activeMonthKey === 'string' && /^\d{4}-\d{2}$/.test(raw.activeMonthKey)
        ? raw.activeMonthKey
        : base.activeMonthKey,
    deposits: Array.isArray(raw.deposits) ? raw.deposits : [],
    closedMonths: raw.closedMonths && typeof raw.closedMonths === 'object' ? raw.closedMonths : {},
    budgetConfig: (() => {
      const overspendingMode: OverspendingMode =
        cfg?.overspendingMode === 'next_day_adjustment' ||
        cfg?.overspendingMode === 'fixed_daily_budget' ||
        cfg?.overspendingMode === 'smart_auto_adjust'
          ? cfg.overspendingMode
          : cfg?.deductOverspendingFromNextDay
            ? 'next_day_adjustment'
            : 'smart_auto_adjust';
      return {
        mode: cfg?.mode === 'smart' ? 'smart' : 'fixed',
        fixedDailyBudgetPaise: Math.max(0, Math.round(Number(cfg?.fixedDailyBudgetPaise || 0))),
        overspendingMode,
        deductOverspendingFromNextDay: overspendingMode === 'next_day_adjustment',
        excludeFixedAndBillsFromDailyLimit:
          typeof cfg?.excludeFixedAndBillsFromDailyLimit === 'boolean'
            ? cfg.excludeFixedAndBillsFromDailyLimit
            : true,
        reservedBillsPaise: Math.max(0, Math.round(Number(cfg?.reservedBillsPaise || 0))),
      };
    })(),
    dailyAllocations:
      raw.dailyAllocations && typeof raw.dailyAllocations === 'object' ? raw.dailyAllocations : {},
    savingsVault: {
      balancePaise: Math.max(0, Math.round(Number(vault?.balancePaise || 0))),
      goalPaise: Math.max(0, Math.round(Number(vault?.goalPaise || 0))),
      goalTitle: typeof vault?.goalTitle === 'string' && vault.goalTitle.trim() ? vault.goalTitle : 'Smart Savings Vault',
      transactions: Array.isArray(vault?.transactions) ? vault.transactions : [],
    },
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : base.updatedAt,
  };
}

export function createEmptyLedger(userId: string, now: Date = new Date()): MonthlyAllowanceLedger {
  const currentMonthKey = getKolkataMonthKey(now);
  return {
    schemaVersion: 2,
    userId,
    activeMonthKey: currentMonthKey,
    deposits: [],
    closedMonths: {},
    budgetConfig: defaultBudgetConfig(),
    dailyAllocations: {},
    savingsVault: defaultSavingsVault(),
    updatedAt: now.toISOString(),
  };
}

export function isFixedOrBillExpense(e: ExpenseTransaction): boolean {
  return e.type === 'fixed' || Boolean(e.billId);
}

function sumExpensesForDate(
  expenses: ExpenseTransaction[],
  dateKey: string,
  excludeFixedAndBills = false
): number {
  return expenses.reduce((sum, e) => {
    if (e.deletedAt) return sum;
    if (excludeFixedAndBills && isFixedOrBillExpense(e)) return sum;
    if (extractDateKeyInKolkata(e.date) !== dateKey) return sum;
    return sum + getOrdinarySpendingPaise(e);
  }, 0);
}

/**
 * Computes exact accounting for a single month from deposits + existing expenses + savings transactions.
 */
export function computeMonthSummary(params: {
  monthKey: string;
  currentMonthKey: string;
  deposits: AllowanceDeposit[];
  expenses: ExpenseTransaction[];
  savingsTransactions?: SavingsTransaction[];
  dailyAllocations?: Record<string, DailyAllocationRecord>;
  closedRecord?: ClosedMonthSummary;
  now?: Date;
}): MonthAccountingSummary {
  const { monthKey, currentMonthKey, closedRecord } = params;
  const monthDeposits = params.deposits
    .filter((d) => d.monthKey === monthKey)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  const monthExpenses = params.expenses
    .filter((e) => !e.deletedAt && extractMonthKeyInKolkata(e.date) === monthKey)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));

  const savingsTxs = (params.savingsTransactions || []).filter((t) => t.monthKey === monthKey);
  const totalDailySavingsPaise = savingsTxs
    .filter((t) => t.type === 'daily_auto_sweep')
    .reduce((sum, t) => sum + Math.max(0, Math.round(t.amountPaise)), 0);
  const totalManualSavingsPaise = savingsTxs
    .filter((t) => t.type === 'manual_deposit')
    .reduce((sum, t) => sum + Math.max(0, Math.round(t.amountPaise)), 0);
  const totalWithdrawalsPaise = savingsTxs
    .filter((t) => isWithdrawalCreditedToAllowance(t))
    .reduce((sum, t) => sum + Math.max(0, Math.round(t.amountPaise)), 0);

  const totalReceivedPaise = monthDeposits.reduce((sum, d) => sum + Math.max(0, Math.round(d.amountPaise)), 0);
  const totalSpentPaise = monthExpenses.reduce((sum, e) => sum + getOrdinarySpendingPaise(e), 0);
  const unusedPaise = totalReceivedPaise - totalSpentPaise;
  const remainingUnallocatedPaise = totalReceivedPaise + totalWithdrawalsPaise - totalSpentPaise - totalDailySavingsPaise;

  const now = params.now || new Date();
  const todayKey = getKolkataDateString(now);
  const daysInThisMonth = getDaysInMonth(monthKey);
  const elapsedDays =
    monthKey < currentMonthKey
      ? daysInThisMonth
      : monthKey === currentMonthKey
        ? Math.max(1, Number(todayKey.slice(8, 10)) || 1)
        : 1;
  const avgDailySpendPaise = Math.round(totalSpentPaise / Math.max(1, elapsedDays));

  const allocs = Object.values(params.dailyAllocations || {}).filter((a) => a.monthKey === monthKey && a.allocatedPaise > 0);
  let budgetAdherencePct = 100;
  if (allocs.length > 0) {
    const withinBudgetDays = allocs.filter((a) => {
      const spent = sumExpensesForDate(monthExpenses, a.date);
      return spent <= a.allocatedPaise;
    }).length;
    budgetAdherencePct = Math.round((withinBudgetDays / allocs.length) * 100);
  } else if (totalSpentPaise > 0 && totalReceivedPaise <= 0) {
    budgetAdherencePct = 0;
  }

  return {
    monthKey,
    label: formatMonthLabel(monthKey),
    isCurrent: monthKey === currentMonthKey,
    isClosed: monthKey < currentMonthKey,
    totalReceivedPaise,
    totalSpentPaise,
    unusedPaise,
    totalDailySavingsPaise,
    totalManualSavingsPaise,
    totalWithdrawalsPaise,
    remainingUnallocatedPaise,
    avgDailySpendPaise,
    budgetAdherencePct,
    depositCount: monthDeposits.length,
    expenseCount: monthExpenses.length,
    transactionCount: monthDeposits.length + monthExpenses.length,
    deposits: monthDeposits,
    expenses: monthExpenses,
    closedAt: closedRecord?.closedAt,
  };
}

/**
 * Closes any unclosed past daily allocations (< todayKey) idempotently, transferring unused daily budget
 * into the persistent Savings Vault as a real accounting transaction.
 * Also ensures today's allocation exists (up to available unallocated monthly funds).
 */
export function reconcileDailyAllocationsAndSavings(params: {
  ledger: MonthlyAllowanceLedger;
  expenses: ExpenseTransaction[];
  now?: Date;
}): { ledger: MonthlyAllowanceLedger; mutated: boolean; todaySweptPaise: number } {
  const now = params.now || new Date();
  const nowIso = now.toISOString();
  const todayKey = getKolkataDateString(now);
  const currentMonthKey = todayKey.slice(0, 7);
  const normalized = normalizeLedger(params.ledger.userId, params.ledger);
  const activeExpenses = params.expenses.filter((e) => !e.deletedAt);

  const nextAllocations: Record<string, DailyAllocationRecord> = {
    ...(normalized.dailyAllocations || {}),
  };
  const vault = {
    ...defaultSavingsVault(),
    ...(normalized.savingsVault || {}),
    transactions: [...(normalized.savingsVault?.transactions || [])],
  };

  let mutated = false;
  let todaySweptPaise = 0;

  // 1. Close any unclosed allocations strictly before todayKey (idempotent)
  // and reconcile any already-closed days in currentMonthKey if past expenses were edited/added/deleted.
  const cfg = normalized.budgetConfig || defaultBudgetConfig();
  const excludeFixed = cfg.excludeFixedAndBillsFromDailyLimit !== false;
  const pastAllocKeys = Object.keys(nextAllocations)
    .filter((dk) => dk < todayKey)
    .sort();

  for (const dk of pastAllocKeys) {
    const alloc = nextAllocations[dk];
    const spent = sumExpensesForDate(activeExpenses, dk, excludeFixed);
    const unused = Math.max(0, alloc.allocatedPaise - spent);
    const overspend = Math.max(0, spent - alloc.allocatedPaise);
    const sweepKey = `sweep_${dk}`;

    if (!alloc.closed) {
      const alreadySwept = vault.transactions.some((tx) => tx.idempotencyKey === sweepKey);
      let sweptPaise = 0;
      if (unused > 0 && !alreadySwept) {
        sweptPaise = unused;
        vault.balancePaise += unused;
        vault.transactions.unshift({
          id: `sav_sweep_${dk}_${Math.random().toString(36).slice(2, 6)}`,
          type: 'daily_auto_sweep',
          amountPaise: unused,
          date: dk,
          monthKey: alloc.monthKey,
          note: `Unused daily budget saved from ${dk}`,
          idempotencyKey: sweepKey,
          createdAt: nowIso,
        });
        todaySweptPaise += unused;
      }

      nextAllocations[dk] = {
        ...alloc,
        closed: true,
        sweptToSavingsPaise: sweptPaise,
        overspendPaise: overspend,
        closedAt: nowIso,
      };
      mutated = true;
    } else if (
      alloc.monthKey === currentMonthKey &&
      (alloc.sweptToSavingsPaise !== unused || alloc.overspendPaise !== overspend)
    ) {
      // Late expense entry / edit / deletion in the active month: reconcile sweep delta safely
      const deltaSweep = unused - alloc.sweptToSavingsPaise;
      vault.balancePaise = Math.max(0, vault.balancePaise + deltaSweep);
      const txIdx = vault.transactions.findIndex((tx) => tx.idempotencyKey === sweepKey);
      if (unused > 0) {
        if (txIdx >= 0) {
          vault.transactions[txIdx] = { ...vault.transactions[txIdx], amountPaise: unused };
        } else {
          vault.transactions.unshift({
            id: `sav_sweep_${dk}_${Math.random().toString(36).slice(2, 6)}`,
            type: 'daily_auto_sweep',
            amountPaise: unused,
            date: dk,
            monthKey: alloc.monthKey,
            note: `Unused daily budget saved from ${dk}`,
            idempotencyKey: sweepKey,
            createdAt: nowIso,
          });
        }
      } else if (txIdx >= 0) {
        vault.transactions.splice(txIdx, 1);
      }

      nextAllocations[dk] = {
        ...alloc,
        sweptToSavingsPaise: unused,
        overspendPaise: overspend,
      };
      mutated = true;
    }
  }

  // 2. Ensure today's daily allocation exists (once per day) if configured daily budget > 0 and funds exist
  if (!nextAllocations[todayKey] && cfg.fixedDailyBudgetPaise > 0) {
    const monthDeposits = normalized.deposits
      .filter((d) => d.monthKey === currentMonthKey)
      .reduce((sum, d) => sum + Math.max(0, Math.round(d.amountPaise)), 0);
    const monthWithdrawals = vault.transactions
      .filter((t) => t.monthKey === currentMonthKey && isWithdrawalCreditedToAllowance(t))
      .reduce((sum, t) => sum + Math.max(0, Math.round(t.amountPaise)), 0);
    const monthExpenses = activeExpenses
      .filter((e) => extractMonthKeyInKolkata(e.date) === currentMonthKey)
      .reduce((sum, e) => sum + getOrdinarySpendingPaise(e), 0);
    const monthSwept = vault.transactions
      .filter((t) => t.monthKey === currentMonthKey && t.type === 'daily_auto_sweep')
      .reduce((sum, t) => sum + Math.max(0, Math.round(t.amountPaise)), 0);

    const availableForToday = Math.max(
      0,
      monthDeposits + monthWithdrawals - monthExpenses - monthSwept - cfg.reservedBillsPaise
    );

    let carryoverDeduct = 0;
    if (cfg.overspendingMode === 'next_day_adjustment' || cfg.deductOverspendingFromNextDay) {
      let pendingCarryover = 0;
      const monthDaysBeforeToday = Object.keys(nextAllocations)
        .filter((dk) => dk < todayKey && nextAllocations[dk].monthKey === currentMonthKey)
        .sort();
      for (const dk of monthDaysBeforeToday) {
        const a = nextAllocations[dk];
        if (a.overspendCarryoverDeductedPaise > 0) {
          pendingCarryover = Math.max(0, pendingCarryover - a.overspendCarryoverDeductedPaise);
        }
        pendingCarryover += a.overspendPaise || 0;
      }
      carryoverDeduct = Math.min(cfg.fixedDailyBudgetPaise, pendingCarryover);
    }

    const desiredBudget = Math.max(0, cfg.fixedDailyBudgetPaise - carryoverDeduct);
    const allocatedPaise = Math.min(desiredBudget, availableForToday);

    if (allocatedPaise > 0 || carryoverDeduct > 0) {
      nextAllocations[todayKey] = {
        date: todayKey,
        monthKey: currentMonthKey,
        allocatedPaise,
        overspendCarryoverDeductedPaise: carryoverDeduct,
        closed: false,
        sweptToSavingsPaise: 0,
        overspendPaise: 0,
        createdAt: nowIso,
      };
      mutated = true;
    }
  }

  if (!mutated) {
    return { ledger: normalized, mutated: false, todaySweptPaise: 0 };
  }

  return {
    ledger: {
      ...normalized,
      dailyAllocations: nextAllocations,
      savingsVault: vault,
      updatedAt: nowIso,
    },
    mutated: true,
    todaySweptPaise,
  };
}

/**
 * Automatic Monthly Renewal Reconciliation (Asia/Kolkata, 1st of every month)
 * + Daily Allocation & Auto Savings Sweep Reconciliation.
 */
export function reconcileMonthlyRenewal(params: {
  ledger: MonthlyAllowanceLedger;
  expenses: ExpenseTransaction[];
  now?: Date;
}): { ledger: MonthlyAllowanceLedger; mutated: boolean; newlyClosedMonths: string[] } {
  const now = params.now || new Date();
  const nowIso = now.toISOString();
  const currentMonthKey = getKolkataMonthKey(now);
  const activeExpenses = params.expenses.filter((e) => !e.deletedAt);

  // First run daily allocation & savings sweep reconciliation
  const dailyRec = reconcileDailyAllocationsAndSavings({
    ledger: params.ledger,
    expenses: activeExpenses,
    now,
  });
  const baseLedger = dailyRec.ledger;

  const pastMonthsToCheck = new Set<string>();
  const prevMonthKey = getPreviousMonthKey(currentMonthKey);
  pastMonthsToCheck.add(prevMonthKey);

  if (baseLedger.activeMonthKey && baseLedger.activeMonthKey < currentMonthKey) {
    for (const mk of listMonthsBetween(baseLedger.activeMonthKey, currentMonthKey)) {
      pastMonthsToCheck.add(mk);
    }
  }
  for (const d of baseLedger.deposits) {
    if (d.monthKey < currentMonthKey) pastMonthsToCheck.add(d.monthKey);
  }
  for (const e of activeExpenses) {
    const mk = extractMonthKeyInKolkata(e.date);
    if (mk && mk < currentMonthKey) pastMonthsToCheck.add(mk);
  }

  const nextClosedMonths: Record<string, ClosedMonthSummary> = { ...baseLedger.closedMonths };
  const newlyClosedMonths: string[] = [];
  let mutated = dailyRec.mutated || baseLedger.activeMonthKey !== currentMonthKey;

  const sortedPast = Array.from(pastMonthsToCheck).sort();
  for (const mk of sortedPast) {
    const existing = nextClosedMonths[mk];
    const summary = computeMonthSummary({
      monthKey: mk,
      currentMonthKey,
      deposits: baseLedger.deposits,
      expenses: activeExpenses,
      savingsTransactions: baseLedger.savingsVault?.transactions,
      dailyAllocations: baseLedger.dailyAllocations,
      closedRecord: existing,
      now,
    });

    const nextClosed: ClosedMonthSummary = {
      monthKey: mk,
      label: summary.label,
      totalReceivedPaise: summary.totalReceivedPaise,
      totalSpentPaise: summary.totalSpentPaise,
      unusedPaise: summary.unusedPaise,
      totalDailySavingsPaise: summary.totalDailySavingsPaise,
      totalManualSavingsPaise: summary.totalManualSavingsPaise,
      totalWithdrawalsPaise: summary.totalWithdrawalsPaise,
      remainingUnallocatedPaise: summary.remainingUnallocatedPaise,
      avgDailySpendPaise: summary.avgDailySpendPaise,
      budgetAdherencePct: summary.budgetAdherencePct,
      depositCount: summary.depositCount,
      expenseCount: summary.expenseCount,
      transactionCount: summary.transactionCount,
      closedAt: existing?.closedAt || nowIso,
    };

    if (!existing) {
      newlyClosedMonths.push(mk);
      nextClosedMonths[mk] = nextClosed;
      mutated = true;
    } else if (
      existing.totalReceivedPaise !== nextClosed.totalReceivedPaise ||
      existing.totalSpentPaise !== nextClosed.totalSpentPaise ||
      existing.unusedPaise !== nextClosed.unusedPaise ||
      existing.transactionCount !== nextClosed.transactionCount ||
      existing.totalDailySavingsPaise !== nextClosed.totalDailySavingsPaise
    ) {
      nextClosedMonths[mk] = nextClosed;
      mutated = true;
    }
  }

  if (!mutated) {
    return { ledger: baseLedger, mutated: false, newlyClosedMonths: [] };
  }

  return {
    ledger: {
      ...baseLedger,
      activeMonthKey: currentMonthKey,
      closedMonths: nextClosedMonths,
      updatedAt: nowIso,
    },
    mutated: true,
    newlyClosedMonths,
  };
}

/**
 * Pure, idempotent deposit recorder.
 * Prevents duplicate deposits by idempotencyKey and accidental double-submit within 15s.
 */
export function appendDepositToLedger(
  ledger: MonthlyAllowanceLedger,
  input: {
    amountPaise: number;
    date: string;
    note?: string;
    idempotencyKey?: string;
    now?: Date;
  }
): { ok: boolean; duplicate?: boolean; error?: string; deposit?: AllowanceDeposit; ledger: MonthlyAllowanceLedger } {
  const amountPaise = Math.round(Number(input.amountPaise));
  if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
    return { ok: false, error: 'Please enter a valid amount greater than ₹0.', ledger };
  }
  const dateStr = (input.date || '').trim();
  if (!isValidCalendarDate(dateStr)) {
    return { ok: false, error: 'Please select a valid calendar date (YYYY-MM-DD).', ledger };
  }
  const monthKey = dateStr.slice(0, 7);
  const rawNote = (input.note || '').trim().slice(0, 200);
  const resolvedNote = rawNote || `${formatMonthLabel(monthKey)} allowance`;
  const now = input.now || new Date();
  const nowIso = now.toISOString();
  const nowMs = now.getTime();
  const idempotencyKey =
    (input.idempotencyKey || '').trim() ||
    `dep_${monthKey}_${amountPaise}_${dateStr}_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;

  const exactDup = ledger.deposits.find((d) => d.idempotencyKey === idempotencyKey);
  if (exactDup) {
    return { ok: false, duplicate: true, error: 'This deposit has already been recorded.', deposit: exactDup, ledger };
  }

  // Rapid double-click protection comparing resolved note (fixes empty-note bypass)
  const rapidDup = ledger.deposits.find((d) => {
    if (d.amountPaise !== amountPaise || d.date !== dateStr || d.note !== resolvedNote) return false;
    const prevMs = Date.parse(d.createdAt);
    return Number.isFinite(prevMs) && Math.abs(nowMs - prevMs) < 15_000;
  });
  if (rapidDup) {
    return {
      ok: false,
      duplicate: true,
      error: 'Duplicate deposit prevented — this exact amount was just added.',
      deposit: rapidDup,
      ledger,
    };
  }

  const deposit: AllowanceDeposit = {
    id: `dep_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
    monthKey,
    amountPaise,
    date: dateStr,
    note: resolvedNote,
    idempotencyKey,
    createdAt: nowIso,
  };

  return {
    ok: true,
    deposit,
    ledger: {
      ...ledger,
      deposits: [deposit, ...ledger.deposits],
      updatedAt: nowIso,
    },
  };
}

/**
 * Updates Smart Daily Budget configuration and optionally allocates/adjusts today's wallet
 * (only if sufficient monthly allowance remains).
 */
export function updateBudgetConfigInLedger(
  ledger: MonthlyAllowanceLedger,
  patch: Partial<AllowanceBudgetConfig>,
  expenses: ExpenseTransaction[],
  now: Date = new Date()
): { ok: boolean; error?: string; ledger: MonthlyAllowanceLedger } {
  const normalized = normalizeLedger(ledger.userId, ledger);
  const nextConfig: AllowanceBudgetConfig = {
    ...normalized.budgetConfig!,
    ...patch,
    fixedDailyBudgetPaise: Math.max(
      0,
      Math.round(Number(patch.fixedDailyBudgetPaise ?? normalized.budgetConfig!.fixedDailyBudgetPaise))
    ),
    reservedBillsPaise: Math.max(
      0,
      Math.round(Number(patch.reservedBillsPaise ?? normalized.budgetConfig!.reservedBillsPaise))
    ),
  };

  const todayKey = getKolkataDateString(now);
  const currentMonthKey = todayKey.slice(0, 7);
  const nextAllocations = { ...(normalized.dailyAllocations || {}) };
  const activeExpenses = expenses.filter((e) => !e.deletedAt);

  // If today's allocation doesn't exist yet or hasn't closed, update it within available funds
  const existingToday = nextAllocations[todayKey];
  if ((!existingToday || !existingToday.closed) && nextConfig.fixedDailyBudgetPaise > 0) {
    const vault = normalized.savingsVault || defaultSavingsVault();
    const monthDeposits = normalized.deposits
      .filter((d) => d.monthKey === currentMonthKey)
      .reduce((sum, d) => sum + Math.max(0, Math.round(d.amountPaise)), 0);
    const monthWithdrawals = vault.transactions
      .filter((t) => t.monthKey === currentMonthKey && isWithdrawalCreditedToAllowance(t))
      .reduce((sum, t) => sum + Math.max(0, Math.round(t.amountPaise)), 0);
    const monthExpenses = activeExpenses
      .filter((e) => extractMonthKeyInKolkata(e.date) === currentMonthKey)
      .reduce((sum, e) => sum + getOrdinarySpendingPaise(e), 0);
    const monthSwept = vault.transactions
      .filter((t) => t.monthKey === currentMonthKey && t.type === 'daily_auto_sweep')
      .reduce((sum, t) => sum + Math.max(0, Math.round(t.amountPaise)), 0);

    const availableForToday = Math.max(
      0,
      monthDeposits + monthWithdrawals - monthExpenses - monthSwept - nextConfig.reservedBillsPaise
    );
    const allocatedPaise = Math.min(nextConfig.fixedDailyBudgetPaise, availableForToday);

    if (allocatedPaise > 0) {
      nextAllocations[todayKey] = {
        date: todayKey,
        monthKey: currentMonthKey,
        allocatedPaise,
        overspendCarryoverDeductedPaise: existingToday?.overspendCarryoverDeductedPaise || 0,
        closed: false,
        sweptToSavingsPaise: 0,
        overspendPaise: 0,
        createdAt: existingToday?.createdAt || now.toISOString(),
      };
    } else {
      delete nextAllocations[todayKey];
    }
  } else if (existingToday && !existingToday.closed && nextConfig.fixedDailyBudgetPaise === 0) {
    delete nextAllocations[todayKey];
  }

  return {
    ok: true,
    ledger: {
      ...normalized,
      budgetConfig: nextConfig,
      dailyAllocations: nextAllocations,
      updatedAt: now.toISOString(),
    },
  };
}

/**
 * Explicitly allocates a specific daily budget for a date, rejecting if unallocated monthly balance is insufficient.
 */
export function allocateDailyBudgetExplicitly(params: {
  ledger: MonthlyAllowanceLedger;
  amountPaise: number;
  expenses: ExpenseTransaction[];
  now?: Date;
}): { ok: boolean; error?: string; ledger: MonthlyAllowanceLedger } {
  const now = params.now || new Date();
  const amountPaise = Math.round(Number(params.amountPaise));
  if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
    return { ok: false, error: 'Daily allocation must be greater than ₹0.', ledger: params.ledger };
  }
  const dash = buildSmartAllowanceDashboard({
    ledger: params.ledger,
    expenses: params.expenses,
    now,
  });
  if (amountPaise > dash.spendableMonthlyPaise) {
    return {
      ok: false,
      error: `Insufficient monthly balance (${formatINRPaise(dash.spendableMonthlyPaise)} available).`,
      ledger: params.ledger,
    };
  }
  const normalized = normalizeLedger(params.ledger.userId, params.ledger);
  const todayKey = getKolkataDateString(now);
  const currentMonthKey = todayKey.slice(0, 7);
  return {
    ok: true,
    ledger: {
      ...normalized,
      dailyAllocations: {
        ...(normalized.dailyAllocations || {}),
        [todayKey]: {
          date: todayKey,
          monthKey: currentMonthKey,
          allocatedPaise: amountPaise,
          overspendCarryoverDeductedPaise: 0,
          closed: false,
          sweptToSavingsPaise: 0,
          overspendPaise: 0,
          createdAt: now.toISOString(),
        },
      },
      updatedAt: now.toISOString(),
    },
  };
}

/**
 * Records a manual Savings Vault deposit or explicit withdrawal (idempotent).
 * Withdrawals NEVER automatically credit Monthly Allowance unless `creditToMonthlyAllowance === true`.
 */
export function recordSavingsVaultTransaction(
  ledger: MonthlyAllowanceLedger,
  input: {
    type: 'manual_deposit' | 'withdrawal';
    amountPaise: number;
    date?: string;
    note?: string;
    creditToMonthlyAllowance?: boolean;
    idempotencyKey?: string;
    now?: Date;
  }
): { ok: boolean; duplicate?: boolean; error?: string; transaction?: SavingsTransaction; ledger: MonthlyAllowanceLedger } {
  const normalized = normalizeLedger(ledger.userId, ledger);
  const vault = {
    ...defaultSavingsVault(),
    ...(normalized.savingsVault || {}),
    transactions: [...(normalized.savingsVault?.transactions || [])],
  };

  const amountPaise = Math.round(Number(input.amountPaise));
  if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
    return { ok: false, error: 'Please enter a valid amount greater than ₹0.', ledger };
  }

  if (input.type === 'withdrawal' && amountPaise > vault.balancePaise) {
    return {
      ok: false,
      error: `Insufficient Savings Vault balance (${formatINRPaise(vault.balancePaise)} available).`,
      ledger,
    };
  }

  const now = input.now || new Date();
  const nowIso = now.toISOString();
  const nowMs = now.getTime();
  const dateStr = (input.date || getKolkataDateString(now)).trim();
  if (!isValidCalendarDate(dateStr)) {
    return { ok: false, error: 'Please select a valid date (YYYY-MM-DD).', ledger };
  }
  const monthKey = dateStr.slice(0, 7);
  const idempotencyKey =
    (input.idempotencyKey || '').trim() ||
    `sav_${input.type}_${amountPaise}_${dateStr}_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;

  const exactDup = vault.transactions.find((t) => t.idempotencyKey === idempotencyKey);
  if (exactDup) {
    return { ok: false, duplicate: true, error: 'This savings transaction was already recorded.', transaction: exactDup, ledger };
  }

  const creditToMonthlyAllowance =
    input.type === 'withdrawal' ? input.creditToMonthlyAllowance === true : undefined;

  const tx: SavingsTransaction = {
    id: `sav_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
    type: input.type,
    amountPaise,
    date: dateStr,
    monthKey,
    note:
      (input.note || '').trim().slice(0, 200) ||
      (input.type === 'manual_deposit'
        ? 'Manual savings deposit'
        : creditToMonthlyAllowance
          ? 'Withdrawn to Monthly Allowance'
          : 'Standalone vault withdrawal'),
    ...(creditToMonthlyAllowance !== undefined ? { creditToMonthlyAllowance } : {}),
    idempotencyKey,
    createdAt: nowIso,
  };

  const nextBalance =
    input.type === 'manual_deposit' ? vault.balancePaise + amountPaise : vault.balancePaise - amountPaise;

  return {
    ok: true,
    transaction: tx,
    ledger: {
      ...normalized,
      savingsVault: {
        ...vault,
        balancePaise: nextBalance,
        transactions: [tx, ...vault.transactions],
      },
      updatedAt: nowIso,
    },
  };
}

/** Updates Savings Vault goal target & title. */
export function updateSavingsGoalInLedger(
  ledger: MonthlyAllowanceLedger,
  input: { goalPaise: number; goalTitle?: string },
  now: Date = new Date()
): MonthlyAllowanceLedger {
  const normalized = normalizeLedger(ledger.userId, ledger);
  const vault = normalized.savingsVault || defaultSavingsVault();
  return {
    ...normalized,
    savingsVault: {
      ...vault,
      goalPaise: Math.max(0, Math.round(Number(input.goalPaise || 0))),
      goalTitle: (input.goalTitle || '').trim().slice(0, 80) || vault.goalTitle || 'Smart Savings Vault',
    },
    updatedAt: now.toISOString(),
  };
}

/**
 * Builds the complete Smart Daily Allowance & Auto Savings Vault dashboard snapshot.
 */
export function buildSmartAllowanceDashboard(params: {
  ledger: MonthlyAllowanceLedger;
  expenses: ExpenseTransaction[];
  now?: Date;
}): SmartAllowanceDashboardSnapshot {
  const now = params.now || new Date();
  const todayKey = getKolkataDateString(now);
  const currentMonthKey = todayKey.slice(0, 7);
  const prevMonthKey = getPreviousMonthKey(currentMonthKey);
  const normalized = normalizeLedger(params.ledger.userId, params.ledger);
  const activeExpenses = params.expenses.filter((e) => !e.deletedAt);
  const vault = normalized.savingsVault || defaultSavingsVault();
  const cfg = normalized.budgetConfig || defaultBudgetConfig();

  const daysInMonth = getDaysInMonth(currentMonthKey);
  const dayOfMonth = Math.max(1, Number(todayKey.slice(8, 10)) || 1);
  const daysRemainingInMonth = Math.max(1, daysInMonth - dayOfMonth + 1);

  const allMonthKeys = new Set<string>([currentMonthKey, prevMonthKey]);
  for (const mk of Object.keys(normalized.closedMonths || {})) allMonthKeys.add(mk);
  for (const d of normalized.deposits) allMonthKeys.add(d.monthKey);
  for (const e of activeExpenses) {
    const mk = extractMonthKeyInKolkata(e.date);
    if (mk) allMonthKeys.add(mk);
  }

  const sortedKeys = Array.from(allMonthKeys).sort((a, b) => b.localeCompare(a));
  const summaries = sortedKeys.map((mk) =>
    computeMonthSummary({
      monthKey: mk,
      currentMonthKey,
      deposits: normalized.deposits,
      expenses: activeExpenses,
      savingsTransactions: vault.transactions,
      dailyAllocations: normalized.dailyAllocations,
      closedRecord: normalized.closedMonths?.[mk],
      now,
    })
  );

  const currentMonth = summaries.find((s) => s.monthKey === currentMonthKey)!;
  const previousMonth = summaries.find((s) => s.monthKey === prevMonthKey)!;

  // Current month flows
  const totalReceivedPaise = currentMonth.totalReceivedPaise;
  const totalWithdrawalsInMonthPaise = currentMonth.totalWithdrawalsPaise;
  const totalSpentPaise = currentMonth.totalSpentPaise;
  const totalSweptSavingsInMonthPaise = currentMonth.totalDailySavingsPaise;
  const reservedBillsPaise = cfg.reservedBillsPaise;

  // Daily wallet for today (excludes fixed/subscription/bill payments from daily limit when enabled)
  const excludeFixed = cfg.excludeFixedAndBillsFromDailyLimit !== false;
  const todayAlloc = normalized.dailyAllocations?.[todayKey];
  const todayAllocatedPaise = todayAlloc ? todayAlloc.allocatedPaise : 0;
  const todaySpentPaise = sumExpensesForDate(activeExpenses, todayKey, excludeFixed);
  const todayFixedSpentPaise = excludeFixed
    ? activeExpenses.reduce((sum, e) => {
        if (!isFixedOrBillExpense(e) || extractDateKeyInKolkata(e.date) !== todayKey) return sum;
        return sum + Math.max(0, Math.round(e.amountPaise || 0));
      }, 0)
    : 0;
  const monthFixedSpentPaise = activeExpenses.reduce((sum, e) => {
    if (!isFixedOrBillExpense(e) || extractMonthKeyInKolkata(e.date) !== currentMonthKey) return sum;
    return sum + Math.max(0, Math.round(e.amountPaise || 0));
  }, 0);
  const todayRemainingPaise = Math.max(0, todayAllocatedPaise - todaySpentPaise);
  const todayOverspendPaise = todayAllocatedPaise > 0 ? Math.max(0, todaySpentPaise - todayAllocatedPaise) : 0;
  const todayProjectedSavingsPaise = todayAllocatedPaise > 0 ? Math.max(0, todayAllocatedPaise - todaySpentPaise) : 0;
  const dailyProgressPct =
    todayAllocatedPaise > 0 ? Math.min(100, Math.round((todaySpentPaise / todayAllocatedPaise) * 100)) : 0;

  // Core Accounting Equation:
  // (Deposits + Withdrawals) = Expenses + SweptSavings + TodayDailyWalletRemaining + Unallocated + ReservedBills
  const unallocatedMonthlyPaise =
    totalReceivedPaise +
    totalWithdrawalsInMonthPaise -
    totalSpentPaise -
    totalSweptSavingsInMonthPaise -
    todayRemainingPaise -
    reservedBillsPaise;

  const spendableMonthlyPaise = Math.max(0, unallocatedMonthlyPaise + todayRemainingPaise);

  const configuredDailyBudgetPaise = cfg.fixedDailyBudgetPaise;
  const smartSuggestedDailyBudgetPaise = Math.floor(spendableMonthlyPaise / daysRemainingInMonth);

  const effectiveDailyBudgetForRunway =
    cfg.mode === 'smart' && configuredDailyBudgetPaise <= 0
      ? smartSuggestedDailyBudgetPaise
      : configuredDailyBudgetPaise;

  const budgetCoverageDays =
    effectiveDailyBudgetForRunway > 0
      ? Math.floor(spendableMonthlyPaise / effectiveDailyBudgetForRunway)
      : 0;

  // Use daily variable spend average for runway so one-time rent/subscription payments don't skew daily burn rate
  const monthVariableSpentPaise = Math.max(0, totalSpentPaise - monthFixedSpentPaise);
  const avgDailySpendPaise = excludeFixed
    ? Math.round(monthVariableSpentPaise / Math.max(1, dayOfMonth))
    : currentMonth.avgDailySpendPaise;
  const hasSufficientRunwayHistory = dayOfMonth >= 7;
  const actualRunwayDays =
    avgDailySpendPaise > 0 ? Math.floor(spendableMonthlyPaise / avgDailySpendPaise) : null;

  const willExhaustBeforeMonthEnd =
    spendableMonthlyPaise <= 0
      ? totalReceivedPaise > 0
      : (hasSufficientRunwayHistory && actualRunwayDays !== null && actualRunwayDays < daysRemainingInMonth) ||
        (effectiveDailyBudgetForRunway > 0 && budgetCoverageDays < daysRemainingInMonth);

  const daysRemainingAfterToday = Math.max(0, daysInMonth - dayOfMonth);
  const overspendingMode: OverspendingMode = cfg.overspendingMode || 'smart_auto_adjust';

  // Pending carryover for Next Day Adjustment mode
  let pendingCarryoverPaise = 0;
  const monthAllocsBeforeOrToday = Object.keys(normalized.dailyAllocations || {})
    .filter((dk) => dk <= todayKey && normalized.dailyAllocations![dk].monthKey === currentMonthKey)
    .sort();
  for (const dk of monthAllocsBeforeOrToday) {
    const a = normalized.dailyAllocations![dk];
    if (a.overspendCarryoverDeductedPaise > 0) {
      pendingCarryoverPaise = Math.max(0, pendingCarryoverPaise - a.overspendCarryoverDeductedPaise);
    }
    if (dk === todayKey) {
      pendingCarryoverPaise += todayOverspendPaise;
    } else {
      pendingCarryoverPaise += a.overspendPaise || 0;
    }
  }

  const tomorrowProjectedDeductionPaise =
    overspendingMode === 'next_day_adjustment'
      ? Math.min(configuredDailyBudgetPaise, pendingCarryoverPaise)
      : 0;

  const adjustedDailyRecommendationPaise =
    overspendingMode === 'smart_auto_adjust'
      ? daysRemainingAfterToday > 0
        ? Math.max(0, Math.round(Math.max(0, unallocatedMonthlyPaise) / daysRemainingAfterToday))
        : 0
      : overspendingMode === 'next_day_adjustment'
        ? Math.max(0, configuredDailyBudgetPaise - tomorrowProjectedDeductionPaise)
        : configuredDailyBudgetPaise;

  let overspendGuidanceMessage = '';
  if (todayOverspendPaise > 0) {
    if (overspendingMode === 'smart_auto_adjust') {
      overspendGuidanceMessage =
        daysRemainingAfterToday > 0
          ? `Your spending budget has been adjusted to ${formatINRPaise(adjustedDailyRecommendationPaise)} per day for the remaining ${daysRemainingAfterToday} day${daysRemainingAfterToday === 1 ? '' : 's'}.`
          : `Last day of the month: ${formatINRPaise(todayOverspendPaise)} extra was drawn from your unallocated balance.`;
    } else if (overspendingMode === 'next_day_adjustment') {
      overspendGuidanceMessage = `${formatINRPaise(tomorrowProjectedDeductionPaise)} will be adjusted from tomorrow's budget${pendingCarryoverPaise > tomorrowProjectedDeductionPaise ? ` (${formatINRPaise(pendingCarryoverPaise - tomorrowProjectedDeductionPaise)} carries forward further)` : ''}.`;
    } else {
      overspendGuidanceMessage = `Daily limit stays ${formatINRPaise(configuredDailyBudgetPaise)}/day; ${formatINRPaise(todayOverspendPaise)} was deducted from your unallocated monthly balance.`;
    }
  }

  // Reconciliation check (should always be 0)
  const reconciliationDiffPaise =
    totalReceivedPaise +
    totalWithdrawalsInMonthPaise -
    (totalSpentPaise +
      totalSweptSavingsInMonthPaise +
      todayRemainingPaise +
      unallocatedMonthlyPaise +
      reservedBillsPaise);

  // Savings breakdown
  const weekCutoff = shiftCalendarDate(todayKey, -6);
  const todaySavingsPaise = vault.transactions
    .filter((t) => t.date === todayKey && (t.type === 'daily_auto_sweep' || t.type === 'manual_deposit'))
    .reduce((sum, t) => sum + t.amountPaise, 0);
  const weekSavingsPaise = vault.transactions
    .filter((t) => t.date >= weekCutoff && (t.type === 'daily_auto_sweep' || t.type === 'manual_deposit'))
    .reduce((sum, t) => sum + t.amountPaise, 0);
  const monthSavingsPaise = vault.transactions
    .filter((t) => t.monthKey === currentMonthKey && (t.type === 'daily_auto_sweep' || t.type === 'manual_deposit'))
    .reduce((sum, t) => sum + t.amountPaise, 0);
  const previousMonthsSavingsPaise = vault.transactions
    .filter((t) => t.monthKey < currentMonthKey && (t.type === 'daily_auto_sweep' || t.type === 'manual_deposit'))
    .reduce((sum, t) => sum + t.amountPaise, 0);

  // Smart Warnings (real data-driven only)
  const warnings: SmartWarning[] = [];
  if (totalReceivedPaise <= 0 && totalWithdrawalsInMonthPaise <= 0) {
    warnings.push({
      id: 'no_allowance',
      severity: 'info',
      message: `New cycle (${formatMonthLabel(currentMonthKey)}) started at ₹0.00. Log your allowance deposit to activate daily budgeting.`,
    });
  } else {
    if (effectiveDailyBudgetForRunway > 0) {
      warnings.push({
        id: 'runway_budget',
        severity: budgetCoverageDays < daysRemainingInMonth ? 'warning' : 'info',
        message: `At your daily budget of ${formatINRPaise(effectiveDailyBudgetForRunway)}, your allowance can cover approximately ${budgetCoverageDays} more day${budgetCoverageDays === 1 ? '' : 's'}.`,
      });
    }
    if (todayOverspendPaise > 0) {
      const pctOver = Math.round((todayOverspendPaise / Math.max(1, todayAllocatedPaise)) * 100);
      warnings.push({
        id: 'overspend_today',
        severity: 'danger',
        message: `Daily budget exceeded by ${formatINRPaise(todayOverspendPaise)} (${pctOver}% over today's ${formatINRPaise(todayAllocatedPaise)} limit). Extra amount is drawn from unallocated funds.`,
      });
    } else if (todayAllocatedPaise > 0 && todayProjectedSavingsPaise > 0 && todaySpentPaise > 0) {
      warnings.push({
        id: 'saving_today',
        severity: 'success',
        message: `On track to save ${formatINRPaise(todayProjectedSavingsPaise)} today into your Savings Vault!`,
      });
    }
    if (hasSufficientRunwayHistory && actualRunwayDays !== null && actualRunwayDays < daysRemainingInMonth) {
      warnings.push({
        id: 'exhaust_early',
        severity: 'warning',
        message: `At your actual average spend of ${formatINRPaise(avgDailySpendPaise)}/day, your remaining balance (${formatINRPaise(spendableMonthlyPaise)}) may last ~${actualRunwayDays} days (${daysRemainingInMonth} days left in month).`,
      });
    }
    if (spendableMonthlyPaise > 0 && spendableMonthlyPaise < effectiveDailyBudgetForRunway * 3) {
      warnings.push({
        id: 'low_balance',
        severity: 'warning',
        message: `Your monthly allowance is running low (${formatINRPaise(spendableMonthlyPaise)} remaining).`,
      });
    }
    if (unallocatedMonthlyPaise < 0) {
      warnings.push({
        id: 'insufficient_unallocated',
        severity: 'danger',
        message: `Insufficient unallocated monthly funds (${formatINRPaise(unallocatedMonthlyPaise)}). Add allowance or withdraw from Savings Vault to cover expenses.`,
      });
    }
  }

  return {
    todayKey,
    currentMonthKey,
    daysInMonth,
    dayOfMonth,
    daysRemainingInMonth,
    daysRemainingAfterToday,
    budgetConfig: cfg,
    overspendingMode,
    adjustedDailyRecommendationPaise,
    tomorrowProjectedDeductionPaise,
    pendingCarryoverPaise,
    overspendGuidanceMessage,
    totalReceivedPaise,
    totalWithdrawalsInMonthPaise,
    totalSpentPaise,
    totalSweptSavingsInMonthPaise,
    reservedBillsPaise,
    unallocatedMonthlyPaise,
    spendableMonthlyPaise,
    configuredDailyBudgetPaise,
    smartSuggestedDailyBudgetPaise,
    todayAllocatedPaise,
    todaySpentPaise,
    todayFixedSpentPaise,
    monthFixedSpentPaise,
    todayRemainingPaise,
    todayProjectedSavingsPaise,
    todayOverspendPaise,
    dailyProgressPct,
    budgetCoverageDays,
    avgDailySpendPaise,
    actualRunwayDays,
    hasSufficientRunwayHistory,
    runwayHistoryDays: dayOfMonth,
    willExhaustBeforeMonthEnd,
    savingsVaultBalancePaise: vault.balancePaise,
    savingsGoalPaise: vault.goalPaise,
    savingsGoalTitle: vault.goalTitle,
    todaySavingsPaise,
    weekSavingsPaise,
    monthSavingsPaise,
    previousMonthsSavingsPaise,
    savingsHistory: [...vault.transactions].sort(
      (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
    ),
    reconciliationDiffPaise,
    warnings,
    currentMonth,
    previousMonth,
    history: summaries,
  };
}

/**
 * Backward-compatible wrapper preserved for existing consumers & tests.
 */
export function buildAllowanceDashboardView(params: {
  ledger: MonthlyAllowanceLedger;
  expenses: ExpenseTransaction[];
  now?: Date;
}): {
  currentMonth: MonthAccountingSummary;
  previousMonth: MonthAccountingSummary;
  history: MonthAccountingSummary[];
} {
  const snap = buildSmartAllowanceDashboard(params);
  return {
    currentMonth: snap.currentMonth,
    previousMonth: snap.previousMonth,
    history: snap.history,
  };
}
