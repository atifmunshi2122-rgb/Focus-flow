/**
 * FocusFlow Life OS — Authoritative Server Persistence for Sequential Cross-OS Rotation
 *
 * Security & Spark-plan invariants:
 * - Zero new Firestore collections: stores minimal pointer-only state in the existing
 *   allowed owner path `users/{uid}/settings/daily_mission_rotation`.
 * - Zero duplicated task titles/descriptions in Firestore.
 * - Uses Firestore `runTransaction` when Firebase Admin credentials are available for
 *   durable users, preventing concurrent duplicate mission assignments.
 * - Reads authoritative Study subjects/topics/plan_tasks/revisions and Habits directly
 *   from Firestore (or `dbService` in non-Firestore dev/tests) before resolving.
 * - Serializes non-Firestore mutations via per-UID async mutex queues.
 */

import type { Habit } from '../src/types/index.js';
import type {
  StudyPlanTask,
  StudyRevision,
  StudySubject,
  StudyTopic,
} from '../src/types/study.js';
import type { UserConfiguredObjective } from '../src/features/dailyMissionEngine/types/missionSource.types.js';
import type {
  MinimalHealthScheduleInput,
  RotationOsId,
  RotationResolutionResult,
  RotationSourceDataset,
  SequentialRotationState,
} from '../src/features/dailyMissionEngine/types/sequentialRotation.types.js';
import {
  completeRotationOccurrenceAndAdvance,
  createInitialRotationState,
  isVerifiedCompletedInSources,
  mergeRotationStatesMonotonic,
  releaseActiveRotationLock,
  reopenRotationOccurrence,
  resolveSequentialRotation,
  sanitizeRotationState,
  selectManualRotationOverride,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.js';
import { dbService } from './db.js';
import { getAdminFirestore, hasServiceAccountCredentials } from './firebaseAdmin.js';
import { isDurableFirebaseUserId } from './gamificationFirestoreStore.js';

const ROTATION_DOC_ID = 'daily_mission_rotation';
const SOURCE_SNAPSHOT_CACHE_TTL_MS = 15_000;
const memoryRotationStates = new Map<string, SequentialRotationState>();
const sourceSnapshotCache = new Map<
  string,
  { cachedAtMs: number; dataset: RotationSourceDataset }
>();
const serverUserLocks = new Map<string, Promise<unknown>>();

function assertProductionPersistenceAvailable(userId: string): void {
  if (
    process.env.NODE_ENV === 'production' &&
    isDurableFirebaseUserId(userId) &&
    !hasServiceAccountCredentials()
  ) {
    throw new Error(
      'Rotation persistence unavailable: Firebase Admin credentials are required for durable users in production.'
    );
  }
}

export function clearRotationSourceSnapshotCache(userId?: string): void {
  if (userId) {
    sourceSnapshotCache.delete(userId);
  } else {
    sourceSnapshotCache.clear();
  }
}

export const MISSION_QUERY_LIMITS = {
  studySubjects: 100,
  studyTopics: 500,
  studyPlanTasks: 300,
  studyRevisions: 300,
  habits: 200,
} as const;

export interface MissionRotationTelemetrySnapshot {
  totalSelections: number;
  assignmentSuccessCount: number;
  assignmentFailureCount: number;
  duplicatePreventedCount: number;
  staleRejectedCount: number;
  shadowDivergenceCount: number;
  totalDbReads: number;
  totalDbWrites: number;
  lastLatencyMs: number;
  avgLatencyMs: number;
  maxLatencyMs: number;
  lastCandidateQueueSize: number;
  perOsDistribution: Record<RotationOsId, number>;
}

const telemetryState: MissionRotationTelemetrySnapshot = {
  totalSelections: 0,
  assignmentSuccessCount: 0,
  assignmentFailureCount: 0,
  duplicatePreventedCount: 0,
  staleRejectedCount: 0,
  shadowDivergenceCount: 0,
  totalDbReads: 0,
  totalDbWrites: 0,
  lastLatencyMs: 0,
  avgLatencyMs: 0,
  maxLatencyMs: 0,
  lastCandidateQueueSize: 0,
  perOsDistribution: { study: 0, habit: 0, health: 0 },
};

export function getMissionRotationTelemetrySnapshot(): MissionRotationTelemetrySnapshot {
  return {
    ...telemetryState,
    perOsDistribution: { ...telemetryState.perOsDistribution },
  };
}

export function recordShadowDivergenceTelemetry(diverged: boolean): void {
  if (diverged) telemetryState.shadowDivergenceCount += 1;
}

function recordRotationOperationTelemetry(params: {
  latencyMs: number;
  dbReads: number;
  dbWrites: number;
  result: RotationResolutionResult;
}): void {
  const { latencyMs, dbReads, dbWrites, result } = params;
  telemetryState.totalSelections += 1;
  telemetryState.totalDbReads += dbReads;
  telemetryState.totalDbWrites += dbWrites;
  telemetryState.lastLatencyMs = Math.round(latencyMs * 100) / 100;
  telemetryState.maxLatencyMs = Math.max(telemetryState.maxLatencyMs, telemetryState.lastLatencyMs);
  telemetryState.avgLatencyMs =
    Math.round(
      ((telemetryState.avgLatencyMs * (telemetryState.totalSelections - 1) + latencyMs) /
        telemetryState.totalSelections) *
        100
    ) / 100;
  telemetryState.lastCandidateQueueSize =
    result.queues.counts.study + result.queues.counts.habit + result.queues.counts.health;

  if (result.reason === 'deferred_stale_source') {
    telemetryState.staleRejectedCount += 1;
    telemetryState.assignmentFailureCount += 1;
  } else if (result.reason === 'already_completed_idempotent' || result.reason === 'retained_active') {
    telemetryState.duplicatePreventedCount += 1;
  } else if (result.activeMission) {
    telemetryState.assignmentSuccessCount += 1;
    const os = result.state.activePointer?.sourceModule;
    if (os) {
      telemetryState.perOsDistribution[os] += 1;
    }
  } else if (result.reason === 'blocked_by_active_lock' || result.reason === 'override_rejected_ineligible') {
    telemetryState.assignmentFailureCount += 1;
  }
}

async function withServerUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const prev = serverUserLocks.get(userId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => gate);
  serverUserLocks.set(userId, chained);

  await prev.catch(() => undefined);
  try {
    return await fn();
  } finally {
    release();
    if (serverUserLocks.get(userId) === chained) {
      serverUserLocks.delete(userId);
    }
  }
}

