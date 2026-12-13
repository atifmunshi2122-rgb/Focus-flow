import React, { useState } from 'react';
import { Flag, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import { useUidScopedState } from '../../lib/useUidScopedState.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

export interface NinetyDayGoal {
  id: string;
  title: string;
  target: number;
  current: number;
  unit: string;
  startDate: string;
  horizonDays: number;
}

export function computeGoalPace(goal: NinetyDayGoal, todayStr: string) {
  const startMs = new Date(`${goal.startDate}T12:00:00Z`).getTime();
  const todayMs = new Date(`${todayStr}T12:00:00Z`).getTime();
  const horizon = Math.max(1, goal.horizonDays || 90);
  const elapsedDays = Math.max(1, Math.min(horizon, Math.round((todayMs - startMs) / 86400000) + 1));
  const expectedByNow = (goal.target * elapsedDays) / horizon;
  const delta = Math.round((goal.current - expectedByNow) * 10) / 10;
  const pct = Math.min(100, Math.round((goal.current / Math.max(1, goal.target)) * 100));

  return {
    elapsedDays,
    expectedByNow: Math.round(expectedByNow * 10) / 10,
    delta,
    onTrack: delta >= 0,
    pct,
  };
}

export const NinetyDayGoalRoadmapCard: React.FC = () => {
  const { user, firebaseUser, settings, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const todayStr = getTodayDateString(settings?.timezone || DEFAULT_TIMEZONE);

  const [goals, setGoals] = useUidScopedState<NinetyDayGoal[]>(
    'ff_90day_goals_v1_',
    uid,
    () => []
  );
  const [title, setTitle] = useState('');
  const [target, setTarget] = useState('150');
  const [unit, setUnit] = useState('problems');

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const tgt = Number(target);
    if (!title.trim() || !Number.isFinite(tgt) || tgt <= 0) {
      showToast('Enter goal title and positive target', 'info');
      return;
    }
    setGoals((prev) => [
      {
        id: `g90_${Date.now()}`,
        title: title.trim(),
        target: tgt,
        current: 0,
        unit: unit.trim() || 'units',
        startDate: todayStr,
        horizonDays: 90,
      },
      ...prev,
    ]);
    setTitle('');
    showToast('Added 90-Day Goal Roadmap', 'success');
  };

  const bumpGoal = (id: string, delta: number) => {
    setGoals((prev) =>
      prev.map((g) =>
        g.id === id ? { ...g, current: Math.max(0, Math.min(g.target, g.current + delta)) } : g
      )
    );
  };

  return (
    <ThemeCard className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
            <Flag className="w-4 h-4 text-emerald-400" />
            90-Day Goal Roadmap &amp; Pace Tracker
          </h3>
          <p className="text-xs text-[var(--ff-text-muted)]">
            Break big 90-day targets into daily pace with live &ldquo;On Track / Behind by X&rdquo; feedback
          </p>
        </div>
        <ThemeBadge tone="neutral">{goals.length} Active</ThemeBadge>
      </div>

      <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        <div className="sm:col-span-2">
          <label htmlFor="roadmap-goal-title" className="sr-only">
            90-Day Goal Title
          </label>
          <ThemeInput
            id="roadmap-goal-title"
            aria-label="90-Day Goal Title"
            placeholder="Goal (e.g., 150 DSA Problems)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="text-xs"
          />
        </div>
        <div>
          <label htmlFor="roadmap-goal-target" className="sr-only">
            90-Day Goal Target Value
          </label>
          <ThemeInput
            id="roadmap-goal-target"
            aria-label="90-Day Goal Target Value"
            type="number"
            min="1"
            placeholder="Target"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="text-xs"
          />
        </div>
        <div>
          <label htmlFor="roadmap-goal-unit" className="sr-only">
            90-Day Goal Unit
          </label>
          <ThemeInput
            id="roadmap-goal-unit"
            aria-label="90-Day Goal Unit"
            placeholder="Unit (problems, ₹, km)"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            className="text-xs"
          />
        </div>
        <ThemeButton type="submit" variant="primary" size="sm" className="justify-center">
          <Plus className="w-3.5 h-3.5" /> Add Goal
        </ThemeButton>
      </form>

      {goals.length === 0 ? (
        <p className="text-xs text-[var(--ff-text-muted)] text-center py-3">
          Add a 90-day target to track live pace against your 90-day timeline.
        </p>
      ) : (
        <div className="space-y-2.5">
          {goals.map((g) => {
            const pace = computeGoalPace(g, todayStr);
            return (
              <div
                key={g.id}
                className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-bold text-[var(--ff-text-primary)] truncate">{g.title}</span>
                    <ThemeBadge tone={pace.onTrack ? 'success' : 'warning'}>
                      {pace.onTrack
                        ? `On Track (+${pace.delta} ${g.unit})`
                        : `Behind by ${Math.abs(pace.delta)} ${g.unit}`}
                    </ThemeBadge>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <ThemeButton variant="secondary" size="xs" onClick={() => bumpGoal(g.id, -1)}>
                      -1
                    </ThemeButton>
                    <ThemeButton variant="secondary" size="xs" onClick={() => bumpGoal(g.id, 1)}>
                      +1
                    </ThemeButton>
                    <ThemeButton variant="secondary" size="xs" onClick={() => bumpGoal(g.id, 5)}>
                      +5
                    </ThemeButton>
                    <button
                      type="button"
                      onClick={() => setGoals((prev) => prev.filter((x) => x.id !== g.id))}
                      className="p-1 text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)]"
                      aria-label={`Remove ${g.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="h-1.5 w-full rounded-full bg-[var(--ff-surface-elevated)] overflow-hidden">
                  <div className="h-full bg-emerald-400 transition-all" style={{ width: `${pace.pct}%` }} />
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono text-[var(--ff-text-muted)]">
                  <span>
                    {g.current} / {g.target} {g.unit} ({pace.pct}%)
                  </span>
                  <span>
                    Day {pace.elapsedDays}/{g.horizonDays} · Expected {pace.expectedByNow}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </ThemeCard>
  );
};

