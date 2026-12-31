import {
  computeCompoundLiftPercentile,
  type StrengthBenchmarkRecord,
} from './healthSystemEngine.ts';

export type RadarTimeframe = '7d' | '30d' | '90d' | 'lifetime';

export const RADAR_FORMULA_VERSION = 'v1.0.0' as const;

export interface RadarAxisPoint {
  key: string;
  label: string;
  /** Normalized 0-100 score derived strictly from real user metrics */
  value: number;
  /** Whether real source data exists for this axis (missing is not zero) */
  available: boolean;
  /** Exact raw value display for tooltip & table */
  rawDisplay: string;
  /** Unit of measurement */
  unit: string;
  /** Authoritative data source */
  source: string;
  /** Date range label */
  dateRange: string;
  /** Number of canonical samples */
  sampleCount: number;
  /** Transparent normalization formula */
  formula: string;
  /** Optional previous period normalized 0-100 score for comparison overlay */
  previousValue?: number;
  /** Optional previous period raw display */
  previousRawDisplay?: string;
}

export interface RadarDataset {
  chartId: string;
  formulaVersion: string;
  axes: RadarAxisPoint[];
  hasEnoughData: boolean;
  isPartial: boolean;
  metricKind: 'measured_health' | 'rpg_attributes' | 'focus_telemetry';
  emptyReason?: string;
  supportsTimeframes: boolean;
}

const clampPct = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 0);

/**
 * Documented target thresholds for Strength Radar benchmark attainment:
 * - bench_kg: 1.5x bodyweight (via computeCompoundLiftPercentile)
 * - squat_kg: 2.0x bodyweight (via computeCompoundLiftPercentile)
 * - deadlift_kg: 2.3x bodyweight (via computeCompoundLiftPercentile)
 * - pullups: 20 reps (via computeCompoundLiftPercentile)
 * - pushups: 50 reps
 * - squats: 60 reps
 * - run_5k_min: 20 min (lower is better)
 */
export function computeBenchmarkStrengthScorePct(
  benchmarks: StrengthBenchmarkRecord[],
  bodyWeightKg: number | null
): number | null {
  if (!Array.isArray(benchmarks) || benchmarks.length === 0) return null;

  const latestByKey = new Map<StrengthBenchmarkRecord['exerciseKey'], StrengthBenchmarkRecord>();
  for (const b of benchmarks) {
    if (!b || !Number.isFinite(b.value) || b.value <= 0) continue;
    if (!latestByKey.has(b.exerciseKey)) {
      latestByKey.set(b.exerciseKey, b);
    }
  }
  if (latestByKey.size === 0) return null;

  let sumPct = 0;
  for (const b of latestByKey.values()) {
    let pct = 0;
    if (
      b.exerciseKey === 'bench_kg' ||
      b.exerciseKey === 'squat_kg' ||
      b.exerciseKey === 'deadlift_kg' ||
      b.exerciseKey === 'pullups'
    ) {
      pct = computeCompoundLiftPercentile(b.exerciseKey, b.value, bodyWeightKg);
    } else if (b.exerciseKey === 'pushups') {
      pct = Math.round((b.value / 50) * 100);
    } else if (b.exerciseKey === 'squats') {
      pct = Math.round((b.value / 60) * 100);
    } else if (b.exerciseKey === 'run_5k_min') {
      pct = Math.round((20 / b.value) * 100);
    }
    sumPct += clampPct(pct);
  }

  return clampPct(sumPct / latestByKey.size);
}

const shiftDateKey = (baseDateKey: string, deltaDays: number): string => {
  const [y, m, d] = baseDateKey.split('-').map(Number);
  if (!y || !m || !d) return baseDateKey;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
};

export function timeframeToDays(tf: RadarTimeframe): number | null {
  if (tf === '7d') return 7;
  if (tf === '30d') return 30;
  if (tf === '90d') return 90;
  return null;
}

function dedupeById<T extends { id?: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (item.id) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
    }
    out.push(item);
  }
  return out;
}

export interface TrainRadarInput {
  todayStr: string;
  timeframe: RadarTimeframe;
  workouts: Array<{ id?: string; date: string; durationMin?: number; category?: string }>;
  homeSessions: Array<{ id?: string; dateKey: string; durationMin?: number; muscles?: string[] }>;
  plannedPerWeek: number;
  recoveryLogs: Array<{ dateKey: string; rating?: string }>;
  strengthScorePct: number | null;
  benchmarkCount: number;
}

