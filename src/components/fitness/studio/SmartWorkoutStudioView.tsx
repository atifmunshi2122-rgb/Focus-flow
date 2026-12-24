import React, { useMemo, useState } from 'react';
import { CheckCircle2, Clock, Play, Sparkles } from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import { getTodayKey, type HomeWorkoutRoutine } from '../../../lib/homeWorkoutEngine.ts';
import {
  EQUIPMENT_OPTIONS,
  STUDIO_ENVIRONMENTS,
  buildStudioRoutine,
  calculateRoutineDurationSec,
  filterStudioRoutines,
  inferRoutineEquipment,
  loadStudioStore,
  recordStudioSession,
  saveStudioStore,
  type EquipmentOption,
  type StudioStore,
  type WorkoutEnvironment,
} from '../../../lib/fitness/studioEngine.ts';
import { enqueueOfflineItem, loadFitnessOfflineStore, saveFitnessOfflineStore } from '../../../lib/fitness/fitnessOfflineEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../../ui/ThemePrimitives.tsx';

interface SmartWorkoutStudioViewProps {
  uid: string;
  allRoutines: HomeWorkoutRoutine[];
  onStartRoutine: (routine: HomeWorkoutRoutine) => void;
  onSessionLogged?: (routine: HomeWorkoutRoutine) => void;
}

