/**
 * Virus — Monthly Allowance Accounting Engine
 *
 * Strictly deterministic, timezone-aware (Asia/Kolkata), zero-rollover monthly pocket money tracker.
 *
 * Core Invariants:
 * 1. Cycle renews on the 1st of every month in Asia/Kolkata.
 * 2. New month ALWAYS starts at ₹0.00 — previous month's unused money is NEVER rolled over into current balance.
 * 3. Monthly allowance is NEVER added automatically — user manually logs deposits after receiving money.
 * 4. Integrates directly with existing ExpenseTransaction[] records (zero duplicate expense system).
 * 5. Unused Money = Total Money Added - Total Expenses (for that exact YYYY-MM month).
 * 6. Opening the app after multiple missed months closes every intervening month idempotently (once).
 * 7. Duplicate deposits are strictly prevented via idempotencyKey + short-window collision guard.
 */

import type { ExpenseTransaction } from '../types/index.ts';

export const ALLOWANCE_TIMEZONE = 'Asia/Kolkata';

export interface AllowanceDeposit {
  id: string;
  monthKey: string; // 'YYYY-MM'
  amountPaise: number; // positive integer paise
  date: string; // 'YYYY-MM-DD'
  note: string;
  idempotencyKey: string;
  createdAt: string; // ISO timestamp
}

export interface ClosedMonthSummary {
  monthKey: string;
  label: string;
  totalReceivedPaise: number;
  totalSpentPaise: number;
  unusedPaise: number;
  depositCount: number;
  expenseCount: number;
  transactionCount: number;
  closedAt: string;
}

export interface MonthlyAllowanceLedger {
  schemaVersion: 1;
  userId: string;
  activeMonthKey: string;
  deposits: AllowanceDeposit[];
  closedMonths: Record<string, ClosedMonthSummary>;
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
  depositCount: number;
  expenseCount: number;
  transactionCount: number;
  deposits: AllowanceDeposit[];
  expenses: ExpenseTransaction[];
  closedAt?: string;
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
    // Deterministic IST (+05:30) fallback
    const istMs = now.getTime() + 330 * 60_000;
    return new Date(istMs).toISOString().slice(0, 10);
  }
}

/** Returns YYYY-MM in Asia/Kolkata for a given Date. */
export function getKolkataMonthKey(now: Date = new Date()): string {
  return getKolkataDateString(now).slice(0, 7);
}

/** Normalizes any YYYY-MM-DD or ISO timestamp string into its Asia/Kolkata YYYY-MM month key. */
export function extractMonthKeyInKolkata(dateOrIso: string): string | null {
  if (!dateOrIso || typeof dateOrIso !== 'string') return null;
  const trimmed = dateOrIso.trim();
  // Pure calendar date string YYYY-MM-DD is already local calendar date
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

/** Returns the previous YYYY-MM month key (handles Jan -> prev year Dec). */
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

/** Returns the next YYYY-MM month key (handles Dec -> next year Jan). */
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

/** Enumerates every monthKey from startKey (inclusive) to endKeyExclusive (exclusive), bounded safely. */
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

/** Formats '2026-11' -> 'November 2026'. */
export function formatMonthLabel(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return monthKey;
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

/** Formats integer paise into Indian Rupee format: ₹11,000.00 (supports negative balances cleanly). */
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

export function createEmptyLedger(userId: string, now: Date = new Date()): MonthlyAllowanceLedger {
  const currentMonthKey = getKolkataMonthKey(now);
  return {
    schemaVersion: 1,
    userId,
    activeMonthKey: currentMonthKey,
    deposits: [],
    closedMonths: {},
    updatedAt: now.toISOString(),
  };
}

/**
 * Computes exact accounting for a single month from deposits + existing expenses.
 * Formula: Unused Money = Total Money Added - Total Expenses.
 */
export function computeMonthSummary(params: {
  monthKey: string;
  currentMonthKey: string;
  deposits: AllowanceDeposit[];
  expenses: ExpenseTransaction[];
  closedRecord?: ClosedMonthSummary;
}): MonthAccountingSummary {
  const { monthKey, currentMonthKey, closedRecord } = params;
  const monthDeposits = params.deposits
    .filter((d) => d.monthKey === monthKey)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  const monthExpenses = params.expenses
    .filter((e) => !e.deletedAt && extractMonthKeyInKolkata(e.date) === monthKey)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));

  const totalReceivedPaise = monthDeposits.reduce((sum, d) => sum + Math.max(0, Math.round(d.amountPaise)), 0);
  const totalSpentPaise = monthExpenses.reduce((sum, e) => sum + Math.max(0, Math.round(e.amountPaise || 0)), 0);
  const unusedPaise = totalReceivedPaise - totalSpentPaise;

  return {
    monthKey,
    label: formatMonthLabel(monthKey),
    isCurrent: monthKey === currentMonthKey,
    isClosed: monthKey < currentMonthKey,
    totalReceivedPaise,
    totalSpentPaise,
    unusedPaise,
    depositCount: monthDeposits.length,
    expenseCount: monthExpenses.length,
    transactionCount: monthDeposits.length + monthExpenses.length,
    deposits: monthDeposits,
    expenses: monthExpenses,
    closedAt: closedRecord?.closedAt,
  };
}

