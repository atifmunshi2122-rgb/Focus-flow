/**
 * FocusFlow — Shared Memory Persistence Coordinator (Phases 1, 2, 3, 5)
 *
 * Canonical Source-of-Truth Matrix:
 * - Study OS          -> Authoritative for study tasks, syllabus topics, and completion history.
 * - Mistake Memory    -> Authoritative for detailed mistake records, occurrence counts, and reviews.
 * - Personal Memory   -> Authoritative for user-created personal memories, lessons, and inbox notes.
 * - Unified Memory    -> Cross-OS context, summaries, learning/metacognitive/reflective/extended references.
 *
 * Persistence Architecture:
 * - Separate typed IndexedDB object stores (never merges all memory payloads into one giant JSON doc):
 *     * `unified_memory`   (keyed by uid)
 *     * `mistake_memory`   (keyed by uid)
 *     * `memory_metadata`  (keyed by `${storeKind}:${uid}` — migration checkpoints, last persisted, errors)
 *     * `governor_metrics` (keyed by uid — persistent Spark Budget Governor counters across remounts)
 *     * `episodic_archive` (keyed by `${uid}:${chunkId}` — paginated overflow episodic chunks)
 * - Personal Memory continues to use its dedicated IndexedDB (`focusflow_personal_memory_os_db`)
 *   so existing user data is never disrupted or duplicated.
 * - Legacy `localStorage` keys are preserved as backward-compatibility migration sources / fallbacks
 *   and are NEVER deleted during migration.
 * - Zero Firestore operations (100% Spark-safe local-first persistence).
 */

import { notifyMasterBackupDirty } from '../../personal-memory/gatekeeper/backupChangeBus.ts';

import type { MistakeMemoryStore } from '../../../types/mistakeMemory.ts';
import type {
  EpisodicMemoryEvent,
  MemoryOperationPriorityClass,
  MemorySourceOs,
  UnifiedMemoryStore,
} from '../types/memoryIntelligence.types.ts';
import {
  createUnifiedMemoryStore,
  loadUnifiedMemoryStore,
} from './memoryCoordinator.ts';
import {
  governMemoryOperation,
  loadPersistentMemoryBudgetGovernor,
  recordStorageChannelOp,
  savePersistentMemoryBudgetGovernor,
  type MemoryBudgetGovernorState,
} from './memoryBudgetGovernor.ts';
import {
  defaultMistakeMemoryStore,
  loadMistakeMemoryStore,
} from '../../../lib/mistakeMemory/mistakeMemoryEngine.ts';
import {
  estimatePersonalMemoryStorageBytes,
  readPersonalMemoryFromIndexedDb,
} from '../../personal-memory/engine/personalMemoryIndexedDb.ts';
import {
  loadPersonalMemoryStore,
} from '../../personal-memory/engine/personalMemoryEngine.ts';

/* ─── Phase 1: Canonical Source-of-Truth Matrix ────────────────────────────── */

export type CanonicalMemoryDomain =
  | 'study_tasks_and_completion'
  | 'detailed_mistakes'
  | 'personal_memories_and_lessons'
  | 'cross_os_context_and_summaries'
  | 'learning_and_metacognition'
  | 'reflections_and_extended_refs';

export interface CanonicalOwnershipEntry {
  domain: CanonicalMemoryDomain;
  authoritativeStore: 'StudyOS' | 'MistakeMemoryStore' | 'PersonalMemoryStore' | 'UnifiedMemoryStore';
  primaryPersistence: 'Firestore/API' | 'IndexedDB (focusflow_memory_coordinator_db)' | 'IndexedDB (focusflow_personal_memory_os_db)';
  duplicatesFullSourceRecords: false;
  crossStoreContract: string;
}

export const CANONICAL_MEMORY_OWNERSHIP_MATRIX: readonly CanonicalOwnershipEntry[] = [
  {
    domain: 'study_tasks_and_completion',
    authoritativeStore: 'StudyOS',
    primaryPersistence: 'Firestore/API',
    duplicatesFullSourceRecords: false,
    crossStoreContract:
      'Study OS is the sole source of truth for study tasks and completions; Memory layers store only advisory metadata and source IDs.',
  },
  {
    domain: 'detailed_mistakes',
    authoritativeStore: 'MistakeMemoryStore',
    primaryPersistence: 'IndexedDB (focusflow_memory_coordinator_db)',
    duplicatesFullSourceRecords: false,
    crossStoreContract:
      'Mistake Memory owns full mistake records, answers, and review history; Unified Memory & Personal Memory store compact references/fingerprints.',
  },
  {
    domain: 'personal_memories_and_lessons',
    authoritativeStore: 'PersonalMemoryStore',
    primaryPersistence: 'IndexedDB (focusflow_personal_memory_os_db)',
    duplicatesFullSourceRecords: false,
    crossStoreContract:
      'Personal Memory OS owns user-created notes, inbox captures, lessons, and Drive backup envelopes.',
  },
  {
    domain: 'cross_os_context_and_summaries',
    authoritativeStore: 'UnifiedMemoryStore',
    primaryPersistence: 'IndexedDB (focusflow_memory_coordinator_db)',
    duplicatesFullSourceRecords: false,
    crossStoreContract:
      'Unified Memory coordinates working context, bounded episodic provenance, confirmed semantic preferences, and long-term summaries.',
  },
  {
    domain: 'learning_and_metacognition',
    authoritativeStore: 'UnifiedMemoryStore',
    primaryPersistence: 'IndexedDB (focusflow_memory_coordinator_db)',
    duplicatesFullSourceRecords: false,
    crossStoreContract:
      'Tracks evidence-based recall intervals, confidence calibration, and knowledge gaps referencing Study OS topicIds.',
  },
  {
    domain: 'reflections_and_extended_refs',
    authoritativeStore: 'UnifiedMemoryStore',
    primaryPersistence: 'IndexedDB (focusflow_memory_coordinator_db)',
    duplicatesFullSourceRecords: false,
    crossStoreContract:
      'Stores periodic reflections, procedural workflows, prospective triggers, typed relationships, and lightweight reference links.',
  },
] as const;

/* ─── IndexedDB Schema Constants ───────────────────────────────────────────── */

export const MEMORY_COORDINATOR_DB_NAME = 'focusflow_memory_coordinator_db';
export const MEMORY_COORDINATOR_DB_VERSION = 1;

export const MEMORY_IDB_STORES = {
  UNIFIED_MEMORY: 'unified_memory',
  MISTAKE_MEMORY: 'mistake_memory',
  METADATA: 'memory_metadata',
  GOVERNOR_METRICS: 'governor_metrics',
  EPISODIC_ARCHIVE: 'episodic_archive',
} as const;

export const UNIFIED_LEGACY_LS_PREFIX = 'focusflow:unified_memory_intel:';
export const MISTAKE_LEGACY_LS_PREFIX = 'ff_mistake_memory_v1_';
export const GOVERNOR_LEGACY_LS_PREFIX = 'ff_memory_budget_governor_v1_';
export const METADATA_LEGACY_LS_PREFIX = 'ff_memory_meta_v1_';

