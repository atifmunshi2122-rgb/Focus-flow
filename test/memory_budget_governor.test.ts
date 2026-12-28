import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createUnifiedMemoryStore,
  recordEpisodicEvent,
  upsertWorkingMemory,
  recordLearningRecallEvidence,
  createMemoryBudgetGovernor,
  governMemoryOperation,
  updateSharedProjectContention,
  runSafeMemoryCompaction,
  enqueueGovernedOfflineSync,
  flushGovernedOfflineQueue,
  attemptCircuitBreakerRecovery,
  getMemoryResourceDashboard,
} from '../src/features/unifiedMemory/index.ts';

test('1. Quota threshold transitions progress deterministically across all 5 states', () => {
  const gov = createMemoryBudgetGovernor({
    maxDailyWrites: 100,
    sharedProjectHeadroomRatio: 0, // effective = 100 writes for exact ratio testing
    maxEventsPerModuleWindow: 500,
  });

  assert.equal(gov.pressureState, 'normal');

  for (let i = 0; i < 50; i += 1) {
    governMemoryOperation(gov, {
      kind: 'write',
      moduleId: 'm1',
      category: 'learning',
      priorityClass: 'important',
      idempotencyKey: `k_${i}`,
    });
  }
  assert.equal(gov.pressureState, 'elevated');

  for (let i = 50; i < 75; i += 1) {
    governMemoryOperation(gov, {
      kind: 'write',
      moduleId: 'm1',
      category: 'learning',
      priorityClass: 'important',
      idempotencyKey: `k_${i}`,
    });
  }
  assert.equal(gov.pressureState, 'high');

  for (let i = 75; i < 90; i += 1) {
    governMemoryOperation(gov, {
      kind: 'write',
      moduleId: 'm1',
      category: 'learning',
      priorityClass: 'important',
      idempotencyKey: `k_${i}`,
    });
  }
  assert.equal(gov.pressureState, 'critical');

  // Coalesced/essential write to reach 100 -> quota_exhausted
  for (let i = 90; i < 100; i += 1) {
    governMemoryOperation(gov, {
      kind: 'write',
      moduleId: 'm1',
      category: 'personal',
      priorityClass: 'essential',
      idempotencyKey: `k_${i}`,
    });
  }
  assert.equal(gov.pressureState, 'quota_exhausted');
  assert.equal(gov.circuitOpen, true);
});

test('2. Write storm protection isolates faulty module without blocking essential operations', () => {
  const gov = createMemoryBudgetGovernor({
    maxEventsPerModuleWindow: 3,
    stormWindowMs: 10_000,
  });

  for (let i = 0; i < 3; i += 1) {
    const ok = governMemoryOperation(gov, {
      kind: 'write',
      moduleId: 'faulty_ai_loop',
      category: 'reflection',
      priorityClass: 'optional',
      idempotencyKey: `s_${i}`,
      nowMs: 1000 + i,
    });
    assert.equal(ok.allowed, true);
  }

  const blocked = governMemoryOperation(gov, {
    kind: 'write',
    moduleId: 'faulty_ai_loop',
    category: 'reflection',
    priorityClass: 'optional',
    idempotencyKey: 's_overflow',
    nowMs: 1005,
  });
  assert.equal(blocked.stormBlocked, true);
  assert.equal(blocked.allowed, false);

  // Essential operation from healthy module still succeeds
  const essentialOk = governMemoryOperation(gov, {
    kind: 'write',
    moduleId: 'personal_memory',
    category: 'personal',
    priorityClass: 'essential',
    idempotencyKey: 'essential_1',
    nowMs: 1006,
  });
  assert.equal(essentialOk.allowed, true);
});

test('3. Duplicate operation detection blocks repeated idempotencyKeys and identical payload hashes', () => {
  const gov = createMemoryBudgetGovernor();
  const first = governMemoryOperation(gov, {
    kind: 'write',
    moduleId: 'study',
    category: 'learning',
    priorityClass: 'important',
    idempotencyKey: 'idem_1',
    payloadHash: 'hash_abc',
  });
  assert.equal(first.allowed, true);

  const dupKey = governMemoryOperation(gov, {
    kind: 'write',
    moduleId: 'study',
    category: 'learning',
    priorityClass: 'important',
    idempotencyKey: 'idem_1',
    payloadHash: 'hash_xyz',
  });
  assert.equal(dupKey.duplicatePrevented, true);

  const dupHash = governMemoryOperation(gov, {
    kind: 'write',
    moduleId: 'study',
    category: 'learning',
    priorityClass: 'important',
    idempotencyKey: 'idem_2',
    payloadHash: 'hash_abc',
  });
  assert.equal(dupHash.duplicatePrevented, true);
  assert.equal(gov.duplicateWritesPrevented, 2);
});

test('4. Essential operations proceed while optional operations are deferred under high pressure', () => {
  const gov = createMemoryBudgetGovernor({
    maxDailyWrites: 10,
    sharedProjectHeadroomRatio: 0,
    maxEventsPerModuleWindow: 50,
  });
  for (let i = 0; i < 8; i += 1) {
    governMemoryOperation(gov, {
      kind: 'write',
      moduleId: 'm',
      category: 'learning',
      priorityClass: 'important',
      idempotencyKey: `k_${i}`,
    });
  }
  assert.equal(gov.pressureState, 'high');

  const opt = governMemoryOperation(gov, {
    kind: 'write',
    moduleId: 'refl',
    category: 'reflection',
    priorityClass: 'optional',
    idempotencyKey: 'opt_high',
  });
  assert.equal(opt.deferred, true);

  const ess = governMemoryOperation(gov, {
    kind: 'write',
    moduleId: 'prefs',
    category: 'personal',
    priorityClass: 'essential',
    idempotencyKey: 'ess_high',
  });
  assert.equal(ess.allowed, true);
});

