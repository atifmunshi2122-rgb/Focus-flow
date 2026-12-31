/**
 * FocusFlow THE SYSTEM — Unified Intelligence Engine
 * Versioned, deterministic, zero-fabrication analytics for:
 *  - Muscle Intelligence (frequency, workload, imbalance detection, non-medical guidance)
 *  - Hunter Readiness (transparent weighted model from real signals only)
 *  - Growth Timeline (chronological merge of verified historical events)
 *  - Milestone Prediction (read-only next-milestone forecasts; never unlocks/awards)
 *  - Weekly Hunter Report (real 7-day persisted summary)
 *
 * No duplicate sources of truth: reads directly from FitnessStore, HomeWorkoutStore,
 * RecoveryStore, and HealthSystemState types.
 */

import type { FitnessStore, WorkoutLog } from '../fitnessEngine.ts';
import type { WorkoutSessionLog } from '../homeWorkoutEngine.ts';
import {
  HEALTH_SYSTEM_BOSSES,
  HEALTH_SYSTEM_EXERCISES,
  type HealthSystemState,
  type WorkoutFeedbackEntry,
} from './healthSystemEngine.ts';

export const INTELLIGENCE_FORMULA_VERSION = 'v1.0.0' as const;

export const NON_MEDICAL_NOTICE =
  'Readiness and muscle balance indicators are non-medical fitness estimates derived strictly from your logged activity and optional self-reports.';

const shiftDateKey = (baseDateKey: string, deltaDays: number): string => {
  const [y, m, d] = baseDateKey.split('-').map(Number);
  if (!y || !m || !d) return baseDateKey;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
};

const clampScore = (v: number): number => Math.max(0, Math.min(100, Math.round(v)));

const dedupeById = <T extends { id?: string }>(items: T[]): T[] => {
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
};

// --- 1. MUSCLE INTELLIGENCE ---

const CATEGORY_TO_MUSCLES: Record<string, string[]> = {
  push: ['chest', 'shoulders', 'arms'],
  pull: ['back', 'arms'],
  legs: ['legs', 'core'],
  cardio: ['cardio'],
  mobility: ['mobility'],
  core: ['core'],
  upper: ['chest', 'back', 'shoulders', 'arms'],
  lower: ['legs', 'core'],
};

const EXERCISE_MUSCLE_LOOKUP = new Map<string, string>(
  HEALTH_SYSTEM_EXERCISES.map((ex) => [ex.name.toLowerCase().trim(), ex.muscleGroup])
);

export function mapExerciseToMuscle(exerciseName: string, category?: string): string {
  const key = (exerciseName || '').toLowerCase().trim();
  const exact = EXERCISE_MUSCLE_LOOKUP.get(key);
  if (exact) return exact;
  if (key.includes('push') || key.includes('bench') || key.includes('dip') || key.includes('chest')) return 'chest';
  if (key.includes('pull') || key.includes('row') || key.includes('lat') || key.includes('deadlift')) return 'back';
  if (key.includes('squat') || key.includes('lunge') || key.includes('calf') || key.includes('glute') || key.includes('leg')) return 'legs';
  if (key.includes('press') || key.includes('raise') || key.includes('shoulder') || key.includes('pike')) return 'shoulders';
  if (key.includes('curl') || key.includes('tricep') || key.includes('bicep') || key.includes('arm')) return 'arms';
  if (key.includes('plank') || key.includes('crunch') || key.includes('core') || key.includes('abs')) return 'core';
  if (key.includes('run') || key.includes('jog') || key.includes('hiit') || key.includes('jump') || key.includes('burpee')) return 'cardio';
  if (key.includes('stretch') || key.includes('mobility') || key.includes('yoga')) return 'mobility';
  const cat = (category || '').toLowerCase().trim();
  return CATEGORY_TO_MUSCLES[cat]?.[0] || 'general';
}

export type MusclePatternStatus = 'overrepresented' | 'balanced' | 'underrepresented';

