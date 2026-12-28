/**
 * FocusFlow Life OS — Sequential Rotation Client Persistence & Multi-Tab Coordinator
 *
 * - Strictly UID-scoped `localStorage` persistence (`ff_life_os_seq_rotation_v1_{uid}`).
 * - Per-UID async mutex (`inProcessQueues`) + Web Locks API (`navigator.locks`) when
 *   available so concurrent calls or multiple browser tabs NEVER assign duplicates.
 * - Cross-tab synchronization via `BroadcastChannel` + `storage` events (zero polling).
 * - Offline-safe: marks `pendingServerSync` when server is unreachable and merges
 *   monotonically on reconnect so completed occurrences cannot be reintroduced.
 */

import type { UserConfiguredObjective } from '../types/missionSource.types.ts';
import type {
  MinimalHealthScheduleInput,
  RotationOsId,
  RotationResolutionResult,
  RotationSourceDataset,
  RotationSyncEnvelope,
  SequentialRotationState,
} from '../types/sequentialRotation.types.ts';
import {
  completeRotationOccurrenceAndAdvance,
  createInitialRotationState,
  markRotationSessionAbandoned,
  mergeRotationStatesMonotonic,
  releaseActiveRotationLock,
  reopenRotationOccurrence,
  resolveSequentialRotation,
  sanitizeRotationState,
  selectManualRotationOverride,
  updateRotationManualOrdering,
} from '../engine/sequentialRotation.ts';
import {
  DEFAULT_SEQUENTIAL_SELECTOR_FLAG,
  triggerEmergencyKillSwitch,
  type SequentialSelectorFeatureFlag,
} from '../engine/sequentialRolloutAndSimulation.ts';

const ROTATION_STORAGE_PREFIX = 'ff_life_os_seq_rotation_v1_';
const ROTATION_PENDING_PREFIX = 'ff_life_os_seq_rotation_pending_v1_';
const ROTATION_FLAG_PREFIX = 'ff_life_os_seq_flag_v1_';
const ROTATION_CHANNEL_NAME = 'ff_seq_rotation_sync_v1';
export const ROTATION_UPDATED_EVENT = 'ff-sequential-rotation-updated';

const inProcessQueues = new Map<string, Promise<unknown>>();
let broadcastChannel: BroadcastChannel | null = null;

function safeUid(uid: string | null | undefined): string {
  const clean = typeof uid === 'string' ? uid.trim() : '';
  return clean || 'usr_guest';
}

function getStorageKey(uid: string): string {
  return `${ROTATION_STORAGE_PREFIX}${safeUid(uid)}`;
}

function getPendingKey(uid: string): string {
  return `${ROTATION_PENDING_PREFIX}${safeUid(uid)}`;
}

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!broadcastChannel) {
    try {
      broadcastChannel = new BroadcastChannel(ROTATION_CHANNEL_NAME);
      (broadcastChannel as unknown as { unref?: () => void }).unref?.();
    } catch {
      return null;
    }
  }
  return broadcastChannel;
}

export function broadcastRotationUpdate(uid: string, state: SequentialRotationState): void {
  const owner = safeUid(uid);
  const payload = { uid: owner, version: state.version, updatedAt: state.updatedAt };
  try {
    getBroadcastChannel()?.postMessage(payload);
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent(ROTATION_UPDATED_EVENT, { detail: payload }));
    } catch {
      // ignore
    }
  }
}

export function subscribeRotationCrossTab(
  uid: string,
  onRemoteUpdate: () => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const owner = safeUid(uid);
  const storageKey = getStorageKey(owner);

  const onStorage = (e: StorageEvent) => {
    if (e.key === storageKey) onRemoteUpdate();
  };
  window.addEventListener('storage', onStorage);

  const ch = getBroadcastChannel();
  const onMsg = (e: MessageEvent) => {
    const data = e.data as { uid?: string } | null;
    if (data && data.uid === owner) onRemoteUpdate();
  };
  ch?.addEventListener('message', onMsg);

  return () => {
    window.removeEventListener('storage', onStorage);
    ch?.removeEventListener('message', onMsg);
  };
}

