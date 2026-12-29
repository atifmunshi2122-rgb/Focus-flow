import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Compass,
  Dumbbell,
  Flame,
  GraduationCap,
  Save,
  Sparkles,
  Target,
  Timer,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type {
  Bill,
  CurrencyCode,
  ExpenseTransaction,
  FocusSession,
  Habit,
  IncomeTransaction,
  SavingsGoal,
  Task,
} from '../../types/index.ts';
import { useApp } from '../../context/AppContext.tsx';
import { clientDataCache } from '../../lib/dataCache.ts';
import { formatCurrency } from '../../lib/currency.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import { loadOpportunityStore } from '../../lib/opportunity/opportunityEngine.ts';
import { loadDiaryStore } from '../../lib/diary/diaryEngine.ts';
import { loadSportsStore } from '../../lib/fitness/sportsActivityEngine.ts';
import { loadStudioStore } from '../../lib/fitness/studioEngine.ts';
import {
  computeWeeklyLifeReview,
  getWeekBounds,
  loadWeeklyReviewNotes,
  saveWeeklyReviewNotes,
} from '../../lib/lifeReviewEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';

interface WeeklyLifeReviewPanelProps {
  tasks: Task[];
  sessions: FocusSession[];
  habits: Habit[];
  incomes: IncomeTransaction[];
  expenses: ExpenseTransaction[];
  bills: Bill[];
  goals: SavingsGoal[];
  currency: CurrencyCode;
}

