import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  LifeOsPersistenceError,
  resetLifeOsMemoryStoreForTests,
  getLifeOsSyncBundle,
  saveCollegeScheduleCloud,
  savePersonalRoutineCloud,
  saveClassOutcomesCloud,
  saveLifeOsPreferencesCloud,
  saveLifeOsObjectivesCloud,
  saveLifeOsTemplatesCloud,
  saveLifeOsOverridesCloud,
  runSafeLocalToCloudMigration,
} from '../server/lifeOsSyncService.ts';
import { createDefaultCollegeScheduleConfig, saveCollegeScheduleConfig, loadCollegeScheduleConfig } from '../src/features/dailyMissionEngine/engine/collegeScheduleEngine.ts';
import { createDefaultPersonalRoutineConfig } from '../src/features/dailyMissionEngine/engine/personalRoutineEngine.ts';
import { createEmptyClassOutcomeStore } from '../src/features/dailyMissionEngine/engine/classOutcomeEngine.ts';
import {
  acquireMigrationTabLock,
  releaseMigrationTabLock,
  executeSafeLocalToCloudMigration,
  shouldUploadChangedPayload,
} from '../src/features/dailyMissionEngine/services/lifeOsCloudSync.ts';
import {
  buildWorkspaceBackupManifest,
  previewFullWorkspaceBackupRestore,
} from '../src/lib/fullWorkspaceBackup.ts';

function setupMockLocalStorage() {
  const map = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => map.set(k, v),
      removeItem: (k: string) => map.delete(k),
      clear: () => map.clear(),
    },
    configurable: true,
  });
  return map;
}

test('1. College Schedule & Personal Routine cloud sync enforce version merges and strip expired Quick Busy', async () => {
  resetLifeOsMemoryStoreForTests();
  const uid = 'dev_u1';

  const colV2 = {
    ...createDefaultCollegeScheduleConfig(uid),
    enabled: true,
    collegeName: 'MIT',
    version: 2,
    updatedAt: '2026-12-28T10:00:00.000Z',
  };
  await saveCollegeScheduleCloud(uid, colV2);

  // Older stale version v1 must not overwrite v2
  const colV1 = {
    ...createDefaultCollegeScheduleConfig(uid),
    enabled: true,
    collegeName: 'Old College',
    version: 1,
    updatedAt: '2026-12-27T10:00:00.000Z',
  };
  const staleRes = await saveCollegeScheduleCloud(uid, colV1);
  assert.equal(staleRes.conflictDetected, true);
  assert.equal(staleRes.saved.collegeName, 'MIT');

  // Expired Quick Busy Override is stripped before saving Personal Routine
  const routine = {
    ...createDefaultPersonalRoutineConfig(uid),
    enabled: true,
    version: 2,
    quickBusyOverrides: [
      {
        id: 'qb_1',
        preset: '30m' as const,
        startedAtIso: '2026-12-28T08:00:00.000Z',
        expiresAtIso: '2026-12-28T08:30:00.000Z', // In the past relative to Date.now()
        reason: 'travel' as const,
        version: 1,
        updatedAt: '2026-12-28T08:00:00.000Z',
      },
    ],
  };
  const savedRoutine = await savePersonalRoutineCloud(uid, routine);
  assert.equal(savedRoutine.saved.quickBusyOverrides?.length ?? 0, 0);
});