export type ManagedMemoryStoreKind = 'unified' | 'mistake' | 'personal';

export interface StoreMigrationCheckpoint {
  storeKind: ManagedMemoryStoreKind;
  uid: string;
  schemaVersion: number;
  status: 'not_needed' | 'migrated_verified' | 'fallback_localstorage' | 'failed';
  sourceKey: string;
  legacyPreserved: boolean;
  migratedRecordCount: number;
  verifiedAtIso: string;
  lastError?: string;
}

export interface PersistedStoreMetadata {
  storeKind: ManagedMemoryStoreKind;
  uid: string;
  schemaVersion: number;
  storageBackend: 'indexeddb' | 'localstorage_fallback';
  lastPersistedAt: string | null;
  lastPersistedVersion: number;
  lastPersistedBytes: number;
  lastError: string | null;
  lastErrorAt: string | null;
  pendingLocalUpdates: number;
  lastBackupAt: string | null;
  migrationCheckpoint: StoreMigrationCheckpoint | null;
}

export type MemoryPersistenceResult<T> =
  | {
      ok: true;
      store: T;
      storageBackend: 'indexeddb' | 'localstorage_fallback';
      persistedAt: string;
      bytes: number;
      migrationCheckpoint?: StoreMigrationCheckpoint | null;
      degraded?: boolean;
    }
  | {
      ok: false;
      error: string;
      recoverable: boolean;
      staleConflict?: boolean;
      currentVersion?: number;
      attemptedVersion?: number;
      storageBackend: 'indexeddb' | 'localstorage_fallback' | 'none';
    };

export interface HydrateMemoryStoreResult<T> {
  ok: boolean;
  store: T;
  storageBackend: 'indexeddb' | 'localstorage_fallback';
  migratedFromLegacy: boolean;
  migrationCheckpoint: StoreMigrationCheckpoint | null;
  error?: string;
}

export interface EpisodicArchiveChunk {
  chunkId: string;
  uid: string;
  createdAtIso: string;
  oldestOccurredAtIso: string;
  newestOccurredAtIso: string;
  events: EpisodicMemoryEvent[];
}

/* ─── Helpers ──────────────────────────────────────────────────────────────── */

export function normalizeMemoryUid(uid: string | null | undefined): string {
  const clean = (uid || '').trim();
  return clean || 'usr_guest';
}

export function utf8Bytes(value: unknown): number {
  try {
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(serialized).length;
    }
    return serialized.length * 2;
  } catch {
    return 0;
  }
}

function parseIsoMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function getLocalStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window && window.localStorage) {
      return window.localStorage;
    }
    if (typeof localStorage !== 'undefined' && localStorage !== null) {
      return localStorage;
    }
    return null;
  } catch {
    return null;
  }
}

function hasLocalStorage(): boolean {
  return getLocalStorage() !== null;
}

function openCoordinatorDb(): Promise<
  { ok: true; db: IDBDatabase } | { ok: false; error: string; unavailable?: boolean }
> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve({
      ok: false,
      error: 'IndexedDB is unavailable in this environment.',
      unavailable: true,
    });
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (
      val: { ok: true; db: IDBDatabase } | { ok: false; error: string; unavailable?: boolean }
    ) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };

    try {
      const req = indexedDB.open(MEMORY_COORDINATOR_DB_NAME, MEMORY_COORDINATOR_DB_VERSION);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          for (const storeName of Object.values(MEMORY_IDB_STORES)) {
            if (!db.objectStoreNames.contains(storeName)) {
              db.createObjectStore(storeName);
            }
          }
        } catch (err) {
          finish({
            ok: false,
            error: err instanceof Error ? err.message : 'IndexedDB schema upgrade failed.',
          });
        }
      };
      req.onblocked = () => {
        finish({
          ok: false,
          error: 'IndexedDB open blocked by another tab. Close other tabs or retry.',
        });
      };
      req.onerror = () => {
        finish({
          ok: false,
          error: req.error?.message || 'IndexedDB open failed.',
        });
      };
      req.onsuccess = () => {
        finish({ ok: true, db: req.result });
      };
    } catch (err) {
      finish({
        ok: false,
        error: err instanceof Error ? err.message : 'IndexedDB open threw an exception.',
      });
    }
  });
}

async function idbGet<T>(
  storeName: string,
  key: string
): Promise<{ ok: true; value: T | null } | { ok: false; error: string; unavailable?: boolean }> {
  const opened = await openCoordinatorDb();
  if (!opened.ok) return opened;
  const { db } = opened;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (
      val: { ok: true; value: T | null } | { ok: false; error: string }
    ) => {
      if (!settled) {
        settled = true;
        try {
          db.close();
        } catch {
          // ignore close errors
        }
        resolve(val);
      }
    };

    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => {
        finish({ ok: true, value: (req.result as T | undefined) ?? null });
      };
      req.onerror = () => {
        finish({ ok: false, error: req.error?.message || `IndexedDB read failed on ${storeName}.` });
      };
      tx.onerror = () => {
        finish({ ok: false, error: tx.error?.message || `IndexedDB transaction failed on ${storeName}.` });
      };
      tx.onabort = () => {
        finish({ ok: false, error: tx.error?.message || `IndexedDB transaction aborted on ${storeName}.` });
      };
    } catch (err) {
      finish({
        ok: false,
        error: err instanceof Error ? err.message : `IndexedDB read exception on ${storeName}.`,
      });
    }
  });
}

async function idbPut<T>(
  storeName: string,
  key: string,
  value: T
): Promise<{ ok: true } | { ok: false; error: string; unavailable?: boolean }> {
  const opened = await openCoordinatorDb();
  if (!opened.ok) return opened;
  const { db } = opened;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: { ok: true } | { ok: false; error: string }) => {
      if (!settled) {
        settled = true;
        try {
          db.close();
        } catch {
          // ignore close errors
        }
        resolve(val);
      }
    };

    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => finish({ ok: true });
      tx.onerror = () => {
        finish({ ok: false, error: tx.error?.message || `IndexedDB write failed on ${storeName}.` });
      };
      tx.onabort = () => {
        finish({ ok: false, error: tx.error?.message || `IndexedDB write aborted on ${storeName}.` });
      };
    } catch (err) {
      finish({
        ok: false,
        error: err instanceof Error ? err.message : `IndexedDB write exception on ${storeName}.`,
      });
    }
  });
}

async function idbPutWithVersionGuard<T extends { version?: number; updatedAt?: string }>(
  storeName: string,
  key: string,
  value: T,
  options?: { expectedBaseVersion?: number; forceOverwrite?: boolean }
): Promise<
  | { ok: true }
  | {
      ok: false;
      error: string;
      unavailable?: boolean;
      staleConflict?: boolean;
      currentVersion?: number;
      attemptedVersion?: number;
    }
