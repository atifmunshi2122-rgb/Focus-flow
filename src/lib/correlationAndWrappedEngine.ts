import type { ExpenseTransaction, FocusSession, Habit, IncomeTransaction, Task } from '../types/index.ts';

export interface CorrelationInsight {
  id: string;
  headline: string;
  detail: string;
  metricBadge: string;
  tone: 'positive' | 'warning' | 'neutral';
}

export interface WrappedSlideData {
  id: string;
  kicker: string;
  bigValue: string;
  title: string;
  subtitle: string;
  accentHex: string;
}

export interface FocusFlowWrappedSummary {
  periodLabel: string;
  totalFocusHours: number;
  completedSessions: number;
  completedTasks: number;
  peakHourLabel: string;
  totalSpentPaise: number;
  totalIncomePaise: number;
  savingsRatePct: number;
  archetype: string;
  slides: WrappedSlideData[];
}

function toYmd(isoOrDate: string): string {
  return (isoOrDate || '').slice(0, 10);
}

function getDayOfWeek(ymd: string): number {
  const d = new Date(`${ymd}T12:00:00`);
  return Number.isNaN(d.getTime()) ? 1 : d.getDay();
}

export function computeCrossDomainCorrelations(params: {
  sessions: FocusSession[];
  tasks: Task[];
  habits: Habit[];
  expenses: ExpenseTransaction[];
}): CorrelationInsight[] {
  const { sessions, tasks, habits, expenses } = params;
  const insights: CorrelationInsight[] = [];

  // Map daily focus minutes
  const dailyFocus = new Map<string, number>();
  const hourBuckets = new Array<number>(24).fill(0);
  for (const s of sessions) {
    if (s.completed === false || s.mode !== 'work') continue;
    const ymd = toYmd(s.endedAt || s.startedAt);
    if (!ymd) continue;
    dailyFocus.set(ymd, (dailyFocus.get(ymd) || 0) + (s.durationMinutes || 0));
    const dt = new Date(s.startedAt || s.endedAt || '');
    if (!Number.isNaN(dt.getTime())) {
      hourBuckets[dt.getHours()] += s.durationMinutes || 0;
    }
  }

  // 1. Habit Consistency vs Deep Focus Gain
  const habitDayCounts = new Map<string, number>();
  for (const h of habits) {
    if (h.deletedAt) continue;
    for (const d of h.completedDates || []) {
      habitDayCounts.set(d, (habitDayCounts.get(d) || 0) + 1);
    }
  }

  let highHabitFocusSum = 0;
  let highHabitDays = 0;
  let lowHabitFocusSum = 0;
  let lowHabitDays = 0;
  for (const [day, mins] of dailyFocus.entries()) {
    const hc = habitDayCounts.get(day) || 0;
    if (hc >= 2) {
      highHabitFocusSum += mins;
      highHabitDays++;
    } else {
      lowHabitFocusSum += mins;
      lowHabitDays++;
    }
  }

  if (highHabitDays >= 2 && lowHabitDays >= 1) {
    const avgHigh = highHabitFocusSum / highHabitDays;
    const avgLow = Math.max(1, lowHabitFocusSum / lowHabitDays);
    const deltaPct = Math.round(((avgHigh - avgLow) / avgLow) * 100);
    insights.push({
      id: 'corr_habit_focus',
      headline:
        deltaPct >= 0
          ? `Habit-stacked days boost focus by +${deltaPct}%`
          : `Focus stays resilient (${Math.round(avgHigh)}m avg on high-habit days)`,
      detail: `Days with 2+ habits ticked average ${Math.round(avgHigh)}m focus vs ${Math.round(avgLow)}m on lighter habit days.`,
      metricBadge: deltaPct >= 0 ? `+${deltaPct}% Focus` : `${Math.round(avgHigh)}m avg`,
      tone: deltaPct >= 10 ? 'positive' : 'neutral',
    });
  }

  // 2. Weekend vs Weekday Spending Multiplier
  let wkndSpend = 0;
  let wkndDays = new Set<string>();
  let wkdySpend = 0;
  let wkdyDays = new Set<string>();
  for (const e of expenses) {
    if (e.deletedAt || !e.date) continue;
    const dow = getDayOfWeek(e.date);
    if (dow === 0 || dow === 6) {
      wkndSpend += e.amountPaise || 0;
      wkndDays.add(e.date);
    } else {
      wkdySpend += e.amountPaise || 0;
      wkdyDays.add(e.date);
    }
  }
  if (wkndDays.size >= 1 && wkdyDays.size >= 2) {
    const avgWknd = wkndSpend / wkndDays.size;
    const avgWkdy = Math.max(1, wkdySpend / wkdyDays.size);
    const ratio = Math.round((avgWknd / avgWkdy) * 10) / 10;
    insights.push({
      id: 'corr_weekend_spend',
      headline:
        ratio > 1.2
          ? `Weekend daily spend is ${ratio}x higher than weekdays`
          : `Weekday & weekend spend stay tightly balanced (${ratio}x)`,
      detail: `Average ₹${Math.round(avgWknd / 100)}/day on Sat–Sun vs ₹${Math.round(avgWkdy / 100)}/day Mon–Fri.`,
      metricBadge: `${ratio}x Weekend`,
      tone: ratio > 1.4 ? 'warning' : 'positive',
    });
  }

  // 3. Peak Focus Hour Discovery
  let bestHour = -1;
  let bestMins = 0;
  for (let h = 0; h < 24; h++) {
    if (hourBuckets[h] > bestMins) {
      bestMins = hourBuckets[h];
      bestHour = h;
    }
  }
  if (bestHour >= 0 && bestMins >= 25) {
    const startLabel = `${bestHour % 12 || 12} ${bestHour < 12 ? 'AM' : 'PM'}`;
    const endHour = (bestHour + 2) % 24;
    const endLabel = `${endHour % 12 || 12} ${endHour < 12 ? 'AM' : 'PM'}`;
    insights.push({
      id: 'corr_peak_hour',
      headline: `Your sharpest deep-work window is ${startLabel} – ${endLabel}`,
      detail: `You logged ${bestMins} minutes starting around ${startLabel} — protect this block for hard problems.`,
      metricBadge: `${startLabel} Peak`,
      tone: 'positive',
    });
  }

  // 4. Task Completion Efficiency
  const doneCount = tasks.filter((t) => !t.deletedAt && t.status === 'completed').length;
  const totalFocusMins = Array.from(dailyFocus.values()).reduce((a, b) => a + b, 0);
  if (doneCount >= 3 && totalFocusMins >= 30) {
    const minsPerTask = Math.round(totalFocusMins / doneCount);
    insights.push({
      id: 'corr_task_efficiency',
      headline: `Average ${minsPerTask}m of deep work per completed task`,
      detail: `${doneCount} tasks shipped across ${(totalFocusMins / 60).toFixed(1)}h of tracked focus sessions.`,
      metricBadge: `${minsPerTask}m / Task`,
      tone: 'neutral',
    });
  }

  if (insights.length === 0) {
    insights.push({
      id: 'corr_seed_empty',
      headline: 'Log 3+ focus sessions & expenses to unlock cross-domain correlations',
      detail: 'Pure deterministic math will automatically compare your habits, focus hours, and spending velocity.',
      metricBadge: 'Collecting Data',
      tone: 'neutral',
    });
  }

  return insights;
}