/**
 * Serializes operations per UID both inside the current JS runtime and across
 * browser tabs via `navigator.locks` when supported.
 */
export async function withRotationMutex<T>(
  uid: string,
  fn: () => Promise<T>
): Promise<T> {
  const owner = safeUid(uid);
  const prev = inProcessQueues.get(owner) ?? Promise.resolve();
  const runWithOptionalWebLock = async (): Promise<T> => {
    const locks =
      typeof navigator !== 'undefined' && navigator.locks
        ? navigator.locks
        : null;
    if (locks && typeof locks.request === 'function') {
      return locks.request(`ff_seq_rotation_${owner}`, { mode: 'exclusive' }, () => fn());
    }
    return fn();
  };

  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => gate);
  inProcessQueues.set(owner, chained);

  await prev.catch(() => undefined);
  try {
    return await runWithOptionalWebLock();
  } finally {
    release();
    if (inProcessQueues.get(owner) === chained) {
      inProcessQueues.delete(owner);
    }
  }
}

export function loadPersistedRotationState(
  uid: string,
  fallbackDateStr: string
): SequentialRotationState {
  const owner = safeUid(uid);
  if (typeof window === 'undefined' || !window.localStorage) {
    return createInitialRotationState(owner, fallbackDateStr);
  }
  try {
    const raw = window.localStorage.getItem(getStorageKey(owner));
    if (!raw) return createInitialRotationState(owner, fallbackDateStr);
    const parsed = JSON.parse(raw) as unknown;
    return sanitizeRotationState(parsed, owner, fallbackDateStr);
  } catch {
    return createInitialRotationState(owner, fallbackDateStr);
  }
}

export function savePersistedRotationState(
  uid: string,
  state: SequentialRotationState,
  opts?: { pendingServerSync?: boolean; notifyTabs?: boolean }
): SequentialRotationState {
  const owner = safeUid(uid);
  const current = loadPersistedRotationState(owner, state.dateStr);
  const merged = mergeRotationStatesMonotonic(
    current,
    sanitizeRotationState(state, owner, state.dateStr)
  );
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(getStorageKey(owner), JSON.stringify(merged));
      if (opts?.pendingServerSync !== undefined) {
        if (opts.pendingServerSync) {
          window.localStorage.setItem(getPendingKey(owner), '1');
        } else {
          window.localStorage.removeItem(getPendingKey(owner));
        }
      }
    } catch {
      // Ignore quota errors gracefully
    }
  }
  if (opts?.notifyTabs !== false) {
    broadcastRotationUpdate(owner, merged);
  }
  return merged;
}

export function hasPendingRotationServerSync(uid: string): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return window.localStorage.getItem(getPendingKey(safeUid(uid))) === '1';
  } catch {
    return false;
  }
}

export function loadSequentialSelectorFlag(uid: string): SequentialSelectorFeatureFlag {
  const owner = safeUid(uid);
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_SEQUENTIAL_SELECTOR_FLAG };
  }
  try {
    const raw = window.localStorage.getItem(`${ROTATION_FLAG_PREFIX}${owner}`);
    if (!raw) return { ...DEFAULT_SEQUENTIAL_SELECTOR_FLAG };
    const parsed = JSON.parse(raw) as Partial<SequentialSelectorFeatureFlag>;
    const validModes = new Set(['development', 'test', 'shadow', 'active', 'legacy_fallback']);
    return {
      mode: parsed.mode && validModes.has(parsed.mode) ? parsed.mode : 'shadow',
      killSwitch: Boolean(parsed.killSwitch),
      enabledUserIds: Array.isArray(parsed.enabledUserIds) ? parsed.enabledUserIds : undefined,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
    };
  } catch {
    return { ...DEFAULT_SEQUENTIAL_SELECTOR_FLAG };
  }
}

