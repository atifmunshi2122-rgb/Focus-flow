import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  applyDriveRestoreStrategy,
  buildVerifiedBackupEnvelope,
} from '../src/features/personal-memory/gatekeeper/driveMemoryBackupService.ts';
import type { PersonalMemoryStore } from '../src/features/personal-memory/types/personalMemory.ts';
import { computeExercisePrMap, computeExerciseScore } from '../src/lib/fitnessEngine.ts';

function emptyStore(overrides: Partial<PersonalMemoryStore> = {}): PersonalMemoryStore {
  return {
    schemaVersion: 1,
    memories: [],
    inbox: [],
    lessons: [],
    relationships: [],
    timeline: [],
    customCategories: [],
    deletedIds: [],
    settings: {
      automaticMemoryEnabled: true,
      personalMemoryReminders: true,
      googleDriveBackupEnabled: false,
      driveSyncIntervalMs: 300_000,
    },
    updatedAt: '2026-12-31T00:00:00.000Z',
    ...overrides,
  } as PersonalMemoryStore;
}

test('applyDriveRestoreStrategy replace_with_remote rejects mismatched ownerUid envelope', async () => {
  const envelopeA = await buildVerifiedBackupEnvelope({
    ownerUid: 'uid_account_a',
    backupVersion: 1,
    memories: [
      {
        id: 'mem_a1',
        ownerUid: 'uid_account_a',
        title: 'Account A secret',
        content: 'Do not leak to B',
        category: 'Important Information',
        tags: [],
        importance: 'normal',
        status: 'active',
        source: 'manual',
        version: 1,
        createdAt: '2026-12-30T00:00:00.000Z',
        updatedAt: '2026-12-30T00:00:00.000Z',
      },
    ],
    lessons: [
      {
        id: 'les_a1',
        ownerUid: 'uid_account_a',
        title: 'A Lesson',
        whatHappened: 'x',
        whatIShouldRemember: 'y',
        createdAt: '2026-12-30T00:00:00.000Z',
      },
    ],
    inbox: [
      {
        id: 'inb_a1',
        ownerUid: 'uid_account_a',
        title: 'A Inbox',
        content: 'z',
        createdAt: '2026-12-30T00:00:00.000Z',
      },
    ],
    deletedIds: [],
    storeUpdatedAt: '2026-12-30T00:00:00.000Z',
  });

  await assert.rejects(
    () =>
      applyDriveRestoreStrategy({
        currentStore: emptyStore(),
        authenticatedUid: 'uid_account_b',
        remoteEnvelope: envelopeA,
        strategy: 'replace_with_remote',
      }),
    /owner|account|uid|mismatch|different/i
  );
});

test('applyDriveRestoreStrategy replace_with_remote strips foreign-owned lessons and inbox items', async () => {
  const mixedEnvelope = await buildVerifiedBackupEnvelope({
    ownerUid: 'uid_account_b',
    backupVersion: 2,
    memories: [
      {
        id: 'mem_b1',
        ownerUid: 'uid_account_b',
        title: 'B memory',
        content: 'Belongs to B',
        category: 'Important Information',
        tags: [],
        importance: 'normal',
        status: 'active',
        source: 'manual',
        version: 1,
        createdAt: '2026-12-30T00:00:00.000Z',
        updatedAt: '2026-12-30T00:00:00.000Z',
      },
    ],
    lessons: [
      {
        id: 'les_b1',
        ownerUid: 'uid_account_b',
        title: 'B lesson',
        whatHappened: 'ok',
        whatIShouldRemember: 'keep',
        createdAt: '2026-12-30T00:00:00.000Z',
      },
      {
        id: 'les_foreign',
        ownerUid: 'uid_account_a',
        title: 'Foreign lesson',
        whatHappened: 'bad',
        whatIShouldRemember: 'reject',
        createdAt: '2026-12-30T00:00:00.000Z',
      },
    ],
    inbox: [
      {
        id: 'inb_b1',
        ownerUid: 'uid_account_b',
        title: 'B inbox',
        content: 'keep',
        createdAt: '2026-12-30T00:00:00.000Z',
      },
      {
        id: 'inb_foreign',
        ownerUid: 'uid_account_a',
        title: 'Foreign inbox',
        content: 'reject',
        createdAt: '2026-12-30T00:00:00.000Z',
      },
    ],
    deletedIds: [],
    storeUpdatedAt: '2026-12-30T00:00:00.000Z',
  });

  const report = await applyDriveRestoreStrategy({
    currentStore: emptyStore(),
    authenticatedUid: 'uid_account_b',
    remoteEnvelope: mixedEnvelope,
    strategy: 'replace_with_remote',
  });

  assert.equal(report.mergedStore.memories.length, 1);
  assert.deepEqual(
    report.mergedStore.lessons.map((l) => l.id),
    ['les_b1']
  );
  assert.deepEqual(
    report.mergedStore.inbox.map((i) => i.id),
    ['inb_b1']
  );
  assert.equal(report.invalidRejected, 2);
});

