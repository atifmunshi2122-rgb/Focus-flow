/**
 * FocusFlow Hunter RPG — Bounded, Resumable Global Fresh-Start Progression Reset CLI
 *
 * Modes:
 *   --dry-run   Read-only inventory report (zero database writes).
 *   --backup    Create and atomically verify a recoverable JSON backup snapshot (including nested subcollections).
 *   --restore   Restore all backed-up document paths (including nested subcollections) from a verified backup.
 *   --execute   Execute per-user atomic progression reset in bounded, resumable batches.
 *
 * Safety Guards:
 *   - Requires --project=<expectedProjectId> matching the configured Firebase project.
 *   - --execute requires --migration-version=<id>, --backup-file=<verifiedPath>, --confirm-reset=YES,
 *     and exclusive lockfile acquisition.
 *   - Non-emulator (production) --execute additionally fails closed unless
 *     --authorize-production-reset=I_AUTHORIZE_PRODUCTION_RESET is explicitly provided.
 *   - Preserves skillPointsTotal, skillPointsSpent, unlockedSkillIds, completedTrialStageIds,
 *     historical XP ledger, xp_ledger/xp_idempotency archives, achievementAuditHistory,
 *     coins/wallet, Gaming Tokens, Boss Tickets, inventory, purchases, and unrelated user data.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DocumentReference, Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore, getServiceAccountInfo, hasServiceAccountCredentials } from '../server/firebaseAdmin.js';
import { buildDeterministicLedgerEntryId, getLifetimeDedupeShardId } from '../server/unifiedRpgServerService.js';
import type { XpLedgerEntry } from '../src/features/gamification/unified/unifiedRpgTypes.js';

export interface ResetDryRunReport {
  mode: 'dry-run';
  projectId: string;
  migrationVersion: string;
  totalUsersScanned: number;
  eligibleForResetCount: number;
  alreadyResetCount: number;
  totalPreResetXp: number;
  totalUnlockedAchievements: number;
  levelDistribution: Record<string, number>;
  generatedAt: string;
}

export interface BackupDocumentRecord {
  path: string;
  data: Record<string, unknown>;
}

export interface GlobalResetBackupSnapshot {
  schemaVersion: 2;
  projectId: string;
  migrationVersion: string;
  createdAt: string;
  userCount: number;
  recordCount: number;
  records: BackupDocumentRecord[];
  sha256: string;
}

export interface ResetCheckpointState {
  schemaVersion: 2;
  migrationVersion: string;
  projectId: string;
  status: 'in_progress' | 'completed';
  startedAt: string;
  updatedAt: string;
  /** Last fully-processed batch boundary UID (O(1) cursor — never stores O(N) UID arrays). */
  lastProcessedUid: string | null;
  resetAppliedCount: number;
  skippedAlreadyResetCount: number;
  failedCount: number;
  failuresLogFile: string;
}

export interface ResetExecutionSummary {
  mode: 'execute';
  projectId: string;
  migrationVersion: string;
  totalScanned: number;
  resetAppliedCount: number;
  skippedAlreadyResetCount: number;
  failedCount: number;
  checkpointFile: string;
  failuresLogFile: string;
}

function computeRecordsDigest(records: BackupDocumentRecord[]): string {
  return createHash('sha256').update(JSON.stringify(records)).digest('hex');
}

export function assertExpectedProject(expectedProjectId: string | undefined, actualProjectId: string | null): string {
  const expected = (expectedProjectId || '').trim();
  const actual = (actualProjectId || process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || '').trim();
  if (!expected) {
    throw new Error('Missing required --project=<expectedProjectId> safety guard.');
  }
  if (!actual || expected !== actual) {
    throw new Error(
      `Project mismatch guard blocked execution: expected '${expected}', resolved '${actual || 'unknown'}'.`
    );
  }
  return actual;
}

