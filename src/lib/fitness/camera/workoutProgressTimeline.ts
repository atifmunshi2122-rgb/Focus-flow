import { addDays } from '../../dateTime.ts';
import type { WorkoutLog } from '../../fitnessEngine.ts';

export interface TimelineWindowMetrics {
  sessionCount: number;
  totalValidReps: number;
  totalValidHoldSeconds: number;
  avgMovementDurationMs: number | null;
  avgRomConsistencyPct: number | null;
  avgQualityScore: number | null;
  avgTrackingReliabilityPct: number | null;
}

export interface TimelinePeriodComparison {
  status: 'ready' | 'insufficient_data';
  currentWindow: TimelineWindowMetrics;
  previousWindow: TimelineWindowMetrics;
  repsDelta: number | null;
  holdSecondsDelta: number | null;
  romConsistencyDeltaPct: number | null;
  qualityScoreDelta: number | null;
  note: string;
}

export interface RecentCameraSessionEntry {
  workoutId: string;
  date: string;
  title: string;
  totalValidReps: number;
  totalValidHoldSeconds: number;
  avgMovementDurationMs: number | null;
  romConsistencyPct: number | null;
  trackingReliabilityPct: number | null;
  avgQualityScore: number | null;
  detectionInterruptions: number;
  qualityTrend: 'improving' | 'stable' | 'declining' | 'insufficient_data';
}

export interface LongTermProgressTrend {
  status: 'improving' | 'stable' | 'declining' | 'insufficient_data';
  sessionsAnalyzed: number;
  spanDays: number;
  qualityDelta: number | null;
  romConsistencyDelta: number | null;
  note: string;
}

export interface WorkoutProgressTimeline {
  totalCameraSessions: number;
  recentSessions: RecentCameraSessionEntry[];
  comparison7d: TimelinePeriodComparison;
  comparison30d: TimelinePeriodComparison;
  longTermTrend: LongTermProgressTrend;
}

