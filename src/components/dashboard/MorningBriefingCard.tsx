import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckSquare,
  ChevronDown,
  CreditCard,
  Dumbbell,
  Sparkles,
  Star,
  Sunrise,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { formatCurrency } from '../../lib/currency.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import { HOME_ROUTINES, loadHomeWorkoutStore, WEEK_DAYS } from '../../lib/homeWorkoutEngine.ts';
import type { Bill, Task } from '../../types/index.ts';
import type { StudyExam } from '../../types/study.ts';
import { LiveExamCountdownBanner } from '../study/LiveExamCountdownBanner.tsx';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';

export const MorningBriefingCard: React.FC = () => {
  const { user, firebaseUser, currency, settings, refreshKey, setCurrentTab } = useApp();
  const activeUid = firebaseUser?.uid || user?.id || 'usr_guest';
  const tz = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = useMemo(() => getTodayDateString(tz), [tz]);

  const [collapsed, setCollapsed] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [exams, setExams] = useState<StudyExam[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.getTasks().catch(() => [] as Task[]),
      api.getBills('UNPAID').catch(() => [] as Bill[]),
      api.getStudyExams().catch(() => [] as StudyExam[]),
    ]).then(([t, b, ex]) => {
      if (!active) return;
      setTasks(Array.isArray(t) ? t.filter((x) => !x.deletedAt && x.status !== 'completed') : []);
      setBills(Array.isArray(b) ? b.filter((x) => !x.deletedAt && x.status !== 'PAID') : []);
      setExams(Array.isArray(ex) ? ex.filter((x) => !x.deletedAt) : []);
    });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  const importantMap = useMemo<Record<string, boolean>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = window.localStorage.getItem(`ff_important_tasks_v1_${activeUid}`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }, [activeUid, refreshKey]);

  const top3Tasks = useMemo(() => {
    return [...tasks]
      .sort((a, b) => {
        const aImp = Boolean(a.important || importantMap[a.id]);
        const bImp = Boolean(b.important || importantMap[b.id]);
        const impDiff = Number(bImp) - Number(aImp);
        if (impDiff !== 0) return impDiff;
        const prioScore = (p: Task['priority']) => (p === 'high' ? 3 : p === 'medium' ? 2 : 1);
        const pDiff = prioScore(b.priority) - prioScore(a.priority);
        if (pDiff !== 0) return pDiff;
        return (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99');
      })
      .slice(0, 3);
  }, [tasks, importantMap]);

  const dueBills = useMemo(() => {
    return [...bills].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 3);
  }, [bills]);

  const todayWorkout = useMemo(() => {
    const hw = loadHomeWorkoutStore(activeUid);
    const dayIdx = (new Date().getDay() + 6) % 7;
    const wkDay = WEEK_DAYS[dayIdx];
    const routineId = hw.weeklyPlan[wkDay.id];
    const allRoutines = [...hw.customRoutines, ...HOME_ROUTINES];
    const routine = routineId && routineId !== 'rest' ? allRoutines.find((r) => r.id === routineId) : null;
    const doneToday = hw.sessions.some((s) => s.dateKey === todayStr);
    return { dayLabel: wkDay.label, routine, doneToday };
  }, [activeUid, todayStr, refreshKey]);

  const openStudyExams = () => {
    try {
      sessionStorage.setItem('focusflow_study_initial_subtab', 'exams');
    } catch {
      // ignore
    }
    setCurrentTab('study');
  };

  return (
    <ThemeCard className="p-4 sm:p-5 space-y-4 border-[var(--ff-accent-border)]/60">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
            <Sunrise className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm sm:text-base font-extrabold text-[var(--ff-text-primary)]">
                Today&apos;s Briefing
              </h2>
              <ThemeBadge tone="accent">{todayStr}</ThemeBadge>
            </div>
            <p className="text-[11px] text-[var(--ff-text-muted)] truncate">
              Top priorities, upcoming bills, workout split &amp; live exam countdown
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="cursor-pointer p-1.5 rounded-lg text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-muted)] transition-colors"
          aria-expanded={!collapsed}
          aria-label="Toggle Today's Briefing"
        >
          <ChevronDown className={`w-4 h-4 transition-transform ${collapsed ? '-rotate-90' : ''}`} />
        </button>
      </div>

      {!collapsed && (
        <div className="space-y-3.5">
          {/* Live Exam Countdown (or quick CTA to start one) */}
          {exams.length > 0 ? (
            <LiveExamCountdownBanner
              exams={exams}
              compact
              onOpenExamsTab={openStudyExams}
            />
          ) : (
            <div className="px-3.5 py-2.5 rounded-xl border border-dashed border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] flex items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-2 text-[var(--ff-text-secondary)]">
                <Award className="w-4 h-4 text-[var(--ff-accent-text)] shrink-0" />
                <span>No exam countdown running yet.</span>
              </span>
              <ThemeButton variant="secondary" size="xs" onClick={openStudyExams}>
                <Sparkles className="w-3 h-3" />
                <span>Start Exam Countdown</span>
              </ThemeButton>
            </div>
          )}

          {/* 3-Column Digest Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Top 3 Priority Tasks */}
            <div className="p-3.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] flex flex-col justify-between gap-2.5">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-primary)]">
                  <span className="flex items-center gap-1.5">
                    <CheckSquare className="w-3.5 h-3.5 text-indigo-400" />
                    <span>Top 3 Priorities</span>
                  </span>
                  <span className="text-[10px] font-mono text-[var(--ff-text-muted)]">{tasks.length} open</span>
                </div>
                {top3Tasks.length === 0 ? (
                  <p className="text-[11px] text-[var(--ff-text-muted)]">All caught up! Add a task for today.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {top3Tasks.map((t) => (
                      <li key={t.id} className="flex items-center justify-between gap-1.5 text-xs">
                        <span className="flex items-center gap-1.5 min-w-0">
                          {(t.important || importantMap[t.id]) && <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />}
                          <span className="truncate text-[var(--ff-text-primary)] font-medium">{t.title}</span>
                        </span>
                        <span className="text-[10px] font-mono text-[var(--ff-text-muted)] shrink-0">
                          {t.dueDate ? t.dueDate.slice(5) : t.priority}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <button
                type="button"
                onClick={() => setCurrentTab('tasks')}
                className="cursor-pointer text-[11px] font-semibold text-[var(--ff-accent-text)] hover:underline inline-flex items-center gap-1 self-start"
              >
                Open Tasks <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            {/* Upcoming Due Bills */}
            <div className="p-3.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] flex flex-col justify-between gap-2.5">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-primary)]">
                  <span className="flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 text-amber-400" />
                    <span>Bills Due</span>
                  </span>
                  <span className="text-[10px] font-mono text-[var(--ff-text-muted)]">{bills.length} pending</span>
                </div>
                {dueBills.length === 0 ? (
                  <p className="text-[11px] text-emerald-400 font-medium">No unpaid bills pending!</p>
                ) : (
                  <ul className="space-y-1.5">
                    {dueBills.map((b) => (
                      <li key={b.id} className="flex items-center justify-between gap-1.5 text-xs">
                        <span className="truncate text-[var(--ff-text-primary)] font-medium">{b.name}</span>
                        <span className="font-mono font-bold text-amber-400 shrink-0">
                          {formatCurrency(b.amountPaise, currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <button
                type="button"
                onClick={() => setCurrentTab('bills')}
                className="cursor-pointer text-[11px] font-semibold text-[var(--ff-accent-text)] hover:underline inline-flex items-center gap-1 self-start"
              >
                Open Bills <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            {/* Today's Home Workout Split */}
            <div className="p-3.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] flex flex-col justify-between gap-2.5">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-primary)]">
                  <span className="flex items-center gap-1.5">
                    <Dumbbell className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{todayWorkout.dayLabel} Workout</span>
                  </span>
                  {todayWorkout.doneToday && <ThemeBadge tone="success">Done</ThemeBadge>}
                </div>
                {todayWorkout.routine ? (
                  <div>
                    <p className="text-xs font-bold text-[var(--ff-text-primary)]">
                      {todayWorkout.routine.title}
                    </p>
                    <p className="text-[11px] text-[var(--ff-text-muted)] mt-0.5">
                      {todayWorkout.routine.durationMin} min · ~{todayWorkout.routine.estCalories} kcal · Zero gear
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-[var(--ff-text-muted)]">
                    Active Rest Day — try 4-4-4-4 Box Breathing or 5-min Mobility.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setCurrentTab('fitness')}
                className="cursor-pointer text-[11px] font-semibold text-emerald-400 hover:underline inline-flex items-center gap-1 self-start"
              >
                Open Home Workout <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>
      )}
    </ThemeCard>
  );
};
