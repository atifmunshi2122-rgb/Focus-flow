import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGrowthTimeline,
  buildMuscleIntelligence,
  buildWeeklyHunterReport,
  evaluateHunterReadiness,
  INTELLIGENCE_FORMULA_VERSION,
  mapExerciseToMuscle,
  predictNextMilestones,
} from '../src/lib/fitness/systemIntelligenceEngine.ts';
import {
  buildBossRadarDataset,
  buildFocusRadarDataset,
  buildTrainRadarDataset,
  RADAR_FORMULA_VERSION,
} from '../src/lib/fitness/systemRadarMetrics.ts';
import { defaultHealthSystemState } from '../src/lib/fitness/healthSystemEngine.ts';
import type { FitnessStore, WorkoutLog } from '../src/lib/fitnessEngine.ts';
import { saveFitnessOfflineStore, defaultFitnessOfflineStore } from '../src/lib/fitness/fitnessOfflineEngine.ts';

const baseFitnessStore = (workouts: WorkoutLog[] = []): FitnessStore => ({
  profile: {
    heightCm: 175,
    weightKg: 70,
    age: 22,
    goal: 'maintain',
    activityLevel: 'moderate',
    waterTargetMl: 3000,
    stepTarget: 8000,
    sleepTargetHours: 8,
  },
  workouts,
  dailyLogs: [],
  weightHistory: [],
  totalFitnessTokensEarned: 0,
} as unknown as FitnessStore);

test('Radar datasets carry versioned formulaVersion and honest missing states', () => {
  const train = buildTrainRadarDataset({
    todayStr: '2026-12-31',
    timeframe: '7d',
    workouts: [],
    homeSessions: [],
    plannedPerWeek: 4,
    recoveryLogs: [],
    strengthScorePct: null,
    benchmarkCount: 0,
  });
  assert.equal(train.formulaVersion, RADAR_FORMULA_VERSION);
  assert.equal(train.hasEnoughData, false);
  assert.ok(train.axes.every((a) => !a.available));

  const boss = buildBossRadarDataset({
    strength: 12,
    agility: 11,
    vitality: 10,
    sense: 9,
    ceilings: { strength: 20, agility: 20, vitality: 20, sense: 20 },
    consistencyStreak: 5,
  });
  assert.equal(boss.formulaVersion, RADAR_FORMULA_VERSION);
  assert.equal(boss.hasEnoughData, true);

  const focus = buildFocusRadarDataset({
    todayStr: '2026-12-31',
    timeframe: '30d',
    sessions: [],
    consistencyStreak: 0,
  });
  assert.equal(focus.formulaVersion, RADAR_FORMULA_VERSION);
  assert.equal(focus.hasEnoughData, false);
});

test('Muscle Intelligence maps exercises, deduplicates IDs, and flags imbalance', () => {
  assert.equal(mapExerciseToMuscle('Push-Ups'), 'chest');
  assert.equal(mapExerciseToMuscle('Barbell Squat'), 'legs');
  assert.equal(mapExerciseToMuscle('Pull-Ups'), 'back');

  const dup: WorkoutLog = {
    id: 'w1',
    date: '2026-12-30',
    title: 'Chest Blast',
    category: 'push',
    durationMinutes: 40,
    exercises: [{ id: 'e1', name: 'Push-Ups', sets: 4, reps: 15, weightKg: 0 }],
    prsBroken: [],
    createdAt: '2026-12-30T10:00:00Z',
  };
  const report = buildMuscleIntelligence({
    todayStr: '2026-12-31',
    windowDays: 30,
    workouts: [
      dup,
      dup, // duplicate ID must be ignored
      { ...dup, id: 'w2', date: '2026-12-28' },
      { ...dup, id: 'w3', date: '2026-12-25' },
      {
        id: 'w4',
        date: '2026-12-20',
        title: 'Quick Legs',
        category: 'legs',
        durationMinutes: 20,
        exercises: [{ id: 'e2', name: 'Bodyweight Squat', sets: 3, reps: 12, weightKg: 0 }],
        prsBroken: [],
        createdAt: '2026-12-20T10:00:00Z',
      },
      {
        id: 'w5',
        date: '2026-12-18',
        title: 'Pull Day',
        category: 'pull',
        durationMinutes: 25,
        exercises: [{ id: 'e3', name: 'Row', sets: 3, reps: 10, weightKg: 20 }],
        prsBroken: [],
        createdAt: '2026-12-18T10:00:00Z',
      },
    ],
    homeSessions: [],
  });

  assert.equal(report.formulaVersion, INTELLIGENCE_FORMULA_VERSION);
  assert.equal(report.totalSessions, 5); // duplicate dropped
  const chest = report.items.find((i) => i.muscle === 'chest');
  assert.ok(chest && chest.sessions === 3);
  assert.ok(report.overrepresented.includes('chest'));
});

