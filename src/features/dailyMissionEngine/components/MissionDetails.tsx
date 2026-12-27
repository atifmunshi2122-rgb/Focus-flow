import React, { useEffect } from 'react';
import { ArrowUpRight, CheckCircle2, Clock, Play, X } from 'lucide-react';
import type { RevisionDifficulty } from '../../../types/study.ts';
import { MISSION_CATEGORY_META, type DailyMission } from '../types/mission.types.ts';

export const MissionDetails: React.FC<{
  mission: DailyMission | null;
  busy?: boolean;
  onClose: () => void;
  onComplete: (mission: DailyMission, opts?: { difficulty?: RevisionDifficulty }) => void;
  onStartFocus: (mission: DailyMission) => void;
  onOpenSource: (mission: DailyMission) => void;
}> = ({ mission, busy = false, onClose, onComplete, onStartFocus, onOpenSource }) => {
  useEffect(() => {
    if (!mission) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mission, onClose]);

  if (!mission) return null;
  const meta = MISSION_CATEGORY_META[mission.category];
  const isRevision = mission.sourceType === 'study_revision' && mission.status !== 'completed';

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Mission Details"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-cyan-300/25 bg-[#071022] p-5 text-slate-100 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider">
              <span style={{ color: meta.accentHex }}>{meta.label}</span>
              <span className="text-slate-600">•</span>
              <span className="text-slate-300">{mission.priority}</span>
              <span className="text-slate-600">•</span>
              <span className="text-slate-400">{mission.sourceType}</span>
            </div>
            <h3 className="text-base font-extrabold text-white break-words">{mission.title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close mission details"
            className="cursor-pointer grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/15 bg-slate-900/70 text-slate-300 hover:text-white"
          >
            <X className="h-4 w-4" />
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
              <Clock className="h-3 w-3 text-cyan-300" />
              {mission.dueDate || 'Flexible'}
            </div>
          </div>
          <div className="rounded-lg border border-white/8 bg-slate-950/60 p-2.5">
            <div className="text-[9px] uppercase text-slate-500">Progress</div>
            <div className="mt-0.5 font-bold text-cyan-200 tabular-nums">
              {mission.progress.current}/{mission.progress.target} ({mission.progress.percent}%)
            </div>
          </div>
        </div>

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
                  className="cursor-pointer rounded-lg border border-indigo-300/35 bg-slate-950/70 py-2 font-mono text-[11px] font-bold uppercase text-indigo-100 transition hover:bg-indigo-500 hover:text-white disabled:opacity-50"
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
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-cyan-400 px-4 py-2 font-mono text-xs font-black uppercase tracking-wider text-slate-950 hover:bg-cyan-300"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Start Focus
            </button>
          )}
          {mission.completionAction.canQuickComplete && !isRevision && mission.status !== 'completed' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onComplete(mission)}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/45 bg-emerald-500/18 px-4 py-2 font-mono text-xs font-bold uppercase tracking-wider text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {mission.completionAction.label}
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenSource(mission)}
            className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900 px-3.5 py-2 font-mono text-xs font-semibold text-slate-200 hover:border-cyan-300/40"
          >
            Open Source
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
