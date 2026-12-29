import type {
  Bill,
  DashboardData,
  ExpenseTransaction,
  FinanceSummaryData,
  Habit,
  NotificationPreferences,
  SavingsGoal,
  Task,
  UserSettings,
} from '../types/index.ts';
import type { StudyExam, StudyRevision } from '../types/study.ts';
import type { OpportunityRecord } from '../types/opportunity.ts';
import { formatCurrency } from './currency.ts';
import { DEFAULT_TIMEZONE, addDays, formatDateInTimezone, getStartOfWeek } from './dateTime.ts';
import { isHabitScheduledOnDate } from './productivityIntelligence.ts';

export type NotificationSeverity = 'info' | 'warning' | 'danger' | 'success';

export interface AppNotificationItem {
  id: string;
  severity: NotificationSeverity;
  category: 'task' | 'bill' | 'focus' | 'budget' | 'sync' | 'habit' | 'study' | 'opportunity' | 'recovery';
  title: string;
  message: string;
  targetTab:
    | 'dashboard'
    | 'focus'
    | 'tasks'
    | 'finance'
    | 'bills'
    | 'analytics'
    | 'settings'
    | 'habits'
    | 'study'
    | 'opportunity_os'
    | 'recovery';
  actionLabel: string;
}

function getMinuteInTimezone(now: Date, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    return h * 60 + m;
  } catch {
    return now.getHours() * 60 + now.getMinutes();
  }
}

function isWithinQuietHours(
  minuteOfDay: number,
  quietHours?: { startMinute: number; endMinute: number } | null
): boolean {
  if (!quietHours) return false;
  const { startMinute, endMinute } = quietHours;
  if (startMinute === endMinute) return false;
  if (startMinute < endMinute) {
    return minuteOfDay >= startMinute && minuteOfDay < endMinute;
  }
  return minuteOfDay >= startMinute || minuteOfDay < endMinute;
}

const DEFAULT_PREFS: NotificationPreferences = {
  enabled: true,
  taskDeadlines: true,
  upcomingBills: true,
  billLeadDays: 3,
  overdueBills: true,
  focusCompletion: true,
  dailyFocusGoal: true,
  budgetWarnings: true,
  budgetWarningPercent: 80,
  syncFailures: true,
};