> {
  const opened = await openCoordinatorDb();
  if (!opened.ok) return opened;
  const { db } = opened;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (
      val:
        | { ok: true }
        | {
            ok: false;
            error: string;
            staleConflict?: boolean;
            currentVersion?: number;
            attemptedVersion?: number;
          }
    ) => {
      if (!settled) {
        settled = true;
        try {
          db.close();
        } catch {
          // ignore close errors
        }
        resolve(val);
      }
    };

    try {
      const tx = db.transaction(storeName, 'readwrite');
      const objStore = tx.objectStore(storeName);
      const getReq = objStore.get(key);

      getReq.onsuccess = () => {
        const current = getReq.result as (T & { version?: number; updatedAt?: string }) | undefined;
        if (current && !options?.forceOverwrite) {
          const currentVer = typeof current.version === 'number' ? current.version : 0;
          const incomingVer = typeof value.version === 'number' ? value.version : 0;

          if (
            typeof options?.expectedBaseVersion === 'number' &&
            currentVer > options.expectedBaseVersion
          ) {
            finish({
              ok: false,
              staleConflict: true,
              currentVersion: currentVer,
              attemptedVersion: incomingVer,
              error: `Stale multi-tab write rejected: stored version (${currentVer}) is newer than base version (${options.expectedBaseVersion}). Reload latest state before saving.`,
            });
            return;
          }

          if (currentVer > incomingVer) {
            finish({
              ok: false,
              staleConflict: true,
              currentVersion: currentVer,
              attemptedVersion: incomingVer,
              error: `Stale multi-tab write rejected: stored version (${currentVer}) is newer than incoming version (${incomingVer}).`,
            });
            return;
          }
        }

        objStore.put(value, key);
      };

      getReq.onerror = () => {
        finish({ ok: false, error: getReq.error?.message || `IndexedDB read-before-write failed on ${storeName}.` });
      };
      tx.oncomplete = () => finish({ ok: true });
      tx.onerror = () => {
        finish({ ok: false, error: tx.error?.message || `IndexedDB write transaction failed on ${storeName}.` });
      };
      tx.onabort = () => {
        finish({ ok: false, error: tx.error?.message || `IndexedDB write transaction aborted on ${storeName}.` });
      };
    } catch (err) {
      finish({
        ok: false,
        error: err instanceof Error ? err.message : `IndexedDB guarded write exception on ${storeName}.`,
      });
    }
  });
}

/* ─── Metadata Persistence ─────────────────────────────────────────────────── */

function metadataKey(storeKind: ManagedMemoryStoreKind, uid: string): string {
  return `${storeKind}:${normalizeMemoryUid(uid)}`;
}

export async function readStoreMetadata(
  storeKind: ManagedMemoryStoreKind,
  uid: string
): Promise<PersistedStoreMetadata | null> {
  const key = metadataKey(storeKind, uid);
  const idbRes = await idbGet<PersistedStoreMetadata>(MEMORY_IDB_STORES.METADATA, key);
  if (idbRes.ok && idbRes.value) return idbRes.value;

  const ls = getLocalStorage();
  if (ls) {
    try {
      const raw = ls.getItem(`${METADATA_LEGACY_LS_PREFIX}${key}`);
      if (raw) return JSON.parse(raw) as PersistedStoreMetadata;
    } catch {
      // ignore parse errors
    }
  }
  return null;
}

export async function writeStoreMetadata(meta: PersistedStoreMetadata): Promise<void> {
  const key = metadataKey(meta.storeKind, meta.uid);
  await idbPut(MEMORY_IDB_STORES.METADATA, key, meta);
  const ls = getLocalStorage();
  if (ls) {
    try {
      ls.setItem(`${METADATA_LEGACY_LS_PREFIX}${key}`, JSON.stringify(meta));
    } catch {
      // ignore localStorage quota errors for metadata cache
    }
  }
}

export async function markBackupCompletedMetadata(
  uid: string,
  backupIso = new Date().toISOString()
): Promise<void> {
  const cleanUid = normalizeMemoryUid(uid);
  for (const kind of ['unified', 'mistake', 'personal'] as const) {
    const prev = await readStoreMetadata(kind, cleanUid);
    await writeStoreMetadata({
      storeKind: kind,
      uid: cleanUid,
      schemaVersion: prev?.schemaVersion ?? (kind === 'personal' ? 2 : 1),
      storageBackend: prev?.storageBackend ?? 'indexeddb',
      lastPersistedAt: prev?.lastPersistedAt ?? null,
      lastPersistedVersion: prev?.lastPersistedVersion ?? 0,
      lastPersistedBytes: prev?.lastPersistedBytes ?? 0,
      lastError: prev?.lastError ?? null,
      lastErrorAt: prev?.lastErrorAt ?? null,
      pendingLocalUpdates: prev?.pendingLocalUpdates ?? 0,
      lastBackupAt: backupIso,
      migrationCheckpoint: prev?.migrationCheckpoint ?? null,
    });
  }
}

/* ─── Phase 2: Unified Memory IndexedDB Hydration & Save ───────────────────── */

function countUnifiedRecords(store: UnifiedMemoryStore): number {
  return (
    Object.keys(store.working).length +
    store.episodic.length +
    Object.keys(store.semantic).length +
    Object.keys(store.learning).length +
    Object.keys(store.longTerm).length +
    Object.keys(store.reflections ?? {}).length +
    Object.keys(store.proceduralMemories ?? {}).length +
    Object.keys(store.relationshipMemories ?? {}).length
  );
}

function normalizeUnifiedStore(uid: string, parsed: Partial<UnifiedMemoryStore>): UnifiedMemoryStore {
  const base = createUnifiedMemoryStore(uid);
  return {
    ...base,
    ...parsed,
    userId: uid,
    working: parsed.working ?? {},
    episodic: Array.isArray(parsed.episodic) ? parsed.episodic : [],
    semantic: parsed.semantic ?? {},
    learning: parsed.learning ?? {},
    longTerm: parsed.longTerm ?? {},
    privacy: {
      ...base.privacy,
      ...(parsed.privacy ?? {}),
    },
  };
}

function pickNewerUnified(
  idbStore: UnifiedMemoryStore | null,
  lsStore: UnifiedMemoryStore | null
): { store: UnifiedMemoryStore | null; winner: 'indexeddb' | 'localstorage' | 'none' } {
  if (!idbStore && !lsStore) return { store: null, winner: 'none' };
  if (idbStore && !lsStore) return { store: idbStore, winner: 'indexeddb' };
  if (!idbStore && lsStore) return { store: lsStore, winner: 'localstorage' };

  if (idbStore!.version > lsStore!.version) return { store: idbStore!, winner: 'indexeddb' };
  if (lsStore!.version > idbStore!.version) return { store: lsStore!, winner: 'localstorage' };

  const idbTs = parseIsoMs(idbStore!.updatedAt);
  const lsTs = parseIsoMs(lsStore!.updatedAt);
  if (idbTs > lsTs) return { store: idbStore!, winner: 'indexeddb' };
  if (lsTs > idbTs) return { store: lsStore!, winner: 'localstorage' };

  return countUnifiedRecords(lsStore!) > countUnifiedRecords(idbStore!)
    ? { store: lsStore!, winner: 'localstorage' }
    : { store: idbStore!, winner: 'indexeddb' };
}