export interface MuscleIntelligenceItem {
  muscle: string;
  sessions: number;
  estimatedWorkload: number;
  sharePct: number;
  lastTrainedDate: string | null;
  status: MusclePatternStatus;
}

export interface MuscleIntelligenceReport {
  formulaVersion: string;
  windowDays: number;
  dateRange: string;
  totalSessions: number;
  items: MuscleIntelligenceItem[];
  overrepresented: string[];
  underrepresented: string[];
  recentRecoveryRating: string | null;
  recommendations: string[];
  nonMedicalNotice: string;
}

export function buildMuscleIntelligence(input: {
  todayStr: string;
  windowDays?: number;
  workouts: WorkoutLog[];
  homeSessions: WorkoutSessionLog[];
  feedback?: WorkoutFeedbackEntry[];
}): MuscleIntelligenceReport {
  const windowDays = input.windowDays ?? 30;
  const cutoff = shiftDateKey(input.todayStr, -(windowDays - 1));
  const dateRange = `${cutoff} → ${input.todayStr}`;

  const workouts = dedupeById(input.workouts).filter((w) => w.date >= cutoff && w.date <= input.todayStr);
  const homeSessions = dedupeById(input.homeSessions).filter((s) => {
    const dk = (s as { date?: string; dateKey?: string; completedAt?: string }).date
      || (s as { dateKey?: string }).dateKey
      || (s.completedAt ? s.completedAt.slice(0, 10) : '');
    return dk >= cutoff && dk <= input.todayStr;
  });

  const stats = new Map<string, { sessions: number; workload: number; lastDate: string }>();
  const touch = (muscle: string, workload: number, dateKey: string) => {
    const prev = stats.get(muscle) || { sessions: 0, workload: 0, lastDate: '' };
    stats.set(muscle, {
      sessions: prev.sessions + 1,
      workload: prev.workload + Math.max(0, Math.round(workload)),
      lastDate: dateKey > prev.lastDate ? dateKey : prev.lastDate,
    });
  };

  for (const w of workouts) {
    const touchedInWorkout = new Set<string>();
    const exercises = Array.isArray(w.exercises) ? w.exercises : [];
    if (exercises.length > 0) {
      for (const ex of exercises) {
        const muscle = mapExerciseToMuscle(ex.name, w.category);
        const load = (ex.sets || 1) * (ex.reps || 1) * Math.max(1, ex.weightKg || 1);
        const prev = stats.get(muscle) || { sessions: 0, workload: 0, lastDate: '' };
        stats.set(muscle, {
          sessions: prev.sessions + (touchedInWorkout.has(muscle) ? 0 : 1),
          workload: prev.workload + Math.max(0, Math.round(load)),
          lastDate: w.date > prev.lastDate ? w.date : prev.lastDate,
        });
        touchedInWorkout.add(muscle);
      }
    } else {
      const muscles = CATEGORY_TO_MUSCLES[(w.category || '').toLowerCase()] || ['general'];
      for (const m of muscles) touch(m, Math.max(10, w.durationMinutes || 15), w.date);
    }
  }

  for (const s of homeSessions) {
    const dk = (s as { date?: string; dateKey?: string; completedAt?: string }).date
      || (s as { dateKey?: string }).dateKey
      || (s.completedAt ? s.completedAt.slice(0, 10) : input.todayStr);
    const groups = Array.from(
      new Set(((s as { targetMuscles?: string[]; muscles?: string[] }).targetMuscles
        || (s as { muscles?: string[] }).muscles
        || ['general']).map((m) => m.toLowerCase()).filter(Boolean))
    );
    const perGroupLoad = Math.max(10, Math.round((s.durationMin || 15) / Math.max(1, groups.length)));
    for (const g of groups) touch(g, perGroupLoad, dk);
  }

  const totalTouches = Array.from(stats.values()).reduce((sum, v) => sum + v.sessions, 0);
  const groupCount = Math.max(1, stats.size);
  const avgShare = 100 / groupCount;

  const items: MuscleIntelligenceItem[] = Array.from(stats.entries())
    .map(([muscle, v]) => {
      const sharePct = totalTouches > 0 ? Math.round((v.sessions / totalTouches) * 100) : 0;
      let status: MusclePatternStatus = 'balanced';
      if (stats.size >= 3 && sharePct >= Math.max(35, avgShare * 1.6)) {
        status = 'overrepresented';
      } else if (stats.size >= 3 && sharePct <= Math.min(10, avgShare * 0.45)) {
        status = 'underrepresented';
      }
      return {
        muscle,
        sessions: v.sessions,
        estimatedWorkload: v.workload,
        sharePct,
        lastTrainedDate: v.lastDate || null,
        status,
      };
    })
    .sort((a, b) => b.sessions - a.sessions || b.estimatedWorkload - a.estimatedWorkload);

  const overrepresented = items.filter((i) => i.status === 'overrepresented').map((i) => i.muscle);
  const underrepresented = items.filter((i) => i.status === 'underrepresented').map((i) => i.muscle);

  const latestFeedback = (input.feedback || [])
    .slice()
    .sort((a, b) => (b.recordedAt || b.date).localeCompare(a.recordedAt || a.date))[0];
  const recentRecoveryRating = latestFeedback?.perceivedRecovery || null;

  const recommendations: string[] = [];
  if (items.length === 0) {
    recommendations.push('Log workouts in TRAIN to build your muscle frequency and workload map.');
  } else {
    if (overrepresented.length > 0) {
      recommendations.push(
        `High training share detected for ${overrepresented.join(', ')}. Consider rotating focus to allow recovery between sessions.`
      );
    }
    if (underrepresented.length > 0) {
      recommendations.push(
        `Lower recent frequency for ${underrepresented.join(', ')}. Adding one balanced session can improve overall distribution.`
      );
    }
    if (recentRecoveryRating === 'low') {
      recommendations.push(
        'Your latest self-reported recovery is low. Consider lighter intensity, mobility work, or an extra rest day.'
      );
    }
    if (recommendations.length === 0) {
      recommendations.push('Your recent muscle group distribution looks balanced based on logged sessions.');
    }
  }

  return {
    formulaVersion: INTELLIGENCE_FORMULA_VERSION,
    windowDays,
    dateRange,
    totalSessions: workouts.length + homeSessions.length,
    items,
    overrepresented,
    underrepresented,
    recentRecoveryRating,
    recommendations,
    nonMedicalNotice: NON_MEDICAL_NOTICE,
  };
}

