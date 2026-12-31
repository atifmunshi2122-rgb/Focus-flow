import React, { useMemo, useState } from 'react';
import type { FitnessStore } from '../../../lib/fitnessEngine.ts';
import type { WorkoutSessionLog } from '../../../lib/homeWorkoutEngine.ts';
import type { HealthSystemState } from '../../../lib/fitness/healthSystemEngine.ts';
import {
  buildGrowthTimeline,
  buildMuscleIntelligence,
  buildWeeklyHunterReport,
  evaluateHunterReadiness,
  INTELLIGENCE_FORMULA_VERSION,
  predictNextMilestones,
  type GrowthTimelineEventType,
} from '../../../lib/fitness/systemIntelligenceEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../../ui/ThemePrimitives.tsx';

interface SystemIntelligencePanelProps {
  todayStr: string;
  fitnessStore: FitnessStore;
  homeSessions: WorkoutSessionLog[];
  systemState: HealthSystemState;
  consistencyStreak: number;
  totalQuestsCompletedEver: number;
  prCount: number;
}

export const SystemIntelligencePanel: React.FC<SystemIntelligencePanelProps> = ({
  todayStr,
  fitnessStore,
  homeSessions,
  systemState,
  consistencyStreak,
  totalQuestsCompletedEver,
  prCount,
}) => {
  const [muscleWindow, setMuscleWindow] = useState<7 | 30 | 90>(30);
  const [timelineFilter, setTimelineFilter] = useState<GrowthTimelineEventType | 'all'>('all');

  const readiness = useMemo(
    () =>
      evaluateHunterReadiness({
        todayStr,
        workouts: fitnessStore.workouts,
        dailyLogs: Object.values(fitnessStore.dailyLogs || {}),
        feedback: systemState.workoutFeedback,
        plannedDaysPerWeek: systemState.profile.trainingDaysPerWeek,
      }),
    [todayStr, fitnessStore.workouts, fitnessStore.dailyLogs, systemState.workoutFeedback, systemState.profile.trainingDaysPerWeek]
  );

  const muscleReport = useMemo(
    () =>
      buildMuscleIntelligence({
        todayStr,
        windowDays: muscleWindow,
        workouts: fitnessStore.workouts,
        homeSessions,
        feedback: systemState.workoutFeedback,
      }),
    [todayStr, muscleWindow, fitnessStore.workouts, homeSessions, systemState.workoutFeedback]
  );

  const weeklyReport = useMemo(
    () =>
      buildWeeklyHunterReport({
        todayStr,
        fitnessStore,
        systemState,
        prCount,
      }),
    [todayStr, fitnessStore, systemState, prCount]
  );

  const milestones = useMemo(
    () =>
      predictNextMilestones({
        workoutsCount: fitnessStore.workouts.length + homeSessions.length,
        workoutsPerWeekPace: Math.max(1, weeklyReport.completedWorkouts),
        streakDays: consistencyStreak,
        questsCompletedCount: totalQuestsCompletedEver,
        defeatedBossIds: systemState.defeatedBossIds,
      }),
    [fitnessStore.workouts.length, homeSessions.length, weeklyReport.completedWorkouts, consistencyStreak, totalQuestsCompletedEver, systemState.defeatedBossIds]
  );

  const timeline = useMemo(() => {
    const all = buildGrowthTimeline({
      workouts: fitnessStore.workouts,
      weightHistory: fitnessStore.weightHistory,
      systemState,
      limit: 20,
    });
    return timelineFilter === 'all' ? all : all.filter((e) => e.type === timelineFilter);
  }, [fitnessStore.workouts, fitnessStore.weightHistory, systemState, timelineFilter]);

  const readinessTone =
    readiness.band === 'optimal'
      ? 'success'
      : readiness.band === 'moderate'
      ? 'info'
      : readiness.band === 'recover'
      ? 'warning'
      : 'neutral';

  return (
    <div className="space-y-4">
      {/* Hunter Readiness + Weekly Hunter Report */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ThemeCard className="p-5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Hunter Readiness
              </h4>
              <p className="text-[11px] font-mono text-[var(--ff-text-muted)]">
                Formula {INTELLIGENCE_FORMULA_VERSION} · Non-medical estimate
              </p>
            </div>
            <ThemeBadge tone={readinessTone}>
              {readiness.available && readiness.score !== null
                ? `${readiness.score}/100 · ${readiness.band.toUpperCase()}`
                : 'Insufficient Data'}
            </ThemeBadge>
          </div>
          <div className="space-y-1.5">
            {readiness.factors.map((f) => (
              <div
                key={f.key}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)]/35"
              >
                <span className="text-[var(--ff-text-primary)]">{f.label}</span>
                <span className="font-mono text-[11px] text-[var(--ff-text-muted)]">
                  {f.score !== null ? `${f.score}/100` : 'N/A'} · {f.detail}
                </span>
              </div>
            ))}
          </div>
          <div className="space-y-1 pt-1">
            {readiness.reasons.map((r, i) => (
              <p key={i} className="text-[11px] text-[var(--ff-text-secondary)]">
                • {r}
              </p>
            ))}
            <p className="text-[10px] text-[var(--ff-text-muted)] italic">
              {readiness.nonMedicalNotice}
            </p>
          </div>
        </ThemeCard>

        <ThemeCard className="p-5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Weekly Hunter Report
              </h4>
              <p className="text-[11px] font-mono text-[var(--ff-text-muted)]">
                {weeklyReport.dateRange}
              </p>
            </div>
            <ThemeBadge tone="info">{weeklyReport.serverConfirmedXpLabel}</ThemeBadge>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Workouts</div>
              <div className="text-base font-mono font-bold">
                {weeklyReport.completedWorkouts}/{weeklyReport.plannedWorkouts}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Volume</div>
              <div className="text-base font-mono font-bold">{weeklyReport.totalVolume}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">PRs / Adherence</div>
              <div className="text-base font-mono font-bold">
                {weeklyReport.prCount} · {weeklyReport.adherencePct}%
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Duration</div>
              <div className="text-base font-mono font-bold">{weeklyReport.totalMinutes}m</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Quests Claimed</div>
              <div className="text-base font-mono font-bold">{weeklyReport.questsClaimedLast7Days}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Local Tokens</div>
              <div className="text-base font-mono font-bold">+{weeklyReport.confirmedLocalTokens}</div>
            </div>
          </div>
          <p className="text-[11px] text-[var(--ff-text-muted)]">
            Recovery Feedback: <strong className="text-[var(--ff-text-primary)]">{weeklyReport.recoverySummary}</strong>
          </p>
        </ThemeCard>
      </div>

      {/* Muscle Intelligence */}
      <ThemeCard className="p-5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Muscle Intelligence ({muscleReport.totalSessions} sessions)
            </h4>
            <p className="text-[11px] font-mono text-[var(--ff-text-muted)]">
              {muscleReport.dateRange} · Formula {muscleReport.formulaVersion}
            </p>
          </div>
          <div className="flex gap-1.5" role="group" aria-label="Muscle intelligence window">
            {([7, 30, 90] as const).map((days) => (
              <ThemeButton
                key={days}
                variant={muscleWindow === days ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setMuscleWindow(days)}
              >
                {days}d
              </ThemeButton>
            ))}
          </div>
        </div>

        {muscleReport.items.length === 0 ? (
          <p className="text-[11px] text-[var(--ff-text-muted)]">
            No muscle-mapped sessions logged in this {muscleWindow}-day window.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[var(--ff-border-color)]">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-[var(--ff-surface-muted)]/50 font-mono text-[10px] uppercase text-[var(--ff-text-muted)]">
                <tr>
                  <th className="px-2.5 py-1.5">Muscle Group</th>
                  <th className="px-2.5 py-1.5">Sessions</th>
                  <th className="px-2.5 py-1.5">Share</th>
                  <th className="px-2.5 py-1.5">Workload</th>
                  <th className="px-2.5 py-1.5">Last Trained</th>
                  <th className="px-2.5 py-1.5">Pattern</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ff-border-color)]/60">
                {muscleReport.items.map((item) => (
                  <tr key={item.muscle}>
                    <td className="px-2.5 py-1.5 font-semibold capitalize text-[var(--ff-text-primary)]">
                      {item.muscle}
                    </td>
                    <td className="px-2.5 py-1.5 font-mono">{item.sessions}</td>
                    <td className="px-2.5 py-1.5 font-mono">{item.sharePct}%</td>
                    <td className="px-2.5 py-1.5 font-mono">{item.estimatedWorkload}</td>
                    <td className="px-2.5 py-1.5 font-mono text-[var(--ff-text-muted)]">
                      {item.lastTrainedDate || '—'}
                    </td>
                    <td className="px-2.5 py-1.5">
                      <ThemeBadge
                        tone={
                          item.status === 'overrepresented'
                            ? 'warning'
                            : item.status === 'underrepresented'
                            ? 'info'
                            : 'success'
                        }
                      >
                        {item.status}
                      </ThemeBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="space-y-1">
          {muscleReport.recommendations.map((rec, i) => (
            <p key={i} className="text-[11px] text-[var(--ff-text-secondary)]">
              • {rec}
            </p>
          ))}
        </div>
      </ThemeCard>

      {/* Milestone Predictions (Read-Only) + Growth Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ThemeCard className="p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Next Milestone Predictions
            </h4>
            <ThemeBadge tone="neutral">Read-Only Forecast</ThemeBadge>
          </div>
          <div className="space-y-2">
            {milestones.map((m) => (
              <div
                key={m.id}
                className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/35 border border-[var(--ff-border-color)] space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--ff-text-primary)]">{m.label}</span>
                  <span className="font-mono text-[11px] text-[var(--ff-accent-text)]">
                    {m.current}/{m.target} ({m.progressPct}%)
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--ff-accent)]"
                    style={{ width: `${m.progressPct}%` }}
                  />
                </div>
                <div className="text-[10px] text-[var(--ff-text-muted)] font-mono">
                  {m.remaining} remaining
                  {m.estimatedDaysAway !== null ? ` · Est. ~${m.estimatedDaysAway}d at current pace` : ''}
                </div>
              </div>
            ))}
          </div>
        </ThemeCard>

        <ThemeCard className="p-5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Growth Timeline
            </h4>
            <select
              aria-label="Filter growth timeline"
              value={timelineFilter}
              onChange={(e) => setTimelineFilter(e.target.value as GrowthTimelineEventType | 'all')}
              className="h-8 rounded-lg px-2 text-[11px] ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            >
              <option value="all">All Events</option>
              <option value="workout">Workouts</option>
              <option value="benchmark">Benchmarks</option>
              <option value="weight">Weight</option>
              <option value="recovery">Recovery</option>
              <option value="boss">Boss Clears</option>
            </select>
          </div>
          {timeline.length === 0 ? (
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              No recorded events match this filter yet.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-72 overflow-y-auto">
              {timeline.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--ff-surface-muted)]/35 border border-[var(--ff-border-color)]/60"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[var(--ff-text-primary)] truncate">
                      {ev.title}
                    </div>
                    <div className="text-[10px] font-mono text-[var(--ff-text-muted)]">
                      {ev.date} · {ev.source}
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-[var(--ff-accent-text)] shrink-0">
                    {ev.metric}
                  </span>
                </div>
              ))}
            </div>
          )}
        </ThemeCard>
      </div>
    </div>
  );
};
