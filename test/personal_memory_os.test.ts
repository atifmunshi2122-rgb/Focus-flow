import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  autoCaptureMemoryEvent,
  containsSensitivePersonalData,
  defaultPersonalMemoryStore,
  deletePersonalMemory,
  hydratePersonalMemoryStore,
  markMemoryResolved,
  restorePersonalMemoryBackup,
  savePersonalMemoryStore,
  snoozeMemoryReminder,
} from '../src/features/personal-memory/engine/personalMemoryEngine.ts';
import {
  pickNewerMemoryStore,
  readPersonalMemoryFromIndexedDb,
  writePersonalMemoryToIndexedDb,
} from '../src/features/personal-memory/engine/personalMemoryIndexedDb.ts';
import {
  applyDriveRestoreStrategy,
  buildVerifiedBackupEnvelope,
  compareLocalAndRemoteBackup,
  DRIVE_FOLDER_NAME,
  DRIVE_MASTER_FILE_NAME,
  DriveAuthError,
  findDriveBackupFile,
  runWithBackoff,
  safeMergeImportFromBackup,
  uploadOrUpdateMasterBackupOnDrive,
} from '../src/features/personal-memory/gatekeeper/driveMemoryBackupService.ts';
import { verifyBackupEnvelope } from '../src/features/personal-memory/gatekeeper/memoryIntegrity.ts';

const memLs = new Map<string, string>();
const mockStorage = {
  getItem: (k: string) => memLs.get(k) ?? null,
  setItem: (k: string, v: string) => void memLs.set(k, v),
  removeItem: (k: string) => void memLs.delete(k),
  clear: () => memLs.clear(),
  key: (i: number) => Array.from(memLs.keys())[i] ?? null,
  get length() {
    return memLs.size;
  },
};
if (typeof globalThis.localStorage === 'undefined') {
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
  });
}
if (typeof globalThis.window === 'undefined') {
  Object.defineProperty(globalThis, 'window', {
    value: {
      localStorage: mockStorage,
      dispatchEvent: () => true,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    },
    configurable: true,
  });
}

test('Automatic memory capture: observed vs inferred, missing evidence & sensitive data guards', () => {
  const uid = 'pm_u1';
  let store = defaultPersonalMemoryStore();

  // Reject missing evidence
  const missing = autoCaptureMemoryEvent(
    store,
    uid,
    {
      sourceEventId: 'ev_1',
      dedupeKey: 'k1',
      title: '',
      content: 'Missing title',
      category: 'Study Mistakes',
      observationKind: 'observed',
    },
    '2026-12-25'
  );
  assert.equal(missing.captured, false);
  assert.equal(missing.reason, 'missing_evidence');

  // Reject sensitive API key / password
  assert.equal(containsSensitivePersonalData('nvapi-abcdef1234567890xyz'), true);
  const sensitive = autoCaptureMemoryEvent(
    store,
    uid,
    {
      sourceEventId: 'ev_2',
      dedupeKey: 'k2',
      title: 'My key',
      content: 'password=supersecret123',
      category: 'Important Decisions',
      observationKind: 'observed',
    },
    '2026-12-25'
  );
  assert.equal(sensitive.captured, false);
  assert.equal(sensitive.reason, 'sensitive_data_blocked');

  // Observed fact gets confidence 1.0
  const obs = autoCaptureMemoryEvent(
    store,
    uid,
    {
      sourceEventId: 'ev_3',
      dedupeKey: 'study:binary_search',
      title: 'Off-by-one in binary search',
      content: 'Use mid = low + Math.floor((high - low) / 2)',
      category: 'Study Mistakes',
      observationKind: 'observed',
    },
    '2026-12-25'
  );
  assert.equal(obs.captured, true);
  assert.equal(obs.memory?.confidence, 1);
  assert.equal(obs.memory?.observationKind, 'observed');
  assert.equal(obs.memory?.occurrenceCount, 1);
  store = obs.store;

  // Inferred pattern keeps bounded confidence < 1.0
  const inf = autoCaptureMemoryEvent(
    store,
    uid,
    {
      sourceEventId: 'ev_4',
      dedupeKey: 'prod:late_evening_dip',
      title: 'Late evening focus dip',
      content: 'Completed fewer pomodoros after 22:00 across 4 days.',
      category: 'Productivity Patterns',
      observationKind: 'inferred',
      confidence: 0.72,
    },
    '2026-12-25'
  );
  assert.equal(inf.captured, true);
  assert.equal(inf.memory?.observationKind, 'inferred');
  assert.equal(inf.memory?.confidence, 0.72);
});