/**
 * Hydrates UnifiedMemoryStore from IndexedDB first.
 * Automatically migrates legacy localStorage data into IndexedDB with a verified checkpoint
 * while preserving the legacy localStorage record intact.
 */
export async function hydrateUnifiedMemoryStoreAsync(
  uid: string
): Promise<HydrateMemoryStoreResult<UnifiedMemoryStore>> {
  const cleanUid = normalizeMemoryUid(uid);
  const legacyKey = `${UNIFIED_LEGACY_LS_PREFIX}${cleanUid}`;
  const ls = getLocalStorage();
  const hasLegacy = Boolean(ls && ls.getItem(legacyKey));
  const lsStore = hasLegacy ? normalizeUnifiedStore(cleanUid, loadUnifiedMemoryStore(cleanUid)) : null;

  const idbRes = await idbGet<UnifiedMemoryStore>(MEMORY_IDB_STORES.UNIFIED_MEMORY, cleanUid);
  const existingMeta = await readStoreMetadata('unified', cleanUid);

  if (!idbRes.ok) {
    const fallbackStore = lsStore ?? createUnifiedMemoryStore(cleanUid);
    const checkpoint: StoreMigrationCheckpoint = {
      storeKind: 'unified',
      uid: cleanUid,
      schemaVersion: MEMORY_COORDINATOR_DB_VERSION,
      status: idbRes.unavailable ? 'fallback_localstorage' : 'failed',
      sourceKey: legacyKey,
      legacyPreserved: true,
      migratedRecordCount: countUnifiedRecords(fallbackStore),
      verifiedAtIso: new Date().toISOString(),
      lastError: idbRes.error,
    };
    return {
      ok: Boolean(idbRes.unavailable),
      store: fallbackStore,
      storageBackend: 'localstorage_fallback',
      migratedFromLegacy: false,
      migrationCheckpoint: checkpoint,
      error: idbRes.error,
    };
  }

  const idbStore = idbRes.value ? normalizeUnifiedStore(cleanUid, idbRes.value) : null;
  const picked = pickNewerUnified(idbStore, lsStore);

  if (!picked.store) {
    const fresh = createUnifiedMemoryStore(cleanUid);
    return {
      ok: true,
      store: fresh,
      storageBackend: 'indexeddb',
      migratedFromLegacy: false,
      migrationCheckpoint: existingMeta?.migrationCheckpoint ?? {
        storeKind: 'unified',
        uid: cleanUid,
        schemaVersion: MEMORY_COORDINATOR_DB_VERSION,
        status: 'not_needed',
        sourceKey: legacyKey,
        legacyPreserved: true,
        migratedRecordCount: 0,
        verifiedAtIso: new Date().toISOString(),
      },
    };
  }

  if (picked.winner === 'localstorage') {
    const nowIso = new Date().toISOString();
    const putRes = await idbPut(MEMORY_IDB_STORES.UNIFIED_MEMORY, cleanUid, picked.store);
    const verifyRes = putRes.ok
      ? await idbGet<UnifiedMemoryStore>(MEMORY_IDB_STORES.UNIFIED_MEMORY, cleanUid)
      : null;
    const verified = Boolean(putRes.ok && verifyRes?.ok && verifyRes.value);

    const checkpoint: StoreMigrationCheckpoint = {
      storeKind: 'unified',
      uid: cleanUid,
      schemaVersion: MEMORY_COORDINATOR_DB_VERSION,
      status: verified ? 'migrated_verified' : 'failed',
      sourceKey: legacyKey,
      legacyPreserved: true, // Never delete legacy records during migration
      migratedRecordCount: countUnifiedRecords(picked.store),
      verifiedAtIso: nowIso,
      lastError: putRes.ok ? undefined : putRes.error,
    };

    await writeStoreMetadata({
      storeKind: 'unified',
      uid: cleanUid,
      schemaVersion: MEMORY_COORDINATOR_DB_VERSION,
      storageBackend: verified ? 'indexeddb' : 'localstorage_fallback',
      lastPersistedAt: verified ? nowIso : existingMeta?.lastPersistedAt ?? null,
      lastPersistedVersion: picked.store.version,
      lastPersistedBytes: utf8Bytes(picked.store),
      lastError: putRes.ok ? null : putRes.error,
      lastErrorAt: putRes.ok ? null : nowIso,
      pendingLocalUpdates: verified ? 0 : 1,
      lastBackupAt: existingMeta?.lastBackupAt ?? null,
      migrationCheckpoint: checkpoint,
    });

    return {
      ok: verified,
      store: picked.store,
      storageBackend: verified ? 'indexeddb' : 'localstorage_fallback',
      migratedFromLegacy: verified,
      migrationCheckpoint: checkpoint,
      error: putRes.ok ? undefined : putRes.error,
    };
  }

  return {
    ok: true,
    store: picked.store,
    storageBackend: 'indexeddb',
    migratedFromLegacy: false,
    migrationCheckpoint: existingMeta?.migrationCheckpoint ?? null,
  };
}

/**
 * Awaits versioned IndexedDB persistence for UnifiedMemoryStore with stale-write protection.
 * Returns explicit `{ ok: true }` or `{ ok: false, error }` — never silently swallows failures.
 */
