import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GeoPoint, Timestamp } from 'firebase-admin/firestore';
import {
  appendFailureDurable,
  assertExecutionAuthorization,
  assertExpectedProject,
  atomicRenameWithDirSync,
  deserializeFirestoreValue,
  inspectLockStatus,
  readPendingFailureUids,
  recoverStaleLock,
  releaseExclusiveLock,
  serializeFirestoreValue,
  verifyBackupIntegrity,
} from '../scripts/globalProgressionReset.ts';

test('Lockfile safety: active, stale, foreign-host, malformed, lock replacement on release & stale recovery', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-lock-test-'));
  const lockPath = path.join(tmpDir, 'cp.json.lock');

  // 1. No lock
  assert.equal(inspectLockStatus(lockPath).reason, 'no_lock');

  // 2. Active same-host lock (current PID) -> NOT stale, recoverStaleLock refuses
  fs.writeFileSync(
    lockPath,
    JSON.stringify({ runId: 'run_1', pid: process.pid, hostname: os.hostname(), createdAt: new Date().toISOString() })
  );
  const active = inspectLockStatus(lockPath);
  assert.equal(active.exists, true);
  assert.equal(active.stale, false);
  assert.equal(active.reason, 'process_alive');
  assert.throws(() => recoverStaleLock(lockPath), /Refusing to clear lock/);

  // 3. Lock replacement during normal release -> process A with run_old CANNOT delete lock owned by run_new
  assert.equal(releaseExclusiveLock(lockPath, 'run_old'), false);
  assert.equal(fs.existsSync(lockPath), true);
  assert.equal(releaseExclusiveLock(lockPath, 'run_1'), true);
  assert.equal(fs.existsSync(lockPath), false);

  // 4. Foreign-host lock -> fail closed
  fs.writeFileSync(
    lockPath,
    JSON.stringify({ runId: 'run_2', pid: 999999, hostname: 'foreign-host.local', createdAt: new Date().toISOString() })
  );
  assert.equal(inspectLockStatus(lockPath).reason, 'foreign_host');
  assert.throws(() => recoverStaleLock(lockPath), /Refusing to clear lock/);

  // 5. Malformed lock -> fail closed
  fs.writeFileSync(lockPath, '{bad json');
  assert.equal(inspectLockStatus(lockPath).reason, 'malformed_lock');
  assert.throws(() => recoverStaleLock(lockPath), /Refusing to clear lock/);

  // 6. Lock replacement during stale-lock recovery (expectedRunId mismatch fails closed)
  fs.writeFileSync(
    lockPath,
    JSON.stringify({ runId: 'run_replaced', pid: 999999, hostname: os.hostname(), createdAt: new Date().toISOString() })
  );
  assert.throws(() => recoverStaleLock(lockPath, 'run_original'), /replaced by another runId/);

  // 7. Same-host dead PID -> stale, recoverStaleLock removes safely
  const rec = recoverStaleLock(lockPath, 'run_replaced');
  assert.equal(rec.recovered, true);
  assert.equal(fs.existsSync(lockPath), false);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Failure journal crash consistency: durable append, corrupt trailing vs corrupt middle fail-closed, and multiple failures', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-journal-test-'));
  const journalPath = path.join(tmpDir, 'cp.json.failures.ndjson');

  // 1. Durable append of multiple failures
  appendFailureDurable(journalPath, { uid: 'u1', error: 'tx_conflict', at: '2026-12-30T00:00:00.000Z' });
  appendFailureDurable(journalPath, { uid: 'u2', error: 'timeout', at: '2026-12-30T00:01:00.000Z' });
  assert.deepEqual(readPendingFailureUids(journalPath), ['u1', 'u2']);

  // 2. Partial/corrupt trailing line -> preserves all valid earlier records without crashing
  const trailingJournal = path.join(tmpDir, 'trailing.ndjson');
  fs.writeFileSync(
    trailingJournal,
    JSON.stringify({ uid: 'u_valid_1', error: 'e1', at: '2026-12-30T00:00:00.000Z' }) + '\n{"uid":"partial_cut'
  );
  assert.deepEqual(readPendingFailureUids(trailingJournal), ['u_valid_1']);

  // 3. Corrupt middle journal line -> FAILS CLOSED (never silently hides a failed UID)
  const middleJournal = path.join(tmpDir, 'middle.ndjson');
  fs.writeFileSync(
    middleJournal,
    [
      JSON.stringify({ uid: 'u1', error: 'e1', at: '2026-12-30T00:00:00.000Z' }),
      '{CORRUPT_MIDDLE_LINE',
      JSON.stringify({ uid: 'u2', error: 'e2', at: '2026-12-30T00:01:00.000Z' }),
    ].join('\n') + '\n'
  );
  assert.throws(() => readPendingFailureUids(middleJournal), /Corrupt middle failure journal record/);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Firestore type fidelity (Timestamp, GeoPoint, DocumentReference, Date, Bytes, nested, null) & malformed type marker rejection', () => {
  const ts = new Timestamp(1798650000, 123000000);
  const geo = new GeoPoint(23.8103, 90.4125);
  const fakeDocRef = { path: 'users/u1/gamification/state', firestore: {} };
  const sample = {
    createdAt: ts,
    location: geo,
    ref: fakeDocRef,
    nested: {
      date: new Date('2026-12-30T00:00:00.000Z'),
      bytes: Buffer.from('abc'),
      arr: [1, 'x', null, { innerGeo: geo }],
    },
    optionalMissing: undefined,
  };
  const serialized = JSON.parse(JSON.stringify(serializeFirestoreValue(sample)));
  const roundTripped = deserializeFirestoreValue(serialized) as any;
  assert.ok(roundTripped.createdAt instanceof Timestamp);
  assert.equal(roundTripped.createdAt.seconds, 1798650000);
  assert.ok(roundTripped.location instanceof GeoPoint);
  assert.equal(roundTripped.location.latitude, 23.8103);
  assert.equal(roundTripped.ref.__ffType, 'DocumentReference');
  assert.equal(roundTripped.ref.path, 'users/u1/gamification/state');
  assert.ok(roundTripped.nested.date instanceof Date);
  assert.ok(Buffer.isBuffer(roundTripped.nested.bytes));
  assert.ok(roundTripped.nested.arr[3].innerGeo instanceof GeoPoint);
  assert.equal(Object.prototype.hasOwnProperty.call(roundTripped, 'optionalMissing'), false);

  // Reject malformed / unsupported __ffType markers
  assert.throws(
    () => deserializeFirestoreValue({ __ffType: 'UnknownType', value: 1 }),
    /Malformed or unsupported Firestore type marker/
  );
  assert.throws(
    () => deserializeFirestoreValue({ __ffType: 'GeoPoint', latitude: 999, longitude: 0 }),
    /Malformed or unsupported Firestore type marker/
  );
});

