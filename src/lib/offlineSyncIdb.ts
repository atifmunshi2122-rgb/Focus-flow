export type OfflineQueueOpKind = 'create_expense' | 'create_task' | 'log_focus_session';

export interface OfflineSyncQueueItem {
  id: string;
  uid: string;
  kind: OfflineQueueOpKind;
  payload: Record<string, unknown>;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

const DB_NAME = 'focusflow_offline_sync_v1';
const DB_VERSION = 1;
const STORE_NAME = 'pending_ops';

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('uid', 'uid', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
    req.onblocked = () => reject(new Error('IndexedDB open blocked by another tab'));
  });
}

export async function enqueueOfflineOperation(params: {
  uid: string;
  kind: OfflineQueueOpKind;
  payload: Record<string, unknown>;
}): Promise<OfflineSyncQueueItem> {
  const item: OfflineSyncQueueItem = {
    id: `idb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    uid: params.uid,
    kind: params.kind,
    payload: params.payload,
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
  const db = await openOfflineDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to enqueue offline op'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
    return item;
  } finally {
    db.close();
  }
}

export async function getPendingOfflineOperations(uid?: string): Promise<OfflineSyncQueueItem[]> {
  const db = await openOfflineDb();
  try {
    return await new Promise<OfflineSyncQueueItem[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = uid ? store.index('uid').getAll(uid) : store.getAll();
      req.onsuccess = () => {
        const rows = (req.result || []) as OfflineSyncQueueItem[];
        rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        resolve(rows);
      };
      req.onerror = () => reject(req.error || new Error('Failed to read offline queue'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
  } finally {
    db.close();
  }
}

export async function removeOfflineOperation(id: string): Promise<void> {
  const db = await openOfflineDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to delete offline op'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
  } finally {
    db.close();
  }
}

async function updateOfflineOperation(item: OfflineSyncQueueItem): Promise<void> {
  const db = await openOfflineDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to update offline op'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
  } finally {
    db.close();
  }
}

export async function flushOfflineSyncQueue(params: {
  uid: string;
  executor: (item: OfflineSyncQueueItem) => Promise<void>;
}): Promise<{ flushed: number; remaining: number }> {
  const pending = await getPendingOfflineOperations(params.uid);
  let flushed = 0;
  for (const item of pending) {
    try {
      await params.executor(item);
      await removeOfflineOperation(item.id);
      flushed++;
    } catch (err) {
      try {
        await updateOfflineOperation({
          ...item,
          attempts: item.attempts + 1,
          lastError: err instanceof Error ? err.message : String(err),
        });
      } catch {
        // Best effort attempt/error recording
      }
      // Stop flushing on first network/server failure to preserve ordering
      break;
    }
  }
  const after = await getPendingOfflineOperations(params.uid);
  return { flushed, remaining: after.length };
}