export function buildTrainRadarDataset(input: TrainRadarInput): RadarDataset {
  const days = timeframeToDays(input.timeframe);
  const cutoff = days ? shiftDateKey(input.todayStr, -(days - 1)) : null;
  const prevCutoff = days ? shiftDateKey(input.todayStr, -(days * 2 - 1)) : null;
  const dateRange = cutoff ? `${cutoff} → ${input.todayStr}` : 'All recorded history';

  const workouts = dedupeById(input.workouts);
  const homeSessions = dedupeById(input.homeSessions);

  const filterWindow = <T extends { date?: string; dateKey?: string }>(
    items: T[],
    start: string | null,
    endExclusive?: string | null
  ) =>
    items.filter((item) => {
      const dk = item.date || item.dateKey || '';
      if (!dk) return false;
      if (start && dk < start) return false;
      if (endExclusive && dk >= endExclusive) return false;
      return true;
    });

  const curWorkouts = filterWindow(workouts, cutoff);
  const curHome = filterWindow(homeSessions, cutoff);
  const curRecovery = filterWindow(input.recoveryLogs, cutoff);

  const prevWorkouts = prevCutoff ? filterWindow(workouts, prevCutoff, cutoff) : [];
  const prevHome = prevCutoff ? filterWindow(homeSessions, prevCutoff, cutoff) : [];
  const prevRecovery = prevCutoff ? filterWindow(input.recoveryLogs, prevCutoff, cutoff) : [];

  const curCount = curWorkouts.length + curHome.length;
  const prevCount = prevWorkouts.length + prevHome.length;

  const curMinutes =
    curWorkouts.reduce((s, w) => s + (w.durationMin || 0), 0) +
    curHome.reduce((s, h) => s + (h.durationMin || 0), 0);
  const prevMinutes =
    prevWorkouts.reduce((s, w) => s + (w.durationMin || 0), 0) +
    prevHome.reduce((s, h) => s + (h.durationMin || 0), 0);

  const weeks = days ? Math.max(1, days / 7) : 4;
  const targetSessions = Math.max(1, Math.round(input.plannedPerWeek * weeks));
  const targetMinutes = targetSessions * 35;

  const mobilityCount = curWorkouts.filter(
    (w) => w.category === 'mobility' || w.category === 'cardio'
  ).length;
  const prevMobilityCount = prevWorkouts.filter(
    (w) => w.category === 'mobility' || w.category === 'cardio'
  ).length;

  const recoveryScore = (logs: typeof curRecovery) => {
    if (logs.length === 0) return 0;
    const sum = logs.reduce((acc, l) => {
      const r = (l.rating || '').toLowerCase();
      if (r.includes('great') || r.includes('fresh') || r.includes('good')) return acc + 100;
      if (r.includes('moderate')) return acc + 70;
      return acc + 45;
    }, 0);
    return sum / logs.length;
  };

  const hasStrength = input.strengthScorePct !== null && input.benchmarkCount > 0;
  const hasPrevSessions = prevCount > 0;

  const axes: RadarAxisPoint[] = [
    {
      key: 'strength',
      label: 'Strength',
      value: hasStrength ? clampPct(input.strengthScorePct || 0) : 0,
      available: hasStrength,
      rawDisplay: hasStrength ? `${clampPct(input.strengthScorePct || 0)}%` : 'Not logged',
      unit: '% benchmark',
      source: 'HealthSystemState.benchmarks',
      dateRange: 'Latest benchmarks',
      sampleCount: input.benchmarkCount,
      formula: 'min(100, average benchmark attainment %)',
    },
    {
      key: 'endurance',
      label: 'Endurance',
      value: curCount > 0 ? clampPct((curMinutes / targetMinutes) * 100) : 0,
      available: curCount > 0,
      rawDisplay: curCount > 0 ? `${curMinutes} min` : 'Not logged',
      unit: 'min',
      source: 'FitnessStore.workouts + HomeWorkoutStore.sessions',
      dateRange,
      sampleCount: curCount,
      formula: `min(100, totalMinutes / (${targetMinutes} min target) × 100)`,
      previousValue: hasPrevSessions ? clampPct((prevMinutes / targetMinutes) * 100) : undefined,
      previousRawDisplay: hasPrevSessions ? `${prevMinutes} min` : undefined,
    },
    {
      key: 'mobility',
      label: 'Mobility',
      value: curCount > 0 ? clampPct((mobilityCount / Math.max(1, Math.ceil(weeks * 2))) * 100) : 0,
      available: curCount > 0,
      rawDisplay: curCount > 0 ? `${mobilityCount} sessions` : 'Not logged',
      unit: 'sessions',
      source: 'FitnessStore.workouts (mobility/cardio)',
      dateRange,
      sampleCount: mobilityCount,
      formula: `min(100, mobilityOrCardioSessions / ${Math.max(1, Math.ceil(weeks * 2))} × 100)`,
      previousValue: hasPrevSessions
        ? clampPct((prevMobilityCount / Math.max(1, Math.ceil(weeks * 2))) * 100)
        : undefined,
      previousRawDisplay: hasPrevSessions ? `${prevMobilityCount} sessions` : undefined,
    },
    {
      key: 'consistency',
      label: 'Consistency',
      value: curCount > 0 ? clampPct((curCount / targetSessions) * 100) : 0,
      available: curCount > 0,
      rawDisplay: curCount > 0 ? `${curCount}/${targetSessions} sessions` : 'Not logged',
      unit: 'sessions',
      source: 'FitnessStore + HomeWorkoutStore',
      dateRange,
      sampleCount: curCount,
      formula: `min(100, completedSessions / ${targetSessions} planned × 100)`,
      previousValue: hasPrevSessions ? clampPct((prevCount / targetSessions) * 100) : undefined,
      previousRawDisplay: hasPrevSessions ? `${prevCount} sessions` : undefined,
    },
    {
      key: 'recovery',
      label: 'Recovery',
      value: curRecovery.length > 0 ? clampPct(recoveryScore(curRecovery)) : 0,
      available: curRecovery.length > 0,
      rawDisplay: curRecovery.length > 0 ? `${curRecovery.length} logs` : 'Not logged',
      unit: 'logs',
      source: 'RecoveryStore.restDays',
      dateRange,
      sampleCount: curRecovery.length,
      formula: 'Ordinal recovery rating average (great/good=100, moderate=70, other=45)',
      previousValue: prevRecovery.length > 0 ? clampPct(recoveryScore(prevRecovery)) : undefined,
      previousRawDisplay: prevRecovery.length > 0 ? `${prevRecovery.length} logs` : undefined,
    },
  ];

  const availableCount = axes.filter((a) => a.available).length;
  const hasEnoughData = availableCount >= 2;
  const isPartial = availableCount > 0 && availableCount < axes.length;

  return {
    chartId: 'train-radar',
    formulaVersion: RADAR_FORMULA_VERSION,
    axes,
    hasEnoughData,
    isPartial,
    metricKind: 'measured_health',
    supportsTimeframes: true,
    emptyReason: hasEnoughData
      ? undefined
      : 'Log at least 2 training dimensions (workouts, benchmarks, or recovery check-ins) to render your Training Radar.',
  };
}

