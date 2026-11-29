import React, { useEffect, useState } from 'react';
import { Layers, Pause, Play, Plus, RotateCcw, SkipForward, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { playAlertTone } from '../../lib/sound.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

export interface RoutineStage {
  id: string;
  label: string;
  minutes: number;
  kind: 'focus' | 'break';
}

export interface MultiStageRoutine {
  id: string;
  name: string;
  stages: RoutineStage[];
}

const DEFAULT_ROUTINES: MultiStageRoutine[] = [
  {
    id: 'mr_deep_study',
    name: 'Theory + Practice + Stretch',
    stages: [
      { id: 's1', label: 'Theory Deep Dive', minutes: 45, kind: 'focus' },
      { id: 's2', label: 'Water & Stretch', minutes: 5, kind: 'break' },
      { id: 's3', label: 'Problem Practice', minutes: 40, kind: 'focus' },
      { id: 's4', label: 'Recharge Break', minutes: 15, kind: 'break' },
    ],
  },
];

export const MultiStageRoutineCard: React.FC = () => {
  const { user, firebaseUser, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const storageKey = `ff_multistage_routines_v1_${uid}`;

  const [routines, setRoutines] = useState<MultiStageRoutine[]>(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : null;
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_ROUTINES;
    } catch {
      return DEFAULT_ROUTINES;
    }
  });
  const [selectedId, setSelectedId] = useState<string>(routines[0]?.id || DEFAULT_ROUTINES[0].id);
  const [stageIdx, setStageIdx] = useState(0);
  const [secLeft, setSecLeft] = useState((routines[0]?.stages[0]?.minutes || 45) * 60);
  const [running, setRunning] = useState(false);

  // Builder form
  const [newName, setNewName] = useState('');
  const [newStagesText, setNewStagesText] = useState('45m Theory, 5m Stretch, 40m Practice');

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(routines));
    } catch {
      // ignore
    }
  }, [storageKey, routines]);

  const activeRoutine = routines.find((r) => r.id === selectedId) || routines[0];
  const currentStage = activeRoutine?.stages[stageIdx] || activeRoutine?.stages[0];

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  useEffect(() => {
    if (!running || secLeft > 0 || !activeRoutine) return;
    void playAlertTone('chime');
    const nextIdx = stageIdx + 1;
    if (nextIdx >= activeRoutine.stages.length) {
      setRunning(false);
      setStageIdx(0);
      setSecLeft((activeRoutine.stages[0]?.minutes || 25) * 60);
      showToast(`Routine "${activeRoutine.name}" complete!`, 'success');
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification('FocusFlow Multi-Stage Routine Complete', { body: activeRoutine.name });
      }
      return;
    }
    const nextStage = activeRoutine.stages[nextIdx];
    setStageIdx(nextIdx);
    setSecLeft(nextStage.minutes * 60);
    showToast(`Next stage: ${nextStage.label} (${nextStage.minutes}m)`, 'info');
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification(`Stage: ${nextStage.label}`, { body: `${nextStage.minutes} minutes` });
    }
  }, [running, secLeft, stageIdx, activeRoutine, showToast]);

  const selectRoutine = (r: MultiStageRoutine) => {
    setRunning(false);
    setSelectedId(r.id);
    setStageIdx(0);
    setSecLeft((r.stages[0]?.minutes || 25) * 60);
  };

  const handleCreateRoutine = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newStagesText.trim()) return;
    const parsedStages: RoutineStage[] = newStagesText
      .split(',')
      .map((chunk, idx) => {
        const m = chunk.trim().match(/^(\d+)\s*m?\s+(.+)$/i);
        const minutes = m ? Math.max(1, Math.min(180, Number(m[1]))) : 25;
        const label = m ? m[2].trim() : chunk.trim();
        const kind: 'focus' | 'break' = /break|rest|water|stretch/i.test(label) ? 'break' : 'focus';
        return { id: `st_${Date.now()}_${idx}`, label, minutes, kind };
      })
      .filter((s) => s.label.length > 0);

    if (parsedStages.length === 0) return;
    const created: MultiStageRoutine = {
      id: `mr_${Date.now()}`,
      name: newName.trim(),
      stages: parsedStages,
    };
    setRoutines((prev) => [created, ...prev]);
    selectRoutine(created);
    setNewName('');
    showToast(`Saved routine "${created.name}"`, 'success');
  };

  const mins = Math.floor(secLeft / 60);
  const secs = secLeft % 60;

  return (
    <ThemeCard className="mt-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-indigo-400" />
            Custom Multi-Stage Focus Routines
          </h3>
          <p className="text-xs text-[var(--ff-text-muted)]">
            Chain custom work &amp; stretch blocks (e.g., 45m Theory → 5m Stretch → 40m Practice) with auto-advance
          </p>
        </div>
        {currentStage && (
          <ThemeBadge tone={currentStage.kind === 'focus' ? 'accent' : 'success'}>
            Stage {stageIdx + 1}/{activeRoutine.stages.length}: {currentStage.label}
          </ThemeBadge>
        )}
      </div>

      {/* Routine Chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        {routines.map((r) => (
          <div key={r.id} className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => selectRoutine(r)}
              className={`px-2.5 py-1 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                r.id === activeRoutine?.id
                  ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)] text-[var(--ff-accent-text)]'
                  : 'bg-[var(--ff-surface-subtle)] border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]'
              }`}
            >
              {r.name}
            </button>
            {routines.length > 1 && (
              <button
                type="button"
                onClick={() => setRoutines((prev) => prev.filter((x) => x.id !== r.id))}
                className="p-1 text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)]"
                aria-label={`Delete ${r.name}`}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Active Stage Runner */}
      {activeRoutine && (
        <div className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="font-mono tabular-nums text-2xl font-black text-[var(--ff-text-primary)]">
              {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
            </div>
            <div className="flex flex-wrap gap-1">
              {activeRoutine.stages.map((st, idx) => (
                <span
                  key={st.id}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border ${
                    idx === stageIdx
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                      : idx < stageIdx
                        ? 'opacity-50 bg-[var(--ff-surface-elevated)] border-[var(--ff-border-color)]'
                        : 'bg-[var(--ff-surface-elevated)] border-[var(--ff-border-color)] text-[var(--ff-text-muted)]'
                  }`}
                >
                  {st.minutes}m {st.label}
                </span>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <ThemeButton variant="primary" size="xs" onClick={() => setRunning((prev) => !prev)}>
              {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {running ? 'Pause' : 'Start Chain'}
            </ThemeButton>
            <ThemeButton
              variant="secondary"
              size="xs"
              onClick={() => {
                const next = stageIdx + 1;
                if (next < activeRoutine.stages.length) {
                  setStageIdx(next);
                  setSecLeft(activeRoutine.stages[next].minutes * 60);
                } else {
                  setRunning(false);
                  setStageIdx(0);
                  setSecLeft((activeRoutine.stages[0]?.minutes || 25) * 60);
                }
              }}
              title="Skip to next stage"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </ThemeButton>
            <ThemeButton
              variant="secondary"
              size="xs"
              onClick={() => {
                setRunning(false);
                setStageIdx(0);
                setSecLeft((activeRoutine.stages[0]?.minutes || 25) * 60);
              }}
              title="Reset routine"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </ThemeButton>
          </div>
        </div>
      )}

      {/* Quick Builder */}
      <form onSubmit={handleCreateRoutine} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
        <ThemeInput
          placeholder="Routine name"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          className="text-xs"
        />
        <ThemeInput
          placeholder="e.g., 45m Theory, 5m Stretch, 40m Practice"
          value={newStagesText}
          onChange={(e) => setNewStagesText(e.target.value)}
          className="text-xs sm:col-span-2"
        />
        <ThemeButton type="submit" variant="secondary" size="sm" className="justify-center">
          <Plus className="w-3.5 h-3.5" /> Save Chain
        </ThemeButton>
      </form>
    </ThemeCard>
  );
};

