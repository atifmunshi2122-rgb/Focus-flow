import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Flame, ShieldCheck, Sparkles, TrendingDown } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { formatCurrency } from '../../lib/currency.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import { loadFitnessStore } from '../../lib/fitnessEngine.ts';
import { buildUnifiedLifeHeatmap, type LifeHeatmapDay } from '../../lib/lifeHeatmapEngine.ts';
import type { ExpenseTransaction, FocusSession, Habit, Task } from '../../types/index.ts';
import { ThemeBadge, ThemeCard } from '../ui/ThemePrimitives.tsx';

interface UnifiedLifeHeatmapCardProps {
  sessions: FocusSession[];
  tasks: Task[];
  expenses: ExpenseTransaction[];
}

const LEVEL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)]/60',
  1: 'bg-emerald-500/25 border border-emerald-500/30',
  2: 'bg-emerald-500/45 border border-emerald-500/50',
  3: 'bg-emerald-500/70 border border-emerald-400/70',
  4: 'bg-emerald-400 border border-emerald-300 shadow-[0_0_6px_rgba(52,211,153,0.45)]',
};

export const UnifiedLifeHeatmapCard: React.FC<UnifiedLifeHeatmapCardProps> = ({
  sessions,
  tasks,
  expenses,
}) => {
  const { user, firebaseUser, currency, settings, refreshKey } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const timeZone = settings?.timezone || DEFAULT_TIMEZONE;

  const [habits, setHabits] = useState<Habit[]>([]);
  const [hoveredDay, setHoveredDay] = useState<LifeHeatmapDay | null>(null);
  const [highlightNoSpend, setHighlightNoSpend] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .getHabits()
      .then((list) => {
        if (!cancelled) setHabits(list || []);
      })
      .catch(() => {
        if (!cancelled) setHabits([]);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const workouts = useMemo(() => loadFitnessStore(uid).workouts || [], [uid, refreshKey]);
  const todayStr = getTodayDateString(timeZone);

  const heatmap = useMemo(
    () =>
      buildUnifiedLifeHeatmap({
        sessions,
        tasks,
        habits,
        workouts,
        expenses,
        timeZone,
        todayStr,
        daysCount: 365,
      }),
    [sessions, tasks, habits, workouts, expenses, timeZone, todayStr]
  );

  // Organize 365 days into 53 Sunday-aligned week columns
  const weeks = useMemo(() => {
    if (heatmap.days.length === 0) return [];
    const firstDate = heatmap.days[0].date;
    const [y, m, d] = firstDate.split('-').map(Number);
    const startWeekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const padded: Array<LifeHeatmapDay | null> = [
      ...Array.from({ length: startWeekday }, () => null),
      ...heatmap.days,
    ];
    const cols: Array<Array<LifeHeatmapDay | null>> = [];
    for (let i = 0; i < padded.length; i += 7) {
      cols.push(padded.slice(i, i + 7));
    }
    return cols;
  }, [heatmap.days]);

  const activeDay = hoveredDay || heatmap.days[heatmap.days.length - 1] || null;

  return (
    <ThemeCard className="space-y-4">
      {/* Header + Mode Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-emerald-400" />
            365-Day Unified Life Heatmap &amp; No-Spend Challenge
          </h3>
          <p className="text-xs text-[var(--ff-text-muted)]">
            Combined daily score across Focus, Tasks, Habits, and Workouts — plus zero-spend saving streaks
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setHighlightNoSpend((prev) => !prev)}
            className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition cursor-pointer flex items-center gap-1.5 ${
              highlightNoSpend
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                : 'bg-[var(--ff-surface-subtle)] border-[var(--ff-border-color)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {highlightNoSpend ? 'Showing No-Spend Days' : 'Highlight No-Spend Days'}
          </button>
          <ThemeBadge tone="success">
            {heatmap.totalActiveDays} Active Days
          </ThemeBadge>
        </div>
      </div>

      {/* No-Spend Challenge & Life Streak KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="p-2.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)] flex items-center gap-1">
            <Flame className="w-3 h-3 text-emerald-400" /> Life Streak
          </div>
          <div className="text-lg font-black font-mono text-[var(--ff-text-primary)] mt-0.5">
            {heatmap.currentLifeStreak}d{' '}
            <span className="text-[11px] font-normal text-[var(--ff-text-muted)]">
              (best {heatmap.bestLifeStreak}d)
            </span>
          </div>
        </div>

        <div className="p-2.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)] flex items-center gap-1">
            <ShieldCheck className="w-3 h-3 text-amber-400" /> No-Spend Streak
          </div>
          <div className="text-lg font-black font-mono text-[var(--ff-text-primary)] mt-0.5">
            {heatmap.noSpend.currentStreakDays}d{' '}
            <span className="text-[11px] font-normal text-[var(--ff-text-muted)]">
              (best {heatmap.noSpend.bestStreakDays}d)
            </span>
          </div>
        </div>

        <div className="p-2.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)] flex items-center gap-1">
            <TrendingDown className="w-3 h-3 text-sky-400" /> 30-Day No-Spend
          </div>
          <div className="text-lg font-black font-mono text-[var(--ff-text-primary)] mt-0.5">
            {heatmap.noSpend.last30DaysNoSpend}/30{' '}
            <span className="text-[11px] font-normal text-[var(--ff-text-muted)]">days</span>
          </div>
        </div>

        <div className="p-2.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)] flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-emerald-400" /> Est. 30d Saved
          </div>
          <div className="text-lg font-black font-mono text-emerald-400 mt-0.5">
            {formatCurrency(heatmap.noSpend.estimatedSavedPaiseLast30, currency)}
          </div>
        </div>
      </div>

      {/* 365-Day Contribution Grid */}
      <div className="overflow-x-auto pb-1">
        <div className="inline-flex gap-1 min-w-max">
          {weeks.map((week, wIdx) => (
            <div key={wIdx} className="flex flex-col gap-1">
              {week.map((day, dIdx) => {
                if (!day) {
                  return <div key={`empty-${wIdx}-${dIdx}`} className="w-2.5 h-2.5 sm:w-3 sm:h-3" />;
                }
                const cellClass = highlightNoSpend
                  ? day.isNoSpendDay
                    ? 'bg-amber-400 border border-amber-300'
                    : 'bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)]/40 opacity-55'
                  : LEVEL_CLASSES[day.level];
                return (
                  <button
                    key={day.date}
                    type="button"
                    onMouseEnter={() => setHoveredDay(day)}
                    onFocus={() => setHoveredDay(day)}
                    className={`w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-[3px] transition-transform hover:scale-125 focus:outline-none ${cellClass}`}
                    title={`${day.date}: ${day.focusMinutes}m focus, ${day.tasksCompleted} tasks, ${day.habitsCompleted} habits, ${day.workoutsCompleted} workouts`}
                    aria-label={`${day.date}: ${day.points} activity points`}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Day Inspector + Legend */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-[var(--ff-border-color)] text-xs">
        {activeDay ? (
          <div className="flex flex-wrap items-center gap-2 text-[var(--ff-text-secondary)]">
            <span className="font-bold font-mono text-[var(--ff-text-primary)]">{activeDay.date}</span>
            <span>· {activeDay.focusMinutes}m focus</span>
            <span>· {activeDay.tasksCompleted} tasks</span>
            <span>· {activeDay.habitsCompleted} habits</span>
            <span>· {activeDay.workoutsCompleted} workouts</span>
            <span className={activeDay.isNoSpendDay ? 'text-amber-400 font-semibold' : 'text-[var(--ff-text-muted)]'}>
              · {activeDay.isNoSpendDay ? 'No-Spend Day' : `Spent ${formatCurrency(activeDay.expensePaise, currency)}`}
            </span>
          </div>
        ) : (
          <span className="text-[var(--ff-text-muted)]">Hover any day to inspect breakdown</span>
        )}

        <div className="flex items-center gap-1.5 text-[10px] text-[var(--ff-text-muted)] shrink-0">
          <span>Less</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span key={lvl} className={`w-2.5 h-2.5 rounded-[2px] ${LEVEL_CLASSES[lvl]}`} />
          ))}
          <span>More</span>
        </div>
      </div>
    </ThemeCard>
  );
};