export interface BossRadarInput {
  strength: number;
  agility: number;
  vitality: number;
  sense: number;
  ceilings: { strength: number; agility: number; vitality: number; sense: number };
  consistencyStreak: number;
}

export function buildBossRadarDataset(input: BossRadarInput): RadarDataset {
  const axes: RadarAxisPoint[] = [
    {
      key: 'strength',
      label: 'STR',
      value: clampPct((input.strength / Math.max(1, input.ceilings.strength)) * 100),
      available: input.strength > 0,
      rawDisplay: `${input.strength} / ${input.ceilings.strength}`,
      unit: 'RPG pts',
      source: 'HealthSystemState.hunterStats (RPG)',
      dateRange: 'Current profile',
      sampleCount: input.strength > 0 ? 1 : 0,
      formula: 'min(100, STR / statCeiling × 100)',
    },
    {
      key: 'agility',
      label: 'AGI',
      value: clampPct((input.agility / Math.max(1, input.ceilings.agility)) * 100),
      available: input.agility > 0,
      rawDisplay: `${input.agility} / ${input.ceilings.agility}`,
      unit: 'RPG pts',
      source: 'HealthSystemState.hunterStats (RPG)',
      dateRange: 'Current profile',
      sampleCount: input.agility > 0 ? 1 : 0,
      formula: 'min(100, AGI / statCeiling × 100)',
    },
    {
      key: 'vitality',
      label: 'VIT',
      value: clampPct((input.vitality / Math.max(1, input.ceilings.vitality)) * 100),
      available: input.vitality > 0,
      rawDisplay: `${input.vitality} / ${input.ceilings.vitality}`,
      unit: 'RPG pts',
      source: 'HealthSystemState.hunterStats (RPG)',
      dateRange: 'Current profile',
      sampleCount: input.vitality > 0 ? 1 : 0,
      formula: 'min(100, VIT / statCeiling × 100)',
    },
    {
      key: 'sense',
      label: 'SEN',
      value: clampPct((input.sense / Math.max(1, input.ceilings.sense)) * 100),
      available: input.sense > 0,
      rawDisplay: `${input.sense} / ${input.ceilings.sense}`,
      unit: 'RPG pts',
      source: 'HealthSystemState.hunterStats (RPG)',
      dateRange: 'Current profile',
      sampleCount: input.sense > 0 ? 1 : 0,
      formula: 'min(100, SEN / statCeiling × 100)',
    },
    {
      key: 'consistency',
      label: 'Streak',
      value: clampPct((input.consistencyStreak / 30) * 100),
      available: input.consistencyStreak > 0,
      rawDisplay: `${input.consistencyStreak} days`,
      unit: 'days',
      source: 'Health Consistency Streak',
      dateRange: 'Current streak',
      sampleCount: input.consistencyStreak > 0 ? 1 : 0,
      formula: 'min(100, consistencyStreak / 30 × 100)',
    },
  ];
  const availableCount = axes.filter((a) => a.available).length;
  const hasEnoughData = availableCount >= 3;
  return {
    chartId: 'boss-rpg-radar',
    formulaVersion: RADAR_FORMULA_VERSION,
    axes,
    hasEnoughData,
    isPartial: availableCount > 0 && availableCount < axes.length,
    metricKind: 'rpg_attributes',
    supportsTimeframes: false,
    emptyReason: hasEnoughData
      ? undefined
      : 'Build Hunter RPG attributes (STR, AGI, VIT, SEN) to view your Boss Gate Readiness Radar.',
  };
}