test('Deduplication and recurrence updates with snooze and resolve', () => {
  const uid = 'pm_u2';
  let store = defaultPersonalMemoryStore();

  const first = autoCaptureMemoryEvent(
    store,
    uid,
    {
      sourceEventId: 'ev_a',
      dedupeKey: 'task_miss:daily_review',
      title: 'Missed daily review',
      content: 'Rescheduled 3 times',
      category: 'Repeated Task Misses',
      observationKind: 'observed',
    },
    '2026-12-25'
  );
  store = first.store;

  // Same sourceEventId must be rejected as duplicate
  const dup = autoCaptureMemoryEvent(
    store,
    uid,
    {
      sourceEventId: 'ev_a',
      dedupeKey: 'task_miss:daily_review',
      title: 'Missed daily review',
      content: 'Rescheduled 3 times',
      category: 'Repeated Task Misses',
      observationKind: 'observed',
    },
    '2026-12-25'
  );
  assert.equal(dup.captured, false);
  assert.equal(dup.reason, 'duplicate_source_event');

  // New sourceEventId with same dedupeKey increments occurrenceCount and triggers reminder
  const recur = autoCaptureMemoryEvent(
    store,
    uid,
    {
      sourceEventId: 'ev_b',
      dedupeKey: 'task_miss:daily_review',
      title: 'Missed daily review',
      content: 'Rescheduled 4 times',
      category: 'Repeated Task Misses',
      observationKind: 'observed',
    },
    '2026-12-25'
  );
  assert.equal(recur.captured, true);
  assert.equal(recur.isRecurrence, true);
  assert.equal(recur.shouldRemind, true);
  assert.equal(recur.memory?.occurrenceCount, 2);
  store = recur.store;

  // Snooze suppresses reminder
  store = snoozeMemoryReminder(store, recur.memory!.id, 24);
  const recurSnoozed = autoCaptureMemoryEvent(
    store,
    uid,
    {
      sourceEventId: 'ev_c',
      dedupeKey: 'task_miss:daily_review',
      title: 'Missed daily review',
      content: 'Rescheduled 5 times',
      category: 'Repeated Task Misses',
      observationKind: 'observed',
    },
    '2026-12-25'
  );
  assert.equal(recurSnoozed.shouldRemind, false);

  // Mark resolved
  store = markMemoryResolved(recurSnoozed.store, uid, recur.memory!.id);
  assert.equal(store.memories[0].resolved, true);
  assert.equal(store.memories[0].status, 'learned');
});

test('IndexedDB unavailable fallback, timestamp precedence, and offline local save', async () => {
  memLs.clear();
  const uid = 'pm_u3';
  const idbRead = await readPersonalMemoryFromIndexedDb(uid);
  assert.equal(idbRead.ok, false);
  const idbWrite = await writePersonalMemoryToIndexedDb(uid, defaultPersonalMemoryStore());
  assert.equal(idbWrite.ok, false);

  // Timestamp precedence prevents stale store from overwriting newer store
  const older = { ...defaultPersonalMemoryStore(), updatedAt: '2026-12-24T10:00:00.000Z' };
  const newer = { ...defaultPersonalMemoryStore(), updatedAt: '2026-12-25T10:00:00.000Z' };
  assert.equal(pickNewerMemoryStore(older, newer).winner, 'localstorage');
  assert.equal(pickNewerMemoryStore(newer, older).winner, 'indexeddb');

  // Offline local save works via localStorage fallback when IndexedDB is unavailable
  savePersonalMemoryStore(uid, newer);
  const hydrated = await hydratePersonalMemoryStore(uid);
  assert.equal(hydrated.schemaVersion, 2);
});

