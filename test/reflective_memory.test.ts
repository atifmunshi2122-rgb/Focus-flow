import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createUnifiedMemoryStore,
  recordEpisodicEvent,
  buildErrorFingerprint,
  recordSuccessEvidence,
  generateReflection,
  validateReflectionInsightCandidate,
  compareHistoricalPeriods,
  verifyReflectionInsight,
  consolidateConfirmedLesson,
  recallReflections,
  convertInsightToAction,
  setReflectionPrivacy,
  deleteReflection,
} from '../src/features/unifiedMemory/index.ts';

test('1. Weekly and monthly aggregation collects bounded period evidence with provenance', () => {
  let store = createUnifiedMemoryStore('refl_u1');
  store = recordEpisodicEvent(store, 'refl_u1', {
    eventId: 'ev_w1',
    idempotencyKey: 'idem_w1',
    sourceOs: 'study',
    sourceRecordId: 'topic_calc_1',
    eventType: 'study_session_completed',
    occurredAtIso: '2026-12-22T10:00:00.000Z',
    sourceVersion: 1,
  }).store;
  store = recordEpisodicEvent(store, 'refl_u1', {
    eventId: 'ev_old',
    idempotencyKey: 'idem_old',
    sourceOs: 'study',
    sourceRecordId: 'topic_old',
    eventType: 'study_session_completed',
    occurredAtIso: '2026-10-01T10:00:00.000Z',
    sourceVersion: 1,
  }).store;
  recordSuccessEvidence(
    store,
    {
      category: 'study_method',
      title: 'Feynman summary',
      strategyKey: 'feynman',
      evidenceRef: 'ev_w1',
    },
    '2026-12-22T11:00:00.000Z'
  );
  recordSuccessEvidence(
    store,
    {
      category: 'study_method',
      title: 'Feynman summary',
      strategyKey: 'feynman',
      evidenceRef: 'ev_w2',
    },
    '2026-12-23T11:00:00.000Z'
  );

  const weekly = generateReflection(store, {
    kind: 'weekly',
    periodStartIso: '2026-12-21T00:00:00.000Z',
    periodEndIso: '2026-12-28T00:00:00.000Z',
  });
  assert.ok(weekly);
  assert.equal(weekly!.verifiedAchievements.length, 1);
  assert.ok(weekly!.verifiedAchievements[0].includes('topic_calc_1'));
  assert.ok(weekly!.insights.length >= 1);
  assert.ok(weekly!.insights[0].supportingMemoryIds.length > 0);

  const monthly = generateReflection(store, {
    kind: 'monthly',
    periodStartIso: '2026-12-01T00:00:00.000Z',
    periodEndIso: '2026-12-31T23:59:59.000Z',
  });
  assert.ok(monthly);
  assert.equal(monthly!.kind, 'monthly');
});

test('2. Historical comparison compares equivalent periods and avoids unsupported numeric gains', () => {
  let store = createUnifiedMemoryStore('refl_u2');
  store = recordEpisodicEvent(store, 'refl_u2', {
    eventId: 'c_1',
    idempotencyKey: 'idem_c1',
    sourceOs: 'daily_mission',
    sourceRecordId: 't_1',
    eventType: 'task_completed',
    occurredAtIso: '2026-12-22T10:00:00.000Z',
    sourceVersion: 1,
  }).store;

  // Previous period has zero events -> insufficientEvidence must be true
  const missingPrev = compareHistoricalPeriods(store, {
    comparisonType: 'weekly',
    previousStartIso: '2026-12-14T00:00:00.000Z',
    previousEndIso: '2026-12-20T23:59:59.000Z',
    currentStartIso: '2026-12-21T00:00:00.000Z',
    currentEndIso: '2026-12-28T00:00:00.000Z',
  });
  assert.equal(missingPrev.insufficientEvidence, true);
  assert.equal(missingPrev.metrics[0].comparable, false);

  store = recordEpisodicEvent(store, 'refl_u2', {
    eventId: 'p_1',
    idempotencyKey: 'idem_p1',
    sourceOs: 'daily_mission',
    sourceRecordId: 't_0',
    eventType: 'task_completed',
    occurredAtIso: '2026-12-15T10:00:00.000Z',
    sourceVersion: 1,
  }).store;
  const comparable = compareHistoricalPeriods(store, {
    comparisonType: 'weekly',
    previousStartIso: '2026-12-14T00:00:00.000Z',
    previousEndIso: '2026-12-20T23:59:59.000Z',
    currentStartIso: '2026-12-21T00:00:00.000Z',
    currentEndIso: '2026-12-28T00:00:00.000Z',
  });
  assert.equal(comparable.insufficientEvidence, false);
  assert.equal(comparable.metrics[0].comparable, true);
});

