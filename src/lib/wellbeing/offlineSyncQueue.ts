/**
 * Digital Wellbeing 2.0 — Durable Per-UID Offline Sync Queue (H1-H4, E3)
 * Features:
 *   - Strict per-UID queue isolation (never uploads previous UID's pending data to new UID)
 *   - Deletion-generation invalidation (deleted events never resurrect on reconnect)
 *   - Corrupt queue quarantine (quarantines malformed payload & preserves recoverable items)
 *   - Bounded capacity with explicit backpressure (never silently truncates unacknowledged events)
 *   - Exponential backoff with deterministic jitter & confirmed-write acknowledgement
 */

export type SyncQueueItemKind = 'daily_summary' | 'config' | 'delete_cloud_history';

export interface WellbeingSyncQueueItem {
  id: string;
  ownerUid: string;
  kind: SyncQueueItemKind;
  dateStr?: string;
  deletionGeneration: number;
  createdAtMs: number;
  attempts: number;
  nextAttemptAtMs: number;
  lastError?: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const MAX_SYNC_QUEUE_ITEMS = 100;
const QUEUE_KEY_PREFIX = 'ff_wb2_sync_queue_v2_';
const QUARANTINE_KEY_PREFIX = 'ff_wb2_sync_quarantine_v1_';
const DELETION_GEN_PREFIX = 'ff_wb2_del_gen_v1_';

function getStorage(custom?: StorageLike): StorageLike | null {
  if (custom) return custom;
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  return null;
}

export function getDeletionGeneration(uid: string, storage?: StorageLike): number {
  const store = getStorage(storage);
  if (!store || !uid) return 0;
  const raw = store.getItem(`${DELETION_GEN_PREFIX}${uid}`);
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? Math.floor(num) : 0;
}

export function bumpDeletionGeneration(uid: string, storage?: StorageLike): number {
  const next = getDeletionGeneration(uid, storage) + 1;
  const store = getStorage(storage);
  if (store && uid) {
    try {
      store.setItem(`${DELETION_GEN_PREFIX}${uid}`, String(next));
      // Purge any queued items from older generations so deleted events never reappear
      const existing = loadUserSyncQueue(uid, store);
      const valid = existing.filter(
        (it) => it.kind === 'delete_cloud_history' || (it.deletionGeneration ?? 0) >= next
      );
      store.setItem(`${QUEUE_KEY_PREFIX}${uid}`, JSON.stringify(valid));
    } catch {
      // ignore
    }
  }
  return next;
}

export function getQuarantinedQueuePayload(uid: string, storage?: StorageLike): string | null {
  const store = getStorage(storage);
  if (!store || !uid) return null;
  return store.getItem(`${QUARANTINE_KEY_PREFIX}${uid}`);
}

/**
 * Exponential backoff with bounded jitter:
 * base 2s * 2^(attempts-1), capped at 5 min, + deterministic/random jitter up to 25%.
 */
export function computeBackoffDelayMs(attempts: number, jitterRatio = Math.random()): number {
  const safeAttempts = Math.max(1, Math.min(10, Math.round(attempts)));
  const baseMs = Math.min(300_000, 2000 * Math.pow(2, safeAttempts - 1));
  const clampedJitter = Math.max(0, Math.min(1, jitterRatio));
  return Math.round(baseMs + baseMs * 0.25 * clampedJitter);
}

export function loadUserSyncQueue(uid: string, storage?: StorageLike): WellbeingSyncQueueItem[] {
  if (!uid) return [];
  const store = getStorage(storage);
  if (!store) return [];
  const key = `${QUEUE_KEY_PREFIX}${uid}`;
  const raw = store.getItem(key);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      store.setItem(`${QUARANTINE_KEY_PREFIX}${uid}`, raw);
      store.removeItem(key);
      return [];
    }
    const valid: WellbeingSyncQueueItem[] = [];
    const invalid: unknown[] = [];
    for (const item of parsed) {
      if (item && typeof item === 'object' && item.id && item.ownerUid === uid && item.kind) {
        valid.push({
          ...item,
          deletionGeneration: Number((item as WellbeingSyncQueueItem).deletionGeneration || 0),
        });
      } else {
        invalid.push(item);
      }
    }
    if (invalid.length > 0) {
      store.setItem(`${QUARANTINE_KEY_PREFIX}${uid}`, JSON.stringify(invalid));
    }
    return valid;
  } catch {
    // Quarantine corrupt payload rather than silently deleting it
    try {
      store.setItem(`${QUARANTINE_KEY_PREFIX}${uid}`, raw);
      store.removeItem(key);
    } catch {
      // ignore
    }
    return [];
  }
}

