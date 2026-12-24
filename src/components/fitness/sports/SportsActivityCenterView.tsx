import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Trophy } from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import { getTodayKey } from '../../../lib/homeWorkoutEngine.ts';
import {
  SPORT_CATEGORIES,
  computeSportsBreakdown,
  loadSportsStore,
  saveSportsStore,
  type SportCategory,
  type SportsSessionLog,
  type SportsStore,
} from '../../../lib/fitness/sportsActivityEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../../ui/ThemePrimitives.tsx';

interface SportsActivityCenterViewProps {
  uid: string;
}

export const SportsActivityCenterView: React.FC<SportsActivityCenterViewProps> = ({ uid }) => {
  const { showToast } = useApp();
  const [store, setStore] = useState<SportsStore>(() => loadSportsStore(uid));
  const [sport, setSport] = useState<SportCategory>('badminton');
  const [customName, setCustomName] = useState('');
  const [dateKey, setDateKey] = useState(getTodayKey());
  const [durationMin, setDurationMin] = useState('45');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [sessionType, setSessionType] = useState<'match' | 'practice'>('practice');

  const persist = (next: SportsStore) => {
    setStore(next);
    saveSportsStore(uid, next);
  };

  const breakdown = useMemo(() => computeSportsBreakdown(store.sessions), [store.sessions]);
  const totalMinutes = useMemo(
    () => store.sessions.reduce((s, x) => s + x.durationMinutes, 0),
    [store.sessions]
  );

  const handleLog = (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Math.max(1, Number(durationMin) || 0);
    const meta = SPORT_CATEGORIES.find((c) => c.id === sport);
    const label = sport === 'custom' ? customName.trim() || 'Custom Sport' : meta?.label || sport;

    const entry: SportsSessionLog = {
      id: `sp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sport,
      activityName: label,
      dateKey: dateKey || getTodayKey(),
      startTime: new Date().toTimeString().slice(0, 5),
      durationMinutes: mins,
      location: location.trim() || undefined,
      notes: notes.trim() || undefined,
      sessionType,
      createdAt: new Date().toISOString(),
    };

    persist({
      ...store,
      sessions: [entry, ...store.sessions].slice(0, 200),
    });
    setNotes('');
    setLocation('');
    setCustomName('');
    showToast(`Logged ${label} (${mins}m)`, 'success');
  };

  const handleDelete = (id: string) => {
    persist({ ...store, sessions: store.sessions.filter((s) => s.id !== id) });
    showToast('Sports session removed', 'info');
  };

  return (
    <div className="space-y-4">
      <ThemeCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-amber-500/15 text-amber-400">
              <Trophy className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Sports Activity Center
              </h3>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Tracked separately from guided workouts (zero double-counting).
              </p>
            </div>
          </div>
          <ThemeBadge tone="accent">
            {store.sessions.length} sessions · {totalMinutes} min total
          </ThemeBadge>
        </div>

        <form onSubmit={handleLog} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <select
            value={sport}
            onChange={(e) => setSport(e.target.value as SportCategory)}
            className="h-10 rounded-xl px-3 text-xs bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            aria-label="Sport category"
          >
            {SPORT_CATEGORIES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.emoji} {s.label}
              </option>
            ))}
          </select>
          {sport === 'custom' && (
            <ThemeInput
              placeholder="Custom activity name"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
            />
          )}
          <ThemeInput
            type="date"
            value={dateKey}
            onChange={(e) => setDateKey(e.target.value)}
          />
          <ThemeInput
            type="number"
            min="1"
            max="600"
            placeholder="Minutes"
            value={durationMin}
            onChange={(e) => setDurationMin(e.target.value)}
          />
          <select
            value={sessionType}
            onChange={(e) => setSessionType(e.target.value as 'match' | 'practice')}
            className="h-10 rounded-xl px-3 text-xs bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            aria-label="Session type"
          >
            <option value="practice">Practice</option>
            <option value="match">Match</option>
          </select>
          <ThemeInput
            placeholder="Location / Notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={sport === 'custom' ? 'lg:col-span-4' : ''}
          />
          <ThemeButton type="submit" variant="primary" size="sm">
            <Plus className="w-4 h-4" />
            <span>Log Sport</span>
          </ThemeButton>
        </form>
      </ThemeCard>

      {breakdown.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {breakdown.map((b) => (
            <ThemeBadge key={b.sport} tone="info">
              {b.label}: {b.count}x ({b.totalMinutes}m)
            </ThemeBadge>
          ))}
        </div>
      )}

      <ThemeCard className="p-4 space-y-2">
        <h4 className="text-xs font-bold text-[var(--ff-text-primary)]">
          Sports Activity History ({store.sessions.length})
        </h4>
        {store.sessions.length === 0 ? (
          <p className="text-xs text-[var(--ff-text-muted)] py-4 text-center">
            No sports sessions logged yet. Record your next match, run, or walk above.
          </p>
        ) : (
          <div className="divide-y divide-[var(--ff-border-color)]/60 text-xs">
            {store.sessions.slice(0, 20).map((s) => (
              <div key={s.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--ff-text-primary)] truncate">
                    {s.activityName}{' '}
                    {s.sessionType && (
                      <span className="text-[10px] font-normal text-[var(--ff-text-muted)] uppercase">
                        · {s.sessionType}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-[var(--ff-text-muted)]">
                    {s.dateKey} · {s.durationMinutes} min{s.notes ? ` · ${s.notes}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(s.id)}
                  className="p-1.5 rounded-lg text-[var(--ff-text-muted)] hover:text-rose-400 hover:bg-rose-500/10"
                  aria-label={`Delete ${s.activityName}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </ThemeCard>
    </div>
  );
};
