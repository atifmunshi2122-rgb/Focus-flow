import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createUnifiedMemoryStore,
  buildErrorFingerprint,
  recordNearMissOrSelfCorrected,
  scheduleDelayedMistakeVerification,
  recordDelayedVerificationPractice,
  trackFailedCorrectionStrategy,
  scheduleBalancedMistakeRevisions,
  setContextualPreference,
  resolveContextualPreferences,
  setPersonalBoundary,
  enforcePersonalBoundaries,
  recordDecisionContext,
  updateDecisionStatus,
  recordSuccessEvidence,
  detectBehaviourPatterns,
  respondToBehaviourPattern,
  detectPersonalChange,
  linkCrossMemoryRecords,
  buildSafeMemoryRecommendations,
} from '../src/features/unifiedMemory/index.ts';

test('1. Error fingerprinting separates distinct root causes on answer collisions & preserves refs', () => {
  const store = createUnifiedMemoryStore('user_1');
  const fpA = buildErrorFingerprint(store, {
    errorNature: 'conceptual',
    subjectId: 'PHY',
    topicId: 'kinematics',
    observedAnswer: '-9.8',
    rootCause: 'Inverted upward sign convention',
    questionRef: 'q_101',
    attemptRef: 'att_1',
  });
  const fpB = buildErrorFingerprint(store, {
    errorNature: 'calculation',
    subjectId: 'PHY',
    topicId: 'kinematics',
    observedAnswer: '-9.8',
    rootCause: 'Arithmetic subtraction slip',
    questionRef: 'q_102',
    attemptRef: 'att_2',
  });

  assert.notEqual(fpA.fingerprintId, fpB.fingerprintId);
  assert.equal(fpA.questionRef, 'q_101');
  assert.equal(fpB.attemptRef, 'att_2');
  assert.ok(fpA.collisionSafeKeys.includes(fpB.fingerprintId));
});

test('2. Near-miss and self-corrected errors do not create permanent negative classifications', () => {
  const store = createUnifiedMemoryStore('user_2');
  const nm = recordNearMissOrSelfCorrected(store, {
    topicId: 'algebra',
    questionRef: 'q_12',
    selfCorrected: true,
    errorNature: 'careless',
    note: 'Caught sign slip before submitting',
  });

  assert.equal(nm.selfCorrected, true);
  assert.equal(store.mistakeContexts?.nearMisses.length, 1);
  assert.equal(Object.keys(store.mistakeContexts?.fingerprints ?? {}).length, 0);
});

test('3. Delayed verification rejects immediate assisted correction as long-term mastery', () => {
  const store = createUnifiedMemoryStore('user_3');
  const t0 = '2026-12-20T10:00:00.000Z';
  const fp = buildErrorFingerprint(
    store,
    {
      errorNature: 'application',
      topicId: 'calculus',
      observedAnswer: '2x',
      rootCause: 'Forgot chain rule inner derivative',
    },
    t0
  );

  scheduleDelayedMistakeVerification(store, fp.fingerprintId, 48, t0);
  assert.equal(fp.delayedVerificationStatus, 'scheduled');

  // Immediate/assisted correction does not pass
  recordDelayedVerificationPractice(store, fp.fingerprintId, true, false, '2026-12-20T10:15:00.000Z');
  assert.equal(fp.delayedVerificationStatus, 'scheduled');

  // Independent practice after 48h passes
  recordDelayedVerificationPractice(store, fp.fingerprintId, true, true, '2026-12-22T11:00:00.000Z');
  assert.equal(fp.delayedVerificationStatus, 'passed');
});

test('4. Failed correction strategies are tracked and surfaced to avoid repeating them', () => {
  const store = createUnifiedMemoryStore('user_4');
  const fp = buildErrorFingerprint(store, {
    errorNature: 'recall',
    topicId: 'organic_chem',
    observedAnswer: 'SN1',
    rootCause: 'Confused polar aprotic solvent effect',
  });

  trackFailedCorrectionStrategy(store, fp.fingerprintId, 'passive_reread');
  const revisions = scheduleBalancedMistakeRevisions(store);
  assert.equal(revisions.length, 1);
  assert.deepEqual(revisions[0].avoidStrategyIds, ['passive_reread']);
});

