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
  mergeRotationStatesMonotonic,
  releaseActiveRotationLock,
  resolveSequentialRotation,
  sanitizeRotationState,
  selectManualRotationOverride,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.js';
import { dbService } from './db.js';
import { getAdminFirestore, hasServiceAccountCredentials } from './firebaseAdmin.js';
import { isDurableFirebaseUserId } from './gamificationFirestoreStore.js';

const ROTATION_DOC_ID = 'daily_mission_rotation';
const memoryRotationStates = new Map<string, SequentialRotationState>();
const serverUserLocks = new Map<string, Promise<unknown>>();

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
}): Promise<{
  dataset: RotationSourceDataset;
  verificationSource: 'server_firestore' | 'server_local_db';
}> {
  const { userId, todayStr, timezone, nowIso } = params;
  const healthObjectives = normalizeMinimalHealthInputs(userId, params.healthObjectives);

  if (isDurableFirebaseUserId(userId) && hasServiceAccountCredentials()) {
    const adminDb = getAdminFirestore();
    const userRef = adminDb.collection('users').doc(userId);
    const [subjSnap, topicSnap, planTaskSnap, revSnap, habitSnap] = await Promise.all([
      userRef.collection('study_subjects').get(),
      userRef.collection('study_topics').get(),
      userRef.collection('study_plan_tasks').get(),
      userRef.collection('study_revisions').get(),
      userRef.collection('habits').get(),
    ]);

    return {
      verificationSource: 'server_firestore',
      dataset: {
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
      },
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
  mutate: (current: SequentialRotationState) => RotationResolutionResult;
}): Promise<{
  result: RotationResolutionResult;
  verificationSource: 'server_firestore' | 'server_local_db';
}> {
  const { userId, todayStr, mutate } = params;

  if (isDurableFirebaseUserId(userId) && hasServiceAccountCredentials()) {
    const adminDb = getAdminFirestore();
    const ref = adminDb
      .collection('users')
      .doc(userId)
      .collection('settings')
      .doc(ROTATION_DOC_ID);
    const result = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const current = snap.exists
        ? sanitizeRotationState(snap.data(), userId, todayStr)
        : createInitialRotationState(userId, todayStr);
      const res = mutate(current);
      if (res.changed || !snap.exists) {
        tx.set(ref, res.state);
      }
      return res;
    });
    return { result, verificationSource: 'server_firestore' };
  }

  return withServerUserLock(userId, async () => {
    const existing = memoryRotationStates.get(userId);
    const current = existing
      ? sanitizeRotationState(existing, userId, todayStr)
      : createInitialRotationState(userId, todayStr);
    const result = mutate(current);
    memoryRotationStates.set(userId, result.state);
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
  verificationSource: 'server_firestore' | 'server_local_db';
  syncedAt: string;
}> {
  const nowIso = new Date().toISOString();
  const loaded = params.sourcesOverride
    ? {
        dataset: { ...params.sourcesOverride, userId: params.userId },
        verificationSource: 'server_local_db' as const,
      }
    : await loadAuthoritativeServerSources({
        userId: params.userId,
        todayStr: params.todayStr,
        timezone: params.timezone,
        nowIso,
        healthObjectives: params.healthObjectives,
      });

  const clientSanitized = params.clientState
    ? sanitizeRotationState(params.clientState, params.userId, params.todayStr, nowIso)
    : null;

  const { result, verificationSource } = await runAtomicRotationMutation({
    userId: params.userId,
    todayStr: params.todayStr,
    mutate: (current) => {
      const merged = clientSanitized
        ? mergeRotationStatesMonotonic(current, clientSanitized)
        : current;
      return resolveSequentialRotation({
        currentState: merged,
        sources: loaded.dataset,
        requestId: params.requestId,
        deviceId: params.deviceId,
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
  verificationSource: 'server_firestore' | 'server_local_db';
  syncedAt: string;
}> {
  const nowIso = new Date().toISOString();
  const loaded = params.sourcesOverride
    ? {
        dataset: { ...params.sourcesOverride, userId: params.userId },
        verificationSource: 'server_local_db' as const,
      }
    : await loadAuthoritativeServerSources({
        userId: params.userId,
        todayStr: params.todayStr,
        timezone: params.timezone,
        nowIso,
        healthObjectives: params.healthObjectives,
      });

  const { result, verificationSource } = await runAtomicRotationMutation({
    userId: params.userId,
    todayStr: params.todayStr,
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
  verificationSource: 'server_firestore' | 'server_local_db';
  syncedAt: string;
}> {
  const nowIso = new Date().toISOString();
  const loaded = params.sourcesOverride
    ? {
        dataset: { ...params.sourcesOverride, userId: params.userId },
        verificationSource: 'server_local_db' as const,
      }
    : await loadAuthoritativeServerSources({
        userId: params.userId,
        todayStr: params.todayStr,
        timezone: params.timezone,
        nowIso,
        healthObjectives: params.healthObjectives,
      });

  const { result, verificationSource } = await runAtomicRotationMutation({
    userId: params.userId,
    todayStr: params.todayStr,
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
  verificationSource: 'server_firestore' | 'server_local_db';
  syncedAt: string;
}> {
  const nowIso = new Date().toISOString();
  const loaded = params.sourcesOverride
    ? {
        dataset: { ...params.sourcesOverride, userId: params.userId },
        verificationSource: 'server_local_db' as const,
      }
    : await loadAuthoritativeServerSources({
        userId: params.userId,
        todayStr: params.todayStr,
        timezone: params.timezone,
        nowIso,
        healthObjectives: params.healthObjectives,
      });

  const clientSanitized = params.clientState
    ? sanitizeRotationState(params.clientState, params.userId, params.todayStr, nowIso)
    : null;

  const { result, verificationSource } = await runAtomicRotationMutation({
    userId: params.userId,
    todayStr: params.todayStr,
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
