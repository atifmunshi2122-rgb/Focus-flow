import type { ThemeConfig, SavedCustomTheme } from './theme.ts';
import type { RoomCustomization } from '../features/study-room/customization-types.ts';
import type { StudyPlannerSettings } from '../features/planner/types.ts';
import type { UserAvatarConfig } from '../features/avatar/avatar-catalog.ts';
export * from './theme.ts';

export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP';

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl: string;
  createdAt: string;
  focusFlowId?: string | null;
  focusFlowIdStatus?: 'active' | 'revoked';
}

export type DashboardWidgetId =
  | 'hero'
  | 'clock_greeting'
  | 'focus_kpis'
  | 'todays_priorities'
  | 'study_pulse'
  | 'productivity_goals'
  | 'finance_kpis'
  | 'upcoming_bills'
  | 'recent_transactions'
  | 'gamification';

export type DashboardWidgetSize = 'compact' | 'standard' | 'wide';
export type DashboardLayoutPreset = 'executive' | 'focus_first' | 'finance_pulse' | 'minimal';

export interface DashboardLayoutConfig {
  preset: DashboardLayoutPreset;
  widgetOrder: DashboardWidgetId[];
  hiddenWidgets: DashboardWidgetId[];
  widgetSizes: Partial<Record<DashboardWidgetId, DashboardWidgetSize>>;
}

export interface DashboardLayoutsByViewport {
  desktop?: DashboardLayoutConfig;
  tablet?: DashboardLayoutConfig;
  mobile?: DashboardLayoutConfig;
}

export interface NavigationCustomizationPrefs {
  hiddenTabs?: string[];
  pinnedTabs?: string[];
  defaultLandingTab?: string;
  sidebarCollapsedByDevice?: {
    desktop?: boolean;
    tablet?: boolean;
  };
}

export interface VisualEffectsPrefs {
  grainEnabled?: boolean;
  ambientGlowEnabled?: boolean;
  glassBlurEnabled?: boolean;
  holographicBorders?: boolean;
}

export interface ModuleSyncPreferences {
  tasks?: boolean;
  finance?: boolean;
  focus?: boolean;
  study?: boolean;
  habits?: boolean;
  autoSync?: boolean;
  pollIntervalSec?: number;
}

export interface NotificationPreferences {
  enabled: boolean;
  taskDeadlines: boolean;
  upcomingBills: boolean;
  billLeadDays: number;
  overdueBills: boolean;
  focusCompletion: boolean;
  dailyFocusGoal: boolean;
  budgetWarnings: boolean;
  budgetWarningPercent: number;
  syncFailures: boolean;
}