export function evaluateDeterministicNotifications(input: {
  settings: UserSettings | null;
  tasks: Task[];
  bills: Bill[];
  dashboard: DashboardData | null;
  financeSummary: FinanceSummaryData | null;
  savingsGoals?: SavingsGoal[];
  expenses?: ExpenseTransaction[];
  syncLastError?: string | null;
  habits?: Habit[];
  studyRevisions?: StudyRevision[];
  studyExams?: StudyExam[];
  opportunities?: OpportunityRecord[];
  backupWarning?: string | null;
  quietHours?: { startMinute: number; endMinute: number } | null;
  now?: Date;
}): AppNotificationItem[] {
  const prefs: NotificationPreferences = {
    ...DEFAULT_PREFS,
    ...(input.settings?.notificationPrefs || {}),
  };
  if (!prefs.enabled) return [];

  const items: AppNotificationItem[] = [];
  const tz = input.settings?.timezone || DEFAULT_TIMEZONE;
  const currency = input.settings?.currency;
  const now = input.now || new Date();
  const todayStr = formatDateInTimezone(now, tz);
  const weekKey = getStartOfWeek(now, tz);

  if (prefs.overdueBills) {
    const overdue = input.bills.filter((b) => !b.deletedAt && b.status === 'OVERDUE');
    if (overdue.length > 0) {
      const total = overdue.reduce((acc, b) => acc + b.amountPaise, 0);
      items.push({
        id: `bills_overdue_${overdue.length}`,
        severity: 'danger',
        category: 'bill',
        title: `${overdue.length} Overdue Bill${overdue.length > 1 ? 's' : ''}`,
        message: `${formatCurrency(total, currency)} past due (${overdue[0].name}${overdue.length > 1 ? ` +${overdue.length - 1} more` : ''}).`,
        targetTab: 'bills',
        actionLabel: 'Pay Bills',
      });
    }
  }

  if (prefs.upcomingBills) {
    const horizonStr = addDays(todayStr, Math.max(1, prefs.billLeadDays || 3));

    const upcoming = input.bills.filter(
      (b) =>
        !b.deletedAt &&
        b.status === 'UNPAID' &&
        b.dueDate >= todayStr &&
        b.dueDate <= horizonStr
    );
    if (upcoming.length > 0) {
      const total = upcoming.reduce((acc, b) => acc + b.amountPaise, 0);
      items.push({
        id: `bills_upcoming_${upcoming.length}`,
        severity: 'warning',
        category: 'bill',
        title: `${upcoming.length} Bill${upcoming.length > 1 ? 's' : ''} Due Soon`,
        message: `${formatCurrency(total, currency)} due within ${prefs.billLeadDays} days.`,
        targetTab: 'bills',
        actionLabel: 'Review Schedule',
      });
    }
  }

  if (prefs.taskDeadlines) {
    const dueOrOverdue = input.tasks.filter(
      (t) =>
        !t.deletedAt &&
        t.status !== 'completed' &&
        Boolean(t.dueDate) &&
        (t.dueDate as string) <= todayStr
    );
    if (dueOrOverdue.length > 0) {
      const overdueCount = dueOrOverdue.filter((t) => (t.dueDate as string) < todayStr).length;
      items.push({
        id: `tasks_due_${dueOrOverdue.length}`,
        severity: overdueCount > 0 ? 'warning' : 'info',
        category: 'task',
        title:
          overdueCount > 0
            ? `${dueOrOverdue.length} Task${dueOrOverdue.length > 1 ? 's' : ''} Due / Overdue`
            : `${dueOrOverdue.length} Task${dueOrOverdue.length > 1 ? 's' : ''} Due Today`,
        message: `${dueOrOverdue[0].title}${dueOrOverdue.length > 1 ? ` and ${dueOrOverdue.length - 1} more` : ''}.`,
        targetTab: 'tasks',
        actionLabel: 'Open Tasks',
      });
    }
  }

  if (prefs.budgetWarnings && input.settings?.monthlyBudgetPaise && input.settings.monthlyBudgetPaise > 0 && input.dashboard) {
    const cap = input.settings.monthlyBudgetPaise;
    const spent = input.dashboard.monthlyExpensesPaise;
    const pct = Math.round((spent / cap) * 100);
    const threshold = Math.max(50, Math.min(100, prefs.budgetWarningPercent || 80));
    if (pct >= 100) {
      items.push({
        id: `budget_exceeded_${pct}`,
        severity: 'danger',
        category: 'budget',
        title: 'Monthly Budget Exceeded',
        message: `Spent ${formatCurrency(spent, currency)} of ${formatCurrency(cap, currency)} (${pct}%).`,
        targetTab: 'finance',
        actionLabel: 'Inspect Budgets',
      });
    } else if (pct >= threshold) {
      items.push({
        id: `budget_warn_${pct}`,
        severity: 'warning',
        category: 'budget',
        title: `Budget at ${pct}% Capacity`,
        message: `${formatCurrency(cap - spent, currency)} remaining in your monthly spending limit.`,
        targetTab: 'finance',
        actionLabel: 'View Budgets',
      });
    }
  }

  if (prefs.budgetWarnings && input.settings?.categoryBudgets && input.financeSummary) {
    for (const cat of input.financeSummary.categoryBreakdown) {
      const cap = cat.categoryId ? input.settings.categoryBudgets[cat.categoryId] : undefined;
      if (cap && cap > 0 && cat.amountPaise >= (cap * (prefs.budgetWarningPercent || 80)) / 100) {
        const pct = Math.round((cat.amountPaise / cap) * 100);
        items.push({
          id: `cat_budget_${cat.categoryId || cat.name}`,
          severity: pct >= 100 ? 'danger' : 'warning',
          category: 'budget',
          title: `${cat.name}: ${pct}% of Budget`,
          message: `${formatCurrency(cat.amountPaise, currency)} spent vs ${formatCurrency(cap, currency)} target.`,
          targetTab: 'finance',
          actionLabel: 'Manage Budgets',
        });
      }
    }
  }

  // Daily Spending Limit Alert
  if (
    prefs.budgetWarnings &&
    input.settings?.dailySpendingLimitPaise &&
    input.settings.dailySpendingLimitPaise > 0 &&
    input.dashboard?.todayExpensesPaise !== undefined
  ) {
    const dailyLimit = input.settings.dailySpendingLimitPaise;
    const spentToday = input.dashboard.todayExpensesPaise;
    if (spentToday >= dailyLimit) {
      items.push({
        id: `daily_limit_reached_${todayStr}`,
        severity: 'danger',
        category: 'budget',
        title: 'Daily Spending Limit Reached',
        message: `Spent ${formatCurrency(spentToday, currency)} today against your ${formatCurrency(dailyLimit, currency)} daily ceiling.`,
        targetTab: 'finance',
        actionLabel: 'Inspect Spending',
      });
    }
  }

  // Weekly Spending Limit Alert
  if (
    prefs.budgetWarnings &&
    input.settings?.weeklySpendingLimitPaise &&
    input.settings.weeklySpendingLimitPaise > 0 &&
    input.expenses
  ) {
    const weeklyLimit = input.settings.weeklySpendingLimitPaise;
    const spentWeek = input.expenses
      .filter((e) => !e.deletedAt && e.date >= weekKey && e.date <= todayStr)
      .reduce((sum, e) => sum + e.amountPaise, 0);
    const pct = Math.round((spentWeek / weeklyLimit) * 100);
    const threshold = Math.max(50, Math.min(100, prefs.budgetWarningPercent || 80));
    if (pct >= 100) {
      items.push({
        id: `weekly_limit_exceeded_${weekKey}`,
        severity: 'danger',
        category: 'budget',
        title: 'Weekly Budget Exceeded',
        message: `Spent ${formatCurrency(spentWeek, currency)} this week against your ${formatCurrency(weeklyLimit, currency)} budget (${pct}%).`,
        targetTab: 'finance',
        actionLabel: 'View Budgets',
      });
    } else if (pct >= threshold) {
      items.push({
        id: `weekly_limit_warning_${weekKey}`,
        severity: 'warning',
        category: 'budget',
        title: `Weekly Budget at ${pct}%`,
        message: `${formatCurrency(weeklyLimit - spentWeek, currency)} remaining in this week's spending allowance.`,
        targetTab: 'finance',
        actionLabel: 'View Budgets',
      });
    }
  }

  // Savings Goal Milestones
  if (input.savingsGoals) {
    for (const goal of input.savingsGoals) {
      if ((goal as { deletedAt?: string | null }).deletedAt) continue;
      if (goal.targetPaise > 0) {
        const pct = Math.round((goal.savedPaise / goal.targetPaise) * 100);
        if (pct >= 100) {
          items.push({
            id: `goal_achieved_${goal.id}`,
            severity: 'success',
            category: 'budget',
            title: `Goal Achieved: ${goal.title}!`,
            message: `Congratulations! You've reached 100% of your ${formatCurrency(goal.targetPaise, currency)} target.`,
            targetTab: 'finance',
            actionLabel: 'View Goals',
          });
        }
      }
    }
  }

  // Unusual Single Expense Detection
  if (prefs.budgetWarnings && input.expenses && input.expenses.length > 0) {
    const todayExpenses = input.expenses.filter((e) => !e.deletedAt && e.date === todayStr);
    const largeExpenseThresholdPaise = currency === 'INR' ? 1_000_000 : 25_000;
    for (const exp of todayExpenses) {
      if (exp.amountPaise >= largeExpenseThresholdPaise) {
        items.push({
          id: `unusual_expense_${exp.id}`,
          severity: 'info',
          category: 'budget',
          title: 'Large Expense Recorded',
          message: `${exp.description}: ${formatCurrency(exp.amountPaise, currency)} logged today.`,
          targetTab: 'finance',
          actionLabel: 'Inspect Ledger',
        });
      }
    }
  }

  if (prefs.dailyFocusGoal && input.dashboard && input.settings) {
    const goal = Math.max(15, input.settings.dailyFocusGoalMinutes || 100);
    if (input.dashboard.todayFocusMinutes >= goal) {
      items.push({
        id: `focus_goal_hit_${todayStr}`,
        severity: 'success',
        category: 'focus',
        title: 'Daily Focus Goal Reached',
        message: `Completed ${input.dashboard.todayFocusMinutes} min against your ${goal} min target.`,
        targetTab: 'focus',
        actionLabel: 'View Stats',
      });
    }
  }

  // Pending Habits Reminder
  if (input.habits && input.habits.length > 0) {
    const pendingHabits = input.habits.filter(
      (h) =>
        !h.deletedAt &&
        !h.archived &&
        isHabitScheduledOnDate(h, todayStr) &&
        !(h.completedDates || []).includes(todayStr)
    );
    if (pendingHabits.length > 0) {
      items.push({
        id: `habits_pending_${todayStr}`,
        severity: 'info',
        category: 'habit',
        title: `${pendingHabits.length} Habit${pendingHabits.length > 1 ? 's' : ''} Remaining Today`,
        message: `${pendingHabits[0].title}${pendingHabits.length > 1 ? ` and ${pendingHabits.length - 1} more` : ''} scheduled for today.`,
        targetTab: 'habits',
        actionLabel: 'Complete Habits',
      });
    }
  }

  // Daily Planning Reminder: If active tasks exist but none are scheduled for today
  if (prefs.taskDeadlines) {
    const activeUncompletedTasks = input.tasks.filter((t) => !t.deletedAt && t.status !== 'completed');
    const todayTasks = input.tasks.filter(
      (t) =>
        !t.deletedAt &&
        (t.dueDate === todayStr ||
          (t.completedAt && formatDateInTimezone(new Date(t.completedAt), tz) === todayStr))
    );
    if (todayTasks.length === 0 && activeUncompletedTasks.length > 0) {
      items.push({
        id: `daily_plan_needed_${todayStr}`,
        severity: 'info',
        category: 'task',
        title: 'Plan Your Day',
        message: 'No tasks scheduled for today yet. Review and set your daily priority list.',
        targetTab: 'tasks',
        actionLabel: 'Plan Today',
      });
    }
  }

  if (prefs.syncFailures && input.syncLastError) {
    items.push({
      id: 'sheets_sync_error',
      severity: 'warning',
      category: 'sync',
      title: 'Google Sheets Sync Deferred',
      message: input.syncLastError,
      targetTab: 'settings',
      actionLabel: 'Sync Settings',
    });
  }

  // Study OS: due revisions & approaching exams
  const dueRevisions = (input.studyRevisions || []).filter(
    (r) => !r.deletedAt && r.status !== 'mastered' && r.nextRevisionAt && r.nextRevisionAt <= todayStr
  );
  if (dueRevisions.length > 0) {
    items.push({
      id: `study_revisions_due_${todayStr}_${dueRevisions.length}`,
      severity: dueRevisions.some((r) => r.nextRevisionAt < todayStr) ? 'warning' : 'info',
      category: 'study',
      title: `${dueRevisions.length} Study Revision${dueRevisions.length > 1 ? 's' : ''} Due`,
      message: `${dueRevisions[0].topicTitle || dueRevisions[0].subjectCode || 'Topic'} is ready for spaced review.`,
      targetTab: 'study',
      actionLabel: 'Review Now',
    });
  }

  const examHorizon = addDays(todayStr, 7);
  const upcomingExams = (input.studyExams || []).filter(
    (ex) => !ex.deletedAt && ex.examDate && ex.examDate >= todayStr && ex.examDate <= examHorizon
  );
  if (upcomingExams.length > 0) {
    const nextExam = upcomingExams.slice().sort((a, b) => a.examDate.localeCompare(b.examDate))[0];
    items.push({
      id: `study_exam_upcoming_${nextExam.id}_${nextExam.examDate}`,
      severity: nextExam.examDate === todayStr ? 'danger' : 'warning',
      category: 'study',
      title: nextExam.examDate === todayStr ? `Exam Today: ${nextExam.title}` : `Upcoming Exam: ${nextExam.title}`,
      message: `Scheduled for ${nextExam.examDate}.`,
      targetTab: 'study',
      actionLabel: 'Open Study OS',
    });
  }

  // Opportunity OS: deadlines within 3 days
  const oppHorizon = addDays(todayStr, 3);
  const urgentOpps = (input.opportunities || []).filter(
    (o) =>
      !o.deletedAt &&
      o.applicationDeadline &&
      o.applicationDeadline >= todayStr &&
      o.applicationDeadline <= oppHorizon &&
      o.status !== 'applied' &&
      o.status !== 'accepted' &&
      o.status !== 'rejected' &&
      o.status !== 'expired'
  );
  if (urgentOpps.length > 0) {
    const nextOpp = urgentOpps.slice().sort((a, b) => (a.applicationDeadline || '').localeCompare(b.applicationDeadline || ''))[0];
    items.push({
      id: `opp_deadline_${nextOpp.id}_${nextOpp.applicationDeadline}`,
      severity: nextOpp.applicationDeadline === todayStr ? 'danger' : 'warning',
      category: 'opportunity',
      title: `Deadline: ${nextOpp.title}`,
      message: `Application closes on ${nextOpp.applicationDeadline}.`,
      targetTab: 'opportunity_os',
      actionLabel: 'View Opportunity',
    });
  }

  // Data Recovery & Backup warning
  if (input.backupWarning) {
    items.push({
      id: `recovery_warning_${todayStr}`,
      severity: 'warning',
      category: 'recovery',
      title: 'Backup Attention Needed',
      message: input.backupWarning,
      targetTab: 'recovery',
      actionLabel: 'Open Recovery',
    });
  }

  // Deduplicate by stable ID and apply Quiet Hours for non-critical items
  const inQuietHours = isWithinQuietHours(getMinuteInTimezone(now, tz), input.quietHours);
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    if (inQuietHours && item.severity !== 'danger') return false;
    return true;
  });
}
