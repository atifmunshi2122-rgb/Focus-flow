import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createUnifiedMemoryStore,
  recordEpisodicEvent,
  upsertWorkingMemory,
  createSparkQuotaMonitor,
  recordMemoryReadOp,
  recordMemoryWriteOp,
  registerBoundedMemoryListener,
  buildSparkSafeCloudCheckpoint,
  shouldPersistCloudCheckpoint,
  writeLocalWorkingCache,
  readLocalWorkingCache,
  enqueueOfflineMemorySync,
  flushOfflineMemorySyncQueue,
  deduplicatedMemoryRead,
  invalidateMemoryCachePrefix,
  runApplicationLevelExpiration,
  consolidatePeriodSummaryCheckpoint,
  mergeMultiDeviceMemoryStores,
} from '../src/features/unifiedMemory/index.ts';
import type { OfflineMemorySyncItem } from '../src/features/unifiedMemory/index.ts';

test('1. Spark quota simulation triggers warning and degraded/exhausted thresholds', () => {
  const monitor = createSparkQuotaMonitor({
    maxDailyEstimatedReads: 100,
    maxDailyEstimatedWrites: 50,
    warningRatio: 0.75,
  });
  recordMemoryReadOp(monitor, 75);
  assert.equal(monitor.snapshot.warningTriggered, true);
  assert.equal(monitor.snapshot.degradedMode, true);
  assert.equal(monitor.snapshot.quotaExhausted, false);

  recordMemoryWriteOp(monitor, 1024, 50);
  assert.equal(monitor.snapshot.quotaExhausted, true);
});

test('2. Document size boundaries keep cloud checkpoints comfortably under 1 MiB & exclude working memory', () => {
  let store = createUnifiedMemoryStore('sp_u2');
  store = upsertWorkingMemory(store, 'sp_u2', {
    id: 'w_temp',
    temporaryContext: 'ephemeral draft',
  }).store;

  for (let i = 0; i < 300; i += 1) {
    store = recordEpisodicEvent(store, 'sp_u2', {
      eventId: `ev_${i}`,
      idempotencyKey: `idem_${i}`,
      sourceOs: 'study',
      sourceRecordId: `topic_${i}`,
      eventType: 'study_session_completed',
      occurredAtIso: '2026-12-28T08:00:00.000Z',
      sourceVersion: 1,
    }).store;
  }

  const checkpoint = buildSparkSafeCloudCheckpoint(store, {
    episodicLimit: 100,
    maxDocBytes: 25 * 1024,
  });
  assert.ok(checkpoint.byteSize <= 25 * 1024);
  assert.ok(checkpoint.byteSize < 1024 * 1024);
  assert.equal('working' in checkpoint, false);
});

test('3. Write minimization skips identical cloud checkpoint payloads', () => {
  const store = createUnifiedMemoryStore('sp_u3');
  const cp1 = buildSparkSafeCloudCheckpoint(store, {}, '2026-12-28T08:00:00.000Z');
  const cp2 = buildSparkSafeCloudCheckpoint(store, {}, '2026-12-28T08:05:00.000Z');
  assert.equal(shouldPersistCloudCheckpoint(null, cp1), true);
  assert.equal(shouldPersistCloudCheckpoint(cp1.payloadHash, cp2), false);
});

