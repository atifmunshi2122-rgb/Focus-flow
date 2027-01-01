import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkspaceBackupManifest,
  previewFullWorkspaceBackupRestore,
  restoreFullWorkspaceBackupJson,
} from '../src/lib/fullWorkspaceBackup.ts';
import { evaluateActivityStampUnlocks, createEmptyPassport } from '../src/lib/fitnessPassportEngine.ts';
import { dbService } from '../server/db.ts';
import type { PassportActivityEntry } from '../src/types/fitnessPassport.ts';

test('P1 Fix 1 & 2: Full Workspace Backup manifest, checksum, owner UID, and completeness validation', async () => {
  const workspaceData = {
    tasks: [{ id: 't1', title: 'Task 1' }],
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
  const localSnap = { ff_important_tasks_v1: '{"version":1}' };
  const manifest = buildWorkspaceBackupManifest('uid_owner_1', localSnap, workspaceData, []);
  assert.equal(manifest.completenessStatus, 'complete');

  const validJson = JSON.stringify({
    schema: 'focusflow_full_backup_v2',
    exportedAt: manifest.exportedAt,
    manifest,
    localStorageSnapshot: localSnap,
    workspaceData,
  });

  // Matching UID + intact checksum -> valid
  const okPreview = previewFullWorkspaceBackupRestore(validJson, 'uid_owner_1');
  assert.equal(okPreview.valid, true);
  assert.equal(okPreview.checksumValid, true);
  assert.equal(okPreview.ownerMatches, true);

  // Wrong owner UID -> rejected
  await assert.rejects(
    () => restoreFullWorkspaceBackupJson(validJson, { currentUid: 'uid_other' }),
    /owner UID does not match/i
  );

  // Tampered checksum -> rejected
  const tamperedJson = validJson.replace('Task 1', 'Tampered Task');
  await assert.rejects(
    () => restoreFullWorkspaceBackupJson(tamperedJson, { currentUid: 'uid_owner_1' }),
    /Checksum mismatch/i
  );

  // Missing manifest -> rejected
  const noManifestJson = JSON.stringify({
    schema: 'focusflow_full_backup_v2',
    exportedAt: manifest.exportedAt,
    localStorageSnapshot: localSnap,
    workspaceData,
  });
  await assert.rejects(
    () => restoreFullWorkspaceBackupJson(noManifestJson, { currentUid: 'uid_owner_1' }),
    /missing a verification manifest/i
  );

  // Incomplete manifest -> rejected both on client and server dbService
  const incompleteManifest = buildWorkspaceBackupManifest('uid_owner_1', localSnap, workspaceData, ['tasks']);
  assert.equal(incompleteManifest.completenessStatus, 'incomplete');
  const incompleteJson = JSON.stringify({
    schema: 'focusflow_full_backup_v2',
    exportedAt: incompleteManifest.exportedAt,
    manifest: incompleteManifest,
    localStorageSnapshot: localSnap,
    workspaceData,
  });
  await assert.rejects(
    () => restoreFullWorkspaceBackupJson(incompleteJson, { currentUid: 'uid_owner_1' }),
    /incomplete backup/i
  );

  const dbRes = dbService.restoreUserData('uid_owner_1', { manifest: incompleteManifest, tasks: [] });
  assert.equal(dbRes.success, false);
});

test('P2 Fix 3: Fitness Passport stamp unlockedAt uses exact Nth chronological threshold activity, not newest activity', () => {
  const collection = createEmptyPassport('u_passport_test');
  // Create 8 walking sessions (5th is 2027-01-05, 8th is 2027-01-08)
  const activities: PassportActivityEntry[] = [];
  for (let day = 1; day <= 8; day++) {
    activities.push({
      id: `walk_${day}`,
      title: `Morning Walk ${day}`,
      dateKey: `2027-01-0${day}`,
      category: 'walking',
      sportId: 'walking',
      source: 'sports_session',
      recordedAt: `2027-01-0${day}T08:00:00.000Z`,
    });
  }

  const res = evaluateActivityStampUnlocks(collection, activities, 0);
  // st_walk_5 (Walking Explorer) has targetCount = 5 for sportId 'walking'
  const walkingExplorer = res.collection.unlockedStamps['st_walk_5'];
  assert.ok(walkingExplorer, 'Walking Explorer stamp should unlock at 5+ sessions');
  assert.equal(
    walkingExplorer.unlockedAt,
    '2027-01-05T08:00:00.000Z',
    'Must record the 5th chronological session timestamp, not the 8th newest session'
  );
  assert.equal(walkingExplorer.sourceActivityId, 'walk_5');
});

test('P1 Fix: fullWorkspaceBackup checksum covers fullApiBackup and rejects tampered fullApiBackup', () => {
  const workspaceData = {
    tasks: [],
    incomes: [],
    expenses: [],
    incomeTransactions: [],
    expenseTransactions: [],
    bills: [],
    envelopes: [],
    subscriptions: [],
    habits: [],
    timeBlocks: [],
    studySubjects: [],
    studyTopics: [],
    studyExams: [],
  };
  const fullApiBackup = { tasks: [{ id: 't1', title: 'Legit Task' }] };
  const manifest = buildWorkspaceBackupManifest(
    'uid_owner_api',
    { ff_theme: 'dark' },
    workspaceData,
    [],
    '2027-01-01T00:00:00.000Z',
    fullApiBackup
  );
  const validPayload = JSON.stringify({
    schema: 'focusflow_full_backup_v2',
    exportedAt: '2027-01-01T00:00:00.000Z',
    manifest,
    localStorageSnapshot: { ff_theme: 'dark' },
    fullApiBackup,
    workspaceData,
  });
  const validPreview = previewFullWorkspaceBackupRestore(validPayload, 'uid_owner_api');
  assert.equal(validPreview.checksumValid, true);
  assert.equal(validPreview.ownerMatches, true);

  const tamperedPayload = JSON.stringify({
    schema: 'focusflow_full_backup_v2',
    exportedAt: '2027-01-01T00:00:00.000Z',
    manifest,
    localStorageSnapshot: { ff_theme: 'dark' },
    fullApiBackup: { tasks: [{ id: 't1', title: 'Tampered Task' }] },
    workspaceData,
  });
  const tamperedPreview = previewFullWorkspaceBackupRestore(tamperedPayload, 'uid_owner_api');
  assert.equal(tamperedPreview.checksumValid, false);
});
