/**
 * FocusFlow Hunter RPG — Bounded, Resumable Global Fresh-Start Progression Reset CLI
 *
 * Modes:
 *   --dry-run             Read-only inventory report (zero database writes).
 *   --backup              Create and verify a streaming NDJSON backup snapshot (schemaVersion 3).
 *   --restore             Verify integrity and restore all backed-up document paths.
 *   --execute             Execute per-user atomic progression reset in bounded, resumable batches.
 *   --recover-stale-lock  Safely inspect and remove a confirmed-dead same-host stale lockfile.
 *
 * Safety Guards:
 *   - Requires --project=<expectedProjectId> matching the configured Firebase project.
 *   - --execute requires --migration-version=<id>, --backup-file=<verifiedPath>, --confirm-reset=YES,
 *     and exclusive lockfile acquisition (with runId ownership verification on release).
 *   - Non-emulator (production) --execute fails closed unless
 *     --authorize-production-reset=I_AUTHORIZE_PRODUCTION_RESET is explicitly provided.
 *   - Reset scope is strictly limited to overallXp=0, overallLevel=1, currentStageId='E_MINUS',
 *     profile.totalXP=0, profile.level=1, profile.unlockedAchievements=[].
 */

import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import {
  DocumentReference as FirestoreDocRef,
  FieldPath,
  GeoPoint,
  Timestamp,
  type DocumentReference,
  type Firestore,
  type QueryDocumentSnapshot,
} from 'firebase-admin/firestore';
import { getAdminFirestore, getServiceAccountInfo, hasServiceAccountCredentials } from '../server/firebaseAdmin.js';
import { buildDeterministicLedgerEntryId, getLifetimeDedupeShardId } from '../server/unifiedRpgServerService.js';
import { C2_POLICY_C_MODEL_VERSION, type XpLedgerEntry } from '../src/features/gamification/unified/unifiedRpgTypes.js';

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

export interface GlobalResetBackupManifest {
  schemaVersion: 2 | 3;
  projectId: string;
  migrationVersion: string;
  createdAt: string;
  userCount: number;
  recordCount: number;
  sha256: string;
}

export interface ResetCheckpointState {
  schemaVersion: 2;
  migrationVersion: string;
  projectId: string;
  status: 'in_progress' | 'completed';
  startedAt: string;
  updatedAt: string;
  /** Last processed batch boundary UID (O(1) cursor — never stores O(N) UID arrays). */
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
  retriedFailuresCount: number;
  resetAppliedCount: number;
  skippedAlreadyResetCount: number;
  failedCount: number;
  checkpointFile: string;
  failuresLogFile: string;
}

export interface LockMetadata {
  runId: string;
  pid: number;
  hostname: string;
  createdAt: string;
}

export interface StaleLockInspection {
  exists: boolean;
  stale: boolean;
  reason:
    | 'no_lock'
    | 'process_dead_same_host'
    | 'process_alive'
    | 'foreign_host'
    | 'malformed_lock';
  metadata?: LockMetadata;
}

// ---------------------------------------------------------------------------
// Lossless Firestore Value Serialization (Timestamp, GeoPoint, DocRef, Date, Bytes)
// ---------------------------------------------------------------------------
export function serializeFirestoreValue(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (val instanceof Timestamp) {
    return { __ffType: 'Timestamp', seconds: val.seconds, nanoseconds: val.nanoseconds };
  }
  if (val instanceof GeoPoint) {
    return { __ffType: 'GeoPoint', latitude: val.latitude, longitude: val.longitude };
  }
  if (val instanceof FirestoreDocRef) {
    return { __ffType: 'DocumentReference', path: val.path };
  }
  if (val instanceof Date) {
    return { __ffType: 'Date', iso: val.toISOString() };
  }
  if (val instanceof Uint8Array || Buffer.isBuffer(val)) {
    return { __ffType: 'Bytes', base64: Buffer.from(val).toString('base64') };
  }
  if (Array.isArray(val)) {
    return val.map(serializeFirestoreValue);
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.toDate === 'function' && typeof obj.seconds === 'number' && typeof obj.nanoseconds === 'number') {
      return { __ffType: 'Timestamp', seconds: obj.seconds, nanoseconds: obj.nanoseconds };
    }
    if (typeof obj.latitude === 'number' && typeof obj.longitude === 'number' && Object.keys(obj).length <= 3) {
      return { __ffType: 'GeoPoint', latitude: obj.latitude, longitude: obj.longitude };
    }
    if (typeof obj.path === 'string' && typeof obj.firestore === 'object' && obj.firestore !== null) {
      return { __ffType: 'DocumentReference', path: obj.path };
    }
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(obj).sort()) {
      const v = obj[k];
      if (v !== undefined) out[k] = serializeFirestoreValue(v);
    }
    return out;
  }
  return val;
}

