import type {
  ExpenseTransaction,
  FocusSession,
  Habit,
  Task,
} from '../types/index.ts';
import type { StudyExam, StudyRevision, StudyTopic } from '../types/study.ts';
import type { NavTab } from '../context/AppContext.tsx';
import { DEFAULT_TIMEZONE, addDays, formatDateInTimezone } from './dateTime.ts';
import { isHabitScheduledOnDate } from './productivityIntelligence.ts';

export type AnalyticsTimeframe = 'today' | 'this_week' | 'this_month' | 'last_month';

export type DomainLoadStatus = 'loading' | 'loaded' | 'empty' | 'error';

export interface PeriodComparison {
  current: number;
  previous: number;
  delta: number;
  pctChange: number | null; // null when previous === 0 (never divide by zero)
  trend: 'up' | 'down' | 'flat';
}

export interface AnalyticsPeriodBounds {
  timeframe: AnalyticsTimeframe;
  currentStart: string;
  currentEnd: string;
  previousStart: string;
  previousEnd: string;
  label: string;
}

export interface ExecutiveKpiSummary {
  period: AnalyticsPeriodBounds;
  focus: {
    minutes: number;
    completedSessions: number;
    comparison: PeriodComparison;
  };
  tasks: {
    completed: number;
    eligible: number;
    completionRatePct: number | null;
    overdueCount: number;
    comparison: PeriodComparison;
  };
  study: {
    totalTopics: number;
    completedTopics: number;
    remainingTopics: number;
    progressPct: number | null;
    pendingRevisions: number;
    upcomingExamsCount: number;
    formulaNote: string;
  };
  habits: {
    completedSlots: number;
    eligibleSlots: number;
    adherencePct: number | null;
    activeHabitsCount: number;
  };
}

export type EvidenceQualityLabel =
  | 'Limited data'
  | 'Moderate evidence'
  | 'Stronger observed pattern';

export interface ActionableAnalyticsInsight {
  id: string;
  category: 'progress' | 'attention' | 'pattern' | 'goal';
  severity: 'positive' | 'warning' | 'info';
  headline: string;
  explanation: string;
  dataSource: string;
  periodLabel: string;
  observationsCount: number;
  evidenceLabel: EvidenceQualityLabel;
  targetTab: NavTab;
  actionLabel: string;
}

function daysBetweenInclusive(startYmd: string, endYmd: string): number {
  const [sy, sm, sd] = startYmd.split('-').map(Number);
  const [ey, em, ed] = endYmd.split('-').map(Number);
  const s = Date.UTC(sy, sm - 1, sd);
  const e = Date.UTC(ey, em - 1, ed);
  return Math.max(1, Math.round((e - s) / 86_400_000) + 1);
}

