import React from 'react';
import { BarChart3 } from 'lucide-react';
import type { WeeklyPerformanceReport as WeeklyReportData } from '../types/scheduling.types.ts';

export const WeeklyPerformanceReport: React.FC<{
  report: WeeklyReportData | null;
}> = ({ report }) => {
  if (!report) {
    return (
      <div className="rounded-2xl border border-white/10 bg-[#071022]/85 p-6 text-center text-xs text-slate-400">
        Refresh the board to generate your 7-day real-data performance report.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-sky-300/16 bg-[#071022]/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-cyan-300" />
            <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-cyan-200">
              Weekly Performance Report
            </h2>
          </div>
          <span className="font-mono text-[10px] text-slate-400">
            {report.windowStartDate} → {report.windowEndDate} ({report.timezone})
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl border border-sky-400/20 bg-slate-950/60 p-3.5 space-y-1">
            <div className="font-mono text-[10px] font-bold uppercase text-sky-300">Tasks</div>
            <div className="text-xl font-black text-white tabular-nums">
              {report.tasks.completedInWindow} completed
            </div>
            <div className="text-[11px] text-slate-400">
              {report.tasks.overdueNow} overdue · On-time:{' '}
              {report.tasks.onTimeRate !== null ? `${report.tasks.onTimeRate}%` : '—'}
            </div>
          </div>

          <div className="rounded-xl border border-indigo-400/20 bg-slate-950/60 p-3.5 space-y-1">
            <div className="font-mono text-[10px] font-bold uppercase text-indigo-300">Study OS</div>
            <div className="text-xl font-black text-white tabular-nums">
              {report.study.topicsFullyCompleted} mastered
            </div>
            <div className="text-[11px] text-slate-400">
              T:{report.study.theoryDone} · P:{report.study.practiceDone} · PYQ:{report.study.pyqDone} ·{' '}
              {report.study.revisionsCompletedInWindow} rev
            </div>
          </div>

          <div className="rounded-xl border border-emerald-400/20 bg-slate-950/60 p-3.5 space-y-1">
            <div className="font-mono text-[10px] font-bold uppercase text-emerald-300">Life OS</div>
            <div className="text-xl font-black text-white tabular-nums">
              {report.lifeOS.habitCompletionRate !== null ? `${report.lifeOS.habitCompletionRate}%` : '—'} habits
            </div>
            <div className="text-[11px] text-slate-400">
              {report.lifeOS.habitCheckInsInWindow} check-ins · {report.lifeOS.healthCompletedInWindow} health ·{' '}
              {report.lifeOS.maintenanceCompletedInWindow} maint.
            </div>
          </div>

          <div className="rounded-xl border border-amber-400/20 bg-slate-950/60 p-3.5 space-y-1">
            <div className="font-mono text-[10px] font-bold uppercase text-amber-300">Hunter System</div>
            <div className="text-xl font-black text-white tabular-nums">
              {report.hunter.confirmedTotalXp !== null
                ? `${report.hunter.confirmedTotalXp.toLocaleString('en-US')} XP`
                : '—'}
            </div>
            <div className="text-[11px] text-slate-400">
              {report.hunter.questsCompletedInWindow} quests done · Rank:{' '}
              {report.hunter.rankStageId ? report.hunter.rankStageId.replace(/_/g, ' ') : '—'}
            </div>
          </div>
        </div>

        {/* 7-Day Real Activity Trend */}
        <div className="space-y-2">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">
            7-Day Trend (Confirmed Completions)
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {report.dailyTrend.map((day) => {
              const total = day.tasksCompleted + day.habitCheckIns + day.healthAndMaintDone;
              const barPct = Math.min(100, total * 16);
              return (
                <div
                  key={day.dateStr}
                  className="flex flex-col items-center gap-1 rounded-lg border border-white/6 bg-slate-950/55 p-2"
                  title={`${day.dateStr}: ${day.tasksCompleted} tasks, ${day.habitCheckIns} habits, ${day.healthAndMaintDone} health/maint`}
                >
                  <div className="flex h-12 w-full items-end justify-center">
                    <div
                      className="w-3 rounded-t bg-cyan-400/80 transition-all"
                      style={{ height: `${Math.max(total > 0 ? 12 : 2, barPct)}%` }}
                    />
                  </div>
                  <span className="font-mono text-[10px] font-bold text-slate-200 tabular-nums">
                    {total}
                  </span>
                  <span className="font-mono text-[9px] text-slate-500">
                    {day.dateStr.slice(8)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5 rounded-xl border border-white/8 bg-slate-950/55 p-3.5">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-cyan-300">
            Suggested Adjustments
          </div>
          <ul className="space-y-1 text-xs text-slate-300 list-disc list-inside">
            {report.suggestedAdjustments.map((tip, i) => (
              <li key={i}>{tip}</li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
};
