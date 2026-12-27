import React from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Circle,
  Clock,
  Pin,
  Play,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  MISSION_CATEGORY_META,
  type DailyMission,
} from '../types/mission.types.ts';
import { resolveMissionRewardPreview } from '../../gamification/unified/economyEngine.ts';
import { MissionCompleteEffect } from './MissionCompleteEffect.tsx';

const PRIORITY_BADGE: Record<DailyMission['priority'], string> = {
  P0: 'border-rose-400/50 bg-rose-500/18 text-rose-200',
  P1: 'border-amber-400/45 bg-amber-500/15 text-amber-200',
  P2: 'border-indigo-400/40 bg-indigo-500/15 text-indigo-200',
  P3: 'border-violet-400/40 bg-violet-500/15 text-violet-200',
  P4: 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200',
  P5: 'border-sky-400/35 bg-sky-500/12 text-sky-200',
  P6: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-200',
  P7: 'border-slate-500/35 bg-slate-700/25 text-slate-300',
};

export const MissionCard: React.FC<{
  mission: DailyMission;
  busy?: boolean;
  justCompleted?: boolean;
  reducedMotion?: boolean;
  onComplete: (mission: DailyMission) => void;
  onOpenDetails: (mission: DailyMission) => void;
  onStartFocus: (mission: DailyMission) => void;
  onOpenSource: (mission: DailyMission) => void;
  onTogglePin?: (mission: DailyMission) => void;
  onDeleteConfigured?: (objectiveId: string) => void;
}> = ({
  mission,
  busy = false,
  justCompleted = false,
  reducedMotion = false,
  onComplete,
  onOpenDetails,
  onStartFocus,
  onOpenSource,
  onTogglePin,
  onDeleteConfigured,
}) => {
  const isCompleted = mission.status === 'completed';
  const isPartial =
    Boolean(mission.isPartiallyCompleted) ||
    (!isCompleted && mission.progress.target > 1 && mission.progress.current > 0 && mission.progress.current < mission.progress.target);
  const meta = MISSION_CATEGORY_META[mission.category];
  const rewardPreview =
    !isCompleted
      ? resolveMissionRewardPreview({
          sourceType: mission.sourceType,
          status: mission.status,
          stage: mission.completionAction.stage,
          questRewardXP: mission.rewardReference?.xp ?? null,
        })
      : null;
  const isUserConfigured =
    mission.sourceType === 'health_objective' || mission.sourceType === 'maintenance_objective';

  return (
    <article
      className={`group relative overflow-hidden rounded-xl border p-3.5 transition-colors duration-200 ${
        isCompleted
          ? 'border-emerald-400/25 bg-[#071522]/75'
          : mission.isOverdue
            ? 'border-rose-400/35 bg-[#120F24]/85 hover:border-rose-300/55'
            : 'border-sky-300/14 bg-[#091326]/85 hover:border-cyan-300/38'
      }`}
    >
      <MissionCompleteEffect
        active={justCompleted}
        accentHex={meta.accentHex}
        reducedMotion={reducedMotion}
      />

      <div className="relative flex items-start gap-3">
        {/* Status / Quick Complete toggle */}
        <button
          type="button"
          disabled={busy || isCompleted || !mission.completionAction.canQuickComplete}
          onClick={() => onComplete(mission)}
          aria-label={mission.completionAction.label}
          title={mission.completionAction.canQuickComplete ? mission.completionAction.label : 'Open source module'}
          className="mt-0.5 grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-full text-sky-300/80 transition hover:text-cyan-200 disabled:cursor-default disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
        >
          {isCompleted ? (
            <CheckCircle2 className="h-5 w-5 text-emerald-300" aria-hidden="true" />
          ) : (
            <Circle className="h-5 w-5" aria-hidden="true" />
          )}
        </button>

        {/* Main Content */}
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${PRIORITY_BADGE[mission.priority]}`}
              title={mission.userPriorityOverride ? `Overridden from ${mission.originalPriority || mission.priority}` : undefined}
            >
              {mission.priority}
              {mission.userPriorityOverride ? '*' : ''}
            </span>
            {mission.isPinned && !isCompleted && (
              <span className="inline-flex items-center gap-0.5 rounded border border-cyan-300/45 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-cyan-200">
                <Pin className="h-2.5 w-2.5" aria-hidden="true" />
                Pinned
              </span>
            )}
            {isPartial && (
              <span className="rounded border border-sky-400/35 bg-sky-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-sky-200 tabular-nums">
                Partial {mission.progress.percent}%
              </span>
            )}
            {mission.explainability && !isCompleted && (
              <span
                title={mission.explainability.priorityFormula}
                className="rounded border border-white/10 bg-slate-900/80 px-1.5 py-0.5 font-mono text-[9px] text-slate-300"
              >
                {mission.explainability.primaryReasonLabel}
              </span>
            )}
            <span
              className="rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase"
              style={{
                borderColor: `${meta.accentHex}44`,
                color: meta.accentHex,
                backgroundColor: `${meta.accentHex}14`,
              }}
            >
              {meta.shortLabel}
            </span>
            {mission.isOverdue && !isCompleted && (
              <span className="inline-flex items-center gap-1 rounded border border-rose-400/35 bg-rose-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-rose-200">
                <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                Overdue
              </span>
            )}
            {mission.dependencyStatus === 'locked' && !isCompleted && (
              <span
                title={mission.blockedReason || 'Prerequisite incomplete'}
                className="rounded border border-amber-400/30 bg-amber-500/12 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-amber-200"
              >
                Locked
              </span>
            )}
            {mission.deferredReason && !isCompleted && (
              <span
                title={mission.deferredReason}
                className="rounded border border-slate-500/35 bg-slate-800/70 px-1.5 py-0.5 font-mono text-[9px] uppercase text-slate-300"
              >
                Deferred
              </span>
            )}
            {mission.rewardReference?.xp ? (
              <span className="inline-flex items-center gap-1 rounded border border-amber-400/35 bg-amber-500/12 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-200 tabular-nums">
                <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />+{mission.rewardReference.xp} XP
              </span>
            ) : rewardPreview && (rewardPreview.xpPreview || rewardPreview.coinPreview) ? (
              <span
                title={rewardPreview.note}
                className="inline-flex items-center gap-1 rounded border border-amber-400/25 bg-amber-500/8 px-1.5 py-0.5 font-mono text-[9px] text-amber-200/90 tabular-nums"
              >
                {rewardPreview.xpPreview ? `~${rewardPreview.xpPreview} XP` : ''}
                {rewardPreview.xpPreview && rewardPreview.coinPreview ? ' · ' : ''}
                {rewardPreview.coinPreview ? `~${rewardPreview.coinPreview}c` : ''}
              </span>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => onOpenDetails(mission)}
            className="block w-full cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 rounded"
          >
            <h3
              title={mission.title}
              className={`line-clamp-2 break-words text-sm font-bold leading-snug ${
                isCompleted ? 'text-emerald-100/80 line-through decoration-emerald-400/50' : 'text-white'
              }`}
            >
              {mission.title}
            </h3>
            {mission.description && (
              <p className="mt-0.5 text-xs text-slate-400 line-clamp-1">{mission.description}</p>
            )}
          </button>

          {/* Meta & inline progress */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 font-mono text-[10px] text-slate-400">
            {mission.dueDate && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" aria-hidden="true" />
                {mission.dueDate}
              </span>
            )}
            {mission.estimatedMinutes ? <span>{mission.estimatedMinutes} min</span> : null}
            {mission.progress.target > 1 && (
              <span className="text-sky-200 tabular-nums">
                {mission.progress.current}/{mission.progress.target}
                {mission.progress.unit ? ` ${mission.progress.unit}` : ''}
              </span>
            )}
            {isCompleted && mission.completedAt && (
              <span className="text-emerald-300/80">
                Done {new Date(mission.completedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>
          {isPartial && (
            <div className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-slate-800/90" aria-label={`Progress ${mission.progress.percent}%`}>
              <div
                className="h-full rounded-full bg-cyan-400"
                style={{ width: `${Math.max(4, Math.min(100, mission.progress.percent))}%` }}
              />
            </div>
          )}
        </div>

        {/* Right Actions */}
        <div className="flex shrink-0 flex-col sm:flex-row items-end sm:items-center gap-1.5">
          {!isCompleted && onTogglePin && (
            <button
              type="button"
              onClick={() => onTogglePin(mission)}
              aria-label={mission.isPinned ? 'Unpin mission' : 'Pin mission'}
              aria-pressed={Boolean(mission.isPinned)}
              title={mission.isPinned ? 'Unpin mission' : 'Pin mission to top'}
              className={`cursor-pointer grid h-[34px] w-[34px] place-items-center rounded-lg border transition focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${
                mission.isPinned
                  ? 'border-cyan-300/50 bg-cyan-500/20 text-cyan-200'
                  : 'border-white/12 bg-slate-900/70 text-slate-400 hover:border-cyan-300/40 hover:text-cyan-200'
              }`}
            >
              <Pin className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          {!isCompleted && (
            <button
              type="button"
              onClick={() => onStartFocus(mission)}
              className="cursor-pointer inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-cyan-300/35 bg-cyan-500/12 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-cyan-100 transition hover:bg-cyan-400 hover:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              title="Start Focus Session for this mission"
            >
              <Play className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
              <span className="hidden sm:inline">Focus</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenSource(mission)}
            className="cursor-pointer grid h-[34px] w-[34px] place-items-center rounded-lg border border-white/12 bg-slate-900/70 text-slate-300 transition hover:border-sky-300/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
            aria-label="Open source module"
            title="Open source module"
          >
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          {isUserConfigured && onDeleteConfigured && (
            <button
              type="button"
              onClick={() => onDeleteConfigured(mission.sourceId)}
              className="cursor-pointer grid h-[34px] w-[34px] place-items-center rounded-lg border border-white/10 bg-slate-900/60 text-slate-400 transition hover:border-rose-400/45 hover:text-rose-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
              aria-label="Delete configured objective"
              title="Remove objective"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </article>
  );
};
