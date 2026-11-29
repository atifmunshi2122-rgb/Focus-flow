import type { ExpenseTransaction, FocusSession, Habit, Task } from '../types/index.ts';
import type { WorkoutLog } from './fitnessEngine.ts';
import { formatDateInTimezone, getTodayDateString } from './dateTime.ts';

export interface LifeHeatmapDay {
  date: string;
  focusMinutes: number;
  tasksCompleted: number;
  habitsCompleted: number;
  workoutsCompleted: number;
  expensePaise: number;
  points: number;
  /** 0 = inactive, 1..4 = activity intensity */
  level: 0 | 1 | 2 | 3 | 4;
  isNoSpendDay: boolean;
}

export interface NoSpendSummary {
  currentStreakDays: number;
  bestStreakDays: number;
  last30DaysNoSpend: number;
  last365DaysNoSpend: number;
  avgDailyVariableSpendPaise: number;
  estimatedSavedPaiseLast30: number;
  todayIsNoSpend: boolean;
}

export interface UnifiedLifeHeatmapResult {
  days: LifeHeatmapDay[];
  totalActiveDays: number;
  currentLifeStreak: number;
  bestLifeStreak: number;
  totalPoints: number;
  noSpend: NoSpendSummary;
}

function addUtcDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function extractLocalDate(isoOrDate: string | null | undefined, timeZone: string): string | null {
  if (!isoOrDate) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) return isoOrDate;
  const parsed = new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return null;
  return formatDateInTimezone(parsed, timeZone);
}

