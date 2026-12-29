import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckSquare,
  Flame,
  GraduationCap,
  Sparkles,
  Timer,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useApp, type NavTab } from '../../context/AppContext.tsx';
import type {
  CurrencyCode,
  ExpenseTransaction,
  FinanceSummaryData,
  FocusSession,
  Habit,
  SavingsGoal,
  Task,
} from '../../types/index.ts';
import { clientDataCache } from '../../lib/dataCache.ts';
import { formatCurrency } from '../../lib/currency.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import {
  buildActionableAnalyticsInsights,
  computeExecutiveKpis,
  type AnalyticsTimeframe,
} from '../../lib/analyticsIntelligenceEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeSegmentedControl } from '../ui/ThemePrimitives.tsx';

interface ExecutiveOverviewPanelProps {
  timeframe: AnalyticsTimeframe;
  onTimeframeChange: (tf: AnalyticsTimeframe) => void;
  sessions: FocusSession[];
  tasks: Task[];
  habits: Habit[];
  expenses: ExpenseTransaction[];
  goals: SavingsGoal[];
  financeSummary: FinanceSummaryData | null;
  financeFailed: boolean;
  currency: CurrencyCode;
  lastUpdatedAt: string | null;
  onOpenSection: (section: 'studio' | 'reports' | 'life_review' | 'simulator') => void;
}

type DrilldownDomain = 'focus' | 'tasks' | 'study' | 'habits' | null;

