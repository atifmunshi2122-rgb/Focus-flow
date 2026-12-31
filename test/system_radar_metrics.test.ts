import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBossRadarDataset,
  buildFocusRadarDataset,
  buildMuscleBalanceMetrics,
  buildTrainRadarDataset,
} from '../src/lib/fitness/systemRadarMetrics.ts';

test('SystemRadarMetrics treats missing data as Not logged (not zero) and marks partial profiles', () => {
  const trainEmpty = buildTrainRadarDataset({
    todayStr: '2026-12-31',
    timeframe: '7d',
    workouts: [],
    homeSessions: [],
    plannedPerWeek: 3,
    recoveryLogs: [],
    strengthScorePct: null,
    benchmarkCount: 0,
  });
  assert.equal(trainEmpty.hasEnoughData, false);
  assert.equal(trainEmpty.metricKind, 'measured_health');
  assert.ok(trainEmpty.emptyReason && trainEmpty.emptyReason.length > 0);
  assert.equal(trainEmpty.axes.every((a) => !a.available && a.rawDisplay === 'Not logged'), true);

  const focusEmpty = buildFocusRadarDataset({
    todayStr: '2026-12-31',
    timeframe: '7d',
    sessions: [],
    consistencyStreak: 0,
  });
  assert.equal(focusEmpty.hasEnoughData, false);
});

test('SystemRadarMetrics deduplicates canonical records, respects timezone todayStr, and separates RPG attributes', () => {
  const train = buildTrainRadarDataset({
    todayStr: '2026-12-31',
    timeframe: '7d',
    workouts: [
      { id: 'w1', date: '2026-12-31', durationMin: 45, category: 'mobility' },
      { id: 'w1', date: '2026-12-31', durationMin: 45, category: 'mobility' },
      { id: 'w0', date: '2026-12-20', durationMin: 30, category: 'strength' },
    ],
    homeSessions: [{ id: 'h1', dateKey: '2026-12-30', durationMin: 20, muscles: ['core'] }],
    plannedPerWeek: 3,
    recoveryLogs: [{ dateKey: '2026-12-31', rating: 'great' }],
    strengthScorePct: 60,
    benchmarkCount: 2,
  });

  assert.equal(train.hasEnoughData, true);
  assert.equal(train.isPartial, false);
  assert.equal(train.axes.find((a) => a.key === 'consistency')?.sampleCount, 2);
  assert.equal(train.axes.find((a) => a.key === 'strength')?.value, 60);
  assert.equal(train.axes.find((a) => a.key === 'recovery')?.value, 100);
  assert.ok(typeof train.axes.find((a) => a.key === 'endurance')?.previousValue === 'number');

  const boss = buildBossRadarDataset({
    strength: 25,
    agility: 20,
    vitality: 30,
    sense: 15,
    ceilings: { strength: 50, agility: 50, vitality: 50, sense: 50 },
    consistencyStreak: 15,
  });
  assert.equal(boss.hasEnoughData, true);
  assert.equal(boss.metricKind, 'rpg_attributes');
  assert.equal(boss.axes.find((a) => a.key === 'strength')?.value, 50);
  assert.equal(boss.axes.find((a) => a.key === 'consistency')?.value, 50);

  const muscleBalance = buildMuscleBalanceMetrics(
    [{ id: 'w1', category: 'strength' }, { id: 'w1', category: 'strength' }],
    [{ id: 'h1', muscles: ['core'] }]
  );
  assert.deepEqual(muscleBalance, [
    { muscle: 'strength', sessions: 1, sharePct: 50 },
    { muscle: 'core', sessions: 1, sharePct: 50 },
  ]);
});
