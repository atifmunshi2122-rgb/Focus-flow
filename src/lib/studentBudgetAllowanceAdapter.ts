import type { CurrencyCode, ExpenseTransaction } from '../types/index.ts';
import type {
  StudentAllowanceLink,
  StudentBudgetPeriod,
  StudentDashboardSummary,
  StudentExpense,
} from '../types/studentBudget.ts';
import type { MonthlyAllowanceLedger } from './monthlyAllowanceEngine.ts';
import { studentBudgetApi } from './studentBudgetApi.ts';
import { computePeriodSpendable } from './studentBudgetEngine.ts';

const LINK_FLAG_KEY = 'ff_sb_allowance_link_connected';
const LINK_CURRENCY_KEY = 'ff_sb_allowance_link_currency';
const SYNC_QUEUE_KEY = 'ff_sb_ma_sync_queue_v1';

export interface QueuedAllowanceSyncOp {
  idempotencyKey: string;
  externalExpenseId: string;
  action: 'upsert' | 'delete';
  date?: string;
  amountMinorUnits?: number;
  currencyCode: CurrencyCode;
  categoryName?: string;
  description?: string;
  notes?: string;
}

export function setLocalAllowanceLinkFlag(connected: boolean, currencyCode?: CurrencyCode | null): void {
  try {
    localStorage.setItem(LINK_FLAG_KEY, connected ? '1' : '0');
    if (connected && currencyCode) {
      localStorage.setItem(LINK_CURRENCY_KEY, currencyCode);
    } else if (!connected) {
      localStorage.removeItem(LINK_CURRENCY_KEY);
    }
  } catch {
    // ignore
  }
}

export function getLocalAllowanceLinkCurrency(): CurrencyCode | null {
  try {
    const val = localStorage.getItem(LINK_CURRENCY_KEY);
    if (val === 'INR' || val === 'USD' || val === 'EUR' || val === 'GBP') return val;
    return null;
  } catch {
    return null;
  }
}

