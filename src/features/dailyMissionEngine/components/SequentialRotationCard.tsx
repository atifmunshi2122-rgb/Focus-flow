import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Lock,
  RefreshCw,
  Repeat2,
  SkipForward,
  Timer,
} from 'lucide-react';
import type { DailyMission } from '../types/mission.types.ts';
import {
  ROTATION_OS_META,
  ROTATION_OS_ORDER,
  type RotationOsId,
  type RotationSyncEnvelope,
} from '../types/sequentialRotation.types.ts';
import type { CollegeAvailabilityStatus } from '../engine/collegeScheduleEngine.ts';

interface SequentialRotationCardProps {
  rotation: RotationSyncEnvelope | null;
  busy?: boolean;
  collegeAvailability?: CollegeAvailabilityStatus | null;
  onComplete: (mission: DailyMission, canonicalKey: string) => void;
  onSkip?: () => void;
  onStartFocus: (mission: DailyMission) => void;
  onOpenSource: (mission: DailyMission) => void;
  onRefresh: () => void;
}

const SYNC_BADGE: Record<
  RotationSyncEnvelope['verificationSource'],
  { label: string; tone: string }
> = {
  server_firestore: {
    label: 'Server Verified',
    tone: 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200',
  },
  server_local_db: {
    label: 'Server Verified',
    tone: 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200',
  },
  client_local: {
    label: 'Local Verified',
    tone: 'border-amber-400/35 bg-amber-500/12 text-amber-200',
  },
};

