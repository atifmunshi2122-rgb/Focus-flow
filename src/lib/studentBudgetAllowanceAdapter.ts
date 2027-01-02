import type { CurrencyCode, ExpenseTransaction } from '../types/index.ts';
import type {
  StudentAllowanceLink,
  StudentBudgetPeriod,
  StudentDashboardSummary,
  StudentExpense,
  StudentFixedCommitment,
  StudentPlanningMetrics,
} from '../types/studentBudget.ts';
import type { MonthlyAllowanceLedger } from './monthlyAllowanceEngine.ts';
import { auth } from './firebase.ts';
import { studentBudgetApi } from './studentBudgetApi.ts';
import {
  computePeriodCommitmentBreakdown,
  computePeriodSpendable,
} from './studentBudgetEngine.ts';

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
  revision?: number;
  quarantinedReason?: string;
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
  const revSuffix = typeof op.revision === 'number' ? `_r${op.revision}` : '';
  const idempotencyKey =
    op.amountMinorUnits !== undefined
      ? `ma_sync_${op.action}_${op.externalExpenseId}_${op.amountMinorUnits}_${op.date ?? ''}${revSuffix}`
      : `ma_sync_${op.action}_${op.externalExpenseId}_meta_${op.date ?? ''}_${op.categoryName ?? ''}_${op.description ?? ''}${revSuffix}`;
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
        ...(resolvedStudentId ? { expectedStudentId: resolvedStudentId } : {}),
        ...(typeof fullOp.revision === 'number' ? { revision: fullOp.revision } : {}),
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

export function getAllowanceSyncQueueStatus(ownerUid?: string | null): {
  pendingCount: number;
  quarantinedCount: number;
  totalCount: number;
  items: QueuedAllowanceSyncOp[];
} {
  const items = loadAllowanceSyncQueue(ownerUid);
  let quarantinedCount = 0;
  for (const item of items) {
    if (item.quarantinedReason) quarantinedCount += 1;
  }
  return {
    pendingCount: items.length - quarantinedCount,
    quarantinedCount,
    totalCount: items.length,
    items,
  };
}

export type AllowanceConnectionState =
  | 'not_connected'
  | 'connecting'
  | 'connected'
  | 'sync_pending'
  | 'partially_synchronized'
  | 'connection_error'
  | 'disconnected';

export interface AllowanceConnectionStatus {
  state: AllowanceConnectionState;
  label: string;
  tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger';
  summary: string;
}

export function deriveAllowanceConnectionState(params: {
  link: StudentAllowanceLink | null;
  connecting?: boolean;
  pendingCount?: number;
  quarantinedCount?: number;
  consistency?: IntegrationConsistencyResult | null;
}): AllowanceConnectionStatus {
  const { link, connecting = false, pendingCount = 0, quarantinedCount = 0, consistency = null } = params;
  if (connecting) {
    return {
      state: 'connecting',
      label: 'Connecting',
      tone: 'info',
      summary: 'Verifying Monthly Allowance connection with the server...',
    };
  }
  if (!link) {
    return {
      state: 'not_connected',
      label: 'Not Connected',
      tone: 'neutral',
      summary: 'Monthly Allowance sync is not configured. Connect a profile to share budgets and expenses.',
    };
  }
  if (!link.connected) {
    if (link.disconnectedAt) {
      return {
        state: 'disconnected',
        label: 'Disconnected',
        tone: 'neutral',
        summary: `Disconnected from ${link.studentName}. Historical records remain preserved.`,
      };
    }
    return {
      state: 'not_connected',
      label: 'Not Connected',
      tone: 'neutral',
      summary: 'Monthly Allowance sync is not configured.',
    };
  }
  if (link.lastSyncError) {
    return {
      state: 'connection_error',
      label: 'Connection Error',
      tone: 'danger',
      summary: link.lastSyncError,
    };
  }
  const hasPartialIssues =
    quarantinedCount > 0 ||
    (consistency !== null &&
      (consistency.conflictingCount > 0 ||
        consistency.duplicateCount > 0 ||
        consistency.studentBudgetReconciliationDiffMinor !== 0));
  if (hasPartialIssues) {
    return {
      state: 'partially_synchronized',
      label: 'Partially Synchronized',
      tone: 'warning',
      summary: 'Some transactions have conflicts, duplicates, or profile mismatches that need attention.',
    };
  }
  const hasPending = pendingCount > 0 || (consistency !== null && consistency.missingInStudentBudgetCount > 0);
  if (hasPending) {
    return {
      state: 'sync_pending',
      label: 'Sync Pending',
      tone: 'warning',
      summary: 'Local transactions are waiting to synchronize with Student Budget Manager.',
    };
  }
  return {
    state: 'connected',
    label: 'Connected',
    tone: 'success',
    summary: `Connected to ${link.studentName} and synchronized.`,
  };
}

