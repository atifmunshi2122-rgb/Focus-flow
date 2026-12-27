import React from 'react';
import { AlertTriangle, Play, Square, Volume2 } from 'lucide-react';
import type { LifeOSMissionBoardSnapshot } from '../engine/missionGenerator.ts';
import { LIFE_OS_SECTOR_META } from '../types/mission.types.ts';

export const DailyBriefing: React.FC<{
  board: LifeOSMissionBoardSnapshot;
  isSpeaking?: boolean;
  voiceDisabled?: boolean;
  onPlayVoice: () => void;
  onStopVoice: () => void;
  onTestVoice: () => void;
}> = ({
  board,
  isSpeaking = false,
  voiceDisabled = false,
  onPlayVoice,
  onStopVoice,
  onTestVoice,
}) => {
  return (
    <section
      aria-label="Life OS Executive Briefing"
      className="rounded-2xl border border-cyan-300/20 bg-gradient-to-r from-[#08152E]/95 via-[#071124]/92 to-[#0F1230]/92 p-4 sm:p-5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-cyan-300">
            Daily System Briefing
          </div>
          <p className="text-xs sm:text-sm text-slate-200">
            {board.progress.remaining === 0
              ? 'All eligible daily missions are complete.'
              : `${board.progress.remaining} mission(s) active across Tasks, Study OS, and Life OS.`}
            {board.progress.overdue > 0 ? (
              <span className="ml-2 inline-flex items-center gap-1 font-semibold text-rose-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                {board.progress.overdue} overdue
              </span>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={voiceDisabled}
            onClick={onPlayVoice}
            className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-cyan-300/35 bg-cyan-500/12 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-cyan-100 hover:bg-cyan-400 hover:text-slate-950 disabled:opacity-40"
          >
            <Volume2 className="h-3 w-3" />
            {isSpeaking ? 'Replay' : 'Play'}
          </button>
          <button
            type="button"
            disabled={!isSpeaking}
            onClick={onStopVoice}
            className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-white/15 bg-slate-900/75 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-slate-200 disabled:opacity-40"
          >
            <Square className="h-2.5 w-2.5" />
            Stop
          </button>
          <button
            type="button"
            disabled={voiceDisabled}
            onClick={onTestVoice}
            className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-white/15 bg-slate-900/75 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-slate-200 disabled:opacity-40"
          >
            <Play className="h-2.5 w-2.5 text-cyan-300" />
            Test Voice
          </button>
        </div>
      </div>

      {/* Three Primary Sector Summary Pills */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {board.sectorProgress.map((sec) => {
          const meta = LIFE_OS_SECTOR_META[sec.sector];
          return (
            <div
              key={sec.sector}
              className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-slate-950/55 px-3 py-2 text-xs"
            >
              <div className="min-w-0">
                <div className="font-bold text-white" style={{ color: meta.accentHex }}>
                  {meta.label}
                </div>
                <div className="font-mono text-[10px] text-slate-400">
                  {sec.completed}/{sec.total} done
                  {sec.overdue > 0 ? ` · ${sec.overdue} overdue` : ''}
                </div>
              </div>
              <span className="font-mono text-sm font-black text-slate-100 tabular-nums">
                {sec.percent}%
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
};
