import React from 'react';
import { MISSION_CATEGORY_META, type CategoryProgressSummary } from '../types/mission.types.ts';

function formatMinutes(minutes: number): string {
  if (!minutes || minutes <= 0) return '0m';
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export const MissionProgress: React.FC<{
  totalEligible: number;
  completed: number;
  remaining: number;
  overdue: number;
  completionRate: number;
  estimatedWorkloadMinutes: number;
  remainingWorkloadMinutes: number;
  categories: readonly CategoryProgressSummary[];
}> = ({
  totalEligible,
  completed,
  remaining,
  overdue,
  completionRate,
  estimatedWorkloadMinutes,
  remainingWorkloadMinutes,
  categories,
}) => {
  return (
    <section
      aria-label="Daily Progress"
      className="rounded-2xl border border-sky-300/15 bg-[#070F22]/85 p-5 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-cyan-200">
            Daily Progress
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Live rollup across all six connected FocusFlow modules.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
          <span className="rounded-lg border border-emerald-400/30 bg-emerald-500/12 px-2.5 py-1 text-emerald-200">
            {completed}/{totalEligible} Done ({completionRate}%)
          </span>
          <span className="rounded-lg border border-sky-300/20 bg-slate-900/75 px-2.5 py-1 text-slate-200">
            {remaining} Left
          </span>
          {overdue > 0 && (
            <span className="rounded-lg border border-rose-400/35 bg-rose-500/12 px-2.5 py-1 text-rose-200">
              {overdue} Overdue
            </span>
          )}
          <span className="rounded-lg border border-cyan-300/20 bg-cyan-500/10 px-2.5 py-1 text-cyan-200">
            Est. {formatMinutes(remainingWorkloadMinutes)} left / {formatMinutes(estimatedWorkloadMinutes)}
          </span>
        </div>
      </div>

      {/* Overall bar */}
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800/90 ring-1 ring-white/5">
        <div
          className="h-full rounded-full transition-all duration-500 ease-out"
          style={{
            width: `${Math.max(0, Math.min(100, completionRate))}%`,
            background: 'linear-gradient(90deg, #0EA5E9 0%, #22D3EE 60%, #34D399 100%)',
          }}
        />
      </div>

      {/* Category breakdown */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {categories.map((cat) => {
          const meta = MISSION_CATEGORY_META[cat.category];
          return (
            <div
              key={cat.category}
              className="rounded-xl border border-white/8 bg-[#0A142B]/80 p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-100">{meta.label}</span>
                <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                  {cat.completed}/{cat.total}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${cat.percent}%`,
                    backgroundColor: meta.accentHex,
                  }}
                />
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span>{cat.percent}% complete</span>
                <span>
                  {cat.overdue > 0
                    ? `${cat.overdue} overdue`
                    : cat.estimatedMinutesRemaining > 0
                      ? `${formatMinutes(cat.estimatedMinutesRemaining)} est.`
                      : 'On track'}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
