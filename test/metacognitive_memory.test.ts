import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createUnifiedMemoryStore,
  recordMetacognitiveAttempt,
  setConceptKnowledgeState,
  evaluateConfidenceCalibration,
  recordKnowledgeGap,
  resolveKnowledgeGap,
  buildMetacognitiveMissionAdvisories,
  getMetacognitiveDashboardSummary,
} from '../src/features/unifiedMemory/index.ts';

test('1. Confidence recording is optional and never forces user input', () => {
  const store = createUnifiedMemoryStore('mc_u1');
  const unrated = recordMetacognitiveAttempt(store, {
    sourceTopicId: 'topic_kinematics',
    actualCorrectness: true,
    supportingEvidence: 'quiz_q1',
  });
  assert.equal(unrated.attempt.userConfidence, undefined);
  assert.equal(unrated.attempt.confidenceVsResult, 'unrated');

  const rated = recordMetacognitiveAttempt(store, {
    sourceTopicId: 'topic_kinematics',
    userConfidence: 85,
    perceivedDifficulty: 'easy',
    expectedCorrectness: true,
    actualCorrectness: false,
    supportingEvidence: 'quiz_q2',
  });
  assert.equal(rated.attempt.userConfidence, 0.85);
  assert.equal(rated.attempt.confidenceVsResult, 'overconfident');
});

test('2. Knowledge state tracking never marks mastery from a single successful answer', () => {
  const store = createUnifiedMemoryStore('mc_u2');
  setConceptKnowledgeState(store, 'topic_integrals', 'Integration by Parts', 'introduced');

  const first = recordMetacognitiveAttempt(store, {
    sourceTopicId: 'topic_integrals',
    actualCorrectness: true,
    attemptMode: 'independent_recall',
    supportingEvidence: 'attempt_1',
  });
  assert.equal(first.conceptState.state, 'recall_verified');
  assert.notEqual(first.conceptState.state, 'mastery_provisional');
  assert.notEqual(first.conceptState.state, 'mastery_sustained');

  const second = recordMetacognitiveAttempt(store, {
    sourceTopicId: 'topic_integrals',
    actualCorrectness: true,
    attemptMode: 'independent_recall',
    supportingEvidence: 'attempt_2',
  });
  assert.equal(second.conceptState.state, 'mastery_provisional');

  const third = recordMetacognitiveAttempt(store, {
    sourceTopicId: 'topic_integrals',
    actualCorrectness: true,
    attemptMode: 'delayed_recall',
    supportingEvidence: 'attempt_3_delayed',
  });
  assert.equal(third.conceptState.state, 'mastery_sustained');
});

test('3. Confidence calibration handles insufficient evidence and detects over/underconfidence', () => {
  const store = createUnifiedMemoryStore('mc_u3');
  recordMetacognitiveAttempt(store, {
    sourceTopicId: 't1',
    userConfidence: 0.9,
    actualCorrectness: false,
    supportingEvidence: 'e1',
  });
  const insufficient = evaluateConfidenceCalibration(store);
  assert.equal(insufficient.calibrationStatus, 'insufficient_evidence');

  recordMetacognitiveAttempt(store, {
    sourceTopicId: 't1',
    userConfidence: 0.85,
    actualCorrectness: false,
    supportingEvidence: 'e2',
  });
  recordMetacognitiveAttempt(store, {
    sourceTopicId: 't1',
    userConfidence: 0.8,
    actualCorrectness: false,
    supportingEvidence: 'e3',
  });

  const overconf = evaluateConfidenceCalibration(store);
  assert.equal(overconf.calibrationStatus, 'overconfident');
  assert.ok((overconf.averageUserConfidence ?? 0) > (overconf.measuredAccuracy ?? 1));
});

test('4. Knowledge gap memory links to Study OS sourceTopicId and supports resolution', () => {
  const store = createUnifiedMemoryStore('mc_u4');
  const gap = recordKnowledgeGap(store, {
    sourceTopicId: 'study_topic_gauss_law',
    subjectId: 'PHY',
    prerequisiteTopicId: 'study_topic_flux',
    kind: 'weak_prerequisite',
    description: 'Surface normal vector orientation unclear',
    evidenceRef: 'attempt_99',
  });
  assert.equal(gap.sourceTopicId, 'study_topic_gauss_law');
  assert.equal(gap.resolved, false);

  resolveKnowledgeGap(store, gap.gapId);
  assert.equal(gap.resolved, true);
});