export interface FocusRadarInput {
  todayStr: string;
  timeframe: RadarTimeframe;
  sessions: Array<{ id?: string; startedAt: string; durationMinutes: number; completed: boolean }>;
  consistencyStreak: number;
}

export function buildFocusRadarDataset(input: FocusRadarInput): RadarDataset {
  const days = timeframeToDays(input.timeframe);
  const cutoff = days ? shiftDateKey(input.todayStr, -(days - 1)) : null;
  const prevCutoff = days ? shiftDateKey(input.todayStr, -(days * 2 - 1)) : null;
  const dateRange = cutoff ? `${cutoff} → ${input.todayStr}` : 'All recorded history';

  const sessions = dedupeById(input.sessions);
  const cur = sessions.filter((s) => !cutoff || s.startedAt.slice(0, 10) >= cutoff);
  const prev = prevCutoff
    ? sessions.filter(
        (s) => s.startedAt.slice(0, 10) >= prevCutoff && s.startedAt.slice(0, 10) < cutoff!
      )
    : [];

  const calcStats = (list: typeof cur) => {
    const totalMin = list.reduce((s, x) => s + (x.durationMinutes || 0), 0);
    const completed = list.filter((x) => x.completed).length;
    const completionRate = list.length > 0 ? (completed / list.length) * 100 : 0;
    const deepWorkCount = list.filter((x) => x.completed && x.durationMinutes >= 45).length;
    const activeDays = new Set(list.map((x) => x.startedAt.slice(0, 10))).size;
    return { totalMin, completionRate, deepWorkCount, activeDays };
  };

  const c = calcStats(cur);
  const p = calcStats(prev);
  const targetDays = days || 30;
  const targetMin = targetDays * 45;
  const targetDeep = Math.max(1, Math.round(targetDays / 3));
  const hasCur = cur.length > 0;
  const hasPrev = prev.length > 0;

  const axes: RadarAxisPoint[] = [
    {
      key: 'focusTime',
      label: 'Focus Time',
      value: hasCur ? clampPct((c.totalMin / targetMin) * 100) : 0,
      available: hasCur,
      rawDisplay: hasCur ? `${c.totalMin} min` : 'Not logged',
      unit: 'min',
      source: 'FocusFlow FocusSessions',
      dateRange,
      sampleCount: cur.length,
      formula: `min(100, focusMinutes / (${targetMin} min target) × 100)`,
      previousValue: hasPrev ? clampPct((p.totalMin / targetMin) * 100) : undefined,
      previousRawDisplay: hasPrev ? `${p.totalMin} min` : undefined,
    },
    {
      key: 'completion',
      label: 'Completion',
      value: hasCur ? clampPct(c.completionRate) : 0,
      available: hasCur,
      rawDisplay: hasCur ? `${Math.round(c.completionRate)}%` : 'Not logged',
      unit: '%',
      source: 'FocusFlow FocusSessions',
      dateRange,
      sampleCount: cur.length,
      formula: 'completedSessions / totalSessions × 100',
      previousValue: hasPrev ? clampPct(p.completionRate) : undefined,
      previousRawDisplay: hasPrev ? `${Math.round(p.completionRate)}%` : undefined,
    },
    {
      key: 'deepWork',
      label: 'Deep Work',
      value: hasCur ? clampPct((c.deepWorkCount / targetDeep) * 100) : 0,
      available: hasCur,
      rawDisplay: hasCur ? `${c.deepWorkCount} (45m+)` : 'Not logged',
      unit: 'sessions',
      source: 'FocusFlow FocusSessions (>=45m)',
      dateRange,
      sampleCount: c.deepWorkCount,
      formula: `min(100, deepSessions / ${targetDeep} target × 100)`,
      previousValue: hasPrev ? clampPct((p.deepWorkCount / targetDeep) * 100) : undefined,
      previousRawDisplay: hasPrev ? `${p.deepWorkCount} (45m+)` : undefined,
    },
    {
      key: 'consistency',
      label: 'Consistency',
      value: hasCur ? clampPct((c.activeDays / targetDays) * 100) : 0,
      available: hasCur,
      rawDisplay: hasCur ? `${c.activeDays} days` : 'Not logged',
      unit: 'days',
      source: 'FocusFlow FocusSessions',
      dateRange,
      sampleCount: c.activeDays,
      formula: `min(100, activeDays / ${targetDays} × 100)`,
      previousValue: hasPrev ? clampPct((p.activeDays / targetDays) * 100) : undefined,
      previousRawDisplay: hasPrev ? `${p.activeDays} days` : undefined,
    },
    {
      key: 'streak',
      label: 'Streak',
      value: clampPct((input.consistencyStreak / 30) * 100),
      available: input.consistencyStreak > 0,
      rawDisplay: input.consistencyStreak > 0 ? `${input.consistencyStreak} days` : 'Not logged',
      unit: 'days',
      source: 'Health Consistency Streak',
      dateRange: 'Current streak',
      sampleCount: input.consistencyStreak > 0 ? 1 : 0,
      formula: 'min(100, consistencyStreak / 30 × 100)',
    },
  ];

  const availableCount = axes.filter((a) => a.available).length;
  const hasEnoughData = hasCur;
  return {
    chartId: 'focus-radar',
    formulaVersion: RADAR_FORMULA_VERSION,
    axes,
    hasEnoughData,
    isPartial: availableCount > 0 && availableCount < axes.length,
    metricKind: 'focus_telemetry',
    supportsTimeframes: true,
    emptyReason: hasEnoughData
      ? undefined
      : 'Complete a Focus Session (25m / 45m / 60m) to generate your Focus Performance Radar.',
  };
}

export interface MuscleBalanceItem {
  muscle: string;
  sessions: number;
  sharePct: number;
}

export function buildMuscleBalanceMetrics(
  workouts: Array<{ id?: string; category?: string }>,
  homeSessions: Array<{ id?: string; muscles?: string[] }>
): MuscleBalanceItem[] {
  const counts = new Map<string, number>();
  for (const w of dedupeById(workouts)) {
    const cat = (w.category || '').toLowerCase().trim();
    if (cat) {
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }
  }
  for (const s of dedupeById(homeSessions)) {
    const groups = new Set((s.muscles || []).map((m) => m.toLowerCase()).filter(Boolean));
    for (const g of groups) {
      counts.set(g, (counts.get(g) || 0) + 1);
    }
  }
  const total = Array.from(counts.values()).reduce((a, b) => a + b, 0);
  if (total === 0) return [];
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([muscle, sessions]) => ({
      muscle,
      sessions,
      sharePct: Math.round((sessions / total) * 100),
    }));
}