export function resetMemoryRotationStatesForTests(): void {
  memoryRotationStates.clear();
  serverUserLocks.clear();
  telemetryState.totalSelections = 0;
  telemetryState.assignmentSuccessCount = 0;
  telemetryState.assignmentFailureCount = 0;
  telemetryState.duplicatePreventedCount = 0;
  telemetryState.staleRejectedCount = 0;
  telemetryState.shadowDivergenceCount = 0;
  telemetryState.totalDbReads = 0;
  telemetryState.totalDbWrites = 0;
  telemetryState.lastLatencyMs = 0;
  telemetryState.avgLatencyMs = 0;
  telemetryState.maxLatencyMs = 0;
  telemetryState.lastCandidateQueueSize = 0;
  telemetryState.perOsDistribution = { study: 0, habit: 0, health: 0 };
}

export function normalizeMinimalHealthInputs(
  userId: string,
  items: readonly MinimalHealthScheduleInput[] | undefined
): UserConfiguredObjective[] {
  if (!Array.isArray(items)) return [];
  const validSchedules = new Set(['daily', 'weekdays', 'weekends', 'weekly', 'once']);
  return items
    .slice(0, 100)
    .filter((o) => o && typeof o.id === 'string' && o.id.trim().length > 0 && validSchedules.has(o.schedule))
    .map((o) => {
      const obj: UserConfiguredObjective & {
        orderIndex?: number;
        position?: number;
        sequence?: number;
      } = {
        id: o.id.trim().slice(0, 128),
        userId,
        kind: 'health',
        title: 'Health Objective', // Privacy-safe placeholder; client hydrates real title locally
        schedule: o.schedule,
        daysOfWeek: Array.isArray(o.daysOfWeek)
          ? o.daysOfWeek.filter((d: unknown) => typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6).slice(0, 7)
          : undefined,
        scheduledDate:
          typeof o.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.scheduledDate)
            ? o.scheduledDate
            : undefined,
        completedDates: Array.isArray(o.completedDates)
          ? o.completedDates.filter((d: unknown) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(-366)
          : [],
        archived: Boolean(o.archived),
        deletedAt: typeof o.deletedAt === 'string' ? o.deletedAt : null,
        createdAt: typeof o.createdAt === 'string' ? o.createdAt : new Date().toISOString(),
        updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : new Date().toISOString(),
      };
      if (typeof o.orderIndex === 'number' && Number.isFinite(o.orderIndex)) obj.orderIndex = o.orderIndex;
      if (typeof o.position === 'number' && Number.isFinite(o.position)) obj.position = o.position;
      if (typeof o.sequence === 'number' && Number.isFinite(o.sequence)) obj.sequence = o.sequence;
      return obj;
    });
}

