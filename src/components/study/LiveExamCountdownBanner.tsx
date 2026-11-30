import React, { useEffect, useMemo, useState } from 'react';
import { Award, Calendar, Clock, Flame, Plus, Sparkles } from 'lucide-react';
import type { StudyExam } from '../../types/study.ts';
import { computeLiveExamCountdown } from '../../lib/studyPowerPackEngine.ts';
import { ThemeBadge, ThemeButton } from '../ui/ThemePrimitives.tsx';

interface LiveExamCountdownBannerProps {
  exams: StudyExam[];
  onAddExam?: () => void;
  onOpenExamsTab?: () => void;
  compact?: boolean;
}

export const LiveExamCountdownBanner: React.FC<LiveExamCountdownBannerProps> = ({
  exams,
  onAddExam,
  onOpenExamsTab,
  compact = false,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [selectedIdx, setSelectedIdx] = useState(0);

  const upcomingExams = useMemo(() => {
    const active = exams.filter((e) => !e.deletedAt && Boolean(e.examDate));
    const parsed = active
      .map((e) => ({ exam: e, countdown: computeLiveExamCountdown(e, nowMs) }))
      .filter((item) => !item.countdown.isPast)
      .sort((a, b) => a.countdown.targetTimestampMs - b.countdown.targetTimestampMs);
    return parsed;
  }, [exams, nowMs]);

  useEffect(() => {
    if (upcomingExams.length === 0) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [upcomingExams.length]);

  if (upcomingExams.length === 0) {
    if (compact) return null;
    return (
      <div className="p-4 rounded-2xl border border-dashed border-[var(--ff-accent-border)] bg-[var(--ff-accent-soft)]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)] flex items-center justify-center shrink-0">
            <Award className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs sm:text-sm font-bold text-[var(--ff-text-primary)]">
              Start Your Live Exam Countdown
            </p>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Add your next Semester Final, Mid-Sem, or GATE exam to unlock live DD:HH:MM:SS tracking.
            </p>
          </div>
        </div>
        {onAddExam && (
          <ThemeButton variant="primary" size="sm" onClick={onAddExam} className="shrink-0">
            <Plus className="w-3.5 h-3.5" />
            <span>Start Exam Countdown</span>
          </ThemeButton>
        )}
      </div>
    );
  }

  const safeIdx = Math.min(selectedIdx, upcomingExams.length - 1);
  const active = upcomingExams[safeIdx];
  const cd = active.countdown;

  const toneBorder =
    cd.urgencyTone === 'danger'
      ? 'border-rose-500/40 bg-rose-500/10'
      : cd.urgencyTone === 'warning'
      ? 'border-amber-500/40 bg-amber-500/10'
      : 'border-[var(--ff-accent-border)] bg-[var(--ff-accent-soft)]/40';

  const pad2 = (n: number) => String(n).padStart(2, '0');

  return (
    <div
      className={`rounded-2xl border ${toneBorder} ${
        compact ? 'p-3.5' : 'p-4 sm:p-5'
      } flex flex-col lg:flex-row lg:items-center justify-between gap-4`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
            cd.urgencyTone === 'danger'
              ? 'bg-rose-500/20 text-rose-400'
              : cd.urgencyTone === 'warning'
              ? 'bg-amber-500/20 text-amber-400'
              : 'bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)]'
          }`}
        >
          {cd.urgencyTone === 'danger' ? <Flame className="w-5 h-5" /> : <Clock className="w-5 h-5" />}
        </div>

        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
              Live Exam Countdown
            </span>
            <ThemeBadge tone={cd.urgencyTone}>{cd.examType}</ThemeBadge>
            {upcomingExams.length > 1 && (
              <button
                type="button"
                onClick={() => setSelectedIdx((prev) => (prev + 1) % upcomingExams.length)}
                className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)] cursor-pointer"
              >
                Next ({safeIdx + 1}/{upcomingExams.length})
              </button>
            )}
          </div>
          <h3 className="text-sm sm:text-base font-bold text-[var(--ff-text-primary)] truncate mt-0.5">
            {cd.title}
          </h3>
          <div className="flex items-center gap-2 text-[11px] text-[var(--ff-text-muted)] font-mono mt-0.5">
            <Calendar className="w-3 h-3" />
            <span>{cd.examDate}</span>
            {active.exam.startTime && <span>• {active.exam.startTime}</span>}
          </div>
        </div>
      </div>

      {/* Live Ticking Digital Flip Digits */}
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
          {[
            { label: 'Days', value: String(cd.days) },
            { label: 'Hrs', value: pad2(cd.hours) },
            { label: 'Min', value: pad2(cd.minutes) },
            { label: 'Sec', value: pad2(cd.seconds) },
          ].map((unit) => (
            <div
              key={unit.label}
              className="min-w-[52px] sm:min-w-[60px] px-2 py-1.5 rounded-xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] text-center shadow-xs"
            >
              <div className="text-base sm:text-lg font-extrabold font-mono tabular-nums text-[var(--ff-text-primary)] leading-tight">
                {unit.value}
              </div>
              <div className="text-[9px] uppercase font-bold tracking-wider text-[var(--ff-text-muted)]">
                {unit.label}
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {onOpenExamsTab && (
            <ThemeButton variant="secondary" size="xs" onClick={onOpenExamsTab}>
              <Sparkles className="w-3.5 h-3.5" />
              <span>All Exams</span>
            </ThemeButton>
          )}
          {onAddExam && (
            <ThemeButton variant="primary" size="xs" onClick={onAddExam}>
              <Plus className="w-3.5 h-3.5" />
              <span>Add Exam</span>
            </ThemeButton>
          )}
        </div>
      </div>
    </div>
  );
};
