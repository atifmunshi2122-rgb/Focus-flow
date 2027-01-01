/**
 * Personal Memory OS — IndexedDB Primary Storage Adapter
 *
 * - IndexedDB is the primary and authoritative local store for Personal Memory.
 * - Handles onupgradeneeded, onerror, onblocked, transaction errors, and unavailable IndexedDB.
 * - Safely migrates existing localStorage data without losing records.
 * - Compares updatedAt timestamps so stale IndexedDB or localStorage never overwrites newer state.
 * - Zero Firestore operations (Firebase Spark compliant).
 */

import type { PersonalMemoryStore } from '../types/personalMemory.ts';

const IDB_NAME = 'focusflow_personal_memory_os_db';
const IDB_VERSION = 1;
const IDB_STORE = 'memory_stores';

export const PERSONAL_MEMORY_IDB_EVENT = 'ff-personal-memory-update';

export interface IndexedDbLoadResult {
  store: PersonalMemoryStore | null;
  source: 'indexeddb' | 'localstorage_migrated' | 'unavailable';
  error?: string;
}

function parseTimestampMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export async function readPersonalMemoryFromIndexedDb(
  uid: string
): Promise<{ ok: true; store: PersonalMemoryStore | null } | { ok: false; error: string }> {
  if (typeof indexedDB === 'undefined') {
    return { ok: false, error: 'IndexedDB is unavailable in this environment.' };
  }

  try {
    return await new Promise((resolve) => {
      let settled = false;
      const finish = (
        val: { ok: true; store: PersonalMemoryStore | null } | { ok: false; error: string }
      ) => {
        if (!settled) {
          settled = true;
          resolve(val);
        }
      };

      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        } catch (err) {
          finish({
            ok: false,
            error: err instanceof Error ? err.message : 'IndexedDB upgrade failed.',
          });
        }
      };
      req.onblocked = () => {
        finish({ ok: false, error: 'IndexedDB open blocked by another tab.' });
      };
      req.onerror = () => {
        finish({
          ok: false,
          error: req.error?.message || 'IndexedDB open error.',
        });
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const getReq = tx.objectStore(IDB_STORE).get(uid);
          getReq.onsuccess = () => {
            db.close();
            const result = getReq.result;
            if (!result || typeof result !== 'object') {
              finish({ ok: true, store: null });
              return;
            }
            finish({ ok: true, store: result as PersonalMemoryStore });
          };
          getReq.onerror = () => {
            db.close();
            finish({ ok: false, error: getReq.error?.message || 'IndexedDB read error.' });
          };
          tx.onerror = () => {
            db.close();
            finish({ ok: false, error: tx.error?.message || 'IndexedDB transaction error.' });
          };
        } catch (err) {
          try {
            db.close();
          } catch {
            // ignore close error
          }
          finish({
            ok: false,
            error: err instanceof Error ? err.message : 'IndexedDB read exception.',
          });
        }
      };
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'IndexedDB unavailable.',
    };
  }
}

const writeQueues = new Map<string, Promise<unknown>>();

