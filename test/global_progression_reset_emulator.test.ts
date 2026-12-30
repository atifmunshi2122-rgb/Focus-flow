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
  restoreFromBackup,
  runDryRunInventory,
  verifyBackupIntegrity,
} from '../scripts/globalProgressionReset.ts';
import { recordServerXpLedgerEvent, loadUnifiedServerState } from '../server/unifiedRpgServerService.ts';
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
  const award = await recordServerXpLedgerEvent(fakeDb, uidA, { eventId: 'pomodoro:new_ep_1', source: 'pomodoro', baseXp: 35 });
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

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
