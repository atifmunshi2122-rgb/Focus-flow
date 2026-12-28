import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createUnifiedMemoryStore,
  recordEpisodicEvent,
  toggleMemoryLayerPause,
  classifyMemoryImportance,
  rebuildMetaMemoryIndex,
  queryMetaMemory,
  recordMemoryUtilityOutcome,
  evaluateMemoryRelevanceDecay,
  applyMetaMemoryFeedback,
  detectAndRecoverMetaMemory,
} from '../src/features/unifiedMemory/index.ts';

test('1. Importance classification never equates frequent access with permanent importance', () => {
  const highAccessWorking = classifyMemoryImportance({
    layer: 'working',
    accessCount: 999,
    relevantToActiveGoal: true,
    explicitlyConfirmed: false,
  });
  assert.equal(highAccessWorking.priority, 'temporary');

  const confirmedGoal = classifyMemoryImportance({
    layer: 'semantic',
    relevantToActiveGoal: true,
    explicitlyConfirmed: true,
    expectedFutureUsefulness: 0.9,
    accessCount: 1,
  });
  assert.equal(confirmedGoal.priority, 'critical');
});

test('2. Retrieval ranking orders by priority, importance, utility, and respects bounded limits', () => {
  const store = createUnifiedMemoryStore('mm_u2');
  store.semantic['sem_low'] = {
    id: 'sem_low',
    userId: 'mm_u2',
    key: 'k_low',
    label: 'Unconfirmed pref',
    value: 'v1',
    status: 'inferred_pending_confirmation',
    confidence: 0.4,
    observedCount: 1,
    sourceEvidenceIds: [],
    updatedAt: '2026-12-28T08:00:00.000Z',
    version: 1,
  };
  store.semantic['sem_crit'] = {
    id: 'sem_crit',
    userId: 'mm_u2',
    key: 'k_crit',
    label: 'Confirmed study goal',
    value: 'v2',
    status: 'confirmed',
    confidence: 1,
    observedCount: 3,
    lastConfirmedAtIso: '2026-12-28T08:00:00.000Z',
    sourceEvidenceIds: ['e1'],
    updatedAt: '2026-12-28T08:00:00.000Z',
    version: 1,
  };

  rebuildMetaMemoryIndex(store);
  const res = queryMetaMemory(store, 'mm_u2', { layer: 'semantic', limit: 2 });
  assert.equal(res.accessDenied, false);
  assert.equal(res.entries.length, 2);
  assert.equal(res.entries[0].memoryId, 'sem_crit');
});

test('3. Memory utility measurement separates retrieval count from actual usefulness', () => {
  const store = createUnifiedMemoryStore('mm_u3');
  store.semantic['sem_1'] = {
    id: 'sem_1',
    userId: 'mm_u3',
    key: 'k1',
    label: 'Pref 1',
    value: 'val',
    status: 'confirmed',
    confidence: 1,
    observedCount: 1,
    sourceEvidenceIds: [],
    updatedAt: '2026-12-28T08:00:00.000Z',
    version: 1,
  };
  rebuildMetaMemoryIndex(store);

  queryMetaMemory(store, 'mm_u3', { layer: 'semantic' });
  const afterRetrieve = store.metaMemory!.indexByMemoryId['sem_1'];
  assert.equal(afterRetrieve.retrievedCount, 1);
  // Retrieval alone does NOT mean usefulness
  assert.equal(afterRetrieve.utilityScore, 0);

  recordMemoryUtilityOutcome(store, 'sem_1', 'study_recommendation', true);
  assert.equal(afterRetrieve.helpedCount, 1);
  assert.equal(afterRetrieve.utilityScore, 1);
});

test('4. Relevance decay marks stale unconfirmed items while preserving historical memories', () => {
  const store = createUnifiedMemoryStore('mm_u4');
  store.semantic['sem_old'] = {
    id: 'sem_old',
    userId: 'mm_u4',
    key: 'old_pref',
    label: 'Old inferred pref',
    value: '30m',
    status: 'inferred_pending_confirmation',
    confidence: 0.5,
    observedCount: 1,
    sourceEvidenceIds: [],
    updatedAt: '2026-01-01T00:00:00.000Z',
    version: 1,
  };
  store.longTerm['lt_hist'] = {
    id: 'lt_hist',
    userId: 'mm_u4',
    kind: 'goal_milestone',
    title: 'Semester 1 Milestone',
    summaryText: 'Completed all calculus modules',
    sourceEventIds: ['e1', 'e2'],
    createdAtIso: '2026-01-01T00:00:00.000Z',
    refreshedAtIso: '2026-01-01T00:00:00.000Z',
    version: 1,
  };

  rebuildMetaMemoryIndex(store);
  const decay = evaluateMemoryRelevanceDecay(store, {
    staleAfterDays: 30,
    nowIso: '2026-12-28T00:00:00.000Z',
  });
  assert.ok(decay.staleIds.includes('sem_old'));
  assert.ok(decay.preservedHistoricalIds.includes('lt_hist'));
  assert.equal(store.metaMemory!.indexByMemoryId['lt_hist'].validityState, 'historical_preserved');
});