export const ExecutiveOverviewPanel: React.FC<ExecutiveOverviewPanelProps> = ({
  timeframe,
  onTimeframeChange,
  sessions,
  tasks,
  habits,
  expenses,
  goals,
  financeSummary,
  financeFailed,
  currency,
  lastUpdatedAt,
  onOpenSection,
}) => {
  const { settings, setCurrentTab } = useApp();
  const tz = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = getTodayDateString(tz);

  const [drilldown, setDrilldown] = useState<DrilldownDomain>(null);

  const studyTopics = clientDataCache.getStudyTopics() || [];
  const studyRevisions = clientDataCache.getStudyRevisions() || [];
  const studyExams = clientDataCache.getStudyExams() || [];

  const kpis = useMemo(
    () =>
      computeExecutiveKpis({
        timeframe,
        todayStr,
        timezone: tz,
        sessions,
        tasks,
        habits,
        studyTopics,
        studyRevisions,
        studyExams,
      }),
    [timeframe, todayStr, tz, sessions, tasks, habits, studyTopics, studyRevisions, studyExams]
  );

  const insights = useMemo(
    () =>
      buildActionableAnalyticsInsights({
        kpis,
        expenses,
        monthlyBudgetPaise: settings?.monthlyBudgetPaise,
        dailyFocusGoalMinutes: settings?.dailyFocusGoalMinutes,
      }),
    [kpis, expenses, settings?.monthlyBudgetPaise, settings?.dailyFocusGoalMinutes]
  );

  const totalGoalSavedPaise = goals.reduce((s, g) => s + (g.savedPaise || 0), 0);

  return (
    <div className="space-y-5">
      {/* Executive Header Strip */}
      <ThemeCard className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <TrendingUp className="w-4 h-4 text-[var(--ff-accent-text)]" />
            <h2 className="ff-heading text-base font-bold text-[var(--ff-text-primary)]">
              FocusFlow Intelligence Center
            </h2>
            <ThemeBadge tone="accent">{kpis.period.label}</ThemeBadge>
          </div>
          <p className="text-xs text-[var(--ff-text-muted)]">
            What happened, why it may have happened, and what to inspect next.
            {lastUpdatedAt ? ` • Updated ${new Date(lastUpdatedAt).toLocaleTimeString()}` : ''}
          </p>
        </div>

        <ThemeSegmentedControl<AnalyticsTimeframe>
          ariaLabel="Executive overview period"
          value={timeframe}
          onChange={onTimeframeChange}
          options={[
            { id: 'today', label: 'Today' },
            { id: 'this_week', label: 'This Week' },
            { id: 'this_month', label: 'This Month' },
            { id: 'last_month', label: 'Last Month' },
          ]}
        />
      </ThemeCard>

      {/* Partial Source Error Banner (never hides valid domains) */}
      {financeFailed && (
        <div
          role="alert"
          className="px-4 py-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-amber-300 flex items-center justify-between gap-2"
        >
          <span>
            Finance summary request could not be loaded. Focus, Tasks, Study, and Habit metrics remain accurate below.
          </span>
        </div>
      )}

      {/* 4 Primary KPI Cards (Click to Drill Down) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setDrilldown((d) => (d === 'focus' ? null : 'focus'))}
          className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ff-accent)] rounded-2xl"
        >
          <ThemeCard className="h-full space-y-1.5 hover:border-[var(--ff-accent-border)] transition">
            <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-muted)]">
              <span>FOCUS TIME</span>
              <Timer className="w-4 h-4 text-indigo-400" />
            </div>
            <div className="text-2xl font-mono font-bold text-[var(--ff-text-primary)]">
              {kpis.focus.minutes} min
            </div>
            <div className="text-[11px] text-[var(--ff-text-muted)]">
              {kpis.focus.completedSessions} verified session(s)
              {kpis.focus.comparison.pctChange !== null
                ? ` • ${kpis.focus.comparison.delta >= 0 ? '+' : ''}${kpis.focus.comparison.pctChange}% vs prior`
                : ` • ${kpis.focus.comparison.delta >= 0 ? '+' : ''}${kpis.focus.comparison.delta}m vs prior`}
            </div>
          </ThemeCard>
        </button>

        <button
          type="button"
          onClick={() => setDrilldown((d) => (d === 'tasks' ? null : 'tasks'))}
          className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ff-accent)] rounded-2xl"
        >
          <ThemeCard className="h-full space-y-1.5 hover:border-[var(--ff-accent-border)] transition">
            <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-muted)]">
              <span>TASK COMPLETION</span>
              <CheckSquare className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-2xl font-mono font-bold text-[var(--ff-text-primary)]">
              {kpis.tasks.completionRatePct !== null ? `${kpis.tasks.completionRatePct}%` : `${kpis.tasks.completed} done`}
            </div>
            <div className="text-[11px] text-[var(--ff-text-muted)]">
              {kpis.tasks.completed}/{kpis.tasks.eligible} eligible • {kpis.tasks.overdueCount} overdue
            </div>
          </ThemeCard>
        </button>

        <button
          type="button"
          onClick={() => setDrilldown((d) => (d === 'study' ? null : 'study'))}
          className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ff-accent)] rounded-2xl"
        >
          <ThemeCard className="h-full space-y-1.5 hover:border-[var(--ff-accent-border)] transition">
            <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-muted)]">
              <span>STUDY PROGRESS</span>
              <GraduationCap className="w-4 h-4 text-violet-400" />
            </div>
            <div className="text-2xl font-mono font-bold text-[var(--ff-text-primary)]">
              {kpis.study.progressPct !== null ? `${kpis.study.progressPct}%` : '—'}
            </div>
            <div className="text-[11px] text-[var(--ff-text-muted)]">
              {kpis.study.completedTopics}/{kpis.study.totalTopics} topics • {kpis.study.pendingRevisions} rev due
            </div>
          </ThemeCard>
        </button>

        <button
          type="button"
          onClick={() => setDrilldown((d) => (d === 'habits' ? null : 'habits'))}
          className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ff-accent)] rounded-2xl"
        >
          <ThemeCard className="h-full space-y-1.5 hover:border-[var(--ff-accent-border)] transition">
            <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-muted)]">
              <span>HABIT CONSISTENCY</span>
              <Flame className="w-4 h-4 text-amber-400" />
            </div>
            <div className="text-2xl font-mono font-bold text-[var(--ff-text-primary)]">
              {kpis.habits.adherencePct !== null ? `${kpis.habits.adherencePct}%` : '—'}
            </div>
            <div className="text-[11px] text-[var(--ff-text-muted)]">
              {kpis.habits.completedSlots}/{kpis.habits.eligibleSlots} scheduled slots
            </div>
          </ThemeCard>
        </button>
      </div>

      {/* Interactive Drill-Down Inspector */}
      {drilldown && (
        <ThemeCard className="space-y-2.5 border-[var(--ff-accent-border)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--ff-accent-text)]">
              Drill-Down: {drilldown.toUpperCase()} Source Records
            </span>
            <div className="flex items-center gap-2">
              <ThemeButton
                variant="secondary"
                size="sm"
                onClick={() => setCurrentTab(drilldown as NavTab)}
              >
                Open {drilldown} <ArrowRight className="w-3 h-3" />
              </ThemeButton>
              <ThemeButton variant="secondary" size="sm" onClick={() => setDrilldown(null)}>
                Close
              </ThemeButton>
            </div>
          </div>

          {drilldown === 'focus' && (
            <div className="space-y-1.5 text-xs">
              {sessions.filter((s) => s.mode === 'work' && s.completed).slice(0, 5).map((s) => (
                <div key={s.id} className="flex justify-between py-1 border-b border-[var(--ff-border-color)]/40">
                  <span>{s.startedAt.slice(0, 10)}</span>
                  <span className="font-mono font-bold">{s.durationMinutes} min</span>
                </div>
              ))}
            </div>
          )}

          {drilldown === 'tasks' && (
            <div className="space-y-1.5 text-xs">
              {tasks.slice(0, 5).map((t) => (
                <div key={t.id} className="flex justify-between py-1 border-b border-[var(--ff-border-color)]/40">
                  <span className="truncate">{t.title}</span>
                  <ThemeBadge tone={t.status === 'completed' ? 'success' : 'neutral'}>{t.status}</ThemeBadge>
                </div>
              ))}
            </div>
          )}

          {drilldown === 'study' && (
            <p className="text-xs text-[var(--ff-text-muted)]">
              {kpis.study.formulaNote} ({kpis.study.completedTopics} completed, {kpis.study.remainingTopics} remaining, {kpis.study.pendingRevisions} revisions due).
            </p>
          )}

          {drilldown === 'habits' && (
            <div className="space-y-1.5 text-xs">
              {habits.filter((h) => !h.archived).slice(0, 5).map((h) => (
                <div key={h.id} className="flex justify-between py-1 border-b border-[var(--ff-border-color)]/40">
                  <span>{h.title}</span>
                  <span className="font-mono">{h.bestStreakDays || 0}d best</span>
                </div>
              ))}
            </div>
          )}
        </ThemeCard>
      )}

      {/* Actionable Insights & Attention Items */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ThemeCard className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--ff-accent)]" />
              <span>Evidence-Backed Insights &amp; Next Actions</span>
            </h3>
          </div>
          {insights.length === 0 ? (
            <p className="text-xs text-[var(--ff-text-muted)]">
              No actionable alerts for this period. Record focus sessions, tasks, or revisions to generate insights.
            </p>
          ) : (
            <div className="space-y-2.5">
              {insights.map((ins) => (
                <div
                  key={ins.id}
                  className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      {ins.severity === 'warning' && <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                      <span className="text-xs font-bold text-[var(--ff-text-primary)]">{ins.headline}</span>
                      <ThemeBadge tone="neutral">{ins.evidenceLabel}</ThemeBadge>
                    </div>
                    <p className="text-[11px] text-[var(--ff-text-muted)]">{ins.explanation}</p>
                    <div className="text-[10px] text-[var(--ff-text-muted)]">
                      Source: {ins.dataSource} • {ins.observationsCount} observation(s)
                    </div>
                  </div>
                  <ThemeButton
                    variant="secondary"
                    size="sm"
                    onClick={() => setCurrentTab(ins.targetTab)}
                    className="shrink-0"
                  >
                    {ins.actionLabel}
                  </ThemeButton>
                </div>
              ))}
            </div>
          )}
        </ThemeCard>

        {/* Finance & Cross-Domain Summary */}
        <ThemeCard className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
              <Wallet className="w-4 h-4 text-emerald-400" />
              <span>Financial &amp; Domain Quick Jump</span>
            </h3>
            <ThemeButton variant="secondary" size="sm" onClick={() => setCurrentTab('finance')}>
              Open Finance
            </ThemeButton>
          </div>
          {financeSummary ? (
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
                <div className="text-[10px] text-[var(--ff-text-muted)]">Period Income</div>
                <div className="font-mono font-bold text-emerald-400">
                  {formatCurrency(financeSummary.totalIncomePaise, currency)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
                <div className="text-[10px] text-[var(--ff-text-muted)]">Period Expense</div>
                <div className="font-mono font-bold text-rose-400">
                  {formatCurrency(financeSummary.totalExpensePaise, currency)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
                <div className="text-[10px] text-[var(--ff-text-muted)]">Saved in Goals</div>
                <div className="font-mono font-bold text-[var(--ff-text-primary)]">
                  {formatCurrency(totalGoalSavedPaise, currency)}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-[var(--ff-text-muted)]">
              Finance summary unavailable. Goal reserves total: {formatCurrency(totalGoalSavedPaise, currency)} (sum of active savings goals, not bank balance).
            </p>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <ThemeButton variant="secondary" size="sm" onClick={() => onOpenSection('studio')}>
              Advanced Graph Studio
            </ThemeButton>
            <ThemeButton variant="secondary" size="sm" onClick={() => onOpenSection('reports')}>
              Executive Reports &amp; Exports
            </ThemeButton>
            <ThemeButton variant="secondary" size="sm" onClick={() => onOpenSection('life_review')}>
              Weekly Life Review
            </ThemeButton>
            <ThemeButton variant="secondary" size="sm" onClick={() => onOpenSection('simulator')}>
              What-If Simulator
            </ThemeButton>
          </div>
        </ThemeCard>
      </div>
    </div>
  );
};