test('4. Offline sync queue deduplicates idempotent events and coalesces optional writes in degraded mode', () => {
  const queue: OfflineMemorySyncItem[] = [];
  const first = enqueueOfflineMemorySync(queue, {
    idempotencyKey: 'idem_pref_1',
    userId: 'sp_u4',
    category: 'personal',
    payloadHash: 'h1',
    essential: true,
    queuedAt: '2026-12-28T08:00:00.000Z',
  });
  const dup = enqueueOfflineMemorySync(queue, {
    idempotencyKey: 'idem_pref_1',
    userId: 'sp_u4',
    category: 'personal',
    payloadHash: 'h1',
    essential: true,
    queuedAt: '2026-12-28T08:00:05.000Z',
  });
  assert.equal(first.queued, true);
  assert.equal(dup.queued, false);

  enqueueOfflineMemorySync(
    queue,
    {
      idempotencyKey: 'opt_1',
      userId: 'sp_u4',
      category: 'episodic',
      payloadHash: 'ha',
      essential: false,
      queuedAt: '2026-12-28T08:01:00.000Z',
    },
    true
  );
  const coalesced = enqueueOfflineMemorySync(
    queue,
    {
      idempotencyKey: 'opt_2',
      userId: 'sp_u4',
      category: 'episodic',
      payloadHash: 'hb',
      essential: false,
      queuedAt: '2026-12-28T08:02:00.000Z',
    },
    true
  );
  assert.equal(coalesced.coalesced, true);
  assert.equal(queue.length, 2);
});

test('5. Listener guard prevents duplicate subscriptions and read amplification', () => {
  const monitor = createSparkQuotaMonitor();
  const r1 = registerBoundedMemoryListener(monitor, 'user:sp_u5:summary');
  const r2 = registerBoundedMemoryListener(monitor, 'user:sp_u5:summary');
  assert.equal(r1.registered, true);
  assert.equal(r2.registered, false);
  assert.equal(monitor.snapshot.activeListeners, 1);
});

test('6. Local-first working cache stores temporary context and expires by TTL', () => {
  writeLocalWorkingCache('sp_u6', 'draft_refl', { text: 'wip' }, 1000, 10_000);
  assert.deepEqual(readLocalWorkingCache('sp_u6', 'draft_refl', 10_500), { text: 'wip' });
  assert.equal(readLocalWorkingCache('sp_u6', 'draft_refl', 11_500), null);
});

test('7. Multi-device sync preserves confirmed preferences, deduplicates events, and honors tombstones', () => {
  let local = createUnifiedMemoryStore('sp_u7');
  let remote = createUnifiedMemoryStore('sp_u7');

  local.semantic['sem_1'] = {
    id: 'sem_1',
    userId: 'sp_u7',
    key: 'k1',
    label: 'Mode',
    value: 'deep',
    status: 'inferred_pending_confirmation',
    confidence: 0.5,
    observedCount: 1,
    sourceEvidenceIds: [],
    updatedAt: '2026-12-28T08:00:00.000Z',
    version: 1,
  };
  remote.semantic['sem_1'] = {
    ...local.semantic['sem_1'],
    status: 'confirmed',
    confidence: 1,
    version: 2,
  };
  remote.deletedTombstones = { sem_deleted: '2026-12-28T08:10:00.000Z' };
  local.semantic['sem_deleted'] = {
    ...local.semantic['sem_1'],
    id: 'sem_deleted',
  };

  local = recordEpisodicEvent(local, 'sp_u7', {
    eventId: 'ev_shared',
    idempotencyKey: 'k_shared',
    sourceOs: 'study',
    sourceRecordId: 't1',
    eventType: 'study_session_completed',
    occurredAtIso: '2026-12-28T08:00:00.000Z',
    sourceVersion: 1,
  }).store;
  remote = recordEpisodicEvent(remote, 'sp_u7', {
    eventId: 'ev_shared',
    idempotencyKey: 'k_shared',
    sourceOs: 'study',
    sourceRecordId: 't1',
    eventType: 'study_session_completed',
    occurredAtIso: '2026-12-28T08:00:00.000Z',
    sourceVersion: 1,
  }).store;

  const merged = mergeMultiDeviceMemoryStores(local, remote);
  assert.equal(merged.semantic['sem_1'].status, 'confirmed');
  assert.equal(merged.semantic['sem_deleted'], undefined);
  assert.equal(merged.episodic.length, 1);
});

