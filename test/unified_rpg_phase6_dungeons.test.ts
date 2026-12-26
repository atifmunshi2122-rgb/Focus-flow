import test from 'node:test';
import assert from 'node:assert/strict';

import type { DatabaseSchema } from '../server/db.ts';
import {
  claimServerDungeonRun,
  clearMemoryUnifiedStatesForTests,
  createServerDungeonRun,
  loadUnifiedServerState,
  recordServerUnifiedEvent,
} from '../server/unifiedRpgServerService.ts';

function makeEmptyDb(): DatabaseSchema {
  return {
    users: [],
    userSettings: [],
    gamificationProfiles: [],
    xpTransactions: [],
    xpLedger: [],
    studyTopics: [],
    studyRevisions: [],
    studyGoals: [],
    focusSessions: [],
    tasks: [],
    bills: [],
    savingsGoals: [],
    habits: [],
  } as unknown as DatabaseSchema;
}

test('Phase 6.1: server Gate lifecycle enforces S-Rank key/rank access, deduplicates focus sessions, clears & claims once', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = makeEmptyDb();
  const uid = 'guest_p6_dungeon';
  await loadUnifiedServerState(db, uid);

  // S-Rank without key or 300 sessions is denied
  const blockedS = await createServerDungeonRun(db, uid, {
    title: 'Forbidden Red Gate',
    grade: 's_rank',
    requestId: 'req_s_blocked',
  });
  assert.equal(blockedS.status, 'not_eligible');

  // Seed 1 hidden_dungeon_key -> S-Rank consumes key atomically
  const st = await loadUnifiedServerState(db, uid);
  st.rpgState.relicInventory.hidden_dungeon_key = 1;
  const sGate = await createServerDungeonRun(db, uid, {
    title: 'Red Gate Trial',
    grade: 's_rank',
    requestId: 'req_s_ok',
  });
  assert.equal(sGate.status, 'created');
  assert.equal(sGate.run?.targetVerifiedSessions, 12);
  assert.equal(sGate.run?.consumedKey, true);
  assert.equal(sGate.rpgState.relicInventory.hidden_dungeon_key, 0);

  // Duplicate requestId does not create a second run or consume another key
  const sDup = await createServerDungeonRun(db, uid, {
    title: 'Red Gate Trial',
    grade: 's_rank',
    requestId: 'req_s_ok',
  });
  assert.equal(sDup.status, 'duplicate');
  assert.equal(sDup.rpgState.dungeonRuns?.length, 1);

  // Create normal Gate (4 sessions) — placed first so it becomes first active Gate
  const normal = await createServerDungeonRun(db, uid, {
    title: 'Sprint Gate',
    grade: 'normal',
    requestId: 'req_norm_1',
  });
  assert.equal(normal.status, 'created');
  assert.equal(normal.rpgState.dungeonRuns?.length, 2);
  const normId = normal.run!.runId;

  // Claim before clear is rejected
  const earlyClaim = await claimServerDungeonRun(db, uid, normId);
  assert.equal(earlyClaim.status, 'not_ready');

  // Complete 4 verified focus sessions (with a replay on session 1)
  for (let i = 1; i <= 4; i++) {
    (db.focusSessions as unknown as Array<Record<string, unknown>>).push({
      id: `p6_ses_${i}`,
      userId: uid,
      mode: 'work',
      status: 'completed',
      source: 'live_timer',
      durationMinutes: 25,
      deletedAt: null,
    });
    await recordServerUnifiedEvent(db, uid, {
      eventId: `evt_p6_f_${i}`,
      sourceKey: `focus:p6_ses_${i}`,
      ownerUid: uid,
      type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
      sourceRecordId: `p6_ses_${i}`,
      occurredAt: '2026-12-26T12:00:00.000Z',
      verified: false,
    });
  }
  // Replay session 1 with new eventId must NOT advance the next active S-Rank Gate
  await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_p6_f_1_replay',
    sourceKey: 'focus:p6_ses_1',
    ownerUid: uid,
    type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
    sourceRecordId: 'p6_ses_1',
    occurredAt: '2026-12-26T12:10:00.000Z',
    verified: false,
  });

  const after = await loadUnifiedServerState(db, uid);
  const clearedNorm = after.rpgState.dungeonRuns?.find((r) => r.runId === normId);
  const untouchedS = after.rpgState.dungeonRuns?.find((r) => r.runId === sGate.run!.runId);
  assert.equal(clearedNorm?.status, 'cleared');
  assert.equal(clearedNorm?.completedVerifiedSessions, 4);
  assert.equal(untouchedS?.completedVerifiedSessions, 0);

  // Claim once succeeds; duplicate returns already_claimed; wrong runId returns not_found
  const c1 = await claimServerDungeonRun(db, uid, normId);
  assert.equal(c1.status, 'claimed');
  const c2 = await claimServerDungeonRun(db, uid, normId);
  assert.equal(c2.status, 'already_claimed');
  const cMiss = await claimServerDungeonRun(db, uid, 'run_nonexistent');
  assert.equal(cMiss.status, 'not_found');
});