test('Hunter Readiness stays unavailable with zero data and computes transparently when logged', () => {
  const empty = evaluateHunterReadiness({
    todayStr: '2026-12-31',
    workouts: [],
    dailyLogs: [],
    feedback: [],
    plannedDaysPerWeek: 4,
  });
  assert.equal(empty.available, false);
  assert.equal(empty.score, null);
  assert.equal(empty.band, 'unavailable');

  const populated = evaluateHunterReadiness({
    todayStr: '2026-12-31',
    workouts: [
      {
        id: 'w1',
        date: '2026-12-30',
        title: 'Strength',
        category: 'push',
        durationMinutes: 35,
        exercises: [],
        prsBroken: [],
        createdAt: '2026-12-30T10:00:00Z',
      },
    ],
    dailyLogs: [{ date: '2026-12-30', sleepHours: 8 }],
    feedback: [
      {
        id: 'fb1',
        date: '2026-12-30',
        energyLevel: 4,
        soreness: 2,
        rpe: 6,
        perceivedRecovery: 'good',
        recordedAt: '2026-12-30T11:00:00Z',
      },
    ],
    plannedDaysPerWeek: 3,
  });
  assert.equal(populated.available, true);
  assert.ok(populated.score !== null && populated.score >= 70 && populated.score <= 100);
  assert.ok(populated.reasons.length >= 2);
});

test('Growth Timeline, Milestone Predictions, and Weekly Hunter Report are deterministic and read-only', () => {
  const state = defaultHealthSystemState(baseFitnessStore().profile);
  state.benchmarks = [
    { id: 'b1', exerciseKey: 'pushups', label: 'pushups', value: 30, unit: 'reps', recordedAt: '2026-12-29' },
  ];
  state.dailyGoldEarnedByDate = { '2026-12-30': 25, '2026-12-10': 50 };
  state.claimedDailyQuestsByDate = { '2026-12-30': ['q1', 'q2'] };

  const store = baseFitnessStore([
    {
      id: 'w1',
      date: '2026-12-30',
      title: 'Push',
      category: 'push',
      durationMinutes: 40,
      exercises: [{ id: 'e1', name: 'Push-Ups', sets: 3, reps: 15, weightKg: 0 }],
      prsBroken: [],
      createdAt: '2026-12-30T10:00:00Z',
    },
  ]);
  store.weightHistory = [{ date: '2026-12-28', weightKg: 70.2 }];

  const timeline = buildGrowthTimeline({
    workouts: store.workouts,
    weightHistory: store.weightHistory,
    systemState: state,
  });
  assert.equal(timeline.length, 3);
  assert.equal(timeline[0].date, '2026-12-30');

  const preds = predictNextMilestones({
    workoutsCount: 2,
    workoutsPerWeekPace: 2,
    streakDays: 3,
    questsCompletedCount: 4,
    defeatedBossIds: [],
  });
  assert.ok(preds.length >= 3);
  assert.ok(preds.every((p) => p.readOnly === true));

  const report = buildWeeklyHunterReport({
    todayStr: '2026-12-31',
    fitnessStore: store,
    systemState: state,
    prCount: 1,
  });
  assert.equal(report.completedWorkouts, 1);
  assert.equal(report.totalMinutes, 40);
  assert.equal(report.confirmedLocalTokens, 25); // excludes 2026-12-10 outside 7d window
  assert.equal(report.questsClaimedLast7Days, 2);
  assert.equal(report.serverConfirmedXpLabel, 'Local Only · No Server XP Sync');
});

test('saveFitnessOfflineStore reports non-browser unavailability honestly instead of swallowing errors', () => {
  const res = saveFitnessOfflineStore('u1', defaultFitnessOfflineStore());
  assert.equal(res.ok, false);
  assert.ok(typeof res.error === 'string' && res.error.length > 0);
});