export interface UserSettings {
  userId: string;
  currency: CurrencyCode;
  timezone?: string; // Default: 'Asia/Kolkata'
  pomodoroWorkDuration: number; // minutes
  shortBreakDuration: number;
  longBreakDuration: number;
  longBreakInterval?: number;
  autoSwitchSessions: boolean;
  soundEnabled: boolean;
  soundVolume?: number; // 0-100 master volume percentage (default: 70)
  theme: 'light' | 'dark' | 'system';
  themeConfig?: ThemeConfig;
  savedThemes?: SavedCustomTheme[];
  activeSavedThemeId?: string | null;
  googleSpreadsheetId?: string;
  lastSyncedAt?: string;
  updatedAt?: string;
  dailyFocusGoalMinutes?: number;
  weeklyFocusGoalMinutes?: number;
  monthlyFocusGoalMinutes?: number;
  selectedPresetId?: string | null;
  monthlyBudgetPaise?: number;
  dailySpendingLimitPaise?: number;
  dailyLimitRolloverEnabled?: boolean;
  dailyLimitOverspendMode?: 'next_day' | 'monthly_pool' | 'none';
  weeklySpendingLimitPaise?: number;
  categoryBudgets?: Record<string, number>;
  studyRoomCustomization?: RoomCustomization;
  studyPlannerSettings?: StudyPlannerSettings;
  avatarConfig?: UserAvatarConfig;
  dashboardLayout?: DashboardLayoutConfig;
  dashboardLayoutsByViewport?: DashboardLayoutsByViewport;
  navigationPrefs?: NavigationCustomizationPrefs;
  visualEffectsPrefs?: VisualEffectsPrefs;
  accessibilityPrefs?: Record<string, unknown>;
  moduleSyncSettings?: ModuleSyncPreferences;
  notificationPrefs?: NotificationPreferences;
  favoriteStyleIds?: string[];
  favoriteThemeIds?: string[];
  keyboardShortcutsEnabled?: boolean;
  // v1.8 Feature Extensions
  hourlyEarningRate?: number;
  timeVsMoneyEnabled?: boolean;
  doomscrollHourlyTax?: number;
  birthDate?: string;
  lifeHorizonYears?: number;
  binauralBeatsVolume?: number;
  binauralBeatsPreset?: string;
  typingWarmupEnabled?: boolean;
  hideFinancialInReceipt?: boolean;
  myHomeState?: {
    roomStyle?: string;
    petSpecies?: 'cat' | 'dog';
    apartmentTierOverride?: 'auto' | 'studio' | 'balcony' | 'penthouse';
    shopState?: { ownedIds: string[]; placedItems: Array<{ itemId: string; x: number; y: number; z: number; rotationY: number }>; spentCoins: number };
    customFrames?: Array<{ id: string; preset?: string; title?: string; imageDataUrl?: string | null; [key: string]: unknown }>;
    dreamCityId?: string;
    arcadeHighScore?: number;
    isStandingDesk?: boolean;
    paperMessages?: Array<{ id: string; senderName: string; sourceLabel: string; message: string; createdAt: string; read: boolean }>;
    updatedAt?: number;
  };
}

export interface SubtaskItem {
  id: string;
  title: string;
  done: boolean;
}

export type TaskRecurrence = 'none' | 'daily' | 'weekly' | 'monthly';

export interface Task {
  id: string;
  userId: string;
  title: string;
  description: string;
  priority: 'low' | 'medium' | 'high';
  important?: boolean;
  status: 'todo' | 'in_progress' | 'completed';
  category?: string;
  subtasks?: SubtaskItem[];
  recurrence?: TaskRecurrence;
  order?: number;
  estimatedPomodoros: number;
  completedPomodoros: number;
  dueDate: string | null;
  completedAt?: string | null;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  // Study Syllabus Integration linkage
  subjectId?: string | null;
  subjectCode?: string | null;
  topicId?: string | null;
  unit?: string | null;
  subtopicTitle?: string | null;
}

export interface FocusSession {
  id: string;
  userId: string;
  taskId: string | null;
  taskTitle?: string | null;
  subjectCode?: string | null;
  subjectId?: string | null;
  topicId?: string | null;
  activityType?: 'study' | 'practice' | 'theory' | 'revision' | null;
  mode: 'work' | 'short_break' | 'long_break';
  source?: 'live_timer' | 'expired_recovery' | 'stopwatch' | 'manual_log' | 'import' | 'unverified_direct' | string | null;
  serverVerified?: boolean;
  presetId?: string | null;
  durationMinutes: number;
  durationSeconds: number;
  actualDurationSeconds?: number;
  completed: boolean;
  status?: 'in_progress' | 'completed' | 'interrupted';
  interrupted?: boolean;
  pauseCount?: number;
  totalPauseSeconds?: number;
  interruptionReason?: string;
  startedAt: string;
  endedAt: string | null;
  endReason?: 'completed' | 'reset' | 'skipped' | 'abandoned' | null;
  createdAt?: string;
}

export interface ExpenseCategory {
  id: string;
  userId: string;
  name: string;
  type: 'fixed' | 'variable' | 'both';
  icon: string;
  color: string;
}