export function buildFocusFlowWrapped(params: {
  sessions: FocusSession[];
  tasks: Task[];
  expenses: ExpenseTransaction[];
  incomes: IncomeTransaction[];
  periodLabel?: string;
}): FocusFlowWrappedSummary {
  const { sessions, tasks, expenses, incomes } = params;
  const periodLabel =
    params.periodLabel ||
    new Date().toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  const workSessions = sessions.filter((s) => s.completed !== false && s.mode === 'work');
  const totalMins = workSessions.reduce((acc, s) => acc + (s.durationMinutes || 0), 0);
  const totalFocusHours = Math.round((totalMins / 60) * 10) / 10;

  const hourTotals = new Array<number>(24).fill(0);
  for (const s of workSessions) {
    const dt = new Date(s.startedAt || s.endedAt || '');
    if (!Number.isNaN(dt.getTime())) hourTotals[dt.getHours()] += s.durationMinutes || 0;
  }
  let peakHour = 10;
  let peakVal = -1;
  for (let i = 0; i < 24; i++) {
    if (hourTotals[i] > peakVal) {
      peakVal = hourTotals[i];
      peakHour = i;
    }
  }
  const peakHourLabel =
    peakVal > 0 ? `${peakHour % 12 || 12}:00 ${peakHour < 12 ? 'AM' : 'PM'}` : 'Morning Sprint';

  const completedTasks = tasks.filter((t) => !t.deletedAt && t.status === 'completed').length;
  const totalSpentPaise = expenses
    .filter((e) => !e.deletedAt)
    .reduce((acc, e) => acc + (e.amountPaise || 0), 0);
  const totalIncomePaise = incomes
    .filter((i) => !i.deletedAt)
    .reduce((acc, i) => acc + (i.amountPaise || 0), 0);
  const savingsRatePct =
    totalIncomePaise > 0
      ? Math.max(-100, Math.min(100, Math.round(((totalIncomePaise - totalSpentPaise) / totalIncomePaise) * 100)))
      : 0;

  const archetype =
    totalFocusHours >= 30 && savingsRatePct >= 25
      ? 'Monk Mode Architect'
      : totalFocusHours >= 15
        ? 'Deep Work Builder'
        : completedTasks >= 15
          ? 'Execution Sprinter'
          : 'Rising Compounder';

  const slides: WrappedSlideData[] = [
    {
      id: 'wrap_focus',
      kicker: 'DEEP WORK VOLUME',
      bigValue: `${totalFocusHours}h`,
      title: `${workSessions.length} Verified Focus Sessions`,
      subtitle: 'Pure distraction-free output logged in FocusFlow.',
      accentHex: '#818cf8',
    },
    {
      id: 'wrap_peak',
      kicker: 'CHRONOTYPE PEAK',
      bigValue: peakHourLabel,
      title: 'Your Sharpest Hour',
      subtitle: 'When your focus stamina hit its highest deterministic peak.',
      accentHex: '#38bdf8',
    },
    {
      id: 'wrap_tasks',
      kicker: 'SHIPPED OUTPUT',
      bigValue: `${completedTasks}`,
      title: 'Tasks Completed',
      subtitle: 'Consistent daily execution compounds faster than intensity.',
      accentHex: '#34d399',
    },
    {
      id: 'wrap_finance',
      kicker: 'WEALTH DISCIPLINE',
      bigValue: `${savingsRatePct}%`,
      title: 'Savings Rate',
      subtitle: `₹${Math.round(totalIncomePaise / 100).toLocaleString()} inflow · ₹${Math.round(totalSpentPaise / 100).toLocaleString()} spent`,
      accentHex: '#fbbf24',
    },
    {
      id: 'wrap_archetype',
      kicker: 'YOUR FOCUSFLOW ARCHETYPE',
      bigValue: archetype,
      title: periodLabel,
      subtitle: '100% deterministic summary from your real activity logs.',
      accentHex: '#c084fc',
    },
  ];

  return {
    periodLabel,
    totalFocusHours,
    completedSessions: workSessions.length,
    completedTasks,
    peakHourLabel,
    totalSpentPaise,
    totalIncomePaise,
    savingsRatePct,
    archetype,
    slides,
  };
}