export function assertFirestoreAvailable(): void {
  const isEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  if (!isEmulator && !hasServiceAccountCredentials()) {
    throw new Error(
      'Firebase Admin service-account credentials are required (or FIRESTORE_EMULATOR_HOST for emulator testing).'
    );
  }
}

export function assertExecutionAuthorization(args: string[]): void {
  const isEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  if (parseArgValue(args, '--confirm-reset') !== 'YES') {
    throw new Error('--execute requires --confirm-reset=YES');
  }
  if (!isEmulator) {
    if (parseArgValue(args, '--authorize-production-reset') !== 'I_AUTHORIZE_PRODUCTION_RESET') {
      throw new Error(
        'Production execution blocked (fail-closed): --authorize-production-reset=I_AUTHORIZE_PRODUCTION_RESET is required outside the Firestore Emulator.'
      );
    }
  }
}

async function listUserIdsPaginated(
  adminDb: Firestore,
  batchSize: number,
  afterUid?: string
): Promise<string[]> {
  let query = adminDb.collection('users').orderBy('__name__').limit(batchSize);
  if (afterUid) {
    query = query.startAfter(afterUid);
  }
  const snap = await query.get();
  return snap.docs.map((d) => d.id);
}

async function collectDocAndSubcollections(
  docRef: DocumentReference,
  out: BackupDocumentRecord[]
): Promise<void> {
  const snap = await docRef.get();
  if (snap.exists) {
    out.push({
      path: docRef.path,
      data: snap.data() as Record<string, unknown>,
    });
  }
  const subcollections = await docRef.listCollections();
  for (const subCol of subcollections) {
    let afterId: string | undefined;
    while (true) {
      let q = subCol.orderBy('__name__').limit(200);
      if (afterId) q = q.startAfter(afterId);
      const subSnap = await q.get();
      if (subSnap.empty) break;
      for (const subDoc of subSnap.docs) {
        await collectDocAndSubcollections(subDoc.ref, out);
      }
      afterId = subSnap.docs[subSnap.docs.length - 1].id;
      if (subSnap.size < 200) break;
    }
  }
}

export async function runDryRunInventory(
  adminDb: Firestore,
  options: { projectId: string; migrationVersion: string; batchSize?: number }
): Promise<ResetDryRunReport> {
  const batchSize = Math.max(1, Math.min(500, options.batchSize ?? 100));
  const resetEventPrefix = `progression_reset:${options.migrationVersion}:`;
  let afterUid: string | undefined;
  let totalUsersScanned = 0;
  let eligibleForResetCount = 0;
  let alreadyResetCount = 0;
  let totalPreResetXp = 0;
  let totalUnlockedAchievements = 0;
  const levelDistribution: Record<string, number> = {};

  while (true) {
    const uids = await listUserIdsPaginated(adminDb, batchSize, afterUid);
    if (uids.length === 0) break;
    afterUid = uids[uids.length - 1];

    for (const uid of uids) {
      totalUsersScanned += 1;
      const stateSnap = await adminDb.collection('users').doc(uid).collection('gamification').doc('state').get();
      if (!stateSnap.exists) continue;

      const data = (stateSnap.data() || {}) as Record<string, any>;
      const unified = (data.unifiedState || {}) as Record<string, any>;
      const char = (unified.character || {}) as Record<string, any>;
      const ledger = (unified.xpLedger || {}) as Record<string, any>;
      const processedIds: string[] = Array.isArray(ledger.processedEventIds) ? ledger.processedEventIds : [];
      const profile = (data.profile || {}) as Record<string, any>;

      const resetEventId = `${resetEventPrefix}${uid}`;
      const isAlreadyReset = processedIds.includes(resetEventId);
      if (isAlreadyReset) {
        alreadyResetCount += 1;
      } else {
        eligibleForResetCount += 1;
      }

      const xp = typeof char.overallXp === 'number' ? char.overallXp : Number(profile.totalXP || 0);
      const level = typeof char.overallLevel === 'number' ? char.overallLevel : Number(profile.level || 1);
      const achCount = Array.isArray(profile.unlockedAchievements) ? profile.unlockedAchievements.length : 0;

      totalPreResetXp += Math.max(0, xp);
      totalUnlockedAchievements += achCount;
      const bucket = `Lv.${level}`;
      levelDistribution[bucket] = (levelDistribution[bucket] || 0) + 1;
    }

    if (uids.length < batchSize) break;
  }

  return {
    mode: 'dry-run',
    projectId: options.projectId,
    migrationVersion: options.migrationVersion,
    totalUsersScanned,
    eligibleForResetCount,
    alreadyResetCount,
    totalPreResetXp,
    totalUnlockedAchievements,
    levelDistribution,
    generatedAt: new Date().toISOString(),
  };
}

