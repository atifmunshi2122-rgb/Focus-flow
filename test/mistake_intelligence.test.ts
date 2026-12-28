import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultMistakeMemoryStore } from '../src/lib/mistakeMemory/mistakeMemoryEngine.ts';
import {
  buildMistakeMissionSuggestions,
  computeMistakeAnalytics,
  mergeMistakeMemoryStores,
  reclassifyMistakeCategory,
  recordDetailedMistakeEvent,
  setMistakeCorrectionStrategy,
  shouldClassifySkipAsMistake,
  syncMistakeToUnifiedMemory,
  verifyMistakeCorrectionAttempt,
} from '../src/lib/mistakeMemory/mistakeIntelligenceEngine.ts';
import { createUnifiedMemoryStore } from '../src/features/unifiedMemory/index.ts';

test('1-2. One-time vs repeated mistakes, skip guard, and duplicate event prevention', () => {
  assert.equal(shouldClassifySkipAsMistake({ skipCountForTaskOrPattern: 1 }), false);
  assert.equal(shouldClassifySkipAsMistake({ skipCountForTaskOrPattern: 3 }), true);

  let store = defaultMistakeMemoryStore();
  const first = recordDetailedMistakeEvent(store, {
    eventId: 'ev_1',
    userId: 'u1',
    sourceModule: 'study_quiz',
    sourceRecordId: 'q1',
    detailedCategory: 'formula_misunderstanding',
    subjectCode: 'PHY',
    topicId: 'top_kinematics',
    conceptName: 'Projectile Range',
    title: 'Forgot sin(2theta)',
    occurredAt: '2026-10-12T10:00:00Z',
  });
  store = first.store;
  assert.equal(first.isRepeatedPattern, false);

  // Duplicate eventId ignored
  const dup = recordDetailedMistakeEvent(store, {
    eventId: 'ev_1',
    userId: 'u1',
    sourceModule: 'study_quiz',
    sourceRecordId: 'q1',
    detailedCategory: 'formula_misunderstanding',
    subjectCode: 'PHY',
    topicId: 'top_kinematics',
    conceptName: 'Projectile Range',
    title: 'Forgot sin(2theta)',
    occurredAt: '2026-10-12T10:00:00Z',
  });
  assert.equal(dup.duplicatePrevented, true);
  assert.equal(dup.store.records.length, 1);

  // Second occurrence -> repeated pattern
  const second = recordDetailedMistakeEvent(store, {
    eventId: 'ev_2',
    userId: 'u1',
    sourceModule: 'study_quiz',
    sourceRecordId: 'q2',
    detailedCategory: 'formula_misunderstanding',
    subjectCode: 'PHY',
    topicId: 'top_kinematics',
    conceptName: 'Projectile Range',
    title: 'Forgot sin(2theta)',
    occurredAt: '2026-10-13T10:00:00Z',
  });
  assert.equal(second.isRepeatedPattern, true);
  assert.equal(second.record.occurrenceCount, 2);
});

test('3-4. Root cause confidence never trusts AI guesses blindly and keeps unrelated concepts separate', () => {
  let store = defaultMistakeMemoryStore();
  const aiGuess = recordDetailedMistakeEvent(store, {
    eventId: 'ev_ai',
    userId: 'u1',
    sourceModule: 'study_quiz',
    sourceRecordId: 'q1',
    detailedCategory: 'conceptual_misunderstanding',
    subjectCode: 'DBMS',
    topicId: 'top_norm',
    conceptName: 'BCNF',
    title: 'Normalization error',
    rootCauseSummary: 'Confused transitive vs partial dependency',
    rootCauseConfidence: 'confirmed_root_cause',
    isAiGeneratedCause: true,
    userConfirmedCause: false,
  });
  store = aiGuess.store;
  // Downgraded from confirmed_root_cause to probable_cause
  assert.equal(aiGuess.record.rootCauseConfidence, 'probable_cause');

  // Similar title in a different topic/concept stays separate
  const unrelated = recordDetailedMistakeEvent(store, {
    eventId: 'ev_other',
    userId: 'u1',
    sourceModule: 'study_quiz',
    sourceRecordId: 'q2',
    detailedCategory: 'conceptual_misunderstanding',
    subjectCode: 'OS',
    topicId: 'top_deadlock',
    conceptName: 'Bankers Algorithm',
    title: 'Normalization error',
  });
  assert.equal(unrelated.store.records.length, 2);

  // User reclassifies and confirms
  store = reclassifyMistakeCategory(
    unrelated.store,
    aiGuess.record.id,
    'knowledge_gap',
    'Missing 3NF rule'
  );
  assert.equal(
    store.records.find((r) => r.id === aiGuess.record.id)?.rootCauseConfidence,
    'confirmed_root_cause'
  );
});

