import { getFirebaseIdToken } from './firebase.ts';
import { fetchWithPolicy } from './apiRequestPolicy.ts';
import type { CurrencyCode } from '../types/index.ts';
import type {
  BudgetAlertItem,
  FundingPlan,
  FundingReceipt,
  OneTimeExpenseItem,
  ReceiptMonthAllocation,
  RecurringExpenseFrequency,
  RecurringExpenseRule,
  SavingsMovement,
  StudentAllowanceLink,
  StudentAllocationMode,
  StudentAuditEvent,
  StudentBudgetMode,
  StudentBudgetPeriod,
  StudentBudgetTransfer,
  StudentDashboardSummary,
  StudentExpense,
  StudentFixedCommitment,
  StudentForecast,
  StudentFundingCadence,
  StudentPaymentMethod,
  StudentPlanningMetrics,
  StudentProfile,
  StudentSavingsGoal,
} from '../types/studentBudget.ts';

const BASE = '/api/finance/student-budgets';
const GUEST_SESSION_KEY = 'ff_guest_session_id';

function getGuestSessionId(): string {
  try {
    const existing = localStorage.getItem(GUEST_SESSION_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) return existing;
    const created = `gst_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(GUEST_SESSION_KEY, created);
    return created;
  } catch {
    return 'gst_student_budget_fallback';
  }
}

export function createIdempotencyKey(prefix = 'sb'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

async function sbFetch<T>(
  path: string,
  options: RequestInit = {},
  idempotencyKey?: string
): Promise<T> {
  const token = await getFirebaseIdToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : { 'x-demo-session': getGuestSessionId() }),
    ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    ...(options.headers as Record<string, string> | undefined),
  };
  const res = await fetchWithPolicy(
    `${BASE}${path}`,
    { cache: 'no-store', ...options, headers },
    { timeoutMs: 20_000, retry: options.method && options.method !== 'GET' ? 'never' : 'safe-read-only' }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data && (data.error || data.message)) || `Request failed (${res.status})`);
  }
  return data as T;
}

export interface StudentFullReport {
  summary: StudentDashboardSummary;
  planningMetrics: StudentPlanningMetrics;
  plans: FundingPlan[];
  receipts: FundingReceipt[];
  periods: StudentBudgetPeriod[];
  expenses: StudentExpense[];
  transfers: StudentBudgetTransfer[];
  savingsMovements: SavingsMovement[];
  recurringRules: RecurringExpenseRule[];
  savingsGoals: StudentSavingsGoal[];
  commitments: StudentFixedCommitment[];
  forecast: StudentForecast;
  alerts: BudgetAlertItem[];
  categoryBreakdown: Array<{ categoryName: string; totalMinor: number; count: number; percent: number }>;
  auditEvents: StudentAuditEvent[];
}

export const studentBudgetApi = {
  listProfiles(): Promise<{ profiles: StudentDashboardSummary[] }> {
    return sbFetch('/profiles');
  },
  createProfile(
    payload: {
      displayName: string;
      currencyCode: CurrencyCode;
      timezone: string;
      budgetMode?: StudentBudgetMode;
      planningDurationMonths?: number;
      planningStartMonth?: string;
      notes?: string;
    },
    idempotencyKey = createIdempotencyKey('stu')
  ): Promise<StudentProfile> {
    return sbFetch('/profiles', { method: 'POST', body: JSON.stringify(payload) }, idempotencyKey);
  },
  archiveProfile(studentId: string): Promise<StudentProfile> {
    return sbFetch(`/profiles/${encodeURIComponent(studentId)}/archive`, { method: 'POST', body: '{}' });
  },
  restoreProfile(studentId: string): Promise<StudentProfile> {
    return sbFetch(`/profiles/${encodeURIComponent(studentId)}/restore`, { method: 'POST', body: '{}' });
  },
  getReport(studentId: string): Promise<StudentFullReport> {
    return sbFetch(`/profiles/${encodeURIComponent(studentId)}/report`);
  },
  createPlan(
    studentId: string,
    payload: {
      cadence: StudentFundingCadence;
      coverageMonths: number;
      plannedMonthlyAmountMinor: number;
      currencyCode: CurrencyCode;
      effectiveFromMonth: string;
      expectedNextReceiptDate?: string | null;
      allocationMode: StudentAllocationMode;
    },
    idempotencyKey = createIdempotencyKey('pln')
  ): Promise<FundingPlan> {
    return sbFetch(
      `/profiles/${encodeURIComponent(studentId)}/plans`,
      { method: 'POST', body: JSON.stringify(payload) },
      idempotencyKey
    );
  },
  recordReceipt(
    studentId: string,
    payload: {
      planId?: string | null;
      receivedAmountMinor: number;
      oneTimeExpensesMinor?: number;
      oneTimeItems?: OneTimeExpenseItem[];
      currencyCode: CurrencyCode;
      receivedDate: string;
      coverageStartMonth: string;
      coverageMonths: number;
      allocationMode: StudentAllocationMode;
      allocations?: ReceiptMonthAllocation[];
      sourceLabel?: string;
      note?: string;
    },
    idempotencyKey = createIdempotencyKey('rcpt')
  ): Promise<FundingReceipt> {
    return sbFetch(
      `/profiles/${encodeURIComponent(studentId)}/receipts`,
      { method: 'POST', body: JSON.stringify(payload) },
      idempotencyKey
    );
  },
  recordExpense(
    studentId: string,
    monthKey: string,
    payload: {
      date: string;
      amountMinorUnits: number;
      currencyCode: CurrencyCode;
      categoryName: string;
      description: string;
      paymentMethod?: StudentPaymentMethod;
      useEmergencyReserve?: boolean;
      notes?: string;
    },
    idempotencyKey = createIdempotencyKey('exp')
  ): Promise<{ expense: StudentExpense; period: StudentBudgetPeriod }> {
    return sbFetch(
      `/profiles/${encodeURIComponent(studentId)}/periods/${encodeURIComponent(monthKey)}/expenses`,
      { method: 'POST', body: JSON.stringify(payload) },
      idempotencyKey
    );
  },
  updateExpense(
    studentId: string,
    expenseId: string,
    payload: {
      amountMinorUnits?: number;
      categoryName?: string;
      description?: string;
      date?: string;
      notes?: string;
    }
  ): Promise<StudentExpense> {
    return sbFetch(
      `/profiles/${encodeURIComponent(studentId)}/expenses/${encodeURIComponent(expenseId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) }
    );
  },
  reverseExpense(studentId: string, expenseId: string, reason: string): Promise<StudentExpense> {
    return sbFetch(
      `/profiles/${encodeURIComponent(studentId)}/expenses/${encodeURIComponent(expenseId)}/reverse`,
      { method: 'POST', body: JSON.stringify({ reason }) }
    );
  },
  reverseReceipt(studentId: string, receiptId: string, reason: string): Promise<FundingReceipt> {
    return sbFetch(
      `/profiles/${encodeURIComponent(studentId)}/receipts/${encodeURIComponent(receiptId)}/reverse`,
      { method: 'POST', body: JSON.stringify({ reason }) }
    );
  },
  approveTransfer(
    studentId: string,
    payload: {
      fromMonthKey: string;
      toMonthKey: string;
      amountMinorUnits: number;
      reason: string;
    },
    idempotencyKey = createIdempotencyKey('trf')
  ): Promise<{ transfer: StudentBudgetTransfer; fromPeriod: StudentBudgetPeriod; toPeriod: StudentBudgetPeriod }> {
    return sbFetch(
      `/profiles/${encodeURIComponent(studentId)}/transfers`,
      { method: 'POST', body: JSON.stringify(payload) },
      idempotencyKey
    );
  },
  recordSavingsMovement(
    studentId: string,
    payload: {
      periodId?: string | null;
      goalId?: string | null;
      type: 'deposit' | 'withdrawal';
      creditToMonthlyAllowance?: boolean;
      amountMinorUnits: number;
      date: string;
      note: string;
    },
    idempotencyKey = createIdempotencyKey('sav')
  ): Promise<{ movement: SavingsMovement; savingsBalanceMinor: number }> {
    return sbFetch(
      `/profiles/${encodeURIComponent(studentId)}/savings-movements`,
      { method: 'POST', body: JSON.stringify(payload) },
      idempotencyKey
    );
  },
  createRecurringRule(
    studentId: string,
    payload: {
      title: string;
      categoryName: string;
      amountMinor: number;
      currencyCode: CurrencyCode;
      frequency: RecurringExpenseFrequency;
      intervalDays?: number;
      startDate: string;
      endDate?: string | null;
    },
    idempotencyKey = createIdempotencyKey('rec')
  ): Promise<RecurringExpenseRule> {
    return sbFetch(
      `/profiles/${encodeURIComponent(studentId)}/recurring`,
      { method: 'POST', body: JSON.stringify(payload) },
      idempotencyKey
    );
  },
  updateRecurringRule(
    studentId: string,
    ruleId: string,
    payload: {
      title?: string;
      categoryName?: string;
      amountMinor?: number;
      frequency?: RecurringExpenseFrequency;
      intervalDays?: number;
      endDate?: string | null;
      status?: 'active' | 'paused';
    }
  ): Promise<RecurringExpenseRule> {
    return sbFetch(`/profiles/${encodeURIComponent(studentId)}/recurring/${encodeURIComponent(ruleId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  confirmRecurringExpense(
    studentId: string,
    ruleId: string,
    payload?: { dueDate?: string; useEmergencyReserve?: boolean },
    idempotencyKey = createIdempotencyKey('recconf')
  ): Promise<{ expense: StudentExpense; rule: RecurringExpenseRule }> {
    return sbFetch(
      `/profiles/${encodeURIComponent(studentId)}/recurring/${encodeURIComponent(ruleId)}/confirm`,
      { method: 'POST', body: JSON.stringify(payload ?? {}) },
      idempotencyKey
    );
  },
  createSavingsGoal(
    studentId: string,
    payload: { name: string; targetAmountMinor: number; currencyCode: CurrencyCode },
    idempotencyKey = createIdempotencyKey('gol')
  ): Promise<StudentSavingsGoal> {
    return sbFetch(
      `/profiles/${encodeURIComponent(studentId)}/savings-goals`,
      { method: 'POST', body: JSON.stringify(payload) },
      idempotencyKey
    );
  },
  updateSavingsGoal(
    studentId: string,
    goalId: string,
    payload: { name?: string; targetAmountMinor?: number }
  ): Promise<StudentSavingsGoal> {
    return sbFetch(`/profiles/${encodeURIComponent(studentId)}/savings-goals/${encodeURIComponent(goalId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  archiveSavingsGoal(studentId: string, goalId: string): Promise<StudentSavingsGoal> {
    return sbFetch(
      `/profiles/${encodeURIComponent(studentId)}/savings-goals/${encodeURIComponent(goalId)}/archive`,
      { method: 'POST', body: '{}' }
    );
  },
  setEmergencyReserve(studentId: string, amountMinor: number): Promise<StudentProfile> {
    return sbFetch(`/profiles/${encodeURIComponent(studentId)}/emergency-reserve`, {
      method: 'PATCH',
      body: JSON.stringify({ amountMinor }),
    });
  },
  setBudgetMode(
    studentId: string,
    payload: { budgetMode: StudentBudgetMode; planningDurationMonths?: number; planningStartMonth?: string }
  ): Promise<StudentProfile> {
    return sbFetch(`/profiles/${encodeURIComponent(studentId)}/planning-mode`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  createCommitment(
    studentId: string,
    payload: {
      title: string;
      categoryName: string;
      amountMinor: number;
      currencyCode: CurrencyCode;
      kind: 'one_time' | 'recurring';
      dueDate: string;
    },
    idempotencyKey = createIdempotencyKey('cmt')
  ): Promise<StudentFixedCommitment> {
    return sbFetch(
      `/profiles/${encodeURIComponent(studentId)}/commitments`,
      { method: 'POST', body: JSON.stringify(payload) },
      idempotencyKey
    );
  },
  payCommitment(
    studentId: string,
    commitmentId: string,
    paidDate: string,
    idempotencyKey = createIdempotencyKey('cmtpay')
  ): Promise<{ commitment: StudentFixedCommitment; expense: StudentExpense }> {
    return sbFetch(
      `/profiles/${encodeURIComponent(studentId)}/commitments/${encodeURIComponent(commitmentId)}/pay`,
      { method: 'POST', body: JSON.stringify({ paidDate }) },
      idempotencyKey
    );
  },
  deleteCommitment(
    studentId: string,
    commitmentId: string,
    scope: 'single' | 'series' = 'single'
  ): Promise<{ deleted: boolean; deletedCount?: number; deletedIds?: string[] }> {
    const query = scope === 'series' ? '?scope=series' : '';
    return sbFetch(`/profiles/${encodeURIComponent(studentId)}/commitments/${encodeURIComponent(commitmentId)}${query}`, {
      method: 'DELETE',
    });
  },
  reallocatePlan(
    studentId: string,
    payload: { coverageMonths: number; startMonth?: string }
  ): Promise<{ periods: StudentBudgetPeriod[] }> {
    return sbFetch(`/profiles/${encodeURIComponent(studentId)}/reallocate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  getAllowanceLink(): Promise<{ link: StudentAllowanceLink | null }> {
    return sbFetch('/allowance-link');
  },
  connectAllowanceLink(studentId: string): Promise<{ link: StudentAllowanceLink }> {
    return sbFetch('/allowance-link/connect', {
      method: 'POST',
      body: JSON.stringify({ studentId }),
    });
  },
  disconnectAllowanceLink(): Promise<{ link: StudentAllowanceLink | null }> {
    return sbFetch('/allowance-link/disconnect', {
      method: 'POST',
      body: '{}',
    });
  },
  syncAllowanceExpense(
    payload: {
      externalExpenseId: string;
      action: 'upsert' | 'delete';
      expectedStudentId?: string;
      revision?: number;
      date?: string;
      amountMinorUnits?: number;
      currencyCode: CurrencyCode;
      categoryName?: string;
      description?: string;
      expectedUpdatedAt?: string | null;
      notes?: string;
    },
    idempotencyKey = createIdempotencyKey('masync')
  ): Promise<{ synced: boolean; action?: string; expenseId?: string; reason?: string }> {
    return sbFetch(
      '/allowance-sync/expense',
      { method: 'POST', body: JSON.stringify(payload) },
      idempotencyKey
    );
  },
  closePeriod(
    studentId: string,
    monthKey: string,
    carryForwardUnspent: boolean
  ): Promise<{ closedPeriod: StudentBudgetPeriod; nextMonthPeriod: StudentBudgetPeriod | null }> {
    return sbFetch(
      `/profiles/${encodeURIComponent(studentId)}/periods/${encodeURIComponent(monthKey)}/close`,
      { method: 'POST', body: JSON.stringify({ carryForwardUnspent }) }
    );
  },
  reopenPeriod(studentId: string, monthKey: string, reason: string): Promise<StudentBudgetPeriod> {
    return sbFetch(
      `/profiles/${encodeURIComponent(studentId)}/periods/${encodeURIComponent(monthKey)}/reopen`,
      { method: 'POST', body: JSON.stringify({ reason }) }
    );
  },
};