async function loadAuthoritativeServerSources(params: {
  userId: string;
  todayStr: string;
  timezone: string;
  nowIso: string;
  healthObjectives?: readonly MinimalHealthScheduleInput[];
  bypassCache?: boolean;
}): Promise<{
  dataset: RotationSourceDataset;
  verificationSource: 'server_firestore' | 'server_local_db';
  dbReads: number;
}> {
  const { userId, todayStr, timezone, nowIso } = params;
  const healthObjectives = normalizeMinimalHealthInputs(userId, params.healthObjectives);

  if (isDurableFirebaseUserId(userId) && hasServiceAccountCredentials()) {
    const cached = !params.bypassCache ? sourceSnapshotCache.get(userId) : undefined;
    if (cached && Date.now() - cached.cachedAtMs < SOURCE_SNAPSHOT_CACHE_TTL_MS) {
      return {
        verificationSource: 'server_firestore',
        dbReads: 0,
        dataset: {
          ...cached.dataset,
          todayStr,
          timezone,
          nowIso,
          healthObjectives,
        },
      };
    }

    const adminDb = getAdminFirestore();
    const userRef = adminDb.collection('users').doc(userId);
    const [subjSnap, topicSnap, planTaskSnap, revSnap, habitSnap] = await Promise.all([
      userRef.collection('study_subjects').limit(MISSION_QUERY_LIMITS.studySubjects).get(),
      userRef.collection('study_topics').limit(MISSION_QUERY_LIMITS.studyTopics).get(),
      userRef.collection('study_plan_tasks').limit(MISSION_QUERY_LIMITS.studyPlanTasks).get(),
      userRef.collection('study_revisions').limit(MISSION_QUERY_LIMITS.studyRevisions).get(),
      userRef.collection('habits').limit(MISSION_QUERY_LIMITS.habits).get(),
    ]);
    const dbReads =
      subjSnap.size + topicSnap.size + planTaskSnap.size + revSnap.size + habitSnap.size;

    const dataset: RotationSourceDataset = {
      userId,
      todayStr,
      timezone,
      nowIso,
      studySubjects: subjSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudySubject, 'id'>) })),
      studyTopics: topicSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudyTopic, 'id'>) })),
      studyPlanTasks: planTaskSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<StudyPlanTask, 'id'>),
      })),
      studyRevisions: revSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<StudyRevision, 'id'>),
      })),
      habits: habitSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Habit, 'id'>) })),
      healthObjectives,
    };

    sourceSnapshotCache.set(userId, { cachedAtMs: Date.now(), dataset });

    return {
      verificationSource: 'server_firestore',
      dbReads,
      dataset,
    };
  }

  const dbAny = dbService as unknown as {
    db?: {
      studySubjects?: StudySubject[];
      studyTopics?: StudyTopic[];
      studyPlanTasks?: StudyPlanTask[];
      studyRevisions?: StudyRevision[];
      habits?: Habit[];
    };
  };
  const rawDb = dbAny.db ?? {};

  return {
    verificationSource: 'server_local_db',
    dbReads: 5,
    dataset: {
      userId,
      todayStr,
      timezone,
      nowIso,
      studySubjects: (rawDb.studySubjects ?? []).filter((s) => s && s.userId === userId),
      studyTopics: (rawDb.studyTopics ?? []).filter((t) => t && t.userId === userId),
      studyPlanTasks: (rawDb.studyPlanTasks ?? []).filter((t) => t && t.userId === userId),
      studyRevisions: (rawDb.studyRevisions ?? []).filter((r) => r && r.userId === userId),
      habits: (rawDb.habits ?? []).filter((h) => h && h.userId === userId),
      healthObjectives,
    },
  };
}