export const SequentialRotationCard: React.FC<SequentialRotationCardProps> = ({
  rotation,
  busy = false,
  collegeAvailability = null,
  onComplete,
  onSkip,
  onStartFocus,
  onOpenSource,
  onRefresh,
}) => {
  if (!rotation) return null;

  const active = rotation.activeMission;
  const activePointer = rotation.state.activePointer;
  const activeOs: RotationOsId | null = activePointer?.sourceModule ?? null;
  const fairness = rotation.state.fairness;
  const starvationWarnings = fairness?.starvationWarnings ?? [];
  const badge = rotation.pendingServerSync
    ? { label: 'Sync Pending', tone: 'border-amber-400/35 bg-amber-500/12 text-amber-200' }
    : SYNC_BADGE[rotation.verificationSource];

  return (
    <section
      aria-label="Sequential Cross-OS Rotation"
      className="rounded-2xl border border-cyan-400/25 bg-gradient-to-br from-[#071528]/95 via-[#060E1F]/95 to-[#0A1326]/95 p-4 sm:p-5 shadow-lg space-y-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Repeat2 className="h-4 w-4 text-cyan-300 shrink-0" />
          <div className="min-w-0">
            <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.18em] text-cyan-200">
              Sequential Rotation Queue
            </h2>
            <p className="text-[11px] text-slate-400">
              Deterministic round-robin: Study OS → Habit OS → Health OS
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ${badge.tone}`}
          >
            {badge.label}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh rotation queue"
            className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-white/12 bg-slate-900/70 px-2 py-1 font-mono text-[10px] uppercase text-slate-300 hover:border-cyan-300/40"
          >
            <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin motion-reduce:animate-none' : ''}`} />
            Sync
          </button>
        </div>
      </div>

      {/* Round-Robin OS Strip */}
      <div className="flex flex-wrap items-center gap-1.5">
        {ROTATION_OS_ORDER.map((os, idx) => {
          const meta = ROTATION_OS_META[os];
          const count = rotation.counts[os] ?? 0;
          const isCurrent = activeOs === os;
          const isCursorNext = !activeOs && rotation.state.nextOsIndex === idx;
          const isEmpty = count === 0;
          return (
            <React.Fragment key={os}>
              <div
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase transition ${
                  isCurrent
                    ? 'border-cyan-300/60 bg-cyan-400/18 text-white ring-1 ring-cyan-300/30'
                    : isCursorNext
                      ? 'border-indigo-300/40 bg-indigo-500/15 text-indigo-100'
                      : isEmpty
                        ? 'border-white/8 bg-slate-950/40 text-slate-500'
                        : 'border-white/12 bg-slate-950/60 text-slate-300'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: isEmpty ? '#475569' : meta.accentHex }}
                />
                <span>{meta.shortLabel}</span>
                <span className="tabular-nums opacity-80">({count})</span>
                {isCurrent && <span className="text-cyan-200">· Active</span>}
                {!isCurrent && isEmpty && <span className="opacity-70">· Skip</span>}
              </div>
              {idx < ROTATION_OS_ORDER.length - 1 && (
                <ArrowRight className="h-3 w-3 text-slate-600 shrink-0" />
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Current Active Mission Pointer (hydrated live from source OS) */}
      {active && activePointer ? (
        <div className="rounded-xl border border-white/12 bg-slate-950/65 p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase">
              <span
                className="rounded px-1.5 py-0.5 font-bold text-slate-950"
                style={{ backgroundColor: ROTATION_OS_META[activePointer.sourceModule].accentHex }}
              >
                {ROTATION_OS_META[activePointer.sourceModule].label}
              </span>
              <span className="inline-flex items-center gap-1 rounded border border-cyan-300/30 bg-cyan-500/10 px-1.5 py-0.5 text-cyan-200">
                <Lock className="h-2.5 w-2.5" />
                {activePointer.sessionStatus === 'abandoned' ? 'Resumable Lock' : 'Locked'}
              </span>
              {activePointer.isManualOverride && (
                <span className="rounded border border-amber-300/35 bg-amber-500/12 px-1.5 py-0.5 text-amber-200">
                  Manual Override
                </span>
              )}
              <span className="text-slate-400">Next:</span>
              <span className="text-cyan-300 font-bold">
                {
                  ROTATION_OS_META[
                    ROTATION_OS_ORDER[
                      activePointer.isManualOverride && typeof activePointer.resumeOsIndex === 'number'
                        ? activePointer.resumeOsIndex
                        : (activePointer.osIndex + 1) % ROTATION_OS_ORDER.length
                    ]
                  ].shortLabel
                }
              </span>
              <span className="text-slate-600">•</span>
              <span className="text-slate-500 truncate max-w-[200px]" title={activePointer.canonicalKey}>
                {activePointer.occurrenceKey}
              </span>
            </div>
            <div className="text-sm font-bold text-white truncate">{active.title}</div>
            <p className="text-[11px] text-slate-400 truncate">{active.description}</p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={() => onComplete(active, activePointer.canonicalKey)}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-emerald-400 px-3 py-1.5 font-mono text-[10px] font-bold uppercase text-slate-950 hover:bg-emerald-300 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Complete &amp; Next
            </button>
            <button
              type="button"
              onClick={() => onStartFocus(active)}
              className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-cyan-300/35 bg-cyan-500/12 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-cyan-100 hover:bg-cyan-500/25"
            >
              <Timer className="h-3.5 w-3.5" />
              Focus
            </button>
            {onSkip && (
              <button
                type="button"
                disabled={busy}
                onClick={onSkip}
                className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-amber-300/35 bg-amber-500/12 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-amber-100 hover:bg-amber-500/25 disabled:opacity-50"
              >
                <SkipForward className="h-3.5 w-3.5" />
                Skip
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenSource(active)}
              className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-white/15 bg-slate-900/70 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-slate-200 hover:border-white/30"
            >
              <ExternalLink className="h-3 w-3" />
              Source
            </button>
          </div>
        </div>
      ) : rotation.reason === 'deferred_stale_source' ? (
        <div
          role="alert"
          aria-live="assertive"
          className="rounded-xl border border-rose-400/35 bg-rose-500/12 px-3.5 py-3 text-xs text-rose-100 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-rose-300 shrink-0" />
            <span>{rotation.note || 'Source data could not be verified. Retry sync to resume.'}</span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="cursor-pointer rounded-lg border border-rose-300/40 bg-rose-500/20 px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-rose-100 hover:bg-rose-500/30 focus-visible:outline-2 focus-visible:outline-rose-300"
          >
            Retry Sync
          </button>
        </div>
      ) : (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-dashed border-emerald-400/25 bg-emerald-500/8 px-3.5 py-3 text-xs text-emerald-100"
        >
          {rotation.note || 'All pending tasks across Study OS, Habit OS, and Health OS are complete.'}
        </div>
      )}

      {rotation.transparency && active && (
        <div className="rounded-lg border border-cyan-400/20 bg-cyan-500/5 px-3 py-2 text-[11px] text-slate-200 space-y-1">
          <div className="font-medium text-cyan-200">
            Why selected: <span className="font-normal text-slate-200">{rotation.transparency.whySelected}</span>
          </div>
          {rotation.transparency.supportedGoal && (
            <div className="text-slate-300">
              Goal: {rotation.transparency.supportedGoal.title}
              {rotation.transparency.supportedGoal.isFallingBehind ? ' (Falling behind)' : ''}
            </div>
          )}
          {rotation.transparency.workloadConflict && (
            <div className="text-amber-200">
              Workload conflict: {rotation.transparency.workloadConflict.explanation}
            </div>
          )}
          {rotation.transparency.expectedNextTask && (
            <div className="text-slate-400 font-mono text-[10px]">
              Next in queue: {rotation.transparency.expectedNextTask.sourceOs.toUpperCase()} · {rotation.transparency.expectedNextTask.sourceTaskId}
            </div>
          )}
        </div>
      )}

      {starvationWarnings.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
          <AlertTriangle className="h-3.5 w-3.5 text-amber-300 shrink-0" />
          <span>{starvationWarnings[0].message}</span>
        </div>
      )}

      {collegeAvailability?.isCollegeModeActive && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-400/35 bg-indigo-500/12 px-3 py-2 text-[11px] text-indigo-100">
          <span>
            <strong>College Mode Active:</strong> {collegeAvailability.reason} New mission assignments &amp; Focus Sessions are paused.
          </span>
          {collegeAvailability.nextAvailableAtLabel && (
            <span className="font-mono text-[10px] font-bold text-indigo-200">
              Resumes at {collegeAvailability.nextAvailableAtLabel}
            </span>
          )}
        </div>
      )}

      {/* Privacy-minimal Developer / Replay Diagnostics */}
      <details className="rounded-lg border border-white/8 bg-slate-950/45 px-3 py-2 text-[10px] font-mono text-slate-400">
        <summary className="cursor-pointer select-none uppercase tracking-wider text-slate-300">
          Rotation Diagnostics (Cursor #{rotation.state.nextOsIndex} · v{rotation.state.version})
        </summary>
        <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[10px]">
          <div>
            Queue Versions: S:{rotation.state.queueRevisions?.study.version ?? 0} · H:{rotation.state.queueRevisions?.habit.version ?? 0} · L:{rotation.state.queueRevisions?.health.version ?? 0}
          </div>
          <div>
            Blocked: {Object.keys(rotation.state.blockedTasks ?? {}).length} · Audit Entries: {rotation.state.selectionAuditLog?.length ?? 0}
          </div>
          <div>
            Last Decision: {rotation.state.selectionAuditLog?.slice(-1)[0]?.finalDecision ?? 'none'} ({rotation.state.selectionAuditLog?.slice(-1)[0]?.cursorUpdateResult ?? 'n/a'})
          </div>
        </div>
      </details>
    </section>
  );
};

export default SequentialRotationCard;