export function buildUnifiedLifeHeatmap(input: {
  sessions: FocusSession[];
  tasks: Task[];
  habits: Habit[];
  workouts: WorkoutLog[];
  expenses: ExpenseTransaction[];
  timeZone: string;
  todayStr?: string;
  daysCount?: number;
}): UnifiedLifeHeatmapResult {
  const daysCount = Math.max(7, Math.min(366, input.daysCount ?? 365));
  const todayStr = input.todayStr || getTodayDateString(input.timeZone);
  const startDate = addUtcDays(todayStr, -(daysCount - 1));

  const focusMap = new Map<string, number>();
  for (const s of input.sessions) {
    if (s.mode !== 'work') continue;
    const d = extractLocalDate(s.startedAt || s.createdAt, input.timeZone);
    if (!d || d < startDate || d > todayStr) continue;
    const mins =
      s.actualDurationSeconds && s.actualDurationSeconds > 0
        ? Math.round(s.actualDurationSeconds / 60)
        : s.durationMinutes || 0;
    if (mins > 0) focusMap.set(d, (focusMap.get(d) || 0) + mins);
  }

  const taskMap = new Map<string, number>();
  for (const t of input.tasks) {
    if (t.status !== 'completed') continue;
    const d = extractLocalDate(t.completedAt || t.updatedAt || t.dueDate, input.timeZone);
    if (!d || d < startDate || d > todayStr) continue;
    taskMap.set(d, (taskMap.get(d) || 0) + 1);
  }

  const habitMap = new Map<string, number>();
  for (const h of input.habits) {
    if (h.archived || h.deletedAt) continue;
    for (const d of h.completedDates || []) {
      if (d >= startDate && d <= todayStr) {
        habitMap.set(d, (habitMap.get(d) || 0) + 1);
      }
    }
  }

  const workoutMap = new Map<string, number>();
  for (const w of input.workouts) {
    const d = w.date;
    if (!d || d < startDate || d > todayStr) continue;
    workoutMap.set(d, (workoutMap.get(d) || 0) + 1);
  }

  const expenseMap = new Map<string, number>();
  let variableSpendTotal = 0;
  const variableSpendDays = new Set<string>();
  let earliestExpenseDate: string | null = null;
  for (const e of input.expenses) {
    if (e.deletedAt) continue;
    const d = extractLocalDate(e.date || e.createdAt, input.timeZone);
    if (!d) continue;
    if (!earliestExpenseDate || d < earliestExpenseDate) earliestExpenseDate = d;
    if (d < startDate || d > todayStr) continue;
    expenseMap.set(d, (expenseMap.get(d) || 0) + Math.max(0, e.amountPaise || 0));
    if (e.type === 'variable' && e.amountPaise > 0) {
      variableSpendTotal += e.amountPaise;
      variableSpendDays.add(d);
    }
  }

  const days: LifeHeatmapDay[] = [];
  let totalActiveDays = 0;
  let totalPoints = 0;
  let currentLifeStreak = 0;
  let bestLifeStreak = 0;
  let runningLifeStreak = 0;

  for (let i = 0; i < daysCount; i++) {
    const date = addUtcDays(startDate, i);
    const focusMinutes = focusMap.get(date) || 0;
    const tasksCompleted = taskMap.get(date) || 0;
    const habitsCompleted = habitMap.get(date) || 0;
    const workoutsCompleted = workoutMap.get(date) || 0;
    const expensePaise = expenseMap.get(date) || 0;

    let points = 0;
    if (focusMinutes >= 25) points += 1;
    if (focusMinutes >= 90) points += 1;
    if (tasksCompleted >= 1) points += 1;
    if (tasksCompleted >= 3) points += 1;
    if (habitsCompleted >= 1) points += 1;
    if (workoutsCompleted >= 1) points += 1;

    const level: 0 | 1 | 2 | 3 | 4 =
      points === 0 ? 0 : points === 1 ? 1 : points <= 3 ? 2 : points <= 4 ? 3 : 4;

    if (level > 0) {
      totalActiveDays += 1;
      runningLifeStreak += 1;
      if (runningLifeStreak > bestLifeStreak) bestLifeStreak = runningLifeStreak;
    } else {
      runningLifeStreak = 0;
    }

    totalPoints += points;
    const isNoSpendDay = expensePaise === 0;
    days.push({
      date,
      focusMinutes,
      tasksCompleted,
      habitsCompleted,
      workoutsCompleted,
      expensePaise,
      points,
      level,
      isNoSpendDay,
    });
  }

  // Current life streak (allowing today to still be in progress if yesterday was active)
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].level > 0) {
      currentLifeStreak += 1;
    } else if (i === days.length - 1) {
      continue;
    } else {
      break;
    }
  }

  // No-Spend Challenge metrics (anchored from earliest recorded expense or last 30 days)
  const effectiveNoSpendStart =
    earliestExpenseDate && earliestExpenseDate > startDate ? earliestExpenseDate : addUtcDays(todayStr, -29);

  let currentNoSpend = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].date < effectiveNoSpendStart) break;
    if (days[i].isNoSpendDay) currentNoSpend += 1;
    else break;
  }

  let bestNoSpend = 0;
  let runNoSpend = 0;
  let last30DaysNoSpend = 0;
  let last365DaysNoSpend = 0;
  const thirtyDaysAgo = addUtcDays(todayStr, -29);

  for (const day of days) {
    if (day.date >= thirtyDaysAgo && day.isNoSpendDay) last30DaysNoSpend += 1;
    if (day.date >= effectiveNoSpendStart && day.isNoSpendDay) {
      last365DaysNoSpend += 1;
      runNoSpend += 1;
      if (runNoSpend > bestNoSpend) bestNoSpend = runNoSpend;
    } else if (day.date >= effectiveNoSpendStart) {
      runNoSpend = 0;
    }
  }

  const avgDailyVariableSpendPaise =
    variableSpendDays.size > 0 ? Math.round(variableSpendTotal / variableSpendDays.size) : 0;

  return {
    days,
    totalActiveDays,
    currentLifeStreak,
    bestLifeStreak,
    totalPoints,
    noSpend: {
      currentStreakDays: currentNoSpend,
      bestStreakDays: bestNoSpend,
      last30DaysNoSpend,
      last365DaysNoSpend,
      avgDailyVariableSpendPaise,
      estimatedSavedPaiseLast30: avgDailyVariableSpendPaise * last30DaysNoSpend,
      todayIsNoSpend: (expenseMap.get(todayStr) || 0) === 0,
    },
  };
}