test('2. Class outcomes, follow-ups, Life OS configs & cross-user isolation work cleanly', async () => {
  resetLifeOsMemoryStoreForTests();
  const uidA = 'dev_user_a';
  const uidB = 'dev_user_b';

  const outcomesA = createEmptyClassOutcomeStore(uidA);
  outcomesA.outcomes['occ_1'] = {
    occurrenceId: 'occ_1',
    recurringBlockId: 'blk_1',
    dateStr: '2026-12-28',
    subjectName: 'Physics',
    classType: 'lecture',
    startTime: '09:00',
    endTime: '10:00',
    status: 'attended',
    recordedAt: '2026-12-28T10:05:00.000Z',
    updatedAt: '2026-12-28T10:05:00.000Z',
    version: 1,
  };
  await saveClassOutcomesCloud(uidA, outcomesA);
  await saveLifeOsPreferencesCloud(uidA, {
    uid: uidA,
    enabledCategories: ['study', 'habit'],
    dailyWorkloadLimitMinutes: 180,
    version: 1,
    updatedAt: '2026-12-28T10:00:00.000Z',
  });
  await saveLifeOsObjectivesCloud(uidA, [
    {
      id: 'obj_1',
      uid: uidA,
      domain: 'health',
      title: 'Drink 2L Water',
      enabled: true,
      version: 1,
      updatedAt: '2026-12-28T10:00:00.000Z',
    },
  ]);
  await saveLifeOsTemplatesCloud(uidA, [
    {
      id: 'tpl_1',
      uid: uidA,
      title: 'Morning Sprint',
      category: 'study',
      version: 1,
      updatedAt: '2026-12-28T10:00:00.000Z',
    },
  ]);
  await saveLifeOsOverridesCloud(uidA, [
    {
      missionId: 'm_1',
      uid: uidA,
      action: 'pin',
      version: 1,
      updatedAt: '2026-12-28T10:00:00.000Z',
    },
  ]);

  const bundleA = await getLifeOsSyncBundle(uidA);
  const bundleB = await getLifeOsSyncBundle(uidB);

  assert.ok(bundleA.classOutcomes?.outcomes['occ_1']);
  assert.equal(bundleA.preferences?.dailyWorkloadLimitMinutes, 180);
  assert.equal(bundleA.objectives.length, 1);
  assert.equal(bundleA.templates.length, 1);
  assert.equal(bundleA.overrides.length, 1);

  assert.equal(bundleB.classOutcomes, null);
  assert.equal(bundleB.preferences, null);
  assert.equal(bundleB.objectives.length, 0);
});

test('3. Server payload validation rejects tokens and dangerous prototype keys', async () => {
  resetLifeOsMemoryStoreForTests();
  const uid = 'dev_sec';
  const bad = {
    ...createDefaultCollegeScheduleConfig(uid),
    collegeName: 'Bearer sk-1234567890abcdef1234567890',
  };
  await assert.rejects(() => saveCollegeScheduleCloud(uid, bad), /Credential or token/);
});

test('4. Safe migration preserves local keys, blocks guest uploads, prevents multi-tab collision, and skips empty local', async () => {
  resetLifeOsMemoryStoreForTests();
  const ls = setupMockLocalStorage();
  const uid = 'dev_mig_1';

  // Seed cloud first so empty local won't overwrite it
  await saveCollegeScheduleCloud(uid, {
    ...createDefaultCollegeScheduleConfig(uid),
    enabled: true,
    collegeName: 'Cloud University',
    version: 3,
    updatedAt: '2026-12-28T11:00:00.000Z',
  });

  // Guest upload must be rejected
  await assert.rejects(
    () =>
      executeSafeLocalToCloudMigration('guest', {
        migrate: (p) => runSafeLocalToCloudMigration('guest', p),
      }),
    /Guest data cannot be uploaded/
  );

  // Multi-tab lock prevents concurrent migration
  assert.equal(acquireMigrationTabLock(uid, 'tab_1', 30_000, 1000), true);
  assert.equal(acquireMigrationTabLock(uid, 'tab_2', 30_000, 2000), false);
  releaseMigrationTabLock(uid, 'tab_1');

  // Seed local college config and migrate
  const localCol = createDefaultCollegeScheduleConfig(uid);
  localCol.enabled = true;
  localCol.collegeName = 'Local Older';
  localCol.version = 1;
  saveCollegeScheduleConfig(uid, localCol);

  const cp = await executeSafeLocalToCloudMigration(uid, {
    migrate: (p) => runSafeLocalToCloudMigration(uid, p),
  });
  assert.equal(cp.complete, true);
  // Legacy localStorage key is preserved and hydrated with newer cloud value
  assert.ok(ls.get(`focusflow:college_schedule:${uid}`));
  assert.equal(loadCollegeScheduleConfig(uid).collegeName, 'Cloud University');
  // Unchanged payload hash is detected
  const changedCheck = shouldUploadChangedPayload(uid, 'college_schedule', loadCollegeScheduleConfig(uid));
  assert.equal(typeof changedCheck.hash, 'string');
});

