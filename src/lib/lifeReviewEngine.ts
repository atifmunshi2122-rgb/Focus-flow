import type {
  Bill,
  ExpenseTransaction,
  FocusSession,
  Habit,
  IncomeTransaction,
  SavingsGoal,
  Task,
} from '../types/index.ts';
import type { StudyGoal, StudyRevision, StudyTopic } from '../types/study.ts';
import type { OpportunityRecord } from '../types/opportunity.ts';
import type { DiaryEntry } from '../types/diary.ts';
import { DEFAULT_TIMEZONE, addDays, formatDateInTimezone } from './dateTime.ts';
import { isHabitScheduledOnDate } from './productivityIntelligence.ts';

export interface LifeReviewInput {
  todayStr: string;
  timezone?: string;
  tasks?: readonly Task[];
  sessions?: readonly FocusSession[];
  habits?: readonly Habit[];
  incomes?: readonly IncomeTransaction[];
  expenses?: readonly ExpenseTransaction[];
  bills?: readonly Bill[];
  savingsGoals?: readonly SavingsGoal[];
  studyTopics?: readonly StudyTopic[];
  studyRevisions?: readonly StudyRevision[];
  studyGoals?: readonly StudyGoal[];
  opportunities?: readonly OpportunityRecord[];
  diaryEntries?: readonly DiaryEntry[];
  fitnessActivitiesCount?: number;
}

export interface WeeklyPatternInsight {
  id: string;
  kind:
    | 'peak_window'
    | 'overdue_tasks'
    | 'missed_habits'
    | 'study_momentum'
    | 'top_spend_category'
    | 'inactive_goals';
  severity: 'info' | 'warning' | 'positive';
  title: string;
  detail: string;
}

export interface GoalAlignmentSummary {
  totalTasks: number;
  alignedTasks: number;
  unalignedTasks: number;
  alignmentRatePct: number | null;
  activeGoalsCount: number;
  inactiveGoalsCount: number;
  note: string;
}

export interface WeeklyLifeReviewReport {
  weekStartStr: string;
  weekEndStr: string;
  prevWeekStartStr: string;
  prevWeekEndStr: string;
  study: {
    completedTopicsThisWeek: number;
    pendingRevisions: number;
    overdueRevisions: number;
    trend: 'improving' | 'steady' | 'declining' | 'insufficient_data';
  };
  focus: {
    minutesThisWeek: number;
    minutesPrevWeek: number;
    deltaMinutes: number;
    completedSessions: number;
    completionRatePct: number | null;
  };
  habits: {
    scheduledSlots: number;
    completedSlots: number;
    completionRatePct: number | null;
    maxActiveStreak: number;
    missedHabitNames: string[];
  };
  health: {
    fitnessActivitiesThisWeek: number;
  };
  finance: {
    incomeThisWeekPaise: number;
    expenseThisWeekPaise: number;
    expensePrevWeekPaise: number;
    netThisWeekPaise: number;
    topSpendCategory: string | null;
    topSpendCategoryPaise: number;
  };
  career: {
    activeOpportunities: number;
    appliedCount: number;
    upcomingDeadlinesCount: number;
  };
  personal: {
    diaryEntriesThisWeek: number;
  };
  patterns: WeeklyPatternInsight[];
  goalAlignment: GoalAlignmentSummary;
  achievements: string[];
  incompleteCommitments: string[];
  bottlenecks: string[];
}

export interface WeeklyReviewSessionNotes {
  weekKey: string; // YYYY-MM-DD (Monday of week)
  nextWeekPriorities: string;
  userReflection: string;
  updatedAt: string;
}

const REVIEW_STORAGE_PREFIX = 'ff_weekly_life_review_v1_';

export function getWeekBounds(todayStr: string): {
  weekStartStr: string;
  weekEndStr: string;
  prevWeekStartStr: string;
  prevWeekEndStr: string;
} {
  const [y, m, d] = todayStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  dt.setUTCDate(dt.getUTCDate() + diffToMon);
  const weekStartStr = dt.toISOString().slice(0, 10);
  const weekEndStr = todayStr;
  const prevWeekStartStr = addDays(weekStartStr, -7);
  const prevWeekEndStr = addDays(weekStartStr, -1);
  return { weekStartStr, weekEndStr, prevWeekStartStr, prevWeekEndStr };
}