test('5. Balanced mistake revision scheduling caps per-topic and total prominence', () => {
  const store = createUnifiedMemoryStore('user_5');
  for (let i = 0; i < 6; i += 1) {
    buildErrorFingerprint(store, {
      errorNature: 'conceptual',
      topicId: 'electrostatics',
      observedAnswer: `ans_${i}`,
      rootCause: `cause_${i}`,
    });
  }
  buildErrorFingerprint(store, {
    errorNature: 'application',
    topicId: 'optics',
    observedAnswer: 'ans_opt',
    rootCause: 'cause_opt',
  });

  const plan = scheduleBalancedMistakeRevisions(store, { maxTotal: 4, maxPerTopic: 2 });
  assert.ok(plan.length <= 4);
  const electroCount = plan.filter((p) => p.topicId === 'electrostatics').length;
  assert.ok(electroCount <= 2);
});

test('6. Contextual preferences respect scope and block unjustified global promotion', () => {
  const store = createUnifiedMemoryStore('user_6');
  const inferredGlobalAttempt = setContextualPreference(store, {
    key: 'explanation_depth',
    value: 'short',
    scope: 'global',
    origin: 'inferred',
    confirmationStatus: 'unconfirmed',
  });
  // Must not be promoted to global without justification
  assert.notEqual(inferredGlobalAttempt.scope, 'global');

  setContextualPreference(store, {
    key: 'explanation_depth',
    value: 'detailed',
    scope: 'new_topic',
    origin: 'explicit',
    confirmationStatus: 'confirmed',
  });
  setContextualPreference(store, {
    key: 'explanation_depth',
    value: 'short',
    scope: 'revision',
    origin: 'explicit',
    confirmationStatus: 'confirmed',
  });

  const newTopicPrefs = resolveContextualPreferences(store, { scope: 'new_topic' });
  const revisionPrefs = resolveContextualPreferences(store, { scope: 'revision' });
  assert.equal(newTopicPrefs[0].value, 'detailed');
  assert.equal(revisionPrefs[0].value, 'short');
});

test('7. Personal boundaries cannot be overridden by inferred preferences or AI recommendations', () => {
  const store = createUnifiedMemoryStore('user_7');
  setPersonalBoundary(store, {
    kind: 'dnd_period',
    label: 'Night Rest',
    rule: 'No reminders or recommendations between 22:00 and 07:00',
    hardBoundary: true,
    startHour: 22,
    endHour: 7,
  });
  setPersonalBoundary(store, {
    kind: 'rejected_recommendation_style',
    label: 'No aggressive nudges',
    rule: 'Reject guilt-based or urgent countdown styles',
    hardBoundary: true,
    blockedValues: ['aggressive_nudge'],
  });

  const nightEval = enforcePersonalBoundaries(store, { hour: 23 });
  assert.equal(nightEval.allowed, false);
  assert.equal(nightEval.violatedBoundaries.length, 1);

  const styleEval = enforcePersonalBoundaries(store, {
    hour: 14,
    recommendationStyle: 'aggressive_nudge',
  });
  assert.equal(styleEval.allowed, false);
});

test('8. Decision context memory preserves user rationale without inventing reasons', () => {
  const store = createUnifiedMemoryStore('user_8');
  const decWithoutReason = recordDecisionContext(store, {
    decision: 'Pause Chemistry Olympiad prep for 2 weeks',
    relatedGoalId: 'goal_midterms',
  });
  assert.equal(decWithoutReason.userRationale, '');

  const decWithReason = recordDecisionContext(store, {
    decision: 'Switch morning block to Physics',
    userRationale: 'Higher energy in morning for derivations',
  });
  updateDecisionStatus(store, decWithReason.decisionId, 'superseded', 'Moved to weekend');
  assert.equal(decWithReason.status, 'superseded');
  assert.equal(decWithReason.userRationale, 'Higher energy in morning for derivations');
  assert.equal(decWithReason.changes.length, 1);
});