test('8. Read deduplication coalesces simultaneous fetches and invalidates affected cache keys only', async () => {
  const inFlight = new Map<string, Promise<string>>();
  const cache = new Map<string, { value: string; expiresAtMs: number }>();
  let fetches = 0;
  const fetcher = async () => {
    fetches += 1;
    return 'payload_1';
  };

  const [a, b] = await Promise.all([
    deduplicatedMemoryRead('study:u8', inFlight, cache, fetcher, 60_000, 1000),
    deduplicatedMemoryRead('study:u8', inFlight, cache, fetcher, 60_000, 1000),
  ]);
  assert.equal(fetches, 1);
  assert.equal(a.value, 'payload_1');
  assert.equal(b.value, 'payload_1');

  cache.set('habit:u8', { value: 'habit_val', expiresAtMs: 70_000 });
  invalidateMemoryCachePrefix(cache, 'study:');
  assert.equal(cache.has('study:u8'), false);
  assert.equal(cache.has('habit:u8'), true);
});

test('9. Application-level expiration removes expired temporary items and preserves Long-Term history', () => {
  let store = createUnifiedMemoryStore('sp_u9');
  store = upsertWorkingMemory(store, 'sp_u9', {
    id: 'w_expired',
    temporaryContext: 'old',
    ttlMinutes: 1,
    now: new Date('2026-12-28T01:00:00.000Z'),
  }).store;
  store.longTerm['lt_keep'] = {
    id: 'lt_keep',
    userId: 'sp_u9',
    kind: 'goal_milestone',
    title: 'Keep me',
    summaryText: 'Historical milestone',
    sourceEventIds: ['e1'],
    createdAtIso: '2026-01-01T00:00:00.000Z',
    refreshedAtIso: '2026-01-01T00:00:00.000Z',
    version: 1,
  };

  const res = runApplicationLevelExpiration(store, '2026-12-28T02:00:00.000Z');
  assert.equal(res.expiredWorkingCount, 1);
  assert.equal(Object.keys(store.working).length, 0);
  assert.ok(store.longTerm['lt_keep']);
});

test('10. Summary-based consolidation skips redundant writes when no new events exist', () => {
  let store = createUnifiedMemoryStore('sp_u10');
  store = recordEpisodicEvent(store, 'sp_u10', {
    eventId: 'e1',
    idempotencyKey: 'k1',
    sourceOs: 'study',
    sourceRecordId: 't1',
    eventType: 'study_session_completed',
    occurredAtIso: '2026-12-28T08:00:00.000Z',
    sourceVersion: 1,
  }).store;

  const first = consolidatePeriodSummaryCheckpoint(store, 'monthly', '2026-12');
  const second = consolidatePeriodSummaryCheckpoint(store, 'monthly', '2026-12');
  assert.equal(first.createdOrUpdated, true);
  assert.equal(second.createdOrUpdated, false);
});

test('11. Graceful degradation preserves confirmed updates in queue during quota exhaustion and recovers safely', () => {
  const monitor = createSparkQuotaMonitor({ maxDailyEstimatedWrites: 1 });
  recordMemoryWriteOp(monitor, 100, 1); // Quota now exhausted

  const queue: OfflineMemorySyncItem[] = [];
  enqueueOfflineMemorySync(queue, {
    idempotencyKey: 'confirmed_pref_sync',
    userId: 'sp_u11',
    category: 'personal',
    payloadHash: 'hp',
    essential: true,
    queuedAt: '2026-12-28T09:00:00.000Z',
  });

  const blockedFlush = flushOfflineMemorySyncQueue(queue, monitor, () => true);
  assert.equal(blockedFlush.degraded, true);
  assert.equal(blockedFlush.syncedCount, 0);
  // Confirmed Personal Memory is NEVER silently discarded
  assert.equal(blockedFlush.remainingCount, 1);

  // Restore fresh quota budget and flush
  const freshMonitor = createSparkQuotaMonitor({ maxDailyEstimatedWrites: 10 });
  const recovered = flushOfflineMemorySyncQueue(queue, freshMonitor, () => true);
  assert.equal(recovered.syncedCount, 1);
  assert.equal(recovered.remainingCount, 0);
});