export async function createVerifiedBackup(
  adminDb: Firestore,
  options: { projectId: string; migrationVersion: string; backupFile: string; batchSize?: number }
): Promise<GlobalResetBackupSnapshot> {
  const batchSize = Math.max(1, Math.min(500, options.batchSize ?? 100));
  const records: BackupDocumentRecord[] = [];
  let userCount = 0;
  let afterUid: string | undefined;

  while (true) {
    const uids = await listUserIdsPaginated(adminDb, batchSize, afterUid);
    if (uids.length === 0) break;
    afterUid = uids[uids.length - 1];

    for (const uid of uids) {
      userCount += 1;
      const gamCol = adminDb.collection('users').doc(uid).collection('gamification');
      const gamDocs = await gamCol.listDocuments();
      for (const docRef of gamDocs) {
        await collectDocAndSubcollections(docRef, records);
      }
    }
    if (uids.length < batchSize) break;
  }

  // Deterministic ordering by path for reproducible SHA-256 verification
  records.sort((a, b) => a.path.localeCompare(b.path));

  const snapshot: GlobalResetBackupSnapshot = {
    schemaVersion: 2,
    projectId: options.projectId,
    migrationVersion: options.migrationVersion,
    createdAt: new Date().toISOString(),
    userCount,
    recordCount: records.length,
    records,
    sha256: computeRecordsDigest(records),
  };

  const absPath = path.resolve(options.backupFile);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  const tmpPath = `${absPath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8');
  fs.renameSync(tmpPath, absPath);
  return verifyBackupIntegrity(absPath, options.projectId);
}

export function verifyBackupIntegrity(backupFile: string, expectedProjectId: string): GlobalResetBackupSnapshot {
  const absPath = path.resolve(backupFile);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Backup file not found: ${absPath}`);
  }
  const parsed = JSON.parse(fs.readFileSync(absPath, 'utf8')) as GlobalResetBackupSnapshot;
  if (parsed.schemaVersion !== 2 || !Array.isArray(parsed.records)) {
    throw new Error('Invalid backup snapshot schema (expected schemaVersion 2).');
  }
  if (parsed.projectId !== expectedProjectId) {
    throw new Error(`Backup projectId '${parsed.projectId}' does not match '${expectedProjectId}'.`);
  }
  if (parsed.recordCount !== parsed.records.length) {
    throw new Error(`Backup recordCount mismatch (${parsed.recordCount} vs ${parsed.records.length}).`);
  }
  const seenPaths = new Set<string>();
  for (const rec of parsed.records) {
    if (!rec || typeof rec.path !== 'string' || !rec.path.trim() || !rec.data || typeof rec.data !== 'object') {
      throw new Error('Backup contains malformed document record.');
    }
    if (seenPaths.has(rec.path)) {
      throw new Error(`Backup contains duplicate document path: ${rec.path}`);
    }
    seenPaths.add(rec.path);
  }
  const actualDigest = computeRecordsDigest(parsed.records);
  if (actualDigest !== parsed.sha256) {
    throw new Error('Backup integrity check failed: SHA-256 digest mismatch.');
  }
  return parsed;
}