test('9. Success memory distinguishes one-time success from repeatable patterns', () => {
  const store = createUnifiedMemoryStore('user_9');
  const first = recordSuccessEvidence(store, {
    category: 'study_method',
    title: 'Active recall before checking notes',
    strategyKey: 'active_recall_first',
    evidenceRef: 'sess_1',
    userApproved: true,
  });
  assert.equal(first.maturity, 'one_time_success');

  const second = recordSuccessEvidence(store, {
    category: 'study_method',
    title: 'Active recall before checking notes',
    strategyKey: 'active_recall_first',
    evidenceRef: 'sess_2',
  });
  assert.equal(second.maturity, 'repeatable_pattern');
  assert.equal(second.verifiedCount, 2);
});

test('10. Behaviour pattern detection requires sufficient history, marks correlationOnly, blocks labels, detects staleness', () => {
  const store = createUnifiedMemoryStore('user_10');
  const patterns = detectBehaviourPatterns(
    store,
    [
      {
        patternKey: 'late_night_skip',
        description: 'User is a lazy procrastinator at night',
        domain: 'study',
        eventRef: 'ev_1',
        observedAt: '2026-11-01T22:00:00.000Z',
      },
      {
        patternKey: 'late_night_skip',
        description: 'User is a lazy procrastinator at night',
        domain: 'study',
        eventRef: 'ev_2',
        observedAt: '2026-11-02T22:00:00.000Z',
      },
      {
        patternKey: 'late_night_skip',
        description: 'User is a lazy procrastinator at night',
        domain: 'study',
        eventRef: 'ev_3',
        observedAt: '2026-11-03T22:00:00.000Z',
      },
      {
        patternKey: 'too_few',
        description: 'Single event',
        domain: 'habit',
        eventRef: 'ev_4',
        observedAt: '2026-12-27T10:00:00.000Z',
      },
    ],
    { minSampleSize: 3, staleAfterDays: 21 },
    '2026-12-28T10:00:00.000Z'
  );

  assert.equal(patterns.length, 1);
  assert.equal(patterns[0].correlationOnly, true);
  assert.equal(patterns[0].status, 'stale');
  assert.ok(!patterns[0].description.toLowerCase().includes('lazy'));
  assert.ok(!patterns[0].description.toLowerCase().includes('procrastinator'));
});

test('11. User can reject or correct detected behaviour patterns without being overwritten', () => {
  const store = createUnifiedMemoryStore('user_11');
  const pats = detectBehaviourPatterns(store, [
    { patternKey: 'morning_focus', description: 'Higher focus in morning', domain: 'focus', eventRef: 'e1', observedAt: '2026-12-26T09:00:00Z' },
    { patternKey: 'morning_focus', description: 'Higher focus in morning', domain: 'focus', eventRef: 'e2', observedAt: '2026-12-27T09:00:00Z' },
    { patternKey: 'morning_focus', description: 'Higher focus in morning', domain: 'focus', eventRef: 'e3', observedAt: '2026-12-28T09:00:00Z' },
  ]);
  const updated = respondToBehaviourPattern(store, pats[0].patternId, 'reject', 'Not true on weekends');
  assert.equal(updated?.status, 'rejected');
  assert.equal(updated?.userCorrectionNote, 'Not true on weekends');

  // Re-running detection does not overwrite rejected status
  const after = detectBehaviourPatterns(store, [
    { patternKey: 'morning_focus', description: 'Higher focus in morning', domain: 'focus', eventRef: 'e4', observedAt: '2026-12-28T10:00:00Z' },
    { patternKey: 'morning_focus', description: 'Higher focus in morning', domain: 'focus', eventRef: 'e5', observedAt: '2026-12-28T11:00:00Z' },
    { patternKey: 'morning_focus', description: 'Higher focus in morning', domain: 'focus', eventRef: 'e6', observedAt: '2026-12-28T12:00:00Z' },
  ]);
  assert.equal(after[0].status, 'rejected');
});