export async function getServerRotationState(
  userId: string,
  todayStr: string
): Promise<{
  state: SequentialRotationState;
  verificationSource: 'server_firestore' | 'server_local_db';
}> {
  assertProductionPersistenceAvailable(userId);
  if (isDurableFirebaseUserId(userId) && hasServiceAccountCredentials()) {
    const adminDb = getAdminFirestore();
    const snap = await adminDb
      .collection('users')
      .doc(userId)
      .collection('settings')
      .doc(ROTATION_DOC_ID)
      .get();
    return {
      verificationSource: 'server_firestore',
      state: snap.exists
        ? sanitizeRotationState(snap.data(), userId, todayStr)
        : createInitialRotationState(userId, todayStr),
    };
  }

  const existing = memoryRotationStates.get(userId);
  return {
    verificationSource: 'server_local_db',
    state: existing
      ? sanitizeRotationState(existing, userId, todayStr)
      : createInitialRotationState(userId, todayStr),
  };
}

async function runAtomicRotationMutation(params: {
  userId: string;
  todayStr: string;
  dbReads?: number;
  mutate: (current: SequentialRotationState) => RotationResolutionResult;
}): Promise<{
  result: RotationResolutionResult;
  verificationSource: 'server_firestore' | 'server_local_db';
}> {
  const { userId, todayStr, mutate } = params;
  assertProductionPersistenceAvailable(userId);
  const startedAtMs = performance.now();

  if (isDurableFirebaseUserId(userId) && hasServiceAccountCredentials()) {
    const adminDb = getAdminFirestore();
    const userRef = adminDb.collection('users').doc(userId);
    const ref = userRef.collection('settings').doc(ROTATION_DOC_ID);
    let writes = 0;
    let txReads = 1;
    const result = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const current = snap.exists
        ? sanitizeRotationState(snap.data(), userId, todayStr)
        : createInitialRotationState(userId, todayStr);

      // Re-read the active Firestore source document inside the transaction to guard against concurrent edits
      const ptr = current.activePointer;
      if (ptr && (ptr.sourceModule === 'study' || ptr.sourceModule === 'habit')) {
        const colName =
          ptr.sourceKind === 'study_plan_task'
            ? 'study_plan_tasks'
            : ptr.sourceKind === 'study_revision'
              ? 'study_revisions'
              : ptr.sourceModule === 'habit'
                ? 'habits'
                : 'study_topics';
        await tx.get(userRef.collection(colName).doc(ptr.sourceRecordId));
        txReads += 1;
      }

      const res = mutate(current);
      if (res.changed || !snap.exists) {
        tx.set(ref, res.state);
        writes = 1;
      }
      return res;
    });
    recordRotationOperationTelemetry({
      latencyMs: performance.now() - startedAtMs,
      dbReads: (params.dbReads ?? 0) + txReads,
      dbWrites: writes,
      result,
    });
    return { result, verificationSource: 'server_firestore' };
  }

  return withServerUserLock(userId, async () => {
    const existing = memoryRotationStates.get(userId);
    const current = existing
      ? sanitizeRotationState(existing, userId, todayStr)
      : createInitialRotationState(userId, todayStr);
    const result = mutate(current);
    const wrote = result.changed || !existing ? 1 : 0;
    if (wrote) {
      memoryRotationStates.set(userId, result.state);
    }
    recordRotationOperationTelemetry({
      latencyMs: performance.now() - startedAtMs,
      dbReads: (params.dbReads ?? 0) + 1,
      dbWrites: wrote,
      result,
    });
    return { result, verificationSource: 'server_local_db' as const };
  });
}