test('5. Index reconstruction and corrupted summary recovery never invent missing facts', () => {
  let store = createUnifiedMemoryStore('mm_u5');
  store = recordEpisodicEvent(store, 'mm_u5', {
    eventId: 'ev_rec_1',
    idempotencyKey: 'k1',
    sourceOs: 'study',
    sourceRecordId: 'topic_1',
    eventType: 'study_session_completed',
    occurredAtIso: '2026-12-25T10:00:00.000Z',
    sourceVersion: 1,
  }).store;
  store = recordEpisodicEvent(store, 'mm_u5', {
    eventId: 'ev_rec_2',
    idempotencyKey: 'k2',
    sourceOs: 'study',
    sourceRecordId: 'topic_2',
    eventType: 'study_session_completed',
    occurredAtIso: '2026-12-26T10:00:00.000Z',
    sourceVersion: 1,
  }).store;

  store.longTerm['lt_recoverable'] = {
    id: 'lt_recoverable',
    userId: 'mm_u5',
    kind: 'progress_summary',
    title: 'Weekly Study',
    summaryText: '[CORRUPTED]',
    sourceEventIds: ['ev_rec_1', 'ev_rec_2'],
    createdAtIso: '2026-12-26T12:00:00.000Z',
    refreshedAtIso: '2026-12-26T12:00:00.000Z',
    version: 1,
  };
  store.longTerm['lt_unrecoverable'] = {
    id: 'lt_unrecoverable',
    userId: 'mm_u5',
    kind: 'progress_summary',
    title: 'Missing Source',
    summaryText: '',
    sourceEventIds: ['nonexistent_ev'],
    createdAtIso: '2026-12-26T12:00:00.000Z',
    refreshedAtIso: '2026-12-26T12:00:00.000Z',
    version: 1,
  };

  // Corrupt/clear index checksum
  rebuildMetaMemoryIndex(store);
  store.metaMemory!.indexChecksum = 'tampered_checksum';

  const report = detectAndRecoverMetaMemory(store);
  assert.equal(report.corruptedIndexesDetected, true);
  assert.ok(report.recoveredSummaryIds.includes('lt_recoverable'));
  assert.ok(report.unrecoverableSummaryIds.includes('lt_unrecoverable'));
  assert.ok(store.longTerm['lt_recoverable'].summaryText.includes('Recovered summary from 2 verified events'));
  assert.equal(store.longTerm['lt_unrecoverable'].summaryText, '');
});

test('6. User feedback updates validity, importance override, and purpose exclusions', () => {
  const store = createUnifiedMemoryStore('mm_u6');
  store.semantic['sem_fb'] = {
    id: 'sem_fb',
    userId: 'mm_u6',
    key: 'k_fb',
    label: 'Pref',
    value: 'val',
    status: 'confirmed',
    confidence: 1,
    observedCount: 1,
    sourceEvidenceIds: [],
    updatedAt: '2026-12-28T08:00:00.000Z',
    version: 1,
  };
  rebuildMetaMemoryIndex(store);

  applyMetaMemoryFeedback(store, 'sem_fb', 'do_not_use_for_purpose', {
    purposeTag: 'exam_scheduling',
  });
  const blockedForExam = queryMetaMemory(store, 'mm_u6', {
    layer: 'semantic',
    purposeTag: 'exam_scheduling',
  });
  assert.equal(blockedForExam.entries.length, 0);

  applyMetaMemoryFeedback(store, 'sem_fb', 'incorrect');
  const afterIncorrect = queryMetaMemory(store, 'mm_u6', { layer: 'semantic' });
  assert.equal(afterIncorrect.entries.length, 0);
});

test('7. Priority never overrides privacy pauses, deletions, or cross-user isolation', () => {
  let store = createUnifiedMemoryStore('mm_u7');
  store.semantic['sem_crit'] = {
    id: 'sem_crit',
    userId: 'mm_u7',
    key: 'crit',
    label: 'Critical Pref',
    value: 'val',
    status: 'confirmed',
    confidence: 1,
    observedCount: 1,
    sourceEvidenceIds: [],
    updatedAt: '2026-12-28T08:00:00.000Z',
    version: 1,
  };
  rebuildMetaMemoryIndex(store);
  applyMetaMemoryFeedback(store, 'sem_crit', 'important');

  // Cross-user isolation
  const crossUser = queryMetaMemory(store, 'attacker_uid', { layer: 'semantic' });
  assert.equal(crossUser.accessDenied, true);
  assert.equal(crossUser.entries.length, 0);

  // Privacy pause overrides critical/high priority
  store = toggleMemoryLayerPause(store, 'mm_u7', 'semantic');
  const pausedRes = queryMetaMemory(store, 'mm_u7', { layer: 'semantic' });
  assert.equal(pausedRes.entries.length, 0);

  // Deletion tombstone overrides index even after rebuild
  store = toggleMemoryLayerPause(store, 'mm_u7', 'semantic');
  store.deletedTombstones = { sem_crit: '2026-12-28T09:00:00.000Z' };
  rebuildMetaMemoryIndex(store);
  const deletedRes = queryMetaMemory(store, 'mm_u7', { layer: 'semantic' });
  assert.equal(deletedRes.entries.length, 0);
});
