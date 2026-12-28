import type {
  OfflineMemorySyncItem,
  SparkMemoryQuotaConfig,
  SparkMemoryUsageSnapshot,
  SparkSafeCloudCheckpoint,
  UnifiedMemoryStore,
} from '../types/memoryIntelligence.types.ts';

export const DEFAULT_SPARK_MEMORY_QUOTA: SparkMemoryQuotaConfig = {
  maxDailyEstimatedReads: 4000,
  maxDailyEstimatedWrites: 1500,
  maxDailyEstimatedDeletes: 400,
  maxDocBytes: 750 * 1024, // Safely below Firestore's 1 MiB limit
  warningRatio: 0.75,
};

function hashPayload(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function utf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length * 2;
}

/* -------------------------------------------------------------------------- */
/* 1. SPARK QUOTA PROTECTION & LISTENER GUARD                                 */
/* -------------------------------------------------------------------------- */

export interface SparkQuotaMonitorState {
  config: SparkMemoryQuotaConfig;
  snapshot: SparkMemoryUsageSnapshot;
  activeListenerKeys: Set<string>;
}

export function createSparkQuotaMonitor(
  config: Partial<SparkMemoryQuotaConfig> = {},
  dateKey = new Date().toISOString().slice(0, 10)
): SparkQuotaMonitorState {
  const merged: SparkMemoryQuotaConfig = { ...DEFAULT_SPARK_MEMORY_QUOTA, ...config };
  return {
    config: merged,
    snapshot: {
      dateKey,
      estimatedReads: 0,
      estimatedWrites: 0,
      estimatedDeletes: 0,
      estimatedStoredBytes: 0,
      activeListeners: 0,
      warningTriggered: false,
      quotaExhausted: false,
      degradedMode: false,
    },
    activeListenerKeys: new Set<string>(),
  };
}

function refreshMonitorFlags(state: SparkQuotaMonitorState): void {
  const { config, snapshot } = state;
  const readRatio = snapshot.estimatedReads / Math.max(1, config.maxDailyEstimatedReads);
  const writeRatio = snapshot.estimatedWrites / Math.max(1, config.maxDailyEstimatedWrites);
  const deleteRatio = snapshot.estimatedDeletes / Math.max(1, config.maxDailyEstimatedDeletes);
  const maxRatio = Math.max(readRatio, writeRatio, deleteRatio);

  snapshot.warningTriggered = maxRatio >= config.warningRatio;
  snapshot.quotaExhausted = maxRatio >= 1;
  snapshot.degradedMode = snapshot.warningTriggered || snapshot.quotaExhausted;
}

export function recordMemoryReadOp(state: SparkQuotaMonitorState, count = 1): SparkMemoryUsageSnapshot {
  state.snapshot.estimatedReads += Math.max(0, count);
  refreshMonitorFlags(state);
  return { ...state.snapshot };
}

export function recordMemoryWriteOp(
  state: SparkQuotaMonitorState,
  bytes = 0,
  count = 1
): SparkMemoryUsageSnapshot {
  state.snapshot.estimatedWrites += Math.max(0, count);
  state.snapshot.estimatedStoredBytes += Math.max(0, bytes);
  refreshMonitorFlags(state);
  return { ...state.snapshot };
}

export function recordMemoryDeleteOp(state: SparkQuotaMonitorState, count = 1): SparkMemoryUsageSnapshot {
  state.snapshot.estimatedDeletes += Math.max(0, count);
  refreshMonitorFlags(state);
  return { ...state.snapshot };
}

/**
 * Prevents duplicate real-time listener subscriptions (listener read amplification).
 */
export function registerBoundedMemoryListener(
  state: SparkQuotaMonitorState,
  listenerKey: string
): { registered: boolean; activeListeners: number } {
  if (state.activeListenerKeys.has(listenerKey)) {
    return { registered: false, activeListeners: state.activeListenerKeys.size };
  }
  state.activeListenerKeys.add(listenerKey);
  state.snapshot.activeListeners = state.activeListenerKeys.size;
  return { registered: true, activeListeners: state.activeListenerKeys.size };
}

export function unregisterBoundedMemoryListener(
  state: SparkQuotaMonitorState,
  listenerKey: string
): void {
  state.activeListenerKeys.delete(listenerKey);
  state.snapshot.activeListeners = state.activeListenerKeys.size;
}