test('5. Safe compaction removes regenerable working cache and never deletes learning or completion history', () => {
  let store = createUnifiedMemoryStore('gov_u5');
  store = upsertWorkingMemory(store, 'gov_u5', {
    id: 'w_old',
    temporaryContext: 'temp',
    ttlMinutes: 1,
    now: new Date('2026-12-28T01:00:00.000Z'),
  }).store;
  store = recordEpisodicEvent(store, 'gov_u5', {
    eventId: 'ev_keep',
    idempotencyKey: 'k_keep',
    sourceOs: 'study',
    sourceRecordId: 'topic_1',
    eventType: 'study_session_completed',
    occurredAtIso: '2026-12-28T01:00:00.000Z',
    sourceVersion: 1,
  }).store;
  store = recordLearningRecallEvidence(store, 'gov_u5', {
    topicId: 'topic_1',
    subjectCode: 'PHY',
    conceptName: 'Optics',
    evidenceKind: 'quiz_recall',
    recalledCorrectly: true,
  }).store;

  const gov = createMemoryBudgetGovernor();
  gov.estimatedStorageBytes = 4096;
  const res = runSafeMemoryCompaction(store, gov, '2026-12-28T03:00:00.000Z');
  assert.equal(res.removedExpiredWorking, 1);
  assert.equal(store.episodic.length, 1);
  assert.ok(Object.keys(store.learning).length === 1);
});

test('6. Offline queue limits evict optional/regenerable items before touching essential items', () => {
  const gov = createMemoryBudgetGovernor({ maxPendingSyncQueue: 2 });
  enqueueGovernedOfflineSync(gov, {
    idempotencyKey: 'ess_1',
    userId: 'u6',
    moduleId: 'personal',
    category: 'personal',
    priorityClass: 'essential',
    payloadHash: 'p1',
    queuedAt: '2026-12-28T08:00:00.000Z',
  });
  enqueueGovernedOfflineSync(gov, {
    idempotencyKey: 'opt_1',
    userId: 'u6',
    moduleId: 'refl',
    category: 'reflection',
    priorityClass: 'optional',
    payloadHash: 'p2',
    queuedAt: '2026-12-28T08:01:00.000Z',
  });
  const third = enqueueGovernedOfflineSync(gov, {
    idempotencyKey: 'ess_2',
    userId: 'u6',
    moduleId: 'personal',
    category: 'personal',
    priorityClass: 'essential',
    payloadHash: 'p3',
    queuedAt: '2026-12-28T08:02:00.000Z',
  });

  assert.equal(third.queued, true);
  assert.equal(third.evictedLowPriority, true);
  assert.equal(gov.offlineQueue.length, 2);
  assert.ok(gov.offlineQueue.every((q) => q.priorityClass === 'essential'));
});

test('7. Failed sync, stale revision rejection, and safe circuit breaker recovery', () => {
  const gov = createMemoryBudgetGovernor({ maxDailyWrites: 100 });
  enqueueGovernedOfflineSync(gov, {
    idempotencyKey: 'stale_rev',
    userId: 'u7',
    moduleId: 'study',
    category: 'learning',
    priorityClass: 'important',
    payloadHash: 'hs',
    expectedSourceRevision: 1,
    queuedAt: '2026-12-28T08:00:00.000Z',
  });
  enqueueGovernedOfflineSync(gov, {
    idempotencyKey: 'valid_rev',
    userId: 'u7',
    moduleId: 'personal',
    category: 'personal',
    priorityClass: 'essential',
    payloadHash: 'hv',
    expectedSourceRevision: 2,
    queuedAt: '2026-12-28T08:01:00.000Z',
  });

  // First flush fails cloud write -> trips circuit breaker
  const failedFlush = flushGovernedOfflineQueue(
    gov,
    (item) => item.expectedSourceRevision === 2,
    () => false
  );
  assert.equal(failedFlush.circuitOpen, true);
  assert.equal(failedFlush.synced, 0);

  // Recover circuit breaker & reset valid_rev to pending for retry
  const rec = attemptCircuitBreakerRecovery(gov);
  assert.equal(rec.recovered, true);
  gov.offlineQueue[1].status = 'pending';

  const okFlush = flushGovernedOfflineQueue(
    gov,
    (item) => item.expectedSourceRevision === 2,
    () => true
  );
  assert.equal(okFlush.synced, 1);
  assert.equal(gov.offlineQueue[0].status, 'failed');
  assert.equal(gov.offlineQueue[1].status, 'synced');
});

test('8. Project-wide contention & resource dashboard clearly distinguish estimates from actual Firebase telemetry', () => {
  const gov = createMemoryBudgetGovernor();
  const state = updateSharedProjectContention(gov, 0.82);
  assert.equal(state, 'high');

  enqueueGovernedOfflineSync(gov, {
    idempotencyKey: 'pending_1',
    userId: 'u8',
    moduleId: 'personal',
    category: 'personal',
    priorityClass: 'essential',
    payloadHash: 'h1',
    queuedAt: '2026-12-28T08:00:00.000Z',
  });

  const dash = getMemoryResourceDashboard(gov);
  assert.equal(dash.isLocalEstimate, true);
  assert.equal(dash.actualFirebaseUsageAvailable, false);
  assert.equal(dash.pressureState, 'high');
  assert.equal(dash.unsyncedAtRiskWarning, true);
  assert.equal(dash.pendingSyncCount, 1);
});