export function deserializeFirestoreValue(val: unknown, adminDb?: Firestore): unknown {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) {
    return val.map((item) => deserializeFirestoreValue(item, adminDb));
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (Object.prototype.hasOwnProperty.call(obj, '__ffType')) {
      if (
        obj.__ffType === 'Timestamp' &&
        typeof obj.seconds === 'number' &&
        Number.isInteger(obj.seconds) &&
        typeof obj.nanoseconds === 'number' &&
        Number.isInteger(obj.nanoseconds)
      ) {
        return new Timestamp(obj.seconds, obj.nanoseconds);
      }
      if (
        obj.__ffType === 'GeoPoint' &&
        typeof obj.latitude === 'number' &&
        Number.isFinite(obj.latitude) &&
        obj.latitude >= -90 &&
        obj.latitude <= 90 &&
        typeof obj.longitude === 'number' &&
        Number.isFinite(obj.longitude) &&
        obj.longitude >= -180 &&
        obj.longitude <= 180
      ) {
        return new GeoPoint(obj.latitude, obj.longitude);
      }
      if (obj.__ffType === 'DocumentReference' && typeof obj.path === 'string' && obj.path.includes('/')) {
        return adminDb ? adminDb.doc(obj.path) : { __ffType: 'DocumentReference', path: obj.path };
      }
      if (obj.__ffType === 'Date' && typeof obj.iso === 'string' && !Number.isNaN(Date.parse(obj.iso))) {
        return new Date(obj.iso);
      }
      if (obj.__ffType === 'Bytes' && typeof obj.base64 === 'string') {
        return Buffer.from(obj.base64, 'base64');
      }
      throw new Error(`Malformed or unsupported Firestore type marker: ${String(obj.__ffType)}`);
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = deserializeFirestoreValue(v, adminDb);
    }
    return out;
  }
  return val;
}

// ---------------------------------------------------------------------------
// Production & Project Safety Guards
// ---------------------------------------------------------------------------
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

const USER_GAMIFICATION_STATE_PATH_RE = /^users\/([^/]+)\/gamification\/state$/;

async function listParentUserIdsPaginated(
  adminDb: Firestore,
  batchSize: number,
  afterUid?: string
): Promise<string[]> {
  let query = adminDb.collection('users').orderBy(FieldPath.documentId()).limit(batchSize);
  if (afterUid) {
    query = query.startAfter(afterUid);
  }
  const snap = await query.get();
  return snap.docs.map((d) => d.id);
}

async function listGamificationStateUidsPaginated(
  adminDb: Firestore,
  batchSize: number,
  afterUid?: string
): Promise<string[]> {
  const collected: string[] = [];
  let cursorDoc: QueryDocumentSnapshot | undefined;
  let usedInitialAfterUid = false;

  while (collected.length < batchSize) {
    let query = adminDb
      .collectionGroup('gamification')
      .orderBy(FieldPath.documentId())
      .limit(batchSize);
    if (cursorDoc) {
      query = query.startAfter(cursorDoc);
    } else if (afterUid && !usedInitialAfterUid) {
      usedInitialAfterUid = true;
      query = query.startAfter(adminDb.doc(`users/${afterUid}/gamification/state`));
    }

    const snap = await query.get();
    if (snap.empty) break;

    let passedUsersPrefix = false;
    for (const doc of snap.docs) {
      const docPath = doc.ref.path;
      if (docPath > 'users/\uffff') {
        passedUsersPrefix = true;
        break;
      }
      const match = USER_GAMIFICATION_STATE_PATH_RE.exec(docPath);
      if (match && match[1]) {
        const uid = match[1];
        if (!afterUid || uid > afterUid) {
          collected.push(uid);
          if (collected.length >= batchSize) break;
        }
      }
    }

    if (passedUsersPrefix || snap.docs.length < batchSize) break;
    cursorDoc = snap.docs[snap.docs.length - 1];
  }

  return collected;
}