export async function flushAllowanceSyncQueueDetailed(
  ownerUid?: string | null,
  expectedStudentId?: string | null
): Promise<{ flushed: number; quarantined: number; remaining: number }> {
  const ownerScope = resolveOwnerScope(ownerUid);
  const resolvedExpectedStudentId = expectedStudentId || getLocalAllowanceLinkStudentId(ownerScope);
  if (!resolvedExpectedStudentId) {
    const q = loadAllowanceSyncQueue(ownerScope);
    return { flushed: 0, quarantined: 0, remaining: q.length };
  }
  const q = loadAllowanceSyncQueue(ownerScope);
  if (q.length === 0) return { flushed: 0, quarantined: 0, remaining: 0 };
  const remaining: QueuedAllowanceSyncOp[] = [];
  let flushed = 0;
  let quarantined = 0;
  for (const op of q) {
    if (op.studentId && op.studentId !== resolvedExpectedStudentId) {
      // Belongs to a different student profile; quarantine instead of corrupting current profile
      quarantined += 1;
      remaining.push({ ...op, quarantinedReason: 'STUDENT_PROFILE_MISMATCH' });
      continue;
    }
    try {
      const res = await studentBudgetApi.syncAllowanceExpense(
        {
          externalExpenseId: op.externalExpenseId,
          action: op.action,
          expectedStudentId: op.studentId || resolvedExpectedStudentId,
          ...(typeof op.revision === 'number' ? { revision: op.revision } : {}),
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
  return { flushed, quarantined, remaining: remaining.length };
}

export async function flushAllowanceSyncQueue(
  ownerUid?: string | null,
  expectedStudentId?: string | null
): Promise<number> {
  const res = await flushAllowanceSyncQueueDetailed(ownerUid, expectedStudentId);
  return res.flushed;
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
  unpaidCommitmentReserveMinor: number;
  flexibleSpendingAvailableMinor: number;
  remainingBalanceMinor: number;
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
  maActiveCount: number;
  missingInStudentBudgetCount: number;
  duplicateCount: number;
  conflictingCount: number;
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
      maActiveCount: 0,
      missingInStudentBudgetCount: 0,
      duplicateCount: 0,
      conflictingCount: 0,
      studentBudgetReconciliationDiffMinor: 0,
      pendingQueueCount,
      issues: [],
    };
  }

  // Detect duplicate externalSourceId entries among active synced expenses
  const seenExtIds = new Map<string, number>();
  const activeByExtId = new Map<string, StudentExpense>();
  let syncedCount = 0;
  for (const se of studentExpenses) {
    if (se.reversedAt || !se.externalSourceId) continue;
    syncedCount += 1;
    seenExtIds.set(se.externalSourceId, (seenExtIds.get(se.externalSourceId) ?? 0) + 1);
    if (!activeByExtId.has(se.externalSourceId)) {
      activeByExtId.set(se.externalSourceId, se);
    }
  }
  const duplicateCount = Array.from(seenExtIds.values()).filter((c) => c > 1).length;
  if (duplicateCount > 0) {
    issues.push(`Detected ${duplicateCount} duplicate synced transaction(s).`);
  }

  // Detect MA expenses missing or conflicting in Student Budget when connected
  let missingInStudentBudgetCount = 0;
  let conflictingCount = 0;
  let maActiveCount = 0;
  if (link?.connected && link.studentId === summary.student.id) {
    for (const ma of maExpenses) {
      if (ma.id.startsWith('sb_exp_')) continue;
      if (!ma.deletedAt) maActiveCount += 1;
      const extKey = `ma_exp:${ma.id}`;
      const matched = activeByExtId.get(extKey);
      if (ma.deletedAt) {
        if (matched && !matched.reversedAt) {
          conflictingCount += 1;
        }
        continue;
      }
      if (!matched) {
        missingInStudentBudgetCount += 1;
        continue;
      }
      const maMonth = (ma.date || '').slice(0, 7);
      const maCategory = (ma.categoryName || 'General').trim();
      const sbCategory = (matched.categoryName || 'General').trim();
      const maCurrency = (ma as { currencyCode?: CurrencyCode }).currencyCode || summary.student.currencyCode;
      if (
        matched.amountMinorUnits !== ma.amountPaise ||
        matched.date !== ma.date ||
        matched.periodId !== maMonth ||
        sbCategory !== maCategory ||
        matched.currencyCode !== maCurrency
      ) {
        conflictingCount += 1;
      }
    }
    if (missingInStudentBudgetCount > 0) {
      issues.push(`${missingInStudentBudgetCount} Monthly Allowance expense(s) pending sync.`);
    }
    if (conflictingCount > 0) {
      issues.push(`${conflictingCount} synced transaction(s) have conflicting amount/date/category/status values.`);
    }
    if (link.currencyCode !== summary.student.currencyCode) {
      issues.push(`Currency mismatch: link ${link.currencyCode} vs student ${summary.student.currencyCode}.`);
    }
    if (link.lastSyncError) {
      issues.push(`Last sync error: ${link.lastSyncError}`);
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
    maActiveCount,
    missingInStudentBudgetCount,
    duplicateCount,
    conflictingCount,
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
  commitments?: readonly StudentFixedCommitment[];
  planningMetrics?: StudentPlanningMetrics | null;
  fundingSource?: string;
  baseLedger: MonthlyAllowanceLedger;
  baseExpenses: readonly ExpenseTransaction[];
}): {
  context: SyncedAllowanceContext | null;
  effectiveLedger: MonthlyAllowanceLedger;
  effectiveExpenses: ExpenseTransaction[];
} {
  const {
    link,
    summary,
    currentPeriod,
    studentExpenses,
    commitments = [],
    planningMetrics,
    fundingSource,
    baseLedger,
    baseExpenses,
  } = params;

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

  const periodBreakdown = currentPeriod
    ? computePeriodCommitmentBreakdown({
        period: currentPeriod,
        expenses: studentExpenses,
        commitments,
      })
    : null;
  const unpaidCommitmentReserveMinor = periodBreakdown
    ? periodBreakdown.unpaidCommitmentReserveMinor
    : commitments
        .filter((c) => c.status === 'unpaid' && c.dueDate.slice(0, 7) === monthKey)
        .reduce((sum, c) => sum + c.amountMinor, 0);
  const flexibleSpendingAvailableMinor = isFullBalanceMode
    ? Math.max(0, availableMonthlyBudgetMinor - summary.currentMonthExpensesMinor)
    : periodBreakdown
      ? periodBreakdown.flexibleSpendingAvailableMinor
      : Math.max(0, availableMonthlyBudgetMinor - unpaidCommitmentReserveMinor - summary.currentMonthExpensesMinor);
  const remainingBalanceMinor = periodBreakdown
    ? periodBreakdown.remainingBalanceMinor
    : summary.currentMonthUnspentMinor;

  const context: SyncedAllowanceContext = {
    connected: true,
    studentId: summary.student.id,
    studentName: summary.student.displayName,
    fundingSource: fundingSource || 'Student Budget Manager',
    currentMonthKey: monthKey,
    baseMonthlyBudgetMinor,
    carryForwardMinor,
    availableMonthlyBudgetMinor,
    unpaidCommitmentReserveMinor,
    flexibleSpendingAvailableMinor,
    remainingBalanceMinor,
    monthlySpentMinor: summary.currentMonthExpensesMinor,
    emergencyReserveMinor: summary.emergencyReserveMinor,
    savingsBalanceMinor: summary.savingsBalanceMinor,
  };

  // Inject read-only in-memory synced funding for currentMonthKey without touching persisted deposits
  // Subtract current-month unpaid commitment reserves so daily allowance reflects flexible spending headroom.
  const effectiveMonthlyPoolMinor = Math.max(0, availableMonthlyBudgetMinor - unpaidCommitmentReserveMinor);
  const syncedDeposit =
    effectiveMonthlyPoolMinor > 0
      ? {
          id: `__sb_sync_${summary.student.id}_${monthKey}`,
          monthKey,
          amountPaise: effectiveMonthlyPoolMinor,
          date: `${monthKey}-01`,
          note: `${context.fundingSource} (Synced: Base ${Math.round(baseMonthlyBudgetMinor / 100)} + Carry ${Math.round(carryForwardMinor / 100)} − Reserves ${Math.round(unpaidCommitmentReserveMinor / 100)})`,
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
      type:
        se.expenseKind === 'fixed_commitment' || se.expenseKind === 'recurring'
          ? 'fixed'
          : 'variable',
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

export interface CrossModuleDiffItem {
  metric: string;
  studentBudgetValue: number | string;
  monthlyAllowanceValue: number | string | null;
  financeOverviewValue: number | string | null;
  reason: string;
}

export interface FinanceOverviewReconciliationSnapshot {
  monthlyBudgetLimitPaise?: number | null;
  carryForwardPaise?: number | null;
  reservedBillsPaise?: number | null;
  remainingBalancePaise?: number | null;
  totalExpensePaise?: number | null;
}

export interface CrossModuleReconciliationReport {
  reconciled: boolean;
  monthKey: string;
  currencyCode: CurrencyCode;
  studentId: string;
  metrics: {
    baseAllocationMinor: number;
    carryForwardMinor: number;
    actualExpensesMinor: number;
    paidCommitmentsMinor: number;
    unpaidReservesMinor: number;
    remainingBalanceMinor: number;
    flexibleSpendingMinor: number;
  };
  diffs: CrossModuleDiffItem[];
}

/**
 * Central cross-module reconciliation comparing Student Budget Manager,
 * Monthly Allowance overlay, and Finance Overview unified expenses for a given
 * student, month, and currency.
 */
export function reconcileCrossModuleLedgers(params: {
  monthKey: string;
  period: StudentBudgetPeriod | null;
  studentExpenses: readonly StudentExpense[];
  commitments: readonly StudentFixedCommitment[];
  allowanceContext: SyncedAllowanceContext | null;
  allowanceExpenses: readonly ExpenseTransaction[];
  financeOverviewExpenses: readonly ExpenseTransaction[];
  financeOverviewSummary?: FinanceOverviewReconciliationSnapshot | null;
}): CrossModuleReconciliationReport {
  const {
    monthKey,
    period,
    studentExpenses,
    commitments,
    allowanceContext,
    allowanceExpenses,
    financeOverviewExpenses,
    financeOverviewSummary = null,
  } = params;

  const diffs: CrossModuleDiffItem[] = [];
  const breakdown = period
    ? computePeriodCommitmentBreakdown({
        period,
        expenses: studentExpenses,
        commitments,
      })
    : {
        monthKey,
        baseAllocationMinor: 0,
        carryForwardMinor: 0,
        totalAvailableMinor: 0,
        unpaidCommitmentReserveMinor: 0,
        paidCommitmentExpensesMinor: 0,
        otherExpensesMinor: 0,
        actualExpensesPaidMinor: 0,
        flexibleSpendingAvailableMinor: 0,
        remainingBalanceMinor: 0,
      };

  const sbMonthExpenses = studentExpenses.filter(
    (e) => !e.reversedAt && e.periodId === monthKey
  );
  const sbExpenseSum = sbMonthExpenses.reduce((s, e) => s + e.amountMinorUnits, 0);

  const maMonthExpenses = allowanceExpenses.filter(
    (e) => !e.deletedAt && (e.date || '').slice(0, 7) === monthKey
  );
  const maExpenseSum = maMonthExpenses.reduce((s, e) => s + e.amountPaise, 0);

  const foMonthStudentExpenses = financeOverviewExpenses.filter(
    (e) =>
      !e.deletedAt &&
      (e.date || '').slice(0, 7) === monthKey &&
      !e.id.startsWith('sb_onetime_') &&
      (e.sourceModule === 'student_budget' ||
        sbMonthExpenses.some(
          (se) => se.sourceModule === 'monthly_allowance' && se.externalSourceId === `ma_exp:${e.id}`
        ))
  );
  const foExpenseSum = foMonthStudentExpenses.reduce((s, e) => s + e.amountPaise, 0);

  const foBase =
    financeOverviewSummary && financeOverviewSummary.monthlyBudgetLimitPaise != null
      ? financeOverviewSummary.monthlyBudgetLimitPaise
      : null;
  const foCarry =
    financeOverviewSummary && financeOverviewSummary.carryForwardPaise != null
      ? financeOverviewSummary.carryForwardPaise
      : null;
  const foReserve =
    financeOverviewSummary && financeOverviewSummary.reservedBillsPaise != null
      ? financeOverviewSummary.reservedBillsPaise
      : null;
  const foFlex =
    financeOverviewSummary && financeOverviewSummary.remainingBalancePaise != null
      ? financeOverviewSummary.remainingBalancePaise
      : null;

  if (allowanceContext && allowanceContext.currentMonthKey === monthKey) {
    if (
      allowanceContext.baseMonthlyBudgetMinor !== breakdown.baseAllocationMinor ||
      (foBase !== null && foBase !== breakdown.baseAllocationMinor)
    ) {
      diffs.push({
        metric: 'Original Monthly Base',
        studentBudgetValue: breakdown.baseAllocationMinor,
        monthlyAllowanceValue: allowanceContext.baseMonthlyBudgetMinor,
        financeOverviewValue: foBase,
        reason: 'Monthly base allocation diverges across modules.',
      });
    }
    if (
      allowanceContext.carryForwardMinor !== breakdown.carryForwardMinor ||
      (foCarry !== null && foCarry !== breakdown.carryForwardMinor)
    ) {
      diffs.push({
        metric: 'Carry Forward',
        studentBudgetValue: breakdown.carryForwardMinor,
        monthlyAllowanceValue: allowanceContext.carryForwardMinor,
        financeOverviewValue: foCarry,
        reason: 'Carry-forward mismatch across modules.',
      });
    }
    if (
      allowanceContext.unpaidCommitmentReserveMinor !== breakdown.unpaidCommitmentReserveMinor ||
      (foReserve !== null && foReserve !== breakdown.unpaidCommitmentReserveMinor)
    ) {
      diffs.push({
        metric: 'Unpaid Reserves',
        studentBudgetValue: breakdown.unpaidCommitmentReserveMinor,
        monthlyAllowanceValue: allowanceContext.unpaidCommitmentReserveMinor,
        financeOverviewValue: foReserve,
        reason: 'Unpaid commitment reserve mismatch across modules.',
      });
    }
    if (
      allowanceContext.flexibleSpendingAvailableMinor !== breakdown.flexibleSpendingAvailableMinor ||
      (foFlex !== null && foFlex !== breakdown.flexibleSpendingAvailableMinor)
    ) {
      diffs.push({
        metric: 'Flexible Spending',
        studentBudgetValue: breakdown.flexibleSpendingAvailableMinor,
        monthlyAllowanceValue: allowanceContext.flexibleSpendingAvailableMinor,
        financeOverviewValue: foFlex,
        reason: 'Flexible spending headroom mismatch across modules.',
      });
    }
    if (maExpenseSum !== sbExpenseSum) {
      diffs.push({
        metric: 'Monthly Allowance Expenses',
        studentBudgetValue: sbExpenseSum,
        monthlyAllowanceValue: maExpenseSum,
        financeOverviewValue: foExpenseSum,
        reason: 'Active Monthly Allowance expenses do not match Student Budget period expenses.',
      });
    }
  }

  if (foExpenseSum !== sbExpenseSum) {
    diffs.push({
      metric: 'Finance Overview Expenses',
      studentBudgetValue: sbExpenseSum,
      monthlyAllowanceValue: maExpenseSum,
      financeOverviewValue: foExpenseSum,
      reason: 'Finance Overview unified expenses do not match Student Budget period expenses.',
    });
  }

  return {
    reconciled: diffs.length === 0,
    monthKey,
    currencyCode: period?.currencyCode || 'INR',
    studentId: period?.studentId || allowanceContext?.studentId || '',
    metrics: {
      baseAllocationMinor: breakdown.baseAllocationMinor,
      carryForwardMinor: breakdown.carryForwardMinor,
      actualExpensesMinor: sbExpenseSum,
      paidCommitmentsMinor: breakdown.paidCommitmentExpensesMinor,
      unpaidReservesMinor: breakdown.unpaidCommitmentReserveMinor,
      remainingBalanceMinor: breakdown.remainingBalanceMinor,
      flexibleSpendingMinor: breakdown.flexibleSpendingAvailableMinor,
    },
    diffs,
  };
}
