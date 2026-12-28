import { runApplicationLevelExpiration } from './sparkSafeMemoryStorageEngine.ts';
import type {
  GovernedOfflineQueueItem,
  GovernorCategoryMetrics,
  MemoryBudgetConfig,
  MemoryOperationPriorityClass,
  MemoryResourceDashboardSnapshot,
  QuotaPressureState,
  UnifiedMemoryStore,
} from '../types/memoryIntelligence.types.ts';

export const DEFAULT_MEMORY_BUDGET_CONFIG: MemoryBudgetConfig = {
  maxDailyReads: 3500,
  maxDailyWrites: 1200,
  maxDailyDeletes: 300,
  maxStorageBytes: 5 * 1024 * 1024,
  perCategoryMaxBytes: 1024 * 1024,
  maxPendingSyncQueue: 100,
  maxDocBytes: 750 * 1024,
  sharedProjectHeadroomRatio: 0.25,
  stormWindowMs: 10_000,
  maxEventsPerModuleWindow: 15,
};

function hashShort(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export interface MemoryBudgetGovernorState {
  config: MemoryBudgetConfig;
  pressureState: QuotaPressureState;
  circuitOpen: boolean;
  circuitReason?: string;
  sharedProjectUsageRatio: number;
  estimatedReads: number;
  estimatedWrites: number;
  estimatedDeletes: number;
  estimatedStorageBytes: number;
  outboundTransferBytes: number;
  activeListeners: number;
  optionalOperationsDeferred: number;
  duplicateWritesPrevented: number;
  byCategory: Record<string, GovernorCategoryMetrics>;
  seenIdempotencyKeys: Set<string>;
  recentPayloadHashes: Map<string, string>;
  moduleWindowTimestamps: Map<string, number[]>;
  blockedStormModules: Set<string>;
  offlineQueue: GovernedOfflineQueueItem[];
  /** Explicit channel counters separating IndexedDB/localStorage/Drive from Firestore */
  localIndexedDbOps: { reads: number; writes: number; deletes: number; estimatedBytes: number };
  localStorageFallbackOps: { reads: number; writes: number; deletes: number };
  driveBackupOps: { uploads: number; downloads: number };
}

export function createMemoryBudgetGovernor(
  config: Partial<MemoryBudgetConfig> = {}
): MemoryBudgetGovernorState {
  return {
    config: { ...DEFAULT_MEMORY_BUDGET_CONFIG, ...config },
    pressureState: 'normal',
    circuitOpen: false,
    sharedProjectUsageRatio: 0,
    estimatedReads: 0,
    estimatedWrites: 0,
    estimatedDeletes: 0,
    estimatedStorageBytes: 0,
    outboundTransferBytes: 0,
    activeListeners: 0,
    optionalOperationsDeferred: 0,
    duplicateWritesPrevented: 0,
    byCategory: {},
    seenIdempotencyKeys: new Set<string>(),
    recentPayloadHashes: new Map<string, string>(),
    moduleWindowTimestamps: new Map<string, number[]>(),
    blockedStormModules: new Set<string>(),
    offlineQueue: [],
    localIndexedDbOps: { reads: 0, writes: 0, deletes: 0, estimatedBytes: 0 },
    localStorageFallbackOps: { reads: 0, writes: 0, deletes: 0 },
    driveBackupOps: { uploads: 0, downloads: 0 },
  };
}

const GOVERNOR_STORAGE_PREFIX = 'ff_memory_budget_governor_v1_';

export function serializeMemoryBudgetGovernor(governor: MemoryBudgetGovernorState): string {
  return JSON.stringify({
    dateKey: new Date().toISOString().slice(0, 10),
    pressureState: governor.pressureState,
    circuitOpen: governor.circuitOpen,
    circuitReason: governor.circuitReason,
    sharedProjectUsageRatio: governor.sharedProjectUsageRatio,
    estimatedReads: governor.estimatedReads,
    estimatedWrites: governor.estimatedWrites,
    estimatedDeletes: governor.estimatedDeletes,
    estimatedStorageBytes: governor.estimatedStorageBytes,
    outboundTransferBytes: governor.outboundTransferBytes,
    activeListeners: governor.activeListeners,
    optionalOperationsDeferred: governor.optionalOperationsDeferred,
    duplicateWritesPrevented: governor.duplicateWritesPrevented,
    byCategory: governor.byCategory,
    seenIdempotencyKeys: Array.from(governor.seenIdempotencyKeys).slice(-500),
    blockedStormModules: Array.from(governor.blockedStormModules),
    offlineQueue: governor.offlineQueue.slice(-100),
    localIndexedDbOps: governor.localIndexedDbOps,
    localStorageFallbackOps: governor.localStorageFallbackOps,
    driveBackupOps: governor.driveBackupOps,
  });
}

export function loadPersistentMemoryBudgetGovernor(
  uid: string,
  config: Partial<MemoryBudgetConfig> = {}
): MemoryBudgetGovernorState {
  const base = createMemoryBudgetGovernor(config);
  const cleanUid = (uid || 'usr_guest').trim() || 'usr_guest';
  if (typeof localStorage === 'undefined') return base;
  try {
    const raw = localStorage.getItem(`${GOVERNOR_STORAGE_PREFIX}${cleanUid}`);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Record<string, any>;
    const todayKey = new Date().toISOString().slice(0, 10);
    if (parsed.dateKey && parsed.dateKey !== todayKey) {
      return base;
    }
    base.pressureState = parsed.pressureState ?? base.pressureState;
    base.circuitOpen = Boolean(parsed.circuitOpen);
    base.circuitReason = typeof parsed.circuitReason === 'string' ? parsed.circuitReason : undefined;
    base.sharedProjectUsageRatio = Number(parsed.sharedProjectUsageRatio) || 0;
    base.estimatedReads = Number(parsed.estimatedReads) || 0;
    base.estimatedWrites = Number(parsed.estimatedWrites) || 0;
    base.estimatedDeletes = Number(parsed.estimatedDeletes) || 0;
    base.estimatedStorageBytes = Number(parsed.estimatedStorageBytes) || 0;
    base.outboundTransferBytes = Number(parsed.outboundTransferBytes) || 0;
    base.activeListeners = Number(parsed.activeListeners) || 0;
    base.optionalOperationsDeferred = Number(parsed.optionalOperationsDeferred) || 0;
    base.duplicateWritesPrevented = Number(parsed.duplicateWritesPrevented) || 0;
    base.byCategory = parsed.byCategory && typeof parsed.byCategory === 'object' ? parsed.byCategory : {};
    base.seenIdempotencyKeys = new Set(Array.isArray(parsed.seenIdempotencyKeys) ? parsed.seenIdempotencyKeys : []);
    base.blockedStormModules = new Set(Array.isArray(parsed.blockedStormModules) ? parsed.blockedStormModules : []);
    base.offlineQueue = Array.isArray(parsed.offlineQueue) ? parsed.offlineQueue : [];
    if (parsed.localIndexedDbOps) base.localIndexedDbOps = { ...base.localIndexedDbOps, ...parsed.localIndexedDbOps };
    if (parsed.localStorageFallbackOps) base.localStorageFallbackOps = { ...base.localStorageFallbackOps, ...parsed.localStorageFallbackOps };
    if (parsed.driveBackupOps) base.driveBackupOps = { ...base.driveBackupOps, ...parsed.driveBackupOps };
    recomputePressureState(base);
    return base;
  } catch {
    return base;
  }
}

export function savePersistentMemoryBudgetGovernor(
  uid: string,
  governor: MemoryBudgetGovernorState
): boolean {
  const cleanUid = (uid || 'usr_guest').trim() || 'usr_guest';
  if (typeof localStorage === 'undefined') return false;
  try {
    localStorage.setItem(`${GOVERNOR_STORAGE_PREFIX}${cleanUid}`, serializeMemoryBudgetGovernor(governor));
    return true;
  } catch {
    return false;
  }
}

export function recordStorageChannelOp(
  governor: MemoryBudgetGovernorState,
  channel: 'indexeddb' | 'localstorage_fallback' | 'drive_backup',
  kind: 'read' | 'write' | 'delete' | 'upload' | 'download',
  bytes = 0
): void {
  if (channel === 'indexeddb') {
    if (kind === 'read') governor.localIndexedDbOps.reads += 1;
    else if (kind === 'write') {
      governor.localIndexedDbOps.writes += 1;
      governor.localIndexedDbOps.estimatedBytes += Math.max(0, bytes);
    } else if (kind === 'delete') governor.localIndexedDbOps.deletes += 1;
  } else if (channel === 'localstorage_fallback') {
    if (kind === 'read') governor.localStorageFallbackOps.reads += 1;
    else if (kind === 'write') governor.localStorageFallbackOps.writes += 1;
    else if (kind === 'delete') governor.localStorageFallbackOps.deletes += 1;
  } else if (channel === 'drive_backup') {
    if (kind === 'upload') governor.driveBackupOps.uploads += 1;
    else if (kind === 'download') governor.driveBackupOps.downloads += 1;
  }
}

export function updateSharedProjectContention(
  governor: MemoryBudgetGovernorState,
  sharedProjectUsageRatio: number
): QuotaPressureState {
  governor.sharedProjectUsageRatio = Math.max(0, Math.min(1.5, sharedProjectUsageRatio));
  return recomputePressureState(governor);
}

export function recomputePressureState(
  governor: MemoryBudgetGovernorState
): QuotaPressureState {
  const { config } = governor;
  const effectiveScale = Math.max(0.1, 1 - config.sharedProjectHeadroomRatio);
  const readRatio = governor.estimatedReads / Math.max(1, config.maxDailyReads * effectiveScale);
  const writeRatio = governor.estimatedWrites / Math.max(1, config.maxDailyWrites * effectiveScale);
  const deleteRatio = governor.estimatedDeletes / Math.max(1, config.maxDailyDeletes * effectiveScale);
  const storageRatio = governor.estimatedStorageBytes / Math.max(1, config.maxStorageBytes);
  const maxRatio = Math.max(
    readRatio,
    writeRatio,
    deleteRatio,
    storageRatio,
    governor.sharedProjectUsageRatio
  );

  if (maxRatio >= 1) {
    governor.pressureState = 'quota_exhausted';
    governor.circuitOpen = true;
    governor.circuitReason = governor.circuitReason || 'Quota budget exhausted';
  } else if (maxRatio >= 0.9) {
    governor.pressureState = 'critical';
  } else if (maxRatio >= 0.75) {
    governor.pressureState = 'high';
  } else if (maxRatio >= 0.5) {
    governor.pressureState = 'elevated';
  } else {
    governor.pressureState = 'normal';
  }

  return governor.pressureState;
}

export interface GovernedOperationInput {
  kind: 'read' | 'write' | 'delete';
  moduleId: string;
  category: string;
  priorityClass: MemoryOperationPriorityClass;
  userId?: string;
  idempotencyKey?: string;
  payloadHash?: string;
  estimatedBytes?: number;
  outboundBytes?: number;
  nowMs?: number;
}

export interface GovernedOperationDecision {
  allowed: boolean;
  deferred: boolean;
  duplicatePrevented: boolean;
  stormBlocked: boolean;
  queuedOffline: boolean;
  pressureState: QuotaPressureState;
  reason?: string;
}

/**
 * Evaluates and meters a memory read/write/delete operation against:
 * 1. Write storm protection per module
 * 2. Idempotency & unchanged payload deduplication
 * 3. Emergency circuit breaker & pressure-based priority gating
 */
export function governMemoryOperation(
  governor: MemoryBudgetGovernorState,
  op: GovernedOperationInput
): GovernedOperationDecision {
  const nowMs = op.nowMs ?? Date.now();
  recomputePressureState(governor);

  // 1. Write storm protection (isolated per faulty module; never blocks essential ops from healthy modules)
  if (op.kind === 'write') {
    const windowStart = nowMs - governor.config.stormWindowMs;
    const prevTimes = (governor.moduleWindowTimestamps.get(op.moduleId) ?? []).filter(
      (t) => t >= windowStart
    );
    prevTimes.push(nowMs);
    governor.moduleWindowTimestamps.set(op.moduleId, prevTimes);

    if (
      prevTimes.length > governor.config.maxEventsPerModuleWindow &&
      op.priorityClass !== 'essential'
    ) {
      governor.blockedStormModules.add(op.moduleId);
      governor.optionalOperationsDeferred += 1;
      return {
        allowed: false,
        deferred: true,
        duplicatePrevented: false,
        stormBlocked: true,
        queuedOffline: false,
        pressureState: governor.pressureState,
        reason: `Write storm detected in module "${op.moduleId}".`,
      };
    }
  }

  // 2. Duplicate / unchanged payload protection
  if (op.kind === 'write') {
    if (op.idempotencyKey && governor.seenIdempotencyKeys.has(op.idempotencyKey)) {
      governor.duplicateWritesPrevented += 1;
      return {
        allowed: false,
        deferred: false,
        duplicatePrevented: true,
        stormBlocked: false,
        queuedOffline: false,
        pressureState: governor.pressureState,
        reason: 'Duplicate idempotencyKey prevented.',
      };
    }
    if (op.payloadHash) {
      const dedupeScope = `${op.moduleId}:${op.category}`;
      if (governor.recentPayloadHashes.get(dedupeScope) === op.payloadHash) {
        governor.duplicateWritesPrevented += 1;
        return {
          allowed: false,
          deferred: false,
          duplicatePrevented: true,
          stormBlocked: false,
          queuedOffline: false,
          pressureState: governor.pressureState,
          reason: 'Identical payload hash unchanged.',
        };
      }
      governor.recentPayloadHashes.set(dedupeScope, op.payloadHash);
    }
  }

  // 3. Circuit breaker & Quota pressure gating
  if (governor.circuitOpen || governor.pressureState === 'quota_exhausted') {
    let queuedOffline = false;
    if (op.kind === 'write' && (op.priorityClass === 'essential' || op.priorityClass === 'important')) {
      enqueueGovernedOfflineSync(governor, {
        idempotencyKey: op.idempotencyKey ?? `offline_${hashShort(`${op.moduleId}:${op.category}:${nowMs}`)}`,
        userId: op.userId ?? 'unknown',
        moduleId: op.moduleId,
        category: op.category,
        priorityClass: op.priorityClass,
        payloadHash: op.payloadHash ?? String(nowMs),
        queuedAt: new Date(nowMs).toISOString(),
      });
      queuedOffline = true;
    } else if (op.priorityClass === 'optional' || op.priorityClass === 'regenerable') {
      governor.optionalOperationsDeferred += 1;
    }
    return {
      allowed: false,
      deferred: true,
      duplicatePrevented: false,
      stormBlocked: false,
      queuedOffline,
      pressureState: governor.pressureState,
      reason: 'Circuit breaker open or quota exhausted.',
    };
  }

  if (
    (governor.pressureState === 'high' || governor.pressureState === 'critical') &&
    (op.priorityClass === 'optional' || op.priorityClass === 'regenerable')
  ) {
    governor.optionalOperationsDeferred += 1;
    return {
      allowed: false,
      deferred: true,
      duplicatePrevented: false,
      stormBlocked: false,
      queuedOffline: false,
      pressureState: governor.pressureState,
      reason: `Deferred ${op.priorityClass} operation under ${governor.pressureState} quota pressure.`,
    };
  }

  if (
    governor.pressureState === 'critical' &&
    op.priorityClass === 'important' &&
    op.kind === 'write'
  ) {
    enqueueGovernedOfflineSync(governor, {
      idempotencyKey: op.idempotencyKey ?? `crit_${hashShort(`${op.moduleId}:${op.category}:${nowMs}`)}`,
      userId: op.userId ?? 'unknown',
      moduleId: op.moduleId,
      category: op.category,
      priorityClass: op.priorityClass,
      payloadHash: op.payloadHash ?? String(nowMs),
      queuedAt: new Date(nowMs).toISOString(),
    });
    return {
      allowed: false,
      deferred: true,
      duplicatePrevented: false,
      stormBlocked: false,
      queuedOffline: true,
      pressureState: governor.pressureState,
      reason: 'Coalesced important write under critical pressure.',
    };
  }

  // 4. Record allowed operation metrics
  if (!governor.byCategory[op.category]) {
    governor.byCategory[op.category] = { reads: 0, writes: 0, estimatedBytes: 0 };
  }
  const catStats = governor.byCategory[op.category];

  if (op.kind === 'read') {
    governor.estimatedReads += 1;
    catStats.reads += 1;
  } else if (op.kind === 'write') {
    governor.estimatedWrites += 1;
    catStats.writes += 1;
    const bytes = Math.max(0, op.estimatedBytes ?? 0);
    governor.estimatedStorageBytes += bytes;
    catStats.estimatedBytes += bytes;
    if (op.idempotencyKey) {
      governor.seenIdempotencyKeys.add(op.idempotencyKey);
    }
  } else if (op.kind === 'delete') {
    governor.estimatedDeletes += 1;
  }

  governor.outboundTransferBytes += Math.max(0, op.outboundBytes ?? 0);
  recomputePressureState(governor);

  return {
    allowed: true,
    deferred: false,
    duplicatePrevented: false,
    stormBlocked: false,
    queuedOffline: false,
    pressureState: governor.pressureState,
  };
}

/* -------------------------------------------------------------------------- */
/* SAFE COMPACTION (NEVER DELETES AUTHORITATIVE LEARNING/COMPLETION HISTORY)  */
/* -------------------------------------------------------------------------- */

export function runSafeMemoryCompaction(
  store: UnifiedMemoryStore,
  governor: MemoryBudgetGovernorState,
  nowIso = new Date().toISOString()
): {
  removedExpiredWorking: number;
  deduplicatedCrossLinks: number;
  bytesReclaimedEstimate: number;
} {
  const exp = runApplicationLevelExpiration(store, nowIso);

  let deduplicatedCrossLinks = 0;
  if (store.crossMemoryLinks && store.crossMemoryLinks.length > 0) {
    const seen = new Set<string>();
    const kept = [];
    for (const link of store.crossMemoryLinks) {
      if (seen.has(link.linkId)) {
        deduplicatedCrossLinks += 1;
        continue;
      }
      seen.add(link.linkId);
      kept.push(link);
    }
    store.crossMemoryLinks = kept;
  }

  const bytesReclaimedEstimate = exp.expiredWorkingCount * 256 + deduplicatedCrossLinks * 128;
  governor.estimatedStorageBytes = Math.max(
    0,
    governor.estimatedStorageBytes - bytesReclaimedEstimate
  );
  recomputePressureState(governor);

  return {
    removedExpiredWorking: exp.expiredWorkingCount,
    deduplicatedCrossLinks,
    bytesReclaimedEstimate,
  };
}

/* -------------------------------------------------------------------------- */
/* OFFLINE QUEUE GOVERNANCE & CIRCUIT BREAKER                                 */
/* -------------------------------------------------------------------------- */

export function enqueueGovernedOfflineSync(
  governor: MemoryBudgetGovernorState,
  item: Omit<GovernedOfflineQueueItem, 'syncId' | 'status' | 'attempts'>
): { queued: boolean; evictedLowPriority: boolean } {
  const existing = governor.offlineQueue.find(
    (q) => q.idempotencyKey === item.idempotencyKey && q.status !== 'synced'
  );
  if (existing) {
    governor.duplicateWritesPrevented += 1;
    return { queued: false, evictedLowPriority: false };
  }

  let evictedLowPriority = false;
  while (governor.offlineQueue.length >= governor.config.maxPendingSyncQueue) {
    // Evict lowest priority non-essential items first; never drop essential if avoidable
    const idxRegen = governor.offlineQueue.findIndex((q) => q.priorityClass === 'regenerable');
    const idxOpt = governor.offlineQueue.findIndex((q) => q.priorityClass === 'optional');
    const evictIdx = idxRegen !== -1 ? idxRegen : idxOpt;
    if (evictIdx !== -1) {
      governor.offlineQueue.splice(evictIdx, 1);
      evictedLowPriority = true;
    } else if (item.priorityClass !== 'essential') {
      return { queued: false, evictedLowPriority: false };
    } else {
      governor.offlineQueue.shift();
    }
  }

  governor.offlineQueue.push({
    ...item,
    syncId: `govsync_${hashShort(item.idempotencyKey)}`,
    status: 'pending',
    attempts: 0,
  });
  return { queued: true, evictedLowPriority };
}

export function flushGovernedOfflineQueue(
  governor: MemoryBudgetGovernorState,
  revalidateSourceRevision: (item: GovernedOfflineQueueItem) => boolean,
  syncHandler: (item: GovernedOfflineQueueItem) => boolean,
  options: { isOnline?: boolean } = {}
): { synced: number; failed: number; pending: number; circuitOpen: boolean } {
  const isOnline = options.isOnline ?? true;
  if (!isOnline || governor.circuitOpen || governor.pressureState === 'quota_exhausted') {
    const pending = governor.offlineQueue.filter((q) => q.status === 'pending').length;
    const failed = governor.offlineQueue.filter((q) => q.status === 'failed').length;
    return { synced: 0, failed, pending, circuitOpen: governor.circuitOpen };
  }

  let synced = 0;
  let failed = 0;
  for (const item of governor.offlineQueue) {
    if (item.status === 'synced') continue;
    if (governor.circuitOpen) break;

    if (!revalidateSourceRevision(item)) {
      item.status = 'failed';
      item.lastError = 'Stale source revision rejected before sync.';
      failed += 1;
      continue;
    }

    item.attempts += 1;
    const ok = syncHandler(item);
    if (ok) {
      item.status = 'synced';
      governor.seenIdempotencyKeys.add(item.idempotencyKey);
      governor.estimatedWrites += 1;
      synced += 1;
      recomputePressureState(governor);
    } else {
      item.status = 'failed';
      item.lastError = 'Cloud sync failed; local state preserved without claiming sync.';
      tripEmergencyCircuitBreaker(governor, item.lastError);
      failed += 1;
      break;
    }
  }

  const pending = governor.offlineQueue.filter((q) => q.status === 'pending').length;
  return { synced, failed, pending, circuitOpen: governor.circuitOpen };
}

export function tripEmergencyCircuitBreaker(
  governor: MemoryBudgetGovernorState,
  reason: string
): void {
  governor.circuitOpen = true;
  governor.circuitReason = reason;
}

export function attemptCircuitBreakerRecovery(
  governor: MemoryBudgetGovernorState
): { recovered: boolean; pressureState: QuotaPressureState } {
  recomputePressureState(governor);
  if (governor.pressureState !== 'quota_exhausted') {
    governor.circuitOpen = false;
    governor.circuitReason = undefined;
    return { recovered: true, pressureState: governor.pressureState };
  }
  return { recovered: false, pressureState: governor.pressureState };
}

export function getMemoryResourceDashboard(
  governor: MemoryBudgetGovernorState
): MemoryResourceDashboardSnapshot {
  const pendingSyncCount = governor.offlineQueue.filter((q) => q.status === 'pending').length;
  const syncedCount = governor.offlineQueue.filter((q) => q.status === 'synced').length;
  const failedSyncCount = governor.offlineQueue.filter((q) => q.status === 'failed').length;

  return {
    isLocalEstimate: true,
    actualFirebaseUsageAvailable: false,
    pressureState: governor.pressureState,
    circuitOpen: governor.circuitOpen,
    estimatedStorageBytes: governor.estimatedStorageBytes,
    estimatedReads: governor.estimatedReads,
    estimatedWrites: governor.estimatedWrites,
    estimatedDeletes: governor.estimatedDeletes,
    outboundTransferBytes: governor.outboundTransferBytes,
    activeListeners: governor.activeListeners,
    pendingSyncCount,
    syncedCount,
    failedSyncCount,
    optionalOperationsDeferred: governor.optionalOperationsDeferred,
    duplicateWritesPrevented: governor.duplicateWritesPrevented,
    blockedStormModules: Array.from(governor.blockedStormModules),
    unsyncedAtRiskWarning: pendingSyncCount > 0 || failedSyncCount > 0,
    byCategory: { ...governor.byCategory },
    localIndexedDbOps: { ...governor.localIndexedDbOps },
    localStorageFallbackOps: { ...governor.localStorageFallbackOps },
    driveBackupOps: { ...governor.driveBackupOps },
    firestoreOps: {
      reads: 0,
      writes: 0,
      deletes: 0,
      note: 'Personal, Mistake, and Unified Memory perform 0 normal Firestore operations (IndexedDB + optional Drive backup only).',
    },
    storageChannelNote:
      'Local IndexedDB/localStorage/Drive estimates are tracked separately from Firebase Console Spark quotas.',
  };
}
