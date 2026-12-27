import React, { useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Clock,
  Moon,
  RotateCcw,
  Sun,
  Sunrise,
} from 'lucide-react';
import type {
  DailyCyclePhase,
  DailyLifecycleSnapshot,
  SmartCarryForwardPlan,
} from '../types/addendum.types.ts';
import type { DailyMission } from '../types/mission.types.ts';

function fmtMins(m: number | null): string {
  if (m === null || !Number.isFinite(m)) return '—';
  if (m <= 0) return '0m';
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return h > 0 ? (rem > 0 ? `${h}h ${rem}m` : `${h}h`) : `${rem}m`;
}

export const DailyLifecyclePanel: React.FC<{
  lifecycle: DailyLifecycleSnapshot;
  carryForward: SmartCarryForwardPlan;
  missions: readonly DailyMission[];
  busyMissionId: string | null;
  onReschedule: (mission: DailyMission, targetDate: string) => void;
}> = ({ lifecycle, carryForward, missions, busyMissionId, onReschedule }) => {
  const [phase, setPhase] = useState<DailyCyclePhase>(lifecycle.currentPhase);

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-sky-300/16 bg-[#071022]/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-cyan-200">
              Daily Lifecycle Engine
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Current local cycle: <span className="font-semibold capitalize text-white">{lifecycle.currentPhase}</span>{' '}
              ({String(lifecycle.localHour).padStart(2, '0')}:00 · {lifecycle.timezone})
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Daily lifecycle phases">
            {(
              [
                { id: 'morning', label: 'Morning', icon: Sunrise },
                { id: 'midday', label: 'Midday', icon: Sun },
                { id: 'evening', label: 'Evening', icon: Moon },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={phase === id}
                onClick={() => setPhase(id)}
                className={`cursor-pointer inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-[11px] font-bold uppercase transition focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${
                  phase === id
                    ? 'bg-cyan-400/20 text-cyan-100 ring-1 ring-cyan-300/45'
                    : 'bg-slate-950/60 text-slate-400 hover:text-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* MORNING BRIEFING */}
        {phase === 'morning' && (
          <div className="space-y-3" role="tabpanel" aria-label="Morning Briefing">
            <p className="text-xs text-slate-200">{lifecycle.morning.summary}</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
              <div className="rounded-xl border border-white/8 bg-slate-950/60 p-3">
                <div className="text-[9px] uppercase text-slate-400">Eligible</div>
                <div className="mt-0.5 text-lg font-black text-white tabular-nums">{lifecycle.morning.totalEligible}</div>
              </div>
              <div className="rounded-xl border border-white/8 bg-slate-950/60 p-3">
                <div className="text-[9px] uppercase text-slate-400">Deadlines</div>
                <div className="mt-0.5 text-lg font-black text-amber-200 tabular-nums">{lifecycle.morning.deadlineCount}</div>
              </div>
              <div className="rounded-xl border border-white/8 bg-slate-950/60 p-3">
                <div className="text-[9px] uppercase text-slate-400">Scheduled</div>
                <div className="mt-0.5 text-lg font-black text-cyan-200 tabular-nums">{lifecycle.morning.scheduledCount}</div>
              </div>
              <div className="rounded-xl border border-white/8 bg-slate-950/60 p-3">
                <div className="text-[9px] uppercase text-slate-400">Load / Avail</div>
                <div className="mt-0.5 text-sm font-black text-emerald-200 tabular-nums">
                  {fmtMins(lifecycle.morning.estimatedMinutes)} / {fmtMins(lifecycle.morning.availableFocusMinutes)}
                </div>
              </div>
            </div>
            {lifecycle.morning.criticalPriorities.length > 0 && (
              <div className="rounded-xl border border-amber-400/25 bg-amber-500/8 p-3 space-y-1.5">
                <div className="font-mono text-[10px] font-bold uppercase text-amber-200">
                  Critical Priorities
                </div>
                <ul className="space-y-1 text-xs text-slate-100">
                  {lifecycle.morning.criticalPriorities.map((m) => (
                    <li key={m.missionId} className="flex items-center justify-between gap-2">
                      <span className="truncate">{m.title}</span>
                      <span className="shrink-0 font-mono text-[10px] text-amber-200">{m.priority}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* MIDDAY REASSESSMENT */}
        {phase === 'midday' && (
          <div className="space-y-3" role="tabpanel" aria-label="Midday Reassessment">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
              <div className="rounded-xl border border-white/8 bg-slate-950/60 p-3">
                <div className="text-[9px] uppercase text-slate-400">Completed</div>
                <div className="mt-0.5 text-lg font-black text-emerald-300 tabular-nums">{lifecycle.midday.completedCount}</div>
              </div>
              <div className="rounded-xl border border-white/8 bg-slate-950/60 p-3">
                <div className="text-[9px] uppercase text-slate-400">Partial</div>
                <div className="mt-0.5 text-lg font-black text-cyan-200 tabular-nums">{lifecycle.midday.partiallyCompletedCount}</div>
              </div>
              <div className="rounded-xl border border-white/8 bg-slate-950/60 p-3">
                <div className="text-[9px] uppercase text-slate-400">Remaining</div>
                <div className="mt-0.5 text-lg font-black text-white tabular-nums">
                  {lifecycle.midday.remainingCount} ({fmtMins(lifecycle.midday.remainingMinutes)})
                </div>
              </div>
              <div className="rounded-xl border border-white/8 bg-slate-950/60 p-3">
                <div className="text-[9px] uppercase text-slate-400">Overdue</div>
                <div className="mt-0.5 text-lg font-black text-rose-300 tabular-nums">{lifecycle.midday.newlyOverdueCount}</div>
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3 space-y-1.5 text-xs text-slate-200">
              <div className="font-mono text-[10px] font-bold uppercase text-cyan-200">
                Suggested Adjustments (Original Deadlines Untouched)
              </div>
              <ul className="list-disc pl-4 space-y-1">
                {lifecycle.midday.suggestedAdjustments.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {/* EVENING REVIEW */}
        {phase === 'evening' && (
          <div className="space-y-3" role="tabpanel" aria-label="Evening Review">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
              <div className="rounded-xl border border-white/8 bg-slate-950/60 p-3">
                <div className="text-[9px] uppercase text-slate-400">Done Today</div>
                <div className="mt-0.5 text-lg font-black text-emerald-300 tabular-nums">{lifecycle.evening.completedCount}</div>
              </div>
              <div className="rounded-xl border border-white/8 bg-slate-950/60 p-3">
                <div className="text-[9px] uppercase text-slate-400">Incomplete</div>
                <div className="mt-0.5 text-lg font-black text-amber-200 tabular-nums">{lifecycle.evening.incompleteCount}</div>
              </div>
              <div className="rounded-xl border border-white/8 bg-slate-950/60 p-3">
                <div className="text-[9px] uppercase text-slate-400">Focus Time</div>
                <div className="mt-0.5 inline-flex items-center gap-1 text-lg font-black text-cyan-200 tabular-nums">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  {fmtMins(lifecycle.evening.actualFocusMinutes)}
                </div>
              </div>
              <div className="rounded-xl border border-white/8 bg-slate-950/60 p-3">
                <div className="text-[9px] uppercase text-slate-400">Sessions</div>
                <div className="mt-0.5 text-lg font-black text-white tabular-nums">
                  {lifecycle.evening.focusSessionsCount ?? '—'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {lifecycle.evening.categoryPerformance.map((cp) => (
                <div key={cp.category} className="rounded-xl border border-white/8 bg-slate-950/60 px-3 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">{cp.label}</span>
                    <span className="font-mono text-[11px] font-bold text-cyan-200 tabular-nums">
                      {cp.completionRate}%
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                    {cp.completed}/{cp.total} done{cp.partial > 0 ? ` · ${cp.partial} partial` : ''}
                    {cp.overdue > 0 ? ` · ${cp.overdue} overdue` : ''}
                  </div>
                </div>
              ))}
            </div>
            <p className="text-xs text-slate-300">{lifecycle.evening.nextDayPlanningNote}</p>
          </div>
        )}
      </section>

      {/* SMART CARRY-FORWARD */}
      <section className="rounded-2xl border border-rose-400/20 bg-[#100D1E]/90 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <RotateCcw className="h-4 w-4 text-rose-300" aria-hidden="true" />
            <h3 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-rose-200">
              Smart Carry-Forward ({carryForward.incompleteCount})
            </h3>
          </div>
          <span className="font-mono text-[10px] text-slate-400">
            Next day {carryForward.nextDate}: {fmtMins(carryForward.tomorrowProjectedMinutes)} /{' '}
            {fmtMins(carryForward.tomorrowCapacityMinutes)} · 0 auto-completed
          </span>
        </div>

        {carryForward.items.length === 0 ? (
          <p className="text-xs text-emerald-200">Zero incomplete missions to carry forward.</p>
        ) : (
          <div className="space-y-2">
            {carryForward.items.map((item) => {
              const sourceMission = missions.find((m) => m.missionId === item.missionId);
              return (
                <div
                  key={item.missionId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/65 p-3 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5 font-bold text-white">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
                      <span className="break-words">{item.title}</span>
                      {item.isRecurring && (
                        <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[9px] uppercase text-indigo-200">
                          Recurring
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Original due: {item.originalDueDate || 'Flexible'} · {item.rationale}
                    </p>
                  </div>
                  {item.canRescheduleSource && item.suggestedDate && sourceMission && (
                    <button
                      type="button"
                      disabled={busyMissionId === item.missionId}
                      onClick={() => onReschedule(sourceMission, item.suggestedDate!)}
                      className="cursor-pointer inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-cyan-300/35 bg-cyan-500/12 px-3 py-1.5 font-mono text-[10px] font-bold uppercase text-cyan-100 hover:bg-cyan-400 hover:text-slate-950 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                    >
                      <Calendar className="h-3 w-3" aria-hidden="true" />
                      Move to {item.suggestedDate}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
