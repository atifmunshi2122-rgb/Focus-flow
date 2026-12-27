import React from 'react';
import {
  BatteryLow,
  BatteryMedium,
  BatteryFull,
  GraduationCap,
  HeartHandshake,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type {
  ContextIntelligencePreferences,
  DayProfileId,
  EnergyAdaptationSummary,
  EnergyLevel,
  ExamModeReport,
  RestProtectionSummary,
  RolloutFlags,
  ShadowDiscrepancyReport,
} from '../types/contextIntelligence.types.ts';
import { DAY_PROFILE_ORDER, DEFAULT_DAY_PROFILES } from '../engine/dayProfiles.ts';

function fmtMins(m: number): string {
  if (!m || m <= 0) return '0m';
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return h > 0 ? (rem > 0 ? `${h}h ${rem}m` : `${h}h`) : `${rem}m`;
}

export const ContextAndRolloutPanel: React.FC<{
  examMode: ExamModeReport;
  contextPrefs: ContextIntelligencePreferences;
  energyAdaptation: EnergyAdaptationSummary;
  restProtection: RestProtectionSummary;
  rolloutFlags: RolloutFlags;
  shadowDiagnostics: ShadowDiscrepancyReport;
  onUpdateContext: (patch: Partial<ContextIntelligencePreferences>) => void;
  onUpdateRollout: (patch: Partial<Omit<RolloutFlags, 'updatedAt'>>) => void;
  onRollbackToShadow: () => void;
}> = ({
  examMode,
  contextPrefs,
  energyAdaptation,
  restProtection,
  rolloutFlags,
  shadowDiagnostics,
  onUpdateContext,
  onUpdateRollout,
  onRollbackToShadow,
}) => {
  return (
    <div className="space-y-4">
      {/* 1. EXAM MODE */}
      <section className="rounded-2xl border border-indigo-400/25 bg-[#0A1026]/90 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GraduationCap className="h-4 w-4 text-indigo-300" aria-hidden="true" />
            <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-indigo-200">
              Exam Mode (Study OS Integration)
            </h2>
          </div>
          <span
            className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
              examMode.active
                ? 'border-indigo-300/45 bg-indigo-500/20 text-indigo-100'
                : 'border-white/15 bg-slate-900 text-slate-300'
            }`}
          >
            {examMode.active ? 'Active' : 'Normal Schedule'}
          </span>
        </div>
        <p className="text-xs text-slate-300">{examMode.statusNote}</p>

        {examMode.exams.length > 0 && (
          <div className="space-y-2">
            {examMode.exams.map((ex) => (
              <div key={ex.examId} className="rounded-xl border border-white/10 bg-slate-950/60 p-3 text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-white">{ex.title}</span>
                  <span className="font-mono text-[11px] font-bold text-indigo-200 tabular-nums">
                    {ex.daysRemaining === 0 ? 'Exam Day' : `${ex.daysRemaining}d left`} · {ex.examDate}
                  </span>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px] text-slate-400">
                  <span>Theory left: {ex.incompleteTheoryCount}</span>
                  <span>Practice left: {ex.incompletePracticeCount}</span>
                  <span>PYQ left: {ex.incompletePyqCount}</span>
                  <span>Revisions due: {ex.dueRevisionsCount + ex.overdueRevisionsCount}</span>
                  <span className="text-cyan-200">
                    Est. {fmtMins(ex.estimatedRemainingMinutes)} ({fmtMins(ex.suggestedDailyMinutes)}/day)
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2. DAY PROFILES */}
      <section className="rounded-2xl border border-sky-300/16 bg-[#071022]/90 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-cyan-200">
            Day Profile
          </h2>
          <span className="font-mono text-[10px] text-slate-400">
            Never alters existing task deadlines
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {DAY_PROFILE_ORDER.map((id: DayProfileId) => {
            const p = DEFAULT_DAY_PROFILES[id];
            const selected = contextPrefs.activeDayProfile === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={selected}
                onClick={() => onUpdateContext({ activeDayProfile: id })}
                className={`cursor-pointer rounded-xl border p-3 text-left text-xs transition focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${
                  selected
                    ? 'border-cyan-300/55 bg-cyan-500/15 text-white'
                    : 'border-white/10 bg-slate-950/55 text-slate-300 hover:border-cyan-300/30'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">{p.label}</span>
                  <span className="font-mono text-[10px] text-cyan-200">{p.availableMinutes}m</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{p.description}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. ENERGY-AWARE PLANNING & 4. RECOVERY / REST PROTECTION */}
      <section className="rounded-2xl border border-emerald-400/20 bg-[#071626]/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HeartHandshake className="h-4 w-4 text-emerald-300" aria-hidden="true" />
            <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-emerald-200">
              Energy-Aware Planning &amp; Rest Protection
            </h2>
          </div>
          <span className="font-mono text-[10px] text-slate-400">
            User-selected only · No medical inference
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'low', label: 'Low Energy', icon: BatteryLow },
              { id: 'normal', label: 'Normal Energy', icon: BatteryMedium },
              { id: 'high', label: 'High Energy', icon: BatteryFull },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = contextPrefs.energyLevel === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => onUpdateContext({ energyLevel: id as EnergyLevel })}
                className={`cursor-pointer inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-[11px] font-bold uppercase transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
                  active
                    ? 'border-emerald-300/55 bg-emerald-500/20 text-emerald-100'
                    : 'border-white/15 bg-slate-950/60 text-slate-300 hover:border-emerald-300/35'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>

        <p className="text-xs text-slate-300">{energyAdaptation.orderingNote}</p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-slate-400">Workload Buffer (%)</span>
            <input
              type="number"
              min={0}
              max={50}
              value={contextPrefs.workloadBufferPercent}
              onChange={(e) =>
                onUpdateContext({ workloadBufferPercent: Number(e.target.value) || 0 })
              }
              className="w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">Sleep Start Hour (24h)</span>
            <input
              type="number"
              min={18}
              max={23}
              value={contextPrefs.sleepStartHour}
              onChange={(e) => onUpdateContext({ sleepStartHour: Number(e.target.value) || 23 })}
              className="w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">Sleep End / Wake Hour</span>
            <input
              type="number"
              min={4}
              max={12}
              value={contextPrefs.sleepEndHour}
              onChange={(e) => onUpdateContext({ sleepEndHour: Number(e.target.value) || 7 })}
              className="w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white"
            />
          </label>
        </div>

        <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3 text-xs space-y-1">
          <div className="text-emerald-200">{restProtection.restProtectionNote}</div>
          <div className="font-mono text-[10px] text-slate-400">
            Buffered capacity: {fmtMins(restProtection.bufferedCapacityMinutes)} · Window:{' '}
            {restProtection.clampedWindowStartHour}:00–{restProtection.clampedWindowEndHour}:00 · Breaks:{' '}
            {restProtection.breakMinutes}m
          </div>
          {restProtection.overworkWarning && (
            <p className="text-amber-200 pt-1">{restProtection.overworkWarning}</p>
          )}
        </div>
      </section>

      {/* 6. SAFE ROLLOUT & SHADOW MODE */}
      <section className="rounded-2xl border border-amber-400/25 bg-[#121021]/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {rolloutFlags.shadowMode ? (
              <ShieldAlert className="h-4 w-4 text-amber-300" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-4 w-4 text-emerald-300" aria-hidden="true" />
            )}
            <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-amber-200">
              Safe Rollout &amp; Shadow Mode Controls
            </h2>
          </div>
          <button
            type="button"
            onClick={onRollbackToShadow}
            className="cursor-pointer inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/15 px-3 py-1 font-mono text-[10px] font-bold uppercase text-rose-100 hover:bg-rose-500/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Rollback to Shadow Mode
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          {(
            [
              { key: 'shadowMode', label: 'Shadow Preview (Read-Only, 0 writes / 0 XP)' },
              { key: 'missionBoardEnabled', label: 'Enable Interactive Mission Board' },
              { key: 'completionBridgeEnabled', label: 'Enable Source Completion & XP Bridge' },
              { key: 'schedulingAutomationEnabled', label: 'Enable Explicit Rescheduling Actions' },
            ] as const
          ).map((item) => (
            <label
              key={item.key}
              className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2.5"
            >
              <input
                type="checkbox"
                checked={rolloutFlags[item.key]}
                onChange={(e) => onUpdateRollout({ [item.key]: e.target.checked })}
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>

        {/* Discrepancy Diagnostics */}
        <div className="rounded-xl border border-white/10 bg-slate-950/65 p-3 text-xs space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-bold uppercase text-cyan-200">
              Shadow Parity Diagnostics
            </span>
            <span
              className={`font-mono text-[10px] font-bold uppercase ${
                shadowDiagnostics.status === 'aligned' ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {shadowDiagnostics.status.replace('_', ' ')}
            </span>
          </div>
          <div className="font-mono text-[10px] text-slate-400">
            Tasks: {shadowDiagnostics.boardTaskMissionCount}/{shadowDiagnostics.sourceTaskCount} · Due revisions:{' '}
            {shadowDiagnostics.boardRevisionMissionCount}/{shadowDiagnostics.sourceStudyRevisionDueCount} · Duplicates:{' '}
            {shadowDiagnostics.duplicateSourceKeys.length} · Mismatched deadlines:{' '}
            {shadowDiagnostics.mismatchedDeadlines.length} · Source writes: 0 · XP side effects: 0
          </div>
        </div>
      </section>
    </div>
  );
};
