import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createUnifiedMemoryStore,
  recordEpisodicEvent,
  recordLearningRecallEvidence,
  buildErrorFingerprint,
  recordSuccessEvidence,
  upsertProceduralMemory,
  registerReferenceMemory,
  createTypedRelationship,
  generateReflection,
  verifyReflectionInsight,
  createMemoryBudgetGovernor,
  enqueueGovernedOfflineSync,
  exportUnifiedMemoryBackup,
  encryptMemoryBackupArchive,
  decryptMemoryBackupArchive,
  previewUnifiedMemoryImport,
  applyUnifiedMemoryRestore,
} from '../src/features/unifiedMemory/index.ts';

test('1. Selective export covers all categories, strips secrets, and marks local-only unsynced IDs', () => {
  let store = createUnifiedMemoryStore('bk_u1');
  store.semantic['sem_clean'] = {
    id: 'sem_clean',
    userId: 'bk_u1',
    key: 'study_mode',
    label: 'Study Mode',
    value: 'pomodoro',
    status: 'confirmed',
    confidence: 1,
    observedCount: 2,
    sourceEvidenceIds: [],
    updatedAt: '2026-12-28T08:00:00.000Z',
    version: 1,
  };
  store.semantic['sem_secret'] = {
    ...store.semantic['sem_clean'],
    id: 'sem_secret',
    value: 'sk-1234567890abcdef1234567890abcdef',
  };
  store = recordLearningRecallEvidence(store, 'bk_u1', {
    topicId: 't1',
    subjectCode: 'PHY',
    conceptName: 'Waves',
    evidenceKind: 'quiz_recall',
    recalledCorrectly: true,
  }).store;
  store = recordEpisodicEvent(store, 'bk_u1', {
    eventId: 'ev1',
    idempotencyKey: 'ik1',
    sourceOs: 'study',
    sourceRecordId: 't1',
    eventType: 'study_session_completed',
    occurredAtIso: '2026-12-28T08:00:00.000Z',
    sourceVersion: 1,
  }).store;
  buildErrorFingerprint(store, {
    errorNature: 'conceptual',
    topicId: 't1',
    observedAnswer: '0',
    rootCause: 'Sign error',
  });
  recordSuccessEvidence(store, {
    category: 'study_method',
    title: 'Draw wave diagram',
    strategyKey: 'wave_diagram',
    evidenceRef: 'ev1',
  });
  recordSuccessEvidence(store, {
    category: 'study_method',
    title: 'Draw wave diagram',
    strategyKey: 'wave_diagram',
    evidenceRef: 'ev2',
  });
  upsertProceduralMemory(store, {
    title: 'Wave Checklist',
    category: 'learning_process',
    origin: 'user_defined',
    steps: ['Check phase'],
    provenance: 'user',
  });
  registerReferenceMemory(store, {
    ownerId: 'bk_u1',
    title: 'Waves PDF',
    sourceRefOrUrl: 'https://example.com/waves.pdf',
    resourceType: 'pdf',
    attribution: 'OpenCourse',
  });
  createTypedRelationship(store, {
    sourceMemoryId: 't1',
    targetMemoryId: 'wave_diagram',
    relationshipType: 'topic_to_learning_evidence',
    sourceEvidence: 'ev1',
    provenance: 'test',
  });
  const refl = generateReflection(store, {
    kind: 'daily',
    periodStartIso: '2026-12-28T00:00:00.000Z',
    periodEndIso: '2026-12-28T23:59:59.000Z',
  })!;
  verifyReflectionInsight(store, refl.reflectionId, refl.insights[0].insightId, 'confirm');

  const gov = createMemoryBudgetGovernor();
  enqueueGovernedOfflineSync(gov, {
    idempotencyKey: 'unsynced_1',
    userId: 'bk_u1',
    moduleId: 'personal',
    category: 'personal',
    priorityClass: 'essential',
    payloadHash: 'h1',
    queuedAt: '2026-12-28T09:00:00.000Z',
  });

  const archive = exportUnifiedMemoryBackup(store, 'bk_u1', { governor: gov });
  assert.equal(archive.manifest.schemaVersion, 2);
  assert.equal(archive.manifest.isAuthoritativeCloudBackup, false);
  assert.equal(archive.manifest.localOnlyUnsyncedIds.length, 1);
  assert.ok(archive.records.personal?.['sem_clean']);
  assert.equal(archive.records.personal?.['sem_secret'], undefined);
  assert.equal(archive.manifest.recordCounts.reflections, 1);
});

test('2. Archive integrity detects tampering and rejects dangerous prototype keys', () => {
  const store = createUnifiedMemoryStore('bk_u2');
  const archive = exportUnifiedMemoryBackup(store, 'bk_u2');
  archive.manifest.checksum = 'tampered';

  const tamperedPreview = previewUnifiedMemoryImport(store, 'bk_u2', archive);
  assert.equal(tamperedPreview.valid, false);
  assert.equal(tamperedPreview.integrityValid, false);

  const malicious = JSON.parse('{"manifest":{"schemaVersion":2,"ownerUid":"bk_u2","checksum":"x"},"records":{"personal":{"__proto__":{"polluted":true}}}}');
  const secPreview = previewUnifiedMemoryImport(store, 'bk_u2', malicious);
  assert.equal(secPreview.valid, false);
});

