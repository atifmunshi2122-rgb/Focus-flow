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
 * Resolves a timestamp into local calendar date parts (`YYYY-MM-DD`, `YYYY-MM`, ISO week `YYYY-Www`)
 * within the configured IANA timezone (defaulting to UTC for deterministic cross-environment behavior).
 */
export function resolveCalendarPeriodKeys(
  isoTimestamp: string,
  timeZone = 'UTC'
): { ymd: string; monthKey: string; isoWeekKey: string } | null {
  const ms = Date.parse(isoTimestamp);
  if (!Number.isFinite(ms)) return null;

  let year: number;
  let month: number;
  let day: number;
  try {
    const dtf = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = dtf.formatToParts(new Date(ms));
    year = Number(parts.find((p) => p.type === 'year')?.value);
    month = Number(parts.find((p) => p.type === 'month')?.value);
    day = Number(parts.find((p) => p.type === 'day')?.value);
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
      return null;
    }
  } catch {
    const d = new Date(ms);
    year = d.getUTCFullYear();
    month = d.getUTCMonth() + 1;
    day = d.getUTCDate();
  }

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const ymd = `${year}-${pad2(month)}-${pad2(day)}`;
  const monthKey = `${year}-${pad2(month)}`;

  // Compute ISO-8601 week-year and week number (Monday = 1 .. Sunday = 7)
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  const isoDay = utcDate.getUTCDay() || 7;
  // Move to Thursday of this ISO week to determine the ISO week-year
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - isoDay);
  const isoYear = utcDate.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const weekNo = Math.ceil(((utcDate.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  const isoWeekKey = `${isoYear}-W${pad2(weekNo)}`;

  return { ymd, monthKey, isoWeekKey };
}

function normalizeTargetPeriodKey(
  periodKind: 'weekly' | 'monthly',
  periodKey: string
): string | null {
  const clean = periodKey.trim();
  if (periodKind === 'monthly') {
    const m = clean.match(/^(\d{4})-(\d{2})/);
    return m ? `${m[1]}-${m[2]}` : null;
  }
  const isoWeekMatch = clean.match(/^(\d{4})-W(\d{1,2})$/i);
  if (isoWeekMatch) {
    return `${isoWeekMatch[1]}-W${isoWeekMatch[2].padStart(2, '0')}`;
  }
  // Allow passing a YYYY-MM-DD anchor date and normalize it to its ISO week
  const ymdMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymdMatch) {
    const resolved = resolveCalendarPeriodKeys(`${clean}T12:00:00.000Z`, 'UTC');
    return resolved?.isoWeekKey ?? null;
  }
  return null;
}

/**
 * Consolidates verified period events into a single compact Long-Term summary
 * using exact weekly (ISO week Mon-Sun) or monthly (`YYYY-MM`) date-range boundaries
 * in the configured timezone. Deduplicates events and skips unchanged summaries.
 */
export function consolidatePeriodSummaryCheckpoint(
  store: UnifiedMemoryStore,
  periodKind: 'weekly' | 'monthly',
  periodKey: string,
  nowIso = new Date().toISOString(),
  options: { timeZone?: string } = {}
): { createdOrUpdated: boolean; summaryId: string; matchedEventCount: number } {
  const timeZone = options.timeZone || 'UTC';
  const targetKey = normalizeTargetPeriodKey(periodKind, periodKey);
  const summaryId = `lt_${periodKind}_${targetKey ?? periodKey}`;

  if (!targetKey) {
    return { createdOrUpdated: false, summaryId, matchedEventCount: 0 };
  }

  const seenIds = new Set<string>();
  const matchingEvents = store.episodic.filter((e) => {
    if (seenIds.has(e.eventId)) return false;
    const keys = resolveCalendarPeriodKeys(e.occurredAtIso, timeZone);
    if (!keys) return false;
    const matches =
      periodKind === 'monthly'
        ? keys.monthKey === targetKey
        : keys.isoWeekKey === targetKey;
    if (matches) {
      seenIds.add(e.eventId);
      return true;
    }
    return false;
  });

  const nextSourceIds = matchingEvents.slice(-50).map((e) => e.eventId);
  const nextSummaryText = `Consolidated ${matchingEvents.length} verified events for ${targetKey} (${timeZone}).`;
  const existing = store.longTerm[summaryId];

  const unchanged =
    Boolean(existing) &&
    existing.summaryText === nextSummaryText &&
    existing.sourceEventIds.length === nextSourceIds.length &&
    existing.sourceEventIds.every((id, idx) => id === nextSourceIds[idx]);

  if (unchanged) {
    return {
      createdOrUpdated: false,
      summaryId,
      matchedEventCount: matchingEvents.length,
    };
  }

  if (matchingEvents.length === 0 && !existing) {
    return { createdOrUpdated: false, summaryId, matchedEventCount: 0 };
  }

  store.longTerm[summaryId] = {
    id: summaryId,
    userId: store.userId,
    kind: 'progress_summary',
    title: `${periodKind.toUpperCase()} Summary (${targetKey})`,
    summaryText: nextSummaryText,
    sourceEventIds: nextSourceIds,
    createdAtIso: existing?.createdAtIso ?? nowIso,
    refreshedAtIso: nowIso,
    version: (existing?.version ?? 0) + 1,
  };
  store.version += 1;
  store.updatedAt = nowIso;
  return {
    createdOrUpdated: true,
    summaryId,
    matchedEventCount: matchingEvents.length,
  };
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