function toLocalDate(isoOrYmd: string | undefined | null, tz: string): string {
  if (!isoOrYmd) return '';
  if (isoOrYmd.length === 10) return isoOrYmd;
  try {
    return formatDateInTimezone(new Date(isoOrYmd), tz);
  } catch {
    return isoOrYmd.slice(0, 10);
  }
}

function getLocalHour(iso: string, tz: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour12: false,
      hour: '2-digit',
    }).formatToParts(new Date(iso));
    return Number(parts.find((p) => p.type === 'hour')?.value ?? '12') % 24;
  } catch {
    return new Date(iso).getHours();
  }
}

export function computeWeeklyLifeReview(input: LifeReviewInput): WeeklyLifeReviewReport {
  const tz = input.timezone || DEFAULT_TIMEZONE;
  const todayStr = input.todayStr;
  const { weekStartStr, weekEndStr, prevWeekStartStr, prevWeekEndStr } = getWeekBounds(todayStr);

  const inThisWeek = (d: string) => Boolean(d && d >= weekStartStr && d <= weekEndStr);
  const inPrevWeek = (d: string) => Boolean(d && d >= prevWeekStartStr && d <= prevWeekEndStr);

  // 1. Focus
  const workSessions = (input.sessions || []).filter((s) => s.mode === 'work');
  const weekSessions = workSessions.filter((s) => inThisWeek(toLocalDate(s.startedAt, tz)));
  const prevSessions = workSessions.filter((s) => inPrevWeek(toLocalDate(s.startedAt, tz)));

  const completedWeekSessions = weekSessions.filter((s) => s.completed);
  const completedPrevSessions = prevSessions.filter((s) => s.completed);
  const minutesThisWeek = completedWeekSessions.reduce((sum, s) => sum + (s.durationMinutes || 0), 0);
  const minutesPrevWeek = completedPrevSessions.reduce((sum, s) => sum + (s.durationMinutes || 0), 0);
  const focusCompletionRate =
    weekSessions.length > 0 ? Math.round((completedWeekSessions.length / weekSessions.length) * 100) : null;

  // 2. Study
  const activeTopics = (input.studyTopics || []).filter((t) => !t.deletedAt);
  const completedTopicsThisWeek = activeTopics.filter(
    (t) => (t.theory || t.practice) && inThisWeek(toLocalDate(t.updatedAt, tz))
  ).length;
  const completedTopicsPrevWeek = activeTopics.filter(
    (t) => (t.theory || t.practice) && inPrevWeek(toLocalDate(t.updatedAt, tz))
  ).length;
  const activeRevisions = (input.studyRevisions || []).filter((r) => !r.deletedAt && r.status !== 'mastered');
  const pendingRevisions = activeRevisions.filter((r) => r.nextRevisionAt <= todayStr).length;
  const overdueRevisions = activeRevisions.filter((r) => r.nextRevisionAt < todayStr).length;
  const studyTrend: WeeklyLifeReviewReport['study']['trend'] =
    completedTopicsThisWeek === 0 && completedTopicsPrevWeek === 0
      ? 'insufficient_data'
      : completedTopicsThisWeek > completedTopicsPrevWeek
      ? 'improving'
      : completedTopicsThisWeek < completedTopicsPrevWeek
      ? 'declining'
      : 'steady';

  // 3. Habits
  const activeHabits = (input.habits || []).filter((h) => !h.deletedAt && !h.archived);
  let scheduledSlots = 0;
  let completedSlots = 0;
  let maxActiveStreak = 0;
  const missedHabitNames: string[] = [];

  for (const hab of activeHabits) {
    maxActiveStreak = Math.max(maxActiveStreak, hab.bestStreakDays || 0);
    let habScheduled = 0;
    let habDone = 0;
    const completedSet = new Set(hab.completedDates || []);
    for (let cursor = weekStartStr; cursor <= weekEndStr; cursor = addDays(cursor, 1)) {
      if (isHabitScheduledOnDate(hab, cursor)) {
        habScheduled += 1;
        if (completedSet.has(cursor)) habDone += 1;
      }
    }
    scheduledSlots += habScheduled;
    completedSlots += habDone;
    if (habScheduled >= 3 && habDone / habScheduled < 0.4) {
      missedHabitNames.push(hab.title);
    }
  }
  const habitRate = scheduledSlots > 0 ? Math.round((completedSlots / scheduledSlots) * 100) : null;

  // 4. Finance
  const weekIncomes = (input.incomes || []).filter((i) => !i.deletedAt && inThisWeek(i.date));
  const weekExpenses = (input.expenses || []).filter((e) => !e.deletedAt && inThisWeek(e.date));
  const prevExpenses = (input.expenses || []).filter((e) => !e.deletedAt && inPrevWeek(e.date));
  const incomeThisWeekPaise = weekIncomes.reduce((s, i) => s + (i.amountPaise || 0), 0);
  const expenseThisWeekPaise = weekExpenses.reduce((s, e) => s + (e.amountPaise || 0), 0);
  const expensePrevWeekPaise = prevExpenses.reduce((s, e) => s + (e.amountPaise || 0), 0);

  const catTotals = new Map<string, number>();
  for (const exp of weekExpenses) {
    const cat = exp.categoryId || 'Other';
    catTotals.set(cat, (catTotals.get(cat) || 0) + (exp.amountPaise || 0));
  }
  let topSpendCategory: string | null = null;
  let topSpendCategoryPaise = 0;
  for (const [cat, total] of catTotals.entries()) {
    if (total > topSpendCategoryPaise) {
      topSpendCategory = cat;
      topSpendCategoryPaise = total;
    }
  }

  // 5. Career / Opportunities
  const activeOpps = (input.opportunities || []).filter((o) => !o.deletedAt);
  const deadlineHorizon = addDays(todayStr, 7);
  const upcomingDeadlinesCount = activeOpps.filter(
    (o) =>
      o.applicationDeadline &&
      o.applicationDeadline >= todayStr &&
      o.applicationDeadline <= deadlineHorizon &&
      o.status !== 'applied' &&
      o.status !== 'accepted' &&
      o.status !== 'rejected' &&
      o.status !== 'expired'
  ).length;

  // 6. Personal Diary (read-only count)
  const diaryEntriesThisWeek = (input.diaryEntries || []).filter(
    (d) => !d.deletedAt && inThisWeek(d.entryDate)
  ).length;

  // 7. Tasks & Goal Alignment
  const activeTasks = (input.tasks || []).filter((t) => !t.deletedAt);
  const completedTasksThisWeek = activeTasks.filter(
    (t) => t.status === 'completed' && inThisWeek(toLocalDate(t.completedAt || t.updatedAt, tz))
  );
  const overdueTasks = activeTasks.filter(
    (t) => t.status !== 'completed' && t.dueDate && t.dueDate < todayStr
  );

  const alignedTasks = activeTasks.filter(
    (t) => Boolean((t.category && t.category !== 'General') || (t.subtasks && t.subtasks.length > 0))
  ).length;
  const unalignedTasks = Math.max(0, activeTasks.length - alignedTasks);
  const alignmentRatePct =
    activeTasks.length > 0 ? Math.round((alignedTasks / activeTasks.length) * 100) : null;

  const staleCutoff = addDays(todayStr, -14);
  const allGoalsCount = (input.studyGoals || []).filter((g) => !g.deletedAt).length + (input.savingsGoals || []).length;
  const inactiveStudyGoals = (input.studyGoals || []).filter(
    (g) => !g.deletedAt && g.status !== 'completed' && toLocalDate(g.updatedAt, tz) < staleCutoff
  ).length;

  // 8. Pattern Detection (deterministic, evidence-backed)
  const patterns: WeeklyPatternInsight[] = [];

  if (completedWeekSessions.length >= 3) {
    const buckets: Record<string, number> = {
      'Morning (05:00–12:00)': 0,
      'Afternoon (12:00–17:00)': 0,
      'Evening (17:00–21:00)': 0,
      'Night (21:00–05:00)': 0,
    };
    for (const s of completedWeekSessions) {
      const hr = getLocalHour(s.startedAt, tz);
      if (hr >= 5 && hr < 12) buckets['Morning (05:00–12:00)'] += s.durationMinutes || 0;
      else if (hr >= 12 && hr < 17) buckets['Afternoon (12:00–17:00)'] += s.durationMinutes || 0;
      else if (hr >= 17 && hr < 21) buckets['Evening (17:00–21:00)'] += s.durationMinutes || 0;
      else buckets['Night (21:00–05:00)'] += s.durationMinutes || 0;
    }
    const best = Object.entries(buckets).sort((a, b) => b[1] - a[1])[0];
    if (best && best[1] > 0) {
      patterns.push({
        id: 'pattern_peak_window',
        kind: 'peak_window',
        severity: 'positive',
        title: `Peak Focus Window: ${best[0]}`,
        detail: `${best[1]} verified focus minutes logged in this window this week.`,
      });
    }
  }

  if (overdueTasks.length > 0) {
    patterns.push({
      id: 'pattern_overdue_tasks',
      kind: 'overdue_tasks',
      severity: 'warning',
      title: `${overdueTasks.length} Overdue Task${overdueTasks.length > 1 ? 's' : ''}`,
      detail: `Oldest overdue: "${overdueTasks[0].title}" (due ${overdueTasks[0].dueDate}).`,
    });
  }

  if (missedHabitNames.length > 0) {
    patterns.push({
      id: 'pattern_missed_habits',
      kind: 'missed_habits',
      severity: 'warning',
      title: `${missedHabitNames.length} Habit${missedHabitNames.length > 1 ? 's' : ''} Below 40% This Week`,
      detail: missedHabitNames.slice(0, 3).join(', '),
    });
  }

  if (studyTrend !== 'insufficient_data') {
    patterns.push({
      id: 'pattern_study_momentum',
      kind: 'study_momentum',
      severity: studyTrend === 'declining' ? 'warning' : 'positive',
      title:
        studyTrend === 'improving'
          ? 'Study Momentum Improving'
          : studyTrend === 'declining'
          ? 'Study Momentum Slowed'
          : 'Study Momentum Steady',
      detail: `${completedTopicsThisWeek} topics progressed this week vs ${completedTopicsPrevWeek} last week.`,
    });
  }

  if (topSpendCategory && expenseThisWeekPaise > 0) {
    const sharePct = Math.round((topSpendCategoryPaise / expenseThisWeekPaise) * 100);
    patterns.push({
      id: 'pattern_top_spend',
      kind: 'top_spend_category',
      severity: sharePct >= 50 ? 'warning' : 'info',
      title: `Top Spend Category: ${topSpendCategory}`,
      detail: `${sharePct}% of this week's expenses.`,
    });
  }

  if (inactiveStudyGoals > 0) {
    patterns.push({
      id: 'pattern_inactive_goals',
      kind: 'inactive_goals',
      severity: 'warning',
      title: `${inactiveStudyGoals} Goal${inactiveStudyGoals > 1 ? 's' : ''} Inactive >14 Days`,
      detail: 'Review goal alignment or break inactive goals into smaller tasks.',
    });
  }

  // 9. Achievements, Incomplete Commitments & Bottlenecks
  const achievements: string[] = [];
  if (completedTasksThisWeek.length > 0) {
    achievements.push(`Completed ${completedTasksThisWeek.length} task(s) this week`);
  }
  if (minutesThisWeek > 0) {
    achievements.push(`Logged ${minutesThisWeek} verified focus minutes`);
  }
  if (completedSlots > 0) {
    achievements.push(`Completed ${completedSlots} scheduled habit check-in(s)`);
  }
  if (completedTopicsThisWeek > 0) {
    achievements.push(`Progressed ${completedTopicsThisWeek} Study OS topic(s)`);
  }

  const incompleteCommitments: string[] = [];
  if (overdueTasks.length > 0) {
    incompleteCommitments.push(`${overdueTasks.length} overdue task(s)`);
  }
  if (pendingRevisions > 0) {
    incompleteCommitments.push(`${pendingRevisions} due Study OS revision(s)`);
  }
  if (upcomingDeadlinesCount > 0) {
    incompleteCommitments.push(`${upcomingDeadlinesCount} opportunity deadline(s) in next 7 days`);
  }

  const bottlenecks: string[] = patterns
    .filter((p) => p.severity === 'warning')
    .map((p) => `${p.title} — ${p.detail}`);

  return {
    weekStartStr,
    weekEndStr,
    prevWeekStartStr,
    prevWeekEndStr,
    study: {
      completedTopicsThisWeek,
      pendingRevisions,
      overdueRevisions,
      trend: studyTrend,
    },
    focus: {
      minutesThisWeek,
      minutesPrevWeek,
      deltaMinutes: minutesThisWeek - minutesPrevWeek,
      completedSessions: completedWeekSessions.length,
      completionRatePct: focusCompletionRate,
    },
    habits: {
      scheduledSlots,
      completedSlots,
      completionRatePct: habitRate,
      maxActiveStreak,
      missedHabitNames,
    },
    health: {
      fitnessActivitiesThisWeek: input.fitnessActivitiesCount || 0,
    },
    finance: {
      incomeThisWeekPaise,
      expenseThisWeekPaise,
      expensePrevWeekPaise,
      netThisWeekPaise: incomeThisWeekPaise - expenseThisWeekPaise,
      topSpendCategory,
      topSpendCategoryPaise,
    },
    career: {
      activeOpportunities: activeOpps.length,
      appliedCount: activeOpps.filter((o) => o.status === 'applied' || o.status === 'accepted').length,
      upcomingDeadlinesCount,
    },
    personal: {
      diaryEntriesThisWeek,
    },
    patterns,
    goalAlignment: {
      totalTasks: activeTasks.length,
      alignedTasks,
      unalignedTasks,
      alignmentRatePct,
      activeGoalsCount: allGoalsCount,
      inactiveGoalsCount: inactiveStudyGoals,
      note:
        activeTasks.length === 0
          ? 'No active tasks to evaluate goal alignment.'
          : alignmentRatePct !== null && alignmentRatePct < 40
          ? 'Most active tasks are unlinked ad-hoc items — consider linking tasks to Study topics or project tags.'
          : 'Tasks show healthy alignment with topics and tagged goals.',
    },
    achievements,
    incompleteCommitments,
    bottlenecks,
  };
}

