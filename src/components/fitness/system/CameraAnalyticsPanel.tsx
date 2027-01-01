import React, { useMemo } from 'react';
import type { WorkoutLog } from '../../../lib/fitnessEngine.ts';
import type {
  ExerciseAnalyticsSummary,
  WorkoutCameraAnalyticsSummary,
} from '../../../lib/fitness/camera/movementQualityEngine.ts';
import {
  buildWorkoutProgressTimeline,
  type TimelinePeriodComparison,
} from '../../../lib/fitness/camera/workoutProgressTimeline.ts';
import { ThemeBadge, ThemeButton } from '../../ui/ThemePrimitives.tsx';
import { SystemWindow } from './SystemWindow.tsx';

interface CameraAnalyticsPanelProps {
  workouts: WorkoutLog[];
  todayStr: string;
  latestSession?: WorkoutCameraAnalyticsSummary | null;
  compact?: boolean;
  onDismissLatest?: () => void;
}

function fmtMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  return `${(ms / 1000).toFixed(2)}s`;
}

function fmtPct(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '—';
  return `${Math.round(pct)}%`;
}

function fmtDelta(val: number | null, suffix = ''): string {
  if (val === null || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val}${suffix}`;
}

function trendBadgeTone(
  trend: 'improving' | 'stable' | 'declining' | 'insufficient_data'
): 'success' | 'info' | 'warning' | 'neutral' {
  if (trend === 'improving') return 'success';
  if (trend === 'stable') return 'info';
  if (trend === 'declining') return 'warning';
  return 'neutral';
}

function trendLabel(
  trend: 'improving' | 'stable' | 'declining' | 'insufficient_data'
): string {
  if (trend === 'improving') return 'Improving';
  if (trend === 'stable') return 'Stable';
  if (trend === 'declining') return 'Declining';
  return 'Insufficient data';
}

const ComparisonCard: React.FC<{ title: string; comparison: TimelinePeriodComparison }> = ({
  title,
  comparison,
}) => (
  <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)] space-y-2 text-xs">
    <div className="flex items-center justify-between gap-2">
      <span className="font-bold text-[var(--ff-text-primary)]">{title}</span>
      <ThemeBadge tone={comparison.status === 'ready' ? 'info' : 'neutral'}>
        {comparison.status === 'ready' ? 'Comparable' : 'Insufficient data'}
      </ThemeBadge>
    </div>
    {comparison.status === 'ready' ? (
      <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
        <div>
          <span className="text-[var(--ff-text-muted)] block text-[10px]">Valid Reps Δ</span>
          <span className="font-bold text-[var(--ff-text-primary)]">
            {comparison.currentWindow.totalValidReps} ({fmtDelta(comparison.repsDelta)})
          </span>
        </div>
        <div>
          <span className="text-[var(--ff-text-muted)] block text-[10px]">Hold Time Δ</span>
          <span className="font-bold text-[var(--ff-text-primary)]">
            {comparison.currentWindow.totalValidHoldSeconds}s ({fmtDelta(comparison.holdSecondsDelta, 's')})
          </span>
        </div>
        <div>
          <span className="text-[var(--ff-text-muted)] block text-[10px]">ROM Consistency Δ</span>
          <span className="font-bold text-[var(--ff-text-primary)]">
            {fmtPct(comparison.currentWindow.avgRomConsistencyPct)} (
            {fmtDelta(comparison.romConsistencyDeltaPct, '%')})
          </span>
        </div>
        <div>
          <span className="text-[var(--ff-text-muted)] block text-[10px]">Quality Score Δ</span>
          <span className="font-bold text-[var(--ff-text-primary)]">
            {comparison.currentWindow.avgQualityScore !== null
              ? `${comparison.currentWindow.avgQualityScore}/100`
              : '—'}{' '}
            ({fmtDelta(comparison.qualityScoreDelta)})
          </span>
        </div>
      </div>
    ) : (
      <p className="text-[11px] text-[var(--ff-text-muted)]">{comparison.note}</p>
    )}
  </div>
);

const ExerciseBreakdownRow: React.FC<{ ex: ExerciseAnalyticsSummary }> = ({ ex }) => (
  <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/35 border border-[var(--ff-border-color)] space-y-2 text-xs">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2 min-w-0">
        <span className="font-bold text-[var(--ff-text-primary)] truncate">{ex.exerciseName}</span>
        <ThemeBadge tone="neutral">{ex.mode === 'isometric' ? 'Isometric' : 'Reps'}</ThemeBadge>
        {ex.isCustom && (
          <ThemeBadge tone={ex.validated ? 'success' : 'warning'}>
            {ex.validated ? 'Validated Custom' : 'Unvalidated — no quality score'}
          </ThemeBadge>
        )}
      </div>
      <div className="flex items-center gap-2">
        {ex.avgQualityScore !== null ? (
          <ThemeBadge tone="info">Quality {ex.avgQualityScore}/100</ThemeBadge>
        ) : (
          <ThemeBadge tone="neutral">Quality —</ThemeBadge>
        )}
        <ThemeBadge tone={trendBadgeTone(ex.qualityTrend)}>{trendLabel(ex.qualityTrend)}</ThemeBadge>
      </div>
    </div>

    {ex.mode === 'isometric' ? (
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
        <div>
          <span className="text-[var(--ff-text-muted)] block text-[10px]">Valid Hold</span>
          <span>{ex.totalValidHoldSeconds}s</span>
        </div>
        <div>
          <span className="text-[var(--ff-text-muted)] block text-[10px]">Hold Intervals</span>
          <span>{ex.holdIntervalCount}</span>
        </div>
        <div>
          <span className="text-[var(--ff-text-muted)] block text-[10px]">Hold Interruptions</span>
          <span>{ex.holdInterruptions}</span>
        </div>
        <div>
          <span className="text-[var(--ff-text-muted)] block text-[10px]">Posture Stability</span>
          <span>{fmtPct(ex.avgPostureStabilityPct)}</span>
        </div>
      </div>
    ) : (
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono text-[11px]">
        <div>
          <span className="text-[var(--ff-text-muted)] block text-[10px]">Valid Reps</span>
          <span>{ex.totalValidReps}</span>
        </div>
        <div>
          <span className="text-[var(--ff-text-muted)] block text-[10px]">Avg Duration</span>
          <span>{fmtMs(ex.avgMovementDurationMs)}</span>
        </div>
        <div>
          <span className="text-[var(--ff-text-muted)] block text-[10px]">ROM / Consistency</span>
          <span>
            {fmtPct(ex.avgRomPct)} · {fmtPct(ex.romConsistencyPct)}
          </span>
        </div>
        <div>
          <span className="text-[var(--ff-text-muted)] block text-[10px]">L/R Symmetry</span>
          <span>{fmtPct(ex.avgSymmetryPct)}</span>
        </div>
        <div>
          <span className="text-[var(--ff-text-muted)] block text-[10px]">Posture Stability</span>
          <span>{fmtPct(ex.avgPostureStabilityPct)}</span>
        </div>
      </div>
    )}

    {(ex.avgEccentricMs !== null || ex.avgConcentricMs !== null || ex.detectionInterruptions > 0) && (
      <div className="flex flex-wrap gap-3 text-[10px] font-mono text-[var(--ff-text-muted)]">
        {ex.avgEccentricMs !== null && <span>Eccentric: {fmtMs(ex.avgEccentricMs)}</span>}
        {ex.avgConcentricMs !== null && <span>Concentric: {fmtMs(ex.avgConcentricMs)}</span>}
        {ex.repToRepVariationMs !== null && (
          <span>Rep-to-Rep SD: {fmtMs(ex.repToRepVariationMs)}</span>
        )}
        <span>Tracking Reliability: {fmtPct(ex.avgLandmarkReliabilityPct)}</span>
        <span>Interruptions: {ex.detectionInterruptions}</span>
      </div>
    )}
  </div>
);

export const CameraAnalyticsPanel: React.FC<CameraAnalyticsPanelProps> = ({
  workouts,
  todayStr,
  latestSession = null,
  compact = false,
  onDismissLatest,
}) => {
  const timeline = useMemo(
    () => buildWorkoutProgressTimeline(workouts, todayStr),
    [workouts, todayStr]
  );

  const activeSummary: WorkoutCameraAnalyticsSummary | null = useMemo(() => {
    if (latestSession) return latestSession;
    const latestLogged = workouts.find((w) => Boolean(w.cameraAnalytics));
    return latestLogged?.cameraAnalytics ?? null;
  }, [latestSession, workouts]);

  if (!activeSummary && timeline.totalCameraSessions === 0) {
    if (compact) return null;
    return (
      <SystemWindow
        className="p-5 space-y-2 text-xs"
        label="Camera Movement Intelligence · Progress Timeline"
      >
        <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
          Camera Movement Analytics &amp; Progress Timeline
        </h4>
        <p className="text-[var(--ff-text-muted)]">
          Insufficient data: complete a Camera-Assisted Workout in the Train tab to record
          rep-by-rep movement quality, ROM consistency, tracking reliability, and 7d/30d progress
          comparisons.
        </p>
      </SystemWindow>
    );
  }

  return (
    <SystemWindow
      className="p-5 space-y-4 text-xs"
      label={
        compact
          ? 'Camera Workout Completed · Movement Quality Summary'
          : 'Camera Movement Intelligence · Analytics & Progress Timeline'
      }
      rightSlot={
        compact && onDismissLatest ? (
          <ThemeButton variant="secondary" size="sm" onClick={onDismissLatest}>
            Dismiss
          </ThemeButton>
        ) : (
          <ThemeBadge tone="info">
            {timeline.totalCameraSessions} Camera Session{timeline.totalCameraSessions === 1 ? '' : 's'}
          </ThemeBadge>
        )
      }
    >
      {activeSummary && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                {compact ? 'Latest Camera Session Analytics' : 'Most Recent Camera Session'}
              </h4>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Biomechanical movement observations only — not medical or injury advice.
              </p>
            </div>
            <ThemeBadge tone={trendBadgeTone(activeSummary.qualityTrend)}>
              Trend: {trendLabel(activeSummary.qualityTrend)}
            </ThemeBadge>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 font-mono">
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Valid Reps</div>
              <div className="text-base font-bold text-[var(--ff-text-primary)]">
                {activeSummary.totalValidReps}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Valid Holds</div>
              <div className="text-base font-bold text-[var(--ff-text-primary)]">
                {activeSummary.totalValidHoldSeconds}s
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Avg Duration</div>
              <div className="text-base font-bold text-[var(--ff-text-primary)]">
                {fmtMs(activeSummary.avgMovementDurationMs)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">ROM Consistency</div>
              <div className="text-base font-bold text-[var(--ff-text-primary)]">
                {fmtPct(activeSummary.romConsistencyPct)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Quality Trend</div>
              <div className="text-xs font-bold text-[var(--ff-text-primary)] mt-1">
                {trendLabel(activeSummary.qualityTrend)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Reliability</div>
              <div className="text-base font-bold text-[var(--ff-text-primary)]">
                {fmtPct(activeSummary.trackingReliabilityPct)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] text-[var(--ff-text-muted)]">Interruptions</div>
              <div className="text-base font-bold text-[var(--ff-text-primary)]">
                {activeSummary.detectionInterruptions}
              </div>
            </div>
          </div>

          {activeSummary.exercises.length > 0 && (
            <div className="space-y-2">
              {activeSummary.exercises.map((ex) => (
                <ExerciseBreakdownRow key={ex.exerciseId} ex={ex} />
              ))}
            </div>
          )}

          {activeSummary.performanceTelemetry && (
            <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/30 border border-[var(--ff-border-color)] flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px] text-[var(--ff-text-muted)]">
              <span>
                Effective FPS: {activeSummary.performanceTelemetry.effectiveFps}
              </span>
              <span>
                Inference Avg/P95: {activeSummary.performanceTelemetry.avgInferenceMs ?? '—'}ms /{' '}
                {activeSummary.performanceTelemetry.p95InferenceMs ?? '—'}ms
              </span>
              <span>
                Skipped/Dropped: {activeSummary.performanceTelemetry.skippedFrames}/
                {activeSummary.performanceTelemetry.droppedFrames}
              </span>
              <span>
                Overlaps Prevented: {activeSummary.performanceTelemetry.overlapsPrevented}
              </span>
              <span>
                UI Overhead: {activeSummary.performanceTelemetry.avgUiRenderOverheadMs ?? '—'}ms
              </span>
            </div>
          )}
        </div>
      )}

      {!compact && (
        <div className="space-y-3 pt-2 border-t border-[var(--ff-border-color)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Historical Progress Timeline
            </h4>
            <ThemeBadge tone={trendBadgeTone(timeline.longTermTrend.status)}>
              Long-Term: {trendLabel(timeline.longTermTrend.status)}
            </ThemeBadge>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <ComparisonCard title="7-Day Comparison" comparison={timeline.comparison7d} />
            <ComparisonCard title="30-Day Comparison" comparison={timeline.comparison30d} />
          </div>

          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/35 border border-[var(--ff-border-color)] space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[var(--ff-text-primary)]">Longer-Term Trend</span>
              <span className="font-mono text-[10px] text-[var(--ff-text-muted)]">
                {timeline.longTermTrend.sessionsAnalyzed} session(s) ·{' '}
                {timeline.longTermTrend.spanDays}d span
              </span>
            </div>
            <p className="text-[11px] text-[var(--ff-text-muted)]">{timeline.longTermTrend.note}</p>
            {timeline.longTermTrend.status !== 'insufficient_data' && (
              <div className="flex gap-4 font-mono text-[11px] text-[var(--ff-text-primary)]">
                <span>Quality Δ: {fmtDelta(timeline.longTermTrend.qualityDelta)}</span>
                <span>
                  ROM Consistency Δ: {fmtDelta(timeline.longTermTrend.romConsistencyDelta, '%')}
                </span>
              </div>
            )}
          </div>

          {timeline.recentSessions.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ff-text-muted)]">
                Recent Camera Sessions
              </div>
              {timeline.recentSessions.map((s) => (
                <div
                  key={s.workoutId}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--ff-surface-muted)]/35 font-mono text-[11px]"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-[var(--ff-text-primary)]">{s.title}</span>
                    <span className="text-[var(--ff-text-muted)] ml-2">{s.date}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[10px] text-[var(--ff-text-secondary)]">
                    <span>{s.totalValidReps} reps</span>
                    {s.totalValidHoldSeconds > 0 && <span>{s.totalValidHoldSeconds}s hold</span>}
                    <span>ROM {fmtPct(s.romConsistencyPct)}</span>
                    <span>Rel {fmtPct(s.trackingReliabilityPct)}</span>
                    <span>Int {s.detectionInterruptions}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </SystemWindow>
  );
};
