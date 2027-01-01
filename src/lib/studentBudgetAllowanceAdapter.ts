import type { CurrencyCode, ExpenseTransaction } from '../types/index.ts';
import type {
  StudentAllowanceLink,
  StudentBudgetPeriod,
  StudentDashboardSummary,
  StudentExpense,
  StudentPlanningMetrics,
} from '../types/studentBudget.ts';
import type { MonthlyAllowanceLedger } from './monthlyAllowanceEngine.ts';
import { auth } from './firebase.ts';
import { studentBudgetApi } from './studentBudgetApi.ts';
import { computePeriodSpendable } from './studentBudgetEngine.ts';

const LINK_FLAG_KEY_PREFIX = 'ff_sb_allowance_link_connected';
const LINK_CURRENCY_KEY_PREFIX = 'ff_sb_allowance_link_currency';
const LINK_STUDENT_KEY_PREFIX = 'ff_sb_allowance_link_student';
const SYNC_QUEUE_KEY_PREFIX = 'ff_sb_ma_sync_queue_v2';
const LEGACY_LINK_FLAG_KEY = 'ff_sb_allowance_link_connected';
const LEGACY_LINK_CURRENCY_KEY = 'ff_sb_allowance_link_currency';
const LEGACY_SYNC_QUEUE_KEY = 'ff_sb_ma_sync_queue_v1';

let activeAllowanceOwnerUid: string | null = null;