export function isLocalAllowanceLinkFlagSet(): boolean {
  try {
    return localStorage.getItem(LINK_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

export function loadAllowanceSyncQueue(): QueuedAllowanceSyncOp[] {
  try {
    const raw = localStorage.getItem(SYNC_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as QueuedAllowanceSyncOp[]) : [];
  } catch {
    return [];
  }
}

function saveAllowanceSyncQueue(queue: QueuedAllowanceSyncOp[]): void {
  try {
    localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // ignore
  }
}

export async function enqueueAndSyncAllowanceExpense(op: Omit<QueuedAllowanceSyncOp, 'idempotencyKey'>): Promise<void> {
  if (!isLocalAllowanceLinkFlagSet()) return;
  const resolvedCurrency = op.currencyCode || getLocalAllowanceLinkCurrency();
  if (!resolvedCurrency) return;
  const idempotencyKey =
    op.amountMinorUnits !== undefined
      ? `ma_sync_${op.action}_${op.externalExpenseId}_${op.amountMinorUnits}_${op.date ?? ''}`
      : `ma_sync_${op.action}_${op.externalExpenseId}_meta_${op.date ?? ''}_${op.categoryName ?? ''}_${op.description ?? ''}`;
  const fullOp: QueuedAllowanceSyncOp = { ...op, currencyCode: resolvedCurrency, idempotencyKey };
  try {
    await studentBudgetApi.syncAllowanceExpense(
      {
        externalExpenseId: fullOp.externalExpenseId,
        action: fullOp.action,
        ...(fullOp.date !== undefined ? { date: fullOp.date } : {}),
        ...(fullOp.amountMinorUnits !== undefined ? { amountMinorUnits: fullOp.amountMinorUnits } : {}),
        currencyCode: fullOp.currencyCode,
        ...(fullOp.categoryName !== undefined ? { categoryName: fullOp.categoryName } : {}),
        ...(fullOp.description !== undefined ? { description: fullOp.description } : {}),
        ...(fullOp.notes !== undefined ? { notes: fullOp.notes } : {}),
      },
      fullOp.idempotencyKey
    );
  } catch {
    const q = loadAllowanceSyncQueue();
    if (!q.some((item) => item.idempotencyKey === fullOp.idempotencyKey)) {
      saveAllowanceSyncQueue([...q, fullOp]);
    }
  }
}

export async function flushAllowanceSyncQueue(): Promise<number> {
  const q = loadAllowanceSyncQueue();
  if (q.length === 0) return 0;
  const remaining: QueuedAllowanceSyncOp[] = [];
  let flushed = 0;
  for (const op of q) {
    try {
      await studentBudgetApi.syncAllowanceExpense(
        {
          externalExpenseId: op.externalExpenseId,
          action: op.action,
          ...(op.date !== undefined ? { date: op.date } : {}),
          ...(op.amountMinorUnits !== undefined ? { amountMinorUnits: op.amountMinorUnits } : {}),
          currencyCode: op.currencyCode,
          ...(op.categoryName !== undefined ? { categoryName: op.categoryName } : {}),
          ...(op.description !== undefined ? { description: op.description } : {}),
          ...(op.notes !== undefined ? { notes: op.notes } : {}),
        },
        op.idempotencyKey
      );
      flushed += 1;
    } catch {
      remaining.push(op);
    }
  }
  saveAllowanceSyncQueue(remaining);
  return flushed;
}

export interface SyncedAllowanceContext {
  connected: boolean;
  studentId: string;
  studentName: string;
  fundingSource: string;
  currentMonthKey: string;
  baseMonthlyBudgetMinor: number;
  carryForwardMinor: number;
  availableMonthlyBudgetMinor: number;
  monthlySpentMinor: number;
  emergencyReserveMinor: number;
  savingsBalanceMinor: number;
}

/**
 * Pure adapter that projects Student Budget Manager's authoritative monthly budget
 * and carry-forward into Monthly Allowance's ledger & expense view without mutating
 * historical Monthly Allowance deposits or creating duplicate expenses.
 */
export interface IntegrationConsistencyResult {
  healthy: boolean;
  syncedCount: number;
  missingInStudentBudgetCount: number;
  duplicateCount: number;
  studentBudgetReconciliationDiffMinor: number;
  pendingQueueCount: number;
  issues: string[];
}

export function runIntegrationConsistencyCheck(params: {
  link: StudentAllowanceLink | null;
  summary: StudentDashboardSummary | null;
  studentExpenses: readonly StudentExpense[];
  maExpenses: readonly ExpenseTransaction[];
  pendingQueueCount?: number;
}): IntegrationConsistencyResult {
  const { link, summary, studentExpenses, maExpenses, pendingQueueCount = 0 } = params;
  const issues: string[] = [];

  if (!summary) {
    return {
      healthy: true,
      syncedCount: 0,
      missingInStudentBudgetCount: 0,
      duplicateCount: 0,
      studentBudgetReconciliationDiffMinor: 0,
      pendingQueueCount,
      issues: [],
    };
  }

  // Detect duplicate externalSourceId entries among active synced expenses
  const seenExtIds = new Map<string, number>();
  let syncedCount = 0;
  for (const se of studentExpenses) {
    if (se.reversedAt || !se.externalSourceId) continue;
    syncedCount += 1;
    seenExtIds.set(se.externalSourceId, (seenExtIds.get(se.externalSourceId) ?? 0) + 1);
  }
  const duplicateCount = Array.from(seenExtIds.values()).filter((c) => c > 1).length;
  if (duplicateCount > 0) {
    issues.push(`Detected ${duplicateCount} duplicate synced transaction(s).`);
  }

  // Detect MA expenses missing from Student Budget when connected
  let missingInStudentBudgetCount = 0;
  if (link?.connected && link.studentId === summary.student.id) {
    for (const ma of maExpenses) {
      if (ma.deletedAt || ma.id.startsWith('sb_exp_')) continue;
      if (!seenExtIds.has(`ma_exp:${ma.id}`)) {
        missingInStudentBudgetCount += 1;
      }
    }
    if (missingInStudentBudgetCount > 0) {
      issues.push(`${missingInStudentBudgetCount} Monthly Allowance expense(s) pending sync.`);
    }
    if (link.currencyCode !== summary.student.currencyCode) {
      issues.push(`Currency mismatch: link ${link.currencyCode} vs student ${summary.student.currencyCode}.`);
    }
  }

  if (summary.reconciliationDiffMinor !== 0) {
    issues.push(`Ledger reconciliation mismatch: ${summary.reconciliationDiffMinor} minor units.`);
  }
  if (pendingQueueCount > 0) {
    issues.push(`${pendingQueueCount} offline sync operation(s) queued for retry.`);
  }

  return {
    healthy: issues.length === 0,
    syncedCount,
    missingInStudentBudgetCount,
    duplicateCount,
    studentBudgetReconciliationDiffMinor: summary.reconciliationDiffMinor,
    pendingQueueCount,
    issues,
  };
}

export function buildSyncedAllowanceOverlay(params: {
  link: StudentAllowanceLink | null;
  summary: StudentDashboardSummary | null;
  currentPeriod: StudentBudgetPeriod | null;
  studentExpenses: readonly StudentExpense[];
  fundingSource?: string;
  baseLedger: MonthlyAllowanceLedger;
  baseExpenses: readonly ExpenseTransaction[];
}): {
  context: SyncedAllowanceContext | null;
  effectiveLedger: MonthlyAllowanceLedger;
  effectiveExpenses: ExpenseTransaction[];
} {
  const { link, summary, currentPeriod, studentExpenses, fundingSource, baseLedger, baseExpenses } = params;

  if (!link || !link.connected || !summary || summary.student.id !== link.studentId) {
    return {
      context: null,
      effectiveLedger: baseLedger,
      effectiveExpenses: [...baseExpenses],
    };
  }

  const monthKey = summary.currentMonthKey;
  const baseMonthlyBudgetMinor = currentPeriod?.fundedAllocationMinor ?? summary.currentMonthFundedMinor;
  const carryForwardMinor = currentPeriod?.beginningCarryForwardMinor ?? summary.currentMonthCarryForwardMinor;
  const availableMonthlyBudgetMinor = currentPeriod
    ? computePeriodSpendable(currentPeriod)
    : summary.currentMonthSpendableMinor;

  const context: SyncedAllowanceContext = {
    connected: true,
    studentId: summary.student.id,
    studentName: summary.student.displayName,
    fundingSource: fundingSource || 'Student Budget Manager',
    currentMonthKey: monthKey,
    baseMonthlyBudgetMinor,
    carryForwardMinor,
    availableMonthlyBudgetMinor,
    monthlySpentMinor: summary.currentMonthExpensesMinor,
    emergencyReserveMinor: summary.emergencyReserveMinor,
    savingsBalanceMinor: summary.savingsBalanceMinor,
  };

  // Inject read-only in-memory synced funding for currentMonthKey without touching persisted deposits
  const syncedDeposit =
    availableMonthlyBudgetMinor > 0
      ? {
          id: `__sb_sync_${summary.student.id}_${monthKey}`,
          monthKey,
          amountPaise: availableMonthlyBudgetMinor,
          date: `${monthKey}-01`,
          note: `${context.fundingSource} (Synced: Base ${Math.round(baseMonthlyBudgetMinor / 100)} + Carry ${Math.round(carryForwardMinor / 100)})`,
          idempotencyKey: `sb_sync_${summary.student.id}_${monthKey}`,
          createdAt: link.connectedAt,
        }
      : null;

  const effectiveLedger: MonthlyAllowanceLedger = syncedDeposit
    ? {
        ...baseLedger,
        activeMonthKey: monthKey,
        deposits: [
          ...baseLedger.deposits.filter((d) => !d.id.startsWith('__sb_sync_')),
          syncedDeposit,
        ],
      }
    : baseLedger;

  // Merge expenses without duplicating any expense that already originated in Monthly Allowance
  const existingExternalIds = new Set(
    baseExpenses.map((e) => e.id)
  );
  const syncedStudentExpenses: ExpenseTransaction[] = [];
  for (const se of studentExpenses) {
    if (se.reversedAt) continue;
    if (se.periodId !== monthKey) continue;
    if (se.sourceModule === 'monthly_allowance' && se.externalSourceId) {
      const origId = se.externalSourceId.replace(/^ma_exp:/, '');
      if (existingExternalIds.has(origId)) continue;
    }
    syncedStudentExpenses.push({
      id: `sb_exp_${se.id}`,
      userId: se.ownerUid,
      billId: null,
      type: 'variable',
      categoryId: se.categoryId || 'cat_other',
      categoryName: se.categoryName,
      amountPaise: se.amountMinorUnits,
      date: se.date,
      description: se.description,
      paymentMethod: se.paymentMethod || 'upi_bank',
      notes: se.notes || '',
      createdAt: se.createdAt,
      updatedAt: se.updatedAt,
    } as ExpenseTransaction);
  }

  return {
    context,
    effectiveLedger,
    effectiveExpenses: [...baseExpenses, ...syncedStudentExpenses],
  };
}