export async function listUserIdsPaginated(
  adminDb: Firestore,
  batchSize: number,
  afterUid?: string
): Promise<string[]> {
  const [parentUids, gamUids] = await Promise.all([
    listParentUserIdsPaginated(adminDb, batchSize, afterUid),
    listGamificationStateUidsPaginated(adminDb, batchSize, afterUid),
  ]);
  const merged = Array.from(new Set([...parentUids, ...gamUids])).sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0
  );
  return merged.slice(0, batchSize);
}

// ---------------------------------------------------------------------------
// Dry-Run Inventory
// ---------------------------------------------------------------------------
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
      if (processedIds.includes(resetEventId)) {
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

// ---------------------------------------------------------------------------
// Streaming Bounded-Memory Backup (schemaVersion 3 NDJSON) & Restore (v2 + v3)
// ---------------------------------------------------------------------------
async function streamDocAndSubcollections(
  docRef: DocumentReference,
  onRecord: (rec: BackupDocumentRecord) => void
): Promise<void> {
  const snap = await docRef.get();
  if (snap.exists) {
    onRecord({
      path: docRef.path,
      data: serializeFirestoreValue(snap.data()) as Record<string, unknown>,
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
        await streamDocAndSubcollections(subDoc.ref, onRecord);
      }
      afterId = subSnap.docs[subSnap.docs.length - 1].id;
      if (subSnap.size < 200) break;
    }
  }
}

export async function createVerifiedBackup(
  adminDb: Firestore,
  options: { projectId: string; migrationVersion: string; backupFile: string; batchSize?: number }
): Promise<GlobalResetBackupManifest> {
  const batchSize = Math.max(1, Math.min(500, options.batchSize ?? 100));
  const absPath = path.resolve(options.backupFile);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  const tmpPath = `${absPath}.tmp.${process.pid}.${Date.now()}`;
  const createdAt = new Date().toISOString();

  const fd = fs.openSync(tmpPath, 'w');
  const hasher = createHash('sha256');
  let userCount = 0;
  let recordCount = 0;

  try {
    const header = {
      type: 'header',
      schemaVersion: 3,
      projectId: options.projectId,
      migrationVersion: options.migrationVersion,
      createdAt,
    };
    fs.writeSync(fd, JSON.stringify(header) + '\n', undefined, 'utf8');

    const writeDocLine = (rec: BackupDocumentRecord) => {
      const line = JSON.stringify({ type: 'doc', path: rec.path, data: rec.data });
      hasher.update(line + '\n');
      fs.writeSync(fd, line + '\n', undefined, 'utf8');
      recordCount += 1;
    };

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
          await streamDocAndSubcollections(docRef, writeDocLine);
        }
      }
      if (uids.length < batchSize) break;
    }

    const sha256 = hasher.digest('hex');
    const footer = {
      type: 'footer',
      userCount,
      recordCount,
      sha256,
    };
    fs.writeSync(fd, JSON.stringify(footer) + '\n', undefined, 'utf8');
    fs.fsyncSync(fd);
  } catch (err) {
    try {
      fs.closeSync(fd);
    } catch {
      // Ignore
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore
    }
    throw err;
  }
  fs.closeSync(fd);
  atomicRenameWithDirSync(tmpPath, absPath);
  return verifyBackupIntegrity(absPath, options.projectId);
}