function meanOrNull(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

function extractSessionQualityScore(log: WorkoutLog): number | null {
  const analytics = log.cameraAnalytics;
  if (!analytics || !Array.isArray(analytics.exercises)) return null;
  const scores = analytics.exercises
    .map((e) => e.avgQualityScore)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const avg = meanOrNull(scores);
  return avg !== null ? Math.round(avg) : null;
}

function summarizeWindow(logs: WorkoutLog[]): TimelineWindowMetrics {
  const sessionCount = logs.length;
  let totalValidReps = 0;
  let totalValidHoldSeconds = 0;
  const durations: number[] = [];
  const romConsistencies: number[] = [];
  const qualityScores: number[] = [];
  const reliabilities: number[] = [];

  for (const log of logs) {
    const a = log.cameraAnalytics;
    if (!a) continue;
    totalValidReps += a.totalValidReps;
    totalValidHoldSeconds += a.totalValidHoldSeconds;
    if (typeof a.avgMovementDurationMs === 'number') durations.push(a.avgMovementDurationMs);
    if (typeof a.romConsistencyPct === 'number') romConsistencies.push(a.romConsistencyPct);
    if (typeof a.trackingReliabilityPct === 'number') reliabilities.push(a.trackingReliabilityPct);
    const q = extractSessionQualityScore(log);
    if (q !== null) qualityScores.push(q);
  }

  const avgDur = meanOrNull(durations);
  const avgRom = meanOrNull(romConsistencies);
  const avgQual = meanOrNull(qualityScores);
  const avgRel = meanOrNull(reliabilities);

  return {
    sessionCount,
    totalValidReps,
    totalValidHoldSeconds,
    avgMovementDurationMs: avgDur !== null ? Math.round(avgDur) : null,
    avgRomConsistencyPct: avgRom !== null ? Math.round(avgRom) : null,
    avgQualityScore: avgQual !== null ? Math.round(avgQual) : null,
    avgTrackingReliabilityPct: avgRel !== null ? Math.round(avgRel) : null,
  };
}

function buildWindowComparison(
  cameraLogs: WorkoutLog[],
  todayStr: string,
  days: number
): TimelinePeriodComparison {
  const currentStart = addDays(todayStr, -(days - 1));
  const prevStart = addDays(todayStr, -(days * 2 - 1));
  const prevEnd = addDays(todayStr, -days);

  const currentLogs = cameraLogs.filter((w) => w.date >= currentStart && w.date <= todayStr);
  const prevLogs = cameraLogs.filter((w) => w.date >= prevStart && w.date <= prevEnd);

  const currentWindow = summarizeWindow(currentLogs);
  const previousWindow = summarizeWindow(prevLogs);

  if (currentWindow.sessionCount === 0 || previousWindow.sessionCount === 0) {
    const note =
      currentWindow.sessionCount === 0 && previousWindow.sessionCount === 0
        ? `Insufficient data: no camera workouts recorded in the last ${days * 2} days.`
        : previousWindow.sessionCount === 0
        ? `Insufficient baseline data: ${currentWindow.sessionCount} session(s) in current ${days}d window, none in prior ${days}d.`
        : `No camera workouts in current ${days}d window (${previousWindow.sessionCount} in prior ${days}d).`;
    return {
      status: 'insufficient_data',
      currentWindow,
      previousWindow,
      repsDelta: null,
      holdSecondsDelta: null,
      romConsistencyDeltaPct: null,
      qualityScoreDelta: null,
      note,
    };
  }

  return {
    status: 'ready',
    currentWindow,
    previousWindow,
    repsDelta: currentWindow.totalValidReps - previousWindow.totalValidReps,
    holdSecondsDelta: currentWindow.totalValidHoldSeconds - previousWindow.totalValidHoldSeconds,
    romConsistencyDeltaPct:
      currentWindow.avgRomConsistencyPct !== null && previousWindow.avgRomConsistencyPct !== null
        ? currentWindow.avgRomConsistencyPct - previousWindow.avgRomConsistencyPct
        : null,
    qualityScoreDelta:
      currentWindow.avgQualityScore !== null && previousWindow.avgQualityScore !== null
        ? currentWindow.avgQualityScore - previousWindow.avgQualityScore
        : null,
    note: `Compared ${currentWindow.sessionCount} session(s) in the last ${days}d against ${previousWindow.sessionCount} in the prior ${days}d.`,
  };
}

function diffCalendarDays(startDate: string, endDate: string): number {
  const a = Date.parse(`${startDate}T00:00:00Z`);
  const b = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

/**
 * Builds a grounded progress timeline from actual saved WorkoutLog records
 * containing cameraAnalytics. Never fabricates trends or percentages; explicitly
 * distinguishes insufficient_data from zero performance.
 */
export function buildWorkoutProgressTimeline(
  workouts: WorkoutLog[],
  todayStr: string
): WorkoutProgressTimeline {
  const cameraLogs = workouts
    .filter((w) => Boolean(w.cameraAnalytics))
    .sort((a, b) => {
      const byDate = b.date.localeCompare(a.date);
      if (byDate !== 0) return byDate;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });

  const recentSessions: RecentCameraSessionEntry[] = cameraLogs.slice(0, 5).map((log) => {
    const a = log.cameraAnalytics!;
    return {
      workoutId: log.id,
      date: log.date,
      title: log.title,
      totalValidReps: a.totalValidReps,
      totalValidHoldSeconds: a.totalValidHoldSeconds,
      avgMovementDurationMs: a.avgMovementDurationMs,
      romConsistencyPct: a.romConsistencyPct,
      trackingReliabilityPct: a.trackingReliabilityPct,
      avgQualityScore: extractSessionQualityScore(log),
      detectionInterruptions: a.detectionInterruptions,
      qualityTrend: a.qualityTrend,
    };
  });

  const comparison7d = buildWindowComparison(cameraLogs, todayStr, 7);
  const comparison30d = buildWindowComparison(cameraLogs, todayStr, 30);

  // Long-term trend requires >= 4 sessions spanning >= 14 days
  const chronological = [...cameraLogs].reverse();
  const spanDays =
    chronological.length >= 2
      ? diffCalendarDays(chronological[0].date, chronological[chronological.length - 1].date)
      : 0;

  let longTermTrend: LongTermProgressTrend;
  if (chronological.length < 4 || spanDays < 14) {
    longTermTrend = {
      status: 'insufficient_data',
      sessionsAnalyzed: chronological.length,
      spanDays,
      qualityDelta: null,
      romConsistencyDelta: null,
      note: 'Need at least 4 camera sessions across 14+ days for a reliable long-term trend.',
    };
  } else {
    const mid = Math.floor(chronological.length / 2);
    const early = summarizeWindow(chronological.slice(0, mid));
    const recent = summarizeWindow(chronological.slice(mid));

    const qualityDelta =
      recent.avgQualityScore !== null && early.avgQualityScore !== null
        ? recent.avgQualityScore - early.avgQualityScore
        : null;
    const romConsistencyDelta =
      recent.avgRomConsistencyPct !== null && early.avgRomConsistencyPct !== null
        ? recent.avgRomConsistencyPct - early.avgRomConsistencyPct
        : null;

    let status: LongTermProgressTrend['status'] = 'insufficient_data';
    if (qualityDelta !== null) {
      status = qualityDelta >= 4 ? 'improving' : qualityDelta <= -4 ? 'declining' : 'stable';
    } else if (romConsistencyDelta !== null) {
      status =
        romConsistencyDelta >= 4
          ? 'improving'
          : romConsistencyDelta <= -4
          ? 'declining'
          : 'stable';
    }

    longTermTrend = {
      status,
      sessionsAnalyzed: chronological.length,
      spanDays,
      qualityDelta,
      romConsistencyDelta,
      note:
        status === 'insufficient_data'
          ? 'Recorded sessions lack comparable quality or ROM consistency metrics.'
          : `Analyzed ${chronological.length} sessions across ${spanDays} days.`,
    };
  }

  return {
    totalCameraSessions: cameraLogs.length,
    recentSessions,
    comparison7d,
    comparison30d,
    longTermTrend,
  };
}