export interface RecurringExpense {
  id: string;
  userId: string;
  name: string;
  amountPaise: number;
  categoryId: string;
  categoryName?: string;
  recurrence: 'monthly' | 'quarterly' | 'yearly';
  dueDay: number;
  isActive: boolean;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface Bill {
  id: string;
  userId: string;
  recurringExpenseId: string | null;
  name: string;
  amountPaise: number;
  categoryId: string;
  categoryName?: string;
  categoryColor?: string;
  dueDate: string;
  status: 'PAID' | 'UNPAID' | 'OVERDUE';
  paymentDate: string | null;
  notes: string;
  periodKey: string;
  lastPaymentId?: string | null;
  lastPaymentIdempotencyKey?: string | null;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentHistory {
  id: string;
  userId: string;
  billId: string;
  billName?: string;
  amountPaise: number;
  paidDate: string;
  paymentMethod: 'credit_card' | 'debit_card' | 'upi_bank' | 'cash' | 'other';
  transactionRef: string;
  idempotencyKey?: string;
  notes: string;
  status?: 'completed' | 'reversed';
  reversedAt?: string | null;
  createdAt: string;
}

export interface IncomeTransaction {
  id: string;
  userId: string;
  source: string;
  amountPaise: number;
  date: string;
  category: string;
  notes: string;
  deletedAt?: string | null;
  createdAt: string;
  sourceModule?: 'finance_os' | 'student_budget' | 'monthly_allowance';
  sourceRecordId?: string;
  sourceStudentId?: string;
  sourceRevision?: number;
}

export type FinancialTransactionKind =
  | 'expense'
  | 'money_borrowed'
  | 'money_lent'
  | 'loan_repayment'
  | 'loan_recovery';

export interface ExpenseTransaction {
  id: string;
  userId: string;
  billId: string | null;
  type: 'fixed' | 'variable';
  transactionKind?: FinancialTransactionKind;
  principalPaise?: number;
  interestPaise?: number;
  counterparty?: string;
  linkedLoanId?: string | null;
  idempotencyKey?: string;
  categoryId: string;
  categoryName?: string;
  categoryColor?: string;
  amountPaise: number;
  date: string;
  description: string;
  paymentMethod: 'credit_card' | 'debit_card' | 'upi_bank' | 'cash' | 'other';
  notes: string;
  deletedAt?: string | null;
  createdAt: string;
  sourceModule?: 'finance_os' | 'student_budget' | 'monthly_allowance';
  sourceRecordId?: string;
  sourceStudentId?: string;
  sourceRevision?: number;
}

export interface SavingsGoal {
  id: string;
  userId: string;
  title: string;
  targetPaise: number;
  savedPaise: number;
  targetDate: string | null;
  color: string;
  createdAt: string;
  updatedAt: string;
}

export interface TimeBlock {
  id: string;
  userId: string;
  date: string; // YYYY-MM-DD in target timezone
  title: string;
  startMinute: number; // 0 - 1440
  endMinute: number;   // 0 - 1440
  category: string;
  taskId?: string | null;
  revisionId?: string | null;
  completed: boolean;
  notes?: string;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Habit {
  id: string;
  userId: string;
  title: string;
  description?: string;
  category: string;
  color: string;
  frequency: 'daily' | 'weekly' | 'custom';
  targetDaysPerWeek: number;
  customDays?: number[]; // 0 = Sunday, 6 = Saturday
  completedDates: string[]; // YYYY-MM-DD
  bestStreakDays: number;
  reminderTime?: string;
  archived?: boolean;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  // Sheet Hub import linkage (deterministic deduplication & future two-way sync)
  sourceSpreadsheetId?: string | null;
  sourceSheetId?: string | number | null;
  sourceRowId?: string | null;
  sourceMappingKey?: string | null;
  sourceLayout?: 'matrix' | 'log' | null;
}

export interface BudgetEnvelope {
  id: string;
  userId: string;
  name: string;
  categoryId?: string | null;
  allocatedPaise: number;
  spentPaise?: number;
  monthKey: string; // YYYY-MM
  color: string;
  notes?: string;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionPlan {
  id: string;
  userId: string;
  name: string;
  amountPaise: number;
  categoryId: string;
  categoryName?: string;
  billingCycle: 'monthly' | 'quarterly' | 'yearly';
  nextRenewalDate: string; // YYYY-MM-DD
  reminderDays: number;
  autoRenew: boolean;
  status: 'active' | 'paused' | 'cancelled';
  websiteUrl?: string;
  notes?: string;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  userId: string;
  action: 'create' | 'update' | 'delete' | 'restore' | 'pay' | 'undo_payment' | 'import_backup' | 'purge' | 'envelope_transfer' | 'backup_restore';
  entityType: 'task' | 'income' | 'expense' | 'bill' | 'time_block' | 'envelope' | 'subscription' | 'habit' | 'settings' | 'backup';
  entityId: string;
  entityTitle?: string;
  details?: string;
  timestamp: string;
}

export interface DurableSyncOperation {
  id: string;
  userId: string;
  entityType:
    | 'focus_session'
    | 'task'
    | 'income'
    | 'expense'
    | 'bill'
    | 'budget'
    | 'savings_goal'
    | 'category'
    | 'full_sync';
  action: 'append' | 'update' | 'delete' | 'full_sync';
  sheetName: string;
  payload: unknown;
  dedupeKey?: string;
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'failed_recoverable';
  attempts: number;
  lastAttemptAt?: string | null;
  nextRetryAt?: number | null; // epoch ms for exponential backoff
  errorMessage?: string | null;
  createdAt: string;
}

export interface TrashRecord {
  id: string;
  entityType: 'task' | 'income' | 'expense' | 'bill' | 'time_block' | 'envelope' | 'subscription' | 'habit';
  title: string;
  subtitle: string;
  amountPaise?: number;
  deletedAt: string;
}

export interface DashboardData {
  todayFocusMinutes: number;
  weeklyFocusMinutes?: number;
  completedPomodoroSessions: number;
  focusStreakDays: number;
  bestStreakDays?: number;
  completedTasksCount?: number;
  pendingTasksCount?: number;
  todayIncomePaise?: number;
  todayExpensesPaise?: number;
  todayVariableExpensesPaise?: number;
  weeklyExpensesPaise?: number;
  monthlyIncomePaise: number;
  monthlyExpensesPaise: number;
  fixedExpensesPaise: number;
  variableExpensesPaise: number;
  remainingBalancePaise: number;
  paidBillsCount: number;
  unpaidBillsCount: number;
  totalPaidAmountPaise: number;
  totalUnpaidAmountPaise: number;
  upcomingPayments: Bill[];
  recentTransactions: Array<{
    id: string;
    type: 'income' | 'fixed' | 'variable';
    name: string;
    category: string;
    amountPaise: number;
    date: string;
    notes?: string;
    paymentMethod?: string;
  }>;
}

export interface FinanceSummaryData {
  filter: string;
  startDate: string;
  endDate: string;
  totalIncomePaise: number;
  totalExpensePaise: number;
  fixedExpensesPaise: number;
  variableExpensesPaise: number;
  remainingBalancePaise: number;
  cashInPaise?: number;
  cashOutPaise?: number;
  ordinarySpendingPaise?: number;
  loanSummary?: {
    totalBorrowedPrincipalPaise: number;
    totalRepaidPrincipalPaise: number;
    totalInterestPaidPaise: number;
    outstandingBorrowedPaise: number;
    totalLentPrincipalPaise: number;
    totalRecoveredPrincipalPaise: number;
    outstandingLentPaise: number;
    ordinarySpendingPaise: number;
  };
  totalPaidAmountPaise: number;
  totalUnpaidAmountPaise: number;
  paidBillsCount: number;
  unpaidBillsCount: number;
  categoryBreakdown: Array<{
    categoryId?: string;
    name: string;
    color: string;
    amountPaise: number;
  }>;
  monthlyTrend: Array<{
    month: string;
    incomePaise: number;
    expensePaise: number;
  }>;
  integrationMeta?: {
    sourceHealth?: 'complete' | 'partial' | 'stale' | 'failed';
    financeExpensesHealth?: 'live' | 'stale' | 'failed';
    financeIncomesHealth?: 'live' | 'stale' | 'failed';
    financeBillsHealth?: 'live' | 'stale' | 'failed';
    studentBudgetHealth?: 'complete' | 'partial' | 'failed';
    failedStudentProfiles?: string[];
    studentBudgetLoadError?: string;
    studentBudgetExpensesIncluded: number;
    studentBudgetReceiptsIncluded: number;
    deduplicatedMaCount: number;
    deduplicatedReceiptCount?: number;
    potentialDuplicateReceiptsCount?: number;
    excludedMultiCurrencyProfiles: string[];
  };
}

export type FinancialReportType =
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'category'
  | 'income'
  | 'expense'
  | 'budget';

export interface FocusStatsData {
  last7Days: Array<{
    date: string;
    dayName: string;
    minutes: number;
    sessionsCount: number;
  }>;
  dailyHeatmap?: Array<{
    date: string;
    minutes: number;
    sessionsCount: number;
  }>;
  weeklyMinutes?: number;
  monthMinutes: number;
  monthSessionsCount: number;
  totalMinutes: number;
  totalCompletedSessions: number;
}

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface OfflineOutboxOperation {
  id: string;
  userId: string;
  dedupeKey: string;
  operationType:
    | 'create_task'
    | 'update_task'
    | 'delete_task'
    | 'create_focus_session'
    | 'update_focus_session'
    | 'record_interruption'
    | 'save_pomodoro_goal'
    | 'delete_pomodoro_goal'
    | 'save_pomodoro_preset'
    | 'delete_pomodoro_preset'
    | 'create_income'
    | 'update_income'
    | 'delete_income'
    | 'create_expense'
    | 'update_expense'
    | 'delete_expense'
    | 'create_recurring'
    | 'update_recurring'
    | 'delete_recurring'
    | 'create_bill'
    | 'pay_bill'
    | 'undo_bill_payment'
    | 'delete_bill'
    | 'save_time_block'
    | 'delete_time_block'
    | 'save_envelope'
    | 'delete_envelope'
    | 'save_subscription'
    | 'delete_subscription'
    | 'create_savings_goal'
    | 'update_savings_goal'
    | 'contribute_savings_goal'
    | 'delete_savings_goal'
    | 'save_habit'
    | 'toggle_habit'
    | 'delete_habit'
    | 'update_settings'
    | 'save_study_tier'
    | 'delete_study_tier'
    | 'save_study_subject'
    | 'delete_study_subject'
    | 'save_study_topic'
    | 'delete_study_topic'
    | 'save_study_revision'
    | 'record_study_recall'
    | 'delete_study_revision'
    | 'save_study_mistake'
    | 'delete_study_mistake'
    | 'save_study_goal'
    | 'delete_study_goal'
    | 'save_study_flashcard'
    | 'delete_study_flashcard'
    | 'save_study_quiz'
    | 'delete_study_quiz'
    | 'save_study_plan'
    | 'delete_study_plan'
    | 'save_study_plan_task'
    | 'delete_study_plan_task'
    | 'save_study_note'
    | 'delete_study_note'
    | 'save_study_exam'
    | 'delete_study_exam'
    | 'save_study_resource'
    | 'delete_study_resource'
    | 'save_career_os';
  payload: Record<string, unknown>;
  createdAt: string;
  attempts: number;
  lastAttemptAt?: string;
  lastError?: string;
}

export * from './study.ts';
export * from './pomodoro.ts';
export * from './vault.ts';
export * from './features15.ts';

