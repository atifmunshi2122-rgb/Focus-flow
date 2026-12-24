/**
 * Fitness 2.0 — Phase 7: Offline Fitness Studio Engine (Zero AI)
 * Tracks local-first readiness, idempotent offline session queue, and safe reconnect reconciliation.
 * Never claims data is synced until explicitly acknowledged.
 */

export type OfflineSyncItemType = 'studio_session' | 'sports_session' | 'mobility_session' | 'recovery_checkin';

export interface OfflineQueueItem {
  id: string;
  idempotencyKey: string;
  type: OfflineSyncItemType;
  label: string;
  createdAt: string;
  status: 'pending' | 'synced' | 'failed';
  errorMessage?: string;
}

export interface FitnessOfflineStore {
  queue: OfflineQueueItem[];
  lastSyncedAt: string | null;
}

const OFFLINE_STORAGE_PREFIX = 'ff_fit2_offline_v1_';

export function defaultFitnessOfflineStore(): FitnessOfflineStore {
  return { queue: [], lastSyncedAt: null };
}

export function loadFitnessOfflineStore(uid?: string | null): FitnessOfflineStore {
  if (typeof window === 'undefined') return defaultFitnessOfflineStore();
  try {
    const raw = window.localStorage.getItem(`${OFFLINE_STORAGE_PREFIX}${uid || 'guest'}`);
    if (!raw) return defaultFitnessOfflineStore();
    const parsed = JSON.parse(raw) as Partial<FitnessOfflineStore>;
    return {
      queue: Array.isArray(parsed.queue) ? parsed.queue : [],
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
    };
  } catch {
    return defaultFitnessOfflineStore();
  }
}

export function saveFitnessOfflineStore(
  uid: string | null | undefined,
  store: FitnessOfflineStore
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${OFFLINE_STORAGE_PREFIX}${uid || 'guest'}`, JSON.stringify(store));
  } catch {
    // ignore
  }
}

/** Idempotent enqueue — deduplicates strictly by idempotencyKey. */
export function enqueueOfflineItem(
  store: FitnessOfflineStore,
  item: Omit<OfflineQueueItem, 'status'>
): { store: FitnessOfflineStore; added: boolean } {
  if (store.queue.some((q) => q.idempotencyKey === item.idempotencyKey)) {
    return { store, added: false };
  }
  return {
    added: true,
    store: {
      ...store,
      queue: [{ ...item, status: 'pending' as const }, ...store.queue].slice(0, 200),
    },
  };
}

/** Mark pending items synced after explicit confirmation; never silently discards failed items. */
export function markOfflineItemsSynced(
  store: FitnessOfflineStore,
  idempotencyKeys: string[],
  syncedAtIso = new Date().toISOString()
): FitnessOfflineStore {
  const keySet = new Set(idempotencyKeys);
  return {
    lastSyncedAt: syncedAtIso,
    queue: store.queue.map((q) =>
      keySet.has(q.idempotencyKey) ? { ...q, status: 'synced' as const, errorMessage: undefined } : q
    ),
  };
}

export function getOfflineQueueStats(store: FitnessOfflineStore): {
  pending: number;
  synced: number;
  failed: number;
} {
  let pending = 0;
  let synced = 0;
  let failed = 0;
  for (const q of store.queue) {
    if (q.status === 'pending') pending += 1;
    else if (q.status === 'synced') synced += 1;
    else failed += 1;
  }
  return { pending, synced, failed };
}
