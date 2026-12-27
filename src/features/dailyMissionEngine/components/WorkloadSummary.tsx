import React from 'react';
import { AlertTriangle, Calendar, Clock, RotateCcw } from 'lucide-react';
import type {
  DailySchedulePlan,
  MissedMissionRecoveryItem,
  WorkloadBalanceReport,
} from '../types/scheduling.types.ts';
import type { DailyMission } from '../types/mission.types.ts';
import { formatMinuteOfDay } from '../engine/missionScheduler.ts';

function fmtMins(m: number): string {
  if (!m || m <= 0) return '0m';
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return h > 0 ? (rem > 0 ? `${h}h ${rem}m` : `${h}h`) : `${rem}m`;
}

export const WorkloadSummary: React.FC<{
  workload: WorkloadBalanceReport;
  schedulePlan: DailySchedulePlan;
  recoveryItems: readonly MissedMissionRecoveryItem[];
  missions: readonly DailyMission[];
  busyMissionId: string | null;
  onReschedule: (mission: DailyMission, targetDate: string) => void;
}> = ({
  workload,
  schedulePlan,
  recoveryItems,
  missions,
  busyMissionId,
  onReschedule,
}) => {
  const usagePct =
    workload.availableFocusMinutes > 0
      ? Math.min(100, Math.round((workload.totalEstimatedMinutes / workload.availableFocusMinutes) * 100))
      : 100;

  return (
    <div className="space-y-4">
      {/* Capacity Overview */}
      <section className="rounded-2xl border border-sky-300/16 bg-[#071022]/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-cyan-200">
              Workload Balancer
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">{workload.alternativeScheduleNote}</p>
          </div>
          <span
            className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-bold tabular-nums ${
              workload.isOverloaded
                ? 'border-amber-400/40 bg-amber-500/14 text-amber-200'
                : 'border-emerald-400/35 bg-emerald-500/14 text-emerald-200'
            }`}
          >
            {fmtMins(workload.totalEstimatedMinutes)} / {fmtMins(workload.availableFocusMinutes)} avail.
          </span>
        </div>

        <div className="h-2 overflow-hidden rounded-full bg-slate-800/90">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${usagePct}%`,
              background: workload.isOverloaded
                ? 'linear-gradient(90deg, #F59E0B, #FB7185)'
                : 'linear-gradient(90deg, #0EA5E9, #22D3EE)',
            }}
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
          <div className="rounded-xl border border-white/8 bg-slate-950/60 p-2.5">
            <div className="text-[9px] uppercase text-slate-500">Critical (P0–P1)</div>
            <div className="mt-0.5 font-bold text-rose-200">{fmtMins(workload.highPriorityMinutes)}</div>
          </div>
          <div className="rounded-xl border border-white/8 bg-slate-950/60 p-2.5">
            <div className="text-[9px] uppercase text-slate-500">Calendar Occupied</div>
            <div className="mt-0.5 font-bold text-sky-200">{fmtMins(workload.existingCalendarMinutes)}</div>
          </div>
          <div className="rounded-xl border border-white/8 bg-slate-950/60 p-2.5">
            <div className="text-[9px] uppercase text-slate-500">Habits &amp; Health</div>
            <div className="mt-0.5 font-bold text-emerald-200">
              {fmtMins(workload.habitMinutes + workload.healthMinutes)}
            </div>
          </div>
          <div className="rounded-xl border border-white/8 bg-slate-950/60 p-2.5">
            <div className="text-[9px] uppercase text-slate-500">Maintenance</div>
            <div className="mt-0.5 font-bold text-violet-200">{fmtMins(workload.maintenanceMinutes)}</div>
          </div>
        </div>
      </section>

      {/* Non-Overlapping Smart Schedule */}
      <section className="rounded-2xl border border-sky-300/16 bg-[#071022]/90 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-cyan-300" />
            <h3 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-cyan-200">
              Suggested Non-Overlapping Schedule
            </h3>
          </div>
          <span className="font-mono text-[10px] text-slate-400">
            Window {formatMinuteOfDay(schedulePlan.preferredWindow.startMinute)}–
            {formatMinuteOfDay(schedulePlan.preferredWindow.endMinute)} · {schedulePlan.breakMinutes}m breaks
          </span>
        </div>

        {schedulePlan.conflicts.length > 0 && (
          <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
            Detected {schedulePlan.conflicts.length} existing calendar overlap(s). Existing events were left untouched.
          </div>
        )}

        {schedulePlan.scheduledBlocks.length === 0 ? (
          <p className="text-xs text-slate-400">No active mission slots placed for today yet.</p>
        ) : (
          <div className="space-y-1.5">
            {schedulePlan.scheduledBlocks.map((slot) => (
              <div
                key={slot.missionId}
                className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-slate-950/60 px-3 py-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-white truncate">{slot.title}</div>
                  <div className="font-mono text-[10px] text-slate-400 uppercase">{slot.category}</div>
                </div>
                <div className="shrink-0 font-mono text-[11px] font-bold text-cyan-200 tabular-nums">
                  {formatMinuteOfDay(slot.startMinute)} – {formatMinuteOfDay(slot.endMinute)}
                </div>
              </div>
            ))}
          </div>
        )}

        {schedulePlan.unscheduledQueue.length > 0 && (
          <div className="pt-2 text-[11px] text-slate-400">
            Unscheduled queue: {schedulePlan.unscheduledQueue.length} item(s) kept safely without altering due dates.
          </div>
        )}
      </section>

      {/* Missed-Mission Recovery */}
      <section className="rounded-2xl border border-rose-400/20 bg-[#100D1E]/90 p-5 space-y-3">
        <div className="flex items-center gap-2">
          <RotateCcw className="h-4 w-4 text-rose-300" />
          <h3 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-rose-200">
            Missed-Mission Recovery ({recoveryItems.length})
          </h3>
        </div>
        {recoveryItems.length === 0 ? (
          <p className="text-xs text-slate-400">Zero overdue missions require recovery right now.</p>
        ) : (
          <div className="space-y-2">
            {recoveryItems.map((item) => {
              const sourceMission = missions.find((m) => m.missionId === item.missionId);
              return (
                <div
                  key={item.missionId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/65 p-3 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5 font-bold text-white">
                      <AlertTriangle className="h-3.5 w-3.5 text-rose-300 shrink-0" />
                      <span className="break-words">{item.title}</span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {item.daysOverdue}d overdue (original: {item.originalDueDate || '—'}) · {item.rationale}
                    </p>
                  </div>
                  {item.canRescheduleSource && item.suggestedDate && sourceMission && (
                    <button
                      type="button"
                      disabled={busyMissionId === item.missionId}
                      onClick={() => onReschedule(sourceMission, item.suggestedDate!)}
                      className="cursor-pointer shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-cyan-300/35 bg-cyan-500/12 px-3 py-1.5 font-mono text-[10px] font-bold uppercase text-cyan-100 hover:bg-cyan-400 hover:text-slate-950 disabled:opacity-50"
                    >
                      <Calendar className="h-3 w-3" />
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