export function saveSequentialSelectorFlag(
  uid: string,
  patch: Partial<Omit<SequentialSelectorFeatureFlag, 'updatedAt'>>
): SequentialSelectorFeatureFlag {
  const owner = safeUid(uid);
  const current = loadSequentialSelectorFlag(owner);
  const next: SequentialSelectorFeatureFlag = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(`${ROTATION_FLAG_PREFIX}${owner}`, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}

export function engageSequentialKillSwitch(uid: string): SequentialSelectorFeatureFlag {
  const owner = safeUid(uid);
  const next = triggerEmergencyKillSwitch(loadSequentialSelectorFlag(owner));
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(`${ROTATION_FLAG_PREFIX}${owner}`, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}

export function toMinimalHealthScheduleInputs(
  objectives: readonly UserConfiguredObjective[] | undefined
): MinimalHealthScheduleInput[] {
  return (Array.isArray(objectives) ? objectives : [])
    .filter((o) => o && o.kind === 'health')
    .map((o) => {
      const anyO = o as UserConfiguredObjective & {
        orderIndex?: number;
        position?: number;
        sequence?: number;
      };
      return {
        id: o.id,
        schedule: o.schedule,
        ...(Array.isArray(o.daysOfWeek) ? { daysOfWeek: o.daysOfWeek } : {}),
        ...(o.scheduledDate ? { scheduledDate: o.scheduledDate } : {}),
        completedDates: Array.isArray(o.completedDates) ? o.completedDates : [],
        ...(o.archived ? { archived: true } : {}),
        ...(o.deletedAt ? { deletedAt: o.deletedAt } : {}),
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
        ...(typeof anyO.orderIndex === 'number' ? { orderIndex: anyO.orderIndex } : {}),
        ...(typeof anyO.position === 'number' ? { position: anyO.position } : {}),
        ...(typeof anyO.sequence === 'number' ? { sequence: anyO.sequence } : {}),
      };
    });
}

function makeRequestId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

async function getOptionalAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const { auth } = await import('../../../lib/firebase.ts');
    const user = auth?.currentUser;
    if (user && typeof user.getIdToken === 'function') {
      const token = await user.getIdToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Allow graceful fallback if unauthenticated / offline
  }
  return headers;
}

export function getOrCreateRotationDeviceId(): string {
  const key = 'ff_seq_rotation_device_id_v1';
  if (typeof window === 'undefined' || !window.localStorage) return 'device_local';
  try {
    const existing = window.localStorage.getItem(key);
    if (existing && existing.trim()) return existing.trim();
    const created = makeRequestId('dev');
    window.localStorage.setItem(key, created);
    return created;
  } catch {
    return 'device_local';
  }
}

/**
 * Local atomic resolve & persist (safe offline and in unit tests).
 * Rolls back cleanly if persistence throws, never advancing the cursor on failed assignment.
 */
export async function resolveAndPersistRotationLocally(params: {
  sources: RotationSourceDataset;
  requestId?: string | null;
  deviceId?: string | null;
  pendingServerSync?: boolean;
}): Promise<RotationResolutionResult> {
  const owner = safeUid(params.sources.userId);
  return withRotationMutex(owner, async () => {
    const current = loadPersistedRotationState(owner, params.sources.todayStr);
    const result = resolveSequentialRotation({
      currentState: current,
      sources: { ...params.sources, userId: owner },
      requestId: params.requestId,
      deviceId: params.deviceId ?? getOrCreateRotationDeviceId(),
    });
    const persisted = savePersistedRotationState(owner, result.state, {
      pendingServerSync: params.pendingServerSync,
      notifyTabs: result.changed,
    });
    return { ...result, state: persisted };
  });
}

export async function releaseRotationLockLocally(params: {
  sources: RotationSourceDataset;
  action: 'skip' | 'cancel' | 'reschedule';
  targetDate?: string;
  requestId?: string | null;
}): Promise<RotationResolutionResult> {
  const owner = safeUid(params.sources.userId);
  return withRotationMutex(owner, async () => {
    const current = loadPersistedRotationState(owner, params.sources.todayStr);
    const result = releaseActiveRotationLock({
      currentState: current,
      sources: { ...params.sources, userId: owner },
      action: params.action,
      targetDate: params.targetDate,
      requestId: params.requestId,
      deviceId: getOrCreateRotationDeviceId(),
    });
    const persisted = savePersistedRotationState(owner, result.state, {
      pendingServerSync: true,
      notifyTabs: result.changed,
    });
    return { ...result, state: persisted };
  });
}

export async function selectManualOverrideLocally(params: {
  sources: RotationSourceDataset;
  sourceModule: RotationOsId;
  sourceRecordId: string;
  occurrenceKey?: string;
  allowReplaceActiveLock?: boolean;
  requestId?: string | null;
}): Promise<RotationResolutionResult> {
  const owner = safeUid(params.sources.userId);
  return withRotationMutex(owner, async () => {
    const current = loadPersistedRotationState(owner, params.sources.todayStr);
    const result = selectManualRotationOverride({
      currentState: current,
      sources: { ...params.sources, userId: owner },
      sourceModule: params.sourceModule,
      sourceRecordId: params.sourceRecordId,
      occurrenceKey: params.occurrenceKey,
      allowReplaceActiveLock: params.allowReplaceActiveLock,
      requestId: params.requestId,
      deviceId: getOrCreateRotationDeviceId(),
    });
    if (!result.changed) return result;
    const persisted = savePersistedRotationState(owner, result.state, {
      pendingServerSync: true,
      notifyTabs: true,
    });
    return { ...result, state: persisted };
  });
}

export async function updateManualOrderingLocally(params: {
  userId: string;
  todayStr: string;
  sourceModule: RotationOsId;
  sourceRecordId: string;
  order?: number | null;
  priority?: 'high' | 'normal' | 'low' | null;
}): Promise<SequentialRotationState> {
  const owner = safeUid(params.userId);
  return withRotationMutex(owner, async () => {
    const current = loadPersistedRotationState(owner, params.todayStr);
    const next = updateRotationManualOrdering({
      currentState: current,
      userId: owner,
      todayStr: params.todayStr,
      sourceModule: params.sourceModule,
      sourceRecordId: params.sourceRecordId,
      order: params.order,
      priority: params.priority,
    });
    return savePersistedRotationState(owner, next, {
      pendingServerSync: true,
      notifyTabs: true,
    });
  });
}

export async function markSessionAbandonedLocally(params: {
  userId: string;
  todayStr: string;
}): Promise<SequentialRotationState> {
  const owner = safeUid(params.userId);
  return withRotationMutex(owner, async () => {
    const current = loadPersistedRotationState(owner, params.todayStr);
    const next = markRotationSessionAbandoned({ currentState: current });
    return savePersistedRotationState(owner, next, {
      pendingServerSync: true,
      notifyTabs: false,
    });
  });
}

export async function reopenOccurrenceLocally(params: {
  canonicalKey: string;
  sources: RotationSourceDataset;
  requestId?: string | null;
  sourceConfirmedReopened?: boolean;
}): Promise<RotationResolutionResult> {
  const owner = safeUid(params.sources.userId);
  return withRotationMutex(owner, async () => {
    const current = loadPersistedRotationState(owner, params.sources.todayStr);
    const res = reopenRotationOccurrence({
      currentState: current,
      canonicalKey: params.canonicalKey,
      sources: { ...params.sources, userId: owner },
      requestId: params.requestId,
      sourceConfirmedReopened: params.sourceConfirmedReopened,
    });
    if (!res.changed) return res;
    const persisted = savePersistedRotationState(owner, res.state, {
      pendingServerSync: true,
      notifyTabs: true,
    });
    return { ...res, state: persisted };
  });
}

/**
 * Local atomic completion + cursor advance (used after source OS confirms completion).
 */
export async function completeAndPersistRotationLocally(params: {
  canonicalKey: string;
  sources: RotationSourceDataset;
  requestId?: string | null;
  sourceConfirmedCompleted?: boolean;
}): Promise<RotationResolutionResult> {
  const owner = safeUid(params.sources.userId);
  return withRotationMutex(owner, async () => {
    const current = loadPersistedRotationState(owner, params.sources.todayStr);
    const result = completeRotationOccurrenceAndAdvance({
      currentState: current,
      canonicalKey: params.canonicalKey,
      sources: { ...params.sources, userId: owner },
      requestId: params.requestId,
      sourceConfirmedCompleted: params.sourceConfirmedCompleted,
    });
    const persisted = savePersistedRotationState(owner, result.state, {
      pendingServerSync: true,
      notifyTabs: result.changed,
    });
    return { ...result, state: persisted };
  });
}

/**
 * Resolves the active Sequential Cross-OS mission locally first (instant + offline-safe),
 * then reconciles monotonically with the authoritative server endpoint when online.
 */
export async function syncSequentialRotation(params: {
  sources: RotationSourceDataset;
  allowServerSync?: boolean;
}): Promise<RotationSyncEnvelope> {
  const owner = safeUid(params.sources.userId);
  const requestId = makeRequestId('rot_sync');
  const isOffline =
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' && !navigator.onLine;
  const localResult = await resolveAndPersistRotationLocally({
    sources: { ...params.sources, userId: owner },
    requestId,
    pendingServerSync: isOffline || hasPendingRotationServerSync(owner),
  });

  const canHitServer =
    Boolean(params.allowServerSync ?? true) &&
    !isOffline &&
    typeof fetch === 'function' &&
    typeof window !== 'undefined' &&
    !owner.startsWith('usr_guest') &&
    !owner.startsWith('guest_');

  if (!canHitServer) {
    return {
      state: localResult.state,
      activeMission: localResult.activeMission,
      counts: localResult.queues.counts,
      skippedOs: localResult.skippedOs,
      reason: localResult.reason,
      note: localResult.note,
      transparency: localResult.transparency ?? null,
      verificationSource: 'client_local',
      pendingServerSync: hasPendingRotationServerSync(owner),
      syncedAt: null,
    };
  }

  try {
    const headers = await getOptionalAuthHeaders();
    const res = await fetch('/api/daily-missions/rotation/sync', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        requestId,
        todayStr: params.sources.todayStr,
        timezone: params.sources.timezone,
        clientState: localResult.state,
        healthObjectives: toMinimalHealthScheduleInputs(params.sources.healthObjectives),
      }),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      state: SequentialRotationState;
      counts?: Record<'study' | 'habit' | 'health', number>;
      skippedOs?: ('study' | 'habit' | 'health')[];
      reason?: RotationResolutionResult['reason'];
      note?: string;
      verificationSource?: 'server_firestore' | 'server_local_db';
      syncedAt?: string;
    };

    const reconciled = await withRotationMutex(owner, async () => {
      const latestLocal = loadPersistedRotationState(owner, params.sources.todayStr);
      const serverSanitized = sanitizeRotationState(data.state, owner, params.sources.todayStr);
      const merged = mergeRotationStatesMonotonic(latestLocal, serverSanitized);
      const reResolved = resolveSequentialRotation({
        currentState: merged,
        sources: { ...params.sources, userId: owner },
      });
      const persisted = savePersistedRotationState(owner, reResolved.state, {
        pendingServerSync: false,
        notifyTabs: true,
      });
      return { ...reResolved, state: persisted };
    });

    return {
      state: reconciled.state,
      activeMission: reconciled.activeMission,
      counts: reconciled.queues.counts,
      skippedOs: reconciled.skippedOs,
      reason: reconciled.reason,
      note: reconciled.note,
      transparency: reconciled.transparency ?? null,
      verificationSource: data.verificationSource ?? 'server_local_db',
      pendingServerSync: false,
      syncedAt: data.syncedAt ?? params.sources.nowIso,
    };
  } catch {
    savePersistedRotationState(owner, localResult.state, {
      pendingServerSync: true,
      notifyTabs: false,
    });
    return {
      state: localResult.state,
      activeMission: localResult.activeMission,
      counts: localResult.queues.counts,
      skippedOs: localResult.skippedOs,
      reason: localResult.reason,
      note: localResult.note,
      transparency: localResult.transparency ?? null,
      verificationSource: 'client_local',
      pendingServerSync: true,
      syncedAt: null,
    };
  }
}

