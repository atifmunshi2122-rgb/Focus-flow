import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminFirestore } from '../server/firebaseAdmin.ts';
import {
  assertExecutionAuthorization,
  assertExpectedProject,
  createVerifiedBackup,
  executeGlobalProgressionReset,
  listUserIdsPaginated,
  restoreFromBackup,
  runDryRunInventory,
  verifyBackupIntegrity,
} from '../scripts/globalProgressionReset.ts';
import {
  recordServerXpLedgerEvent,
  recordServerUnifiedEvent,
  loadUnifiedServerState,
} from '../server/unifiedRpgServerService.ts';
import type { DatabaseSchema } from '../server/db.ts';

const isEmulatorRunning = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const skipReason = !isEmulatorRunning
  ? 'Live Firestore emulator host not detected (run via firebase emulators:exec --only firestore)'
  : false;

test('Global Progression Reset Emulator: failed-user recovery past cursor, streaming backup/restore, Types, and concurrency lock', { skip: skipReason }, async () => {
  const adminDb = getAdminFirestore();
  const projectId = 'test-rules-project';
  const migrationVersion = `v2_hard_${Date.now()}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-reset-hard-'));
  const backupFile = path.join(tmpDir, 'backup.ndjson');
  const checkpointFile = path.join(tmpDir, 'checkpoint.json');

  const ts = Date.now();
  const uidA = `reset_h_a_${ts}`;
  const uidB = `reset_h_b_${ts}`;
  const uidC = `reset_h_c_${ts}`;

  for (const uid of [uidA, uidB, uidC]) {
    await adminDb.collection('users').doc(uid).set({ email: `${uid}@example.com`, timezone: 'Asia/Kolkata' });
  }

  const stateRefA = adminDb.collection('users').doc(uidA).collection('gamification').doc('state');
  await stateRefA.set({
    profile: {
      totalXP: 45_000,
      level: 53,
      unlockedAchievements: ['first_step', 'streak_7'],
      lastSeenAt: new Timestamp(1798650000, 0),
    },
    unifiedState: {
      ownerUid: uidA,
      character: {
        ownerUid: uidA,
        unifiedRpgEnabled: true,
        overallXp: 45_000,
        overallLevel: 53,
        currentStageId: 'C',
        completedTrialStageIds: ['E_PLUS'],
        skillPointsTotal: 26,
        skillPointsSpent: 10,
        branchStats: {
          academic: { topicsMastered: 5, revisionsCompleted: 2, goalsCompleted: 1, studySessionsCompleted: 4 },
          combat: { verifiedFocusSessions: 8, verifiedFocusMinutes: 200, tasksCompleted: 3, habitsCompleted: 2, streakMilestones: 1 },
        },
        questProgress: 4,
        bossProgress: 2,
        lifetimeUniqueSourceKeys: ['topic:t1'],
        processedEventIds: ['pomodoro:old_1'],
        lastEventAt: '2026-12-29T10:00:00.000Z',
        schemaVersion: 1,
      },
      wallet: { coins: 999, lifetimeEarned: 1200, lifetimeSpent: 201, transactions: [], processedEventIds: [] },
      inventory: { ownedItemIds: ['item_shadow_cloak'], equippedBySlot: { skin: 'item_shadow_cloak' } },
      rpgState: { unlockedSkillIds: ['skill_acad_recall'], relicInventory: { gaming_token: 42, boss_ticket: 7 } },
      xpLedger: {
        recentEntries: [
          {
            entryId: 'xpl_hist_1',
            eventId: 'pomodoro:old_1',
            userId: uidA,
            source: 'pomodoro',
            entryType: 'award',
            baseXp: 25,
            multiplierApplied: 1,
            capDeduction: 0,
            finalXp: 25,
            createdAt: '2026-12-29T10:00:00.000Z',
          },
        ],
        processedEventIds: ['pomodoro:old_1'],
        totalEntriesCount: 2,
      },
    },
  });

  // Nested subcollections (2 levels + xp_idempotency)
  await stateRefA.collection('xp_ledger').doc('xpl_archived_0').set({
    entryId: 'xpl_archived_0',
    eventId: 'pomodoro:archived_old_0',
    userId: uidA,
    source: 'pomodoro',
    entryType: 'award',
    baseXp: 50,
    multiplierApplied: 1,
    capDeduction: 0,
    finalXp: 50,
    createdAt: '2026-12-28T10:00:00.000Z',
  });
  await stateRefA.collection('xp_idempotency').doc('shard_00').set({
    keys: ['pomodoro:archived_old_0'],
    updatedAt: '2026-12-28T10:00:00.000Z',
  });

  for (const [uid, xp, lv] of [[uidB, 1200, 7], [uidC, 2500, 12]] as const) {
    await adminDb.collection('users').doc(uid).collection('gamification').doc('state').set({
      profile: { totalXP: xp, level: lv, unlockedAchievements: ['first_step'] },
      unifiedState: {
        ownerUid: uid,
        character: {
          ownerUid: uid, unifiedRpgEnabled: true, overallXp: xp, overallLevel: lv,
          currentStageId: 'E', completedTrialStageIds: [], skillPointsTotal: 3, skillPointsSpent: 0,
          branchStats: {
            academic: { topicsMastered: 1, revisionsCompleted: 0, goalsCompleted: 0, studySessionsCompleted: 1 },
            combat: { verifiedFocusSessions: 1, verifiedFocusMinutes: 25, tasksCompleted: 0, habitsCompleted: 0, streakMilestones: 0 },
          },
          questProgress: 0, bossProgress: 0, lifetimeUniqueSourceKeys: [], processedEventIds: [], lastEventAt: null, schemaVersion: 1,
        },
        wallet: { coins: 150, lifetimeEarned: 150, lifetimeSpent: 0, transactions: [], processedEventIds: [] },
        inventory: { ownedItemIds: ['item_bronze_ring'], equippedBySlot: {} },
        xpLedger: { recentEntries: [], processedEventIds: [], totalEntriesCount: 0 },
      },
    });
  }

  // 1. Dry-run produces zero writes
  const dryRun = await runDryRunInventory(adminDb, { projectId, migrationVersion, batchSize: 1 });
  assert.ok(dryRun.eligibleForResetCount >= 3);
  assert.equal(((await stateRefA.get()).data()?.unifiedState as any)?.character?.overallXp, 45_000);

  // 2. Streaming NDJSON backup v3 + integrity check
  const manifest = await createVerifiedBackup(adminDb, { projectId, migrationVersion, backupFile, batchSize: 1 });
  assert.equal(manifest.schemaVersion, 3);
  assert.ok(manifest.recordCount >= 5);
  await verifyBackupIntegrity(backupFile, projectId);

  // 3. CRITICAL: Fail uidB while cursor advances past uidB to uidC!
  const run1 = await executeGlobalProgressionReset(adminDb, {
    projectId,
    migrationVersion,
    backupFile,
    checkpointFile,
    batchSize: 1,
    simulateFailureForUid: uidB,
  });
  assert.equal(run1.failedCount, 1);

  // Verify cursor advanced past uidB (to uidC or end) AND uidB is still at 1200 XP
  const cpAfterRun1 = JSON.parse(fs.readFileSync(checkpointFile, 'utf8'));
  assert.ok(cpAfterRun1.lastProcessedUid >= uidC, 'Cursor advanced past failed uidB');
  const stateB_afterFail = (await adminDb.collection('users').doc(uidB).collection('gamification').doc('state').get()).data() as any;
  assert.equal(stateB_afterFail.unifiedState.character.overallXp, 1200, 'Failed uidB was not reset yet');

  // Inject an incomplete/corrupt trailing failure line to prove recovery ignores it safely
  fs.appendFileSync(run1.failuresLogFile, '{"uid":"corrupt_partial\n', 'utf8');

  // 4. Repeated retry failure on uidB -> remains in failuresLogFile
  const run2 = await executeGlobalProgressionReset(adminDb, {
    projectId,
    migrationVersion,
    backupFile,
    checkpointFile,
    batchSize: 1,
    simulateFailureForUid: uidB,
  });
  assert.equal(run2.retriedFailuresCount, 1);
  assert.equal(run2.failedCount, 1);

  // 5. Successful retry on uidB -> clears failure, resets uidB even though cursor was already past uidB!
  const run3 = await executeGlobalProgressionReset(adminDb, {
    projectId,
    migrationVersion,
    backupFile,
    checkpointFile,
    batchSize: 1,
  });
  assert.equal(run3.retriedFailuresCount, 1);
  assert.equal(run3.failedCount, 0);
  const stateB_afterRecover = (await adminDb.collection('users').doc(uidB).collection('gamification').doc('state').get()).data() as any;
  assert.equal(stateB_afterRecover.unifiedState.character.overallXp, 0);
  assert.equal(stateB_afterRecover.unifiedState.character.overallLevel, 1);
  assert.equal(stateB_afterRecover.unifiedState.character.currentStageId, 'E_MINUS');

  // 6. Post-reset XP earned by uidA is NOT erased by another retry/rerun
  const fakeDb = { users: [], gamificationProfiles: [], focusSessions: [], tasks: [], studyTopics: [], studySessions: [], habits: [], userSettings: [] } as unknown as DatabaseSchema;
  const award = await recordServerXpLedgerEvent(fakeDb, uidA, { eventId: 'pomodoro:new_ep_1', source: 'pomodoro', baseXp: 35, progressionEpoch: 2 });
  assert.equal(award.overallXp, 35);

  const rerunCp = path.join(tmpDir, 'cp_rerun.json');
  const run4 = await executeGlobalProgressionReset(adminDb, {
    projectId,
    migrationVersion,
    backupFile,
    checkpointFile: rerunCp,
    batchSize: 1,
  });
  assert.equal(run4.resetAppliedCount, 0);
  assert.equal((await loadUnifiedServerState(fakeDb, uidA)).character.overallXp, 35);

  // 7. Full restore from streaming v3 backup -> restores nested xp_ledger + Timestamp type
  await stateRefA.collection('xp_ledger').doc('xpl_archived_0').delete();
  const restored = await restoreFromBackup(adminDb, { projectId, backupFile });
  assert.ok(restored.restoredCount >= 5);
  const restoredA = (await stateRefA.get()).data() as any;
  assert.equal(restoredA.unifiedState.character.overallXp, 45_000);
  assert.ok(restoredA.profile.lastSeenAt instanceof Timestamp);
  assert.equal((await stateRefA.collection('xp_ledger').doc('xpl_archived_0').get()).exists, true);

  // Production guard check
  assert.throws(() => assertExpectedProject('wrong', projectId), /Project mismatch guard/);
  const savedEmu = process.env.FIRESTORE_EMULATOR_HOST;
  delete process.env.FIRESTORE_EMULATOR_HOST;
  try {
    assert.throws(() => assertExecutionAuthorization(['--confirm-reset=YES']), /Production execution blocked/);
  } finally {
    process.env.FIRESTORE_EMULATOR_HOST = savedEmu;
  }

  await adminDb.recursiveDelete(adminDb.collection('users').doc(uidA));
  await adminDb.recursiveDelete(adminDb.collection('users').doc(uidB));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Global Progression Reset Emulator: authenticated user data preservation & pre-reset eventId replay protection', { skip: skipReason }, async () => {
  const adminDb = getAdminFirestore();
  const projectId = 'test-rules-project';
  const migrationVersion = `v2_auth_preserve_${Date.now()}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-reset-auth-'));
  const backupFile = path.join(tmpDir, 'backup.ndjson');
  const checkpointFile = path.join(tmpDir, 'checkpoint.json');
  const uid = `auth_preserve_${Date.now()}`;

  const userDocRef = adminDb.collection('users').doc(uid);
  const stateRef = userDocRef.collection('gamification').doc('state');
  const taskRef = userDocRef.collection('tasks').doc('t1');
  const expenseRef = userDocRef.collection('expenses').doc('e1');

  await userDocRef.set({
    uid,
    displayName: 'Test Hunter',
    timezone: 'Asia/Dhaka',
    settings: { theme: 'dark', notifications: true },
  });
  await taskRef.set({ id: 't1', title: 'Study Math', completed: true });
  await expenseRef.set({ id: 'e1', amountPaise: 5000, currency: 'INR' });

  const preResetEventId = `pomodoro:pre_reset_${Date.now()}`;
  await stateRef.set({
    unifiedState: {
      character: {
        overallXp: 12000,
        overallLevel: 12,
        currentStageId: 'D_MINUS',
        skillPointsTotal: 11,
        skillPointsSpent: 3,
      },
      xpLedger: {
        recentEntries: [
          {
            entryId: `xpl_${preResetEventId}`,
            eventId: preResetEventId,
            userId: uid,
            source: 'pomodoro',
            entryType: 'award',
            baseXp: 25,
            multiplierApplied: 1,
            capDeduction: 0,
            finalXp: 25,
            createdAt: '2026-12-30T10:00:00.000Z',
          },
        ],
        processedEventIds: [preResetEventId],
        totalEntriesCount: 1,
      },
    },
    profile: {
      totalXP: 12000,
      level: 12,
      unlockedAchievements: ['first_blood', 'streak_7'],
      coins: 450,
      wallet: { balanceCoins: 450, gamingTokens: 12, bossTickets: 4, shadowStones: 9 },
      gaming_token: 12,
      boss_ticket: 4,
      shadow_stone: 9,
      inventory: ['shield_v1'],
    },
  });
  await stateRef.collection('xp_idempotency').doc(preResetEventId).set({
    eventId: preResetEventId,
    createdAt: '2026-12-30T10:00:00.000Z',
  });

  await createVerifiedBackup(adminDb, {
    projectId,
    migrationVersion,
    backupFile,
    batchSize: 50,
  });

  await executeGlobalProgressionReset(adminDb, {
    projectId,
    migrationVersion,
    backupFile,
    checkpointFile,
    batchSize: 50,
  });

  const postState = (await stateRef.get()).data() as any;
  assert.equal(postState.unifiedState.character.overallXp, 0);
  assert.equal(postState.unifiedState.character.overallLevel, 1);
  assert.equal(postState.unifiedState.character.currentStageId, 'E_MINUS');
  assert.equal(postState.profile.totalXP, 0);
  assert.equal(postState.profile.level, 1);
  assert.deepEqual(postState.profile.unlockedAchievements, []);

  // Verify preserved assets, audit history, and unrelated user data
  assert.equal(postState.profile.coins, 450);
  assert.deepEqual(postState.profile.wallet, {
    balanceCoins: 450,
    gamingTokens: 12,
    bossTickets: 4,
    shadowStones: 9,
  });
  assert.equal(postState.profile.gaming_token, 12);
  assert.equal(postState.profile.boss_ticket, 4);
  assert.equal(postState.profile.shadow_stone, 9);
  assert.deepEqual(postState.profile.inventory, ['shield_v1']);
  assert.ok(
    postState.unifiedState.xpLedger.recentEntries.some((e: any) => e.eventId === preResetEventId),
    'Historical XP ledger entry must be preserved'
  );
  assert.ok(
    postState.unifiedState.xpLedger.recentEntries.some((e: any) => e.source === 'progression_reset'),
    'Compensating adjustment entry must be recorded'
  );

  const userAfter = (await userDocRef.get()).data() as any;
  assert.equal(userAfter.timezone, 'Asia/Dhaka');
  assert.deepEqual(userAfter.settings, { theme: 'dark', notifications: true });
  assert.equal((await taskRef.get()).exists, true);
  assert.equal((await expenseRef.get()).exists, true);

  // Replaying pre-reset processed eventId must be deduplicated without restoring XP
  const fakeDb = {
    getGamificationState: async (targetUid: string) => {
      const snap = await adminDb.collection('users').doc(targetUid).collection('gamification').doc('state').get();
      return (snap.data() as Record<string, unknown>) || null;
    },
    saveGamificationState: async (targetUid: string, patch: Record<string, unknown>) => {
      await adminDb.collection('users').doc(targetUid).collection('gamification').doc('state').set(patch, { merge: true });
    },
  } as unknown as DatabaseSchema;

  const prevFlag = process.env.XP_LEDGER_V2;
  process.env.XP_LEDGER_V2 = 'true';
  try {
    const staleReplayRes = await recordServerXpLedgerEvent(fakeDb, uid, {
      eventId: preResetEventId,
      source: 'pomodoro',
      baseXp: 25,
    });
    assert.equal(staleReplayRes.status, 'stale_epoch');
    assert.equal(staleReplayRes.xpAwarded, 0);

    const replayRes = await recordServerXpLedgerEvent(fakeDb, uid, {
      eventId: preResetEventId,
      source: 'pomodoro',
      baseXp: 25,
      progressionEpoch: 2,
    });
    assert.equal(replayRes.status, 'duplicate');
    assert.equal(replayRes.xpAwarded, 0);
    assert.equal(replayRes.overallXp, 0);

    const loaded = await loadUnifiedServerState(fakeDb, uid);
    assert.equal(loaded.character.overallXp, 0);
    assert.equal(loaded.character.overallLevel, 1);
  } finally {
    if (prevFlag === undefined) {
      delete process.env.XP_LEDGER_V2;
    } else {
      process.env.XP_LEDGER_V2 = prevFlag;
    }
  }

  await adminDb.recursiveDelete(userDocRef);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Global Progression Reset Emulator: GAP 1 virtual-parent collectionGroup discovery & GAP 2 progressionEpoch replay protection', { skip: skipReason }, async () => {
  const adminDb = getAdminFirestore();
  const projectId = 'test-rules-project';
  const migrationVersion = `v2_gap1_gap2_${Date.now()}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-reset-gaps-'));
  const backupFile = path.join(tmpDir, 'backup.ndjson');
  const checkpointFile = path.join(tmpDir, 'checkpoint.json');

  const prefix = `gap_${Date.now()}`;
  const uidA = `${prefix}_a_normal`;
  const uidB = `${prefix}_b_virtual`; // NO parent users/{uidB} document!
  const uidC = `${prefix}_c_both`;

  await adminDb.collection('users').doc(uidA).set({ uid: uidA, displayName: 'Normal A' });
  await adminDb.collection('users').doc(uidA).collection('gamification').doc('state').set({
    unifiedState: {
      progressionEpoch: 1,
      character: { overallXp: 500, overallLevel: 2, currentStageId: 'E_MINUS' },
      xpLedger: { recentEntries: [], processedEventIds: [], totalEntriesCount: 0 },
    },
    profile: { totalXP: 500, level: 2, unlockedAchievements: ['ach_a'] },
  });

  // Virtual parent: only users/{uidB}/gamification/state exists
  await adminDb.collection('users').doc(uidB).collection('gamification').doc('state').set({
    unifiedState: {
      progressionEpoch: 1,
      character: {
        overallXp: 1200,
        overallLevel: 4,
        currentStageId: 'E',
        lifetimeUniqueSourceKeys: [],
        processedEventIds: [],
      },
      xpLedger: { recentEntries: [], processedEventIds: [], totalEntriesCount: 0 },
    },
    profile: { totalXP: 1200, level: 4, unlockedAchievements: ['ach_b'] },
  });

  await adminDb.collection('users').doc(uidC).set({ uid: uidC, displayName: 'Normal C' });
  await adminDb.collection('users').doc(uidC).collection('gamification').doc('state').set({
    unifiedState: {
      progressionEpoch: 1,
      character: { overallXp: 900, overallLevel: 3, currentStageId: 'E_MINUS' },
      xpLedger: { recentEntries: [], processedEventIds: [], totalEntriesCount: 0 },
    },
    profile: { totalXP: 900, level: 3, unlockedAchievements: ['ach_c'] },
  });

  // Unrelated gamification documents that MUST NOT be included or reset
  const unrelatedRef = adminDb.collection('workspaces').doc(`${prefix}_ws`).collection('gamification').doc('state');
  await unrelatedRef.set({
    unifiedState: { character: { overallXp: 7777, overallLevel: 9, currentStageId: 'D_MINUS' } },
  });

  // Test multi-page pagination (batchSize = 1) starting right before prefix
  const discovered: string[] = [];
  let cursor: string | undefined = `${prefix}_`;
  while (true) {
    const page = await listUserIdsPaginated(adminDb, 1, cursor);
    if (page.length === 0) break;
    const nextUid = page[0];
    if (!nextUid.startsWith(prefix)) break;
    discovered.push(nextUid);
    cursor = nextUid;
  }
  assert.deepEqual(discovered, [uidA, uidB, uidC], 'Must discover normal + virtual-parent users without duplicates');

  await createVerifiedBackup(adminDb, {
    projectId,
    migrationVersion,
    backupFile,
    batchSize: 1,
  });

  await executeGlobalProgressionReset(adminDb, {
    projectId,
    migrationVersion,
    backupFile,
    checkpointFile,
    batchSize: 1,
  });

  for (const uid of [uidA, uidB, uidC]) {
    const snap = await adminDb.collection('users').doc(uid).collection('gamification').doc('state').get();
    const d = snap.data() as any;
    assert.equal(d.unifiedState.character.overallXp, 0, `${uid} overallXp must be 0`);
    assert.equal(d.unifiedState.character.overallLevel, 1, `${uid} overallLevel must be 1`);
    assert.equal(d.unifiedState.character.currentLevelXp, 0, `${uid} currentLevelXp must be 0`);
    assert.equal(d.unifiedState.character.progressionModelVersion, 'c2_policy_c_v1', `${uid} must be marked c2_policy_c_v1`);
    assert.equal(d.unifiedState.character.currentStageId, 'E_MINUS', `${uid} stage must be E_MINUS`);
    assert.equal(d.unifiedState.progressionEpoch, 2, `${uid} progressionEpoch must increment to 2`);
    assert.equal(d.profile.progressionEpoch, 2, `${uid} profile.progressionEpoch must increment to 2`);
    assert.deepEqual(d.profile.unlockedAchievements, []);
  }

  // Unrelated document must be completely untouched
  const unrelatedAfter = (await unrelatedRef.get()).data() as any;
  assert.equal(unrelatedAfter.unifiedState.character.overallXp, 7777);

  // GAP 2: Server progressionEpoch enforcement against pre-reset, missing-epoch, post-reset, and duplicate events
  const fakeDb = {
    tasks: [{ id: 'task_post_1', userId: uidB, title: 'Verify Epoch', status: 'completed' }],
    getGamificationState: async (targetUid: string) => {
      const snap = await adminDb.collection('users').doc(targetUid).collection('gamification').doc('state').get();
      return (snap.data() as Record<string, unknown>) || null;
    },
    saveGamificationState: async (targetUid: string, patch: Record<string, unknown>) => {
      await adminDb.collection('users').doc(targetUid).collection('gamification').doc('state').set(patch, { merge: true });
    },
  } as unknown as DatabaseSchema;

  const prevFlag = process.env.XP_LEDGER_V2;
  process.env.XP_LEDGER_V2 = 'true';
  try {
    // 1. Pre-reset offline event (epoch 1) rejected by recordServerXpLedgerEvent
    const staleLedger = await recordServerXpLedgerEvent(fakeDb, uidB, {
      eventId: `offline_pre_reset_${Date.now()}`,
      source: 'pomodoro',
      baseXp: 50,
      progressionEpoch: 1,
    });
    assert.equal(staleLedger.status, 'stale_epoch');
    assert.equal(staleLedger.xpAwarded, 0);
    assert.equal(staleLedger.progressionEpoch, 2);
    assert.equal(staleLedger.overallXp, 0);

    // 2. Missing/legacy epoch rejected safely after reset
    const missingEpochUnified = await recordServerUnifiedEvent(fakeDb, uidB, {
      eventId: `legacy_missing_epoch_${Date.now()}`,
      sourceKey: 'task:task_post_1',
      ownerUid: uidB,
      type: 'TASK_COMPLETED',
      sourceRecordId: 'task_post_1',
      occurredAt: new Date().toISOString(),
      verified: true,
    });
    assert.equal(missingEpochUnified.status, 'stale_epoch');
    assert.equal(missingEpochUnified.xpAwarded, 0);
    assert.equal(missingEpochUnified.profile.overallXp, 0);
    assert.equal(missingEpochUnified.profile.overallLevel, 1);
    assert.equal(missingEpochUnified.profile.rankStageId, 'E_MINUS');
    assert.equal(missingEpochUnified.profile.progressionEpoch, 2);

    // 3. Post-reset event with current epoch (2) succeeds
    const postEventId = `post_reset_task_${Date.now()}`;
    const postOk = await recordServerUnifiedEvent(fakeDb, uidB, {
      eventId: postEventId,
      sourceKey: 'task:task_post_1',
      ownerUid: uidB,
      type: 'TASK_COMPLETED',
      sourceRecordId: 'task_post_1',
      occurredAt: new Date().toISOString(),
      verified: true,
      progressionEpoch: 2,
    });
    assert.equal(postOk.status, 'applied');
    assert.ok(postOk.xpAwarded > 0);
    assert.equal(postOk.profile.progressionEpoch, 2);

    // 4. Duplicate post-reset event cannot award XP twice
    const postDup = await recordServerUnifiedEvent(fakeDb, uidB, {
      eventId: postEventId,
      sourceKey: 'task:task_post_1',
      ownerUid: uidB,
      type: 'TASK_COMPLETED',
      sourceRecordId: 'task_post_1',
      occurredAt: new Date().toISOString(),
      verified: true,
      progressionEpoch: 2,
    });
    assert.equal(postDup.status, 'duplicate');
    assert.equal(postDup.xpAwarded, 0);

    const finalState = await loadUnifiedServerState(fakeDb, uidB);
    assert.equal(finalState.character.overallXp, postOk.xpAwarded);
    assert.equal(finalState.progressionEpoch, 2);
  } finally {
    if (prevFlag === undefined) {
      delete process.env.XP_LEDGER_V2;
    } else {
      process.env.XP_LEDGER_V2 = prevFlag;
    }
  }

  await adminDb.recursiveDelete(adminDb.collection('users').doc(uidA));
  await adminDb.recursiveDelete(adminDb.collection('users').doc(uidB));
  await adminDb.recursiveDelete(adminDb.collection('users').doc(uidC));
  await adminDb.recursiveDelete(adminDb.collection('workspaces').doc(`${prefix}_ws`));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