export const SmartWorkoutStudioView: React.FC<SmartWorkoutStudioViewProps> = ({
  uid,
  allRoutines,
  onStartRoutine,
  onSessionLogged,
}) => {
  const { showToast } = useApp();
  const [store, setStore] = useState<StudioStore>(() => loadStudioStore(uid));
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [sessionNotes, setSessionNotes] = useState('');

  const updateConfig = (patch: Partial<StudioStore['config']>) => {
    setStore((prev) => {
      const next: StudioStore = { ...prev, config: { ...prev.config, ...patch } };
      saveStudioStore(uid, next);
      return next;
    });
  };

  const toggleEquipment = (eq: EquipmentOption) => {
    const curr = new Set(store.config.equipment);
    if (eq === 'none') {
      updateConfig({ equipment: ['none'] });
      return;
    }
    curr.delete('none');
    if (curr.has(eq)) curr.delete(eq);
    else curr.add(eq);
    updateConfig({ equipment: curr.size > 0 ? Array.from(curr) : ['none'] });
  };

  const compatibleRoutines = useMemo(
    () => filterStudioRoutines(allRoutines, store.config),
    [allRoutines, store.config]
  );

  const previewRoutine = useMemo(() => {
    const base = compatibleRoutines.find((r) => r.id === previewId) || compatibleRoutines[0] || null;
    if (!base) return null;
    return buildStudioRoutine(base, store.config.includeWarmup, store.config.includeCooldown);
  }, [compatibleRoutines, previewId, store.config.includeWarmup, store.config.includeCooldown]);

  const handleLaunch = (routine: HomeWorkoutRoutine) => {
    const idemKey = `studio_${uid}_${routine.id}_${getTodayKey()}_${Math.floor(Date.now() / 60000)}`;
    const recordRes = recordStudioSession(store, {
      id: `st_${Date.now()}`,
      idempotencyKey: idemKey,
      routineId: routine.id,
      routineTitle: routine.title,
      environment: store.config.environment,
      equipment: store.config.equipment,
      completedExercises: routine.steps.map((s) => s.name),
      skippedExercises: [],
      actualDurationSec: calculateRoutineDurationSec(routine.steps, false, false),
      status: 'completed',
      notes: sessionNotes.trim(),
      completedAt: new Date().toISOString(),
      dateKey: getTodayKey(),
    });
    if (recordRes.added) {
      setStore(recordRes.store);
      saveStudioStore(uid, recordRes.store);
      const off = loadFitnessOfflineStore(uid);
      const enq = enqueueOfflineItem(off, {
        id: `off_${Date.now()}`,
        idempotencyKey: idemKey,
        type: 'studio_session',
        label: routine.title,
        createdAt: new Date().toISOString(),
      });
      if (enq.added) saveFitnessOfflineStore(uid, enq.store);
      onSessionLogged?.(routine);
    }
    setSessionNotes('');
    onStartRoutine(routine);
    showToast(`Launching ${routine.title} in Guided Player`, 'success');
  };

  return (
    <div className="space-y-4">
      <ThemeCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Smart Workout Studio</h3>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Configure environment, available gear, and exact step-calculated duration.
              </p>
            </div>
          </div>
          <ThemeBadge tone="info">{compatibleRoutines.length} matching routines</ThemeBadge>
        </div>

        {/* Environment selector */}
        <div className="space-y-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--ff-text-muted)]">
            Environment
          </span>
          <div className="flex flex-wrap gap-2">
            {STUDIO_ENVIRONMENTS.map((env) => {
              const active = store.config.environment === env.id;
              return (
                <button
                  key={env.id}
                  type="button"
                  onClick={() => updateConfig({ environment: env.id as WorkoutEnvironment })}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                    active
                      ? 'bg-[var(--ff-accent)] text-white border-transparent'
                      : 'bg-[var(--ff-surface-muted)] text-[var(--ff-text-secondary)] border-[var(--ff-border-color)] hover:text-[var(--ff-text-primary)]'
                  }`}
                >
                  {env.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Equipment selector */}
        <div className="space-y-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--ff-text-muted)]">
            Available Equipment
          </span>
          <div className="flex flex-wrap gap-2">
            {EQUIPMENT_OPTIONS.map((eq) => {
              const active = store.config.equipment.includes(eq.id);
              return (
                <button
                  key={eq.id}
                  type="button"
                  onClick={() => toggleEquipment(eq.id)}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition ${
                    active
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/45'
                      : 'bg-transparent text-[var(--ff-text-muted)] border-[var(--ff-border-color)]'
                  }`}
                >
                  {eq.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Session controls */}
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label className="flex items-center gap-2 text-[var(--ff-text-secondary)]">
            <span>Max duration:</span>
            <select
              value={store.config.maxDurationMin}
              onChange={(e) => updateConfig({ maxDurationMin: Number(e.target.value) })}
              className="h-8 rounded-lg px-2 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)] font-mono"
            >
              {[10, 15, 20, 30, 45, 60].map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </select>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--ff-text-secondary)]">
            <input
              type="checkbox"
              checked={store.config.includeWarmup}
              onChange={(e) => updateConfig({ includeWarmup: e.target.checked })}
            />
            Include Warm-Up (+1m)
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--ff-text-secondary)]">
            <input
              type="checkbox"
              checked={store.config.includeCooldown}
              onChange={(e) => updateConfig({ includeCooldown: e.target.checked })}
            />
            Include Cool-Down (+1m)
          </label>
        </div>
      </ThemeCard>

      {/* Preview + List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 space-y-2.5">
          {compatibleRoutines.length === 0 ? (
            <ThemeCard className="p-6 text-center text-xs text-[var(--ff-text-muted)]">
              No routines match your current filters. Try increasing max duration or disabling warm-up/cool-down.
            </ThemeCard>
          ) : (
            compatibleRoutines.map((r) => {
              const sec = calculateRoutineDurationSec(r.steps, store.config.includeWarmup, store.config.includeCooldown);
              const eq = inferRoutineEquipment(r);
              const selected = previewRoutine?.id === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setPreviewId(r.id)}
                  className={`w-full text-left p-4 rounded-2xl border transition ${
                    selected
                      ? 'bg-emerald-500/10 border-emerald-500/45'
                      : 'bg-[var(--ff-surface-card)] border-[var(--ff-border-color)] hover:border-[var(--ff-accent)]/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[var(--ff-text-primary)]">{r.title}</span>
                    <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" /> {Math.ceil(sec / 60)}m
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--ff-text-muted)] mt-1">{r.tagline}</p>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    <ThemeBadge tone="neutral">{r.intensity}</ThemeBadge>
                    <ThemeBadge tone="info">{r.steps.length} moves</ThemeBadge>
                    <ThemeBadge tone="success">{eq.join(', ')}</ThemeBadge>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="lg:col-span-6">
          {previewRoutine && (
            <ThemeCard className="p-5 space-y-3 h-full flex flex-col justify-between">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-extrabold text-[var(--ff-text-primary)]">
                    Session Preview: {previewRoutine.title}
                  </h4>
                  <ThemeBadge tone="accent">{previewRoutine.durationMin} min exact</ThemeBadge>
                </div>
                <ol className="space-y-1.5 max-h-60 overflow-y-auto text-xs pr-1">
                  {previewRoutine.steps.map((st, idx) => (
                    <li
                      key={st.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--ff-surface-muted)]/60"
                    >
                      <span className="truncate font-medium">
                        {idx + 1}. {st.name}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--ff-text-muted)] shrink-0">
                        {st.workSec}s / {st.restSec}s
                      </span>
                    </li>
                  ))}
                </ol>
                <p className="text-[11px] text-[var(--ff-text-muted)]">
                  Safety note: Stop immediately if you feel sharp pain, dizziness, or unusual shortness of breath.
                </p>
              </div>
              <ThemeButton variant="primary" size="md" onClick={() => handleLaunch(previewRoutine)}>
                <Play className="w-4 h-4 fill-current" />
                <span>Start Studio Session</span>
              </ThemeButton>
            </ThemeCard>
          )}
        </div>
      </div>

      {/* Recent Studio History */}
      {store.history.length > 0 && (
        <ThemeCard className="p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[var(--ff-text-primary)]">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
            <span>Recent Studio Sessions ({store.history.length})</span>
          </div>
          <div className="divide-y divide-[var(--ff-border-color)]/50 text-xs">
            {store.history.slice(0, 5).map((h) => (
              <div key={h.id} className="py-2 flex items-center justify-between gap-2">
                <span className="truncate text-[var(--ff-text-secondary)]">
                  <strong>{h.routineTitle}</strong> · {h.environment.replace('_', ' ')}
                </span>
                <span className="font-mono text-[11px] text-[var(--ff-text-muted)] shrink-0">
                  {h.dateKey} · {Math.round(h.actualDurationSec / 60)}m
                </span>
              </div>
            ))}
          </div>
        </ThemeCard>
      )}
    </div>
  );
};