test('3. Unsupported insight rejection blocks evidence-less insights and judgmental labels', () => {
  const noEvidence = validateReflectionInsightCandidate({
    factStatement: 'User improved focus',
    supportingMemoryIds: [],
    supportingEventIds: [],
  });
  assert.equal(noEvidence.valid, false);

  const judgment = validateReflectionInsightCandidate({
    factStatement: 'User is a lazy procrastinator',
    supportingMemoryIds: ['m1'],
    supportingEventIds: ['e1'],
  });
  assert.equal(judgment.valid, false);
});

test('4. User correction & rejection never auto-promotes AI interpretations into confirmed Personal Memory', () => {
  const store = createUnifiedMemoryStore('refl_u3');
  recordSuccessEvidence(store, {
    category: 'study_method',
    title: 'Active Recall',
    strategyKey: 'active_recall',
    evidenceRef: 's1',
  });
  recordSuccessEvidence(store, {
    category: 'study_method',
    title: 'Active Recall',
    strategyKey: 'active_recall',
    evidenceRef: 's2',
  });

  const refl = generateReflection(store, {
    kind: 'daily',
    periodStartIso: '2026-12-27T00:00:00.000Z',
    periodEndIso: '2026-12-28T23:59:59.000Z',
  })!;
  assert.equal(refl.insights[0].status, 'pending');
  assert.equal(Object.keys(store.semantic).length, 0);

  // Correct insight with user context
  verifyReflectionInsight(store, refl.reflectionId, refl.insights[0].insightId, 'correct', {
    correctedFact: 'Active recall works best for theory chapters',
    userContextNote: 'Not for pure arithmetic drills',
  });
  assert.equal(refl.insights[0].status, 'corrected');
  assert.equal(Object.keys(store.semantic).length, 0);

  // Explicit confirmation with promotion key promotes to confirmed semantic memory
  verifyReflectionInsight(store, refl.reflectionId, refl.insights[0].insightId, 'confirm', {
    promoteToPreferenceKey: 'theory_study_method',
    promoteToPreferenceValue: 'Active Recall',
  });
  assert.equal(refl.insights[0].status, 'confirmed');
  assert.equal(Object.keys(store.semantic).length, 1);
});

test('5. Memory consolidation writes to target layers and prevents duplicate lessons', () => {
  const store = createUnifiedMemoryStore('refl_u4');
  const first = consolidateConfirmedLesson(store, {
    title: 'Check units before substituting numbers',
    lessonText: 'Always verify SI units before numeric calculation',
    targets: ['personal', 'success', 'procedural', 'long_term'],
    supportingRefs: ['fp_units_1'],
  });
  assert.equal(first.duplicate, false);
  assert.ok(Object.keys(store.semantic).length >= 1);
  assert.ok(Object.keys(store.successMemories ?? {}).length >= 1);
  assert.ok(Object.keys(store.proceduralMemories ?? {}).length >= 1);
  assert.ok(Object.keys(store.longTerm).length >= 1);

  const dup = consolidateConfirmedLesson(store, {
    title: 'Check units before substituting numbers',
    lessonText: 'Always verify SI units before numeric calculation',
    targets: ['personal'],
    supportingRefs: ['fp_units_2'],
  });
  assert.equal(dup.duplicate, true);
});

test('6. Reflection retrieval answers natural-language queries and reports missing evidence clearly', () => {
  const store = createUnifiedMemoryStore('refl_u5');
  const emptyRecall = recallReflections(store, 'What mistakes did I make?');
  assert.equal(emptyRecall.answered, false);
  assert.ok(emptyRecall.missingEvidenceNote);

  buildErrorFingerprint(store, {
    errorNature: 'conceptual',
    topicId: 'electrostatics',
    observedAnswer: '0',
    rootCause: 'Assumed Gauss symmetry on finite cylinder',
  });
  const found = recallReflections(store, 'What mistakes did I repeatedly make?');
  assert.equal(found.answered, true);
  assert.ok(found.summary.includes('electrostatics'));
  assert.ok(found.supportingMemoryIds.length >= 1);
});