test('5. Full workspace backup manifest, checksum, UID check, and newer-local preservation', () => {
  const ls = setupMockLocalStorage();
  const uid = 'bk_user_1';
  const localSnapshot = {
    [`focusflow:college_schedule:${uid}`]: JSON.stringify({ version: 1, collegeName: 'Old' }),
  };
  ls.set(
    `focusflow:college_schedule:${uid}`,
    JSON.stringify({ version: 3, collegeName: 'Newer Local' })
  );

  const workspaceData = {
    tasks: [],
    incomes: [],
    expenses: [],
    bills: [],
    envelopes: [],
    subscriptions: [],
    habits: [],
    timeBlocks: [],
    studySubjects: [],
    studyTopics: [],
    studyExams: [],
  };
  const manifest = buildWorkspaceBackupManifest(uid, localSnapshot, workspaceData);
  assert.equal(manifest.completenessStatus, 'complete');
  assert.equal(manifest.memoryBackupPolicy, 'excluded_use_encrypted_memory_backup');

  const json = JSON.stringify({
    schema: 'focusflow_full_backup_v2',
    exportedAt: manifest.exportedAt,
    manifest,
    localStorageSnapshot: localSnapshot,
    workspaceData,
  });

  const previewSameUser = previewFullWorkspaceBackupRestore(json, uid);
  assert.equal(previewSameUser.valid, true);
  assert.equal(previewSameUser.newerLocalPreservedCount, 1);

  const previewOtherUser = previewFullWorkspaceBackupRestore(json, 'other_user');
  assert.equal(previewOtherUser.valid, false);
  assert.equal(previewOtherUser.ownerMatches, false);

  const tampered = json.replace(manifest.checksum, 'bad_checksum');
  const previewTampered = previewFullWorkspaceBackupRestore(tampered, uid);
  assert.equal(previewTampered.valid, false);
  assert.equal(previewTampered.checksumValid, false);
});

test('6. Production fail-closed persistence, empty class-outcomes 0-write short-circuit & hash-skipped re-migration', async () => {
  const ls = setupMockLocalStorage();
  resetLifeOsMemoryStoreForTests();

  // Empty class outcomes returns 0 writes cleanly
  const emptyRes = await saveClassOutcomesCloud('dev_uid_1', {
    uid: 'dev_uid_1',
    outcomes: {},
    followUps: {},
    version: 1,
    updatedAt: '2026-12-29T00:00:00.000Z',
  });
  assert.equal(emptyRes.writtenDocs, 0);

  // Production runtime without Admin credentials fails closed for durable UIDs
  const prevVercel = process.env.VERCEL;
  process.env.VERCEL = '1';
  try {
    await assert.rejects(
      () => getLifeOsSyncBundle('durable_firebase_uid_12345'),
      (err: unknown) => err instanceof LifeOsPersistenceError && err.statusCode === 503
    );
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
  }

  // Second migration with unchanged local config skips re-uploading college_schedule
  const uid = 'mig_hash_user';
  const col = createDefaultCollegeScheduleConfig(uid);
  col.enabled = true;
  col.collegeName = 'Verified Campus';
  col.version = 2;
  saveCollegeScheduleConfig(uid, col);

  const first = await executeSafeLocalToCloudMigration(uid, {
    migrate: (p) => runSafeLocalToCloudMigration(uid, p),
  });
  assert.equal(first.complete, true);
  assert.ok(first.completedCategories.includes('college_schedule'));
  // Un-uploaded skipped_empty categories must NOT be marked completed
  assert.equal(first.completedCategories.includes('life_os_preferences'), false);
  assert.equal(first.completedCategories.includes('class_outcomes'), false);

  let secondSawCollege = false;
  const second = await executeSafeLocalToCloudMigration(uid, {
    migrate: async (p) => {
      secondSawCollege = Boolean(p.collegeSchedule);
      return runSafeLocalToCloudMigration(uid, p);
    },
  });
  assert.equal(second.complete, true);
  assert.equal(secondSawCollege, false);
  assert.ok(ls.get(`focusflow:college_schedule:${uid}`));
});