export async function syncServerSequentialRotation(params: {
  userId: string;
  todayStr: string;
  timezone: string;
  requestId?: string | null;
  deviceId?: string | null;
  clientState?: unknown;
  healthObjectives?: readonly MinimalHealthScheduleInput[];
  /** Optional injected dataset strictly for deterministic server unit tests. */
  sourcesOverride?: RotationSourceDataset;
}): Promise<{
  result: RotationResolutionResult;
  verificationSource: 'server_firestore' | 'server_local_db' | 'client_local';
  syncedAt: string;
}> {
  const nowIso = new Date().toISOString();
  clearRotationSourceSnapshotCache(params.userId);
  const loaded = params.sourcesOverride
    ? {
        dataset: { ...params.sourcesOverride, userId: params.userId },
        verificationSource: 'server_local_db' as const,
        dbReads: 0,
      }
    : await loadAuthoritativeServerSources({
        userId: params.userId,
        todayStr: params.todayStr,
        timezone: params.timezone,
        nowIso,
        healthObjectives: params.healthObjectives,
        bypassCache: true,
      });

  const clientSanitized = params.clientState
    ? sanitizeRotationState(params.clientState, params.userId, params.todayStr, nowIso)
    : null;

  const { result, verificationSource } = await runAtomicRotationMutation({
    userId: params.userId,
    todayStr: params.todayStr,
    dbReads: loaded.dbReads,
    mutate: (current) => {
      // Strip unverified client completion tombstones before merging into server state
      const verifiedClient = clientSanitized
        ? (() => {
            const verifiedMap: Record<string, string> = {};
            for (const [key, ts] of Object.entries(
              clientSanitized.completedOccurrences
            )) {
              if (
                current.completedOccurrences[key] ||
                isVerifiedCompletedInSources(key, loaded.dataset)
              ) {
                verifiedMap[key] = ts;
              }
            }
            return { ...clientSanitized, completedOccurrences: verifiedMap };
          })()
        : null;
      const merged = verifiedClient
        ? mergeRotationStatesMonotonic(current, verifiedClient)
        : current;
      return resolveSequentialRotation({
        currentState: merged,
        sources: loaded.dataset,
        requestId: params.requestId,
        deviceId: params.deviceId,
      });
    },
  });

  const effectiveSource =
    result.activeMission?.category === 'health'
      ? ('client_local' as const)
      : verificationSource === 'server_firestore'
        ? ('server_firestore' as const)
        : loaded.verificationSource;

  return {
    result,
    verificationSource: effectiveSource,
    syncedAt: nowIso,
  };
}

export async function releaseServerRotationLock(params: {
  userId: string;
  todayStr: string;
  timezone: string;
  action: 'skip' | 'cancel' | 'reschedule';
  targetDate?: string;
  requestId?: string | null;
  deviceId?: string | null;
  healthObjectives?: readonly MinimalHealthScheduleInput[];
  sourcesOverride?: RotationSourceDataset;
}): Promise<{
  result: RotationResolutionResult;
  verificationSource: 'server_firestore' | 'server_local_db' | 'client_local';
  syncedAt: string;
}> {
  const nowIso = new Date().toISOString();
  clearRotationSourceSnapshotCache(params.userId);
  const loaded = params.sourcesOverride
    ? {
        dataset: { ...params.sourcesOverride, userId: params.userId },
        verificationSource: 'server_local_db' as const,
        dbReads: 0,
      }
    : await loadAuthoritativeServerSources({
        userId: params.userId,
        todayStr: params.todayStr,
        timezone: params.timezone,
        nowIso,
        healthObjectives: params.healthObjectives,
        bypassCache: true,
      });

  const { result, verificationSource } = await runAtomicRotationMutation({
    userId: params.userId,
    todayStr: params.todayStr,
    dbReads: loaded.dbReads,
    mutate: (current) =>
      releaseActiveRotationLock({
        currentState: current,
        sources: loaded.dataset,
        action: params.action,
        targetDate: params.targetDate,
        requestId: params.requestId,
        deviceId: params.deviceId,
      }),
  });

  return {
    result,
    verificationSource:
      verificationSource === 'server_firestore' ? 'server_firestore' : loaded.verificationSource,
    syncedAt: nowIso,
  };
}

export async function overrideServerRotationMission(params: {
  userId: string;
  todayStr: string;
  timezone: string;
  sourceModule: RotationOsId;
  sourceRecordId: string;
  occurrenceKey?: string;
  allowReplaceActiveLock?: boolean;
  requestId?: string | null;
  deviceId?: string | null;
  healthObjectives?: readonly MinimalHealthScheduleInput[];
  sourcesOverride?: RotationSourceDataset;
}): Promise<{
  result: RotationResolutionResult;
  verificationSource: 'server_firestore' | 'server_local_db' | 'client_local';
  syncedAt: string;
}> {
  const nowIso = new Date().toISOString();
  clearRotationSourceSnapshotCache(params.userId);
  const loaded = params.sourcesOverride
    ? {
        dataset: { ...params.sourcesOverride, userId: params.userId },
        verificationSource: 'server_local_db' as const,
        dbReads: 0,
      }
    : await loadAuthoritativeServerSources({
        userId: params.userId,
        todayStr: params.todayStr,
        timezone: params.timezone,
        nowIso,
        healthObjectives: params.healthObjectives,
        bypassCache: true,
      });

  const { result, verificationSource } = await runAtomicRotationMutation({
    userId: params.userId,
    todayStr: params.todayStr,
    dbReads: loaded.dbReads,
    mutate: (current) =>
      selectManualRotationOverride({
        currentState: current,
        sources: loaded.dataset,
        sourceModule: params.sourceModule,
        sourceRecordId: params.sourceRecordId,
        occurrenceKey: params.occurrenceKey,
        allowReplaceActiveLock: params.allowReplaceActiveLock,
        requestId: params.requestId,
        deviceId: params.deviceId,
      }),
  });

  return {
    result,
    verificationSource:
      verificationSource === 'server_firestore' ? 'server_firestore' : loaded.verificationSource,
    syncedAt: nowIso,
  };
}