// --- 2. HUNTER READINESS ---

export interface ReadinessFactor {
  key: string;
  label: string;
  score: number | null;
  weight: number;
  source: string;
  detail: string;
}

export interface HunterReadinessResult {
  formulaVersion: string;
  available: boolean;
  score: number | null;
  band: 'optimal' | 'moderate' | 'recover' | 'unavailable';
  factors: ReadinessFactor[];
  reasons: string[];
  nonMedicalNotice: string;
}

export function evaluateHunterReadiness(input: {
  todayStr: string;
  workouts: WorkoutLog[];
  dailyLogs: Array<{ date: string; sleepHours?: number }>;
  feedback?: WorkoutFeedbackEntry[];
  plannedDaysPerWeek: number;
}): HunterReadinessResult {
  const cutoff7 = shiftDateKey(input.todayStr, -6);
  const recentWorkouts = dedupeById(input.workouts).filter((w) => w.date >= cutoff7 && w.date <= input.todayStr);
  const recentSleepLogs = input.dailyLogs.filter(
    (l) => l.date >= cutoff7 && l.date <= input.todayStr && typeof l.sleepHours === 'number' && l.sleepHours > 0
  );
  const latestFb = (input.feedback || [])
    .filter((f) => f.date >= cutoff7 && f.date <= input.todayStr)
    .sort((a, b) => (b.recordedAt || b.date).localeCompare(a.recordedAt || a.date))[0];

  const factors: ReadinessFactor[] = [];

  // 1. Recent training load (weight 0.25)
  const planned = Math.max(1, input.plannedDaysPerWeek || 3);
  const loadRatio = recentWorkouts.length / planned;
  const loadScore =
    recentWorkouts.length === 0
      ? null
      : loadRatio <= 1.1
      ? clampScore(88 - Math.max(0, loadRatio - 0.8) * 30)
      : clampScore(80 - (loadRatio - 1.1) * 45);
  factors.push({
    key: 'training_load',
    label: '7-Day Training Load',
    score: loadScore,
    weight: 0.25,
    source: 'FitnessStore.workouts',
    detail:
      recentWorkouts.length === 0
        ? 'No workouts logged in the last 7 days'
        : `${recentWorkouts.length} / ${planned} planned sessions`,
  });

  // 2. Sleep average (weight 0.25)
  const avgSleep =
    recentSleepLogs.length > 0
      ? recentSleepLogs.reduce((s, l) => s + (l.sleepHours || 0), 0) / recentSleepLogs.length
      : null;
  const sleepScore =
    avgSleep === null
      ? null
      : avgSleep >= 7.5
      ? clampScore(95 - Math.max(0, avgSleep - 9.5) * 10)
      : avgSleep >= 6.5
      ? clampScore(75 + (avgSleep - 6.5) * 20)
      : clampScore(45 + Math.max(0, avgSleep - 4) * 12);
  factors.push({
    key: 'sleep',
    label: 'Sleep Duration (7d avg)',
    score: sleepScore,
    weight: 0.25,
    source: 'FitnessStore.dailyLogs.sleepHours',
    detail: avgSleep === null ? 'No sleep logs recorded in last 7 days' : `${avgSleep.toFixed(1)}h average (${recentSleepLogs.length} logs)`,
  });

  // 3. Self-reported energy (weight 0.15)
  const energyScore =
    typeof latestFb?.energyLevel === 'number'
      ? clampScore((latestFb.energyLevel / 5) * 100)
      : null;
  factors.push({
    key: 'energy',
    label: 'Self-Reported Energy',
    score: energyScore,
    weight: 0.15,
    source: 'WorkoutFeedback.energyLevel',
    detail: energyScore === null ? 'Not logged' : `${latestFb!.energyLevel} / 5`,
  });

  // 4. Soreness (weight 0.15, lower soreness = higher readiness)
  const sorenessScore =
    typeof latestFb?.soreness === 'number'
      ? clampScore(((6 - latestFb.soreness) / 5) * 100)
      : null;
  factors.push({
    key: 'soreness',
    label: 'Perceived Soreness',
    score: sorenessScore,
    weight: 0.15,
    source: 'WorkoutFeedback.soreness',
    detail: sorenessScore === null ? 'Not logged' : `${latestFb!.soreness} / 5 (lower is fresher)`,
  });

  // 5. RPE (weight 0.10)
  const rpeScore =
    typeof latestFb?.rpe === 'number'
      ? clampScore(100 - Math.max(0, latestFb.rpe - 4) * 10)
      : null;
  factors.push({
    key: 'rpe',
    label: 'Recent Session RPE',
    score: rpeScore,
    weight: 0.1,
    source: 'WorkoutFeedback.rpe',
    detail: rpeScore === null ? 'Not logged' : `RPE ${latestFb!.rpe} / 10`,
  });

  // 6. Perceived recovery (weight 0.10)
  const recoveryScore =
    latestFb?.perceivedRecovery === 'good'
      ? 92
      : latestFb?.perceivedRecovery === 'moderate'
      ? 68
      : latestFb?.perceivedRecovery === 'low'
      ? 38
      : null;
  factors.push({
    key: 'recovery',
    label: 'Recovery Feedback',
    score: recoveryScore,
    weight: 0.1,
    source: 'WorkoutFeedback.perceivedRecovery',
    detail: latestFb?.perceivedRecovery ? latestFb.perceivedRecovery : 'Not logged',
  });

  const activeFactors = factors.filter((f) => f.score !== null);
  if (activeFactors.length === 0) {
    return {
      formulaVersion: INTELLIGENCE_FORMULA_VERSION,
      available: false,
      score: null,
      band: 'unavailable',
      factors,
      reasons: ['Log a workout, sleep entry, or optional post-workout feedback to calculate Hunter Readiness.'],
      nonMedicalNotice: NON_MEDICAL_NOTICE,
    };
  }

  const totalWeight = activeFactors.reduce((s, f) => s + f.weight, 0);
  const weightedSum = activeFactors.reduce((s, f) => s + (f.score as number) * f.weight, 0);
  const score = clampScore(weightedSum / Math.max(0.0001, totalWeight));

  const band: HunterReadinessResult['band'] =
    score >= 78 ? 'optimal' : score >= 55 ? 'moderate' : 'recover';

  const reasons: string[] = [
    `Computed from ${activeFactors.length} of ${factors.length} available signals (renormalized weights).`,
  ];
  if (band === 'optimal') {
    reasons.push('Logged signals suggest normal readiness for your scheduled training session.');
  } else if (band === 'moderate') {
    reasons.push('Some signals indicate moderate fatigue; stick to steady effort and respect rest intervals.');
  } else {
    reasons.push('Recent load or feedback suggests elevated fatigue; consider a lighter session, mobility, or rest day.');
  }

  return {
    formulaVersion: INTELLIGENCE_FORMULA_VERSION,
    available: true,
    score,
    band,
    factors,
    reasons,
    nonMedicalNotice: NON_MEDICAL_NOTICE,
  };
}

