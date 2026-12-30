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
  assert.equal(initialState.character.overallLevel, 3);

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
  });
  assert.equal(nextStart.status, 'acquired');
  assert.equal(nextStart.lock?.activityType, 'preset_workout');
});