export async function completeServerSequentialRotationOccurrence(params: {
  userId: string;
  canonicalKey: string;
  todayStr: string;
  timezone: string;
  requestId?: string | null;
  clientState?: unknown;
  healthObjectives?: readonly MinimalHealthScheduleInput[];
  sourcesOverride?: RotationSourceDataset;
}): Promise<{
  result: RotationResolutionResult;
  verificationSource: 'server_firestore' | 'server_local_db' | 'client_local';
  syncedAt: string;
}> {
  const nowIso = new Date().toISOString();
  clearRotationSourceSnapshotCache(params.userId);
  const loaded = params.sourcesOverride
    ? {
        dataset: { ...params.sourcesOverride, userId: params.userId },
        verificationSource: 'server_local_db' as const,
        dbReads: 0,
      }
    : await loadAuthoritativeServerSources({
        userId: params.userId,
        todayStr: params.todayStr,
        timezone: params.timezone,
        nowIso,
        healthObjectives: params.healthObjectives,
        bypassCache: true,
      });

  const clientSanitized = params.clientState
    ? sanitizeRotationState(params.clientState, params.userId, params.todayStr, nowIso)
    : null;

  const { result, verificationSource } = await runAtomicRotationMutation({
    userId: params.userId,
    todayStr: params.todayStr,
    dbReads: loaded.dbReads,
    mutate: (current) => {
      // Do not let an unverified client tombstone bypass server-side verification
      // of the target occurrence during explicit /complete requests.
      const filteredClient = clientSanitized
        ? (() => {
            if (current.completedOccurrences[params.canonicalKey]) return clientSanitized;
            const copy = { ...clientSanitized.completedOccurrences };
            delete copy[params.canonicalKey];
            return { ...clientSanitized, completedOccurrences: copy };
          })()
        : null;
      const merged = filteredClient
        ? mergeRotationStatesMonotonic(current, filteredClient)
        : current;
      // Verify completion strictly against authoritative source OS data!
      return completeRotationOccurrenceAndAdvance({
        currentState: merged,
        canonicalKey: params.canonicalKey,
        sources: loaded.dataset,
        requestId: params.requestId,
        sourceConfirmedCompleted: false,
      });
    },
  });

  return {
    result,
    verificationSource:
      verificationSource === 'server_firestore' ? 'server_firestore' : loaded.verificationSource,
    syncedAt: nowIso,
  };
}

export async function reopenServerRotationOccurrence(params: {
  userId: string;
  canonicalKey: string;
  todayStr: string;
  timezone: string;
  requestId?: string | null;
  healthObjectives?: readonly MinimalHealthScheduleInput[];
  sourcesOverride?: RotationSourceDataset;
}): Promise<{
  result: RotationResolutionResult;
  verificationSource: 'server_firestore' | 'server_local_db' | 'client_local';
  syncedAt: string;
}> {
  const nowIso = new Date().toISOString();
  clearRotationSourceSnapshotCache(params.userId);
  const loaded = params.sourcesOverride
    ? {
        dataset: { ...params.sourcesOverride, userId: params.userId },
        verificationSource: 'server_local_db' as const,
        dbReads: 0,
      }
    : await loadAuthoritativeServerSources({
        userId: params.userId,
        todayStr: params.todayStr,
        timezone: params.timezone,
        nowIso,
        healthObjectives: params.healthObjectives,
        bypassCache: true,
      });

  const { result, verificationSource } = await runAtomicRotationMutation({
    userId: params.userId,
    todayStr: params.todayStr,
    dbReads: loaded.dbReads,
    mutate: (current) =>
      reopenRotationOccurrence({
        currentState: current,
        canonicalKey: params.canonicalKey,
        sources: loaded.dataset,
        requestId: params.requestId,
        sourceConfirmedReopened: false,
      }),
  });

  return {
    result,
    verificationSource:
      verificationSource === 'server_firestore' ? 'server_firestore' : loaded.verificationSource,
    syncedAt: nowIso,
  };
}