export function resolveAnalyticsPeriodBounds(
  timeframe: AnalyticsTimeframe,
  todayStr: string
): AnalyticsPeriodBounds {
  const [yr, mo, dy] = todayStr.split('-').map(Number);

  if (timeframe === 'today') {
    const prev = addDays(todayStr, -1);
    return {
      timeframe,
      currentStart: todayStr,
      currentEnd: todayStr,
      previousStart: prev,
      previousEnd: prev,
      label: `Today (${todayStr}) vs Yesterday (${prev})`,
    };
  }

  if (timeframe === 'this_week') {
    const dt = new Date(Date.UTC(yr, mo - 1, dy));
    const dow = dt.getUTCDay();
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    dt.setUTCDate(dt.getUTCDate() + diffToMon);
    const currentStart = dt.toISOString().slice(0, 10);
    const len = daysBetweenInclusive(currentStart, todayStr);
    const previousEnd = addDays(currentStart, -1);
    const previousStart = addDays(previousEnd, -(len - 1));
    return {
      timeframe,
      currentStart,
      currentEnd: todayStr,
      previousStart,
      previousEnd,
      label: `This Week (${currentStart} → ${todayStr}) vs Prev ${len}d`,
    };
  }

  if (timeframe === 'last_month') {
    const firstOfLastMonth = new Date(Date.UTC(yr, mo - 2, 1));
    const lastOfLastMonth = new Date(Date.UTC(yr, mo - 1, 0));
    const currentStart = firstOfLastMonth.toISOString().slice(0, 10);
    const currentEnd = lastOfLastMonth.toISOString().slice(0, 10);

    const firstOfTwoMonthsAgo = new Date(Date.UTC(yr, mo - 3, 1));
    const lastOfTwoMonthsAgo = new Date(Date.UTC(yr, mo - 2, 0));
    return {
      timeframe,
      currentStart,
      currentEnd,
      previousStart: firstOfTwoMonthsAgo.toISOString().slice(0, 10),
      previousEnd: lastOfTwoMonthsAgo.toISOString().slice(0, 10),
      label: `Last Month (${currentStart.slice(0, 7)}) vs Prior Month`,
    };
  }

  // this_month (equivalent elapsed days in previous month)
  const currentStart = `${yr}-${String(mo).padStart(2, '0')}-01`;
  const len = daysBetweenInclusive(currentStart, todayStr);
  const prevMonthFirst = new Date(Date.UTC(yr, mo - 2, 1)).toISOString().slice(0, 10);
  const prevMonthLast = new Date(Date.UTC(yr, mo - 1, 0)).toISOString().slice(0, 10);
  const candidatePrevEnd = addDays(prevMonthFirst, len - 1);
  const previousEnd = candidatePrevEnd <= prevMonthLast ? candidatePrevEnd : prevMonthLast;

  return {
    timeframe,
    currentStart,
    currentEnd: todayStr,
    previousStart: prevMonthFirst,
    previousEnd,
    label: `This Month (${currentStart} → ${todayStr}) vs Prev Equivalent`,
  };
}

export function computePeriodComparison(current: number, previous: number): PeriodComparison {
  const delta = current - previous;
  const pctChange = previous > 0 ? Math.round((delta / previous) * 100) : null;
  const trend: PeriodComparison['trend'] = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
  return { current, previous, delta, pctChange, trend };
}

function toLocalYmd(isoOrYmd: string | null | undefined, tz: string): string {
  if (!isoOrYmd) return '';
  if (isoOrYmd.length === 10) return isoOrYmd;
  try {
    return formatDateInTimezone(new Date(isoOrYmd), tz);
  } catch {
    return isoOrYmd.slice(0, 10);
  }
}

