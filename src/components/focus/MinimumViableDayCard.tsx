import React, { useMemo, useState } from 'react';
import { BatteryLow, CheckCircle2, Circle, Sparkles } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import {
  getMvdProgress,
  loadMvdState,
  saveMvdState,
  type MinimumViableDayState,
} from '../../lib/mvdStore.ts';
import { ThemeBadge, ThemeCard } from '../ui/ThemePrimitives.tsx';

export const MinimumViableDayCard: React.FC = () => {
  const { user, firebaseUser, settings, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const todayStr = useMemo(
    () => getTodayDateString(settings?.timezone || DEFAULT_TIMEZONE),
    [settings?.timezone]
  );

  const [state, setState] = useState<MinimumViableDayState>(() => loadMvdState(uid, todayStr));
  const progress = useMemo(() => getMvdProgress(state), [state]);

  const update = (next: MinimumViableDayState) => {
    setState(next);
    saveMvdState(uid, next);
  };

  const toggleMode = () => {
    const nextEnabled = !state.enabled;
    update({ ...state, enabled: nextEnabled });
    showToast(
      nextEnabled
        ? 'Low-Energy Day enabled — focus on just 3 tiny wins!'
        : 'Back to normal daily targets!',
      'info'
    );
  };

  const toggleGoal = (key: 'donePomodoro' | 'doneRevision10m' | 'doneExpenseLog') => {
    update({ ...state, [key]: !state[key] });
  };

  return (
    <ThemeCard
      className={`p-4 space-y-3 border transition-colors ${
        state.enabled ? 'border-amber-500/45 bg-amber-500/8' : ''
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BatteryLow
            className={`w-4 h-4 ${state.enabled ? 'text-amber-700 dark:text-amber-300' : 'text-[var(--ff-text-muted)]'}`}
          />
          <span className="text-xs font-bold text-[var(--ff-text-primary)]">
            Low-Energy / Minimum Viable Day
          </span>
          {state.enabled && (
            <ThemeBadge tone={progress.allDone ? 'success' : 'warning'}>
              {progress.completed}/{progress.total} done
            </ThemeBadge>
          )}
        </div>
        <button
          type="button"
          onClick={toggleMode}
          className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
            state.enabled
              ? 'bg-amber-500 text-black border-transparent'
              : 'bg-transparent text-[var(--ff-text-secondary)] border-[var(--ff-border-color)] hover:bg-[var(--ff-surface-muted)]'
          }`}
        >
          {state.enabled ? 'Exit MVD Mode' : 'Switch to MVD Mode'}
        </button>
      </div>

      {state.enabled && (
        <div className="space-y-2">
          <p className="text-[11px] text-[var(--ff-text-muted)]">
            Heavy targets paused for today. Just complete these 3 tiny wins to keep your streak alive:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {(
              [
                ['donePomodoro', '1 Pomodoro (25m)'],
                ['doneRevision10m', '10m Quick Revision'],
                ['doneExpenseLog', 'Log Today’s Expenses'],
              ] as const
            ).map(([key, label]) => {
              const done = state[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => toggleGoal(key)}
                  className={`p-2.5 rounded-xl border text-left text-xs flex items-center gap-2 transition-colors ${
                    done
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                      : 'bg-[var(--ff-surface-muted)]/40 border-[var(--ff-border-color)] text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-muted)]'
                  }`}
                >
                  {done ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700 dark:text-emerald-300" />
                  ) : (
                    <Circle className="w-4 h-4 shrink-0 text-[var(--ff-text-muted)]" />
                  )}
                  <span className={done ? 'line-through' : 'font-medium'}>{label}</span>
                </button>
              );
            })}
          </div>
          {progress.allDone && (
            <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              Streak saved for today! Rest up guilt-free.
            </div>
          )}
        </div>
      )}
    </ThemeCard>
  );
};