export async function writePersonalMemoryToIndexedDb(
  uid: string,
  store: PersonalMemoryStore
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (typeof indexedDB === 'undefined') {
    return { ok: false, error: 'IndexedDB is unavailable in this environment.' };
  }

  const prev = writeQueues.get(uid) ?? Promise.resolve();
  const runWrite = async (): Promise<{ ok: true } | { ok: false; error: string }> => {
    try {
      return await new Promise((resolve) => {
        let settled = false;
        const finish = (val: { ok: true } | { ok: false; error: string }) => {
          if (!settled) {
            settled = true;
            resolve(val);
          }
        };

        const req = indexedDB.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = () => {
          try {
            const db = req.result;
            if (!db.objectStoreNames.contains(IDB_STORE)) {
              db.createObjectStore(IDB_STORE);
            }
          } catch (err) {
            finish({
              ok: false,
              error: err instanceof Error ? err.message : 'IndexedDB upgrade failed.',
            });
          }
        };
        req.onblocked = () => {
          finish({ ok: false, error: 'IndexedDB write blocked by another tab.' });
        };
        req.onerror = () => {
          finish({
            ok: false,
            error: req.error?.message || 'IndexedDB open error.',
          });
        };
        req.onsuccess = () => {
          const db = req.result;
          try {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            const objectStore = tx.objectStore(IDB_STORE);
            const getReq = objectStore.get(uid);
            let rejectedStale = false;

            getReq.onsuccess = () => {
              const existing = getReq.result as PersonalMemoryStore | undefined;
              const existingTs = existing ? parseTimestampMs(existing.updatedAt) : 0;
              const incomingTs = parseTimestampMs(store.updatedAt);
              if (existing && incomingTs > 0 && existingTs > incomingTs) {
                rejectedStale = true;
                try {
                  tx.abort();
                } catch {
                  // ignore abort error
                }
                return;
              }
              objectStore.put(store, uid);
            };
            getReq.onerror = () => {
              try {
                tx.abort();
              } catch {
                // ignore abort error
              }
            };
            tx.oncomplete = () => {
              db.close();
              finish({ ok: true });
            };
            tx.onabort = () => {
              db.close();
              finish({
                ok: false,
                error: rejectedStale
                  ? 'Stale Personal Memory snapshot rejected — a newer version exists in IndexedDB.'
                  : tx.error?.message || 'IndexedDB write transaction aborted.',
              });
            };
            tx.onerror = () => {
              db.close();
              finish({
                ok: false,
                error: tx.error?.message || 'IndexedDB write transaction failed.',
              });
            };
          } catch (err) {
            try {
              db.close();
            } catch {
              // ignore close error
            }
            finish({
              ok: false,
              error: err instanceof Error ? err.message : 'IndexedDB write exception.',
            });
          }
        };
      });
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'IndexedDB write unavailable.',
      };
    }
  };

  const next = prev.then(runWrite, runWrite);
  writeQueues.set(
    uid,
    next.finally(() => {
      if (writeQueues.get(uid) === next) {
        writeQueues.delete(uid);
      }
    })
  );
  return next;
}

/**
 * Resolves precedence between IndexedDB and a fallback localStorage snapshot
 * using updatedAt timestamps and record counts so newer state is never overwritten.
 */
export function pickNewerMemoryStore(
  idbStore: PersonalMemoryStore | null,
  localFallbackStore: PersonalMemoryStore | null
): { store: PersonalMemoryStore | null; winner: 'indexeddb' | 'localstorage' | 'none' } {
  if (!idbStore && !localFallbackStore) return { store: null, winner: 'none' };
  if (idbStore && !localFallbackStore) return { store: idbStore, winner: 'indexeddb' };
  if (!idbStore && localFallbackStore) return { store: localFallbackStore, winner: 'localstorage' };

  const idbTs = parseTimestampMs(idbStore!.updatedAt);
  const localTs = parseTimestampMs(localFallbackStore!.updatedAt);
  if (idbTs > localTs) return { store: idbStore!, winner: 'indexeddb' };
  if (localTs > idbTs) return { store: localFallbackStore!, winner: 'localstorage' };

  const idbCount = idbStore!.memories.length + idbStore!.lessons.length + idbStore!.inbox.length;
  const localCount =
    localFallbackStore!.memories.length +
    localFallbackStore!.lessons.length +
    localFallbackStore!.inbox.length;
  return localCount > idbCount
    ? { store: localFallbackStore!, winner: 'localstorage' }
    : { store: idbStore!, winner: 'indexeddb' };
}

export function estimatePersonalMemoryStorageBytes(store: PersonalMemoryStore): number {
  try {
    return new TextEncoder().encode(JSON.stringify(store)).length;
  } catch {
    return 0;
  }
}