export const WeeklyLifeReviewPanel: React.FC<WeeklyLifeReviewPanelProps> = ({
  tasks,
  sessions,
  habits,
  incomes,
  expenses,
  bills,
  goals,
  currency,
}) => {
  const { user, firebaseUser, settings, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const tz = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = getTodayDateString(tz);
  const { weekStartStr } = getWeekBounds(todayStr);

  const [savedNotes, setSavedNotes] = useState(() => loadWeeklyReviewNotes(uid, weekStartStr));
  const [nextWeekPriorities, setNextWeekPriorities] = useState(savedNotes.nextWeekPriorities);
  const [userReflection, setUserReflection] = useState(savedNotes.userReflection);

  useEffect(() => {
    const loaded = loadWeeklyReviewNotes(uid, weekStartStr);
    setSavedNotes(loaded);
    setNextWeekPriorities(loaded.nextWeekPriorities);
    setUserReflection(loaded.userReflection);
  }, [uid, weekStartStr]);

  const report = useMemo(() => {
    const studyTopics = clientDataCache.getStudyTopics() || [];
    const studyRevisions = clientDataCache.getStudyRevisions() || [];
    const opportunities = loadOpportunityStore(uid).opportunities || [];
    const diaryEntries = loadDiaryStore(uid).entries || [];

    const sportsCount = (loadSportsStore(uid).sessions || []).filter(
      (s) => s.dateKey >= weekStartStr && s.dateKey <= todayStr
    ).length;
    const studioCount = (loadStudioStore(uid).history || []).filter(
      (h) => (h.completedAt || '').slice(0, 10) >= weekStartStr && (h.completedAt || '').slice(0, 10) <= todayStr
    ).length;

    return computeWeeklyLifeReview({
      todayStr,
      timezone: tz,
      tasks,
      sessions,
      habits,
      incomes,
      expenses,
      bills,
      savingsGoals: goals,
      studyTopics,
      studyRevisions,
      opportunities,
      diaryEntries,
      fitnessActivitiesCount: sportsCount + studioCount,
    });
  }, [uid, todayStr, tz, weekStartStr, tasks, sessions, habits, incomes, expenses, bills, goals]);

  const handleSaveReview = (e: React.FormEvent) => {
    e.preventDefault();
    const updated = saveWeeklyReviewNotes(uid, {
      weekKey: weekStartStr,
      nextWeekPriorities,
      userReflection,
      updatedAt: new Date().toISOString(),
    });
    setSavedNotes(updated);
    showToast('Weekly reflection saved locally (existing plans unchanged)', 'success');
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <ThemeCard className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-[var(--ff-accent-text)]" />
            <h2 className="ff-heading text-base font-bold text-[var(--ff-text-primary)]">
              Unified Weekly Life Review ({report.weekStartStr} → {report.weekEndStr})
            </h2>
          </div>
          <p className="text-xs text-[var(--ff-text-muted)]">
            Deterministic weekly synthesis across Study, Focus, Habits, Health, Finance, Career, and Personal Diary.
          </p>
        </div>
        <ThemeBadge tone="accent">Zero AI · Read-Only Insights</ThemeBadge>
      </ThemeCard>

      {/* 1. Unified 7-Domain Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <ThemeCard className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-muted)]">
            <span>STUDY OS</span>
            <GraduationCap className="w-4 h-4 text-[var(--ff-accent)]" />
          </div>
          <div className="text-xl font-mono font-bold text-[var(--ff-text-primary)]">
            {report.study.completedTopicsThisWeek} topics
          </div>
          <div className="text-[11px] text-[var(--ff-text-muted)]">
            {report.study.pendingRevisions} pending revisions • Trend: {report.study.trend.replace('_', ' ')}
          </div>
        </ThemeCard>

        <ThemeCard className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-muted)]">
            <span>FOCUS</span>
            <Timer className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-xl font-mono font-bold text-[var(--ff-text-primary)]">
            {report.focus.minutesThisWeek} min
          </div>
          <div className="text-[11px] text-[var(--ff-text-muted)]">
            {report.focus.deltaMinutes >= 0 ? `+${report.focus.deltaMinutes}` : report.focus.deltaMinutes} min vs last week
            {report.focus.completionRatePct !== null ? ` • ${report.focus.completionRatePct}% completed` : ''}
          </div>
        </ThemeCard>

        <ThemeCard className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-muted)]">
            <span>HABITS &amp; HEALTH</span>
            <Flame className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-xl font-mono font-bold text-[var(--ff-text-primary)]">
            {report.habits.completionRatePct !== null ? `${report.habits.completionRatePct}%` : '—'}
          </div>
          <div className="text-[11px] text-[var(--ff-text-muted)] flex items-center gap-1.5">
            <span>Best streak: {report.habits.maxActiveStreak}d</span>
            <span>•</span>
            <Dumbbell className="w-3 h-3 inline" />
            <span>{report.health.fitnessActivitiesThisWeek} workouts</span>
          </div>
        </ThemeCard>

        <ThemeCard className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-muted)]">
            <span>FINANCE</span>
            <Wallet className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-xl font-mono font-bold text-[var(--ff-text-primary)]">
            {formatCurrency(report.finance.expenseThisWeekPaise, currency)}
          </div>
          <div className="text-[11px] text-[var(--ff-text-muted)]">
            Income {formatCurrency(report.finance.incomeThisWeekPaise, currency)}
            {report.finance.topSpendCategory ? ` • Top: ${report.finance.topSpendCategory}` : ''}
          </div>
        </ThemeCard>
      </div>

      {/* Career & Personal Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <ThemeCard className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Briefcase className="w-4 h-4 text-sky-400 shrink-0" />
            <div>
              <div className="text-xs font-bold text-[var(--ff-text-primary)]">Career &amp; Opportunities</div>
              <div className="text-[11px] text-[var(--ff-text-muted)]">
                {report.career.activeOpportunities} tracked • {report.career.appliedCount} applied • {report.career.upcomingDeadlinesCount} due within 7d
              </div>
            </div>
          </div>
        </ThemeCard>

        <ThemeCard className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-4 h-4 text-violet-400 shrink-0" />
            <div>
              <div className="text-xs font-bold text-[var(--ff-text-primary)]">Personal Diary (Separate from Memory)</div>
              <div className="text-[11px] text-[var(--ff-text-muted)]">
                {report.personal.diaryEntriesThisWeek} diary entr{report.personal.diaryEntriesThisWeek === 1 ? 'y' : 'ies'} recorded this week
              </div>
            </div>
          </div>
        </ThemeCard>
      </div>

      {/* 2. Pattern Detection & Goal Alignment */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ThemeCard className="space-y-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[var(--ff-accent-text)]" />
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Detected Patterns &amp; Bottlenecks</h3>
          </div>
          {report.patterns.length === 0 ? (
            <p className="text-xs text-[var(--ff-text-muted)]">
              Not enough verified activity this week yet to detect reliable patterns.
            </p>
          ) : (
            <div className="space-y-2">
              {report.patterns.map((p) => (
                <div
                  key={p.id}
                  className="p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/50 flex items-start gap-2.5"
                >
                  {p.severity === 'warning' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  ) : (
                    <Sparkles className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--ff-text-primary)]">{p.title}</div>
                    <div className="text-[11px] text-[var(--ff-text-muted)]">{p.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </ThemeCard>

        <ThemeCard className="space-y-3">
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-[var(--ff-accent-text)]" />
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Goal Alignment Check</h3>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/50 border border-[var(--ff-border-color)]">
              <div className="text-lg font-mono font-bold text-[var(--ff-text-primary)]">
                {report.goalAlignment.alignmentRatePct !== null ? `${report.goalAlignment.alignmentRatePct}%` : '—'}
              </div>
              <div className="text-[10px] text-[var(--ff-text-muted)]">Aligned Tasks</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/50 border border-[var(--ff-border-color)]">
              <div className="text-lg font-mono font-bold text-amber-400">
                {report.goalAlignment.unalignedTasks}
              </div>
              <div className="text-[10px] text-[var(--ff-text-muted)]">Ad-Hoc Tasks</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/50 border border-[var(--ff-border-color)]">
              <div className="text-lg font-mono font-bold text-[var(--ff-text-primary)]">
                {report.goalAlignment.activeGoalsCount}
              </div>
              <div className="text-[10px] text-[var(--ff-text-muted)]">Tracked Goals</div>
            </div>
          </div>
          <p className="text-xs text-[var(--ff-text-muted)]">{report.goalAlignment.note}</p>

          {report.achievements.length > 0 && (
            <div className="pt-2 border-t border-[var(--ff-border-color)]/60 space-y-1">
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                This Week&apos;s Verified Achievements
              </div>
              {report.achievements.map((a) => (
                <div key={a} className="text-xs text-[var(--ff-text-secondary)] flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>{a}</span>
                </div>
              ))}
            </div>
          )}
        </ThemeCard>
      </div>

      {/* 3. Weekly Review Session Form */}
      <ThemeCard className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Weekly Review Session Notes</h3>
            <p className="text-xs text-[var(--ff-text-muted)]">
              Plan next week&apos;s priorities &amp; capture your personal reflection without overwriting any existing module data.
            </p>
          </div>
          {savedNotes.updatedAt && (
            <span className="text-[11px] text-[var(--ff-text-muted)]">
              Saved {new Date(savedNotes.updatedAt).toLocaleString()}
            </span>
          )}
        </div>

        <form onSubmit={handleSaveReview} className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <label className="space-y-1.5 block">
            <span className="font-semibold text-[var(--ff-text-secondary)]">Next Week&apos;s Priorities</span>
            <textarea
              rows={3}
              value={nextWeekPriorities}
              onChange={(e) => setNextWeekPriorities(e.target.value)}
              placeholder="Top 3 outcomes for next week..."
              className="w-full rounded-xl p-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            />
          </label>
          <label className="space-y-1.5 block">
            <span className="font-semibold text-[var(--ff-text-secondary)]">Personal Reflection &amp; Lessons</span>
            <textarea
              rows={3}
              value={userReflection}
              onChange={(e) => setUserReflection(e.target.value)}
              placeholder="What worked well? What should change next week?"
              className="w-full rounded-xl p-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            />
          </label>
          <div className="md:col-span-2 flex justify-end">
            <ThemeButton type="submit" variant="primary" size="sm">
              <Save className="w-3.5 h-3.5" /> Save Weekly Review
            </ThemeButton>
          </div>
        </form>
      </ThemeCard>
    </div>
  );
};