export async function restoreFromBackup(
  adminDb: Firestore,
  options: { projectId: string; backupFile: string }
): Promise<{ restoredCount: number }> {
  const snapshot = verifyBackupIntegrity(options.backupFile, options.projectId);
  let restoredCount = 0;
  for (const rec of snapshot.records) {
    await adminDb.doc(rec.path).set(rec.data, { merge: false });
    restoredCount += 1;
  }
  return { restoredCount };
}

function acquireExclusiveLock(lockPath: string): void {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  try {
    const fd = fs.openSync(lockPath, 'wx');
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }), 'utf8');
    fs.closeSync(fd);
  } catch {
    throw new Error(`Concurrent execution blocked: lockfile already exists at ${lockPath}`);
  }
}

function releaseExclusiveLock(lockPath: string): void {
  try {
    if (fs.existsSync(lockPath)) fs.unlinkSync(lockPath);
  } catch {
    // Ignore cleanup errors
  }
}

function writeCheckpointAtomic(cpPath: string, checkpoint: ResetCheckpointState): void {
  fs.mkdirSync(path.dirname(cpPath), { recursive: true });
  const tmpPath = `${cpPath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, JSON.stringify(checkpoint, null, 2), 'utf8');
  fs.renameSync(tmpPath, cpPath);
}

export async function executeGlobalProgressionReset(
  adminDb: Firestore,
  options: {
    projectId: string;
    migrationVersion: string;
    backupFile: string;
    checkpointFile: string;
    batchSize?: number;
    simulateFailureForUid?: string;
  }
): Promise<ResetExecutionSummary> {
  verifyBackupIntegrity(options.backupFile, options.projectId);

  const batchSize = Math.max(1, Math.min(200, options.batchSize ?? 50));
  const cpPath = path.resolve(options.checkpointFile);
  const lockPath = `${cpPath}.lock`;
  const failuresLogFile = `${cpPath}.failures.ndjson`;

  acquireExclusiveLock(lockPath);
  try {
    let checkpoint: ResetCheckpointState;
    if (fs.existsSync(cpPath)) {
      const parsed = JSON.parse(fs.readFileSync(cpPath, 'utf8')) as Partial<ResetCheckpointState>;
      if (
        parsed.schemaVersion !== 2 ||
        parsed.migrationVersion !== options.migrationVersion ||
        parsed.projectId !== options.projectId
      ) {
        throw new Error('Invalid or mismatched checkpoint file for this migrationVersion/projectId.');
      }
      checkpoint = parsed as ResetCheckpointState;
    } else {
      checkpoint = {
        schemaVersion: 2,
        migrationVersion: options.migrationVersion,
        projectId: options.projectId,
        status: 'in_progress',
        startedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        lastProcessedUid: null,
        resetAppliedCount: 0,
        skippedAlreadyResetCount: 0,
        failedCount: 0,
        failuresLogFile,
      };
    }

    let afterUid: string | undefined = checkpoint.lastProcessedUid || undefined;
    let totalScanned = 0;

    while (true) {
      const uids = await listUserIdsPaginated(adminDb, batchSize, afterUid);
      if (uids.length === 0) break;

      let batchHadFailure = false;
      for (const uid of uids) {
        totalScanned += 1;
        const resetEventId = `progression_reset:${options.migrationVersion}:${uid}`;
        const stateRef = adminDb.collection('users').doc(uid).collection('gamification').doc('state');

        try {
          if (options.simulateFailureForUid && uid === options.simulateFailureForUid) {
            throw new Error(`Simulated transaction failure for ${uid}`);
          }

          const outcome = await adminDb.runTransaction(async (tx) => {
            const snap = await tx.get(stateRef);
            if (!snap.exists) {
              return 'skipped' as const;
            }
            const data = (snap.data() || {}) as Record<string, any>;
            const unified = (data.unifiedState || {}) as Record<string, any>;
            const char = (unified.character || {}) as Record<string, any>;
            const ledger = (unified.xpLedger || {}) as Record<string, any>;
            const processedIds: string[] = Array.isArray(ledger.processedEventIds)
              ? ledger.processedEventIds
              : [];

            const shardId = getLifetimeDedupeShardId(resetEventId);
            const shardRef = stateRef.collection('xp_idempotency').doc(shardId);
            const shardSnap = await tx.get(shardRef);
            const shardKeys = shardSnap.exists ? (shardSnap.data()?.keys as string[] | undefined) : undefined;

            if (processedIds.includes(resetEventId) || (Array.isArray(shardKeys) && shardKeys.includes(resetEventId))) {
              return 'skipped' as const;
            }

            const profile = (data.profile || {}) as Record<string, any>;
            const previousXp = typeof char.overallXp === 'number' ? char.overallXp : Number(profile.totalXP || 0);
            const previousLevel = typeof char.overallLevel === 'number' ? char.overallLevel : Number(profile.level || 1);
            const previousAchievements: string[] = Array.isArray(profile.unlockedAchievements)
              ? profile.unlockedAchievements
              : [];
            const existingAudit: unknown[] = Array.isArray(profile.achievementAuditHistory)
              ? profile.achievementAuditHistory
              : [];

            const nowIso = new Date().toISOString();
            const resetEntry: XpLedgerEntry = {
              entryId: buildDeterministicLedgerEntryId(uid, resetEventId),
              eventId: resetEventId,
              userId: uid,
              source: 'progression_reset',
              entryType: 'compensating_adjustment',
              baseXp: -previousXp,
              multiplierApplied: 1,
              capDeduction: 0,
              finalXp: -previousXp,
              reason: `Global progression reset (${options.migrationVersion})`,
              metadata: {
                migrationVersion: options.migrationVersion,
                previousXp,
                previousLevel,
                archivedAchievementsCount: previousAchievements.length,
                newXp: 0,
                newLevel: 1,
              },
              createdAt: nowIso,
            };

            const recentEntries: XpLedgerEntry[] = Array.isArray(ledger.recentEntries) ? ledger.recentEntries : [];

            // STRICT RESET SCOPE: ONLY reset Total XP, Level, Rank/Stage, and Achievement unlock flags.
            // Preserve skillPointsTotal, skillPointsSpent, rpgState.unlockedSkillIds, completedTrialStageIds,
            // wallet, coins, Gaming Tokens, Boss Tickets, inventory, purchases, and audit history.
            const nextUnified = {
              ...unified,
              character: {
                ...char,
                overallXp: 0,
                overallLevel: 1,
                currentStageId: 'E_MINUS',
              },
              xpLedger: {
                recentEntries: [resetEntry, ...recentEntries].slice(0, 200),
                processedEventIds: [...processedIds, resetEventId].slice(-500),
                totalEntriesCount: (Number(ledger.totalEntriesCount || 0) || recentEntries.length) + 1,
              },
              updatedAt: nowIso,
            };

            const nextProfile = {
              ...profile,
              totalXP: 0,
              level: 1,
              unlockedAchievements: [],
              achievementAuditHistory: [
                ...existingAudit,
                {
                  migrationVersion: options.migrationVersion,
                  archivedAt: nowIso,
                  unlockedAchievements: previousAchievements,
                },
              ],
              updatedAt: nowIso,
            };

            tx.set(
              stateRef,
              {
                unifiedState: nextUnified,
                profile: nextProfile,
                updatedAt: nowIso,
              },
              { merge: true }
            );
            return 'reset' as const;
          });

          if (outcome === 'reset') {
            checkpoint.resetAppliedCount += 1;
          } else {
            checkpoint.skippedAlreadyResetCount += 1;
          }
        } catch (err) {
          batchHadFailure = true;
          checkpoint.failedCount += 1;
          fs.appendFileSync(
            failuresLogFile,
            JSON.stringify({
              uid,
              error: err instanceof Error ? err.message : 'unknown_error',
              at: new Date().toISOString(),
            }) + '\n',
            'utf8'
          );
        }
      }

      afterUid = uids[uids.length - 1];
      // Only advance cursor if batch had no failure, OR advance cursor while failures are durably logged
      // for targeted retry (here we advance cursor only when batch succeeds; on partial failure, re-running
      // from previous cursor is safe because all succeeded users in the batch are idempotently skipped).
      if (!batchHadFailure) {
        checkpoint.lastProcessedUid = afterUid;
      }
      checkpoint.updatedAt = new Date().toISOString();
      writeCheckpointAtomic(cpPath, checkpoint);

      if (uids.length < batchSize) break;
    }

    if (checkpoint.failedCount === 0) {
      checkpoint.status = 'completed';
      checkpoint.updatedAt = new Date().toISOString();
      writeCheckpointAtomic(cpPath, checkpoint);
    }

    return {
      mode: 'execute',
      projectId: options.projectId,
      migrationVersion: options.migrationVersion,
      totalScanned,
      resetAppliedCount: checkpoint.resetAppliedCount,
      skippedAlreadyResetCount: checkpoint.skippedAlreadyResetCount,
      failedCount: checkpoint.failedCount,
      checkpointFile: cpPath,
      failuresLogFile,
    };
  } finally {
    releaseExclusiveLock(lockPath);
  }
}

function parseArgValue(args: string[], prefix: string): string | undefined {
  const hit = args.find((a) => a.startsWith(`${prefix}=`));
  return hit ? hit.slice(prefix.length + 1) : undefined;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const isDryRun = args.includes('--dry-run');
  const isBackup = args.includes('--backup');
  const isRestore = args.includes('--restore');
  const isExecute = args.includes('--execute');

  const modeCount = [isDryRun, isBackup, isRestore, isExecute].filter(Boolean).length;
  if (modeCount !== 1) {
    throw new Error('Specify exactly one mode: --dry-run, --backup, --restore, or --execute');
  }

  assertFirestoreAvailable();
  const projectId = assertExpectedProject(
    parseArgValue(args, '--project'),
    getServiceAccountInfo().projectId
  );
  const migrationVersion = parseArgValue(args, '--migration-version') || 'v2_global_fresh_start';
  const batchSize = Number(parseArgValue(args, '--batch-size') || '100');
  const adminDb = getAdminFirestore();

  if (isDryRun) {
    const report = await runDryRunInventory(adminDb, { projectId, migrationVersion, batchSize });
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (isBackup) {
    const backupFile = parseArgValue(args, '--backup-file') || `./backups/reset_${migrationVersion}.json`;
    const snapshot = await createVerifiedBackup(adminDb, { projectId, migrationVersion, backupFile, batchSize });
    console.log(
      JSON.stringify(
        {
          mode: 'backup',
          backupFile,
          userCount: snapshot.userCount,
          recordCount: snapshot.recordCount,
          sha256: snapshot.sha256,
        },
        null,
        2
      )
    );
    return;
  }

  if (isRestore) {
    const backupFile = parseArgValue(args, '--backup-file');
    if (!backupFile) throw new Error('--restore requires --backup-file=<path>');
    const res = await restoreFromBackup(adminDb, { projectId, backupFile });
    console.log(JSON.stringify({ mode: 'restore', ...res }, null, 2));
    return;
  }

  if (isExecute) {
    assertExecutionAuthorization(args);
    const backupFile = parseArgValue(args, '--backup-file');
    if (!backupFile) throw new Error('--execute requires --backup-file=<verifiedBackupPath>');
    const checkpointFile =
      parseArgValue(args, '--checkpoint-file') || `./backups/checkpoint_${migrationVersion}.json`;
    const summary = await executeGlobalProgressionReset(adminDb, {
      projectId,
      migrationVersion,
      backupFile,
      checkpointFile,
      batchSize,
    });
    console.log(JSON.stringify(summary, null, 2));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('[globalProgressionReset] ERROR:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