export function computeExecutiveKpis(input: {
  timeframe: AnalyticsTimeframe;
  todayStr: string;
  timezone?: string;
  sessions: readonly FocusSession[];
  tasks: readonly Task[];
  habits: readonly Habit[];
  studyTopics?: readonly StudyTopic[];
  studyRevisions?: readonly StudyRevision[];
  studyExams?: readonly StudyExam[];
}): ExecutiveKpiSummary {
  const tz = input.timezone || DEFAULT_TIMEZONE;
  const period = resolveAnalyticsPeriodBounds(input.timeframe, input.todayStr);

  const inCurrent = (d: string) => Boolean(d && d >= period.currentStart && d <= period.currentEnd);
  const inPrev = (d: string) => Boolean(d && d >= period.previousStart && d <= period.previousEnd);

  // 1. Focus (verified completed work sessions only)
  const validWork = input.sessions.filter(
    (s) => s.mode === 'work' && s.completed && Number.isFinite(s.durationMinutes) && s.durationMinutes > 0
  );
  const curFocus = validWork.filter((s) => inCurrent(toLocalYmd(s.startedAt, tz)));
  const prevFocus = validWork.filter((s) => inPrev(toLocalYmd(s.startedAt, tz)));
  const curMinutes = curFocus.reduce((sum, s) => sum + s.durationMinutes, 0);
  const prevMinutes = prevFocus.reduce((sum, s) => sum + s.durationMinutes, 0);

  // 2. Tasks (explicit inclusion rule: completed tasks by completedAt, pending eligible tasks by dueDate)
  const activeTasks = input.tasks.filter((t) => !t.deletedAt);
  const curCompletedTasks = activeTasks.filter(
    (t) => t.status === 'completed' && inCurrent(toLocalYmd(t.completedAt || t.updatedAt, tz))
  );
  const prevCompletedTasks = activeTasks.filter(
    (t) => t.status === 'completed' && inPrev(toLocalYmd(t.completedAt || t.updatedAt, tz))
  );
  const curPendingDueInPeriod = activeTasks.filter(
    (t) => t.status !== 'completed' && t.dueDate && inCurrent(t.dueDate)
  );
  const eligibleCount = curCompletedTasks.length + curPendingDueInPeriod.length;
  const completionRatePct =
    eligibleCount > 0 ? Math.round((curCompletedTasks.length / eligibleCount) * 100) : null;
  const overdueCount = activeTasks.filter(
    (t) => t.status !== 'completed' && t.dueDate && t.dueDate < input.todayStr
  ).length;

  // 3. Study OS (documented formula: topic is complete when theory && practice are both true)
  const topics = (input.studyTopics || []).filter((t) => !t.deletedAt);
  const completedTopics = topics.filter((t) => Boolean(t.theory && t.practice)).length;
  const remainingTopics = Math.max(0, topics.length - completedTopics);
  const progressPct = topics.length > 0 ? Math.round((completedTopics / topics.length) * 100) : null;
  const pendingRevisions = (input.studyRevisions || []).filter(
    (r) => !r.deletedAt && r.status !== 'mastered' && r.nextRevisionAt <= input.todayStr
  ).length;
  const examHorizon = addDays(input.todayStr, 14);
  const upcomingExamsCount = (input.studyExams || []).filter(
    (e) => !e.deletedAt && e.examDate >= input.todayStr && e.examDate <= examHorizon
  ).length;

  // 4. Habits (active non-archived habits, denominator = actual scheduled slots in current period)
  const activeHabits = input.habits.filter((h) => !h.deletedAt && !h.archived);
  let eligibleSlots = 0;
  let completedSlots = 0;
  for (const hab of activeHabits) {
    const doneSet = new Set(hab.completedDates || []);
    for (let cursor = period.currentStart; cursor <= period.currentEnd; cursor = addDays(cursor, 1)) {
      if (isHabitScheduledOnDate(hab, cursor)) {
        eligibleSlots += 1;
        if (doneSet.has(cursor)) completedSlots += 1;
      }
    }
  }
  const adherencePct = eligibleSlots > 0 ? Math.round((completedSlots / eligibleSlots) * 100) : null;

  return {
    period,
    focus: {
      minutes: curMinutes,
      completedSessions: curFocus.length,
      comparison: computePeriodComparison(curMinutes, prevMinutes),
    },
    tasks: {
      completed: curCompletedTasks.length,
      eligible: eligibleCount,
      completionRatePct,
      overdueCount,
      comparison: computePeriodComparison(curCompletedTasks.length, prevCompletedTasks.length),
    },
    study: {
      totalTopics: topics.length,
      completedTopics,
      remainingTopics,
      progressPct,
      pendingRevisions,
      upcomingExamsCount,
      formulaNote: 'Topic counted complete when both Theory and Practice flags are marked done.',
    },
    habits: {
      completedSlots,
      eligibleSlots,
      adherencePct,
      activeHabitsCount: activeHabits.length,
    },
  };
}

