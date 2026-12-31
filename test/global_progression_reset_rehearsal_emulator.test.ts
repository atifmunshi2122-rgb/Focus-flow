import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DocumentReference,
  GeoPoint,
  Timestamp,
  type Firestore,
} from 'firebase-admin/firestore';
import { getAdminFirestore } from '../server/firebaseAdmin.ts';
import {
  assertExecutionAuthorization,
  assertExpectedProject,
  assertFirestoreAvailable,
  createVerifiedBackup,
  executeGlobalProgressionReset,
  inspectLockStatus,
  recoverStaleLock,
  restoreFromBackup,
  runDryRunInventory,
  serializeFirestoreValue,
} from '../scripts/globalProgressionReset.ts';

const isEmulatorRunning = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const skipReason = !isEmulatorRunning
  ? 'Live Firestore emulator host not detected (run via firebase emulators:exec --only firestore)'
  : false;

/**
 * Independent recursive Firestore snapshot collector for drill users.
 * Does not call backup code; walks Firestore directly to verify pre/post/restored parity.
 */
async function snapshotTreesIndependent(
  adminDb: Firestore,
  uids: string[],
  scope: 'all' | 'gamification'
): Promise<Map<string, Record<string, unknown>>> {
  const out = new Map<string, Record<string, unknown>>();

  async function walkDoc(docRef: FirebaseFirestore.DocumentReference): Promise<void> {
    const snap = await docRef.get();
    if (snap.exists) {
      out.set(docRef.path, serializeFirestoreValue(snap.data() || {}) as Record<string, unknown>);
    }
    const subcols = await docRef.listCollections();
    for (const sub of subcols) {
      const snaps = await sub.get();
      for (const child of snaps.docs) {
        await walkDoc(child.ref);
      }
    }
  }

  for (const uid of uids) {
    if (scope === 'all') {
      await walkDoc(adminDb.collection('users').doc(uid));
    } else {
      const gamDocs = await adminDb.collection('users').doc(uid).collection('gamification').listDocuments();
      for (const docRef of gamDocs) {
        await walkDoc(docRef);
      }
    }
  }
  return out;
}