export function loadWeeklyReviewNotes(
  uid: string | null | undefined,
  weekKey: string
): WeeklyReviewSessionNotes {
  const safeUid = (uid || '').trim() || 'usr_guest';
  const fallback: WeeklyReviewSessionNotes = {
    weekKey,
    nextWeekPriorities: '',
    userReflection: '',
    updatedAt: '',
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(`${REVIEW_STORAGE_PREFIX}${safeUid}`);
    if (!raw) return fallback;
    const map = JSON.parse(raw) as Record<string, WeeklyReviewSessionNotes>;
    return map[weekKey] || fallback;
  } catch {
    return fallback;
  }
}

export function saveWeeklyReviewNotes(
  uid: string | null | undefined,
  notes: WeeklyReviewSessionNotes
): WeeklyReviewSessionNotes {
  const safeUid = (uid || '').trim() || 'usr_guest';
  const next: WeeklyReviewSessionNotes = {
    ...notes,
    updatedAt: new Date().toISOString(),
  };
  if (typeof window === 'undefined') return next;
  try {
    const raw = window.localStorage.getItem(`${REVIEW_STORAGE_PREFIX}${safeUid}`);
    const map = raw ? (JSON.parse(raw) as Record<string, WeeklyReviewSessionNotes>) : {};
    map[notes.weekKey] = next;
    window.localStorage.setItem(`${REVIEW_STORAGE_PREFIX}${safeUid}`, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
  return next;
}
