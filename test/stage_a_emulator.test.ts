import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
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
import { getAdminFirestore } from '../server/firebaseAdmin.ts';

const isEmulatorRunning = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const skipReason = !isEmulatorRunning
  ? 'Live Firestore emulator host not detected (run via firebase emulators:exec --only firestore)'
  : false;

function makeEmulatorDb(uidA: string, uidB: string): DatabaseSchema {
  clearMemoryUnifiedStatesForTests();
  return {
    users: [
      { id: uidA, email: `${uidA}@example.com`, name: 'Hunter A', createdAt: '2026-12-30T00:00:00.000Z' },
      { id: uidB, email: `${uidB}@example.com`, name: 'Hunter B', createdAt: '2026-12-30T00:00:00.000Z' },
    ],
    gamificationProfiles: [],
    focusSessions: [],
    tasks: [],
    studyTopics: [],
    studySessions: [],
    habits: [],
    userSettings: [],
  } as unknown as DatabaseSchema;
}

test('Stage A Emulator: concurrent Firestore XP transactions, archival >500 idempotency, and adjustment validation', { skip: skipReason }, async () => {
  const uidA = `emu_stage_a_u1_${Date.now()}`;
  const uidB = `emu_stage_a_u2_${Date.now()}`;
  const db = makeEmulatorDb(uidA, uidB);
  const adminDb = getAdminFirestore();

  // 1. Concurrent award attempts with identical eventId -> strictly 1 applied
  const [r1, r2, r3] = await Promise.all([
    recordServerXpLedgerEvent(db, uidA, { eventId: 'pomodoro:emu_race_1', source: 'pomodoro', baseXp: 25 }),
    recordServerXpLedgerEvent(db, uidA, { eventId: 'pomodoro:emu_race_1', source: 'pomodoro', baseXp: 25 }),
    recordServerXpLedgerEvent(db, uidA, { eventId: 'pomodoro:emu_race_1', source: 'pomodoro', baseXp: 25 }),
  ]);
  assert.equal([r1, r2, r3].filter((r) => r.status === 'applied').length, 1);

  // 2. Concurrent distinct XP events -> zero lost updates & profile.totalXP matches character.overallXp
  const distinct = await Promise.all([
    recordServerXpLedgerEvent(db, uidA, { eventId: 'study:emu_d1', source: 'study', baseXp: 10 }),
    recordServerXpLedgerEvent(db, uidA, { eventId: 'study:emu_d2', source: 'study', baseXp: 15 }),
    recordServerXpLedgerEvent(db, uidA, { eventId: 'study:emu_d3', source: 'study', baseXp: 20 }),
  ]);
  assert.equal(distinct.filter((r) => r.status === 'applied').length, 3);
  const stateAfter = await loadUnifiedServerState(db, uidA);
  assert.equal(stateAfter.character.overallXp, 70);

  const rawSnap = await adminDb.collection('users').doc(uidA).collection('gamification').doc('state').get();
  assert.equal(rawSnap.exists, true);
  assert.equal((rawSnap.data()?.profile as { totalXP?: number })?.totalXP, 70);

  // 3. Seed >500 processedEventIds to verify archival idempotency & archived xp_ledger history read
  const oldEventId = 'pomodoro:archived_oldest_0';
  const seedIds = [oldEventId, ...Array.from({ length: 505 }, (_, i) => `pomodoro:bulk_${i}`)];
  const seedEntries = Array.from({ length: 205 }, (_, i) => ({
    entryId: `xpl_seed_${i}`,
    eventId: `pomodoro:bulk_${i}`,
    userId: uidA,
    source: 'pomodoro',
    entryType: 'award' as const,
    baseXp: 5,
    multiplierApplied: 1,
    capDeduction: 0,
    finalXp: 5,
    createdAt: `2026-12-30T00:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}.000Z`,
  }));
  await adminDb
    .collection('users')
    .doc(uidA)
    .collection('gamification')
    .doc('state')
    .set(
      {
        unifiedState: {
          ...stateAfter,
          xpLedger: {
            recentEntries: seedEntries,
            processedEventIds: seedIds,
            totalEntriesCount: 205,
          },
        },
      },
      { merge: true }
    );

  // Trigger compaction by recording one new event
  const postSeed = await recordServerXpLedgerEvent(db, uidA, {
    eventId: 'pomodoro:post_seed_trigger',
    source: 'pomodoro',
    baseXp: 5,
  });
  assert.equal(postSeed.status, 'applied');

  // Now replay the evicted oldEventId -> MUST be rejected via xp_idempotency shard
  const replayEvicted = await recordServerXpLedgerEvent(db, uidA, {
    eventId: oldEventId,
    source: 'pomodoro',
    baseXp: 100,
  });
  assert.equal(replayEvicted.status, 'duplicate');
  assert.equal(replayEvicted.xpAwarded, 0);

  // Archived xp_ledger entries (>200) are readable via getServerXpLedgerHistory
  const history = await getServerXpLedgerHistory(db, uidA, 200);
  assert.equal(history.entries.length, 200);

  // 4. Compensating adjustment rejects non-existent target & accepts existing archived target
  const badAdj = await recordServerCompensatingXpAdjustment(db, uidA, {
    adjustmentId: 'adj:bad_1',
    adjustsEventId: 'nonexistent:event_999',
    deltaXp: -10,
    reason: 'Invalid target',
  });
  assert.equal(badAdj.status, 'invalid');

  const goodAdj = await recordServerCompensatingXpAdjustment(db, uidA, {
    adjustmentId: 'adj:good_1',
    adjustsEventId: oldEventId,
    deltaXp: -5,
    reason: 'Archived event correction',
  });
  assert.equal(goodAdj.status, 'applied');

  // 5. Cross-UID isolation
  const stateB = await loadUnifiedServerState(db, uidB);
  assert.equal(stateB.character.overallXp, 0);

  // 6. Concurrent session lock acquisition across two devices in Firestore
  const [dev1, dev2] = await Promise.all([
    acquireGlobalActiveSessionLock(db, uidA, { sessionId: 'emu_sess_1', activityType: 'pomodoro', deviceId: 'mac' }),
    acquireGlobalActiveSessionLock(db, uidA, { sessionId: 'emu_sess_2', activityType: 'study', deviceId: 'phone' }),
  ]);
  assert.deepEqual([dev1.status, dev2.status].sort(), ['acquired', 'conflict']);

  const held = await getGlobalActiveSessionLock(db, uidA);
  assert.ok(held);
  const badTrans = await transitionGlobalActiveSessionLock(db, uidA, {
    sessionId: held.sessionId,
    action: 'resume', // invalid while running
  });
  assert.equal(badTrans.status, 'invalid_transition');

  const done = await transitionGlobalActiveSessionLock(db, uidA, {
    sessionId: held.sessionId,
    action: 'complete',
  });
  assert.equal(done.status, 'released');
});