test('Streaming NDJSON v3 scalability benchmark: 2,500 / 10,000 / 50,000 / 100,000 docs', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-backup-scale-'));

  for (const count of [2500, 10000, 50000, 100000]) {
    const file = path.join(tmpDir, `scale_${count}.ndjson`);
    const fd = fs.openSync(file, 'w');
    const hasher = createHash('sha256');
    fs.writeSync(
      fd,
      JSON.stringify({
        type: 'header',
        schemaVersion: 3,
        projectId: 'test-proj',
        migrationVersion: 'v2_scale',
        createdAt: new Date().toISOString(),
      }) + '\n'
    );
    for (let i = 0; i < count; i++) {
      const line = JSON.stringify({
        type: 'doc',
        path: `users/u_${i}/gamification/state`,
        data: { profile: { totalXP: i * 10, level: (i % 50) + 1 }, tags: ['a', 'b'] },
      });
      hasher.update(line + '\n');
      fs.writeSync(fd, line + '\n');
    }
    const digest = hasher.digest('hex');
    fs.writeSync(fd, JSON.stringify({ type: 'footer', userCount: count, recordCount: count, sha256: digest }) + '\n');
    fs.closeSync(fd);

    const memBefore = process.memoryUsage();
    let peakHeapBytes = memBefore.heapUsed;
    let peakRssBytes = memBefore.rss;
    const sampler = setInterval(() => {
      const m = process.memoryUsage();
      if (m.heapUsed > peakHeapBytes) peakHeapBytes = m.heapUsed;
      if (m.rss > peakRssBytes) peakRssBytes = m.rss;
    }, 5);
    let manifest: Awaited<ReturnType<typeof verifyBackupIntegrity>>;
    try {
      manifest = await verifyBackupIntegrity(file, 'test-proj');
    } finally {
      clearInterval(sampler);
    }
    const memAfter = process.memoryUsage();
    if (memAfter.heapUsed > peakHeapBytes) peakHeapBytes = memAfter.heapUsed;
    if (memAfter.rss > peakRssBytes) peakRssBytes = memAfter.rss;

    const fileSizeMb = fs.statSync(file).size / (1024 * 1024);
    const peakHeapMb = peakHeapBytes / (1024 * 1024);
    const peakRssMb = peakRssBytes / (1024 * 1024);
    const rssDeltaMb = (peakRssBytes - memBefore.rss) / (1024 * 1024);
    assert.equal(manifest.recordCount, count);
    assert.equal(peakRssMb < 512, true, `Peak RSS ${peakRssMb.toFixed(2)} MB exceeded 512 MB bound`);
    console.log(
      `[Benchmark ${count} docs] size=${fileSizeMb.toFixed(2)} MB | peakHeap=${peakHeapMb.toFixed(2)} MB | peakRss=${peakRssMb.toFixed(2)} MB | rssPeakDelta=${rssDeltaMb.toFixed(2)} MB`
    );
    fs.unlinkSync(file);
  }

  // Atomic rename + parent directory fsync durability check
  const renameTmp = path.join(tmpDir, 'durable.tmp');
  const renameDst = path.join(tmpDir, 'durable.json');
  fs.writeFileSync(renameTmp, '{"ok":true}\n', 'utf8');
  atomicRenameWithDirSync(renameTmp, renameDst);
  assert.equal(fs.existsSync(renameTmp), false);
  assert.equal(fs.readFileSync(renameDst, 'utf8'), '{"ok":true}\n');

  // Production guard check
  const savedEmu = process.env.FIRESTORE_EMULATOR_HOST;
  delete process.env.FIRESTORE_EMULATOR_HOST;
  try {
    assert.throws(() => assertExpectedProject('', 'test-proj'), /Missing required --project/);
    assert.throws(
      () => assertExecutionAuthorization(['--confirm-reset=YES']),
      /Production execution blocked/
    );
  } finally {
    if (savedEmu) process.env.FIRESTORE_EMULATOR_HOST = savedEmu;
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