export function buildActionableAnalyticsInsights(input: {
  kpis: ExecutiveKpiSummary;
  expenses: readonly ExpenseTransaction[];
  monthlyBudgetPaise?: number;
  dailyFocusGoalMinutes?: number;
}): ActionableAnalyticsInsight[] {
  const { kpis } = input;
  const insights: ActionableAnalyticsInsight[] = [];

  if (kpis.focus.completedSessions > 0) {
    const cmp = kpis.focus.comparison;
    insights.push({
      id: 'ins_focus_trend',
      category: 'progress',
      severity: cmp.delta >= 0 ? 'positive' : 'info',
      headline:
        cmp.delta > 0
          ? `Focus time increased by ${cmp.delta} min`
          : cmp.delta < 0
          ? `Focus time was ${Math.abs(cmp.delta)} min lower than prior period`
          : 'Focus time matched prior period',
      explanation: `${kpis.focus.minutes} verified focus minutes across ${kpis.focus.completedSessions} completed work session(s).`,
      dataSource: 'FocusSession (completed work sessions)',
      periodLabel: kpis.period.label,
      observationsCount: kpis.focus.completedSessions,
      evidenceLabel: kpis.focus.completedSessions >= 5 ? 'Stronger observed pattern' : 'Moderate evidence',
      targetTab: 'focus',
      actionLabel: 'Open Focus Timer',
    });
  }

  if (kpis.study.pendingRevisions > 0) {
    insights.push({
      id: 'ins_study_revisions',
      category: 'attention',
      severity: 'warning',
      headline: `${kpis.study.pendingRevisions} Study revision(s) due`,
      explanation: 'Pending spaced-repetition topics are ready for recall practice.',
      dataSource: 'Study OS Revisions',
      periodLabel: kpis.period.label,
      observationsCount: kpis.study.pendingRevisions,
      evidenceLabel: 'Stronger observed pattern',
      targetTab: 'study',
      actionLabel: 'Open Study Revisions',
    });
  }

  if (kpis.tasks.overdueCount > 0) {
    insights.push({
      id: 'ins_tasks_overdue',
      category: 'attention',
      severity: 'warning',
      headline: `${kpis.tasks.overdueCount} overdue task(s) need triage`,
      explanation: 'Tasks past their due date remain incomplete.',
      dataSource: 'Task OS',
      periodLabel: kpis.period.label,
      observationsCount: kpis.tasks.overdueCount,
      evidenceLabel: 'Stronger observed pattern',
      targetTab: 'tasks',
      actionLabel: 'Review Tasks',
    });
  }

  if (kpis.habits.adherencePct !== null && kpis.habits.adherencePct < 60 && kpis.habits.eligibleSlots >= 3) {
    insights.push({
      id: 'ins_habit_adherence',
      category: 'attention',
      severity: 'warning',
      headline: `Habit adherence at ${kpis.habits.adherencePct}%`,
      explanation: `${kpis.habits.completedSlots} of ${kpis.habits.eligibleSlots} scheduled habit slots completed.`,
      dataSource: 'Habit OS schedule',
      periodLabel: kpis.period.label,
      observationsCount: kpis.habits.eligibleSlots,
      evidenceLabel: kpis.habits.eligibleSlots >= 7 ? 'Moderate evidence' : 'Limited data',
      targetTab: 'habits',
      actionLabel: 'Open Habits',
    });
  }

  if ((input.monthlyBudgetPaise || 0) > 0 && kpis.period.timeframe === 'this_month') {
    const monthSpend = input.expenses
      .filter((e) => !e.deletedAt && e.date >= kpis.period.currentStart && e.date <= kpis.period.currentEnd)
      .reduce((s, e) => s + (e.amountPaise || 0), 0);
    const pct = Math.round((monthSpend / (input.monthlyBudgetPaise || 1)) * 100);
    if (pct >= 80) {
      insights.push({
        id: 'ins_budget_threshold',
        category: 'goal',
        severity: 'warning',
        headline: `Monthly budget ${pct}% utilized`,
        explanation: 'Expenses recorded this month reached 80%+ of your configured monthly budget.',
        dataSource: 'Finance Ledger vs Monthly Budget',
        periodLabel: kpis.period.label,
        observationsCount: input.expenses.length,
        evidenceLabel: 'Stronger observed pattern',
        targetTab: 'envelopes',
        actionLabel: 'Open Budgets',
      });
    }
  }

  return insights;
}