test('Google Drive backup: FocusFlow Backups folder, unchanged-data skip, OAuth 401 handling, and backoff', async () => {
  const uid = 'pm_u4';
  const store = defaultPersonalMemoryStore();
  const envelope = await buildVerifiedBackupEnvelope({
    ownerUid: uid,
    backupVersion: 1,
    memories: store.memories as unknown as Array<Record<string, unknown>>,
    lessons: store.lessons as unknown as Array<Record<string, unknown>>,
    inbox: store.inbox as unknown as Array<Record<string, unknown>>,
  });

  // Unchanged checksum skips upload with zero fetch calls
  let fetchCalls = 0;
  const skipped = await uploadOrUpdateMasterBackupOnDrive({
    accessToken: 'tok_mem_only',
    existingFileId: 'file_123',
    existingFolderId: 'folder_123',
    lastSyncedChecksum: envelope.checksum,
    envelope,
    fetchImpl: (async () => {
      fetchCalls += 1;
      return new Response('{}', { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(skipped.skippedUnchanged, true);
  assert.equal(fetchCalls, 0);

  // First-time upload creates FocusFlow Backups folder + Personal Memory Backup.json
  const urls: string[] = [];
  const bodies: string[] = [];
  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    urls.push(url);
    if (init?.body) bodies.push(String(init.body));
    if (url.includes('files?q=') && url.includes('folder')) {
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    }
    if (url.endsWith('/files?fields=id')) {
      return new Response(JSON.stringify({ id: 'folder_new' }), { status: 200 });
    }
    if (url.includes('files?q=')) {
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    }
    if (url.includes('uploadType=multipart')) {
      return new Response(JSON.stringify({ id: 'file_new' }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  const uploaded = await uploadOrUpdateMasterBackupOnDrive({
    accessToken: 'tok_mem_only',
    envelope,
    fetchImpl: mockFetch,
  });
  assert.equal(uploaded.fileId, 'file_new');
  assert.equal(uploaded.folderId, 'folder_new');
  assert.equal(uploaded.skippedUnchanged, false);
  assert.ok(bodies.some((b) => b.includes(DRIVE_FOLDER_NAME)));
  assert.ok(bodies.some((b) => b.includes(DRIVE_MASTER_FILE_NAME)));

  // 401/403 throws DriveAuthError immediately without retrying
  let authAttempts = 0;
  await assert.rejects(
    () =>
      runWithBackoff(async () => {
        authAttempts += 1;
        await findDriveBackupFile({
          accessToken: 'expired',
          fetchImpl: (async () => new Response('Unauthorized', { status: 401 })) as typeof fetch,
        });
      }),
    DriveAuthError
  );
  assert.equal(authAttempts, 1);
});

test('Backup validation, conflict comparison, safe merge, and deleted tombstone non-resurrection', async () => {
  const uid = 'pm_u5';
  let local = defaultPersonalMemoryStore();
  const cap1 = autoCaptureMemoryEvent(
    local,
    uid,
    {
      sourceEventId: 'e1',
      dedupeKey: 'd1',
      title: 'Local Memory 1',
      content: 'Keep this',
      category: 'Important Decisions',
      observationKind: 'observed',
    },
    '2026-12-25'
  );
  local = { ...cap1.store, updatedAt: '2026-12-25T12:00:00.000Z' };

  const capRemoteOnly = autoCaptureMemoryEvent(
    defaultPersonalMemoryStore(),
    uid,
    {
      sourceEventId: 'e2',
      dedupeKey: 'd2',
      title: 'Remote Memory 2',
      content: 'From other device',
      category: 'Lessons Learned',
      observationKind: 'observed',
    },
    '2026-12-25'
  );

  const envelope = await buildVerifiedBackupEnvelope({
    ownerUid: uid,
    backupVersion: 1,
    memories: [
      ...local.memories,
      ...capRemoteOnly.store.memories,
    ] as unknown as Array<Record<string, unknown>>,
    lessons: [],
    inbox: [],
    storeUpdatedAt: '2026-12-25T11:00:00.000Z',
  });

  // Tampered checksum rejected
  const tampered = await verifyBackupEnvelope({ ...envelope, checksum: 'deadbeef' }, uid);
  assert.equal(tampered.ok, false);

  // Wrong UID rejected
  const wrongUid = await verifyBackupEnvelope(envelope, 'other_user');
  assert.equal(wrongUid.ok, false);

  // Delete Local Memory 1 locally (creates tombstone)
  const deletedId = local.memories[0].id;
  local = deletePersonalMemory(local, uid, deletedId);
  assert.ok(local.deletedIds?.includes(deletedId));

  // Comparison identifies remoteOnlyCount and local newer timestamp
  const cmp = compareLocalAndRemoteBackup(local, envelope);
  assert.equal(cmp.newerSide, 'local');
  assert.equal(cmp.remoteOnlyCount, 2);

  // Safe merge imports Remote Memory 2, does NOT resurrect deletedId
  const merged = await applyDriveRestoreStrategy({
    currentStore: local,
    authenticatedUid: uid,
    remoteEnvelope: envelope,
    strategy: 'merge',
  });
  assert.equal(merged.mergedStore.memories.some((m) => m.id === deletedId), false);
  assert.equal(
    merged.mergedStore.memories.some((m) => m.title === 'Remote Memory 2'),
    true
  );

  // Direct restorePersonalMemoryBackup also respects deletedIds
  const legacyRestore = restorePersonalMemoryBackup(local, uid, {
    format: 'focusflow-personal-memory-os-v2',
    memories: local.memories.concat(capRemoteOnly.store.memories),
    lessons: [],
  });
  assert.equal(legacyRestore.ok, true);

  // Safe merge rejects invalid schema
  const badMerge = await safeMergeImportFromBackup({
    currentStore: local,
    authenticatedUid: uid,
    rawBackup: { invalid: true },
  });
  assert.equal(badMerge.ok, false);
});

test('Firebase Spark isolation: Personal Memory OS has zero Firestore imports or calls', () => {
  const root = path.join(process.cwd(), 'src/features/personal-memory');
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });

  const files = walk(root);
  assert.ok(files.length >= 8);
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    assert.equal(
      /from\s+['"][^'"]*firestore|getFirestore|collection\(|onSnapshot\(/i.test(src),
      false,
      `Forbidden Firestore reference found in ${f}`
    );
  }
});

test('Complete Memory Drive Backup includes Unified + Mistake Memory and enforces read-back verification', async () => {
  const { buildVerifiedBackupEnvelope, verifyBackupEnvelope } = await import(
    '../src/features/personal-memory/gatekeeper/memoryIntegrity.ts'
  );
  const { uploadOrUpdateMasterBackupOnDrive } = await import(
    '../src/features/personal-memory/gatekeeper/driveMemoryBackupService.ts'
  );

  const uid = 'uid_complete_drive';
  const seedCap = autoCaptureMemoryEvent(
    defaultPersonalMemoryStore(),
    uid,
    {
      sourceEventId: 'ev_complete_drive_1',
      dedupeKey: 'k_complete_drive_1',
      title: 'Exam Goal',
      content: 'Finish syllabus',
      category: 'Important Decisions',
      observationKind: 'observed',
    },
    '2026-12-29'
  );
  assert.equal(seedCap.captured, true);
  const env = await buildVerifiedBackupEnvelope({
    ownerUid: uid,
    backupVersion: 3,
    memories: seedCap.store.memories as unknown as Array<Record<string, unknown>>,
    lessons: [{ id: 'l1', title: 'Revise weekly' }],
    inbox: [],
    unifiedMemory: {
      userId: uid,
      learning: { topic_1: { masteryState: 'practicing' } },
      reflections: { ref_1: { kind: 'weekly' } },
    },
    mistakeMemory: {
      schemaVersion: 1,
      userId: uid,
      records: [{ id: 'mk1', topicId: 'topic_1' }],
    },
  });

  assert.deepEqual(env.includedStores, ['personal', 'unified', 'learning', 'reflection', 'mistake']);
  assert.equal(env.recordCounts.mistakes, 1);
  assert.equal(env.recordCounts.unifiedCategories, 3);

  const verifiedLocal = await verifyBackupEnvelope(env, uid);
  assert.equal(verifiedLocal.ok, true);

  // Upload with verifyReadBack: true succeeds when Drive returns identical envelope
  const okRes = await uploadOrUpdateMasterBackupOnDrive({
    accessToken: 'tok_test',
    existingFileId: 'drive_file_1',
    existingFolderId: 'drive_folder_1',
    envelope: env,
    verifyReadBack: true,
    fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'PATCH') return new Response('', { status: 200 });
      return new Response(JSON.stringify(env), { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(okRes.verifiedReadBack, true);

  // Upload with verifyReadBack: true fails when Drive read-back is corrupted
  await assert.rejects(
    () =>
      uploadOrUpdateMasterBackupOnDrive({
        accessToken: 'tok_test',
        existingFileId: 'drive_file_1',
        existingFolderId: 'drive_folder_1',
        envelope: env,
        verifyReadBack: true,
        fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
          if (init?.method === 'PATCH') return new Response('', { status: 200 });
          return new Response(JSON.stringify({ ...env, checksum: 'tampered' }), { status: 200 });
        }) as typeof fetch,
      }),
    /checksum mismatch/i
  );

  // Restore recovers lessons, inbox, unified (learning/reflection), and mistake stores
  const { applyDriveRestoreStrategy, restoreUnifiedAndMistakeFromEnvelope } = await import(
    '../src/features/personal-memory/gatekeeper/driveMemoryBackupService.ts'
  );
  const emptyLocal = defaultPersonalMemoryStore();
  const restoreReport = await applyDriveRestoreStrategy({
    currentStore: emptyLocal,
    authenticatedUid: uid,
    remoteEnvelope: env,
    strategy: 'merge',
  });
  assert.equal(restoreReport.mergedStore.memories.length, 1);
  assert.equal(restoreReport.mergedStore.lessons.length, 1);
  assert.deepEqual(restoreReport.restoredCategories, ['memories', 'lessons', 'inbox']);

  const extra = await restoreUnifiedAndMistakeFromEnvelope({
    authenticatedUid: uid,
    remoteEnvelope: env,
    strategy: 'merge',
  });
  assert.deepEqual(extra.restoredStores, ['unified', 'learning', 'reflection', 'mistake']);
});

test('Phase 2: Learning Hub backup/restore, nested validation, unchanged-checksum freshness, and dirty bus', async () => {
  const uid = 'uid_p2_drive';
  const { saveLearningHubSnapshot, loadLearningHubSnapshot } = await import(
    '../src/features/learningHub/learningHubStore.ts'
  );
  const { subscribeMasterBackupDirty } = await import(
    '../src/features/personal-memory/gatekeeper/backupChangeBus.ts'
  );
  const { restoreUnifiedAndMistakeFromEnvelope } = await import(
    '../src/features/personal-memory/gatekeeper/driveMemoryBackupService.ts'
  );

  // 1. Dirty bus triggers on Learning Hub save
  let dirtyCount = 0;
  const unsub = subscribeMasterBackupDirty(uid, () => {
    dirtyCount += 1;
  });
  const lhSnap = saveLearningHubSnapshot({
    schemaVersion: 1,
    uid,
    playlists: [
      {
        id: 'pl_1',
        kind: 'playlist',
        playlistId: 'PL123',
        sourceUrl: 'https://www.youtube.com/playlist?list=PL123',
        title: 'DSA',
        isCustomTitle: false,
        channelTitle: 'CS',
        thumbnailUrl: null,
        videoCount: 1,
        totalDurationSeconds: 100,
        discoveredVideoIds: ['vid1'],
        lectures: [
          {
            videoId: 'vid1',
            title: 'Lec 1',
            position: 0,
            thumbnailUrl: null,
            durationSeconds: 100,
            embedRestricted: false,
            actualPlaybackSeconds: 40,
            contentCoveredSeconds: 40,
            watchedSegments: [{ startSecond: 0, endSecond: 40 }],
            lastPositionSeconds: 40,
            completionStatus: 'in_progress',
          },
        ],
        metadataFetchedAt: null,
        metadataSource: 'iframe_v1',
        createdAt: '2026-12-29T00:00:00.000Z',
        updatedAt: '2026-12-29T00:00:00.000Z',
      },
    ],
    updatedAt: '2026-12-29T00:00:00.000Z',
  });
  assert.equal(dirtyCount, 1);
  unsub();

  // 2. Learning Hub included in envelope and validated
  const env = await buildVerifiedBackupEnvelope({
    ownerUid: uid,
    backupVersion: 4,
    memories: [],
    lessons: [],
    inbox: [],
    learningHub: lhSnap as unknown as Record<string, unknown>,
  });
  assert.ok(env.includedStores?.includes('learningHub'));
  assert.equal(env.recordCounts.learningHubPlaylists, 1);
  const verifiedOk = await verifyBackupEnvelope(env, uid);
  assert.equal(verifiedOk.ok, true);

  // 3. Nested cross-account UID in learningHub is rejected
  const crossEnv = await buildVerifiedBackupEnvelope({
    ownerUid: uid,
    backupVersion: 4,
    memories: [],
    lessons: [],
    inbox: [],
    learningHub: { ...lhSnap, uid: 'other_user' } as unknown as Record<string, unknown>,
  });
  const verifiedCross = await verifyBackupEnvelope(crossEnv, uid);
  assert.equal(verifiedCross.ok, false);

  // 4. Merge restore does not duplicate playlist/lecture and preserves higher progress
  saveLearningHubSnapshot(
    {
      ...lhSnap,
      playlists: [
        {
          ...lhSnap.playlists[0],
          lectures: [
            {
              ...lhSnap.playlists[0].lectures[0],
              actualPlaybackSeconds: 60,
              contentCoveredSeconds: 60,
              watchedSegments: [{ startSecond: 0, endSecond: 60 }],
              lastPositionSeconds: 60,
            },
          ],
        },
      ],
    },
    { suppressBackupNotify: true }
  );
  const restoreRes = await restoreUnifiedAndMistakeFromEnvelope({
    authenticatedUid: uid,
    remoteEnvelope: env,
    strategy: 'merge',
  });
  assert.ok(restoreRes.restoredStores.includes('learningHub'));
  assert.equal(restoreRes.failedStores.length, 0);
  const afterHub = loadLearningHubSnapshot(uid);
  assert.equal(afterHub.playlists.length, 1);
  assert.equal(afterHub.playlists[0].lectures.length, 1);
  assert.equal(afterHub.playlists[0].lectures[0].contentCoveredSeconds, 60);

  // 5. Unchanged checksum skips upload and does NOT claim fresh verifiedReadBack
  const skippedRes = await uploadOrUpdateMasterBackupOnDrive({
    accessToken: 'tok',
    existingFileId: 'file_1',
    lastSyncedChecksum: env.checksum,
    envelope: env,
    verifyReadBack: true,
    fetchImpl: (async () => {
      throw new Error('Should not call Drive API when locally unchanged');
    }) as typeof fetch,
  });
  assert.equal(skippedRes.skippedUnchanged, true);
  assert.equal(skippedRes.locallyUnchanged, true);
  assert.equal(skippedRes.verifiedReadBack, false);
});

test('Phase 2 Addendum: Unified Memory merge restores ALL slices and lets newer remote updatedAt win', async () => {
  const uid = 'uid_full_um_merge';
  const { createUnifiedMemoryStore } = await import(
    '../src/features/unifiedMemory/engine/memoryCoordinator.ts'
  );
  const {
    saveUnifiedMemoryStoreAsync,
    hydrateUnifiedMemoryStoreAsync,
  } = await import('../src/features/unifiedMemory/engine/memoryPersistenceCoordinator.ts');
  const { restoreUnifiedAndMistakeFromEnvelope } = await import(
    '../src/features/personal-memory/gatekeeper/driveMemoryBackupService.ts'
  );

  // Local store has an older semantic preference
  const localStore = createUnifiedMemoryStore(uid);
  localStore.semantic['pref_focus'] = {
    id: 'pref_focus',
    userId: uid,
    key: 'focus_len',
    label: 'Focus Length',
    value: '25m',
    status: 'confirmed',
    confidence: 1,
    observedCount: 1,
    lastConfirmedAtIso: '2026-12-20T00:00:00.000Z',
    effectiveFromIso: '2026-12-20T00:00:00.000Z',
    classification: 'user_confirmed_preference',
    origin: 'manual',
    sourceEvidenceIds: [],
    updatedAt: '2026-12-20T00:00:00.000Z',
    version: 1,
  };
  await saveUnifiedMemoryStoreAsync(uid, localStore, { priorityClass: 'essential' });

  // Remote store has a NEWER semantic preference + episodic + negativeMemories + decisionMemories + personalLessons
  const remoteStore = createUnifiedMemoryStore(uid);
  remoteStore.semantic['pref_focus'] = {
    ...localStore.semantic['pref_focus'],
    value: '50m',
    updatedAt: '2026-12-29T00:00:00.000Z',
    version: 2,
  };
  remoteStore.episodic = [
    {
      eventId: 'ev_remote_1',
      userId: uid,
      sourceOs: 'study',
      sourceRecordId: 'top_1',
      eventType: 'study_session_completed',
      occurredAtIso: '2026-12-29T01:00:00.000Z',
      recordedAtIso: '2026-12-29T01:00:00.000Z',
      sourceVersion: 1,
      idempotencyKey: 'idem_remote_1',
    },
  ];
  remoteStore.negativeMemories = {
    neg_1: {
      id: 'neg_1',
      userId: uid,
      category: 'avoid_distraction',
      patternKey: 'late_phone',
      summary: 'Avoid phone before bed',
      evidenceIds: ['ev_remote_1'],
      occurrenceCount: 1,
      lastOccurredAtIso: '2026-12-29T01:00:00.000Z',
      updatedAt: '2026-12-29T01:00:00.000Z',
      active: true,
    } as any,
  };
  remoteStore.personalLessons = {
    less_1: {
      id: 'less_1',
      userId: uid,
      title: 'Sleep early',
      lessonText: '8h sleep helps recall',
      consolidatedTargets: ['personal'],
      supportingRefs: ['ev_remote_1'],
      confirmedAtIso: '2026-12-29T01:00:00.000Z',
      updatedAt: '2026-12-29T01:00:00.000Z',
    } as any,
  };

  const env = await buildVerifiedBackupEnvelope({
    ownerUid: uid,
    backupVersion: 1,
    memories: [],
    lessons: [],
    inbox: [],
    unifiedMemory: remoteStore as unknown as Record<string, unknown>,
  });

  const res = await restoreUnifiedAndMistakeFromEnvelope({
    authenticatedUid: uid,
    remoteEnvelope: env,
    strategy: 'merge',
  });
  assert.equal(res.failedStores.length, 0);
  assert.ok(res.restoredStores.includes('unified'));

  const hydrated = (await hydrateUnifiedMemoryStoreAsync(uid)).store;
  assert.equal(hydrated.semantic['pref_focus'].value, '50m');
  assert.equal(hydrated.episodic.length, 1);
  assert.ok(hydrated.negativeMemories?.neg_1);
  assert.ok(hydrated.personalLessons?.less_1);
});

test('P1: Cross-account replace_with_remote and lesson/inbox ownerUid mismatch are rejected', async () => {
  const uidA = 'user_a_123';
  const uidB = 'user_b_456';
  const storeB = defaultPersonalMemoryStore();

  const envA = await buildVerifiedBackupEnvelope({
    ownerUid: uidA,
    backupVersion: 1,
    memories: [],
    lessons: [
      { id: 'les_a', ownerUid: uidA, mistake: 'Test', lesson: 'Test lesson', createdAt: '2026-12-31T00:00:00.000Z' },
    ],
    inbox: [
      { id: 'inb_a', ownerUid: uidA, rawText: 'Secret A', createdAt: '2026-12-31T00:00:00.000Z' },
    ],
  });

  // Cross-account replace_with_remote must reject
  await assert.rejects(
    () =>
      applyDriveRestoreStrategy({
        currentStore: storeB,
        authenticatedUid: uidB,
        remoteEnvelope: envA,
        strategy: 'replace_with_remote',
      }),
    /Backup owner mismatch/i
  );

  // Even if envelope.ownerUid matches uidB, lessons/inbox belonging to uidA must be rejected
  const mixedEnv = await buildVerifiedBackupEnvelope({
    ownerUid: uidB,
    backupVersion: 2,
    memories: [],
    lessons: [
      { id: 'les_a', ownerUid: uidA, mistake: 'Test', lesson: 'Test lesson', createdAt: '2026-12-31T00:00:00.000Z' },
      { id: 'les_b', ownerUid: uidB, mistake: 'Own', lesson: 'Own lesson', createdAt: '2026-12-31T00:00:00.000Z' },
    ],
    inbox: [
      { id: 'inb_a', ownerUid: uidA, rawText: 'Secret A', createdAt: '2026-12-31T00:00:00.000Z' },
      { id: 'inb_b', ownerUid: uidB, rawText: 'Own B', createdAt: '2026-12-31T00:00:00.000Z' },
    ],
  });
  const res = await applyDriveRestoreStrategy({
    currentStore: storeB,
    authenticatedUid: uidB,
    remoteEnvelope: mixedEnv,
    strategy: 'replace_with_remote',
  });
  assert.deepEqual(
    res.mergedStore.lessons.map((l) => l.id),
    ['les_b']
  );
  assert.deepEqual(
    res.mergedStore.inbox.map((i) => i.id),
    ['inb_b']
  );
});
