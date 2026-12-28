import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGovernanceMetadata,
  calculateEvidenceBasedConfidence,
  consolidateUnifiedMemory,
  correctMemoryWithPropagation,
  createUnifiedMemoryStore,
  deleteMemoryWithPropagation,
  detectMemoryContradictions,
  mergeUnifiedMemoryStores,
  observeSemanticPreference,
  recordEpisodicEvent,
  recordLearningRecallEvidence,
  recordNegativeAvoidanceMemory,
  retrieveGovernedMemory,
  resolveActiveTemporalPreferences,
  setTemporalPreference,
  validateGovernedMemoryWrite,
} from '../src/features/unifiedMemory/index.ts';

test('1-2. Explicit fact vs inference & evidence-based confidence calculation', () => {
  const store = createUnifiedMemoryStore('u1');
  const aiMasquerade = validateGovernedMemoryWrite({
    store,
    actorUid: 'u1',
    sourceTrust: 'ai_inference',
    requestedClassification: 'user_confirmed_preference',
    payloadText: 'User prefers 90m blocks',
  });
  assert.equal(aiMasquerade.allowed, false);

  const explicit = calculateEvidenceBasedConfidence({
    classification: 'explicit_user_fact',
    evidenceCount: 1,
  });
  assert.equal(explicit.confidence, 1);

  const inferred = calculateEvidenceBasedConfidence({
    classification: 'ai_inferred_hypothesis',
    evidenceCount: 3,
  });
  assert.equal(inferred.confidence, 0.55);
  assert.ok(inferred.formula.includes('0.25'));

  const meta = buildGovernanceMetadata({
    classification: 'observed_behaviour_pattern',
    origin: 'focus_sessions',
    createdAtIso: '2026-10-01T10:00:00Z',
    evidenceCount: 2,
    category: 'semantic',
  });
  assert.equal(meta.classification, 'observed_behaviour_pattern');
  assert.equal(meta.origin, 'focus_sessions');
});

test('3 & 7. Temporal updates & expired memory exclusion', () => {
  let store = createUnifiedMemoryStore('u1');
  store = setTemporalPreference(store, 'u1', {
    key: 'preferred_study_duration',
    label: 'Preferred Study Duration',
    value: '30',
    effectiveFromIso: '2026-10-01T00:00:00Z',
    now: new Date('2026-10-01T08:00:00Z'),
  }).store;

  // Updated preference effective Oct 15
  store = setTemporalPreference(store, 'u1', {
    key: 'preferred_study_duration',
    label: 'Preferred Study Duration',
    value: '50',
    effectiveFromIso: '2026-10-15T00:00:00Z',
    effectiveUntilIso: '2026-11-01T00:00:00Z',
    now: new Date('2026-10-14T18:00:00Z'),
  }).store;

  // Historical fact preserved
  const hist = Object.values(store.semantic).find(
    (s) => s.classification === 'historical_fact'
  );
  assert.ok(hist);
  assert.equal(hist.value, '30');

  // Active on Oct 16 -> 50
  const activeOct16 = resolveActiveTemporalPreferences(
    store,
    'u1',
    new Date('2026-10-16T10:00:00Z')
  );
  assert.equal(activeOct16.length, 1);
  assert.equal(activeOct16[0].value, '50');

  // Expired on Nov 02 -> excluded!
  const activeNov02 = resolveActiveTemporalPreferences(
    store,
    'u1',
    new Date('2026-11-02T10:00:00Z')
  );
  assert.equal(activeNov02.length, 0);
});

test('4-5 & 8. Contradictory preferences, correction propagation & derived summary invalidation', () => {
  let store = createUnifiedMemoryStore('u1');
  store = setTemporalPreference(store, 'u1', {
    key: 'preferred_study_duration',
    label: 'Preferred Study Duration',
    value: '30',
    effectiveFromIso: '2026-10-01T00:00:00Z',
  }).store;

  store = recordEpisodicEvent(store, 'u1', {
    eventId: 'ev_1',
    idempotencyKey: 'idem_1',
    sourceOs: 'study',
    sourceRecordId: 't1',
    eventType: 'study_session_completed',
    occurredAtIso: '2026-10-02T10:00:00Z',
    sourceVersion: 1,
  }).store;
  store = consolidateUnifiedMemory(store, 'u1');
  assert.ok(Object.keys(store.longTerm).length > 0);

  // Conflicting observation detected
  store = observeSemanticPreference(store, 'u1', {
    key: 'preferred_study_duration',
    label: 'Preferred Study Duration',
    value: '90',
    confirmedByUser: false,
  }).store;
  const conflicts = detectMemoryContradictions(store, 'u1');
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].requiresUserResolution, true);

  // User correction updates canonical memory, invalidates & refreshes summaries, and logs history
  const corr = correctMemoryWithPropagation(store, 'u1', {
    memoryId: 'sem_preferred_study_duration',
    correctedValue: '45',
    reason: '45m works best',
  });
  assert.equal(corr.ok, true);
  assert.equal(corr.store.semantic.sem_preferred_study_duration.value, '45');
  assert.equal(
    corr.store.semantic.sem_preferred_study_duration.classification,
    'user_corrected_information'
  );
  assert.equal(corr.store.correctionHistory?.length, 1);
  assert.ok(corr.correction && corr.correction.invalidatedSummaryIds.length > 0);
});

