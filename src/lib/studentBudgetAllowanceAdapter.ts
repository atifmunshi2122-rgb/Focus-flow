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
const SYNC_QUEUE_KEY = 'ff_sb_ma_sync_queue_v1';

export interface QueuedAllowanceSyncOp {
  idempotencyKey: string;
  externalExpenseId: string;
  action: 'upsert' | 'delete';
  date: string;
  amountMinorUnits: number;
  currencyCode: CurrencyCode;
  categoryName: string;
  description: string;
  notes?: string;
}

export function setLocalAllowanceLinkFlag(connected: boolean): void {
  try {
    localStorage.setItem(LINK_FLAG_KEY, connected ? '1' : '0');
  } catch {
    // ignore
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
  const idempotencyKey = `ma_sync_${op.action}_${op.externalExpenseId}_${op.amountMinorUnits}_${op.date}`;
  const fullOp: QueuedAllowanceSyncOp = { ...op, idempotencyKey };
  try {
    await studentBudgetApi.syncAllowanceExpense(
      {
        externalExpenseId: fullOp.externalExpenseId,
        action: fullOp.action,
        date: fullOp.date,
        amountMinorUnits: fullOp.amountMinorUnits,
        currencyCode: fullOp.currencyCode,
        categoryName: fullOp.categoryName,
        description: fullOp.description,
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
          date: op.date,
          amountMinorUnits: op.amountMinorUnits,
          currencyCode: op.currencyCode,
          categoryName: op.categoryName,
          description: op.description,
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
