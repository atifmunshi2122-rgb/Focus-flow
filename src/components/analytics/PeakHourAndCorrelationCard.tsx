import React, { useMemo } from 'react';
import { Clock, Flame, TrendingDown, TrendingUp, Activity } from 'lucide-react';
import type { CurrencyCode, ExpenseTransaction, FocusSession } from '../../types/index.ts';
import { formatCurrency } from '../../lib/currency.ts';
import { formatDateInTimezone, DEFAULT_TIMEZONE } from '../../lib/dateTime.ts';
import { ThemeBadge, ThemeCard } from '../ui/ThemePrimitives.tsx';

interface PeakHourAndCorrelationCardProps {
  sessions: FocusSession[];
  expenses: ExpenseTransaction[];
  currency: CurrencyCode;
  timezone?: string;
  dailyFocusGoalMinutes?: number;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const BUCKETS = [
  { label: '00-04', start: 0, end: 4 },
  { label: '04-08', start: 4, end: 8 },
  { label: '08-12', start: 8, end: 12 },
  { label: '12-16', start: 12, end: 16 },
  { label: '16-20', start: 16, end: 20 },
  { label: '20-24', start: 20, end: 24 },
];

function computePearson(xs: number[], ys: number[]): number | null {
  if (xs.length < 5 || xs.length !== ys.length) return null;
  const n = xs.length;
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (denom === 0) return null;
  return Number((num / denom).toFixed(2));
}

export const PeakHourAndCorrelationCard: React.FC<PeakHourAndCorrelationCardProps> = ({
  sessions,
  expenses,
  currency,
  timezone = DEFAULT_TIMEZONE,
  dailyFocusGoalMinutes = 90,
}) => {
  // 1. Peak Productivity Hour Heatmap (7 days x 6 4-hour blocks)
  const heatmapData = useMemo(() => {
    const grid: number[][] = Array.from({ length: 7 }, () => Array(6).fill(0));
    const completedWork = sessions.filter((s) => s.mode === 'work' && s.completed && s.startedAt);

    for (const s of completedWork) {
      const dt = new Date(s.startedAt);
      if (Number.isNaN(dt.getTime())) continue;
      const dayIdx = dt.getDay();
      const hour = dt.getHours();
      const bucketIdx = Math.min(5, Math.floor(hour / 4));
      const mins =
        typeof s.actualDurationSeconds === 'number' && s.actualDurationSeconds > 0
          ? Math.round(s.actualDurationSeconds / 60)
          : s.durationMinutes || 0;
      grid[dayIdx][bucketIdx] += mins;
    }

    let maxMins = 0;
    let peakDay = 0;
    let peakBucket = 0;
    for (let d = 0; d < 7; d++) {
      for (let b = 0; b < 6; b++) {
        if (grid[d][b] > maxMins) {
          maxMins = grid[d][b];
          peakDay = d;
          peakBucket = b;
        }
      }
    }

    return {
      grid,
      maxMins,
      peakLabel: maxMins > 0 ? `${WEEKDAYS[peakDay]} · ${BUCKETS[peakBucket].label}:00` : null,
      peakMinutes: maxMins,
    };
  }, [sessions]);

  // 2. Cross-Domain Focus-vs-Spend Correlation (last 30 days)
  const correlation = useMemo(() => {
    const focusByDate = new Map<string, number>();
    const spendByDate = new Map<string, number>();

    for (const s of sessions) {
      if (s.mode !== 'work' || !s.completed || !s.startedAt) continue;
      const d = formatDateInTimezone(new Date(s.startedAt), timezone);
      const mins =
        typeof s.actualDurationSeconds === 'number' && s.actualDurationSeconds > 0
          ? Math.round(s.actualDurationSeconds / 60)
          : s.durationMinutes || 0;
      focusByDate.set(d, (focusByDate.get(d) || 0) + mins);
    }

    for (const e of expenses) {
      if (e.deletedAt || !e.date) continue;
      spendByDate.set(e.date, (spendByDate.get(e.date) || 0) + (e.amountPaise || 0));
    }

    const allDates = Array.from(new Set([...focusByDate.keys(), ...spendByDate.keys()])).sort().slice(-30);
    const threshold = Math.max(30, Math.round(dailyFocusGoalMinutes * 0.6));

    let highFocusSpendTotal = 0;
    let highFocusDays = 0;
    let lowFocusSpendTotal = 0;
    let lowFocusDays = 0;

    const xs: number[] = [];
    const ys: number[] = [];

    for (const d of allDates) {
      const f = focusByDate.get(d) || 0;
      const sp = spendByDate.get(d) || 0;
      xs.push(f);
      ys.push(sp);
      if (f >= threshold) {
        highFocusSpendTotal += sp;
        highFocusDays++;
      } else {
        lowFocusSpendTotal += sp;
        lowFocusDays++;
      }
    }

    const avgHighFocusSpend = highFocusDays > 0 ? Math.round(highFocusSpendTotal / highFocusDays) : 0;
    const avgLowFocusSpend = lowFocusDays > 0 ? Math.round(lowFocusSpendTotal / lowFocusDays) : 0;
    const r = computePearson(xs, ys);

    let deltaPct: number | null = null;
    if (avgLowFocusSpend > 0 && highFocusDays > 0) {
      deltaPct = Math.round(((avgHighFocusSpend - avgLowFocusSpend) / avgLowFocusSpend) * 100);
    }

    return {
      totalDays: allDates.length,
      threshold,
      highFocusDays,
      lowFocusDays,
      avgHighFocusSpend,
      avgLowFocusSpend,
      deltaPct,
      r,
    };
  }, [sessions, expenses, timezone, dailyFocusGoalMinutes]);

  const cellBg = (mins: number) => {
    if (mins <= 0 || heatmapData.maxMins <= 0) return 'var(--ff-surface-subtle)';
    const ratio = mins / heatmapData.maxMins;
    if (ratio < 0.25) return 'color-mix(in oklab, var(--ff-accent) 24%, transparent)';
    if (ratio < 0.5) return 'color-mix(in oklab, var(--ff-accent) 48%, transparent)';
    if (ratio < 0.75) return 'color-mix(in oklab, var(--ff-accent) 74%, transparent)';
    return 'var(--ff-accent)';
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2" style={{ gap: 'var(--ff-grid-gap)' }}>
      {/* Peak Productivity Hour Heatmap */}
      <ThemeCard className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-[var(--ff-accent-text)]" />
              Peak Productivity Hour Heatmap
            </h3>
            <p className="text-xs text-[var(--ff-text-muted)]">
              Focus minutes grouped by weekday &amp; 4-hour time window
            </p>
          </div>
          {heatmapData.peakLabel && (
            <ThemeBadge tone="accent">
              <Flame className="w-3 h-3 mr-1" /> Peak: {heatmapData.peakLabel}
            </ThemeBadge>
          )}
        </div>

        <div className="overflow-x-auto">
          <div className="min-w-[340px] space-y-1.5">
            <div className="grid grid-cols-7 gap-1 text-[10px] font-mono text-[var(--ff-text-muted)] text-center">
              <span className="text-left">Day</span>
              {BUCKETS.map((b) => (
                <span key={b.label}>{b.label}</span>
              ))}
            </div>
            {WEEKDAYS.map((dayName, dIdx) => (
              <div key={dayName} className="grid grid-cols-7 gap-1 items-center">
                <span className="text-[11px] font-semibold text-[var(--ff-text-secondary)]">
                  {dayName}
                </span>
                {BUCKETS.map((b, bIdx) => {
                  const mins = heatmapData.grid[dIdx][bIdx];
                  return (
                    <div
                      key={b.label}
                      title={`${dayName} ${b.label}:00 — ${mins} min`}
                      className="h-7 rounded-md border border-[var(--ff-border-color)] flex items-center justify-center text-[10px] font-mono font-semibold transition-transform hover:scale-105"
                      style={{
                        background: cellBg(mins),
                        color:
                          mins > 0 && mins / Math.max(1, heatmapData.maxMins) >= 0.65
                            ? '#ffffff'
                            : 'var(--ff-text-primary)',
                      }}
                    >
                      {mins > 0 ? `${mins}m` : '·'}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </ThemeCard>

      {/* Focus vs Spend Correlation */}
      <ThemeCard className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-emerald-500" />
              Focus-vs-Spend Correlation (30d)
            </h3>
            <p className="text-xs text-[var(--ff-text-muted)]">
              Compares daily spend on high-focus days (&ge;{correlation.threshold}m) vs low-focus days
            </p>
          </div>
          {correlation.r !== null && (
            <ThemeBadge tone={correlation.r < -0.15 ? 'success' : correlation.r > 0.15 ? 'warning' : 'neutral'}>
              r = {correlation.r}
            </ThemeBadge>
          )}
        </div>

        {correlation.totalDays === 0 ? (
          <p className="text-xs text-[var(--ff-text-muted)] py-6 text-center">
            Log focus sessions and daily expenses to unlock cross-domain spending correlation.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
                <span className="text-[11px] text-[var(--ff-text-muted)] block">
                  Avg Spend · High-Focus Days
                </span>
                <span className="text-lg font-bold font-mono text-[var(--ff-text-primary)] mt-1 block">
                  {formatCurrency(correlation.avgHighFocusSpend, currency)}
                </span>
                <span className="text-[10px] text-[var(--ff-text-muted)]">
                  {correlation.highFocusDays} day{correlation.highFocusDays === 1 ? '' : 's'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
                <span className="text-[11px] text-[var(--ff-text-muted)] block">
                  Avg Spend · Low-Focus Days
                </span>
                <span className="text-lg font-bold font-mono text-[var(--ff-text-primary)] mt-1 block">
                  {formatCurrency(correlation.avgLowFocusSpend, currency)}
                </span>
                <span className="text-[10px] text-[var(--ff-text-muted)]">
                  {correlation.lowFocusDays} day{correlation.lowFocusDays === 1 ? '' : 's'}
                </span>
              </div>
            </div>

            {correlation.deltaPct !== null && (
              <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/40 flex items-center gap-2.5 text-xs">
                {correlation.deltaPct <= 0 ? (
                  <TrendingDown className="w-4 h-4 text-emerald-500 shrink-0" />
                ) : (
                  <TrendingUp className="w-4 h-4 text-amber-500 shrink-0" />
                )}
                <span className="text-[var(--ff-text-primary)]">
                  On high-focus days, your average daily spend is{' '}
                  <strong>
                    {Math.abs(correlation.deltaPct)}% {correlation.deltaPct <= 0 ? 'lower' : 'higher'}
                  </strong>{' '}
                  than on low-focus days.
                </span>
              </div>
            )}
          </div>
        )}
      </ThemeCard>
    </div>
  );
};