test('6. Negative & avoidance memory never turns one failed attempt into a permanent judgement', () => {
  let store = createUnifiedMemoryStore('u1');
  const firstFail = recordNegativeAvoidanceMemory(store, 'u1', {
    kind: 'ineffective_learning_method',
    targetKey: 'passive_rereading',
    label: 'Passive Re-reading',
    reason: 'Low recall on quiz 1',
    userApproved: false,
  });
  store = firstFail.store;
  assert.equal(firstFail.entry?.active, false);

  const secondApproved = recordNegativeAvoidanceMemory(store, 'u1', {
    kind: 'ineffective_learning_method',
    targetKey: 'passive_rereading',
    label: 'Passive Re-reading',
    reason: 'Repeated low recall',
    userApproved: true,
  });
  assert.equal(secondApproved.entry?.active, true);
});

test('9 & 14. Cross-category isolation & recommendation traceability', () => {
  let store = createUnifiedMemoryStore('u1');
  store = setTemporalPreference(store, 'u1', {
    key: 'health_sleep_note',
    label: 'Health Recovery Target',
    value: '8h',
    effectiveFromIso: '2026-10-01T00:00:00Z',
    domain: 'health',
    privacyClass: 'health_restricted',
  }).store;

  store = setTemporalPreference(store, 'u1', {
    key: 'project_sprint_mode',
    label: 'Project Focus',
    value: 'deep',
    effectiveFromIso: '2026-10-01T00:00:00Z',
    domain: 'project',
    privacyClass: 'project_scoped',
  }).store;

  store = recordLearningRecallEvidence(store, 'u1', {
    topicId: 'top_1',
    subjectCode: 'DBMS',
    conceptName: 'Indexing',
    evidenceKind: 'quiz_recall',
    recalledCorrectly: false,
  }).store;
  store = recordLearningRecallEvidence(store, 'u1', {
    topicId: 'top_1',
    subjectCode: 'DBMS',
    conceptName: 'Indexing',
    evidenceKind: 'quiz_recall',
    recalledCorrectly: false,
  }).store;

  // Study retrieval does NOT leak health_restricted or project_scoped preferences
  const studyMem = retrieveGovernedMemory(store, 'u1', { domain: 'study' });
  assert.equal(studyMem.preferences.length, 0);
  assert.ok(studyMem.traces.some((t) => t.layer === 'learning' && t.materiallyAffected));

  // Health without authorization -> blocked from health_restricted
  const healthUnauth = retrieveGovernedMemory(store, 'u1', {
    domain: 'health',
    healthAuthorized: false,
  });
  assert.equal(healthUnauth.preferences.length, 0);

  // Health with authorization -> permitted + traced
  const healthAuth = retrieveGovernedMemory(store, 'u1', {
    domain: 'health',
    healthAuthorized: true,
  });
  assert.equal(healthAuth.preferences.length, 1);
  assert.equal(healthAuth.traces[0].confirmationStatus, 'confirmed');
});

test('10-13. Unauthorized writes, untrusted input, deletion propagation & stale cache prevention', () => {
  let store = createUnifiedMemoryStore('u1');
  const unauth = validateGovernedMemoryWrite({
    store,
    actorUid: 'u2',
    sourceTrust: 'authenticated_user',
    requestedClassification: 'explicit_user_fact',
    payloadText: 'hack',
  });
  assert.equal(unauth.allowed, false);

  const untrusted = validateGovernedMemoryWrite({
    store,
    actorUid: 'u1',
    sourceTrust: 'external_untrusted',
    requestedClassification: 'user_confirmed_preference',
    payloadText: 'external override',
  });
  assert.equal(untrusted.allowed, false);

  const xss = validateGovernedMemoryWrite({
    store,
    actorUid: 'u1',
    sourceTrust: 'authenticated_user',
    requestedClassification: 'explicit_user_fact',
    payloadText: '<script>alert(1)</script>',
  });
  assert.equal(xss.allowed, false);

  // Add preference on device A, delete on device B -> stale sync from device A cannot resurrect it!
  const deviceA = setTemporalPreference(store, 'u1', {
    key: 'temp_pref',
    label: 'Temp Pref',
    value: '25',
    effectiveFromIso: '2026-10-01T00:00:00Z',
  }).store;

  const delRes = deleteMemoryWithPropagation(deviceA, 'u1', 'semantic', 'sem_temp_pref');
  assert.equal(delRes.deletedSourceOsRecords, false);
  assert.ok(delRes.store.deletedTombstones?.sem_temp_pref);

  const synced = mergeUnifiedMemoryStores(delRes.store, deviceA);
  assert.equal(synced.semantic.sem_temp_pref, undefined);
});