function resolveOwnerScope(ownerUid?: string | null): string {
  const uid = ownerUid || activeAllowanceOwnerUid || auth.currentUser?.uid || 'guest';
  return uid.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function scopedKey(prefix: string, ownerUid?: string | null): string {
  return `${prefix}:${resolveOwnerScope(ownerUid)}`;
}

function migrateLegacyAllowanceKeysIfNeeded(ownerUid?: string | null): void {
  const scope = resolveOwnerScope(ownerUid);
  if (scope === 'guest' && !ownerUid && !activeAllowanceOwnerUid && !auth.currentUser?.uid) {
    return;
  }
  try {
    const legacyFlag = localStorage.getItem(LEGACY_LINK_FLAG_KEY);
    if (legacyFlag !== null) {
      const targetFlagKey = scopedKey(LINK_FLAG_KEY_PREFIX, ownerUid);
      if (localStorage.getItem(targetFlagKey) === null) {
        localStorage.setItem(targetFlagKey, legacyFlag);
      }
      localStorage.removeItem(LEGACY_LINK_FLAG_KEY);
    }

    const legacyCurrency = localStorage.getItem(LEGACY_LINK_CURRENCY_KEY);
    if (legacyCurrency !== null) {
      const targetCurrencyKey = scopedKey(LINK_CURRENCY_KEY_PREFIX, ownerUid);
      if (localStorage.getItem(targetCurrencyKey) === null) {
        localStorage.setItem(targetCurrencyKey, legacyCurrency);
      }
      localStorage.removeItem(LEGACY_LINK_CURRENCY_KEY);
    }

    const legacyQueueRaw = localStorage.getItem(LEGACY_SYNC_QUEUE_KEY);
    if (legacyQueueRaw !== null) {
      const legacyItems = JSON.parse(legacyQueueRaw) as QueuedAllowanceSyncOp[];
      if (Array.isArray(legacyItems) && legacyItems.length > 0) {
        const targetQueueKey = scopedKey(SYNC_QUEUE_KEY_PREFIX, ownerUid);
        const existingRaw = localStorage.getItem(targetQueueKey);
        const existing: QueuedAllowanceSyncOp[] = existingRaw ? JSON.parse(existingRaw) : [];
        const seenKeys = new Set(existing.map((i) => i.idempotencyKey));
        const migrated = legacyItems
          .filter((item) => !item.ownerUid || resolveOwnerScope(item.ownerUid) === scope)
          .filter((item) => !seenKeys.has(item.idempotencyKey))
          .map((item) => ({ ...item, ownerUid: item.ownerUid || ownerUid || scope }));
        if (migrated.length > 0) {
          localStorage.setItem(targetQueueKey, JSON.stringify([...existing, ...migrated]));
        }
      }
      localStorage.removeItem(LEGACY_SYNC_QUEUE_KEY);
    }
  } catch {
    // ignore storage/parse errors
  }
}

export interface QueuedAllowanceSyncOp {
  idempotencyKey: string;
  ownerUid?: string;
  studentId?: string;
  externalExpenseId: string;
  action: 'upsert' | 'delete';
  date?: string;
  amountMinorUnits?: number;
  currencyCode: CurrencyCode;
  categoryName?: string;
  description?: string;
  notes?: string;
}

export function setLocalAllowanceLinkFlag(
  connected: boolean,
  currencyCode?: CurrencyCode | null,
  ownerUid?: string | null,
  studentId?: string | null
): void {
  if (ownerUid) activeAllowanceOwnerUid = ownerUid;
  try {
    localStorage.setItem(scopedKey(LINK_FLAG_KEY_PREFIX, ownerUid), connected ? '1' : '0');
    if (connected && currencyCode) {
      localStorage.setItem(scopedKey(LINK_CURRENCY_KEY_PREFIX, ownerUid), currencyCode);
    } else if (!connected) {
      localStorage.removeItem(scopedKey(LINK_CURRENCY_KEY_PREFIX, ownerUid));
    }
    if (connected && studentId) {
      localStorage.setItem(scopedKey(LINK_STUDENT_KEY_PREFIX, ownerUid), studentId);
    } else if (!connected) {
      localStorage.removeItem(scopedKey(LINK_STUDENT_KEY_PREFIX, ownerUid));
    }
  } catch {
    // ignore
  }
}

export function getLocalAllowanceLinkCurrency(ownerUid?: string | null): CurrencyCode | null {
  migrateLegacyAllowanceKeysIfNeeded(ownerUid);
  try {
    const val = localStorage.getItem(scopedKey(LINK_CURRENCY_KEY_PREFIX, ownerUid));
    if (val === 'INR' || val === 'USD' || val === 'EUR' || val === 'GBP') return val;
    return null;
  } catch {
    return null;
  }
}

export function getLocalAllowanceLinkStudentId(ownerUid?: string | null): string | null {
  try {
    return localStorage.getItem(scopedKey(LINK_STUDENT_KEY_PREFIX, ownerUid)) || null;
  } catch {
    return null;
  }
}

export function isLocalAllowanceLinkFlagSet(ownerUid?: string | null): boolean {
  migrateLegacyAllowanceKeysIfNeeded(ownerUid);
  try {
    return localStorage.getItem(scopedKey(LINK_FLAG_KEY_PREFIX, ownerUid)) === '1';
  } catch {
    return false;
  }
}

export function loadAllowanceSyncQueue(ownerUid?: string | null): QueuedAllowanceSyncOp[] {
  migrateLegacyAllowanceKeysIfNeeded(ownerUid);
  try {
    const raw = localStorage.getItem(scopedKey(SYNC_QUEUE_KEY_PREFIX, ownerUid));
    const parsed = raw ? (JSON.parse(raw) as QueuedAllowanceSyncOp[]) : [];
    const scope = resolveOwnerScope(ownerUid);
    return parsed.filter((item) => !item.ownerUid || resolveOwnerScope(item.ownerUid) === scope);
  } catch {
    return [];
  }
}

function saveAllowanceSyncQueue(queue: QueuedAllowanceSyncOp[], ownerUid?: string | null): void {
  try {
    localStorage.setItem(scopedKey(SYNC_QUEUE_KEY_PREFIX, ownerUid), JSON.stringify(queue));
  } catch {
    // ignore
  }
}

export async function enqueueAndSyncAllowanceExpense(
  op: Omit<QueuedAllowanceSyncOp, 'idempotencyKey'>
): Promise<void> {
  const ownerScope = resolveOwnerScope(op.ownerUid);
  if (!isLocalAllowanceLinkFlagSet(ownerScope)) return;
  const resolvedCurrency = op.currencyCode || getLocalAllowanceLinkCurrency(ownerScope);
  if (!resolvedCurrency) return;
  const resolvedStudentId = op.studentId || getLocalAllowanceLinkStudentId(ownerScope) || undefined;
  const idempotencyKey =
    op.amountMinorUnits !== undefined
      ? `ma_sync_${op.action}_${op.externalExpenseId}_${op.amountMinorUnits}_${op.date ?? ''}`
      : `ma_sync_${op.action}_${op.externalExpenseId}_meta_${op.date ?? ''}_${op.categoryName ?? ''}_${op.description ?? ''}`;
  const fullOp: QueuedAllowanceSyncOp = {
    ...op,
    ownerUid: ownerScope,
    ...(resolvedStudentId ? { studentId: resolvedStudentId } : {}),
    currencyCode: resolvedCurrency,
    idempotencyKey,
  };
  try {
    const res = await studentBudgetApi.syncAllowanceExpense(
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
    if (!res?.synced) {
      const q = loadAllowanceSyncQueue(ownerScope);
      if (!q.some((item) => item.idempotencyKey === fullOp.idempotencyKey)) {
        saveAllowanceSyncQueue([...q, fullOp], ownerScope);
      }
    }
  } catch {
    const q = loadAllowanceSyncQueue(ownerScope);
    if (!q.some((item) => item.idempotencyKey === fullOp.idempotencyKey)) {
      saveAllowanceSyncQueue([...q, fullOp], ownerScope);
    }
  }
}

export async function flushAllowanceSyncQueue(
  ownerUid?: string | null,
  expectedStudentId?: string | null
): Promise<number> {
  if (expectedStudentId === null) return 0;
  const ownerScope = resolveOwnerScope(ownerUid);
  const q = loadAllowanceSyncQueue(ownerScope);
  if (q.length === 0) return 0;
  const remaining: QueuedAllowanceSyncOp[] = [];
  let flushed = 0;
  for (const op of q) {
    if (expectedStudentId && op.studentId && op.studentId !== expectedStudentId) {
      // Belongs to a different student profile; keep isolated instead of corrupting current profile
      remaining.push(op);
      continue;
    }
    try {
      const res = await studentBudgetApi.syncAllowanceExpense(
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
      if (res?.synced) {
        flushed += 1;
      } else {
        remaining.push(op);
      }
    } catch {
      remaining.push(op);
    }
  }
  saveAllowanceSyncQueue(remaining, ownerScope);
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
  planningMetrics?: StudentPlanningMetrics | null;
  fundingSource?: string;
  baseLedger: MonthlyAllowanceLedger;
  baseExpenses: readonly ExpenseTransaction[];
}): {
  context: SyncedAllowanceContext | null;
  effectiveLedger: MonthlyAllowanceLedger;
  effectiveExpenses: ExpenseTransaction[];
} {
  const { link, summary, currentPeriod, studentExpenses, planningMetrics, fundingSource, baseLedger, baseExpenses } = params;

  if (!link || !link.connected || !summary || summary.student.id !== link.studentId) {
    return {
      context: null,
      effectiveLedger: baseLedger,
      effectiveExpenses: [...baseExpenses],
    };
  }

  const monthKey = summary.currentMonthKey;
  const isFullBalanceMode = summary.student.budgetMode === 'full_balance' && Boolean(planningMetrics);
  const baseMonthlyBudgetMinor = isFullBalanceMode
    ? planningMetrics!.recommendedMonthlyMinor
    : (currentPeriod?.fundedAllocationMinor ?? summary.currentMonthFundedMinor);
  const carryForwardMinor = isFullBalanceMode
    ? 0
    : (currentPeriod?.beginningCarryForwardMinor ?? summary.currentMonthCarryForwardMinor);
  const availableMonthlyBudgetMinor = isFullBalanceMode
    ? planningMetrics!.recommendedMonthlyMinor
    : currentPeriod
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