/**
 * Notifies the server atomically after a source OS completion succeeded.
 * Safe offline: local completion tombstone is already persisted and merged on reconnect.
 */
export async function reportRotationCompletionToServer(params: {
  userId: string;
  canonicalKey: string;
  todayStr: string;
  timezone: string;
  sources: RotationSourceDataset;
  sourceConfirmedCompleted?: boolean;
}): Promise<RotationSyncEnvelope> {
  const owner = safeUid(params.userId);
  const requestId = makeRequestId('rot_done');
  const localDone = await completeAndPersistRotationLocally({
    canonicalKey: params.canonicalKey,
    sources: { ...params.sources, userId: owner },
    requestId,
    sourceConfirmedCompleted: params.sourceConfirmedCompleted,
  });

  const isOffline =
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' && !navigator.onLine;
  const canHitServer =
    !isOffline &&
    typeof fetch === 'function' &&
    typeof window !== 'undefined' &&
    !owner.startsWith('usr_guest') &&
    !owner.startsWith('guest_');

  if (!canHitServer) {
    return {
      state: localDone.state,
      activeMission: localDone.activeMission,
      counts: localDone.queues.counts,
      skippedOs: localDone.skippedOs,
      reason: localDone.reason,
      note: localDone.note,
      transparency: localDone.transparency ?? null,
      verificationSource: 'client_local',
      pendingServerSync: true,
      syncedAt: null,
    };
  }

  try {
    const headers = await getOptionalAuthHeaders();
    const res = await fetch('/api/daily-missions/rotation/complete', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        requestId,
        canonicalKey: params.canonicalKey,
        todayStr: params.todayStr,
        timezone: params.timezone,
        clientState: localDone.state,
        healthObjectives: toMinimalHealthScheduleInputs(params.sources.healthObjectives),
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      state: SequentialRotationState;
      verificationSource?: 'server_firestore' | 'server_local_db';
      syncedAt?: string;
    };
    const reconciled = await withRotationMutex(owner, async () => {
      const latestLocal = loadPersistedRotationState(owner, params.todayStr);
      const merged = mergeRotationStatesMonotonic(
        latestLocal,
        sanitizeRotationState(data.state, owner, params.todayStr)
      );
      const reResolved = resolveSequentialRotation({
        currentState: merged,
        sources: { ...params.sources, userId: owner },
      });
      const persisted = savePersistedRotationState(owner, reResolved.state, {
        pendingServerSync: false,
        notifyTabs: true,
      });
      return { ...reResolved, state: persisted };
    });

    return {
      state: reconciled.state,
      activeMission: reconciled.activeMission,
      counts: reconciled.queues.counts,
      skippedOs: reconciled.skippedOs,
      reason: reconciled.reason,
      note: reconciled.note,
      transparency: reconciled.transparency ?? null,
      verificationSource: data.verificationSource ?? 'server_local_db',
      pendingServerSync: false,
      syncedAt: data.syncedAt ?? params.sources.nowIso,
    };
  } catch {
    return {
      state: localDone.state,
      activeMission: localDone.activeMission,
      counts: localDone.queues.counts,
      skippedOs: localDone.skippedOs,
      reason: localDone.reason,
      note: localDone.note,
      transparency: localDone.transparency ?? null,
      verificationSource: 'client_local',
      pendingServerSync: true,
      syncedAt: null,
    };
  }
}
