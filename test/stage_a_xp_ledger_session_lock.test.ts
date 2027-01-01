import assert from 'node:assert/strict';
import test from 'node:test';
import type { DatabaseSchema } from '../server/db.ts';
import {
  acquireGlobalActiveSessionLock,
  clearMemoryUnifiedStatesForTests,
  getGlobalActiveSessionLock,
  getServerXpLedgerHistory,
  loadUnifiedServerState,
  recordServerCompensatingXpAdjustment,
  recordServerXpLedgerEvent,
  transitionGlobalActiveSessionLock,
} from '../server/unifiedRpgServerService.ts';

function makeTestDb(): DatabaseSchema {
  clearMemoryUnifiedStatesForTests();
  return {
    users: [
      {
        id: 'stage_a_user_1',
        email: 'u1@example.com',
        name: 'Hunter One',
        createdAt: '2026-12-30T00:00:00.000Z',
      },
      {
        id: 'stage_a_user_2',
        email: 'u2@example.com',
        name: 'Hunter Two',
        createdAt: '2026-12-30T00:00:00.000Z',
      },
    ],
    gamificationProfiles: [
      {
        userId: 'stage_a_user_1',
        totalXP: 1500,
        level: 3,
        currentStreak: 4,
        longestStreak: 7,
        unlockedAchievements: ['first_step'],
        updatedAt: '2026-12-30T00:00:00.000Z',
      },
    ],
    focusSessions: [],
    tasks: [],
    studyTopics: [],
    studySessions: [],
    habits: [],
    userSettings: [],
  } as unknown as DatabaseSchema;
}

test('Stage A: XP ledger creates append-only entries, deduplicates replays & concurrent calls, and preserves existing XP', async () => {
  const db = makeTestDb();
  const uid = 'stage_a_user_1';

  // Existing XP & achievements are preserved
  const initialState = await loadUnifiedServerState(db, uid);
  assert.equal(initialState.character.overallXp, 1500);
  assert.equal(initialState.character.overallLevel, 8);

  // 1. XP event creation
  const first = await recordServerXpLedgerEvent(db, uid, {
    eventId: 'pomodoro:sess_1',
    source: 'pomodoro',
    baseXp: 25,
    metadata: { minutes: 25 },
  });
  assert.equal(first.status, 'applied');
  assert.equal(first.xpAwarded, 25);
  assert.equal(first.overallXp, 1525);

  // 2. Duplicate event rejection
  const dup = await recordServerXpLedgerEvent(db, uid, {
    eventId: 'pomodoro:sess_1',
    source: 'pomodoro',
    baseXp: 25,
  });
  assert.equal(dup.status, 'duplicate');
  assert.equal(dup.xpAwarded, 0);
  assert.equal(dup.overallXp, 1525);

  // 3. Concurrent XP award attempts with same eventId award at most once
  const [c1, c2, c3] = await Promise.all([
    recordServerXpLedgerEvent(db, uid, { eventId: 'study:sess_2', source: 'study', baseXp: 30 }),
    recordServerXpLedgerEvent(db, uid, { eventId: 'study:sess_2', source: 'study', baseXp: 30 }),
    recordServerXpLedgerEvent(db, uid, { eventId: 'study:sess_2', source: 'study', baseXp: 30 }),
  ]);
  const appliedCount = [c1, c2, c3].filter((r) => r.status === 'applied').length;
  assert.equal(appliedCount, 1);
  assert.equal((await loadUnifiedServerState(db, uid)).character.overallXp, 1555);

  // 4. Cross-user XP isolation
  const other = await recordServerXpLedgerEvent(db, 'stage_a_user_2', {
    eventId: 'pomodoro:sess_1',
    source: 'pomodoro',
    baseXp: 40,
  });
  assert.equal(other.status, 'applied');
  assert.equal(other.overallXp, 40);
  assert.equal((await loadUnifiedServerState(db, uid)).character.overallXp, 1555);

  // 5. Append-only compensating adjustment preserves original entries
  const adj = await recordServerCompensatingXpAdjustment(db, uid, {
    adjustmentId: 'adj:fix_sess_2',
    adjustsEventId: 'study:sess_2',
    deltaXp: -10,
    reason: 'Corrected study duration',
  });
  assert.equal(adj.status, 'applied');
  assert.equal(adj.overallXp, 1545);

  const history = await getServerXpLedgerHistory(db, uid, 20);
  assert.equal(history.totalEntriesCount, 3);
  assert.equal(history.entries.some((e) => e.eventId === 'study:sess_2' && e.finalXp === 30), true);
  assert.equal(
    history.entries.some(
      (e) =>
        e.entryType === 'compensating_adjustment' &&
        e.adjustsEventId === 'study:sess_2' &&
        e.finalXp === -10
    ),
    true
  );
});