export async function verifyBackupIntegrity(
  backupFile: string,
  expectedProjectId: string
): Promise<GlobalResetBackupManifest> {
  const absPath = path.resolve(backupFile);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Backup file not found: ${absPath}`);
  }

  // Peek first non-whitespace char to distinguish schemaVersion 2 (JSON '{') vs 3 (NDJSON header line)
  const fd = fs.openSync(absPath, 'r');
  const buf = Buffer.alloc(512);
  const bytesRead = fs.readSync(fd, buf, 0, 512, 0);
  fs.closeSync(fd);
  const headText = buf.subarray(0, bytesRead).toString('utf8');
  const firstNewline = headText.indexOf('\n');
  let isV3 = false;
  if (firstNewline > 0) {
    try {
      const firstObj = JSON.parse(headText.slice(0, firstNewline)) as { type?: string; schemaVersion?: number };
      if (firstObj.type === 'header' && firstObj.schemaVersion === 3) {
        isV3 = true;
      }
    } catch {
      // Not NDJSON header
    }
  }

  if (!isV3) {
    // Legacy schemaVersion 2 JSON validation
    const parsed = JSON.parse(fs.readFileSync(absPath, 'utf8')) as {
      schemaVersion: number;
      projectId: string;
      migrationVersion: string;
      createdAt: string;
      userCount?: number;
      recordCount: number;
      records: BackupDocumentRecord[];
      sha256: string;
    };
    if (parsed.schemaVersion !== 2 || !Array.isArray(parsed.records)) {
      throw new Error('Invalid or unsupported backup snapshot schema.');
    }
    if (parsed.projectId !== expectedProjectId) {
      throw new Error(`Backup projectId '${parsed.projectId}' does not match '${expectedProjectId}'.`);
    }
    if (parsed.recordCount !== parsed.records.length) {
      throw new Error(`Backup recordCount mismatch (${parsed.recordCount} vs ${parsed.records.length}).`);
    }
    const seen = new Set<string>();
    for (const rec of parsed.records) {
      if (!rec || typeof rec.path !== 'string' || !rec.path.trim() || !rec.data || typeof rec.data !== 'object') {
        throw new Error('Backup contains malformed document record.');
      }
      if (seen.has(rec.path)) {
        throw new Error(`Backup contains duplicate document path: ${rec.path}`);
      }
      seen.add(rec.path);
    }
    const actualDigest = createHash('sha256').update(JSON.stringify(parsed.records)).digest('hex');
    if (actualDigest !== parsed.sha256) {
      throw new Error('Backup integrity check failed: SHA-256 digest mismatch.');
    }
    return {
      schemaVersion: 2,
      projectId: parsed.projectId,
      migrationVersion: parsed.migrationVersion,
      createdAt: parsed.createdAt,
      userCount: parsed.userCount ?? 0,
      recordCount: parsed.recordCount,
      sha256: parsed.sha256,
    };
  }

  // Streaming schemaVersion 3 NDJSON validation
  const rl = readline.createInterface({
    input: fs.createReadStream(absPath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });

  let header: { projectId: string; migrationVersion: string; createdAt: string } | null = null;
  let footer: { userCount: number; recordCount: number; sha256: string } | null = null;
  let actualCount = 0;
  const seenPaths = new Set<string>();
  const hasher = createHash('sha256');

  for await (const line of rl) {
    if (!line.trim()) continue;
    const obj = JSON.parse(line) as Record<string, any>;
    if (obj.type === 'header') {
      if (header) throw new Error('Backup contains duplicate header.');
      if (obj.schemaVersion !== 3) throw new Error(`Unsupported backup schemaVersion: ${obj.schemaVersion}`);
      if (obj.projectId !== expectedProjectId) {
        throw new Error(`Backup projectId '${obj.projectId}' does not match '${expectedProjectId}'.`);
      }
      header = {
        projectId: obj.projectId,
        migrationVersion: String(obj.migrationVersion || ''),
        createdAt: String(obj.createdAt || ''),
      };
    } else if (obj.type === 'doc') {
      if (!header) throw new Error('Backup doc appeared before header.');
      if (footer) throw new Error('Backup doc appeared after footer.');
      if (typeof obj.path !== 'string' || !obj.path.trim() || !obj.data || typeof obj.data !== 'object') {
        throw new Error('Backup contains malformed document record.');
      }
      if (seenPaths.has(obj.path)) {
        throw new Error(`Backup contains duplicate document path: ${obj.path}`);
      }
      seenPaths.add(obj.path);
      hasher.update(line + '\n');
      actualCount += 1;
    } else if (obj.type === 'footer') {
      if (!header) throw new Error('Backup footer appeared without header.');
      if (footer) throw new Error('Backup contains duplicate footer.');
      footer = {
        userCount: Number(obj.userCount ?? 0),
        recordCount: Number(obj.recordCount ?? -1),
        sha256: String(obj.sha256 || ''),
      };
    } else {
      throw new Error(`Unknown backup record type: ${String(obj.type)}`);
    }
  }

  if (!header || !footer) {
    throw new Error('Incomplete backup: missing header or footer.');
  }
  if (footer.recordCount !== actualCount) {
    throw new Error(`Backup recordCount mismatch (${footer.recordCount} vs ${actualCount}).`);
  }
  const actualDigest = hasher.digest('hex');
  if (actualDigest !== footer.sha256) {
    throw new Error('Backup integrity check failed: SHA-256 digest mismatch.');
  }

  return {
    schemaVersion: 3,
    projectId: header.projectId,
    migrationVersion: header.migrationVersion,
    createdAt: header.createdAt,
    userCount: footer.userCount,
    recordCount: footer.recordCount,
    sha256: footer.sha256,
  };
}

export async function restoreFromBackup(
  adminDb: Firestore,
  options: { projectId: string; backupFile: string }
): Promise<{ restoredCount: number }> {
  const manifest = await verifyBackupIntegrity(options.backupFile, options.projectId);
  const absPath = path.resolve(options.backupFile);
  let restoredCount = 0;

  if (manifest.schemaVersion === 2) {
    const parsed = JSON.parse(fs.readFileSync(absPath, 'utf8')) as { records: BackupDocumentRecord[] };
    for (const rec of parsed.records) {
      await adminDb.doc(rec.path).set(deserializeFirestoreValue(rec.data, adminDb) as Record<string, unknown>, { merge: false });
      restoredCount += 1;
    }
    return { restoredCount };
  }

  const rl = readline.createInterface({
    input: fs.createReadStream(absPath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    if (!line.trim()) continue;
    const obj = JSON.parse(line) as { type: string; path?: string; data?: Record<string, unknown> };
    if (obj.type === 'doc' && obj.path && obj.data) {
      await adminDb.doc(obj.path).set(deserializeFirestoreValue(obj.data, adminDb) as Record<string, unknown>, { merge: false });
      restoredCount += 1;
    }
  }
  return { restoredCount };
}

// ---------------------------------------------------------------------------
// Lockfile Ownership & Conservative Stale-Lock Detection
// ---------------------------------------------------------------------------
function isSameHostProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: any) {
    return err?.code !== 'ESRCH';
  }
}

export function inspectLockStatus(lockPath: string): StaleLockInspection {
  if (!fs.existsSync(lockPath)) {
    return { exists: false, stale: false, reason: 'no_lock' };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(lockPath, 'utf8')) as Partial<LockMetadata>;
    if (
      typeof parsed.runId !== 'string' ||
      !parsed.runId.trim() ||
      typeof parsed.pid !== 'number' ||
      !Number.isInteger(parsed.pid) ||
      parsed.pid <= 0 ||
      typeof parsed.hostname !== 'string' ||
      !parsed.hostname.trim()
    ) {
      return { exists: true, stale: false, reason: 'malformed_lock' };
    }
    const metadata: LockMetadata = {
      runId: parsed.runId,
      pid: parsed.pid,
      hostname: parsed.hostname,
      createdAt: String(parsed.createdAt || ''),
    };
    if (metadata.hostname !== os.hostname()) {
      return { exists: true, stale: false, reason: 'foreign_host', metadata };
    }
    if (isSameHostProcessAlive(metadata.pid)) {
      return { exists: true, stale: false, reason: 'process_alive', metadata };
    }
    return { exists: true, stale: true, reason: 'process_dead_same_host', metadata };
  } catch {
    return { exists: true, stale: false, reason: 'malformed_lock' };
  }
}

export function recoverStaleLock(
  lockPath: string,
  expectedRunId?: string
): { recovered: boolean; inspection: StaleLockInspection } {
  const inspection = inspectLockStatus(lockPath);
  if (!inspection.exists) {
    return { recovered: false, inspection };
  }
  if (!inspection.stale) {
    throw new Error(`Refusing to clear lock (${inspection.reason}): lock cannot be proven stale.`);
  }
  if (expectedRunId && inspection.metadata?.runId !== expectedRunId) {
    throw new Error('Refusing to clear lock: lock was replaced by another runId.');
  }
  // Re-verify immediately before unlink to narrow race window
  const recheck = inspectLockStatus(lockPath);
  if (!recheck.exists || !recheck.stale || recheck.metadata?.runId !== inspection.metadata?.runId) {
    throw new Error('Refusing to clear lock: lock changed concurrently during stale recovery.');
  }
  fs.unlinkSync(lockPath);
  return { recovered: true, inspection };
}

function acquireExclusiveLock(lockPath: string): string {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  const runId = randomUUID();
  const metadata: LockMetadata = {
    runId,
    pid: process.pid,
    hostname: os.hostname(),
    createdAt: new Date().toISOString(),
  };
  try {
    const fd = fs.openSync(lockPath, 'wx');
    fs.writeFileSync(fd, JSON.stringify(metadata, null, 2), 'utf8');
    fs.closeSync(fd);
    return runId;
  } catch {
    const inspection = inspectLockStatus(lockPath);
    throw new Error(
      `Concurrent execution blocked (${inspection.reason}): lockfile exists at ${lockPath}.`
    );
  }
}

export function releaseExclusiveLock(lockPath: string, runId: string): boolean {
  try {
    if (!fs.existsSync(lockPath)) return false;
    const parsed = JSON.parse(fs.readFileSync(lockPath, 'utf8')) as Partial<LockMetadata>;
    if (parsed.runId === runId) {
      fs.unlinkSync(lockPath);
      return true;
    }
    return false;
  } catch {
    // Fail closed: never delete a lock whose ownership cannot be verified
    return false;
  }
}

function fsyncParentDirBestEffort(targetPath: string): void {
  const dirPath = path.dirname(path.resolve(targetPath));
  let dirFd: number | null = null;
  try {
    dirFd = fs.openSync(dirPath, 'r');
    fs.fsyncSync(dirFd);
  } catch (err: any) {
    // Some filesystems/OSes (e.g. Windows or virtual mounts) reject fsync on a directory fd
    const code = err?.code;
    if (code !== 'EISDIR' && code !== 'EINVAL' && code !== 'EPERM' && code !== 'EBADF') {
      throw err;
    }
  } finally {
    if (dirFd !== null) {
      try {
        fs.closeSync(dirFd);
      } catch {
        // Ignore close error
      }
    }
  }
}

export function atomicRenameWithDirSync(tmpPath: string, targetPath: string): void {
  fs.renameSync(tmpPath, targetPath);
  fsyncParentDirBestEffort(targetPath);
}

function writeCheckpointAtomic(cpPath: string, checkpoint: ResetCheckpointState): void {
  fs.mkdirSync(path.dirname(cpPath), { recursive: true });
  const tmpPath = `${cpPath}.tmp.${process.pid}`;
  const fd = fs.openSync(tmpPath, 'w');
  try {
    fs.writeSync(fd, JSON.stringify(checkpoint, null, 2), undefined, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  atomicRenameWithDirSync(tmpPath, cpPath);
}

export function appendFailureDurable(
  failuresLogFile: string,
  record: { uid: string; error: string; at: string }
): void {
  fs.mkdirSync(path.dirname(failuresLogFile), { recursive: true });
  const fd = fs.openSync(failuresLogFile, 'a');
  try {
    fs.writeSync(fd, JSON.stringify(record) + '\n', undefined, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

export function readPendingFailureUids(failuresLogFile: string): string[] {
  if (!fs.existsSync(failuresLogFile)) return [];
  const raw = fs.readFileSync(failuresLogFile, 'utf8');
  const lines = raw.split('\n');
  // Trim trailing empty line after final \n
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  const pending = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      const obj = JSON.parse(line) as { uid?: unknown };
      if (typeof obj.uid === 'string' && obj.uid.trim()) {
        pending.add(obj.uid.trim());
      } else {
        throw new Error('Missing uid');
      }
    } catch {
      const isLastLine = i === lines.length - 1;
      if (!isLastLine) {
        throw new Error(`Corrupt middle failure journal record at line ${i + 1}; failing closed.`);
      }
      // Trailing partial line: preserve all valid earlier journal records without crashing
    }
  }
  return Array.from(pending);
}

function rewriteFailuresLogAtomic(failuresLogFile: string, records: Array<{ uid: string; error: string; at: string }>): void {
  const tmpPath = `${failuresLogFile}.tmp.${process.pid}`;
  const body = records.map((r) => JSON.stringify(r)).join('\n') + (records.length > 0 ? '\n' : '');
  const fd = fs.openSync(tmpPath, 'w');
  try {
    fs.writeSync(fd, body, undefined, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  atomicRenameWithDirSync(tmpPath, failuresLogFile);
}

// ---------------------------------------------------------------------------
// Single-User Atomic Reset Transaction
// ---------------------------------------------------------------------------
async function resetSingleUserAtomic(
  adminDb: Firestore,
  uid: string,
  options: { migrationVersion: string; simulateFailureForUid?: string }
): Promise<'reset' | 'skipped'> {
  if (options.simulateFailureForUid && uid === options.simulateFailureForUid) {
    throw new Error(`Simulated transaction failure for ${uid}`);
  }

  const resetEventId = `progression_reset:${options.migrationVersion}:${uid}`;
  const stateRef = adminDb.collection('users').doc(uid).collection('gamification').doc('state');

  return adminDb.runTransaction(async (tx) => {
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
    const currentEpoch =
      typeof unified.progressionEpoch === 'number' &&
      Number.isInteger(unified.progressionEpoch) &&
      unified.progressionEpoch >= 1
        ? unified.progressionEpoch
        : typeof profile.progressionEpoch === 'number' &&
            Number.isInteger(profile.progressionEpoch) &&
            profile.progressionEpoch >= 1
          ? profile.progressionEpoch
          : 1;
    const nextEpoch = currentEpoch + 1;

    // STRICT RESET SCOPE: ONLY Total XP, Level, Rank/Stage, and Achievement unlock flags
    // (plus monotonic server progressionEpoch bump & C2+PolicyC model cutover marker).
    const nextChar: Record<string, any> = {
      ...char,
      overallXp: 0,
      overallLevel: 1,
      currentLevelXp: 0,
      progressionModelVersion: C2_POLICY_C_MODEL_VERSION,
      currentStageId: 'E_MINUS',
    };
    delete nextChar.overallXpStr;
    delete nextChar.overallLevelStr;
    delete nextChar.currentLevelXpStr;

    const nextUnified = {
      ...unified,
      progressionEpoch: nextEpoch,
      character: nextChar,
      xpLedger: {
        recentEntries: [resetEntry, ...recentEntries].slice(0, 200),
        processedEventIds: [...processedIds, resetEventId].slice(-500),
        totalEntriesCount: (Number(ledger.totalEntriesCount || 0) || recentEntries.length) + 1,
      },
      updatedAt: nowIso,
    };

    const nextProfile = {
      ...profile,
      progressionEpoch: nextEpoch,
      progressionResetAt: nowIso,
      totalXP: 0,
      level: 1,
      unlockedAchievements: [],
      unlockedAchievementIds: [],
      achievementUnlockedAt: {},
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
}

// ---------------------------------------------------------------------------
// Resumable Bounded Execution (Retries Failed UIDs Even Past Cursor)
// ---------------------------------------------------------------------------
export async function executeGlobalProgressionReset(
  adminDb: Firestore,
  options: {
    projectId: string;
    migrationVersion: string;
    backupFile: string;
    checkpointFile: string;
    batchSize?: number;
    simulateFailureForUid?: string;
    simulateStopAfterBatch?: number;
  }
): Promise<ResetExecutionSummary> {
  await verifyBackupIntegrity(options.backupFile, options.projectId);

  const batchSize = Math.max(1, Math.min(200, options.batchSize ?? 50));
  const cpPath = path.resolve(options.checkpointFile);
  const lockPath = `${cpPath}.lock`;
  const failuresLogFile = `${cpPath}.failures.ndjson`;

  const runId = acquireExclusiveLock(lockPath);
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

    let totalScanned = 0;
    let retriedFailuresCount = 0;

    // PHASE 1: Always retry any unresolved failed UIDs from failuresLogFile first,
    // even if lastProcessedUid has already advanced past them.
    const pendingFailureUids = readPendingFailureUids(failuresLogFile);
    if (pendingFailureUids.length > 0) {
      const stillFailing: Array<{ uid: string; error: string; at: string }> = [];
      for (const failedUid of pendingFailureUids) {
        retriedFailuresCount += 1;
        totalScanned += 1;
        try {
          const outcome = await resetSingleUserAtomic(adminDb, failedUid, {
            migrationVersion: options.migrationVersion,
            simulateFailureForUid: options.simulateFailureForUid,
          });
          if (outcome === 'reset') {
            checkpoint.resetAppliedCount += 1;
          } else {
            checkpoint.skippedAlreadyResetCount += 1;
          }
        } catch (err) {
          stillFailing.push({
            uid: failedUid,
            error: err instanceof Error ? err.message : 'unknown_error',
            at: new Date().toISOString(),
          });
        }
      }
      rewriteFailuresLogAtomic(failuresLogFile, stillFailing);
      checkpoint.failedCount = stillFailing.length;
      checkpoint.updatedAt = new Date().toISOString();
      writeCheckpointAtomic(cpPath, checkpoint);
    }

    // PHASE 2: Scan forward from O(1) cursor lastProcessedUid
    let afterUid: string | undefined = checkpoint.lastProcessedUid || undefined;
    let batchCount = 0;

    while (true) {
      if (options.simulateStopAfterBatch && batchCount >= options.simulateStopAfterBatch) {
        break;
      }
      const uids = await listUserIdsPaginated(adminDb, batchSize, afterUid);
      if (uids.length === 0) break;
      batchCount += 1;

      for (const uid of uids) {
        totalScanned += 1;
        try {
          const outcome = await resetSingleUserAtomic(adminDb, uid, {
            migrationVersion: options.migrationVersion,
            simulateFailureForUid: options.simulateFailureForUid,
          });
          if (outcome === 'reset') {
            checkpoint.resetAppliedCount += 1;
          } else {
            checkpoint.skippedAlreadyResetCount += 1;
          }
        } catch (err) {
          checkpoint.failedCount += 1;
          appendFailureDurable(failuresLogFile, {
            uid,
            error: err instanceof Error ? err.message : 'unknown_error',
            at: new Date().toISOString(),
          });
        }
      }

      afterUid = uids[uids.length - 1];
      // Cursor can safely advance because failed UIDs are durably persisted in failuresLogFile
      // BEFORE updating lastProcessedUid, and Phase 1 always retries them on resume!
      checkpoint.lastProcessedUid = afterUid;
      checkpoint.updatedAt = new Date().toISOString();
      writeCheckpointAtomic(cpPath, checkpoint);

      if (uids.length < batchSize) break;
    }

    checkpoint.failedCount = readPendingFailureUids(failuresLogFile).length;
    if (checkpoint.failedCount === 0 && !options.simulateStopAfterBatch) {
      checkpoint.status = 'completed';
      checkpoint.updatedAt = new Date().toISOString();
      writeCheckpointAtomic(cpPath, checkpoint);
    }

    return {
      mode: 'execute',
      projectId: options.projectId,
      migrationVersion: options.migrationVersion,
      totalScanned,
      retriedFailuresCount,
      resetAppliedCount: checkpoint.resetAppliedCount,
      skippedAlreadyResetCount: checkpoint.skippedAlreadyResetCount,
      failedCount: checkpoint.failedCount,
      checkpointFile: cpPath,
      failuresLogFile,
    };
  } finally {
    releaseExclusiveLock(lockPath, runId);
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
  const isRecoverLock = args.includes('--recover-stale-lock');

  const modeCount = [isDryRun, isBackup, isRestore, isExecute, isRecoverLock].filter(Boolean).length;
  if (modeCount !== 1) {
    throw new Error('Specify exactly one mode: --dry-run, --backup, --restore, --execute, or --recover-stale-lock');
  }

  if (isRecoverLock) {
    const migrationVersion = parseArgValue(args, '--migration-version') || 'v2_global_fresh_start';
    const checkpointFile =
      parseArgValue(args, '--checkpoint-file') || `./backups/checkpoint_${migrationVersion}.json`;
    const lockPath = `${path.resolve(checkpointFile)}.lock`;
    const res = recoverStaleLock(lockPath);
    console.log(JSON.stringify({ mode: 'recover-stale-lock', lockPath, ...res }, null, 2));
    return;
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
    const backupFile = parseArgValue(args, '--backup-file') || `./backups/reset_${migrationVersion}.ndjson`;
    const manifest = await createVerifiedBackup(adminDb, { projectId, migrationVersion, backupFile, batchSize });
    console.log(JSON.stringify({ mode: 'backup', backupFile, ...manifest }, null, 2));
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
