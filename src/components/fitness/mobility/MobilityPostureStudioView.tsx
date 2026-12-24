import React, { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Pause, Play, RotateCcw, Wind } from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import { getTodayKey } from '../../../lib/homeWorkoutEngine.ts';
import {
  ERGONOMIC_GUIDES,
  MOBILITY_CATEGORIES,
  MOBILITY_TEMPLATES,
  loadMobilityStore,
  saveMobilityStore,
  type MobilityCategory,
  type MobilitySessionTemplate,
  type MobilityStore,
} from '../../../lib/fitness/mobilityEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../../ui/ThemePrimitives.tsx';

interface MobilityPostureStudioViewProps {
  uid: string;
}

export const MobilityPostureStudioView: React.FC<MobilityPostureStudioViewProps> = ({ uid }) => {
  const { showToast } = useApp();
  const [store, setStore] = useState<MobilityStore>(() => loadMobilityStore(uid));
  const [category, setCategory] = useState<MobilityCategory | 'all'>('all');
  const [activeTpl, setActiveTpl] = useState<MobilitySessionTemplate | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [secLeft, setSecLeft] = useState(0);
  const [running, setRunning] = useState(false);

  const persist = (next: MobilityStore) => {
    setStore(next);
    saveMobilityStore(uid, next);
  };

  useEffect(() => {
    if (!running || !activeTpl) return;
    const id = window.setInterval(() => {
      setSecLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, activeTpl]);

  useEffect(() => {
    if (!running || !activeTpl || secLeft > 0) return;
    if (stepIdx + 1 < activeTpl.steps.length) {
      const nextIdx = stepIdx + 1;
      setStepIdx(nextIdx);
      setSecLeft(activeTpl.steps[nextIdx].durationSec);
    } else {
      setRunning(false);
      const totalSec = activeTpl.steps.reduce((s, x) => s + x.durationSec, 0);
      const next: MobilityStore = {
        ...store,
        history: [
          {
            id: `mob_${Date.now()}`,
            templateId: activeTpl.id,
            category: activeTpl.category,
            title: activeTpl.title,
            durationSec: totalSec,
            notes: '',
            dateKey: getTodayKey(),
            completedAt: new Date().toISOString(),
          },
          ...store.history,
        ].slice(0, 120),
      };
      persist(next);
      showToast(`Completed ${activeTpl.title}!`, 'success');
      setActiveTpl(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secLeft, running, activeTpl, stepIdx]);

  const startSession = (tpl: MobilitySessionTemplate) => {
    setActiveTpl(tpl);
    setStepIdx(0);
    setSecLeft(tpl.steps[0].durationSec);
    setRunning(true);
  };

  const visibleTemplates =
    category === 'all'
      ? MOBILITY_TEMPLATES
      : MOBILITY_TEMPLATES.filter((t) => t.category === category);

  return (
    <div className="space-y-4">
      {/* Active Guided Mobility Player */}
      {activeTpl && (
        <ThemeCard className="p-5 border border-sky-500/45 bg-sky-500/10 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-bold uppercase text-sky-700 dark:text-sky-300">{activeTpl.title}</span>
              <h4 className="text-base font-extrabold text-[var(--ff-text-primary)]">
                {activeTpl.steps[stepIdx]?.name}
              </h4>
            </div>
            <span className="text-3xl font-mono font-bold text-sky-700 dark:text-sky-300">{secLeft}s</span>
          </div>
          <p className="text-xs text-[var(--ff-text-secondary)]">{activeTpl.steps[stepIdx]?.cue}</p>
          <div className="flex items-center gap-2">
            <ThemeButton variant="primary" size="sm" onClick={() => setRunning((v) => !v)}>
              {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{running ? 'Pause' : 'Resume'}</span>
            </ThemeButton>
            <ThemeButton
              variant="secondary"
              size="sm"
              onClick={() => {
                setRunning(false);
                setActiveTpl(null);
              }}
            >
              Exit
            </ThemeButton>
          </div>
        </ThemeCard>
      )}

      {/* Category filter + sessions */}
      <ThemeCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-sky-500/15 text-sky-700 dark:text-sky-300">
              <Wind className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Mobility &amp; Posture Studio
              </h3>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Gentle desk breaks, joint mobility &amp; non-medical ergonomic reminders.
              </p>
            </div>
          </div>
          <ThemeBadge tone="info">{store.history.length} sessions completed</ThemeBadge>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setCategory('all')}
            className={`px-3 py-1 rounded-full text-xs font-semibold border ${
              category === 'all'
                ? 'bg-[var(--ff-accent)] text-white border-transparent'
                : 'text-[var(--ff-text-secondary)] border-[var(--ff-border-color)]'
            }`}
          >
            All
          </button>
          {MOBILITY_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                category === c.id
                  ? 'bg-[var(--ff-accent)] text-white border-transparent'
                  : 'text-[var(--ff-text-secondary)] border-[var(--ff-border-color)]'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {visibleTemplates.map((tpl) => {
            const totalMin = Math.ceil(tpl.steps.reduce((s, x) => s + x.durationSec, 0) / 60);
            return (
              <div
                key={tpl.id}
                className="p-4 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/35 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--ff-text-primary)]">{tpl.title}</span>
                    <span className="font-mono text-[10px] text-sky-700 dark:text-sky-300">{totalMin} min</span>
                  </div>
                  <p className="text-[11px] text-[var(--ff-text-muted)]">{tpl.description}</p>
                </div>
                <ThemeButton variant="secondary" size="sm" onClick={() => startSession(tpl)}>
                  <Play className="w-3.5 h-3.5" />
                  <span>Start ({tpl.steps.length} moves)</span>
                </ThemeButton>
              </div>
            );
          })}
        </div>
      </ThemeCard>

      {/* Desk Break Reminders & Ergonomics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ThemeCard className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-xs font-bold text-[var(--ff-text-primary)]">
              <Bell className="w-4 h-4 text-amber-700 dark:text-amber-300" />
              Desk-Break Reminder Preferences
            </span>
            <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={store.settings.enabled}
                onChange={(e) =>
                  persist({
                    ...store,
                    settings: { ...store.settings, enabled: e.target.checked },
                  })
                }
              />
              Enabled
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <label className="space-y-1 text-[var(--ff-text-muted)]">
              <span>Interval (min)</span>
              <input
                type="number"
                min={20}
                max={120}
                value={store.settings.intervalMinutes}
                onChange={(e) =>
                  persist({
                    ...store,
                    settings: { ...store.settings, intervalMinutes: Number(e.target.value) || 50 },
                  })
                }
                className="w-full h-9 rounded-lg px-2.5 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)] font-mono"
              />
            </label>
            <label className="inline-flex items-center gap-2 mt-5 text-[var(--ff-text-secondary)]">
              <input
                type="checkbox"
                checked={store.settings.pauseDuringFocus}
                onChange={(e) =>
                  persist({
                    ...store,
                    settings: { ...store.settings, pauseDuringFocus: e.target.checked },
                  })
                }
              />
              Pause during Focus / Exams
            </label>
          </div>
          <p className="text-[11px] text-[var(--ff-text-muted)]">
            Quiet hours: {store.settings.quietStartHour}:00 – {store.settings.quietEndHour}:00.
          </p>
        </ThemeCard>

        <ThemeCard className="p-4 space-y-2.5">
          <h4 className="text-xs font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
            Workstation Ergonomic Awareness
          </h4>
          <ul className="space-y-1.5 text-[11px] text-[var(--ff-text-secondary)]">
            {ERGONOMIC_GUIDES.map((g) => (
              <li key={g.title}>
                <strong className="text-[var(--ff-text-primary)]">{g.title}:</strong> {g.detail}
              </li>
            ))}
          </ul>
        </ThemeCard>
      </div>

      {store.history.length > 0 && (
        <ThemeCard className="p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[var(--ff-text-primary)]">
            <CheckCircle2 className="w-4 h-4 text-sky-700 dark:text-sky-300" />
            <span>Recent Mobility Sessions</span>
          </div>
          <div className="divide-y divide-[var(--ff-border-color)]/50 text-xs">
            {store.history.slice(0, 6).map((h) => (
              <div key={h.id} className="py-1.5 flex items-center justify-between gap-2">
                <span>{h.title}</span>
                <span className="font-mono text-[11px] text-[var(--ff-text-muted)]">
                  {h.dateKey} · {Math.ceil(h.durationSec / 60)}m
                </span>
              </div>
            ))}
          </div>
        </ThemeCard>
      )}
    </div>
  );
};
