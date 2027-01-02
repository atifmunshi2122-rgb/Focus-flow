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

export type StudentBudgetMode = 'full_balance' | 'monthly_allocation';

export interface StudentProfile {
  id: string;
  ownerUid: string;
  displayName: string;
  currencyCode: CurrencyCode;
  timezone: string;
  status: StudentProfileStatus;
  budgetMode?: StudentBudgetMode;
  planningDurationMonths?: number;
  planningStartMonth?: string;
  emergencyReserveMinor?: number;
  notes?: string;
  schemaVersion: 1;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string | null;
}

export interface StudentFixedCommitment {
  id: string;
  studentId: string;
  ownerUid: string;
  title: string;
  categoryName: string;
  amountMinor: number;
  currencyCode: CurrencyCode;
  kind: 'one_time' | 'recurring';
  recurringGroupId?: string;
  dueDate: string; // YYYY-MM-DD
  status: 'unpaid' | 'paid';
  paidDate?: string | null;
  paidExpenseId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudentPlanningMetrics {
  budgetMode: StudentBudgetMode;
  planningDurationMonths: number;
  planningStartMonth: string;
  planningEndDate: string; // YYYY-MM-DD
  planStatus?: 'upcoming' | 'active' | 'ending_today' | 'expired';
  remainingDaysInPlan: number;
  unpaidCommitmentsMinor: number;
  availableDiscretionaryMinor: number;
  recommendedMonthlyMinor: number;
  recommendedDailyMinor: number;
  finalMonthRoundingMinor: number;
}

export type RecurringExpenseFrequency = 'weekly' | 'monthly' | 'quarterly' | 'custom';

export interface RecurringExpenseRule {
  id: string;
  studentId: string;
  ownerUid: string;
  title: string;
  categoryName: string;
  amountMinor: number;
  currencyCode: CurrencyCode;
  frequency: RecurringExpenseFrequency;
  intervalDays?: number;
  startDate: string; // YYYY-MM-DD
  endDate?: string | null; // YYYY-MM-DD
  nextDueDate: string; // YYYY-MM-DD
  status: 'active' | 'paused';
  lastConfirmedDueDate?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudentSavingsGoal {
  id: string;
  studentId: string;
  ownerUid: string;
  name: string;
  targetAmountMinor: number;
  currentSavedMinor: number;
  currencyCode: CurrencyCode;
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
  archivedAt?: string | null;
}

export type ForecastConfidence = 'insufficient' | 'low' | 'medium' | 'high';

export interface StudentForecast {
  averageDailySpendingMinor: number;
  averageMonthlySpendingMinor: number;
  estimatedRemainingDays: number | null;
  projectedEndOfMonthBalanceMinor: number;
  projectedFullDurationRemainingMinor: number;
  activeSpendableTotalMinor: number;
  confidence: ForecastConfidence;
  hasSufficientHistory: boolean;
  historyDaysCount: number;
  activeSpendDaysCount: number;
  rollingWindowDays: number;
  variableSpendingWindowMinor: number;
  recurringAndFixedWindowMinor: number;
  confidenceReason: string;
}

export interface BudgetAlertItem {
  id: string;
  kind: 'budget_80' | 'budget_100' | 'overspent' | 'low_balance' | 'recurring_due' | 'emergency_reserve';
  severity: 'warning' | 'danger' | 'info';
  title: string;
  message: string;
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

export interface OneTimeExpenseItem {
  categoryName: string;
  description: string;
  amountMinor: number;
}

export interface FundingReceipt {
  id: string;
  studentId: string;
  ownerUid: string;
  planId?: string | null;
  receivedAmountMinor: number;
  oneTimeExpensesMinor?: number;
  oneTimeItems?: OneTimeExpenseItem[];
  availableBudgetMinor?: number;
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
  carryForwardDisabled?: boolean;
  version: number;
  updatedAt: string;
  closedAt?: string | null;
}

export type StudentExpenseKind = 'variable' | 'recurring' | 'fixed_commitment';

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
  expenseKind?: StudentExpenseKind;
  paymentMethod?: StudentPaymentMethod;
  isEmergencyUse?: boolean;
  externalSourceId?: string | null;
  sourceModule?: 'student_budget' | 'monthly_allowance';
  syncRevision?: number;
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
  goalId?: string | null;
  goalName?: string | null;
  type: 'deposit' | 'withdrawal';
  creditToMonthlyAllowance?: boolean;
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
    | 'receipt_reversed'
    | 'expense_recorded'
    | 'expense_updated'
    | 'expense_reversed'
    | 'transfer_approved'
    | 'savings_movement'
    | 'period_closed'
    | 'period_reopened'
    | 'recurring_created'
    | 'recurring_updated'
    | 'recurring_confirmed'
    | 'savings_goal_created'
    | 'savings_goal_updated'
    | 'savings_goal_archived'
    | 'emergency_reserve_updated'
    | 'emergency_reserve_used'
    | 'allowance_connected'
    | 'allowance_disconnected'
    | 'allowance_expense_synced'
    | 'budget_mode_updated'
    | 'commitment_created'
    | 'commitment_paid'
    | 'commitment_deleted'
    | 'plan_reallocated';
  entityId: string;
  actorUid: string;
  summary: string;
  createdAt: string;
}

export interface StudentAllowanceLink {
  ownerUid: string;
  studentId: string;
  studentName: string;
  currencyCode: CurrencyCode;
  connected: boolean;
  connectedAt: string;
  disconnectedAt?: string | null;
  lastSyncedAt?: string | null;
  lastSyncError?: string | null;
}

export interface StudentDashboardSummary {
  student: StudentProfile;
  activePlan: FundingPlan | null;
  currentMonthKey: string;
  currentPeriod: StudentBudgetPeriod | null;
  totalReceivedMinor: number;
  totalOneTimeExpensesMinor: number;
  totalRegularExpensesMinor: number;
  totalRemainingMoneyMinor: number;
  emergencyReserveMinor: number;
  spendableAfterReserveMinor: number;
  currentMonthFundedMinor: number;
  currentMonthCarryForwardMinor: number;
  currentMonthSpendableMinor: number;
  currentMonthExpensesMinor: number;
  currentMonthUnspentMinor: number;
  nextMonthProjectedBudgetMinor: number;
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