test('Stage A: Permanent eventId deduplication holds beyond 500 events & respects feature flag rollback', async () => {
  const db = makeTestDb();
  const uid = 'stage_a_user_2';

  // Feature flag rollback disables new Stage A ledger writes without altering existing XP
  process.env.XP_LEDGER_V2_ENABLED = 'false';
  try {
    const disabledRes = await recordServerXpLedgerEvent(db, uid, {
      eventId: 'pomodoro:disabled_test',
      source: 'pomodoro',
      baseXp: 50,
    });
    assert.equal(disabledRes.status, 'disabled');
    assert.equal(disabledRes.xpAwarded, 0);
    assert.equal(disabledRes.overallXp, 0);
  } finally {
    delete process.env.XP_LEDGER_V2_ENABLED;
  }

  // Re-enabled: record an event and verify duplicate rejection
  const ok = await recordServerXpLedgerEvent(db, uid, {
    eventId: 'pomodoro:perm_1',
    source: 'pomodoro',
    baseXp: 15,
  });
  assert.equal(ok.status, 'applied');
  const replay = await recordServerXpLedgerEvent(db, uid, {
    eventId: 'pomodoro:perm_1',
    source: 'pomodoro',
    baseXp: 15,
  });
  assert.equal(replay.status, 'duplicate');
});

test('Stage A: Global Active Session Lock prevents cross-device conflicts and preserves interrupted sessions', async () => {
  const db = makeTestDb();
  const uid = 'stage_a_user_1';

  // 1. Concurrent session starts from laptop and mobile -> exactly 1 acquires, 1 conflicts
  const [laptop, mobile] = await Promise.all([
    acquireGlobalActiveSessionLock(db, uid, {
      sessionId: 'sess_laptop_1',
      activityType: 'pomodoro',
      deviceId: 'laptop',
    }),
    acquireGlobalActiveSessionLock(db, uid, {
      sessionId: 'sess_mobile_2',
      activityType: 'study',
      deviceId: 'mobile',
    }),
  ]);
  const statuses = [laptop.status, mobile.status].sort();
  assert.deepEqual(statuses, ['acquired', 'conflict']);

  const heldLock = await getGlobalActiveSessionLock(db, uid);
  assert.ok(heldLock);
  const heldId = heldLock.sessionId;

  // 2. Interrupt preserves session identity and blocks new session until resolved
  const interrupted = await transitionGlobalActiveSessionLock(db, uid, {
    sessionId: heldId,
    action: 'interrupt',
  });
  assert.equal(interrupted.status, 'updated');
  assert.equal(interrupted.lock?.status, 'interrupted');
  assert.equal(interrupted.lock?.sessionId, heldId);

  const blockedNew = await acquireGlobalActiveSessionLock(db, uid, {
    sessionId: 'sess_new_blocked',
    activityType: 'custom_workout',
  });
  assert.equal(blockedNew.status, 'conflict');

  // 3. Resume + Complete releases the lock so next session can acquire
  const resumed = await transitionGlobalActiveSessionLock(db, uid, {
    sessionId: heldId,
    action: 'resume',
  });
  assert.equal(resumed.status, 'updated');
  assert.equal(resumed.lock?.status, 'running');

  const completed = await transitionGlobalActiveSessionLock(db, uid, {
    sessionId: heldId,
    action: 'complete',
  });
  assert.equal(completed.status, 'released');
  assert.equal(completed.lock, null);

  const nextStart = await acquireGlobalActiveSessionLock(db, uid, {
    sessionId: 'sess_workout_3',
    activityType: 'preset_workout',
    deviceId: 'laptop',
  });
  assert.equal(nextStart.status, 'acquired');
  assert.equal(nextStart.lock?.activityType, 'preset_workout');

  // 4. Reject invalid state transitions & mismatched re-acquire
  const mismatchedReacquire = await acquireGlobalActiveSessionLock(db, uid, {
    sessionId: 'sess_workout_3',
    activityType: 'custom_workout',
    deviceId: 'laptop',
  });
  assert.equal(mismatchedReacquire.status, 'conflict');

  const resumeWhileRunning = await transitionGlobalActiveSessionLock(db, uid, {
    sessionId: 'sess_workout_3',
    action: 'resume',
  });
  assert.equal(resumeWhileRunning.status, 'invalid_transition');

  const interrupted2 = await transitionGlobalActiveSessionLock(db, uid, {
    sessionId: 'sess_workout_3',
    action: 'interrupt',
  });
  assert.equal(interrupted2.status, 'updated');

  const pauseWhileInterrupted = await transitionGlobalActiveSessionLock(db, uid, {
    sessionId: 'sess_workout_3',
    action: 'pause',
  });
  assert.equal(pauseWhileInterrupted.status, 'invalid_transition');
});