export async function saveUnifiedMemoryStoreAsync(
  uid: string,
  store: UnifiedMemoryStore,
  options?: {
    expectedBaseVersion?: number;
    forceOverwrite?: boolean;
    governor?: MemoryBudgetGovernorState;
    priorityClass?: MemoryOperationPriorityClass;
    moduleId?: string;
  }
): Promise<MemoryPersistenceResult<UnifiedMemoryStore>> {
  const cleanUid = normalizeMemoryUid(uid);
  if (store.userId && store.userId.trim() && store.userId.trim() !== cleanUid) {
    return {
      ok: false,
      error: `Cross-user write rejected: store owner "${store.userId}" does not match actor "${cleanUid}".`,
      recoverable: false,
      storageBackend: 'none',
    };
  }

  const nowIso = new Date().toISOString();
  const stamped: UnifiedMemoryStore = {
    ...store,
    userId: cleanUid,
    version: Math.max(1, store.version || 1),
    updatedAt: store.updatedAt && store.updatedAt !== new Date(0).toISOString() ? store.updatedAt : nowIso,
  };
  const bytes = utf8Bytes(stamped);
  const gov = options?.governor ?? loadPersistentMemoryBudgetGovernor(cleanUid);
  const govDecision = governMemoryOperation(gov, {
    kind: 'write',
    moduleId: options?.moduleId ?? 'unified_memory_persistence',
    category: 'unified_memory',
    priorityClass: options?.priorityClass ?? 'essential',
    userId: cleanUid,
    estimatedBytes: bytes,
  });
  if (!govDecision.allowed) {
    savePersistentMemoryBudgetGovernor(cleanUid, gov);
    return {
      ok: false,
      error: govDecision.reason || 'Unified memory write deferred by Spark Budget Governor.',
      recoverable: true,
      storageBackend: 'none',
    };
  }

  const existingMeta = await readStoreMetadata('unified', cleanUid);

  const idbRes = await idbPutWithVersionGuard(
    MEMORY_IDB_STORES.UNIFIED_MEMORY,
    cleanUid,
    stamped,
    options
  );

  if (idbRes.ok) {
    recordStorageChannelOp(gov, 'indexeddb', 'write', bytes);
    savePersistentMemoryBudgetGovernor(cleanUid, gov);
    // Keep localStorage mirror best-effort for backward compatibility
    const ls = getLocalStorage();
    if (ls) {
      try {
        ls.setItem(`${UNIFIED_LEGACY_LS_PREFIX}${cleanUid}`, JSON.stringify(stamped));
      } catch {
        // IndexedDB succeeded; mirror failure does not invalidate authoritative save
      }
    }

    await writeStoreMetadata({
      storeKind: 'unified',
      uid: cleanUid,
      schemaVersion: MEMORY_COORDINATOR_DB_VERSION,
      storageBackend: 'indexeddb',
      lastPersistedAt: nowIso,
      lastPersistedVersion: stamped.version,
      lastPersistedBytes: bytes,
      lastError: null,
      lastErrorAt: null,
      pendingLocalUpdates: 0,
      lastBackupAt: existingMeta?.lastBackupAt ?? null,
      migrationCheckpoint: existingMeta?.migrationCheckpoint ?? null,
    });

    if (options?.moduleId !== 'drive_restore') {
      notifyMasterBackupDirty(cleanUid, 'unified', nowIso);
    }

    return {
      ok: true,
      store: stamped,
      storageBackend: 'indexeddb',
      persistedAt: nowIso,
      bytes,
      migrationCheckpoint: existingMeta?.migrationCheckpoint ?? null,
    };
  }

  // Stale multi-tab conflict must NEVER silently overwrite localStorage either
  if (idbRes.staleConflict) {
    await writeStoreMetadata({
      storeKind: 'unified',
      uid: cleanUid,
      schemaVersion: MEMORY_COORDINATOR_DB_VERSION,
      storageBackend: 'indexeddb',
      lastPersistedAt: existingMeta?.lastPersistedAt ?? null,
      lastPersistedVersion: idbRes.currentVersion ?? existingMeta?.lastPersistedVersion ?? 0,
      lastPersistedBytes: existingMeta?.lastPersistedBytes ?? 0,
      lastError: idbRes.error,
      lastErrorAt: nowIso,
      pendingLocalUpdates: (existingMeta?.pendingLocalUpdates ?? 0) + 1,
      lastBackupAt: existingMeta?.lastBackupAt ?? null,
      migrationCheckpoint: existingMeta?.migrationCheckpoint ?? null,
    });
    return {
      ok: false,
      error: idbRes.error,
      recoverable: true,
      staleConflict: true,
      currentVersion: idbRes.currentVersion,
      attemptedVersion: idbRes.attemptedVersion,
      storageBackend: 'indexeddb',
    };
  }

  // Only fall back to localStorage when IndexedDB is genuinely unavailable (e.g., SSR/restricted env)
  const fallbackLs = getLocalStorage();
  if (idbRes.unavailable && fallbackLs) {
    try {
      fallbackLs.setItem(`${UNIFIED_LEGACY_LS_PREFIX}${cleanUid}`, JSON.stringify(stamped));
      recordStorageChannelOp(gov, 'localstorage_fallback', 'write', bytes);
      savePersistentMemoryBudgetGovernor(cleanUid, gov);
      await writeStoreMetadata({
        storeKind: 'unified',
        uid: cleanUid,
        schemaVersion: MEMORY_COORDINATOR_DB_VERSION,
        storageBackend: 'localstorage_fallback',
        lastPersistedAt: nowIso,
        lastPersistedVersion: stamped.version,
        lastPersistedBytes: bytes,
        lastError: null,
        lastErrorAt: null,
        pendingLocalUpdates: 0,
        lastBackupAt: existingMeta?.lastBackupAt ?? null,
        migrationCheckpoint: existingMeta?.migrationCheckpoint ?? null,
      });
      return {
        ok: true,
        store: stamped,
        storageBackend: 'localstorage_fallback',
        persistedAt: nowIso,
        bytes,
        degraded: true,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'localStorage fallback write failed.';
      return {
        ok: false,
        error: errMsg,
        recoverable: true,
        storageBackend: 'localstorage_fallback',
      };
    }
  }

  // IndexedDB failed with an operational error (quota, abort, blocked) -> surface error truthfully
  await writeStoreMetadata({
    storeKind: 'unified',
    uid: cleanUid,
    schemaVersion: MEMORY_COORDINATOR_DB_VERSION,
    storageBackend: existingMeta?.storageBackend ?? 'indexeddb',
    lastPersistedAt: existingMeta?.lastPersistedAt ?? null,
    lastPersistedVersion: existingMeta?.lastPersistedVersion ?? 0,
    lastPersistedBytes: existingMeta?.lastPersistedBytes ?? 0,
    lastError: idbRes.error,
    lastErrorAt: nowIso,
    pendingLocalUpdates: (existingMeta?.pendingLocalUpdates ?? 0) + 1,
    lastBackupAt: existingMeta?.lastBackupAt ?? null,
    migrationCheckpoint: existingMeta?.migrationCheckpoint ?? null,
  });

  return {
    ok: false,
    error: idbRes.error,
    recoverable: true,
    storageBackend: 'indexeddb',
  };
}

/* ─── Phase 2: Mistake Memory IndexedDB Hydration & Save ───────────────────── */

function normalizeMistakeStore(uid: string, parsed: Partial<MistakeMemoryStore>): MistakeMemoryStore {
  const defaults = defaultMistakeMemoryStore();
  return {
    records: Array.isArray(parsed.records) ? parsed.records : [],
    processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : [],
    shownPopupKeys: Array.isArray(parsed.shownPopupKeys) ? parsed.shownPopupKeys : [],
    settings: { ...defaults.settings, ...(parsed.settings || {}) },
    schemaVersion: parsed.schemaVersion === 2 ? 2 : 1,
    userId: uid,
    version: typeof parsed.version === 'number' ? parsed.version : 1,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
    archivedRecordsCount:
      typeof parsed.archivedRecordsCount === 'number' ? parsed.archivedRecordsCount : 0,
  };
}

function pickNewerMistake(
  idbStore: MistakeMemoryStore | null,
  lsStore: MistakeMemoryStore | null
): { store: MistakeMemoryStore | null; winner: 'indexeddb' | 'localstorage' | 'none' } {
  if (!idbStore && !lsStore) return { store: null, winner: 'none' };
  if (idbStore && !lsStore) return { store: idbStore, winner: 'indexeddb' };
  if (!idbStore && lsStore) return { store: lsStore, winner: 'localstorage' };

  const idbVer = idbStore!.version ?? 1;
  const lsVer = lsStore!.version ?? 1;
  if (idbVer > lsVer) return { store: idbStore!, winner: 'indexeddb' };
  if (lsVer > idbVer) return { store: lsStore!, winner: 'localstorage' };

  const idbTs = parseIsoMs(idbStore!.updatedAt);
  const lsTs = parseIsoMs(lsStore!.updatedAt);
  if (idbTs > lsTs) return { store: idbStore!, winner: 'indexeddb' };
  if (lsTs > idbTs) return { store: lsStore!, winner: 'localstorage' };

  return lsStore!.records.length > idbStore!.records.length
    ? { store: lsStore!, winner: 'localstorage' }
    : { store: idbStore!, winner: 'indexeddb' };
}

export async function hydrateMistakeMemoryStoreAsync(
  uid: string | null | undefined
): Promise<HydrateMemoryStoreResult<MistakeMemoryStore>> {
  const cleanUid = normalizeMemoryUid(uid);
  const legacyKey = `${MISTAKE_LEGACY_LS_PREFIX}${cleanUid}`;
  const ls = getLocalStorage();
  const hasLegacy = Boolean(ls && ls.getItem(legacyKey));
  const lsStore = hasLegacy ? normalizeMistakeStore(cleanUid, loadMistakeMemoryStore(cleanUid)) : null;

  const idbRes = await idbGet<MistakeMemoryStore>(MEMORY_IDB_STORES.MISTAKE_MEMORY, cleanUid);
  const existingMeta = await readStoreMetadata('mistake', cleanUid);

  if (!idbRes.ok) {
    const fallbackStore = lsStore ?? normalizeMistakeStore(cleanUid, defaultMistakeMemoryStore());
    const checkpoint: StoreMigrationCheckpoint = {
      storeKind: 'mistake',
      uid: cleanUid,
      schemaVersion: 2,
      status: idbRes.unavailable ? 'fallback_localstorage' : 'failed',
      sourceKey: legacyKey,
      legacyPreserved: true,
      migratedRecordCount: fallbackStore.records.length,
      verifiedAtIso: new Date().toISOString(),
      lastError: idbRes.error,
    };
    return {
      ok: Boolean(idbRes.unavailable),
      store: fallbackStore,
      storageBackend: 'localstorage_fallback',
      migratedFromLegacy: false,
      migrationCheckpoint: checkpoint,
      error: idbRes.error,
    };
  }

  const idbStore = idbRes.value ? normalizeMistakeStore(cleanUid, idbRes.value) : null;
  const picked = pickNewerMistake(idbStore, lsStore);

  if (!picked.store) {
    const fresh = normalizeMistakeStore(cleanUid, defaultMistakeMemoryStore());
    return {
      ok: true,
      store: fresh,
      storageBackend: 'indexeddb',
      migratedFromLegacy: false,
      migrationCheckpoint: existingMeta?.migrationCheckpoint ?? {
        storeKind: 'mistake',
        uid: cleanUid,
        schemaVersion: 2,
        status: 'not_needed',
        sourceKey: legacyKey,
        legacyPreserved: true,
        migratedRecordCount: 0,
        verifiedAtIso: new Date().toISOString(),
      },
    };
  }

  if (picked.winner === 'localstorage') {
    const nowIso = new Date().toISOString();
    const migrated: MistakeMemoryStore = {
      ...picked.store,
      schemaVersion: 2,
      userId: cleanUid,
      version: Math.max(1, picked.store.version ?? 1),
      updatedAt: picked.store.updatedAt || nowIso,
    };
    const putRes = await idbPut(MEMORY_IDB_STORES.MISTAKE_MEMORY, cleanUid, migrated);
    const verifyRes = putRes.ok
      ? await idbGet<MistakeMemoryStore>(MEMORY_IDB_STORES.MISTAKE_MEMORY, cleanUid)
      : null;
    const verified = Boolean(putRes.ok && verifyRes?.ok && verifyRes.value);

    const checkpoint: StoreMigrationCheckpoint = {
      storeKind: 'mistake',
      uid: cleanUid,
      schemaVersion: 2,
      status: verified ? 'migrated_verified' : 'failed',
      sourceKey: legacyKey,
      legacyPreserved: true,
      migratedRecordCount: migrated.records.length,
      verifiedAtIso: nowIso,
      lastError: putRes.ok ? undefined : putRes.error,
    };

    await writeStoreMetadata({
      storeKind: 'mistake',
      uid: cleanUid,
      schemaVersion: 2,
      storageBackend: verified ? 'indexeddb' : 'localstorage_fallback',
      lastPersistedAt: verified ? nowIso : existingMeta?.lastPersistedAt ?? null,
      lastPersistedVersion: migrated.version ?? 1,
      lastPersistedBytes: utf8Bytes(migrated),
      lastError: putRes.ok ? null : putRes.error,
      lastErrorAt: putRes.ok ? null : nowIso,
      pendingLocalUpdates: verified ? 0 : 1,
      lastBackupAt: existingMeta?.lastBackupAt ?? null,
      migrationCheckpoint: checkpoint,
    });

    return {
      ok: verified,
      store: migrated,
      storageBackend: verified ? 'indexeddb' : 'localstorage_fallback',
      migratedFromLegacy: verified,
      migrationCheckpoint: checkpoint,
      error: putRes.ok ? undefined : putRes.error,
    };
  }

  return {
    ok: true,
    store: picked.store,
    storageBackend: 'indexeddb',
    migratedFromLegacy: false,
    migrationCheckpoint: existingMeta?.migrationCheckpoint ?? null,
  };
}

export async function saveMistakeMemoryStoreAsync(
  uid: string | null | undefined,
  store: MistakeMemoryStore,
  options?: {
    expectedBaseVersion?: number;
    forceOverwrite?: boolean;
    governor?: MemoryBudgetGovernorState;
    priorityClass?: MemoryOperationPriorityClass;
    moduleId?: string;
  }
): Promise<MemoryPersistenceResult<MistakeMemoryStore>> {
  const cleanUid = normalizeMemoryUid(uid);
  if (store.userId && store.userId.trim() && store.userId.trim() !== cleanUid) {
    return {
      ok: false,
      error: `Cross-user mistake memory write rejected: store owner "${store.userId}" != "${cleanUid}".`,
      recoverable: false,
      storageBackend: 'none',
    };
  }

  const nowIso = new Date().toISOString();
  const stamped: MistakeMemoryStore = {
    ...store,
    userId: cleanUid,
    schemaVersion: 2,
    version: Math.max(1, (store.version ?? 0) + 1),
    updatedAt: nowIso,
  };
  const bytes = utf8Bytes(stamped);
  const gov = options?.governor ?? loadPersistentMemoryBudgetGovernor(cleanUid);
  const govDecision = governMemoryOperation(gov, {
    kind: 'write',
    moduleId: options?.moduleId ?? 'mistake_memory_persistence',
    category: 'mistake_memory',
    priorityClass: options?.priorityClass ?? 'essential',
    userId: cleanUid,
    estimatedBytes: bytes,
  });
  if (!govDecision.allowed) {
    savePersistentMemoryBudgetGovernor(cleanUid, gov);
    return {
      ok: false,
      error: govDecision.reason || 'Mistake memory write deferred by Spark Budget Governor.',
      recoverable: true,
      storageBackend: 'none',
    };
  }

  const existingMeta = await readStoreMetadata('mistake', cleanUid);

  const idbRes = await idbPutWithVersionGuard(
    MEMORY_IDB_STORES.MISTAKE_MEMORY,
    cleanUid,
    stamped,
    options
  );

  if (idbRes.ok) {
    recordStorageChannelOp(gov, 'indexeddb', 'write', bytes);
    savePersistentMemoryBudgetGovernor(cleanUid, gov);
    const ls = getLocalStorage();
    if (ls) {
      try {
        ls.setItem(`${MISTAKE_LEGACY_LS_PREFIX}${cleanUid}`, JSON.stringify(stamped));
      } catch {
        // IndexedDB succeeded; mirror failure does not invalidate authoritative save
      }
    }

    await writeStoreMetadata({
      storeKind: 'mistake',
      uid: cleanUid,
      schemaVersion: 2,
      storageBackend: 'indexeddb',
      lastPersistedAt: nowIso,
      lastPersistedVersion: stamped.version ?? 1,
      lastPersistedBytes: bytes,
      lastError: null,
      lastErrorAt: null,
      pendingLocalUpdates: 0,
      lastBackupAt: existingMeta?.lastBackupAt ?? null,
      migrationCheckpoint: existingMeta?.migrationCheckpoint ?? null,
    });

    if (options?.moduleId !== 'drive_restore') {
      notifyMasterBackupDirty(cleanUid, 'mistake', nowIso);
    }

    return {
      ok: true,
      store: stamped,
      storageBackend: 'indexeddb',
      persistedAt: nowIso,
      bytes,
      migrationCheckpoint: existingMeta?.migrationCheckpoint ?? null,
    };
  }

  if (idbRes.staleConflict) {
    await writeStoreMetadata({
      storeKind: 'mistake',
      uid: cleanUid,
      schemaVersion: 2,
      storageBackend: 'indexeddb',
      lastPersistedAt: existingMeta?.lastPersistedAt ?? null,
      lastPersistedVersion: idbRes.currentVersion ?? existingMeta?.lastPersistedVersion ?? 0,
      lastPersistedBytes: existingMeta?.lastPersistedBytes ?? 0,
      lastError: idbRes.error,
      lastErrorAt: nowIso,
      pendingLocalUpdates: (existingMeta?.pendingLocalUpdates ?? 0) + 1,
      lastBackupAt: existingMeta?.lastBackupAt ?? null,
      migrationCheckpoint: existingMeta?.migrationCheckpoint ?? null,
    });
    return {
      ok: false,
      error: idbRes.error,
      recoverable: true,
      staleConflict: true,
      currentVersion: idbRes.currentVersion,
      attemptedVersion: idbRes.attemptedVersion,
      storageBackend: 'indexeddb',
    };
  }

  const fallbackLs = getLocalStorage();
  if (idbRes.unavailable && fallbackLs) {
    try {
      fallbackLs.setItem(`${MISTAKE_LEGACY_LS_PREFIX}${cleanUid}`, JSON.stringify(stamped));
      recordStorageChannelOp(gov, 'localstorage_fallback', 'write', bytes);
      savePersistentMemoryBudgetGovernor(cleanUid, gov);
      return {
        ok: true,
        store: stamped,
        storageBackend: 'localstorage_fallback',
        persistedAt: nowIso,
        bytes,
        degraded: true,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'localStorage fallback write failed.',
        recoverable: true,
        storageBackend: 'localstorage_fallback',
      };
    }
  }

  await writeStoreMetadata({
    storeKind: 'mistake',
    uid: cleanUid,
    schemaVersion: 2,
    storageBackend: existingMeta?.storageBackend ?? 'indexeddb',
    lastPersistedAt: existingMeta?.lastPersistedAt ?? null,
    lastPersistedVersion: existingMeta?.lastPersistedVersion ?? 0,
    lastPersistedBytes: existingMeta?.lastPersistedBytes ?? 0,
    lastError: idbRes.error,
    lastErrorAt: nowIso,
    pendingLocalUpdates: (existingMeta?.pendingLocalUpdates ?? 0) + 1,
    lastBackupAt: existingMeta?.lastBackupAt ?? null,
    migrationCheckpoint: existingMeta?.migrationCheckpoint ?? null,
  });

  return {
    ok: false,
    error: idbRes.error,
    recoverable: true,
    storageBackend: 'indexeddb',
  };
}

/* ─── Phase 3: IndexedDB Episodic Archive & Pagination ─────────────────────── */

export async function archiveEpisodicChunkToIndexedDb(
  uid: string,
  chunkId: string,
  events: EpisodicMemoryEvent[]
): Promise<{ ok: true; chunkId: string } | { ok: false; error: string }> {
  if (events.length === 0) return { ok: true, chunkId };
  const cleanUid = normalizeMemoryUid(uid);
  const chunk: EpisodicArchiveChunk = {
    chunkId,
    uid: cleanUid,
    createdAtIso: new Date().toISOString(),
    oldestOccurredAtIso: events[0].occurredAtIso,
    newestOccurredAtIso: events[events.length - 1].occurredAtIso,
    events,
  };
  const putRes = await idbPut(
    MEMORY_IDB_STORES.EPISODIC_ARCHIVE,
    `${cleanUid}:${chunkId}`,
    chunk
  );
  if (!putRes.ok) return { ok: false, error: putRes.error };
  return { ok: true, chunkId };
}

export async function readEpisodicArchiveChunkFromIndexedDb(
  uid: string,
  chunkId: string
): Promise<{ ok: true; chunk: EpisodicArchiveChunk | null } | { ok: false; error: string }> {
  const cleanUid = normalizeMemoryUid(uid);
  const res = await idbGet<EpisodicArchiveChunk>(
    MEMORY_IDB_STORES.EPISODIC_ARCHIVE,
    `${cleanUid}:${chunkId}`
  );
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, chunk: res.value };
}

