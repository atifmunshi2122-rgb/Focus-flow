import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMissionMemoryAdvisory,
  confirmSemanticPreference,
  consolidateUnifiedMemory,
  createUnifiedMemoryStore,
  deleteAccountMemories,
  exportPermittedMemories,
  observeSemanticPreference,
  recordEpisodicEvent,
  recordLearningRecallEvidence,
  retrieveRelevantMemory,
  toggleMemoryLayerPause,
  upsertWorkingMemory,
} from '../src/features/unifiedMemory/index.ts';

test('1. Working memory expires by TTL, is never authoritative completion, and rejects secrets', () => {
  let store = createUnifiedMemoryStore('u1');
  const now = new Date('2026-10-12T10:00:00Z');

  const secretRejected = upsertWorkingMemory(store, 'u1', {
    id: 'wm_sec',
    temporaryContext: 'api key sk-1234567890abcdef',
    now,
  });
  assert.equal(secretRejected.ok, false);

  const ok = upsertWorkingMemory(store, 'u1', {
    id: 'wm_1',
    activeMissionId: 'mis_1',
    currentTopicId: 'top_1',
    incompleteProgressPct: 45,
    ttlMinutes: 30,
    now,
  });
  assert.equal(ok.ok, true);
  store = ok.store;
  assert.equal(store.working.wm_1.authoritativeCompletion, false);

  // Before expiry -> retrieved
  const active = retrieveRelevantMemory(store, 'u1', {
    context: 'daily_mission',
    now: new Date('2026-10-12T10:15:00Z'),
  });
  assert.equal(active.working.length, 1);

  // After expiry + consolidation -> cleaned up
  store = consolidateUnifiedMemory(store, 'u1', new Date('2026-10-12T10:45:00Z'));
  assert.equal(Object.keys(store.working).length, 0);
});

test('2. Episodic memory is idempotent, strips secret metadata, and orders delayed events chronologically', () => {
  let store = createUnifiedMemoryStore('u1');

  const late = recordEpisodicEvent(store, 'u1', {
    eventId: 'ev_2',
    idempotencyKey: 'idem_2',
    sourceOs: 'study',
    sourceRecordId: 'top_2',
    eventType: 'study_session_completed',
    occurredAtIso: '2026-10-12T12:00:00Z',
    sourceVersion: 1,
    metadata: { minutes: 25, apiKey: 'secret_val' },
  });
  store = late.store;
  assert.equal(late.store.episodic[0].metadata?.apiKey, undefined);

  // Delayed earlier event arrives out of order
  const earlier = recordEpisodicEvent(store, 'u1', {
    eventId: 'ev_1',
    idempotencyKey: 'idem_1',
    sourceOs: 'habit',
    sourceRecordId: 'hab_1',
    eventType: 'habit_occurrence_completed',
    occurredAtIso: '2026-10-12T08:00:00Z',
    sourceVersion: 1,
  });
  store = earlier.store;
  assert.equal(store.episodic[0].eventId, 'ev_1');
  assert.equal(store.episodic[1].eventId, 'ev_2');

  // Duplicate event ignored
  const dup = recordEpisodicEvent(store, 'u1', {
    eventId: 'ev_1_dup',
    idempotencyKey: 'idem_1',
    sourceOs: 'habit',
    sourceRecordId: 'hab_1',
    eventType: 'habit_occurrence_completed',
    occurredAtIso: '2026-10-12T08:00:00Z',
    sourceVersion: 1,
  });
  assert.equal(dup.duplicate, true);
  assert.equal(dup.store.episodic.length, 2);
});

test('3. Semantic preferences require confirmation, detect conflicts, and mark stale preferences', () => {
  let store = createUnifiedMemoryStore('u1');

  // Inferred observation is NOT automatically confirmed
  const obs = observeSemanticPreference(store, 'u1', {
    key: 'preferred_study_duration',
    label: 'Preferred Study Duration',
    value: '45',
    confirmedByUser: false,
    now: new Date('2026-10-01T10:00:00Z'),
  });
  store = obs.store;
  assert.equal(store.semantic.sem_preferred_study_duration.status, 'inferred_pending_confirmation');

  // User confirms
  store = confirmSemanticPreference(
    store,
    'u1',
    'sem_preferred_study_duration',
    '45',
    new Date('2026-10-01T10:05:00Z')
  );
  assert.equal(store.semantic.sem_preferred_study_duration.status, 'confirmed');

  // Conflicting observation detected & preserved separately
  const conflict = observeSemanticPreference(store, 'u1', {
    key: 'preferred_study_duration',
    label: 'Preferred Study Duration',
    value: '90',
    confirmedByUser: false,
    now: new Date('2026-10-02T10:00:00Z'),
  });
  assert.equal(conflict.conflictDetected, true);
  assert.equal(conflict.store.semantic.sem_preferred_study_duration.value, '45');
  assert.equal(conflict.store.semantic.sem_preferred_study_duration_conflict.status, 'conflicting');

  // Stale detection after 90 days
  const consolidated = consolidateUnifiedMemory(
    store,
    'u1',
    new Date('2027-01-15T10:00:00Z')
  );
  assert.equal(consolidated.semantic.sem_preferred_study_duration.status, 'stale');
});