// --- 3. GROWTH TIMELINE ---

export type GrowthTimelineEventType =
  | 'workout'
  | 'benchmark'
  | 'weight'
  | 'recovery'
  | 'boss';

export interface GrowthTimelineEvent {
  id: string;
  date: string;
  type: GrowthTimelineEventType;
  title: string;
  metric: string;
  source: string;
}

export function buildGrowthTimeline(input: {
  workouts: WorkoutLog[];
  weightHistory: Array<{ date: string; weightKg: number }>;
  systemState: HealthSystemState;
  limit?: number;
}): GrowthTimelineEvent[] {
  const events: GrowthTimelineEvent[] = [];

  for (const w of dedupeById(input.workouts)) {
    if (!w.date) continue;
    const vol = (w.exercises || []).reduce(
      (sum, ex) => sum + (ex.sets || 1) * (ex.reps || 1) * Math.max(1, ex.weightKg || 1),
      0
    );
    events.push({
      id: `wk_${w.id}`,
      date: w.date,
      type: 'workout',
      title: w.title,
      metric: `${w.durationMinutes}m${vol > 0 ? ` · ${vol} vol` : ''}`,
      source: 'FitnessStore.workouts',
    });
  }

  for (const b of input.systemState.benchmarks) {
    if (!b.recordedAt) continue;
    events.push({
      id: `bm_${b.id}`,
      date: b.recordedAt,
      type: 'benchmark',
      title: `Benchmark: ${b.label}`,
      metric: `${b.value} ${b.unit}`,
      source: 'HealthSystemState.benchmarks',
    });
  }

  for (const w of input.weightHistory) {
    if (!w.date) continue;
    events.push({
      id: `wt_${w.date}`,
      date: w.date,
      type: 'weight',
      title: 'Body Weight Logged',
      metric: `${w.weightKg} kg`,
      source: 'FitnessStore.weightHistory',
    });
  }

  for (const fb of input.systemState.workoutFeedback || []) {
    if (!fb.date) continue;
    const parts: string[] = [];
    if (fb.perceivedRecovery) parts.push(`Recovery: ${fb.perceivedRecovery}`);
    if (typeof fb.rpe === 'number') parts.push(`RPE ${fb.rpe}`);
    if (typeof fb.energyLevel === 'number') parts.push(`Energy ${fb.energyLevel}/5`);
    if (parts.length === 0) continue;
    events.push({
      id: `fb_${fb.id}`,
      date: fb.date,
      type: 'recovery',
      title: 'Recovery Check-In',
      metric: parts.join(' · '),
      source: 'HealthSystemState.workoutFeedback',
    });
  }

  for (const bh of input.systemState.bossHistory) {
    const dk = bh.completedAt ? bh.completedAt.slice(0, 10) : '';
    if (!dk) continue;
    events.push({
      id: `boss_${bh.bossId}_${dk}`,
      date: dk,
      type: 'boss',
      title: `Boss Cleared: ${bh.bossName}`,
      metric: `+${bh.rewardCoins} Tokens`,
      source: 'HealthSystemState.bossHistory',
    });
  }

  events.sort((a, b) => b.date.localeCompare(a.date));
  return typeof input.limit === 'number' ? events.slice(0, input.limit) : events;
}