/* -------------------------------------------------------------------------- */
/* 2. MINIMAL CLOUD CHECKPOINT & DOCUMENT SIZE SAFETY                         */
/* -------------------------------------------------------------------------- */

/**
 * Builds a minimal, Spark-safe cloud checkpoint containing only meaningful
 * confirmed/aggregated records and bounded episodic pages (< 750 KB).
 */
export function buildSparkSafeCloudCheckpoint(
  store: UnifiedMemoryStore,
  options: { episodicLimit?: number; maxDocBytes?: number } = {},
  nowIso = new Date().toISOString()
): SparkSafeCloudCheckpoint {
  const maxDocBytes = options.maxDocBytes ?? DEFAULT_SPARK_MEMORY_QUOTA.maxDocBytes;
  let episodicLimit = Math.max(0, Math.min(100, options.episodicLimit ?? 50));

  const confirmedPersonal = Object.fromEntries(
    Object.entries(store.semantic).filter(([, v]) => v.status === 'confirmed')
  );

  const buildPayload = (epLimit: number): SparkSafeCloudCheckpoint => {
    const episodicPage = epLimit > 0 ? store.episodic.slice(-epLimit) : [];
    const base = {
      schemaVersion: 1 as const,
      userId: store.userId,
      confirmedPersonal,
      decisions: store.decisionMemories ?? {},
      mistakeFingerprints: store.mistakeContexts?.fingerprints ?? {},
      learningSummaries: store.learning,
      successPatterns: store.successMemories ?? {},
      episodicPage,
      longTermSummaries: store.longTerm,
      aggregatedMetaStats: {
        totalRequests: store.metaMemory?.retrievalStats.totalRequests ?? 0,
        successfulRetrievals: store.metaMemory?.retrievalStats.successfulRetrievals ?? 0,
        failedSearches: store.metaMemory?.retrievalStats.failedSearches ?? 0,
        indexedCount: Object.keys(store.metaMemory?.indexByMemoryId ?? {}).length,
      },
      checkpointedAt: nowIso,
    };
    // Deterministic hash excludes checkpointedAt so unchanged content hashes identically
    const hashSource = JSON.stringify({ ...base, checkpointedAt: '' });
    const payloadHash = hashPayload(hashSource);
    const full = { ...base, payloadHash, byteSize: 0 };
    const byteSize = utf8ByteLength(JSON.stringify(full));
    return { ...full, byteSize };
  };

  let checkpoint = buildPayload(episodicLimit);
  while (checkpoint.byteSize > maxDocBytes && episodicLimit > 0) {
    episodicLimit = Math.floor(episodicLimit / 2);
    checkpoint = buildPayload(episodicLimit);
  }
  return checkpoint;
}

/**
 * Write minimization: skips cloud writes when meaningful payload hash is unchanged.
 */
export function shouldPersistCloudCheckpoint(
  previousPayloadHash: string | null | undefined,
  nextCheckpoint: SparkSafeCloudCheckpoint
): boolean {
  return previousPayloadHash !== nextCheckpoint.payloadHash;
}

/* -------------------------------------------------------------------------- */
/* 3. LOCAL-FIRST WORKING CACHE & OFFLINE SYNC QUEUE                          */
/* -------------------------------------------------------------------------- */

interface LocalWorkingEntry {
  value: unknown;
  expiresAtMs: number;
}

const MEMORY_WORKING_CACHE = new Map<string, LocalWorkingEntry>();

export function writeLocalWorkingCache(
  uid: string,
  key: string,
  value: unknown,
  ttlMs = 30 * 60 * 1000,
  nowMs = Date.now()
): void {
  MEMORY_WORKING_CACHE.set(`${uid}:${key}`, {
    value,
    expiresAtMs: nowMs + Math.max(1, ttlMs),
  });
}

export function readLocalWorkingCache<T>(
  uid: string,
  key: string,
  nowMs = Date.now()
): T | null {
  const fullKey = `${uid}:${key}`;
  const entry = MEMORY_WORKING_CACHE.get(fullKey);
  if (!entry) return null;
  if (nowMs >= entry.expiresAtMs) {
    MEMORY_WORKING_CACHE.delete(fullKey);
    return null;
  }
  return entry.value as T;
}