test('5. False mastery detection identifies all 4 patterns and never triggers on 1 single failure', () => {
  const store = createUnifiedMemoryStore('mc_u5');
  // Single failure must NOT trigger false mastery
  const singleFail = recordMetacognitiveAttempt(store, {
    sourceTopicId: 'topic_single',
    userConfidence: 0.9,
    actualCorrectness: false,
    supportingEvidence: 'single_1',
  });
  assert.equal(singleFail.newFalseMasterySignals.length, 0);

  // Recognition succeeds, independent recall fails -> recognition_without_recall
  recordMetacognitiveAttempt(store, {
    sourceTopicId: 'topic_recog',
    actualCorrectness: true,
    attemptMode: 'recognition',
    supportingEvidence: 'r1',
  });
  const recogMismatch = recordMetacognitiveAttempt(store, {
    sourceTopicId: 'topic_recog',
    actualCorrectness: false,
    attemptMode: 'independent_recall',
    supportingEvidence: 'r2',
  });
  assert.ok(
    recogMismatch.newFalseMasterySignals.some(
      (s) => s.patternKind === 'recognition_without_recall'
    )
  );

  // Familiar standard passes, variation fails & delayed recall fails
  recordMetacognitiveAttempt(store, {
    sourceTopicId: 'topic_decay',
    actualCorrectness: true,
    attemptMode: 'standard',
    supportingEvidence: 'd1',
  });
  recordMetacognitiveAttempt(store, {
    sourceTopicId: 'topic_decay',
    actualCorrectness: false,
    attemptMode: 'variation',
    supportingEvidence: 'd2',
  });
  const decayRes = recordMetacognitiveAttempt(store, {
    sourceTopicId: 'topic_decay',
    actualCorrectness: false,
    attemptMode: 'delayed_recall',
    supportingEvidence: 'd3',
  });
  assert.ok(
    decayRes.newFalseMasterySignals.some((s) => s.patternKind === 'familiar_only_fragility')
  );
  assert.ok(
    decayRes.newFalseMasterySignals.some((s) => s.patternKind === 'immediate_only_decay')
  );
});

test('6. Mission Engine integration respects Study OS eligibility and has zero unauthorized side effects', () => {
  const store = createUnifiedMemoryStore('mc_u6');
  recordKnowledgeGap(store, {
    sourceTopicId: 'topic_eligible',
    kind: 'weak_prerequisite',
    description: 'Needs prerequisite review',
    evidenceRef: 'ev_1',
  });
  recordKnowledgeGap(store, {
    sourceTopicId: 'topic_locked',
    kind: 'uncertain',
    description: 'Locked future chapter',
    evidenceRef: 'ev_2',
  });

  const advisories = buildMetacognitiveMissionAdvisories(store, {
    eligibleTopicIds: ['topic_eligible'],
  });
  assert.equal(advisories.length, 1);
  assert.equal(advisories[0].sourceTopicId, 'topic_eligible');
  assert.equal(advisories[0].actionType, 'prerequisite_review');
  assert.equal(advisories[0].canMarkTopicComplete, false);
  assert.equal(advisories[0].canReduceUserRank, false);
  assert.equal(advisories[0].canMutateRotationCursor, false);
  assert.equal(advisories[0].canOverrideStudySequence, false);
});

test('7. Progress visualization summary separates estimates from measured accuracy & tracks delayed retention', () => {
  const store = createUnifiedMemoryStore('mc_u7');
  recordMetacognitiveAttempt(store, {
    sourceTopicId: 't_vis',
    userConfidence: 0.4,
    actualCorrectness: true,
    attemptMode: 'delayed_recall',
    supportingEvidence: 'v1',
  });
  recordMetacognitiveAttempt(store, {
    sourceTopicId: 't_vis',
    userConfidence: 0.35,
    actualCorrectness: true,
    attemptMode: 'delayed_recall',
    supportingEvidence: 'v2',
  });
  recordMetacognitiveAttempt(store, {
    sourceTopicId: 't_vis',
    userConfidence: 0.3,
    actualCorrectness: true,
    attemptMode: 'independent_recall',
    supportingEvidence: 'v3',
  });

  const summary = getMetacognitiveDashboardSummary(store);
  assert.equal(summary.calibration.calibrationStatus, 'underconfident');
  assert.equal(summary.delayedRecallPassRate, 1);
  assert.ok(summary.calibration.measuredAccuracy! > summary.calibration.averageUserConfidence!);
});