test(
  'Global Progression Reset — Isolated Full Backup, Reset, Disaster & Restore Rehearsal',
  { skip: skipReason },
  async () => {
    const adminDb = getAdminFirestore();
    const projectId = 'test-rules-project';
    const migrationVersion = `rehearsal_v2_${Date.now()}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-reset-rehearsal-'));
    const backupFile = path.join(tmpDir, 'rehearsal_backup.ndjson');
    const checkpointFile = path.join(tmpDir, 'rehearsal_checkpoint.json');

    const drillUids = [
      'reset_drill_user_001',
      'reset_drill_user_002',
      'reset_drill_user_003',
    ];

    try {
      // Clean any prior drill docs in emulator
      for (const uid of drillUids) {
        await adminDb.recursiveDelete(adminDb.collection('users').doc(uid));
      }

      // 1. Seed rich synthetic dataset with all Firestore types & nested subcollections
      const ts1 = new Timestamp(1798650000, 123000000);
      const geo1 = new GeoPoint(22.5726, 88.3639);
      const docRef1 = adminDb.doc('users/reset_drill_user_001/tasks/task_alpha');
      const bytes1 = Buffer.from('focusflow-drill-binary-payload', 'utf8');

      await adminDb.collection('users').doc('reset_drill_user_001').set({
        email: 'drill001@example.com',
        timezone: 'Asia/Kolkata',
        homeCoords: geo1,
        pinnedTaskRef: docRef1,
        rawBadgeBytes: bytes1,
        optionalNote: null,
        tags: ['stem', 'morning'],
        createdAt: ts1,
      });

      await adminDb
        .collection('users')
        .doc('reset_drill_user_001')
        .collection('tasks')
        .doc('task_alpha')
        .set({
          title: 'Calculus Revision',
          completed: true,
          dueAt: ts1,
        });

      const stateRef1 = adminDb
        .collection('users')
        .doc('reset_drill_user_001')
        .collection('gamification')
        .doc('state');
      await stateRef1.set({
        profile: {
          totalXP: 84_500,
          level: 78,
          unlockedAchievements: ['first_step', 'streak_30', 'boss_slayer'],
          achievementAuditHistory: [
            { migrationVersion: 'v1_legacy', archivedAt: '2026-01-01T00:00:00.000Z', unlockedAchievements: ['beta_tester'] },
          ],
          customTitle: 'Night Scholar',
          lastSeenAt: ts1,
          homeCoords: geo1,
          pinnedTaskRef: docRef1,
          rawBadgeBytes: bytes1,
          optionalNote: null,
        },
        unifiedState: {
          ownerUid: 'reset_drill_user_001',
          character: {
            ownerUid: 'reset_drill_user_001',
            unifiedRpgEnabled: true,
            overallXp: 84_500,
            overallLevel: 78,
            currentStageId: 'B',
            completedTrialStageIds: ['E_PLUS', 'D_PLUS', 'C_PLUS'],
            skillPointsTotal: 40,
            skillPointsSpent: 18,
          },
          wallet: { coins: 2500, lifetimeEarned: 5000, lifetimeSpent: 2500, transactions: [], processedEventIds: ['c_1'] },
          inventory: { ownedItemIds: ['item_monarch_cape', 'item_aura_blue'], equippedBySlot: { skin: 'item_monarch_cape' } },
          rpgState: { unlockedSkillIds: ['skill_focus_1'], relicInventory: { gaming_token: 19, boss_ticket: 4 } },
          xpLedger: {
            recentEntries: [
              {
                entryId: 'xpl_hist_001',
                eventId: 'pomodoro:hist_001',
                userId: 'reset_drill_user_001',
                source: 'pomodoro',
                entryType: 'award',
                baseXp: 50,
                multiplierApplied: 1,
                capDeduction: 0,
                finalXp: 50,
                createdAt: '2026-12-28T10:00:00.000Z',
              },
            ],
            processedEventIds: ['pomodoro:hist_001'],
            totalEntriesCount: 2,
          },
        },
      });

      await stateRef1.collection('xp_ledger').doc('xpl_archived_001').set({
        entryId: 'xpl_archived_001',
        eventId: 'study:archived_001',
        finalXp: 120,
        archivedAt: ts1,
      });
      await stateRef1.collection('xp_idempotency').doc('shard_01').set({
        keys: ['pomodoro:hist_001', 'study:archived_001'],
      });

      // User 002: minimal fields (optional missing fields) + wallet
      await adminDb.collection('users').doc('reset_drill_user_002').set({
        email: 'drill002@example.com',
      });
      await adminDb
        .collection('users')
        .doc('reset_drill_user_002')
        .collection('gamification')
        .doc('state')
        .set({
          profile: { totalXP: 1_250, level: 7, unlockedAchievements: ['first_step'] },
          unifiedState: {
            ownerUid: 'reset_drill_user_002',
            character: { overallXp: 1_250, overallLevel: 7, currentStageId: 'E' },
            wallet: { coins: 300 },
            inventory: { ownedItemIds: ['item_starter'] },
            xpLedger: { recentEntries: [], processedEventIds: [], totalEntriesCount: 0 },
          },
        });

      // User 003: already has nested subcollection but no gamification state (tests skip path)
      await adminDb.collection('users').doc('reset_drill_user_003').set({
        email: 'drill003@example.com',
        nestedMeta: { nestedNull: null, arr: [1, 'two', { three: true }] },
      });
      await adminDb
        .collection('users')
        .doc('reset_drill_user_003')
        .collection('expenses')
        .doc('exp_001')
        .set({ amountPaise: 45000, currency: 'INR', createdAt: ts1 });

      // 2. Capture independent pre-reset snapshots (full user tree + gamification subtree)
      const preResetFullSnapshot = await snapshotTreesIndependent(adminDb, drillUids, 'all');
      const preResetGamSnapshot = await snapshotTreesIndependent(adminDb, drillUids, 'gamification');
      assert.equal(preResetFullSnapshot.size, 9);
      assert.equal(preResetGamSnapshot.size, 4);

      // 3. Dry-run verification: zero writes
      const dryRun = await runDryRunInventory(adminDb, { projectId, migrationVersion, batchSize: 2 });
      assert.equal(dryRun.mode, 'dry-run');
      assert.equal(dryRun.totalUsersScanned >= 3, true);
      assert.equal(dryRun.eligibleForResetCount >= 2, true);
      const afterDryRunSnapshot = await snapshotTreesIndependent(adminDb, drillUids, 'all');
      assert.deepEqual(afterDryRunSnapshot, preResetFullSnapshot);

      // 4. Create verified backup (backs up gamification subtrees)
      const manifest = await createVerifiedBackup(adminDb, {
        projectId,
        migrationVersion,
        backupFile,
        batchSize: 2,
      });
      assert.equal(manifest.schemaVersion, 3);
      assert.equal(manifest.projectId, projectId);
      assert.equal(manifest.recordCount >= preResetGamSnapshot.size, true);
      assert.equal(fs.existsSync(`${backupFile}.tmp.${process.pid}`), false);

      // 5. Disaster scenario: partial failure + process stop + partial failure-journal line + lock contention + stale lock
      const step1 = await executeGlobalProgressionReset(adminDb, {
        projectId,
        migrationVersion,
        backupFile,
        checkpointFile,
        batchSize: 1,
        simulateFailureForUid: 'reset_drill_user_001',
        simulateStopAfterBatch: 2,
      });
      assert.equal(step1.failedCount, 1);

      // Append corrupt trailing journal line (simulating crash mid-write)
      fs.appendFileSync(step1.failuresLogFile, '{"uid":"partial_corrupt', 'utf8');

      // Lock contention check (live PID on same host blocks executeGlobalProgressionReset)
      const lockPath = `${path.resolve(checkpointFile)}.lock`;
      fs.writeFileSync(
        lockPath,
        JSON.stringify({ runId: 'live-run', pid: process.pid, hostname: os.hostname(), createdAt: new Date().toISOString() }),
        'utf8'
      );
      await assert.rejects(
        () =>
          executeGlobalProgressionReset(adminDb, {
            projectId,
            migrationVersion,
            backupFile,
            checkpointFile,
            batchSize: 2,
          }),
        /Concurrent execution blocked/
      );
      fs.unlinkSync(lockPath);

      // Stale lock recovery check
      fs.writeFileSync(
        lockPath,
        JSON.stringify({ runId: 'dead-run', pid: 999999, hostname: os.hostname(), createdAt: new Date().toISOString() }),
        'utf8'
      );
      const lockInspect = inspectLockStatus(lockPath);
      assert.equal(lockInspect.stale, true);
      assert.equal(recoverStaleLock(lockPath).recovered, true);

      // Corrupt checkpoint mismatch check
      const badCp = path.join(tmpDir, 'bad_checkpoint.json');
      fs.writeFileSync(badCp, JSON.stringify({ schemaVersion: 2, migrationVersion: 'wrong', projectId }), 'utf8');
      await assert.rejects(
        () =>
          executeGlobalProgressionReset(adminDb, {
            projectId,
            migrationVersion,
            backupFile,
            checkpointFile: badCp,
          }),
        /Invalid or mismatched checkpoint/
      );

      // Resume without simulated failure -> retries reset_drill_user_001 & finishes
      const step2 = await executeGlobalProgressionReset(adminDb, {
        projectId,
        migrationVersion,
        backupFile,
        checkpointFile,
        batchSize: 2,
      });
      assert.equal(step2.failedCount, 0);
      assert.equal(step2.retriedFailuresCount, 1);

      // Repeated resume -> idempotent, zero duplicate resets
      const step3 = await executeGlobalProgressionReset(adminDb, {
        projectId,
        migrationVersion,
        backupFile,
        checkpointFile,
        batchSize: 2,
      });
      assert.equal(step3.resetAppliedCount, step2.resetAppliedCount);

      // 6. Verify reset values & preserved protected data (non-gamification docs untouched)
      const resetSnapshot = await snapshotTreesIndependent(adminDb, drillUids, 'all');
      for (const [p, origData] of preResetFullSnapshot.entries()) {
        if (!p.includes('/gamification/')) {
          assert.deepEqual(resetSnapshot.get(p), origData, `Non-gamification path modified: ${p}`);
        }
      }
      const state1Reset = (await stateRef1.get()).data() as any;
      assert.equal(state1Reset.unifiedState.character.overallXp, 0);
      assert.equal(state1Reset.unifiedState.character.overallLevel, 1);
      assert.equal(state1Reset.unifiedState.character.currentStageId, 'E_MINUS');
      assert.equal(state1Reset.profile.totalXP, 0);
      assert.equal(state1Reset.profile.level, 1);
      assert.deepEqual(state1Reset.profile.unlockedAchievements, []);
      assert.equal(state1Reset.unifiedState.wallet.coins, 2500);
      assert.deepEqual(state1Reset.unifiedState.inventory.ownedItemIds, ['item_monarch_cape', 'item_aura_blue']);
      assert.equal(state1Reset.unifiedState.rpgState.relicInventory.gaming_token, 19);
      assert.equal(state1Reset.unifiedState.rpgState.relicInventory.boss_ticket, 4);
      assert.equal(state1Reset.profile.customTitle, 'Night Scholar');
      assert.equal(state1Reset.profile.achievementAuditHistory.length, 2);

      // 7. Delete selected nested gamification docs & state to test full disaster restore
      await stateRef1.collection('xp_ledger').doc('xpl_archived_001').delete();
      await stateRef1.collection('xp_idempotency').doc('shard_01').delete();
      await stateRef1.delete();

      // 8. Verify invalid backups refuse restore BEFORE any writes
      const wrongProjFile = path.join(tmpDir, 'wrong_proj.ndjson');
      fs.copyFileSync(backupFile, wrongProjFile);
      await assert.rejects(
        () => restoreFromBackup(adminDb, { projectId: 'wrong-project-id', backupFile: wrongProjFile }),
        /does not match/
      );

      const corruptChecksumFile = path.join(tmpDir, 'corrupt_checksum.ndjson');
      fs.writeFileSync(
        corruptChecksumFile,
        fs.readFileSync(backupFile, 'utf8').replace(manifest.sha256, '0'.repeat(64)),
        'utf8'
      );
      await assert.rejects(
        () => restoreFromBackup(adminDb, { projectId, backupFile: corruptChecksumFile }),
        /SHA-256 digest mismatch/
      );

      await assert.rejects(
        () => restoreFromBackup(adminDb, { projectId, backupFile: path.join(tmpDir, 'missing.ndjson') }),
        /Backup file not found/
      );

      // Confirm deleted doc was NOT restored by failed restore attempts
      assert.equal((await stateRef1.get()).exists, false);

      // 9. Restore from verified backup
      const restoreRes = await restoreFromBackup(adminDb, { projectId, backupFile });
      assert.equal(restoreRes.restoredCount >= preResetGamSnapshot.size, true);

      // 10. Independent deterministic comparison: Original vs Restored
      const restoredFullSnapshot = await snapshotTreesIndependent(adminDb, drillUids, 'all');
      const restoredGamSnapshot = await snapshotTreesIndependent(adminDb, drillUids, 'gamification');
      const missingPaths: string[] = [];
      const unexpectedPaths: string[] = [];
      const changedValues: string[] = [];

      for (const [p, origData] of preResetFullSnapshot.entries()) {
        if (!restoredFullSnapshot.has(p)) {
          missingPaths.push(p);
        } else {
          const restData = restoredFullSnapshot.get(p)!;
          try {
            assert.deepEqual(restData, origData);
          } catch {
            changedValues.push(p);
          }
        }
      }
      for (const p of restoredFullSnapshot.keys()) {
        if (!preResetFullSnapshot.has(p)) {
          unexpectedPaths.push(p);
        }
      }

      // Verify raw Firestore native types on restored gamification/state doc
      const restoredState1 = (await stateRef1.get()).data() as any;
      assert.equal(restoredState1.profile.lastSeenAt instanceof Timestamp, true);
      assert.equal(restoredState1.profile.homeCoords instanceof GeoPoint, true);
      assert.equal(restoredState1.profile.pinnedTaskRef instanceof DocumentReference, true);
      assert.equal(
        Buffer.isBuffer(restoredState1.profile.rawBadgeBytes) || restoredState1.profile.rawBadgeBytes instanceof Uint8Array,
        true
      );
      assert.equal(Buffer.from(restoredState1.profile.rawBadgeBytes).toString('utf8'), 'focusflow-drill-binary-payload');
      assert.equal(restoredState1.profile.optionalNote, null);

      const comparisonReport = {
        originalFullRecordCount: preResetFullSnapshot.size,
        originalGamificationBackupCount: preResetGamSnapshot.size,
        resetStateRecordCount: resetSnapshot.size,
        restoredFullRecordCount: restoredFullSnapshot.size,
        restoredGamificationRecordCount: restoredGamSnapshot.size,
        missingPaths,
        unexpectedPaths,
        changedProtectedOrResetValues: changedValues,
        typeMismatches: 0,
        checksumSha256: manifest.sha256,
      };
      console.log('[REHEARSAL COMPARISON]', JSON.stringify(comparisonReport));

      assert.deepEqual(missingPaths, []);
      assert.deepEqual(unexpectedPaths, []);
      assert.deepEqual(changedValues, []);
      assert.equal(restoredFullSnapshot.size, preResetFullSnapshot.size);

      // 11. Production guard checks (without ever targeting production)
      const savedEmu = process.env.FIRESTORE_EMULATOR_HOST;
      delete process.env.FIRESTORE_EMULATOR_HOST;
      try {
        assert.throws(() => assertExpectedProject(undefined, 'prod-proj'), /Missing required --project/);
        assert.throws(() => assertExpectedProject('staging-proj', 'prod-proj'), /Project mismatch guard/);
        assert.throws(() => assertExecutionAuthorization([]), /--confirm-reset=YES/);
        assert.throws(
          () => assertExecutionAuthorization(['--confirm-reset=YES']),
          /Production execution blocked/
        );
        // Without service-account credentials, assertFirestoreAvailable fails closed
        if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
          assert.throws(() => assertFirestoreAvailable(), /credentials are required/);
        }
      } finally {
        if (savedEmu) process.env.FIRESTORE_EMULATOR_HOST = savedEmu;
      }

      // Clean up synthetic drill users from emulator
      for (const uid of drillUids) {
        await adminDb.recursiveDelete(adminDb.collection('users').doc(uid));
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
);