test('3. Import preview accurately detects new, duplicate, conflicting older prefs & schema migration', () => {
  const src = createUnifiedMemoryStore('bk_u3');
  src.semantic['pref_1'] = {
    id: 'pref_1',
    userId: 'bk_u3',
    key: 'k1',
    label: 'Duration',
    value: '25m',
    status: 'confirmed',
    confidence: 1,
    observedCount: 1,
    sourceEvidenceIds: [],
    updatedAt: '2026-12-20T08:00:00.000Z',
    version: 1,
  };
  src.semantic['pref_new'] = {
    ...src.semantic['pref_1'],
    id: 'pref_new',
    key: 'k2',
    value: 'dark',
  };
  const archiveV1 = exportUnifiedMemoryBackup(src, 'bk_u3');
  archiveV1.manifest.schemaVersion = 1; // Simulate legacy v1 archive

  const target = createUnifiedMemoryStore('bk_u3');
  target.semantic['pref_1'] = {
    ...src.semantic['pref_1'],
    value: '50m',
    updatedAt: '2026-12-28T08:00:00.000Z', // Newer confirmed preference locally
    version: 2,
  };

  const preview = previewUnifiedMemoryImport(target, 'bk_u3', archiveV1);
  assert.equal(preview.valid, true);
  assert.equal(preview.newRecords, 1);
  assert.equal(preview.conflictingRecords.length, 1);

  // Restore requires explicit confirmation
  const unconfirmed = applyUnifiedMemoryRestore(target, 'bk_u3', archiveV1, {
    confirmed: false,
    mode: 'full',
  });
  assert.equal(unconfirmed.applied, false);

  const restored = applyUnifiedMemoryRestore(target, 'bk_u3', archiveV1, {
    confirmed: true,
    mode: 'full',
  });
  assert.equal(restored.applied, true);
  assert.equal(restored.restoredCount, 1);
  assert.equal(restored.skippedOlderConflictCount, 1);
  // Newer confirmed preference was NOT overwritten
  assert.equal(target.semantic['pref_1'].value, '50m');

  // Unsupported future schema version rejected
  const futureArchive = exportUnifiedMemoryBackup(src, 'bk_u3');
  futureArchive.manifest.schemaVersion = 99;
  const futurePreview = previewUnifiedMemoryImport(target, 'bk_u3', futureArchive);
  assert.equal(futurePreview.unsupportedSchemaVersion, true);
});

test('4. Interrupted import under Spark quota pressure resumes idempotently without duplicates', () => {
  const src = createUnifiedMemoryStore('bk_u4');
  for (let i = 0; i < 4; i += 1) {
    src.learning[`l_${i}`] = {
      id: `l_${i}`,
      userId: 'bk_u4',
      topicId: `t_${i}`,
      subjectCode: 'MAT',
      conceptName: `Concept ${i}`,
      understandingScore: 70,
      recallAttempts: 2,
      correctRecalls: 2,
      mistakeCount: 0,
      isWeakConcept: false,
      masteryEvidenceCount: 2,
      intervalDays: 3,
      easeFactor: 2.5,
      nextReviewAtIso: '2026-12-30T00:00:00.000Z',
      updatedAt: '2026-12-28T08:00:00.000Z',
      version: 1,
    };
  }
  const archive = exportUnifiedMemoryBackup(src, 'bk_u4');
  const dest = createUnifiedMemoryStore('bk_u4');

  // Quota-limited governor allows only 2 writes before interrupting
  const gov = createMemoryBudgetGovernor({
    maxDailyWrites: 2,
    sharedProjectHeadroomRatio: 0,
  });
  const part1 = applyUnifiedMemoryRestore(dest, 'bk_u4', archive, {
    confirmed: true,
    mode: 'full',
    governor: gov,
  });
  assert.equal(part1.interrupted, true);
  assert.equal(part1.restoredCount, 2);
  assert.equal(part1.pendingRemainingCount, 2);

  // Resume with fresh quota budget -> restores remaining 2 and skips the 2 already restored
  const freshGov = createMemoryBudgetGovernor({ maxDailyWrites: 100 });
  const part2 = applyUnifiedMemoryRestore(dest, 'bk_u4', archive, {
    confirmed: true,
    mode: 'full',
    governor: freshGov,
  });
  assert.equal(part2.interrupted, false);
  assert.equal(part2.restoredCount, 2);
  assert.equal(part2.skippedDuplicateCount, 2);
  assert.equal(Object.keys(dest.learning).length, 4);
});

test('5. Cross-user isolation, recovery modes, and encrypted export with wrong-password rejection', async () => {
  const storeA = createUnifiedMemoryStore('user_A');
  storeA.semantic['p1'] = {
    id: 'p1',
    userId: 'user_A',
    key: 'k',
    label: 'L',
    value: 'V',
    status: 'confirmed',
    confidence: 1,
    observedCount: 1,
    sourceEvidenceIds: [],
    updatedAt: '2026-12-28T08:00:00.000Z',
    version: 1,
  };
  const archiveA = exportUnifiedMemoryBackup(storeA, 'user_A');

  const storeB = createUnifiedMemoryStore('user_B');
  const crossUserPreview = previewUnifiedMemoryImport(storeB, 'user_B', archiveA);
  assert.equal(crossUserPreview.ownershipValid, false);
  assert.equal(crossUserPreview.valid, false);

  // Local cache rebuild mode
  const cacheRebuild = applyUnifiedMemoryRestore(storeA, 'user_A', archiveA, {
    confirmed: false,
    mode: 'local_cache_rebuild',
  });
  assert.equal(cacheRebuild.applied, true);
  assert.equal(cacheRebuild.authoritativeCloudConfirmed, false);

  // Encrypted export + wrong password rejection
  const encrypted = await encryptMemoryBackupArchive(archiveA, 'correct-horse-99');
  await assert.rejects(
    () => decryptMemoryBackupArchive(encrypted, 'wrong-password'),
    /Decryption failed/
  );
  const decrypted = await decryptMemoryBackupArchive(encrypted, 'correct-horse-99');
  assert.equal(decrypted.manifest.ownerUid, 'user_A');
  assert.equal(decrypted.records.personal?.['p1']?.value, 'V');
});