// --- 4. MILESTONE PREDICTION (READ-ONLY) ---

export interface MilestonePrediction {
  id: string;
  label: string;
  category: 'boss' | 'workouts' | 'streak' | 'quests';
  current: number;
  target: number;
  remaining: number;
  progressPct: number;
  estimatedDaysAway: number | null;
  readOnly: true;
}

export function predictNextMilestones(input: {
  workoutsCount: number;
  workoutsPerWeekPace: number;
  streakDays: number;
  questsCompletedCount: number;
  defeatedBossIds: string[];
}): MilestonePrediction[] {
  const predictions: MilestonePrediction[] = [];
  const pacePerDay = Math.max(0, input.workoutsPerWeekPace) / 7;

  // Next undefeated boss
  const nextBoss = HEALTH_SYSTEM_BOSSES.find((b) => !input.defeatedBossIds.includes(b.id));
  if (nextBoss) {
    const remWorkouts = Math.max(0, nextBoss.requiredWorkouts - input.workoutsCount);
    const estDays =
      remWorkouts === 0
        ? 0
        : pacePerDay > 0
        ? Math.ceil(remWorkouts / pacePerDay)
        : null;
    predictions.push({
      id: `pred_boss_${nextBoss.id}`,
      label: `Unlock ${nextBoss.name} (Rank ${nextBoss.rank})`,
      category: 'boss',
      current: Math.min(input.workoutsCount, nextBoss.requiredWorkouts),
      target: nextBoss.requiredWorkouts,
      remaining: remWorkouts,
      progressPct: clampScore((input.workoutsCount / Math.max(1, nextBoss.requiredWorkouts)) * 100),
      estimatedDaysAway: estDays,
      readOnly: true,
    });
  }

  // Next workout milestone
  const workoutTargets = [5, 10, 25, 50, 100, 200];
  const nextWkTarget = workoutTargets.find((t) => t > input.workoutsCount);
  if (nextWkTarget) {
    const remaining = nextWkTarget - input.workoutsCount;
    predictions.push({
      id: `pred_wk_${nextWkTarget}`,
      label: `${nextWkTarget} Total Workouts`,
      category: 'workouts',
      current: input.workoutsCount,
      target: nextWkTarget,
      remaining,
      progressPct: clampScore((input.workoutsCount / nextWkTarget) * 100),
      estimatedDaysAway: pacePerDay > 0 ? Math.ceil(remaining / pacePerDay) : null,
      readOnly: true,
    });
  }

  // Next streak milestone
  const streakTargets = [7, 14, 30, 60, 100];
  const nextStreakTarget = streakTargets.find((t) => t > input.streakDays);
  if (nextStreakTarget) {
    const remaining = nextStreakTarget - input.streakDays;
    predictions.push({
      id: `pred_streak_${nextStreakTarget}`,
      label: `${nextStreakTarget}-Day Consistency Streak`,
      category: 'streak',
      current: input.streakDays,
      target: nextStreakTarget,
      remaining,
      progressPct: clampScore((input.streakDays / nextStreakTarget) * 100),
      estimatedDaysAway: remaining,
      readOnly: true,
    });
  }

  // Next quest milestone
  const questTargets = [10, 25, 50, 100];
  const nextQuestTarget = questTargets.find((t) => t > input.questsCompletedCount);
  if (nextQuestTarget) {
    const remaining = nextQuestTarget - input.questsCompletedCount;
    predictions.push({
      id: `pred_quest_${nextQuestTarget}`,
      label: `${nextQuestTarget} Daily Quests Claimed`,
      category: 'quests',
      current: input.questsCompletedCount,
      target: nextQuestTarget,
      remaining,
      progressPct: clampScore((input.questsCompletedCount / nextQuestTarget) * 100),
      estimatedDaysAway: null,
      readOnly: true,
    });
  }

  return predictions;
}

