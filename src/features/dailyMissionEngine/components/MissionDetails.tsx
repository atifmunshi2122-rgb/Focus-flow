import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Clock,
  EyeOff,
  Pin,
  Play,
  SkipForward,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { RevisionDifficulty } from '../../../types/study.ts';
import {
  MISSION_CATEGORY_META,
  type DailyMission,
  type MissionPriorityTier,
} from '../types/mission.types.ts';
import type { MissionAuditEventType, MissionUserOverride } from '../types/addendum.types.ts';

function addOneDay(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(Date.UTC(y, m - 1, d + 1, 12, 0, 0)).toISOString().slice(0, 10);
}

const PRIORITY_TIERS: MissionPriorityTier[] = ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'];

export const MissionDetails: React.FC<{
  mission: DailyMission | null;
  todayStr: string;
  busy?: boolean;
  onClose: () => void;
  onComplete: (mission: DailyMission, opts?: { difficulty?: RevisionDifficulty }) => void;
  onUpdatePartialProgress?: (mission: DailyMission, value: number) => void;
  onApplyOverride?: (
    mission: DailyMission,
    patch: Partial<Omit<MissionUserOverride, 'missionId' | 'updatedAt'>>,
    auditHint?: { eventType: MissionAuditEventType; note: string }
  ) => void;
  onResetOverride?: (missionId: string) => void;
  onReschedule?: (mission: DailyMission, targetDate: string) => void;
  onStartFocus: (mission: DailyMission) => void;
  onOpenSource: (mission: DailyMission) => void;
}> = ({
  mission,
  todayStr,
  busy = false,
  onClose,
  onComplete,
  onUpdatePartialProgress,
  onApplyOverride,
  onResetOverride,
  onReschedule,
  onStartFocus,
  onOpenSource,
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [partialValue, setPartialValue] = useState<string>('0');
  const [durationDraft, setDurationDraft] = useState<string>('');
  const [rescheduleDate, setRescheduleDate] = useState<string>(() => addOneDay(todayStr));

  useEffect(() => {
    if (!mission) return;
    setPartialValue(String(mission.progress.current));
    setDurationDraft(mission.estimatedMinutes ? String(mission.estimatedMinutes) : '');
    setRescheduleDate(addOneDay(todayStr));
  }, [mission?.missionId, mission?.progress.current, mission?.estimatedMinutes, todayStr]);

  // Accessible dialog focus trap + Escape handling + focus restoration
  useEffect(() => {
    if (!mission) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const container = dialogRef.current;
    const getFocusable = () =>
      container
        ? Array.from(
            container.querySelectorAll<HTMLElement>(
              'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
            )
          )
        : [];

    const first = getFocusable()[0];
    if (first) first.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab') {
        const items = getFocusable();
        if (items.length === 0) return;
        const firstEl = items[0];
        const lastEl = items[items.length - 1];
        if (e.shiftKey && document.activeElement === firstEl) {
          e.preventDefault();
          lastEl.focus();
        } else if (!e.shiftKey && document.activeElement === lastEl) {
          e.preventDefault();
          firstEl.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus();
      }
    };
  }, [mission, onClose]);

  if (!mission) return null;
  const meta = MISSION_CATEGORY_META[mission.category];
  const isRevision = mission.sourceType === 'study_revision' && mission.status !== 'completed';
  const canPartialTrack =
    mission.status !== 'completed' &&
    mission.progress.target > 1 &&
    (mission.sourceType === 'study_goal' ||
      mission.sourceType === 'health_objective' ||
      mission.sourceType === 'maintenance_objective') &&
    Boolean(onUpdatePartialProgress);
  const canRescheduleSource =
    mission.status !== 'completed' &&
    (mission.sourceType === 'task' ||
      mission.sourceType === 'study_plan_task' ||
      mission.sourceType === 'health_objective' ||
      mission.sourceType === 'maintenance_objective') &&
    Boolean(onReschedule);
  const tomorrow = addOneDay(todayStr);

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center overflow-y-auto bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mission-details-title"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="my-auto w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-cyan-300/25 bg-[#071022] p-5 text-slate-100 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider">
              <span style={{ color: meta.accentHex }}>{meta.label}</span>
              <span className="text-slate-600">•</span>
              <span className="text-slate-300">
                {mission.priority}
                {mission.userPriorityOverride ? ` (auto: ${mission.originalPriority})` : ''}
              </span>
              <span className="text-slate-600">•</span>
              <span className="text-slate-400">{mission.sourceType}</span>
            </div>
            <h3 id="mission-details-title" className="text-base font-extrabold text-white break-words">
              {mission.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close mission details"
            className="cursor-pointer grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-white/15 bg-slate-900/70 text-slate-300 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed">
          {mission.description || 'Connected live objective from its source module.'}
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono text-[11px]">
          <div className="rounded-lg border border-white/8 bg-slate-950/60 p-2.5">
            <div className="text-[9px] uppercase text-slate-500">Status</div>
            <div className="mt-0.5 font-bold capitalize text-slate-100">{mission.status.replace('_', ' ')}</div>
          </div>
          <div className="rounded-lg border border-white/8 bg-slate-950/60 p-2.5">
            <div className="text-[9px] uppercase text-slate-500">Due Date</div>
            <div className="mt-0.5 inline-flex items-center gap-1 font-bold text-slate-100">
              <Clock className="h-3 w-3 text-cyan-300" aria-hidden="true" />
              {mission.dueDate || 'Flexible'}
            </div>
          </div>
          <div className="rounded-lg border border-white/8 bg-slate-950/60 p-2.5">
            <div className="text-[9px] uppercase text-slate-500">Progress</div>
            <div className="mt-0.5 font-bold text-cyan-200 tabular-nums">
              {mission.progress.current}/{mission.progress.target}
              {mission.progress.unit ? ` ${mission.progress.unit}` : ''} ({mission.progress.percent}%)
            </div>
          </div>
        </div>

        {/* MISSION EXPLAINABILITY */}
        {mission.explainability && (
          <div className="rounded-xl border border-indigo-400/20 bg-indigo-500/8 p-3 text-xs space-y-1">
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-indigo-200">
              Why This Mission? — {mission.explainability.primaryReasonLabel}
            </div>
            <p className="font-mono text-[10px] text-slate-300">
              {mission.explainability.priorityFormula} · {mission.explainability.sourceSummary}
            </p>
            {mission.explainability.secondaryReasons.length > 0 && (
              <p className="text-[11px] text-slate-400">
                Also: {mission.explainability.secondaryReasons.join(' · ')}
              </p>
            )}
          </div>
        )}

        {/* PARTIAL COMPLETION TRACKER */}
        {canPartialTrack && (
          <div className="space-y-2 rounded-xl border border-cyan-400/25 bg-cyan-500/8 p-3.5">
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-cyan-200">
              Log Partial Progress (Preserved in Source Module)
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="number"
                min={0}
                max={mission.progress.target}
                aria-label="Completed progress value"
                value={partialValue}
                onChange={(e) => setPartialValue(e.target.value)}
                className="w-24 rounded-lg border border-white/15 bg-slate-950 px-2.5 py-1.5 text-white"
              />
              <span className="font-mono text-[11px] text-slate-300">
                / {mission.progress.target} {mission.progress.unit || 'units'}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => onUpdatePartialProgress?.(mission, Number(partialValue) || 0)}
                className="cursor-pointer ml-auto rounded-lg bg-cyan-400 px-3 py-1.5 font-mono text-[10px] font-bold uppercase text-slate-950 hover:bg-cyan-300 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                Save Progress
              </button>
            </div>
          </div>
        )}

        {/* USER CONTROL CENTER (DERIVED LAYER) */}
        {mission.status !== 'completed' && onApplyOverride && (
          <div className="space-y-2.5 rounded-xl border border-white/10 bg-slate-950/65 p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-slate-200">
                <SlidersHorizontal className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
                User Control Center
              </span>
              <button
                type="button"
                onClick={() => onResetOverride?.(mission.missionId)}
                className="cursor-pointer font-mono text-[10px] text-slate-400 underline hover:text-white"
              >
                Reset
              </button>
            </div>
            <p className="text-[10px] text-slate-400">
              Pin, display priority, duration, skip, postpone &amp; hide apply only to this daily mission view — original source records stay untouched.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400">Display Priority</span>
                <select
                  aria-label="Display priority override"
                  value={mission.userPriorityOverride ?? ''}
                  onChange={(e) =>
                    onApplyOverride(mission, {
                      displayPriority: (e.target.value || null) as MissionPriorityTier | null,
                    })
                  }
                  className="w-full rounded-lg border border-white/15 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="">Auto ({mission.originalPriority || mission.priority})</option>
                  {PRIORITY_TIERS.map((tier) => (
                    <option key={tier} value={tier}>
                      {tier}
                    </option>
                  ))}
                </select>
              </label>
              <div className="space-y-1">
                <span className="text-[10px] text-slate-400">Est. Duration (min)</span>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min={5}
                    max={480}
                    aria-label="Estimated duration override"
                    value={durationDraft}
                    onChange={(e) => setDurationDraft(e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = Number(durationDraft);
                      onApplyOverride(mission, {
                        estimatedMinutesOverride: Number.isFinite(val) && val > 0 ? val : null,
                      });
                    }}
                    className="cursor-pointer rounded-lg border border-white/15 px-2.5 font-mono text-[10px] uppercase text-slate-200 hover:border-cyan-300/40"
                  >
                    Set
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-1">
              <button
                type="button"
                onClick={() =>
                  onApplyOverride(mission, { pinned: !mission.isPinned })
                }
                className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-cyan-300/30 bg-cyan-500/10 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-cyan-100 hover:bg-cyan-500/20"
              >
                <Pin className="h-3 w-3" aria-hidden="true" />
                {mission.isPinned ? 'Unpin' : 'Pin'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onApplyOverride(
                    mission,
                    { postponedUntilDate: tomorrow },
                    { eventType: 'mission_postponed', note: `Postponed "${mission.title}" until ${tomorrow} (derived view only).` }
                  );
                  onClose();
                }}
                className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-amber-300/30 bg-amber-500/10 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-amber-100 hover:bg-amber-500/20"
              >
                <Calendar className="h-3 w-3" aria-hidden="true" />
                Postpone
              </button>
              <button
                type="button"
                onClick={() => {
                  onApplyOverride(
                    mission,
                    { skippedDate: todayStr },
                    { eventType: 'mission_skipped', note: `Skipped "${mission.title}" for ${todayStr} (source kept intact).` }
                  );
                  onClose();
                }}
                className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-white/15 bg-slate-900 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-slate-200 hover:border-white/30"
              >
                <SkipForward className="h-3 w-3" aria-hidden="true" />
                Skip Today
              </button>
              <button
                type="button"
                onClick={() => {
                  onApplyOverride(mission, { hiddenDate: todayStr });
                  onClose();
                }}
                className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-white/15 bg-slate-900 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-slate-300 hover:border-white/30"
              >
                <EyeOff className="h-3 w-3" aria-hidden="true" />
                Hide Today
              </button>
            </div>

            {canRescheduleSource && (
              <div className="flex flex-wrap items-center gap-2 border-t border-white/8 pt-2">
                <span className="text-[10px] text-slate-400">Reschedule source due date:</span>
                <input
                  type="date"
                  aria-label="New source due date"
                  value={rescheduleDate}
                  onChange={(e) => setRescheduleDate(e.target.value)}
                  className="rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-[11px] text-white"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    onReschedule?.(mission, rescheduleDate);
                    onClose();
                  }}
                  className="cursor-pointer rounded-lg border border-indigo-300/35 bg-indigo-500/15 px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-indigo-100 hover:bg-indigo-500/30"
                >
                  Apply Date
                </button>
              </div>
            )}
          </div>
        )}

        {isRevision ? (
          <div className="space-y-2 rounded-xl border border-indigo-400/25 bg-indigo-500/10 p-3.5">
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-indigo-200">
              Log Spaced-Repetition Recall
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(['hard', 'medium', 'easy'] as RevisionDifficulty[]).map((diff) => (
                <button
                  key={diff}
                  type="button"
                  disabled={busy}
                  onClick={() => onComplete(mission, { difficulty: diff })}
                  className="cursor-pointer min-h-[36px] rounded-lg border border-indigo-300/35 bg-slate-950/70 py-2 font-mono text-[11px] font-bold uppercase text-indigo-100 transition hover:bg-indigo-500 hover:text-white disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
                >
                  {diff}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {mission.status !== 'completed' && (
            <button
              type="button"
              onClick={() => onStartFocus(mission)}
              className="cursor-pointer inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-cyan-400 px-4 py-2 font-mono text-xs font-black uppercase tracking-wider text-slate-950 hover:bg-cyan-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
            >
              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              Start Focus
            </button>
          )}
          {mission.completionAction.canQuickComplete && !isRevision && mission.status !== 'completed' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onComplete(mission)}
              className="cursor-pointer inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-400/45 bg-emerald-500/18 px-4 py-2 font-mono text-xs font-bold uppercase tracking-wider text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              {mission.completionAction.label}
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenSource(mission)}
            className="cursor-pointer inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900 px-3.5 py-2 font-mono text-xs font-semibold text-slate-200 hover:border-cyan-300/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          >
            Open Source
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