test('computeExercisePrMap tracks holdSeconds PRs without regressing rep-based PRs', () => {
  assert.equal(computeExerciseScore({ weightKg: 0, reps: 0, holdSeconds: 75 }), 75);
  assert.equal(computeExerciseScore({ weightKg: 0, reps: 20, holdSeconds: 75 }), 20);
  assert.equal(computeExerciseScore({ weightKg: 60, reps: 8 }), 76);

  const prs = computeExercisePrMap([
    {
      id: 'w1',
      date: '2026-12-28',
      title: 'Core Hold',
      category: 'home',
      durationMinutes: 20,
      exercises: [
        { id: 'e1', name: 'Plank Hold', sets: 3, reps: 0, weightKg: 0, holdSeconds: 45 },
        { id: 'e2', name: 'Push-Ups', sets: 3, reps: 15, weightKg: 0 },
      ],
      prsBroken: [],
      createdAt: '2026-12-28T08:00:00.000Z',
    },
    {
      id: 'w2',
      date: '2026-12-30',
      title: 'Core Hold PR',
      category: 'home',
      durationMinutes: 25,
      exercises: [
        { id: 'e3', name: 'Plank Hold', sets: 3, reps: 0, weightKg: 0, holdSeconds: 90 },
        { id: 'e4', name: 'Push-Ups', sets: 3, reps: 12, weightKg: 0 },
      ],
      prsBroken: [],
      createdAt: '2026-12-30T08:00:00.000Z',
    },
  ]);

  assert.equal(prs['plank hold'].bestHoldSeconds, 90);
  assert.equal(prs['plank hold'].bestReps, 0);
  assert.equal(prs['plank hold'].bestWeightKg, 0);
  assert.equal(prs['plank hold'].bestScore, 90);
  assert.equal(prs['push-ups'].bestReps, 15);
  assert.equal(prs['push-ups'].bestHoldSeconds, undefined);
});

test('MemorySyncCenter and PersonalMemoryOSView enforce async UID isolation and restore confirmation', () => {
  const root = process.cwd();
  const syncSrc = fs.readFileSync(
    path.join(root, 'src/features/personal-memory/components/MemorySyncCenter.tsx'),
    'utf8'
  );
  const osViewSrc = fs.readFileSync(
    path.join(root, 'src/features/personal-memory/components/PersonalMemoryOSView.tsx'),
    'utf8'
  );

  // MemorySyncCenter async UID/generation guards
  assert.match(syncSrc, /activeUidRef/);
  assert.match(syncSrc, /uidGenRef/);
  assert.match(syncSrc, /isStale\(/);
  assert.match(syncSrc, /pendingRestore\.envelope\.ownerUid !== uid/);
  assert.match(syncSrc, /uidGenRef\.current \+= 1/);
  assert.match(syncSrc, /inFlightRef\.current = false/);
  assert.match(syncSrc, /setDriveToken\(null\)/);
  assert.match(syncSrc, /setPendingRestore\(null\)/);
  assert.match(syncSrc, /setUsage\(loadMemorySparkUsage\(uid\)\)/);
  assert.match(syncSrc, /setAuditLog\(loadGatekeeperAuditLog\(uid\)\)/);

  // PersonalMemoryOSView persistence & duplicate-restore guards
  assert.match(osViewSrc, /activeUidRef\.current !== requestUid/);
  assert.match(osViewSrc, /const saved = await persist\(res\.store\);/);
  assert.match(osViewSrc, /if \(!saved\) return;/);
  assert.match(osViewSrc, /isRestoring/);
  assert.match(osViewSrc, /disabled=\{isRestoring\}/);
});