// --- 5. WEEKLY HUNTER REPORT ---

export interface WeeklyHunterReport {
  formulaVersion: string;
  dateRange: string;
  completedWorkouts: number;
  plannedWorkouts: number;
  adherencePct: number;
  totalMinutes: number;
  totalVolume: number;
  prCount: number;
  recoverySummary: string;
  confirmedLocalTokens: number;
  serverConfirmedXpLabel: string;
  questsClaimedLast7Days: number;
}

export function buildWeeklyHunterReport(input: {
  todayStr: string;
  fitnessStore: FitnessStore;
  systemState: HealthSystemState;
  prCount: number;
}): WeeklyHunterReport {
  const cutoff7 = shiftDateKey(input.todayStr, -6);
  const dateRange = `${cutoff7} → ${input.todayStr}`;
  const recentWorkouts = dedupeById(input.fitnessStore.workouts).filter(
    (w) => w.date >= cutoff7 && w.date <= input.todayStr
  );

  const plannedWorkouts = Math.max(1, input.systemState.profile.trainingDaysPerWeek || 3);
  const totalMinutes = recentWorkouts.reduce((sum, w) => sum + (w.durationMinutes || 0), 0);
  const totalVolume = recentWorkouts.reduce(
    (sum, w) =>
      sum +
      (w.exercises || []).reduce(
        (exSum, ex) => exSum + (ex.sets || 1) * (ex.reps || 1) * Math.max(1, ex.weightKg || 1),
        0
      ),
    0
  );

  const recentFeedback = (input.systemState.workoutFeedback || []).filter(
    (f) => f.date >= cutoff7 && f.date <= input.todayStr && f.perceivedRecovery
  );
  const recoverySummary =
    recentFeedback.length === 0
      ? 'No recovery feedback logged'
      : `${recentFeedback[0].perceivedRecovery} (latest of ${recentFeedback.length} entries)`;

  let confirmedLocalTokens = 0;
  let questsClaimedLast7Days = 0;
  for (const [dk, gold] of Object.entries(input.systemState.dailyGoldEarnedByDate || {})) {
    if (dk >= cutoff7 && dk <= input.todayStr) confirmedLocalTokens += gold || 0;
  }
  for (const [dk, list] of Object.entries(input.systemState.claimedDailyQuestsByDate || {})) {
    if (dk >= cutoff7 && dk <= input.todayStr) questsClaimedLast7Days += list.length;
  }

  return {
    formulaVersion: INTELLIGENCE_FORMULA_VERSION,
    dateRange,
    completedWorkouts: recentWorkouts.length,
    plannedWorkouts,
    adherencePct: clampScore((recentWorkouts.length / plannedWorkouts) * 100),
    totalMinutes,
    totalVolume,
    prCount: input.prCount,
    recoverySummary,
    confirmedLocalTokens,
    serverConfirmedXpLabel: 'Local Only · No Server XP Sync',
    questsClaimedLast7Days,
  };
}