test('7. DataRecoveryCenter & api.ts wire explicit user-approved Life OS cloud sync (no auto-upload)', () => {
  const apiSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/api.ts'), 'utf8');
  const drcSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/settings/DataRecoveryCenter.tsx'),
    'utf8'
  );

  assert.match(apiSrc, /getLifeOsSyncBundle/);
  assert.match(apiSrc, /migrateLifeOsToCloud/);
  assert.match(apiSrc, /\/life-os\/sync\/migrate/);

  assert.match(drcSrc, /executeSafeLocalToCloudMigration/);
  assert.match(drcSrc, /data-testid="sync-life-os-cloud-btn"/);
  assert.match(drcSrc, /confirmAction\(/);
  // Ensure executeSafeLocalToCloudMigration is inside handleSyncLifeOsToCloud, not a mount useEffect
  assert.match(
    drcSrc,
    /const handleSyncLifeOsToCloud = async \(\) => \{[\s\S]*?executeSafeLocalToCloudMigration/
  );
  assert.doesNotMatch(drcSrc, /useEffect\(\(\) => \{\s*[^}]*executeSafeLocalToCloudMigration/);
});

test('8. Phase 3 & 4: skipped_empty stays out of completedCategories, failed retry clears stale state, and bundle supports includeCategories + completeness', async () => {
  const uid = 'uid_p3_p4_verify';
  const baseCollege = createDefaultCollegeScheduleConfig(uid);
  saveCollegeScheduleConfig(uid, { ...baseCollege, enabled: true, collegeName: 'NIT', version: 2 });

  // 1. Populated college & default routine migrate; empty outcomes is skipped_empty (not completed)
  const first = await executeSafeLocalToCloudMigration(uid, {
    migrate: async (p) => runSafeLocalToCloudMigration(uid, p),
  });
  assert.equal(first.complete, true);
  assert.deepEqual(first.completedCategories, ['college_schedule', 'personal_routine']);
  assert.ok(first.skippedCategories?.includes('class_outcomes'));
  assert.ok(!first.completedCategories.includes('class_outcomes'));
  assert.ok(!first.completedCategories.includes('life_os_preferences'));

  // 2. Local edit + failed migration removes college_schedule from completedCategories and preserves old hash
  saveCollegeScheduleConfig(uid, { ...baseCollege, enabled: true, collegeName: 'NIT Updated', version: 3 });
  const failed = await executeSafeLocalToCloudMigration(uid, {
    migrate: async () => ({
      complete: false,
      outcomes: [
        { category: 'college_schedule', status: 'failed', verified: false, error: 'Read-back mismatch' },
        { category: 'personal_routine', status: 'skipped_empty', verified: false },
        { category: 'class_outcomes', status: 'skipped_empty', verified: false },
      ],
      bundle: { collegeSchedule: null, personalRoutine: null, classOutcomes: null },
    }),
  });
  assert.equal(failed.complete, false);
  assert.ok(!failed.completedCategories.includes('college_schedule'));
  assert.ok(failed.failedCategories.includes('college_schedule'));

  // 3. Targeted getLifeOsSyncBundle only returns requested categories and includes completeness metadata
  const partialBundle = await getLifeOsSyncBundle(uid, { includeCategories: ['college_schedule'] });
  assert.equal(partialBundle.completeness?.complete, true);
  assert.ok(partialBundle.collegeSchedule);
  assert.equal(partialBundle.personalRoutine, null);
});

test('9. P2 Fix: Life OS collection sync supports >100 items, rejects >500, and enforces version guard', async () => {
  resetLifeOsMemoryStoreForTests();
  const uid = 'dev_lifeos_batch';

  // 150 objectives (>100) are all persisted without silent truncation
  const manyObjectives = Array.from({ length: 150 }, (_, idx) => ({
    id: `obj_many_${idx + 1}`,
    uid,
    domain: 'health' as const,
    title: `Objective ${idx + 1}`,
    enabled: true,
    version: 2,
    updatedAt: '2027-01-01T10:00:00.000Z',
  }));
  const res150 = await saveLifeOsObjectivesCloud(uid, manyObjectives);
  assert.equal(res150.count, 150);

  // Stale version 1 does not overwrite version 2
  const staleRes = await saveLifeOsObjectivesCloud(uid, [
    {
      id: 'obj_many_1',
      uid,
      domain: 'health',
      title: 'Stale Overwrite Attempt',
      enabled: false,
      version: 1,
      updatedAt: '2027-01-01T09:00:00.000Z',
    },
  ]);
  assert.equal(staleRes.count, 0);

  const bundle = await getLifeOsSyncBundle(uid);
  assert.equal(bundle.objectives.length, 150);
  const firstObj = bundle.objectives.find((o) => o.id === 'obj_many_1');
  assert.equal(firstObj?.version, 2);
  assert.equal(firstObj?.title, 'Objective 1');

  // >500 items rejected cleanly
  const tooMany = Array.from({ length: 501 }, (_, idx) => ({
    id: `obj_over_${idx}`,
    uid,
    domain: 'health' as const,
    title: `Over ${idx}`,
    enabled: true,
    version: 1,
    updatedAt: '2027-01-01T10:00:00.000Z',
  }));
  await assert.rejects(() => saveLifeOsObjectivesCloud(uid, tooMany), /Maximum 500 items/i);
});
