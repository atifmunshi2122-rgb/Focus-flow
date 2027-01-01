import { getFirebaseIdToken } from './firebase.ts';
import { fetchWithPolicy } from './apiRequestPolicy.ts';
import type { CurrencyCode } from '../types/index.ts';
import type {
  FundingPlan,
  FundingReceipt,
  ReceiptMonthAllocation,
  SavingsMovement,
  StudentAllocationMode,
  StudentAuditEvent,
  StudentBudgetPeriod,
  StudentBudgetTransfer,
  StudentDashboardSummary,
  StudentExpense,
  StudentFundingCadence,
  StudentPaymentMethod,
  StudentProfile,
} from '../types/studentBudget.ts';

const BASE = '/api/finance/student-budgets';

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
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    ...(options.headers as Record<string, string> | undefined),
  };
  const res = await fetchWithPolicy(
    `${BASE}${path}`,
    { ...options, headers },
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
  plans: FundingPlan[];
  receipts: FundingReceipt[];
  periods: StudentBudgetPeriod[];
  expenses: StudentExpense[];
  transfers: StudentBudgetTransfer[];
  savingsMovements: SavingsMovement[];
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
  reverseExpense(studentId: string, expenseId: string, reason: string): Promise<StudentExpense> {
    return sbFetch(
      `/profiles/${encodeURIComponent(studentId)}/expenses/${encodeURIComponent(expenseId)}/reverse`,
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
      type: 'deposit' | 'withdrawal';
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
