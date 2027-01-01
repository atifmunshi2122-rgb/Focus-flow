import type { CurrencyCode } from './index.ts';

export type StudentFundingCadence =
  | 'monthly'
  | 'quarterly'
  | 'half_yearly'
  | 'yearly'
  | 'custom';

export type StudentAllocationMode = 'equal' | 'custom';

export type StudentProfileStatus = 'active' | 'archived';

export type StudentPlanStatus = 'active' | 'paused' | 'archived';

export type StudentPeriodStatus = 'upcoming' | 'active' | 'closed';

export type StudentPaymentMethod =
  | 'cash'
  | 'upi_bank'
  | 'debit_card'
  | 'credit_card'
  | 'other';

export interface StudentProfile {
  id: string;
  ownerUid: string;
  displayName: string;
  currencyCode: CurrencyCode;
  timezone: string;
  status: StudentProfileStatus;
  notes?: string;
  schemaVersion: 1;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string | null;
}

export interface FundingPlan {
  id: string;
  studentId: string;
  ownerUid: string;
  cadence: StudentFundingCadence;
  coverageMonths: number;
  plannedMonthlyAmountMinor: number;
  currencyCode: CurrencyCode;
  effectiveFromMonth: string; // YYYY-MM
  expectedNextReceiptDate?: string | null; // YYYY-MM-DD
  allocationMode: StudentAllocationMode;
  status: StudentPlanStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReceiptMonthAllocation {
  monthKey: string;
  amountMinor: number;
}

export interface FundingReceipt {
  id: string;
  studentId: string;
  ownerUid: string;
  planId?: string | null;
  receivedAmountMinor: number;
  currencyCode: CurrencyCode;
  receivedDate: string; // YYYY-MM-DD
  coverageStartMonth: string; // YYYY-MM
  coverageMonths: number;
  allocationMode: StudentAllocationMode;
  allocations: ReceiptMonthAllocation[];
  unallocatedAmountMinor: number;
  sourceLabel?: string;
  note?: string;
  idempotencyKey: string;
  createdAt: string;
  reversedAt?: string | null;
  reversalReason?: string | null;
}

export interface StudentBudgetPeriod {
  id: string; // YYYY-MM
  studentId: string;
  ownerUid: string;
  monthKey: string; // YYYY-MM
  currencyCode: CurrencyCode;
  fundedAllocationMinor: number;
  plannedAllocationMinor: number;
  beginningCarryForwardMinor: number;
  approvedTransfersInMinor: number;
  approvedTransfersOutMinor: number;
  expensesTotalMinor: number;
  savingsTransfersOutMinor: number;
  endingUnspentMinor: number;
  status: StudentPeriodStatus;
  version: number;
  updatedAt: string;
  closedAt?: string | null;
}

export interface StudentExpense {
  id: string;
  studentId: string;
  ownerUid: string;
  periodId: string; // YYYY-MM
  date: string; // YYYY-MM-DD
  amountMinorUnits: number;
  currencyCode: CurrencyCode;
  categoryId?: string | null;
  categoryName: string;
  description: string;
  paymentMethod?: StudentPaymentMethod;
  notes?: string;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
  reversedAt?: string | null;
  reversalReason?: string | null;
}

export interface StudentBudgetTransfer {
  id: string;
  studentId: string;
  ownerUid: string;
  fromMonthKey: string;
  toMonthKey: string;
  amountMinorUnits: number;
  currencyCode: CurrencyCode;
  reason: string;
  approvedByUid: string;
  idempotencyKey: string;
  createdAt: string;
  reversedAt?: string | null;
}

export interface SavingsMovement {
  id: string;
  studentId: string;
  ownerUid: string;
  periodId?: string | null;
  type: 'deposit' | 'withdrawal';
  amountMinorUnits: number;
  currencyCode: CurrencyCode;
  date: string; // YYYY-MM-DD
  note: string;
  idempotencyKey: string;
  createdAt: string;
  reversedAt?: string | null;
}

export interface StudentAuditEvent {
  id: string;
  studentId: string;
  ownerUid: string;
  eventType:
    | 'profile_created'
    | 'profile_updated'
    | 'profile_archived'
    | 'profile_restored'
    | 'plan_created'
    | 'plan_updated'
    | 'receipt_recorded'
    | 'expense_recorded'
    | 'expense_updated'
    | 'expense_reversed'
    | 'transfer_approved'
    | 'savings_movement'
    | 'period_closed'
    | 'period_reopened';
  entityId: string;
  actorUid: string;
  summary: string;
  createdAt: string;
}

export interface StudentDashboardSummary {
  student: StudentProfile;
  activePlan: FundingPlan | null;
  currentMonthKey: string;
  currentPeriod: StudentBudgetPeriod | null;
  totalReceivedMinor: number;
  currentMonthFundedMinor: number;
  currentMonthSpendableMinor: number;
  currentMonthExpensesMinor: number;
  currentMonthUnspentMinor: number;
  protectedFutureFundsMinor: number;
  unallocatedReceiptBalanceMinor: number;
  savingsBalanceMinor: number;
  expectedNextReceiptDate: string | null;
  expectedNextReceiptAmountMinor: number;
  reconciliationDiffMinor: number;
}

export interface CurrencyGroupSummary {
  currencyCode: CurrencyCode;
  studentCount: number;
  totalReceivedMinor: number;
  totalCurrentSpendableMinor: number;
  totalCurrentExpensesMinor: number;
  totalProtectedFutureMinor: number;
  totalSavingsBalanceMinor: number;
}