test('4. Learning memory separates completion from mastery and schedules spaced repetition safely', () => {
  let store = createUnifiedMemoryStore('u1');

  // Opening a chapter or completing a task does NOT prove mastery
  const opened = recordLearningRecallEvidence(store, 'u1', {
    topicId: 'top_dbms',
    subjectCode: 'DBMS',
    conceptName: 'BCNF',
    evidenceKind: 'chapter_opened',
  });
  assert.equal(opened.concept?.masteryEvidenceCount, 0);

  // One incorrect answer does not permanently crash mastery
  const wrong1 = recordLearningRecallEvidence(store, 'u1', {
    topicId: 'top_dbms',
    subjectCode: 'DBMS',
    conceptName: 'BCNF',
    evidenceKind: 'quiz_recall',
    recalledCorrectly: false,
    now: new Date('2026-10-12T10:00:00Z'),
  });
  store = wrong1.store;
  assert.equal(wrong1.concept?.isWeakConcept, false);
  assert.equal(wrong1.concept?.understandingScore, 40);

  // Repeated mistake marks concept weak
  const wrong2 = recordLearningRecallEvidence(store, 'u1', {
    topicId: 'top_dbms',
    subjectCode: 'DBMS',
    conceptName: 'BCNF',
    evidenceKind: 'quiz_recall',
    recalledCorrectly: false,
    now: new Date('2026-10-12T11:00:00Z'),
  });
  store = wrong2.store;
  assert.equal(wrong2.concept?.isWeakConcept, true);

  // Advisory highlights weak concept without mutating source OS or cursors
  const advisory = buildMissionMemoryAdvisory(store, 'u1');
  assert.ok(advisory.weakConceptNames.includes('BCNF'));
  assert.equal(advisory.canMarkTaskComplete, false);
  assert.equal(advisory.canOverridePrerequisites, false);
  assert.equal(advisory.canMutateRotationCursor, false);
  assert.equal(advisory.canAwardXpOrCoins, false);
});

test('5. Cross-user isolation, layer pause, export, and account deletion work strictly', () => {
  let store = createUnifiedMemoryStore('u1');
  store = recordEpisodicEvent(store, 'u1', {
    eventId: 'ev_u1',
    idempotencyKey: 'idem_u1',
    sourceOs: 'study',
    sourceRecordId: 't1',
    eventType: 'task_completed',
    occurredAtIso: '2026-10-12T10:00:00Z',
    sourceVersion: 1,
  }).store;

  // Cross-user retrieval & write denied
  const crossRead = retrieveRelevantMemory(store, 'u2', { context: 'study' });
  assert.equal(crossRead.accessDenied, true);
  assert.equal(crossRead.totalReturned, 0);
  assert.equal(exportPermittedMemories(store, 'u2'), null);

  // Pause episodic layer
  store = toggleMemoryLayerPause(store, 'u1', 'episodic');
  const blockedWrite = recordEpisodicEvent(store, 'u1', {
    eventId: 'ev_u1_2',
    idempotencyKey: 'idem_u1_2',
    sourceOs: 'study',
    sourceRecordId: 't2',
    eventType: 'task_completed',
    occurredAtIso: '2026-10-12T11:00:00Z',
    sourceVersion: 1,
  });
  assert.equal(blockedWrite.ok, false);

  // Owner export & account deletion
  const exported = exportPermittedMemories(store, 'u1');
  assert.ok(exported);
  assert.equal(exported.data.episodic.length, 1);

  const wiped = deleteAccountMemories(store, 'u1');
  assert.equal(wiped.episodic.length, 0);
});
