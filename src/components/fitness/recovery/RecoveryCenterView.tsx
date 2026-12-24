import React, { useEffect, useState } from 'react';
import { Calendar, Heart, Pause, Play, RotateCcw } from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import { getTodayKey } from '../../../lib/homeWorkoutEngine.ts';
import {
  RELAXATION_PRESETS,
  loadRecoveryStore,
  saveRecoveryStore,
  togglePlannedRestDay,
  type EnergyFeeling,
  type MuscleComfort,
  type RecoveryStore,
  type RelaxationPreset,
} from '../../../lib/fitness/recoveryEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../../ui/ThemePrimitives.tsx';

interface RecoveryCenterViewProps {
  uid: string;
}

export const RecoveryCenterView: React.FC<RecoveryCenterViewProps> = ({ uid }) => {
  const { showToast } = useApp();
  const todayKey = getTodayKey();
  const [store, setStore] = useState<RecoveryStore>(() => loadRecoveryStore(uid));
  const [restDate, setRestDate] = useState(todayKey);
  const [energy, setEnergy] = useState<EnergyFeeling>('steady');
  const [muscleComfort, setMuscleComfort] = useState<MuscleComfort>('comfortable');
  const [notes, setNotes] = useState('');

  // Relaxation timer state
  const [activeRelax, setActiveRelax] = useState<RelaxationPreset | null>(null);
  const [secLeft, setSecLeft] = useState(0);
  const [running, setRunning] = useState(false);

  const persist = (next: RecoveryStore) => {
    setStore(next);
    saveRecoveryStore(uid, next);
  };

  useEffect(() => {
    if (!running || !activeRelax) return;
    const id = window.setInterval(() => {
      setSecLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          showToast(`Completed ${activeRelax.title}`, 'success');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, activeRelax, showToast]);

  const handleCheckIn = (e: React.FormEvent) => {
    e.preventDefault();
    const next: RecoveryStore = {
      ...store,
      checkIns: [
        {
          id: `rc_${Date.now()}`,
          dateKey: todayKey,
          energy,
          feelingRested: energy !== 'low',
          muscleComfort,
          notes: notes.trim(),
          createdAt: new Date().toISOString(),
        },
        ...store.checkIns,
      ].slice(0, 120),
    };
    persist(next);
    setNotes('');
    showToast('Personal recovery check-in saved', 'success');
  };

  return (
    <div className="space-y-4">
      <ThemeCard className="p-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-rose-500/15 text-rose-700 dark:text-rose-300">
            <Heart className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Recovery &amp; Relaxation Center
            </h3>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Intentional rest days never penalize your streaks. Check-ins are personal notes, not medical assessments.
            </p>
          </div>
        </div>
      </ThemeCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Planned Rest-Day Planner */}
        <ThemeCard className="p-4 space-y-3">
          <h4 className="text-xs font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
            <Calendar className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
            Rest-Day Planner (Zero Penalty)
          </h4>
          <div className="flex gap-2">
            <ThemeInput
              type="date"
              value={restDate}
              onChange={(e) => setRestDate(e.target.value)}
              className="flex-1"
            />
            <ThemeButton
              variant="secondary"
              size="sm"
              onClick={() => {
                const next = togglePlannedRestDay(store, restDate);
                persist(next);
                showToast(`Updated rest day for ${restDate}`, 'success');
              }}
            >
              Toggle Rest Day
            </ThemeButton>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {store.restDays.length === 0 ? (
              <span className="text-[11px] text-[var(--ff-text-muted)]">No rest days planned yet.</span>
            ) : (
              store.restDays.slice(0, 10).map((r) => (
                <ThemeBadge key={r.dateKey} tone="success">
                  {r.dateKey}
                </ThemeBadge>
              ))
            )}
          </div>
        </ThemeCard>

        {/* Personal Check-in */}
        <ThemeCard className="p-4 space-y-3">
          <h4 className="text-xs font-bold text-[var(--ff-text-primary)]">
            Optional Recovery Check-In
          </h4>
          <form onSubmit={handleCheckIn} className="space-y-2.5 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <select
                value={energy}
                onChange={(e) => setEnergy(e.target.value as EnergyFeeling)}
                className="h-9 rounded-lg px-2.5 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                aria-label="Energy feeling"
              >
                <option value="low">Energy: Low / Tired</option>
                <option value="steady">Energy: Steady</option>
                <option value="high">Energy: High / Fresh</option>
              </select>
              <select
                value={muscleComfort}
                onChange={(e) => setMuscleComfort(e.target.value as MuscleComfort)}
                className="h-9 rounded-lg px-2.5 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                aria-label="Muscle comfort"
              >
                <option value="sore">Muscles: Sore</option>
                <option value="mild">Muscles: Mild tightness</option>
                <option value="comfortable">Muscles: Comfortable</option>
              </select>
            </div>
            <div className="flex gap-2">
              <ThemeInput
                placeholder="Personal recovery note (optional)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="flex-1"
              />
              <ThemeButton type="submit" variant="primary" size="sm">
                Save
              </ThemeButton>
            </div>
          </form>
        </ThemeCard>
      </div>

      {/* Relaxation Studio */}
      <ThemeCard className="p-4 space-y-3">
        <h4 className="text-xs font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
          <RotateCcw className="w-4 h-4 text-sky-700 dark:text-sky-300" />
          Relaxation &amp; Breathing Studio
        </h4>
        {activeRelax && (
          <div className="p-4 rounded-xl bg-sky-500/10 border border-sky-500/35 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-sky-700 dark:text-sky-300">{activeRelax.title}</div>
              <div className="text-[11px] text-[var(--ff-text-secondary)]">{activeRelax.pattern}</div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-2xl font-mono font-bold text-sky-700 dark:text-sky-300">{secLeft}s</span>
              <ThemeButton variant="primary" size="sm" onClick={() => setRunning((v) => !v)}>
                {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </ThemeButton>
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {RELAXATION_PRESETS.map((p) => (
            <div
              key={p.id}
              className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/35 space-y-2"
            >
              <div className="text-xs font-bold text-[var(--ff-text-primary)]">{p.title}</div>
              <p className="text-[11px] text-[var(--ff-text-muted)]">{p.pattern}</p>
              <ThemeButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setActiveRelax(p);
                  setSecLeft(p.durationSec);
                  setRunning(true);
                }}
              >
                <Play className="w-3 h-3" /> Start ({Math.round(p.durationSec / 60)}m)
              </ThemeButton>
            </div>
          ))}
        </div>
      </ThemeCard>
    </div>
  );
};