export function enqueueOfflineMemorySync(
  queue: OfflineMemorySyncItem[],
  item: Omit<OfflineMemorySyncItem, 'syncId' | 'attempts'>,
  degradedMode = false
): { queued: boolean; coalesced: boolean } {
  const existing = queue.find((q) => q.idempotencyKey === item.idempotencyKey);
  if (existing) {
    return { queued: false, coalesced: false };
  }
  // In degraded mode, coalesce non-essential updates of the same category
  if (degradedMode && !item.essential) {
    const sameCategoryOptional = queue.find(
      (q) => q.userId === item.userId && q.category === item.category && !q.essential
    );
    if (sameCategoryOptional) {
      sameCategoryOptional.payloadHash = item.payloadHash;
      sameCategoryOptional.queuedAt = item.queuedAt;
      return { queued: true, coalesced: true };
    }
  }

  queue.push({
    ...item,
    syncId: `sync_${hashPayload(item.idempotencyKey)}`,
    attempts: 0,
  });
  return { queued: true, coalesced: false };
}

export function flushOfflineMemorySyncQueue(
  queue: OfflineMemorySyncItem[],
  monitor: SparkQuotaMonitorState,
  syncHandler: (item: OfflineMemorySyncItem) => boolean,
  options: { isOnline?: boolean } = {}
): { syncedCount: number; remainingCount: number; degraded: boolean } {
  const isOnline = options.isOnline ?? true;
  if (!isOnline || monitor.snapshot.quotaExhausted) {
    return {
      syncedCount: 0,
      remainingCount: queue.length,
      degraded: true,
    };
  }

  let syncedCount = 0;
  const remaining: OfflineMemorySyncItem[] = [];
  const seenKeys = new Set<string>();

  for (const item of queue) {
    if (seenKeys.has(item.idempotencyKey)) continue;
    seenKeys.add(item.idempotencyKey);

    if (monitor.snapshot.quotaExhausted) {
      remaining.push(item);
      continue;
    }

    item.attempts += 1;
    const ok = syncHandler(item);
    if (ok) {
      syncedCount += 1;
      recordMemoryWriteOp(monitor, 512, 1);
    } else {
      remaining.push(item);
    }
  }

  queue.length = 0;
  queue.push(...remaining);
  return {
    syncedCount,
    remainingCount: queue.length,
    degraded: monitor.snapshot.degradedMode,
  };
}

/* -------------------------------------------------------------------------- */
/* 4. READ DEDUPLICATION & CACHE INVALIDATION                                 */
/* -------------------------------------------------------------------------- */

export async function deduplicatedMemoryRead<T>(
  cacheKey: string,
  inFlight: Map<string, Promise<T>>,
  cache: Map<string, { value: T; expiresAtMs: number }>,
  fetcher: () => Promise<T>,
  ttlMs = 60_000,
  nowMs = Date.now()
): Promise<{ value: T; fromCache: boolean }> {
  const cached = cache.get(cacheKey);
  if (cached && nowMs < cached.expiresAtMs) {
    return { value: cached.value, fromCache: true };
  }

  const pending = inFlight.get(cacheKey);
  if (pending) {
    const value = await pending;
    return { value, fromCache: true };
  }

  const promise = fetcher().then((val) => {
    cache.set(cacheKey, { value: val, expiresAtMs: nowMs + ttlMs });
    inFlight.delete(cacheKey);
    return val;
  });
  inFlight.set(cacheKey, promise);
  const value = await promise;
  return { value, fromCache: false };
}

export function invalidateMemoryCachePrefix(
  cache: Map<string, unknown>,
  prefix: string
): number {
  let removed = 0;
  for (const k of Array.from(cache.keys())) {
    if (k.startsWith(prefix)) {
      cache.delete(k);
      removed += 1;
    }
  }
  return removed;
}

/* -------------------------------------------------------------------------- */
/* 5. APPLICATION-LEVEL EXPIRATION, CONSOLIDATION & MULTI-DEVICE MERGE        */
/* -------------------------------------------------------------------------- */

/**
 * Purges expired temporary records locally without paid Firestore TTL or Cloud Functions.
 * Preserves historical Long-Term records and avoids repeating deletion of tombstones.
 */