test('12. Personal change detection asks confirmation on ambiguous changes and applies explicit instructions', () => {
  const store = createUnifiedMemoryStore('user_12');
  const ambiguous = detectPersonalChange(store, {
    fieldKey: 'daily_study_target_mins',
    previousValue: 120,
    observedValue: 60,
    conflictsWithExisting: true,
    sampleCount: 2,
  });
  assert.equal(ambiguous.ambiguous, true);
  assert.equal(ambiguous.requiresUserConfirmation, true);
  assert.equal(ambiguous.applied, false);

  const explicit = detectPersonalChange(store, {
    fieldKey: 'daily_study_target_mins',
    previousValue: 120,
    observedValue: 90,
    explicitUserInstruction: true,
  });
  assert.equal(explicit.applied, true);
  assert.equal(explicit.requiresUserConfirmation, false);
});

test('13. Cross-memory links preserve independent provenance across memory layers', () => {
  const store = createUnifiedMemoryStore('user_13');
  const fp = buildErrorFingerprint(store, {
    errorNature: 'conceptual',
    topicId: 'thermo',
    observedAnswer: 'dQ = 0',
    rootCause: 'Confused isothermal with adiabatic',
  });
  const suc = recordSuccessEvidence(store, {
    category: 'correction_strategy',
    title: 'Draw PV diagram first',
    strategyKey: 'pv_diagram_first',
    evidenceRef: 'rev_1',
  });

  const link = linkCrossMemoryRecords(store, {
    fromKind: 'success',
    fromId: suc.successId,
    toKind: 'mistake',
    toId: fp.fingerprintId,
    relationship: 'mitigates',
    provenanceNote: 'PV diagram resolved isothermal vs adiabatic confusion',
  });

  assert.equal(store.crossMemoryLinks?.length, 1);
  assert.equal(link.relationship, 'mitigates');
  assert.ok(store.mistakeContexts?.fingerprints[fp.fingerprintId]);
  assert.ok(store.successMemories?.[suc.successId]);
});

test('14. Safe memory recommendations explain evidence, respect boundaries, and stay strictly read-only', () => {
  const store = createUnifiedMemoryStore('user_14');
  recordSuccessEvidence(store, {
    category: 'revision_approach',
    title: '20-min spaced recall',
    strategyKey: 'spaced_recall_20',
    evidenceRef: 'r1',
  });
  recordSuccessEvidence(store, {
    category: 'revision_approach',
    title: '20-min spaced recall',
    strategyKey: 'spaced_recall_20',
    evidenceRef: 'r2',
  });
  setPersonalBoundary(store, {
    kind: 'dnd_period',
    label: 'Sleep DND',
    rule: 'No suggestions after 22:00',
    hardBoundary: true,
    startHour: 22,
    endHour: 7,
  });

  const blockedAtNight = buildSafeMemoryRecommendations(store, { scope: 'global', hour: 23 });
  assert.equal(blockedAtNight.length, 0);

  const recs = buildSafeMemoryRecommendations(store, { scope: 'global', hour: 15 });
  assert.equal(recs.length, 1);
  assert.equal(recs[0].epistemicStatus, 'verified_fact');
  assert.equal(recs[0].isSuggestionOnly, true);
  assert.equal(recs[0].canMutateSourceCompletion, false);
  assert.equal(recs[0].canMutateRotationCursor, false);
  assert.equal(recs[0].canAwardRewards, false);
  assert.ok(recs[0].evidenceRefs.includes('r1'));
});