test('5-7. Correction strategy, multi-attempt resolution verification & reopening on recurrence', () => {
  let store = defaultMistakeMemoryStore();
  const cap = recordDetailedMistakeEvent(store, {
    eventId: 'ev_c1',
    userId: 'u1',
    sourceModule: 'exam_simulator',
    sourceRecordId: 'ex1',
    detailedCategory: 'conceptual_misunderstanding',
    subjectCode: 'DBMS',
    topicId: 'top_joins',
    conceptName: 'Outer Joins',
    title: 'Left vs Full Outer Join',
  });
  store = cap.store;
  store = setMistakeCorrectionStrategy(store, cap.record.id, {
    methodText: 'Draw Venn diagram of null-padded rows before writing SQL',
    practiceSuggestion: 'Solve 3 join queries',
  });

  // Reading explanation alone does NOT resolve
  const readOnly = verifyMistakeCorrectionAttempt(store, cap.record.id, {
    readingExplanationOnly: true,
    independentAttemptCorrect: true,
  });
  assert.equal(readOnly.resolved, false);

  // First independent correct attempt -> verification_pending (needs 2 for conceptual)
  const v1 = verifyMistakeCorrectionAttempt(store, cap.record.id, {
    independentAttemptCorrect: true,
  });
  store = v1.store;
  assert.equal(v1.resolved, false);
  assert.equal(v1.newState, 'verification_pending');

  // Second independent correct attempt -> resolved!
  const v2 = verifyMistakeCorrectionAttempt(store, cap.record.id, {
    independentAttemptCorrect: true,
  });
  store = v2.store;
  assert.equal(v2.resolved, true);
  assert.equal(v2.newState, 'resolved');

  // Same error pattern returns -> reopened!
  const recur = recordDetailedMistakeEvent(store, {
    eventId: 'ev_c2',
    userId: 'u1',
    sourceModule: 'exam_simulator',
    sourceRecordId: 'ex2',
    detailedCategory: 'conceptual_misunderstanding',
    subjectCode: 'DBMS',
    topicId: 'top_joins',
    conceptName: 'Outer Joins',
    title: 'Left vs Full Outer Join',
  });
  assert.equal(recur.reopened, true);
  assert.equal(recur.record.resolutionState, 'reopened');
  assert.equal(recur.record.reopenCount, 1);
});

test('8-12. Study OS & Unified Memory sync, advisory suggestions, analytics & multi-device merge', () => {
  let store = defaultMistakeMemoryStore();
  const cap = recordDetailedMistakeEvent(store, {
    eventId: 'ev_m1',
    userId: 'u1',
    sourceModule: 'study_quiz',
    sourceRecordId: 'q1',
    detailedCategory: 'recall_failure',
    subjectCode: 'OS',
    topicId: 'top_sched',
    conceptName: 'CFS',
    title: 'Virtual runtime formula',
  });
  store = cap.store;

  let unified = createUnifiedMemoryStore('u1');
  unified = syncMistakeToUnifiedMemory(cap.record, unified, 'u1');
  assert.equal(unified.episodic.length, 1);
  assert.equal(Object.keys(unified.learning).length, 1);

  const suggestions = buildMistakeMissionSuggestions({ store });
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].canOverrideStudySequence, false);
  assert.equal(suggestions[0].createsDuplicateTasks, false);
  assert.equal(suggestions[0].canMutateRotationCursor, false);
  assert.equal(suggestions[0].canMarkTaskComplete, false);
  assert.equal(suggestions[0].canAwardXpOrCoins, false);
  assert.equal(suggestions[0].penalizesUserRank, false);

  const analytics = computeMistakeAnalytics(store);
  assert.equal(analytics.unresolved.length, 1);

  // Multi-device merge
  const remote = recordDetailedMistakeEvent(store, {
    eventId: 'ev_m2',
    userId: 'u1',
    sourceModule: 'study_quiz',
    sourceRecordId: 'q2',
    detailedCategory: 'recall_failure',
    subjectCode: 'OS',
    topicId: 'top_sched',
    conceptName: 'CFS',
    title: 'Virtual runtime formula',
  }).store;

  const merged = mergeMistakeMemoryStores(store, remote);
  assert.equal(merged.records.length, 1);
  assert.equal(merged.records[0].occurrenceCount, 2);
});
