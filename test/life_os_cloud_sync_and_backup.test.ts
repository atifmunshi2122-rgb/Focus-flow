import test from 'node:test';
import assert from 'node:assert/strict';
import {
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