export function paginateUnifiedEpisodicEvents(
  store: UnifiedMemoryStore,
  options: { page?: number; pageSize?: number; sourceOs?: MemorySourceOs } = {}
): {
  items: EpisodicMemoryEvent[];
  page: number;
  pageSize: number;
  totalActive: number;
  totalArchived: number;
  totalPages: number;
  hasMore: boolean;
} {
  const pageSize = Math.max(1, Math.min(100, options.pageSize ?? 25));
  const page = Math.max(1, options.page ?? 1);
  const filtered = options.sourceOs
    ? store.episodic.filter((e) => e.sourceOs === options.sourceOs)
    : store.episodic;
  const reversed = [...filtered].reverse();
  const totalActive = reversed.length;
  const totalPages = Math.max(1, Math.ceil(totalActive / pageSize));
  const start = (page - 1) * pageSize;
  const items = reversed.slice(start, start + pageSize);
  const totalArchived = store.episodicArchiveSummary?.archivedCount ?? 0;

  return {
    items,
    page,
    pageSize,
    totalActive,
    totalArchived,
    totalPages,
    hasMore: page < totalPages || totalArchived > 0,
  };
}

/* ─── Phase 8: Consolidated Multi-Store Health Snapshot ────────────────────── */

export interface MemoryStoreHealthEntry {
  storeKind: ManagedMemoryStoreKind;
  label: string;
  authoritativeFor: string;
  storageBackend: 'indexeddb' | 'localstorage_fallback';
  estimatedBytes: number;
  recordCount: number;
  lastPersistedAt: string | null;
  lastBackupAt: string | null;
  pendingLocalUpdates: number;
  migrationStatus: StoreMigrationCheckpoint['status'] | 'unknown';
  lastError: string | null;
}