export function runApplicationLevelExpiration(
  store: UnifiedMemoryStore,
  nowIso = new Date().toISOString()
): { expiredWorkingCount: number; expiredProspectiveCount: number } {
  const nowMs = Date.parse(nowIso);
  let expiredWorkingCount = 0;
  let expiredProspectiveCount = 0;

  for (const [id, w] of Object.entries(store.working)) {
    if (Date.parse(w.expiresAtIso) <= nowMs) {
      delete store.working[id];
      expiredWorkingCount += 1;
    }
  }

  for (const pr of Object.values(store.prospectiveMemories ?? {})) {
    if (pr.state === 'pending' && pr.expiresAtIso && Date.parse(pr.expiresAtIso) <= nowMs) {
      pr.state = 'expired';
      pr.updatedAt = nowIso;
      expiredProspectiveCount += 1;
    }
  }

  return { expiredWorkingCount, expiredProspectiveCount };
}

/**
 * Consolidates verified period events into a single compact Long-Term summary
 * only when new events exist (prevents continuous intermediate writes).
 */
export function consolidatePeriodSummaryCheckpoint(
  store: UnifiedMemoryStore,
  periodKind: 'weekly' | 'monthly',
  periodKey: string,
  nowIso = new Date().toISOString()
): { createdOrUpdated: boolean; summaryId: string } {
  const summaryId = `lt_${periodKind}_${periodKey}`;
  const matchingEvents = store.episodic.filter((e) =>
    e.occurredAtIso.startsWith(periodKey.slice(0, 7))
  );
  const existing = store.longTerm[summaryId];

  if (existing && existing.sourceEventIds.length >= matchingEvents.length) {
    return { createdOrUpdated: false, summaryId };
  }

  store.longTerm[summaryId] = {
    id: summaryId,
    userId: store.userId,
    kind: 'progress_summary',
    title: `${periodKind.toUpperCase()} Summary (${periodKey})`,
    summaryText: `Consolidated ${matchingEvents.length} verified events for ${periodKey}.`,
    sourceEventIds: matchingEvents.slice(-50).map((e) => e.eventId),
    createdAtIso: existing?.createdAtIso ?? nowIso,
    refreshedAtIso: nowIso,
    version: (existing?.version ?? 0) + 1,
  };
  store.version += 1;
  store.updatedAt = nowIso;
  return { createdOrUpdated: true, summaryId };
}

/**
 * Deterministic multi-device merge: tombstones win, confirmed preferences are preserved,
 * and episodic events are deduplicated by eventId.
 */
export function mergeMultiDeviceMemoryStores(
  localStore: UnifiedMemoryStore,
  remoteStore: UnifiedMemoryStore
): UnifiedMemoryStore {
  if (localStore.userId !== remoteStore.userId) {
    throw new Error('Cannot merge memory stores across different users.');
  }

  const tombstones: Record<string, string> = {
    ...(localStore.deletedTombstones ?? {}),
    ...(remoteStore.deletedTombstones ?? {}),
  };

  const mergedSemantic = { ...localStore.semantic };
  for (const [id, remoteSem] of Object.entries(remoteStore.semantic)) {
    if (tombstones[id]) continue;
    const localSem = mergedSemantic[id];
    if (!localSem || remoteSem.version > localSem.version) {
      mergedSemantic[id] = remoteSem;
    } else if (localSem.status !== 'confirmed' && remoteSem.status === 'confirmed') {
      mergedSemantic[id] = remoteSem;
    }
  }
  for (const id of Object.keys(tombstones)) {
    delete mergedSemantic[id];
  }

  const episodicMap = new Map<string, UnifiedMemoryStore['episodic'][number]>();
  for (const ev of [...localStore.episodic, ...remoteStore.episodic]) {
    if (!episodicMap.has(ev.eventId)) {
      episodicMap.set(ev.eventId, ev);
    }
  }
  const mergedEpisodic = Array.from(episodicMap.values())
    .sort((a, b) => a.occurredAtIso.localeCompare(b.occurredAtIso))
    .slice(-500);

  return {
    ...localStore,
    semantic: mergedSemantic,
    episodic: mergedEpisodic,
    longTerm: { ...localStore.longTerm, ...remoteStore.longTerm },
    deletedTombstones: tombstones,
    version: Math.max(localStore.version, remoteStore.version) + 1,
    updatedAt:
      localStore.updatedAt > remoteStore.updatedAt
        ? localStore.updatedAt
        : remoteStore.updatedAt,
  };
}