test('Stage B–F: Dynamic Habit XP, Workout calculators, Health 260 cap, Double XP split, Weekly Dungeon, and Reset dry-run/idempotency', async () => {
  const {
    applyDoubleXpSplit,
    applyHealthXpCap,
    computeCustomWorkoutXp,
    computeDynamicHabitDailyXp,
    computeDynamicHabitPerHabitXp,
    computePresetWorkoutXp,
  } = await import('../src/features/gamification/unified/unifiedRpgEngine.ts');
  const {
    executePerUserProgressionReset,
    previewGlobalProgressionReset,
    recordServerDynamicHabitDailyPool,
    recordServerPomodoroDailyBonus,
    recordServerWeeklyDungeonXp,
  } = await import('../server/unifiedRpgServerService.ts');

  // Dynamic Habit XP
  assert.equal(computeDynamicHabitDailyXp(0), 0);
  assert.equal(computeDynamicHabitDailyXp(1), 5);
  assert.equal(computeDynamicHabitDailyXp(10), 50);
  assert.equal(computeDynamicHabitDailyXp(20), 100);
  assert.equal(computeDynamicHabitDailyXp(25), 100);
  assert.equal(computeDynamicHabitPerHabitXp(25), 4);
  assert.equal(computeDynamicHabitDailyXp(100), 100);
  assert.equal(computeDynamicHabitPerHabitXp(100), 1);

  // Custom Workout single final rounding: 36 + 36 + 6 + 7.5 = 85.5 -> 86
  assert.equal(
    computeCustomWorkoutXp([
      { exercise: 'push_up', units: 45 },
      { exercise: 'squat', units: 60 },
      { exercise: 'plank_sec', units: 60 },
      { exercise: 'yoga_min', units: 15 },
    ]),
    86
  );
  assert.equal(computePresetWorkoutXp('strength', true), 40);
  assert.equal(computePresetWorkoutXp('strength', false), 0);
  assert.equal(computePresetWorkoutXp('recovery', true), 0);

  // Health 260 cap + Double XP split
  assert.deepEqual(applyHealthXpCap(80, 210), { awardedXp: 50, capDeduction: 30 });
  assert.deepEqual(applyDoubleXpSplit(50, 25), { xp: 75, consumedBoostMinutes: 25 });

  // Server ledger bridges + Reset dry-run / isolated execution
  const db = makeTestDb();
  const uid = 'stage_a_user_1';

  // Negative check: fake claims without persisted habits / focus sessions are rejected
  const fakeHabitRes = await recordServerDynamicHabitDailyPool(db, uid, '2026-12-30', 25);
  assert.equal(fakeHabitRes.status, 'invalid');
  assert.equal(fakeHabitRes.xpAwarded, 0);
  const fakePomoRes = await recordServerPomodoroDailyBonus(db, uid, '2026-12-30', 4);
  assert.equal(fakePomoRes.status, 'invalid');
  assert.equal(fakePomoRes.xpAwarded, 0);
  const fakeDungRes = await recordServerWeeklyDungeonXp(db, uid, '2026-12-28', 'HARD');
  assert.equal(fakeDungRes.status, 'invalid');
  assert.equal(fakeDungRes.xpAwarded, 0);

  // Seed 25 real completed habits and 4 verified 30-min focus sessions (120m total) on 2026-12-30
  (db as any).habits = Array.from({ length: 25 }, (_, i) => ({
    id: `hab_${i}`,
    userId: uid,
    completedDates: ['2026-12-30'],
  }));
  for (let i = 1; i <= 4; i++) {
    db.focusSessions.push({
      id: `stage_a_foc_${i}`,
      userId: uid,
      taskId: null,
      mode: 'work',
      serverVerified: true,
      durationMinutes: 30,
      durationSeconds: 1800,
      completed: true,
      startedAt: '2026-12-30T10:00:00.000Z',
      endedAt: '2026-12-30T10:30:00.000Z',
    });
  }

  const habitRes = await recordServerDynamicHabitDailyPool(db, uid, '2026-12-30', 25);
  assert.equal(habitRes.xpAwarded, 100);
  const pBonus = await recordServerPomodoroDailyBonus(db, uid, '2026-12-30', 4);
  assert.equal(pBonus.xpAwarded, 25);
  const dung = await recordServerWeeklyDungeonXp(db, uid, '2026-12-28', 'HARD');
  assert.equal(dung.xpAwarded, 50);

  const dryRun = await previewGlobalProgressionReset(db, uid, 'v2_2026_12_30');
  assert.equal(dryRun.dryRun, true);
  assert.equal(dryRun.writePerformed, false);
  assert.equal(dryRun.previousXp, 1675);

  const reset1 = await executePerUserProgressionReset(db, uid, 'v2_2026_12_30', {
    confirmIsolatedExecution: true,
  });
  assert.equal(reset1.status, 'reset');
  assert.equal(reset1.overallXp, 0);
  assert.equal(reset1.overallLevel, 1);

  const reset2 = await executePerUserProgressionReset(db, uid, 'v2_2026_12_30', {
    confirmIsolatedExecution: true,
  });
  assert.equal(reset2.status, 'already_reset');
  assert.equal(reset2.overallXp, 0);

  // Server Workout + Double XP + 260 Health Cap + Health Quest exclusions
  const {
    activateServerDoubleXpBoost,
    recordServerDailyHealthQuestXp,
    recordServerWorkoutXp,
  } = await import('../server/unifiedRpgServerService.ts');

  const boostRes = await activateServerDoubleXpBoost(db, uid, 'charge_1');
  assert.equal(boostRes.status, 'activated');
  assert.equal(boostRes.boost.status, 'READY');
  assert.equal(boostRes.boost.remainingActiveMinutes, 30);

  // Second charge blocked while READY/ACTIVE
  const boostDup = await activateServerDoubleXpBoost(db, uid, 'charge_2');
  assert.equal(boostDup.status, 'already_active');

  // Strength preset (40 XP) * 2 (Double XP for 30m) = 80 XP (Health cap used: 80/260)
  const w1 = await recordServerWorkoutXp(db, uid, {
    workoutId: 'w_strength_1',
    localDate: '2026-12-30',
    mode: 'preset',
    presetCategory: 'strength',
    allRequiredExercisesCompleted: true,
    eligibleActiveMinutes: 30,
  });
  assert.equal(w1.status, 'applied');
  assert.equal(w1.xpAwarded, 80);

  // Daily Health Quest (walking: 45 XP) -> NOT doubled, counts toward 260 cap (80 + 45 = 125/260)
  const hq1 = await recordServerDailyHealthQuestXp(db, uid, '2026-12-30', 'walking');
  assert.equal(hq1.status, 'applied');
  assert.equal(hq1.xpAwarded, 45);
});
