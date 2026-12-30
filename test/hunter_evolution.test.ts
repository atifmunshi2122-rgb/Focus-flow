import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMissionHistoryTimeline,
  computePersonalRecords,
  evaluateEnvironmentEvolution,
  evaluateHunterEvolution,
  evaluateTrainingAcademy,
} from '../src/lib/fitness/hunterEvolutionEngine.ts';
import { defaultHealthSystemState, migrateHealthSystemState } from '../src/lib/fitness/healthSystemEngine.ts';
import { loadFitnessStore } from '../src/lib/fitnessEngine.ts';
import { loadHomeWorkoutStore } from '../src/lib/homeWorkoutEngine.ts';

test('Hunter Evolution: Personal Records never invent missing records and distinguish verified vs estimated', () => {
  const state = defaultHealthSystemState();
  const fitnessStore = loadFitnessStore('pr_uid_empty');
  const homeStore = loadHomeWorkoutStore('pr_uid_empty');

  const emptyRecords = computePersonalRecords({
    systemState: state,
    fitnessStore,
    homeWorkoutStore: homeStore,
    focusSessions: [],
    consistencyStreak: 0,
    timezone: 'Asia/Kolkata',
  });
  assert.equal(emptyRecords.every((r) => r.value === null), true);

  state.benchmarks.push({
    id: 'b1',
    exerciseKey: 'bench_kg',
    label: 'Bench Press',
    value: 80,
    unit: 'kg',
    recordedAt: '2026-12-29',
  });
  fitnessStore.workouts.push({
    id: 'w1',
    date: '2026-12-29',
    title: 'Chest',
    category: 'home',
    durationMinutes: 40,
    exercises: [],
    prsBroken: [],
    createdAt: '2026-12-29T10:00:00.000Z',
  });
  const populated = computePersonalRecords({
    systemState: state,
    fitnessStore,
    homeWorkoutStore: homeStore,
    focusSessions: [],
    consistencyStreak: 2,
    timezone: 'Asia/Kolkata',
  });
  const lift = populated.find((r) => r.id === 'pr_best_lift');
  assert.equal(lift?.value, 80);
  assert.equal(lift?.unit, 'kg');
  assert.ok(lift?.note?.includes('not population percentile'));
});

test('Hunter Evolution: Mission History, Academy, Evolution & Environment preserve unlocked stages', () => {
  const state = defaultHealthSystemState();
  state.dynamicQuestsByDate = {
    '2026-12-28': [
      {
        id: 'dq_1',
        dateKey: '2026-12-28',
        category: 'training',
        difficulty: 'NORMAL',
        title: 'Strength Session',
        description: 'Log 1 workout',
        conditionText: 'Log 1 workout',
        reason: 'Baseline',
        target: 1,
        rewardCoins: 10,
        status: 'AVAILABLE',
        relatedTab: 'training',
      },
    ],
  };
  state.claimedDailyQuestsByDate = { '2026-12-29': ['hq_workout'] };

  const history = buildMissionHistoryTimeline({ systemState: state, todayStr: '2026-12-30' });
  assert.equal(history.length, 2);
  assert.equal(history.find((h) => h.id === 'dq_1')?.status, 'EXPIRED');
  assert.equal(history.find((h) => h.id === 'daily_2026-12-29_hq_workout')?.status, 'CLAIMED');

  const academy = evaluateTrainingAcademy({ workoutsCount: 6, benchmarksCount: 0, defeatedBossesCount: 0 });
  assert.equal(academy.find((a) => a.id === 'beginner')?.unlocked, true);
  assert.equal(academy.find((a) => a.id === 'intermediate')?.unlocked, true);
  assert.equal(academy.find((a) => a.id === 'advanced')?.unlocked, false);

  const evo = evaluateHunterEvolution({
    onboardingCompleted: true,
    workoutsCount: 1,
    defeatedBossesCount: 0,
    hunterLevel: 1,
    hunterRank: 'E',
    previouslyUnlockedIds: ['evo_vanguard'],
  });
  assert.equal(evo.find((e) => e.id === 'evo_vanguard')?.unlocked, true); // preserved!

  const envs = evaluateEnvironmentEvolution({
    onboardingCompleted: true,
    workoutsCount: 4,
    defeatedBossesCount: 0,
    hunterLevel: 2,
    hunterRank: 'E',
  });
  assert.equal(envs.find((e) => e.id === 'env_training_hall')?.unlocked, true);
  assert.equal(envs.find((e) => e.id === 'env_shadow_realm')?.unlocked, false);

  const migrated = migrateHealthSystemState({ selectedEvolutionId: 'evo_vanguard', featuredAchievementIds: ['a1', 'a2', 'a3', 'a4'] });
  assert.equal(migrated.selectedEvolutionId, 'evo_vanguard');
  assert.equal(migrated.featuredAchievementIds?.length, 3);
});