export interface MemorySystemHealthSnapshot {
  uid: string;
  indexedDbAvailable: boolean;
  localStorageAvailable: boolean;
  stores: MemoryStoreHealthEntry[];
  totalEstimatedBytes: number;
  totalPendingLocalUpdates: number;
  recoverableErrors: Array<{ storeKind: ManagedMemoryStoreKind; error: string }>;
  lastBackupAt: string | null;
  backupCoverageStores: ManagedMemoryStoreKind[];
}

export async function collectMemorySystemHealthSnapshot(
  uid: string,
  liveUnifiedStore?: UnifiedMemoryStore
): Promise<MemorySystemHealthSnapshot> {
  const cleanUid = normalizeMemoryUid(uid);
  const indexedDbAvailable = typeof indexedDB !== 'undefined';
  const localStorageAvailable = hasLocalStorage();

  const [unifiedMeta, mistakeMeta, personalMeta, idbPersonalRes, idbMistakeRes] =
    await Promise.all([
      readStoreMetadata('unified', cleanUid),
      readStoreMetadata('mistake', cleanUid),
      readStoreMetadata('personal', cleanUid),
      readPersonalMemoryFromIndexedDb(cleanUid),
      idbGet<MistakeMemoryStore>(MEMORY_IDB_STORES.MISTAKE_MEMORY, cleanUid),
    ]);

  const unifiedStore = liveUnifiedStore ?? loadUnifiedMemoryStore(cleanUid);
  const personalStore =
    idbPersonalRes.ok && idbPersonalRes.store
      ? idbPersonalRes.store
      : loadPersonalMemoryStore(cleanUid);
  const mistakeStore =
    idbMistakeRes.ok && idbMistakeRes.value
      ? idbMistakeRes.value
      : loadMistakeMemoryStore(cleanUid);

  const personalBytes = estimatePersonalMemoryStorageBytes(personalStore);
  const mistakeBytes = utf8Bytes(mistakeStore);
  const unifiedBytes = utf8Bytes(unifiedStore);

  const stores: MemoryStoreHealthEntry[] = [
    {
      storeKind: 'personal',
      label: 'Personal Memory OS',
      authoritativeFor: 'User memories, lessons, inbox, Drive backup',
      storageBackend: idbPersonalRes.ok ? 'indexeddb' : 'localstorage_fallback',
      estimatedBytes: personalBytes,
      recordCount:
        personalStore.memories.length +
        personalStore.lessons.length +
        personalStore.inbox.length,
      lastPersistedAt:
        personalMeta?.lastPersistedAt ??
        (personalStore.updatedAt && personalStore.updatedAt !== new Date(0).toISOString()
          ? personalStore.updatedAt
          : null),
      lastBackupAt: personalStore.lastBackupAt ?? personalMeta?.lastBackupAt ?? null,
      pendingLocalUpdates: personalMeta?.pendingLocalUpdates ?? 0,
      migrationStatus: idbPersonalRes.ok ? 'migrated_verified' : 'fallback_localstorage',
      lastError: personalMeta?.lastError ?? (idbPersonalRes.ok ? null : (idbPersonalRes.error ?? null)),
    },
    {
      storeKind: 'mistake',
      label: 'Mistake Memory OS',
      authoritativeFor: 'Detailed mistakes, answers, review history',
      storageBackend:
        mistakeMeta?.storageBackend ?? (idbMistakeRes.ok ? 'indexeddb' : 'localstorage_fallback'),
      estimatedBytes: mistakeBytes,
      recordCount: mistakeStore.records.length,
      lastPersistedAt: mistakeMeta?.lastPersistedAt ?? mistakeStore.updatedAt ?? null,
      lastBackupAt: mistakeMeta?.lastBackupAt ?? null,
      pendingLocalUpdates: mistakeMeta?.pendingLocalUpdates ?? 0,
      migrationStatus: mistakeMeta?.migrationCheckpoint?.status ?? 'not_needed',
      lastError: mistakeMeta?.lastError ?? null,
    },
    {
      storeKind: 'unified',
      label: 'Unified Memory Intelligence',
      authoritativeFor: 'Context, summaries, learning, reflections, refs',
      storageBackend:
        unifiedMeta?.storageBackend ?? (indexedDbAvailable ? 'indexeddb' : 'localstorage_fallback'),
      estimatedBytes: unifiedBytes,
      recordCount: countUnifiedRecords(unifiedStore),
      lastPersistedAt:
        unifiedMeta?.lastPersistedAt ??
        (unifiedStore.updatedAt !== new Date(0).toISOString() ? unifiedStore.updatedAt : null),
      lastBackupAt: unifiedMeta?.lastBackupAt ?? null,
      pendingLocalUpdates: unifiedMeta?.pendingLocalUpdates ?? 0,
      migrationStatus: unifiedMeta?.migrationCheckpoint?.status ?? 'not_needed',
      lastError: unifiedMeta?.lastError ?? null,
    },
  ];

  const recoverableErrors = stores
    .filter((s) => Boolean(s.lastError))
    .map((s) => ({ storeKind: s.storeKind, error: s.lastError! }));

  const backupTimestamps = stores
    .map((s) => s.lastBackupAt)
    .filter((t): t is string => Boolean(t))
    .sort();

  return {
    uid: cleanUid,
    indexedDbAvailable,
    localStorageAvailable,
    stores,
    totalEstimatedBytes: personalBytes + mistakeBytes + unifiedBytes,
    totalPendingLocalUpdates: stores.reduce((sum, s) => sum + s.pendingLocalUpdates, 0),
    recoverableErrors,
    lastBackupAt: backupTimestamps.length > 0 ? backupTimestamps[backupTimestamps.length - 1] : null,
    backupCoverageStores: ['personal', 'mistake', 'unified'],
  };
}
