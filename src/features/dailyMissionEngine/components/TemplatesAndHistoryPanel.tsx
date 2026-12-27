import React, { useState } from 'react';
import {
  History,
  Layers,
  Plus,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  CategorySyncState,
  FailedCompletionRecord,
  MissionAuditEntry,
  MissionTemplate,
} from '../types/addendum.types.ts';
import type { MissionCategoryId } from '../types/mission.types.ts';
import { MISSION_CATEGORY_ORDER } from '../types/mission.types.ts';
import type { UserObjectiveSchedule } from '../types/missionSource.types.ts';
import { STARTER_MISSION_TEMPLATES } from '../engine/missionTemplates.ts';

const SYNC_TONE: Record<CategorySyncState['status'], string> = {
  live: 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200',
  cached: 'border-sky-400/35 bg-sky-500/12 text-sky-200',
  stale: 'border-amber-400/35 bg-amber-500/12 text-amber-200',
  offline: 'border-amber-400/45 bg-amber-500/15 text-amber-100',
  failed: 'border-rose-400/40 bg-rose-500/15 text-rose-200',
  loading: 'border-slate-500/35 bg-slate-800/70 text-slate-300',
};

export const TemplatesAndHistoryPanel: React.FC<{
  templates: readonly MissionTemplate[];
  auditLog: readonly MissionAuditEntry[];
  categorySync: Record<MissionCategoryId, CategorySyncState>;
  failedActions: readonly FailedCompletionRecord[];
  isOffline: boolean;
  onCreateTemplate: (input: Omit<MissionTemplate, 'id' | 'userId' | 'createdAt' | 'updatedAt'>) => void;
  onDeleteTemplate: (id: string) => void;
  onApplyTemplate: (template: MissionTemplate) => void;
  onRetrySync: () => void;
}> = ({
  templates,
  auditLog,
  categorySync,
  failedActions,
  isOffline,
  onCreateTemplate,
  onDeleteTemplate,
  onApplyTemplate,
  onRetrySync,
}) => {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<MissionTemplate['category']>('study');
  const [schedule, setSchedule] = useState<UserObjectiveSchedule>('daily');
  const [minutes, setMinutes] = useState('30');
  const [target, setTarget] = useState('');
  const [unit, setUnit] = useState('min');
  const [stepsText, setStepsText] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setFormError(null);
      onCreateTemplate({
        title,
        description: '',
        category,
        schedule,
        estimatedMinutes: Number(minutes) || 30,
        priority: category === 'maintenance' ? 'P7' : category === 'health' ? 'P4' : 'P2',
        objectiveStructure: stepsText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        targetProgress: target ? Number(target) : undefined,
        progressUnit: target ? unit.trim() || 'min' : undefined,
      });
      setTitle('');
      setStepsText('');
      setTarget('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save template.');
    }
  };

  return (
    <div className="space-y-4">
      {/* SYNC RELIABILITY & CATEGORY HEALTH */}
      <section className="rounded-2xl border border-sky-300/16 bg-[#071022]/90 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {isOffline ? (
              <WifiOff className="h-4 w-4 text-amber-300" aria-hidden="true" />
            ) : (
              <Wifi className="h-4 w-4 text-emerald-300" aria-hidden="true" />
            )}
            <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-cyan-200">
              Source Synchronization Health
            </h2>
          </div>
          <button
            type="button"
            onClick={onRetrySync}
            className="cursor-pointer inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-cyan-300/35 bg-cyan-500/12 px-3 py-1 font-mono text-[10px] font-bold uppercase text-cyan-100 hover:bg-cyan-400 hover:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            Retry Sync
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
          {MISSION_CATEGORY_ORDER.map((cat) => {
            const st = categorySync[cat];
            return (
              <div key={cat} className="rounded-xl border border-white/10 bg-slate-950/60 p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-white">{st.label}</span>
                  <span className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${SYNC_TONE[st.status]}`}>
                    {st.status}
                  </span>
                </div>
                <div className="font-mono text-[10px] text-slate-400">
                  Last sync:{' '}
                  {st.lastSyncedAt
                    ? new Date(st.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    : '—'}
                  {st.failedActionsCount > 0 ? ` · ${st.failedActionsCount} failed action(s)` : ''}
                </div>
                {st.errorMessage && (
                  <p className="text-[10px] text-rose-300 break-words">{st.errorMessage}</p>
                )}
              </div>
            );
          })}
        </div>

        {failedActions.length > 0 && (
          <div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 space-y-1 text-xs">
            <div className="font-mono text-[10px] font-bold uppercase text-rose-200">
              Pending Failed Completion Attempts ({failedActions.length})
            </div>
            {failedActions.slice(0, 5).map((f) => (
              <div key={f.missionId} className="text-[11px] text-rose-100">
                <span className="font-bold">{f.title}</span> — {f.error} (attempts: {f.attempts})
              </div>
            ))}
          </div>
        )}
      </section>

      {/* REUSABLE MISSION TEMPLATES */}
      <section className="rounded-2xl border border-sky-300/16 bg-[#071022]/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-indigo-300" aria-hidden="true" />
            <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-indigo-200">
              Reusable Mission Templates
            </h2>
          </div>
          <span className="font-mono text-[10px] text-slate-400">
            Saving a template never creates duplicate tasks
          </span>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <input
            type="text"
            required
            aria-label="Template title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Template name (e.g. Evening Review)"
            className="sm:col-span-2 rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white placeholder:text-slate-500"
          />
          <select
            aria-label="Template category"
            value={category}
            onChange={(e) => setCategory(e.target.value as MissionTemplate['category'])}
            className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white"
          >
            <option value="study">Study Routine</option>
            <option value="health">Workout / Wellness</option>
            <option value="maintenance">Maintenance</option>
            <option value="tasks">Project Review</option>
            <option value="habits">Habit Blueprint</option>
          </select>
          <select
            aria-label="Template schedule"
            value={schedule}
            onChange={(e) => setSchedule(e.target.value as UserObjectiveSchedule)}
            className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white"
          >
            <option value="daily">Daily</option>
            <option value="weekdays">Weekdays</option>
            <option value="weekends">Weekends</option>
            <option value="weekly">Weekly</option>
            <option value="once">One-Time</option>
          </select>
          <input
            type="number"
            min={1}
            max={480}
            aria-label="Estimated minutes"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            placeholder="Minutes"
            className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white"
          />
          <input
            type="number"
            min={1}
            max={10000}
            aria-label="Optional target progress"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="Optional target (e.g. 20)"
            className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white placeholder:text-slate-500"
          />
          <input
            type="text"
            aria-label="Progress unit"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            placeholder="Unit (min / pages)"
            className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white placeholder:text-slate-500"
          />
          <button
            type="submit"
            className="cursor-pointer inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-indigo-400 px-3 py-2 font-mono text-[11px] font-bold uppercase text-slate-950 hover:bg-indigo-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Save Template
          </button>
          <textarea
            rows={2}
            aria-label="Template objective steps"
            value={stepsText}
            onChange={(e) => setStepsText(e.target.value)}
            placeholder="Optional checklist steps (one per line)"
            className="sm:col-span-2 lg:col-span-4 rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white placeholder:text-slate-500"
          />
          {formError && <p role="alert" className="sm:col-span-2 text-rose-300">{formError}</p>}
        </form>

        {/* Saved Templates */}
        {templates.length > 0 && (
          <div className="space-y-2">
            <div className="font-mono text-[10px] font-bold uppercase text-slate-400">Your Templates</div>
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/60 p-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-white">{tpl.title}</div>
                  <div className="font-mono text-[10px] text-slate-400">
                    {tpl.category} · {tpl.schedule} · {tpl.estimatedMinutes}m · {tpl.priority}
                    {tpl.targetProgress ? ` · target ${tpl.targetProgress} ${tpl.progressUnit || 'units'}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onApplyTemplate(tpl)}
                    className="cursor-pointer min-h-[34px] rounded-lg border border-emerald-400/35 bg-emerald-500/14 px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-emerald-100 hover:bg-emerald-500/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
                  >
                    Apply Goal
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteTemplate(tpl.id)}
                    aria-label={`Delete template ${tpl.title}`}
                    className="cursor-pointer grid h-[34px] w-[34px] place-items-center rounded-lg border border-white/12 text-slate-400 hover:border-rose-400/45 hover:text-rose-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Starter Blueprints (never auto-created) */}
        <div className="space-y-2 border-t border-white/8 pt-3">
          <div className="font-mono text-[10px] font-bold uppercase text-slate-400">
            Starter Blueprints (Click to Save — Nothing Auto-Added)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {STARTER_MISSION_TEMPLATES.map((bp) => (
              <div key={bp.title} className="rounded-xl border border-white/8 bg-slate-950/50 p-3 space-y-1.5 text-xs">
                <div className="font-bold text-white">{bp.title}</div>
                <p className="text-[11px] text-slate-400">{bp.description}</p>
                <div className="flex items-center justify-between pt-1">
                  <span className="font-mono text-[10px] text-slate-500">
                    {bp.schedule} · {bp.estimatedMinutes}m
                  </span>
                  <button
                    type="button"
                    onClick={() => onCreateTemplate(bp)}
                    className="cursor-pointer rounded border border-indigo-400/35 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-indigo-200 hover:bg-indigo-500/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
                  >
                    Save
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* COMPACT MISSION HISTORY & AUDIT TRAIL */}
      <section className="rounded-2xl border border-sky-300/16 bg-[#071022]/90 p-5 space-y-3">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-cyan-300" aria-hidden="true" />
          <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-cyan-200">
            Mission History &amp; Audit Trail ({auditLog.length})
          </h2>
        </div>

        {auditLog.length === 0 ? (
          <p className="text-xs text-slate-400">Lifecycle events will be recorded here automatically.</p>
        ) : (
          <ul className="max-h-72 overflow-y-auto space-y-1.5 pr-1 text-xs">
            {auditLog.slice(0, 60).map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/8 bg-slate-950/60 px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <span className="font-mono text-[10px] font-bold uppercase text-cyan-300">
                    {entry.eventType.replace(/_/g, ' ')}
                  </span>
                  <p className="text-[11px] text-slate-200 break-words">{entry.note}</p>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-slate-500 tabular-nums">
                  {new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
