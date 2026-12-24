import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, ChevronLeft, ChevronRight, CalendarCheck2 } from 'lucide-react';
import { ThemeButton, ThemeModal } from '../ui/ThemePrimitives.tsx';

export interface WeeklyReviewStats {
  unfinishedTasks: Array<{ id: string; title: string; dueDate: string | null }>;
  budgetSpentLabel: string;
  budgetLimitLabel: string;
  overspent: boolean;
  weakSubjectName: string | null;
  weakSubjectPct: number;
  overdueRevisionsCount: number;
}

interface WeeklyReviewWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  stats: WeeklyReviewStats;
  onRolloverTasks?: (taskIds: string[]) => Promise<void> | void;
}

const STEPS = [
  'Unfinished Tasks',
  'Budget & Overspend',
  'Weak Study Subject',
  'Overdue Revisions',
  'Rollover & Finish',
];

export const WeeklyReviewWizardModal: React.FC<WeeklyReviewWizardModalProps> = ({
  isOpen,
  onClose,
  stats,
  onRolloverTasks,
}) => {
  const [step, setStep] = useState(0);
  const [rollingOver, setRollingOver] = useState(false);

  const handleRollover = async () => {
    if (!onRolloverTasks || stats.unfinishedTasks.length === 0) {
      onClose();
      return;
    }
    setRollingOver(true);
    try {
      await onRolloverTasks(stats.unfinishedTasks.map((t) => t.id));
      onClose();
    } finally {
      setRollingOver(false);
    }
  };

  return (
    <ThemeModal
      isOpen={isOpen}
      onClose={onClose}
      title="Guided Sunday Weekly Review"
      subtitle={`Step ${step + 1} of ${STEPS.length} · ${STEPS[step]}`}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        {/* Progress bar */}
        <div className="flex gap-1.5">
          {STEPS.map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => setStep(idx)}
              aria-label={`Go to step ${idx + 1}: ${label}`}
              className={`h-1.5 flex-1 rounded-full transition-colors ${
                idx <= step ? 'bg-[var(--ff-accent)]' : 'bg-[var(--ff-border-color)]'
              }`}
            />
          ))}
        </div>

        <div className="min-h-[150px] p-4 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/35 space-y-2.5 text-xs">
          {step === 0 && (
            <>
              <h4 className="font-bold text-sm text-[var(--ff-text-primary)]">
                Unfinished Tasks ({stats.unfinishedTasks.length})
              </h4>
              {stats.unfinishedTasks.length === 0 ? (
                <p className="text-emerald-700 dark:text-emerald-300">Clean slate! Zero unfinished tasks from last week.</p>
              ) : (
                <ul className="space-y-1.5 max-h-40 overflow-y-auto">
                  {stats.unfinishedTasks.map((t) => (
                    <li
                      key={t.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]/60"
                    >
                      <span className="truncate font-medium">{t.title}</span>
                      <span className="font-mono text-[10px] text-[var(--ff-text-muted)] shrink-0">
                        {t.dueDate || 'No date'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {step === 1 && (
            <>
              <h4 className="font-bold text-sm text-[var(--ff-text-primary)]">Budget &amp; Overspend</h4>
              <p className="text-sm font-mono font-bold text-[var(--ff-text-primary)]">
                Spent {stats.budgetSpentLabel} / {stats.budgetLimitLabel}
              </p>
              <p className={stats.overspent ? 'text-rose-700 dark:text-rose-300 font-semibold' : 'text-emerald-700 dark:text-emerald-300 font-semibold'}>
                {stats.overspent
                  ? 'You crossed your weekly/monthly budget target. Review micro-leaks and subscriptions.'
                  : 'Spending stayed within target this week!'}
              </p>
            </>
          )}

          {step === 2 && (
            <>
              <h4 className="font-bold text-sm text-[var(--ff-text-primary)]">Weakest Study Subject</h4>
              {stats.weakSubjectName ? (
                <>
                  <p className="text-sm font-bold text-amber-700 dark:text-amber-300">
                    {stats.weakSubjectName} ({stats.weakSubjectPct}% mastered)
                  </p>
                  <p className="text-[var(--ff-text-muted)]">
                    Consider scheduling 2 extra Pomodoros for this subject early next week.
                  </p>
                </>
              ) : (
                <p className="text-[var(--ff-text-muted)]">No syllabus subjects tracked yet.</p>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <h4 className="font-bold text-sm text-[var(--ff-text-primary)]">Overdue Revisions</h4>
              <p
                className={`text-2xl font-mono font-bold ${
                  stats.overdueRevisionsCount > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {stats.overdueRevisionsCount}
              </p>
              <p className="text-[var(--ff-text-muted)]">
                {stats.overdueRevisionsCount > 0
                  ? 'Clear these past-due retention items first on Monday morning.'
                  : 'All spaced-repetition reviews are caught up!'}
              </p>
            </>
          )}

          {step === 4 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold text-sm">
                <CalendarCheck2 className="w-5 h-5" />
                <span>Ready for Next Week</span>
              </div>
              <p className="text-[var(--ff-text-secondary)]">
                Roll over <strong>{stats.unfinishedTasks.length}</strong> unfinished task
                {stats.unfinishedTasks.length === 1 ? '' : 's'} to next week with one click.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2">
          <ThemeButton
            variant="secondary"
            size="sm"
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            disabled={step === 0}
          >
            <ChevronLeft className="w-4 h-4" />
            Back
          </ThemeButton>

          {step < STEPS.length - 1 ? (
            <ThemeButton variant="primary" size="sm" onClick={() => setStep((s) => s + 1)}>
              Next
              <ChevronRight className="w-4 h-4" />
            </ThemeButton>
          ) : (
            <ThemeButton
              variant="primary"
              size="sm"
              onClick={() => void handleRollover()}
              disabled={rollingOver}
            >
              {stats.unfinishedTasks.length > 0 ? (
                <>
                  <ArrowRight className="w-4 h-4" />
                  <span>{rollingOver ? 'Rolling over...' : 'Roll Over & Finish'}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Finish Review</span>
                </>
              )}
            </ThemeButton>
          )}
        </div>
      </div>
    </ThemeModal>
  );
};
