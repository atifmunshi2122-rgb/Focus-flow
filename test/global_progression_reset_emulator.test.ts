import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

test('Global Progression Reset Emulator: strict scope, nested backup/restore, failure recovery, concurrency lock, and production fail-closed gates', { skip: skipReason }, async () => {
  const adminDb = getAdminFirestore();
  const projectId = 'test-rules-project';
  const migrationVersion = `v2_adv_${Date.now()}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-reset-adv-'));
  const backupFile = path.join(tmpDir, 'backup.json');
  const checkpointFile = path.join(tmpDir, 'checkpoint.json');

  const uidA = `reset_adv_a_${Date.now()}`;
  const uidB = `reset_adv_b_${Date.now()}`;

  // Seed realistic test users + nested xp_ledger & xp_idempotency subcollections
  await adminDb.collection('users').doc(uidA).set({ email: 'a@example.com', timezone: 'Asia/Kolkata' });
  await adminDb.collection('users').doc(uidB).set({ email: 'b@example.com', timezone: 'UTC' });

  const stateRefA = adminDb.collection('users').doc(uidA).collection('gamification').doc('state');
  await stateRefA.set({
    profile: {
      totalXP: 45_000,
      level: 53,
      unlockedAchievements: ['first_step', 'streak_7', 'monarch_path'],
    },
    unifiedState: {
      ownerUid: uidA,
      character: {
        ownerUid: uidA,
        unifiedRpgEnabled: true,
        overallXp: 45_000,
        overallLevel: 53,
        currentStageId: 'C',
        completedTrialStageIds: ['E_PLUS', 'D_PLUS'],
        skillPointsTotal: 26,
        skillPointsSpent: 10,
        branchStats: {
          academic: { topicsMastered: 12, revisionsCompleted: 8, goalsCompleted: 5, studySessionsCompleted: 20 },
          combat: { verifiedFocusSessions: 30, verifiedFocusMinutes: 750, tasksCompleted: 14, habitsCompleted: 10, streakMilestones: 2 },
        },
        questProgress: 10,
        bossProgress: 5,
        lifetimeUniqueSourceKeys: ['topic:t1'],
        processedEventIds: ['pomodoro:old_1'],
        lastEventAt: '2026-12-29T10:00:00.000Z',
        schemaVersion: 1,
      },
      wallet: {
        coins: 999,
        lifetimeEarned: 1200,
        lifetimeSpent: 201,
        transactions: [{ txId: 'tx_1', amount: 999, reason: 'legacy', createdAt: '2026-12-29T00:00:00.000Z' }],
        processedEventIds: ['coin_1'],
      },
      inventory: {
        ownedItemIds: ['item_shadow_cloak', 'item_obsidian_frame'],
        equippedBySlot: { skin: 'item_shadow_cloak' },
      },
      rpgState: {
        unlockedSkillIds: ['skill_acad_recall'],
        relicInventory: { gaming_token: 42, boss_ticket: 7 },
      },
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

  // Nested subcollection documents under users/{uidA}/gamification/state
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

  await adminDb
    .collection('users')
    .doc(uidB)
    .collection('gamification')
    .doc('state')
    .set({
      profile: { totalXP: 1_200, level: 7, unlockedAchievements: ['first_step'] },
      unifiedState: {
        ownerUid: uidB,
        character: {
          ownerUid: uidB,
          unifiedRpgEnabled: true,
          overallXp: 1_200,
          overallLevel: 7,
          currentStageId: 'E',
          completedTrialStageIds: [],
          skillPointsTotal: 3,
          skillPointsSpent: 0,
          branchStats: {
            academic: { topicsMastered: 1, revisionsCompleted: 0, goalsCompleted: 0, studySessionsCompleted: 2 },
            combat: { verifiedFocusSessions: 3, verifiedFocusMinutes: 75, tasksCompleted: 1, habitsCompleted: 0, streakMilestones: 0 },
          },
          questProgress: 0,
          bossProgress: 0,
          lifetimeUniqueSourceKeys: [],
          processedEventIds: [],
          lastEventAt: null,
          schemaVersion: 1,
        },
        wallet: { coins: 150, lifetimeEarned: 150, lifetimeSpent: 0, transactions: [], processedEventIds: [] },
        inventory: { ownedItemIds: ['item_bronze_ring'], equippedBySlot: {} },
        xpLedger: { recentEntries: [], processedEventIds: [], totalEntriesCount: 0 },
      },
    });

  // 1. Production fail-closed & project mismatch guards
  assert.throws(() => assertExpectedProject(undefined, projectId), /Missing required --project/);
  assert.throws(() => assertExpectedProject('wrong-project-id', projectId), /Project mismatch guard/);
  const savedEmu = process.env.FIRESTORE_EMULATOR_HOST;
  delete process.env.FIRESTORE_EMULATOR_HOST;
  try {
    assert.throws(
      () => assertExecutionAuthorization(['--confirm-reset=YES']),
      /Production execution blocked \(fail-closed\)/
    );
  } finally {
    process.env.FIRESTORE_EMULATOR_HOST = savedEmu;
  }

  // 2. Dry-run produces zero writes
  const dryRun = await runDryRunInventory(adminDb, { projectId, migrationVersion, batchSize: 1 });
  assert.ok(dryRun.eligibleForResetCount >= 2);
  assert.equal(((await stateRefA.get()).data()?.unifiedState as any)?.character?.overallXp, 45_000);

  // 3. Nested backup & integrity verification (tampering, incomplete, duplicate path rejection)
  const backup = await createVerifiedBackup(adminDb, { projectId, migrationVersion, backupFile, batchSize: 1 });
  assert.ok(backup.records.some((r) => r.path.endsWith('/xp_ledger/xpl_archived_0')));
  assert.ok(backup.records.some((r) => r.path.endsWith('/xp_idempotency/shard_00')));

  const rawBackup = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
  const tamperedFile = path.join(tmpDir, 'tampered.json');
  fs.writeFileSync(tamperedFile, JSON.stringify({ ...rawBackup, sha256: 'deadbeef' }));
  assert.throws(() => verifyBackupIntegrity(tamperedFile, projectId), /SHA-256 digest mismatch/);

  const incompleteFile = path.join(tmpDir, 'incomplete.json');
  fs.writeFileSync(incompleteFile, JSON.stringify({ ...rawBackup, recordCount: rawBackup.recordCount + 1 }));
  assert.throws(() => verifyBackupIntegrity(incompleteFile, projectId), /recordCount mismatch/);

  const dupFile = path.join(tmpDir, 'dup.json');
  fs.writeFileSync(
    dupFile,
    JSON.stringify({ ...rawBackup, recordCount: rawBackup.records.length + 1, records: [...rawBackup.records, rawBackup.records[0]] })
  );
  assert.throws(() => verifyBackupIntegrity(dupFile, projectId), /duplicate document path/);

  // 4. Invalid/mismatched checkpoint rejection
  const badCp = path.join(tmpDir, 'bad_cp.json');
  fs.writeFileSync(badCp, JSON.stringify({ schemaVersion: 2, migrationVersion: 'wrong_ver', projectId }));
  await assert.rejects(
    () =>
      executeGlobalProgressionReset(adminDb, {
        projectId,
        migrationVersion,
        backupFile,
        checkpointFile: badCp,
        batchSize: 1,
      }),
    /Invalid or mismatched checkpoint/
  );

  // 5. Concurrent execution lock blocks overlapping runs
  const lockPath = `${checkpointFile}.lock`;
  fs.writeFileSync(lockPath, JSON.stringify({ pid: 999999 }));
  await assert.rejects(
    () =>
      executeGlobalProgressionReset(adminDb, {
        projectId,
        migrationVersion,
        backupFile,
        checkpointFile,
        batchSize: 1,
      }),
    /Concurrent execution blocked/
  );
  fs.unlinkSync(lockPath);

  // 6. Simulated transaction failure on uidB -> logs failure, does not advance cursor past failed batch, resumes cleanly
  const partialExec = await executeGlobalProgressionReset(adminDb, {
    projectId,
    migrationVersion,
    backupFile,
    checkpointFile,
    batchSize: 1,
    simulateFailureForUid: uidB,
  });
  assert.equal(partialExec.failedCount, 1);
  assert.equal(fs.existsSync(partialExec.failuresLogFile), true);

  // Resume without failure -> O(1) cursor starts after uidA, resets uidB, checkpoint completes
  const resumedExec = await executeGlobalProgressionReset(adminDb, {
    projectId,
    migrationVersion,
    backupFile,
    checkpointFile,
    batchSize: 1,
  });
  assert.equal(resumedExec.resetAppliedCount, 2);

  // Verify strict reset scope on User A (ONLY XP, Level, Rank, Achievements reset; skill points/trials/wallet/tokens preserved)
  const afterA = (await stateRefA.get()).data() as any;
  assert.equal(afterA.unifiedState.character.overallXp, 0);
  assert.equal(afterA.unifiedState.character.overallLevel, 1);
  assert.equal(afterA.unifiedState.character.currentStageId, 'E_MINUS');
  assert.deepEqual(afterA.unifiedState.character.completedTrialStageIds, ['E_PLUS', 'D_PLUS']);
  assert.equal(afterA.unifiedState.character.skillPointsTotal, 26);
  assert.equal(afterA.unifiedState.character.skillPointsSpent, 10);
  assert.deepEqual(afterA.unifiedState.rpgState.unlockedSkillIds, ['skill_acad_recall']);
  assert.equal(afterA.profile.totalXP, 0);
  assert.equal(afterA.profile.level, 1);
  assert.deepEqual(afterA.profile.unlockedAchievements, []);
  assert.equal(afterA.profile.achievementAuditHistory.length, 1);
  assert.equal(afterA.unifiedState.wallet.coins, 999);
  assert.deepEqual(afterA.unifiedState.inventory.ownedItemIds, ['item_shadow_cloak', 'item_obsidian_frame']);
  assert.equal(afterA.unifiedState.rpgState.relicInventory.gaming_token, 42);
  assert.equal(afterA.unifiedState.rpgState.relicInventory.boss_ticket, 7);

  // 7. Historical XP event replay is blocked, and new-epoch XP works without replaying old XP
  const fakeDb = { users: [], gamificationProfiles: [], focusSessions: [], tasks: [], studyTopics: [], studySessions: [], habits: [], userSettings: [] } as unknown as DatabaseSchema;
  const replayOld = await recordServerXpLedgerEvent(fakeDb, uidA, {
    eventId: 'pomodoro:old_1',
    source: 'pomodoro',
    baseXp: 25,
  });
  assert.equal(replayOld.status, 'duplicate');
  assert.equal(replayOld.xpAwarded, 0);

  const newAward = await recordServerXpLedgerEvent(fakeDb, uidA, {
    eventId: 'pomodoro:new_epoch_1',
    source: 'pomodoro',
    baseXp: 30,
  });
  assert.equal(newAward.status, 'applied');
  assert.equal(newAward.overallXp, 30);

  // Re-running after completion with a fresh checkpoint is idempotent and preserves new-epoch XP
  const rerunCp = path.join(tmpDir, 'checkpoint_rerun.json');
  const rerunExec = await executeGlobalProgressionReset(adminDb, {
    projectId,
    migrationVersion,
    backupFile,
    checkpointFile: rerunCp,
    batchSize: 1,
  });
  assert.equal((await loadUnifiedServerState(fakeDb, uidA)).character.overallXp, 30);
  assert.equal(rerunExec.resetAppliedCount, 0);
  assert.ok(rerunExec.skippedAlreadyResetCount >= 2);

  // 8. Full nested backup restoration -> restores main doc + nested xp_ledger/xpl_archived_0
  await stateRefA.collection('xp_ledger').doc('xpl_archived_0').delete();
  const restored = await restoreFromBackup(adminDb, { projectId, backupFile });
  assert.ok(restored.restoredCount >= 4);
  const restoredNested = await stateRefA.collection('xp_ledger').doc('xpl_archived_0').get();
  assert.equal(restoredNested.exists, true);
  assert.equal((restoredNested.data() as any).finalXp, 50);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