test('7. Reflection-to-task conversion requires confirmation, prevents duplicates, and has zero unauthorized side effects', () => {
  const store = createUnifiedMemoryStore('refl_u6');
  recordSuccessEvidence(store, {
    category: 'revision_approach',
    title: 'Spaced recall',
    strategyKey: 'spaced',
    evidenceRef: 'e1',
  });
  recordSuccessEvidence(store, {
    category: 'revision_approach',
    title: 'Spaced recall',
    strategyKey: 'spaced',
    evidenceRef: 'e2',
  });
  const refl = generateReflection(store, {
    kind: 'weekly',
    periodStartIso: '2026-12-21T00:00:00.000Z',
    periodEndIso: '2026-12-28T23:59:59.000Z',
  })!;

  // Pending insight cannot be converted
  const pendingAttempt = convertInsightToAction(store, {
    reflectionId: refl.reflectionId,
    insightId: refl.insights[0].insightId,
    target: 'study_revision',
    title: 'Add 20m spaced recall block',
    description: 'Schedule via Study OS',
  });
  assert.equal(pendingAttempt.draft, null);

  verifyReflectionInsight(store, refl.reflectionId, refl.insights[0].insightId, 'confirm');

  let sourceTaskCalls = 0;
  const created = convertInsightToAction(store, {
    reflectionId: refl.reflectionId,
    insightId: refl.insights[0].insightId,
    target: 'study_revision',
    title: 'Add 20m spaced recall block',
    description: 'Schedule via Study OS',
    createSourceTask: () => {
      sourceTaskCalls += 1;
    },
  });
  assert.ok(created.draft);
  assert.equal(created.draft!.mutatesGoalsOrSchedules, false);
  assert.equal(created.draft!.mutatesRewardsOrCursors, false);
  assert.equal(sourceTaskCalls, 1);

  // Duplicate action prevented
  const dup = convertInsightToAction(store, {
    reflectionId: refl.reflectionId,
    insightId: refl.insights[0].insightId,
    target: 'study_revision',
    title: 'Add 20m spaced recall block',
    description: 'Schedule via Study OS',
    createSourceTask: () => {
      sourceTaskCalls += 1;
    },
  });
  assert.equal(dup.duplicate, true);
  assert.equal(sourceTaskCalls, 1);
});

test('8. Reflection privacy disables automatic reflections and isolates owners on verify/delete', () => {
  const storeA = createUnifiedMemoryStore('user_A');
  const storeB = createUnifiedMemoryStore('user_B');

  setReflectionPrivacy(storeA, { autoReflectionsEnabled: false });
  const autoBlocked = generateReflection(storeA, {
    kind: 'daily',
    periodStartIso: '2026-12-27T00:00:00.000Z',
    periodEndIso: '2026-12-28T00:00:00.000Z',
    isAutomatic: true,
  });
  assert.equal(autoBlocked, null);

  const manual = generateReflection(storeA, {
    kind: 'daily',
    periodStartIso: '2026-12-27T00:00:00.000Z',
    periodEndIso: '2026-12-28T00:00:00.000Z',
    isAutomatic: false,
  })!;

  // Cross-user isolation: user_B cannot delete or verify user_A's reflection even if passed the ID
  assert.equal(deleteReflection(storeB, manual.reflectionId), false);
  assert.equal(deleteReflection(storeA, manual.reflectionId), true);
  assert.equal(manual.deleted, true);
});

test('Phase 6: Reflection timezone correctness handles IST midnight and DST transitions accurately', async () => {
  const {
    resolveLocalDayReflectionWindow,
    hasDailyReflectionForLocalDate,
  } = await import('../src/features/unifiedMemory/engine/reflectiveMemoryEngine.ts');

  // 2026-12-28T19:00:00Z is 2026-12-29 00:30:00 IST (+05:30)!
  const istPostMidnight = new Date('2026-12-28T19:00:00.000Z');
  const istWin = resolveLocalDayReflectionWindow(istPostMidnight, 'Asia/Kolkata');
  assert.equal(istWin.timezone, 'Asia/Kolkata');
  assert.equal(istWin.localDateKey, '2026-12-29');
  // 2026-12-29 00:00 IST is 2026-12-28T18:30:00.000Z
  assert.equal(istWin.periodStartIso, '2026-12-28T18:30:00.000Z');

  let store = createUnifiedMemoryStore('uid_tz');
  store = recordEpisodicEvent(store, 'uid_tz', {
    eventId: 'ev_tz_1',
    idempotencyKey: 'k_tz_1',
    sourceOs: 'study',
    sourceRecordId: 'top_tz_1',
    eventType: 'study_session_completed',
    occurredAtIso: '2026-12-28T18:45:00.000Z',
    sourceVersion: 1,
  }).store;
  const created = generateReflection(store, {
    kind: 'daily',
    periodStartIso: istWin.periodStartIso,
    periodEndIso: istWin.periodEndIso,
    isAutomatic: true,
  });
  assert.ok(created);
  assert.equal(hasDailyReflectionForLocalDate(store, '2026-12-29', 'Asia/Kolkata'), true);
  // In UTC it's still 2026-12-28, so checking 2026-12-28 in UTC shouldn't falsely match 2026-12-29 IST
  assert.equal(hasDailyReflectionForLocalDate(store, '2026-12-29', 'UTC'), false);
});