export function saveUserSyncQueue(
  uid: string,
  items: WellbeingSyncQueueItem[],
  storage?: StorageLike
): { ok: boolean; error?: string } {
  if (!uid) return { ok: false, error: 'MISSING_UID' };
  const store = getStorage(storage);
  if (!store) return { ok: false, error: 'STORAGE_UNAVAILABLE' };
  const isolated = items.filter((it) => it.ownerUid === uid);
  if (isolated.length > MAX_SYNC_QUEUE_ITEMS) {
    return { ok: false, error: 'QUEUE_CAPACITY_REACHED' };
  }
  try {
    store.setItem(`${QUEUE_KEY_PREFIX}${uid}`, JSON.stringify(isolated));
    return { ok: true };
  } catch {
    return { ok: false, error: 'STORAGE_QUOTA_EXCEEDED' };
  }
}

/**
 * Enqueues an idempotent sync job for `uid` with explicit backpressure (no silent truncation).
 */
export function enqueueSyncItem(params: {
  uid: string;
  kind: SyncQueueItemKind;
  dateStr?: string;
  nowMs?: number;
  storage?: StorageLike;
}): { items: WellbeingSyncQueueItem[]; accepted: boolean; error?: string } {
  const { uid, kind, dateStr, nowMs = Date.now(), storage } = params;
  if (!uid) return { items: [], accepted: false, error: 'MISSING_UID' };
  const id = dateStr ? `${kind}:${dateStr}` : kind;
  const existing = loadUserSyncQueue(uid, storage);
  const currentGen = getDeletionGeneration(uid, storage);
  const already = existing.find((it) => it.id === id && it.ownerUid === uid);

  let next: WellbeingSyncQueueItem[];
  if (already) {
    next = existing.map((it) =>
      it.id === id
        ? { ...it, deletionGeneration: currentGen, nextAttemptAtMs: Math.min(it.nextAttemptAtMs, nowMs) }
        : it
    );
  } else {
    if (existing.length >= MAX_SYNC_QUEUE_ITEMS && kind !== 'delete_cloud_history') {
      return { items: existing, accepted: false, error: 'QUEUE_CAPACITY_REACHED' };
    }
    next = [
      ...existing,
      {
        id,
        ownerUid: uid,
        kind,
        dateStr,
        deletionGeneration: currentGen,
        createdAtMs: nowMs,
        attempts: 0,
        nextAttemptAtMs: nowMs,
      },
    ];
  }
  const saveRes = saveUserSyncQueue(uid, next, storage);
  if (!saveRes.ok) {
    return { items: existing, accepted: false, error: saveRes.error };
  }
  return { items: next, accepted: true };
}

/**
 * Processes due queue items for `activeUid` sequentially.
 * Rejects stale deletion-generation items so deleted events never resurrect.
 * An item is removed ONLY when `executor` resolves `true` (confirmed server persistence).
 */
export async function processUserSyncQueue(params: {
  activeUid: string;
  executor: (item: WellbeingSyncQueueItem) => Promise<boolean>;
  nowMs?: number;
  jitterRatio?: number;
  storage?: StorageLike;
}): Promise<{
  processed: number;
  succeeded: number;
  failed: number;
  remaining: number;
  rejectedStaleGeneration: number;
}> {
  const { activeUid, executor, nowMs = Date.now(), jitterRatio, storage } = params;
  if (!activeUid) {
    return { processed: 0, succeeded: 0, failed: 0, remaining: 0, rejectedStaleGeneration: 0 };
  }

  const queue = loadUserSyncQueue(activeUid, storage);
  if (queue.length === 0) {
    return { processed: 0, succeeded: 0, failed: 0, remaining: 0, rejectedStaleGeneration: 0 };
  }

  const currentGen = getDeletionGeneration(activeUid, storage);
  let processed = 0;
  let succeeded = 0;
  let failed = 0;
  let rejectedStaleGeneration = 0;
  const remaining: WellbeingSyncQueueItem[] = [];

  for (const item of queue) {
    if (item.ownerUid !== activeUid) continue;
    if (item.kind !== 'delete_cloud_history' && (item.deletionGeneration ?? 0) < currentGen) {
      rejectedStaleGeneration++;
      continue;
    }

    if (item.nextAttemptAtMs > nowMs) {
      remaining.push(item);
      continue;
    }

    processed++;
    try {
      const ok = await executor(item);
      if (ok) {
        succeeded++;
      } else {
        failed++;
        const nextAttempts = item.attempts + 1;
        remaining.push({
          ...item,
          attempts: nextAttempts,
          nextAttemptAtMs: nowMs + computeBackoffDelayMs(nextAttempts, jitterRatio),
          lastError: 'Server did not acknowledge persistence',
        });
      }
    } catch (err) {
      failed++;
      const nextAttempts = item.attempts + 1;
      remaining.push({
        ...item,
        attempts: nextAttempts,
        nextAttemptAtMs: nowMs + computeBackoffDelayMs(nextAttempts, jitterRatio),
        lastError: err instanceof Error ? err.message : 'Sync failed',
      });
    }
  }

  saveUserSyncQueue(activeUid, remaining, storage);
  return {
    processed,
    succeeded,
    failed,
    remaining: remaining.length,
    rejectedStaleGeneration,
  };
}