/**
 * Automatic Monthly Renewal Reconciliation (Asia/Kolkata, 1st of every month).
 *
 * - Closes every past month (< currentMonthKey) that has not yet been closed,
 *   including all skipped months if the user hasn't opened the app for several months.
 * - Preserves original closedAt timestamps so month transitions execute idempotently.
 * - Keeps past summaries synced with any real deposits/expenses in that month.
 * - Advances activeMonthKey to currentMonthKey with ₹0.00 starting balance (zero rollover).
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

  // Gather all past months that should be closed:
  // 1. Intervening months between ledger.activeMonthKey and currentMonthKey (handles multi-month gaps)
  // 2. Previous month (always tracked for Previous Month's Unused Money card)
  // 3. Any past month present in deposits or existing expenses
  const pastMonthsToCheck = new Set<string>();
  const prevMonthKey = getPreviousMonthKey(currentMonthKey);
  pastMonthsToCheck.add(prevMonthKey);

  if (params.ledger.activeMonthKey && params.ledger.activeMonthKey < currentMonthKey) {
    for (const mk of listMonthsBetween(params.ledger.activeMonthKey, currentMonthKey)) {
      pastMonthsToCheck.add(mk);
    }
  }
  for (const d of params.ledger.deposits) {
    if (d.monthKey < currentMonthKey) pastMonthsToCheck.add(d.monthKey);
  }
  for (const e of activeExpenses) {
    const mk = extractMonthKeyInKolkata(e.date);
    if (mk && mk < currentMonthKey) pastMonthsToCheck.add(mk);
  }

  const nextClosedMonths: Record<string, ClosedMonthSummary> = { ...params.ledger.closedMonths };
  const newlyClosedMonths: string[] = [];
  let mutated = params.ledger.activeMonthKey !== currentMonthKey;

  const sortedPast = Array.from(pastMonthsToCheck).sort();
  for (const mk of sortedPast) {
    const existing = nextClosedMonths[mk];
    const summary = computeMonthSummary({
      monthKey: mk,
      currentMonthKey,
      deposits: params.ledger.deposits,
      expenses: activeExpenses,
      closedRecord: existing,
    });

    const nextClosed: ClosedMonthSummary = {
      monthKey: mk,
      label: summary.label,
      totalReceivedPaise: summary.totalReceivedPaise,
      totalSpentPaise: summary.totalSpentPaise,
      unusedPaise: summary.unusedPaise,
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
      existing.transactionCount !== nextClosed.transactionCount
    ) {
      nextClosedMonths[mk] = nextClosed;
      mutated = true;
    }
  }

  if (!mutated) {
    return { ledger: params.ledger, mutated: false, newlyClosedMonths: [] };
  }

  return {
    ledger: {
      ...params.ledger,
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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return { ok: false, error: 'Please select a valid date (YYYY-MM-DD).', ledger };
  }
  const monthKey = dateStr.slice(0, 7);
  const note = (input.note || '').trim().slice(0, 200);
  const now = input.now || new Date();
  const nowIso = now.toISOString();
  const nowMs = now.getTime();
  const idempotencyKey =
    (input.idempotencyKey || '').trim() ||
    `dep_${monthKey}_${amountPaise}_${dateStr}_${Math.floor(nowMs / 1000)}`;

  // 1. Strict idempotency key check
  const exactDup = ledger.deposits.find((d) => d.idempotencyKey === idempotencyKey);
  if (exactDup) {
    return { ok: false, duplicate: true, error: 'This deposit has already been recorded.', deposit: exactDup, ledger };
  }

  // 2. Rapid double-click protection (identical amount, date, note within 15 seconds)
  const rapidDup = ledger.deposits.find((d) => {
    if (d.amountPaise !== amountPaise || d.date !== dateStr || d.note !== note) return false;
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
    note: note || `${formatMonthLabel(monthKey)} allowance`,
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
 * Builds the complete Monthly Allowance dashboard snapshot:
 * - currentMonth (always starts at ₹0.00 with zero rollover)
 * - previousMonth (highlighted unused amount from prior month)
 * - history (all months descending, each with deposits + expenses)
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
  const now = params.now || new Date();
  const currentMonthKey = getKolkataMonthKey(now);
  const prevMonthKey = getPreviousMonthKey(currentMonthKey);
  const activeExpenses = params.expenses.filter((e) => !e.deletedAt);

  const allMonthKeys = new Set<string>([currentMonthKey, prevMonthKey]);
  for (const mk of Object.keys(params.ledger.closedMonths || {})) {
    allMonthKeys.add(mk);
  }
  for (const d of params.ledger.deposits) {
    allMonthKeys.add(d.monthKey);
  }
  for (const e of activeExpenses) {
    const mk = extractMonthKeyInKolkata(e.date);
    if (mk) allMonthKeys.add(mk);
  }

  const sortedKeys = Array.from(allMonthKeys).sort((a, b) => b.localeCompare(a));
  const summaries = sortedKeys.map((mk) =>
    computeMonthSummary({
      monthKey: mk,
      currentMonthKey,
      deposits: params.ledger.deposits,
      expenses: activeExpenses,
      closedRecord: params.ledger.closedMonths?.[mk],
    })
  );

  const currentMonth = summaries.find((s) => s.monthKey === currentMonthKey)!;
  const previousMonth = summaries.find((s) => s.monthKey === prevMonthKey)!;

  return {
    currentMonth,
    previousMonth,
    history: summaries,
  };
}
