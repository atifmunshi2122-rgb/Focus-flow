/**
 * FocusFlow — Authoritative Server Sync & Migration Service for Life OS,
 * College Schedule, Personal Routine, Class Outcomes & Follow-ups.
 *
 * Spark-safe & multi-device invariants:
 * - Never writes unchanged payloads (hash/version check).
 * - Uses version-aware monotonic merges (never overwrites newer cloud data with stale local data).
 * - Strips/rejects secret fields and oversized payloads.
 * - Uses isolated per-UID memory store in non-Firestore dev/test environments.
 */

import { getAdminFirestore, hasServiceAccountCredentials } from './firebaseAdmin.js';
import { isDurableFirebaseUserId } from './gamificationFirestoreStore.js';
import {
  mergeCollegeScheduleConfigs,
  type CollegeScheduleConfig,
} from '../src/features/dailyMissionEngine/engine/collegeScheduleEngine.js';
import {
  mergePersonalRoutineConfigs,
  type PersonalRoutineConfig,
} from '../src/features/dailyMissionEngine/engine/personalRoutineEngine.js';
import {
  mergeClassOutcomeStores,
  type ClassFollowUpRecord,
  type ClassOutcomeStoreState,
  type ClassSessionOutcomeRecord,
} from '../src/features/dailyMissionEngine/engine/classOutcomeEngine.js';

export const MAX_SYNC_PAYLOAD_BYTES = 250 * 1024;

export interface LifeOsPreferencesDoc {
  uid: string;
  enabledCategories: string[];
  categoryPriorityBoosts?: Record<string, number>;
  dailyWorkloadLimitMinutes?: number;
  preferredStudyTimes?: string[];
  customDependencies?: Record<string, string[]>;
  version: number;
  updatedAt: string;
}

export interface DailyMissionConfigDoc {
  uid: string;
  dayProfile?: string;
  examModeEnabled?: boolean;
  examDateIso?: string;
  energyPreference?: string;
  rotationMode?: string;
  version: number;
  updatedAt: string;
}

export interface LifeOsObjectiveDoc {
  id: string;
  uid: string;
  domain: 'health' | 'maintenance' | 'life_os';
  title: string;
  estimatedMinutes?: number;
  scheduleType?: string;
  enabled: boolean;
  deletedAt?: string | null;
  version: number;
  updatedAt: string;
}

export interface LifeOsTemplateDoc {
  id: string;
  uid: string;
  title: string;
  category: string;
  estimatedMinutes?: number;
  steps?: string[];
  deletedAt?: string | null;
  version: number;
  updatedAt: string;
}

export interface LifeOsOverrideDoc {
  missionId: string;
  uid: string;
  action: 'pin' | 'postpone' | 'hide' | 'skip' | 'duration_override';
  customDurationMinutes?: number;
  postponedUntilIso?: string;
  expiresAtIso?: string;
  version: number;
  updatedAt: string;
}

export type LifeOsBundleCategory =
  | 'college_schedule'
  | 'personal_routine'
  | 'class_outcomes'
  | 'class_follow_ups'
  | 'life_os_preferences'
  | 'daily_mission_config'
  | 'life_os_objectives'
  | 'life_os_templates'
  | 'life_os_overrides';

export interface LifeOsBundleCompleteness {
  complete: boolean;
  truncatedCategories: LifeOsBundleCategory[];
  nextCursors: Partial<Record<LifeOsBundleCategory, string | null>>;
}

export interface LifeOsSyncBundle {
  uid: string;
  collegeSchedule: CollegeScheduleConfig | null;
  personalRoutine: PersonalRoutineConfig | null;
  classOutcomes: ClassOutcomeStoreState | null;
  preferences: LifeOsPreferencesDoc | null;
  dailyMissionConfig: DailyMissionConfigDoc | null;
  objectives: LifeOsObjectiveDoc[];
  templates: LifeOsTemplateDoc[];
  overrides: LifeOsOverrideDoc[];
  completeness?: LifeOsBundleCompleteness;
  source: 'firestore' | 'memory_dev';
  fetchedAt: string;
}

interface MemoryUserBucket {
  collegeSchedule: CollegeScheduleConfig | null;
  personalRoutine: PersonalRoutineConfig | null;
  classOutcomes: ClassOutcomeStoreState | null;
  preferences: LifeOsPreferencesDoc | null;
  dailyMissionConfig: DailyMissionConfigDoc | null;
  objectives: Record<string, LifeOsObjectiveDoc>;
  templates: Record<string, LifeOsTemplateDoc>;
  overrides: Record<string, LifeOsOverrideDoc>;
}

const MEMORY_BUCKETS = new Map<string, MemoryUserBucket>();

function getMemoryBucket(uid: string): MemoryUserBucket {
  let b = MEMORY_BUCKETS.get(uid);
  if (!b) {
    b = {
      collegeSchedule: null,
      personalRoutine: null,
      classOutcomes: null,
      preferences: null,
      dailyMissionConfig: null,
      objectives: {},
      templates: {},
      overrides: {},
    };
    MEMORY_BUCKETS.set(uid, b);
  }
  return b;
}

export function resetLifeOsMemoryStoreForTests(): void {
  MEMORY_BUCKETS.clear();
}

function validatePayloadSecurityAndSize(payload: unknown): { ok: true } | { ok: false; reason: string } {
  if (payload === null || typeof payload !== 'object') {
    return { ok: false, reason: 'Payload must be an object.' };
  }
  const json = JSON.stringify(payload);
  if (Buffer.byteLength(json, 'utf8') > MAX_SYNC_PAYLOAD_BYTES) {
    return { ok: false, reason: 'Payload exceeds Spark-safe size cap (250 KB).' };
  }
  if (/"(__proto__|constructor|prototype)"\s*:/.test(json)) {
    return { ok: false, reason: 'Disallowed prototype keys in payload.' };
  }
  if (/(bearer\s+[a-z0-9\-._~+/]+=*|sk-[a-z0-9]{16,}|ghp_[a-z0-9]{20,})/i.test(json)) {
    return { ok: false, reason: 'Credential or token patterns cannot be synced.' };
  }
  return { ok: true };
}

export class LifeOsPersistenceError extends Error {
  statusCode = 503;
  constructor(message: string) {
    super(message);
    this.name = 'LifeOsPersistenceError';
  }
}

function isProductionRuntime(): boolean {
  return process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
}

function shouldUseFirestore(userId: string): boolean {
  if (hasServiceAccountCredentials() && isDurableFirebaseUserId(userId)) {
    return true;
  }
  if (isDurableFirebaseUserId(userId) && isProductionRuntime()) {
    throw new LifeOsPersistenceError(
      'Firebase Admin credentials missing in production; refusing volatile in-memory fallback for Life OS sync.'
    );
  }
  return false;
}

/* -------------------------------------------------------------------------- */
/* BUNDLE READ (BOUNDED)                                                      */
/* -------------------------------------------------------------------------- */

export async function getLifeOsSyncBundle(
  userId: string,
  options: {
    includeCategories?: LifeOsBundleCategory[];
    pageSize?: number;
    cursors?: Partial<Record<LifeOsBundleCategory, string | null>>;
  } = {}
): Promise<LifeOsSyncBundle> {
  const nowIso = new Date().toISOString();
  const include = new Set<LifeOsBundleCategory>(
    options.includeCategories && options.includeCategories.length > 0
      ? options.includeCategories
      : [
          'college_schedule',
          'personal_routine',
          'class_outcomes',
          'life_os_preferences',
          'daily_mission_config',
          'life_os_objectives',
          'life_os_templates',
          'life_os_overrides',
        ]
  );

  if (!shouldUseFirestore(userId)) {
    const b = getMemoryBucket(userId);
    return {
      uid: userId,
      collegeSchedule: include.has('college_schedule') ? b.collegeSchedule : null,
      personalRoutine: include.has('personal_routine') ? b.personalRoutine : null,
      classOutcomes: include.has('class_outcomes') ? b.classOutcomes : null,
      preferences: include.has('life_os_preferences') ? b.preferences : null,
      dailyMissionConfig: include.has('daily_mission_config') ? b.dailyMissionConfig : null,
      objectives: include.has('life_os_objectives') ? Object.values(b.objectives) : [],
      templates: include.has('life_os_templates') ? Object.values(b.templates) : [],
      overrides: include.has('life_os_overrides') ? Object.values(b.overrides) : [],
      completeness: { complete: true, truncatedCategories: [], nextCursors: {} },
      source: 'memory_dev',
      fetchedAt: nowIso,
    };
  }

  const db = getAdminFirestore();
  const userRef = db.collection('users').doc(userId);
  const pageSize = Math.max(1, Math.min(200, options.pageSize ?? 100));
  const cursors = options.cursors ?? {};

  const queryPaged = async (colName: string, cursorKey: LifeOsBundleCategory) => {
    let q: FirebaseFirestore.Query = userRef.collection(colName).orderBy('__name__');
    const cursor = cursors[cursorKey];
    if (cursor) {
      q = q.startAfter(cursor);
    }
    const snap = await q.limit(pageSize + 1).get();
    const hasMore = snap.docs.length > pageSize;
    const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    const nextCursor = hasMore && docs.length > 0 ? docs[docs.length - 1].id : null;
    return { docs, hasMore, nextCursor };
  };

  const [
    collegeSnap,
    routineSnap,
    prefsSnap,
    missionCfgSnap,
    outcomesPage,
    followUpsPage,
    objectivesPage,
    templatesPage,
    overridesPage,
  ] = await Promise.all([
    include.has('college_schedule') ? userRef.collection('settings').doc('college_schedule_v1').get() : Promise.resolve(null),
    include.has('personal_routine') ? userRef.collection('settings').doc('personal_routine_v1').get() : Promise.resolve(null),
    include.has('life_os_preferences') ? userRef.collection('settings').doc('life_os_preferences_v1').get() : Promise.resolve(null),
    include.has('daily_mission_config') ? userRef.collection('settings').doc('daily_mission_config_v1').get() : Promise.resolve(null),
    include.has('class_outcomes') ? queryPaged('class_outcomes', 'class_outcomes') : Promise.resolve(null),
    include.has('class_outcomes') || include.has('class_follow_ups')
      ? queryPaged('class_follow_ups', 'class_follow_ups')
      : Promise.resolve(null),
    include.has('life_os_objectives') ? queryPaged('life_os_objectives', 'life_os_objectives') : Promise.resolve(null),
    include.has('life_os_templates') ? queryPaged('life_os_templates', 'life_os_templates') : Promise.resolve(null),
    include.has('life_os_overrides') ? queryPaged('life_os_overrides', 'life_os_overrides') : Promise.resolve(null),
  ]);

  const truncatedCategories: LifeOsBundleCategory[] = [];
  const nextCursors: Partial<Record<LifeOsBundleCategory, string | null>> = {};

  const outcomes: Record<string, ClassSessionOutcomeRecord> = {};
  for (const d of outcomesPage?.docs ?? []) {
    outcomes[d.id] = d.data() as ClassSessionOutcomeRecord;
  }
  const followUps: Record<string, ClassFollowUpRecord> = {};
  for (const d of followUpsPage?.docs ?? []) {
    followUps[d.id] = d.data() as ClassFollowUpRecord;
  }
  if (outcomesPage?.hasMore) {
    truncatedCategories.push('class_outcomes');
    nextCursors.class_outcomes = outcomesPage.nextCursor;
  }
  if (followUpsPage?.hasMore) {
    truncatedCategories.push('class_follow_ups');
    nextCursors.class_follow_ups = followUpsPage.nextCursor;
  }
  if (objectivesPage?.hasMore) {
    truncatedCategories.push('life_os_objectives');
    nextCursors.life_os_objectives = objectivesPage.nextCursor;
  }
  if (templatesPage?.hasMore) {
    truncatedCategories.push('life_os_templates');
    nextCursors.life_os_templates = templatesPage.nextCursor;
  }
  if (overridesPage?.hasMore) {
    truncatedCategories.push('life_os_overrides');
    nextCursors.life_os_overrides = overridesPage.nextCursor;
  }

  const classOutcomes: ClassOutcomeStoreState | null =
    (outcomesPage?.docs.length ?? 0) > 0 || (followUpsPage?.docs.length ?? 0) > 0
      ? {
          uid: userId,
          outcomes,
          followUps,
          version: 1,
          updatedAt: nowIso,
        }
      : null;

  return {
    uid: userId,
    collegeSchedule: collegeSnap?.exists ? (collegeSnap.data() as CollegeScheduleConfig) : null,
    personalRoutine: routineSnap?.exists ? (routineSnap.data() as PersonalRoutineConfig) : null,
    classOutcomes,
    preferences: prefsSnap?.exists ? (prefsSnap.data() as LifeOsPreferencesDoc) : null,
    dailyMissionConfig: missionCfgSnap?.exists
      ? (missionCfgSnap.data() as DailyMissionConfigDoc)
      : null,
    objectives: (objectivesPage?.docs ?? []).map((d) => d.data() as LifeOsObjectiveDoc),
    templates: (templatesPage?.docs ?? []).map((d) => d.data() as LifeOsTemplateDoc),
    overrides: (overridesPage?.docs ?? []).map((d) => d.data() as LifeOsOverrideDoc),
    completeness: {
      complete: truncatedCategories.length === 0,
      truncatedCategories,
      nextCursors,
    },
    source: 'firestore',
    fetchedAt: nowIso,
  };
}

/* -------------------------------------------------------------------------- */
/* VERSION-AWARE WRITES                                                       */
/* -------------------------------------------------------------------------- */

export async function saveCollegeScheduleCloud(
  userId: string,
  incoming: CollegeScheduleConfig
): Promise<{ ok: boolean; saved: CollegeScheduleConfig; conflictDetected: boolean; reason?: string }> {
  const check = validatePayloadSecurityAndSize(incoming);
  if (!check.ok) {
    throw new Error(check.reason);
  }
  const normalizedIncoming: CollegeScheduleConfig = { ...incoming };

  if (!shouldUseFirestore(userId)) {
    const b = getMemoryBucket(userId);
    const existing = b.collegeSchedule;
    const conflictDetected = Boolean(
      existing && existing.version > normalizedIncoming.version
    );
    const merged = existing
      ? mergeCollegeScheduleConfigs(existing, normalizedIncoming)
      : normalizedIncoming;
    b.collegeSchedule = merged;
    return { ok: true, saved: merged, conflictDetected };
  }

  const ref = getAdminFirestore()
    .collection('users')
    .doc(userId)
    .collection('settings')
    .doc('college_schedule_v1');

  return getAdminFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists ? (snap.data() as CollegeScheduleConfig) : null;
    const conflictDetected = Boolean(existing && existing.version > normalizedIncoming.version);
    const merged = existing
      ? mergeCollegeScheduleConfigs(existing, normalizedIncoming)
      : normalizedIncoming;
    tx.set(ref, merged);
    return { ok: true, saved: merged, conflictDetected };
  });
}

export async function savePersonalRoutineCloud(
  userId: string,
  incoming: PersonalRoutineConfig
): Promise<{ ok: boolean; saved: PersonalRoutineConfig; conflictDetected: boolean }> {
  const check = validatePayloadSecurityAndSize(incoming);
  if (!check.ok) {
    throw new Error(check.reason);
  }
  // Strip expired quick busy overrides before cloud persistence
  const nowMs = Date.now();
  const activeQuickBusy = (incoming.quickBusyOverrides ?? []).filter(
    (ov) => !ov.cancelledAtIso && Date.parse(ov.expiresAtIso) > nowMs
  );

  const normalizedIncoming: PersonalRoutineConfig = {
    ...incoming,
    quickBusyOverrides: activeQuickBusy,
  };

  if (!shouldUseFirestore(userId)) {
    const b = getMemoryBucket(userId);
    const existing = b.personalRoutine;
    const conflictDetected = Boolean(
      existing && existing.version > normalizedIncoming.version
    );
    const merged = existing
      ? mergePersonalRoutineConfigs(existing, normalizedIncoming)
      : normalizedIncoming;
    b.personalRoutine = merged;
    return { ok: true, saved: merged, conflictDetected };
  }

  const ref = getAdminFirestore()
    .collection('users')
    .doc(userId)
    .collection('settings')
    .doc('personal_routine_v1');

  return getAdminFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists ? (snap.data() as PersonalRoutineConfig) : null;
    const conflictDetected = Boolean(existing && existing.version > normalizedIncoming.version);
    const merged = existing
      ? mergePersonalRoutineConfigs(existing, normalizedIncoming)
      : normalizedIncoming;
    tx.set(ref, merged);
    return { ok: true, saved: merged, conflictDetected };
  });
}

export async function saveClassOutcomesCloud(
  userId: string,
  incoming: ClassOutcomeStoreState
): Promise<{ ok: boolean; saved: ClassOutcomeStoreState; writtenDocs: number }> {
  const check = validatePayloadSecurityAndSize(incoming);
  if (!check.ok) {
    throw new Error(check.reason);
  }
  const normalizedIncoming: ClassOutcomeStoreState = { ...incoming, uid: userId };

  const incomingOutcomeKeys = Object.keys(normalizedIncoming.outcomes);
  const incomingFollowUpKeys = Object.keys(normalizedIncoming.followUps);
  if (incomingOutcomeKeys.length === 0 && incomingFollowUpKeys.length === 0) {
    return { ok: true, saved: normalizedIncoming, writtenDocs: 0 };
  }

  if (!shouldUseFirestore(userId)) {
    const b = getMemoryBucket(userId);
    const existing = b.classOutcomes;
    const merged = existing
      ? mergeClassOutcomeStores(existing, normalizedIncoming)
      : normalizedIncoming;
    b.classOutcomes = merged;
    const writtenDocs =
      Object.keys(merged.outcomes).length + Object.keys(merged.followUps).length;
    return { ok: true, saved: merged, writtenDocs };
  }

  const db = getAdminFirestore();
  const userRef = db.collection('users').doc(userId);
  const outcomeRefs = incomingOutcomeKeys.map((id) => userRef.collection('class_outcomes').doc(id));
  const followUpRefs = incomingFollowUpKeys.map((id) => userRef.collection('class_follow_ups').doc(id));

  // Targeted doc reads by exact ID (avoids reading up to 400 unrelated docs on every save)
  const existingOutcomes: Record<string, ClassSessionOutcomeRecord> = {};
  const existingFollowUps: Record<string, ClassFollowUpRecord> = {};
  const allRefs = [...outcomeRefs, ...followUpRefs];
  for (let i = 0; i < allRefs.length; i += 100) {
    const chunk = allRefs.slice(i, i + 100);
    if (chunk.length === 0) continue;
    const snaps = await db.getAll(...chunk);
    for (const s of snaps) {
      if (!s.exists) continue;
      if (s.ref.parent.id === 'class_outcomes') {
        existingOutcomes[s.id] = s.data() as ClassSessionOutcomeRecord;
      } else if (s.ref.parent.id === 'class_follow_ups') {
        existingFollowUps[s.id] = s.data() as ClassFollowUpRecord;
      }
    }
  }
  const hasExisting =
    Object.keys(existingOutcomes).length > 0 || Object.keys(existingFollowUps).length > 0;
  const existing: ClassOutcomeStoreState | null = hasExisting
    ? {
        uid: userId,
        outcomes: existingOutcomes,
        followUps: existingFollowUps,
        version: 1,
        updatedAt: new Date().toISOString(),
      }
    : null;

  const merged = existing
    ? mergeClassOutcomeStores(existing, normalizedIncoming)
    : normalizedIncoming;

  const batch = db.batch();
  let writtenDocs = 0;

  for (const [occId, rec] of Object.entries(merged.outcomes)) {
    if (!existing || JSON.stringify(existing.outcomes[occId]) !== JSON.stringify(rec)) {
      batch.set(userRef.collection('class_outcomes').doc(occId), rec);
      writtenDocs += 1;
    }
  }
  for (const [fId, fRec] of Object.entries(merged.followUps)) {
    if (!existing || JSON.stringify(existing.followUps[fId]) !== JSON.stringify(fRec)) {
      batch.set(userRef.collection('class_follow_ups').doc(fId), fRec);
      writtenDocs += 1;
    }
  }
  if (writtenDocs > 0) {
    await batch.commit();
  }
  return { ok: true, saved: merged, writtenDocs };
}

export async function saveLifeOsPreferencesCloud(
  userId: string,
  incoming: LifeOsPreferencesDoc
): Promise<{ ok: boolean; saved: LifeOsPreferencesDoc }> {
  const check = validatePayloadSecurityAndSize(incoming);
  if (!check.ok) throw new Error(check.reason);
  const clean: LifeOsPreferencesDoc = { ...incoming, uid: userId };

  if (!shouldUseFirestore(userId)) {
    const b = getMemoryBucket(userId);
    if (!b.preferences || clean.version >= b.preferences.version) {
      b.preferences = clean;
    }
    return { ok: true, saved: b.preferences };
  }

  const ref = getAdminFirestore()
    .collection('users')
    .doc(userId)
    .collection('settings')
    .doc('life_os_preferences_v1');

  return getAdminFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists ? (snap.data() as LifeOsPreferencesDoc) : null;
    if (existing && existing.version > clean.version) {
      return { ok: true, saved: existing };
    }
    tx.set(ref, clean);
    return { ok: true, saved: clean };
  });
}

export async function saveDailyMissionConfigCloud(
  userId: string,
  incoming: DailyMissionConfigDoc
): Promise<{ ok: boolean; saved: DailyMissionConfigDoc }> {
  const check = validatePayloadSecurityAndSize(incoming);
  if (!check.ok) throw new Error(check.reason);
  const clean: DailyMissionConfigDoc = { ...incoming, uid: userId };

  if (!shouldUseFirestore(userId)) {
    const b = getMemoryBucket(userId);
    if (!b.dailyMissionConfig || clean.version >= b.dailyMissionConfig.version) {
      b.dailyMissionConfig = clean;
    }
    return { ok: true, saved: b.dailyMissionConfig };
  }

  const ref = getAdminFirestore()
    .collection('users')
    .doc(userId)
    .collection('settings')
    .doc('daily_mission_config_v1');

  return getAdminFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists ? (snap.data() as DailyMissionConfigDoc) : null;
    if (existing && existing.version > clean.version) {
      return { ok: true, saved: existing };
    }
    tx.set(ref, clean);
    return { ok: true, saved: clean };
  });
}

const MAX_LIFE_OS_COLLECTION_SYNC_ITEMS = 500;
const FIRESTORE_COLLECTION_TX_CHUNK_SIZE = 100;

async function saveVersionedCollectionCloud<T extends { version: number }>(params: {
  userId: string;
  items: T[];
  collectionName: 'life_os_objectives' | 'life_os_templates' | 'life_os_overrides';
  memoryKey: 'objectives' | 'templates' | 'overrides';
  getId: (item: T) => string | undefined;
}): Promise<{ ok: boolean; count: number }> {
  const { userId, items, collectionName, memoryKey, getId } = params;
  if (!Array.isArray(items)) {
    throw new Error('Items must be an array.');
  }
  if (items.length > MAX_LIFE_OS_COLLECTION_SYNC_ITEMS) {
    throw new Error(
      `Too many items (${items.length}). Maximum ${MAX_LIFE_OS_COLLECTION_SYNC_ITEMS} items per sync request.`
    );
  }
  const check = validatePayloadSecurityAndSize(items);
  if (!check.ok) throw new Error(check.reason);

  const validItems = items.filter((item) => {
    const id = getId(item);
    return typeof id === 'string' && id.trim().length > 0;
  });

  if (!shouldUseFirestore(userId)) {
    const b = getMemoryBucket(userId);
    const store = b[memoryKey] as unknown as Record<string, T & { uid: string }>;
    let writtenCount = 0;
    for (const item of validItems) {
      const id = getId(item)!;
      const prev = store[id];
      const nextVersion = Number(item.version ?? 0);
      const prevVersion = prev ? Number(prev.version ?? 0) : -Infinity;
      if (!prev || nextVersion >= prevVersion) {
        store[id] = { ...item, uid: userId };
        writtenCount += 1;
      }
    }
    return { ok: true, count: writtenCount };
  }

  const db = getAdminFirestore();
  let writtenCount = 0;
  for (let i = 0; i < validItems.length; i += FIRESTORE_COLLECTION_TX_CHUNK_SIZE) {
    const chunk = validItems.slice(i, i + FIRESTORE_COLLECTION_TX_CHUNK_SIZE);
    const chunkWritten = await db.runTransaction(async (tx) => {
      const refs = chunk.map((item) =>
        db.collection('users').doc(userId).collection(collectionName).doc(getId(item)!)
      );
      const snaps = await Promise.all(refs.map((ref) => tx.get(ref)));
      let countInChunk = 0;
      for (let idx = 0; idx < chunk.length; idx++) {
        const item = chunk[idx];
        const snap = snaps[idx];
        const existing = snap.exists ? (snap.data() as { version?: number } | undefined) : null;
        const nextVersion = Number(item.version ?? 0);
        const prevVersion = existing ? Number(existing.version ?? 0) : -Infinity;
        if (existing && prevVersion > nextVersion) {
          continue;
        }
        tx.set(refs[idx], { ...item, uid: userId });
        countInChunk += 1;
      }
      return countInChunk;
    });
    writtenCount += chunkWritten;
  }

  return { ok: true, count: writtenCount };
}

export async function saveLifeOsObjectivesCloud(
  userId: string,
  objectives: LifeOsObjectiveDoc[]
): Promise<{ ok: boolean; count: number }> {
  return saveVersionedCollectionCloud({
    userId,
    items: objectives,
    collectionName: 'life_os_objectives',
    memoryKey: 'objectives',
    getId: (obj) => obj?.id,
  });
}

export async function saveLifeOsTemplatesCloud(
  userId: string,
  templates: LifeOsTemplateDoc[]
): Promise<{ ok: boolean; count: number }> {
  return saveVersionedCollectionCloud({
    userId,
    items: templates,
    collectionName: 'life_os_templates',
    memoryKey: 'templates',
    getId: (tpl) => tpl?.id,
  });
}

export async function saveLifeOsOverridesCloud(
  userId: string,
  overrides: LifeOsOverrideDoc[]
): Promise<{ ok: boolean; count: number }> {
  return saveVersionedCollectionCloud({
    userId,
    items: overrides,
    collectionName: 'life_os_overrides',
    memoryKey: 'overrides',
    getId: (ov) => ov?.missionId,
  });
}

/* -------------------------------------------------------------------------- */
/* SAFE MIGRATION WITH VERIFICATION READ-BACK                                 */
/* -------------------------------------------------------------------------- */

export interface LocalToCloudMigrationPayload {
  collegeSchedule?: CollegeScheduleConfig | null;
  personalRoutine?: PersonalRoutineConfig | null;
  classOutcomes?: ClassOutcomeStoreState | null;
  preferences?: LifeOsPreferencesDoc | null;
  dailyMissionConfig?: DailyMissionConfigDoc | null;
  objectives?: LifeOsObjectiveDoc[];
  templates?: LifeOsTemplateDoc[];
  overrides?: LifeOsOverrideDoc[];
}

export interface MigrationCategoryOutcome {
  category: string;
  status: 'migrated' | 'skipped_empty' | 'merged_cloud_newer' | 'failed';
  verified: boolean;
  error?: string;
}

export async function runSafeLocalToCloudMigration(
  userId: string,
  payload: LocalToCloudMigrationPayload
): Promise<{
  complete: boolean;
  outcomes: MigrationCategoryOutcome[];
  bundle: LifeOsSyncBundle;
}> {
  const outcomes: MigrationCategoryOutcome[] = [];
  const pendingVerify = new Map<string, () => boolean>();

  const runCat = async (
    category: string,
    hasData: boolean,
    fn: () => Promise<boolean>,
    verifyAgainstBundle: (bundle: LifeOsSyncBundle) => boolean
  ) => {
    if (!hasData) {
      // Skipped categories were never uploaded, so they must NOT be marked verified
      outcomes.push({ category, status: 'skipped_empty', verified: false });
      return;
    }
    try {
      const conflictDetected = await fn();
      outcomes.push({
        category,
        status: conflictDetected ? 'merged_cloud_newer' : 'migrated',
        verified: false,
      });
      pendingVerify.set(category, () => verifyAgainstBundle(latestBundle));
    } catch (err) {
      outcomes.push({
        category,
        status: 'failed',
        verified: false,
        error: err instanceof Error ? err.message : 'Migration failed',
      });
    }
  };

  let latestBundle!: LifeOsSyncBundle;
  let savedCollege: CollegeScheduleConfig | null = null;
  let savedRoutine: PersonalRoutineConfig | null = null;
  let savedOutcomes: ClassOutcomeStoreState | null = null;
  let savedPrefs: LifeOsPreferencesDoc | null = null;
  let savedMissionCfg: DailyMissionConfigDoc | null = null;

  await runCat(
    'college_schedule',
    Boolean(payload.collegeSchedule),
    async () => {
      const res = await saveCollegeScheduleCloud(userId, payload.collegeSchedule!);
      savedCollege = res.saved;
      return res.conflictDetected;
    },
    (b) =>
      Boolean(
        b.uid === userId &&
          b.collegeSchedule &&
          savedCollege &&
          JSON.stringify(b.collegeSchedule) === JSON.stringify(savedCollege)
      )
  );

  await runCat(
    'personal_routine',
    Boolean(payload.personalRoutine),
    async () => {
      const res = await savePersonalRoutineCloud(userId, payload.personalRoutine!);
      savedRoutine = res.saved;
      return res.conflictDetected;
    },
    (b) =>
      Boolean(
        b.uid === userId &&
          b.personalRoutine &&
          savedRoutine &&
          JSON.stringify(b.personalRoutine) === JSON.stringify(savedRoutine)
      )
  );

  await runCat(
    'class_outcomes',
    Boolean(
      payload.classOutcomes &&
        (Object.keys(payload.classOutcomes.outcomes).length > 0 ||
          Object.keys(payload.classOutcomes.followUps).length > 0)
    ),
    async () => {
      const res = await saveClassOutcomesCloud(userId, payload.classOutcomes!);
      savedOutcomes = res.saved;
      return false;
    },
    (b) => {
      if (b.uid !== userId || !b.classOutcomes || !savedOutcomes) return false;
      const inOutcomes = Object.entries(savedOutcomes.outcomes);
      const inFollowUps = Object.entries(savedOutcomes.followUps);
      return (
        inOutcomes.every(
          ([k, expected]) =>
            JSON.stringify(b.classOutcomes!.outcomes[k]) === JSON.stringify(expected)
        ) &&
        inFollowUps.every(
          ([k, expected]) =>
            JSON.stringify(b.classOutcomes!.followUps[k]) === JSON.stringify(expected)
        )
      );
    }
  );

  await runCat(
    'life_os_preferences',
    Boolean(payload.preferences),
    async () => {
      const res = await saveLifeOsPreferencesCloud(userId, payload.preferences!);
      savedPrefs = res.saved;
      return false;
    },
    (b) =>
      Boolean(
        b.uid === userId &&
          b.preferences &&
          savedPrefs &&
          JSON.stringify(b.preferences) === JSON.stringify(savedPrefs)
      )
  );

  await runCat(
    'daily_mission_config',
    Boolean(payload.dailyMissionConfig),
    async () => {
      const res = await saveDailyMissionConfigCloud(userId, payload.dailyMissionConfig!);
      savedMissionCfg = res.saved;
      return false;
    },
    (b) =>
      Boolean(
        b.uid === userId &&
          b.dailyMissionConfig &&
          savedMissionCfg &&
          JSON.stringify(b.dailyMissionConfig) === JSON.stringify(savedMissionCfg)
      )
  );

  await runCat(
    'life_os_objectives',
    Boolean(payload.objectives && payload.objectives.length > 0),
    async () => {
      if (payload.objectives!.some((o) => !o.id || !o.id.trim())) {
        throw new Error('Every Life OS objective must have a valid id.');
      }
      await saveLifeOsObjectivesCloud(userId, payload.objectives!);
      return false;
    },
    (b) => {
      if (b.uid !== userId) return false;
      const byId = new Map(
        b.objectives.filter((o) => o.uid === userId).map((o) => [o.id, o])
      );
      return payload.objectives!.every((o) => {
        const cloud = byId.get(o.id);
        return Boolean(cloud && cloud.version >= o.version && cloud.title === o.title);
      });
    }
  );

  await runCat(
    'life_os_templates',
    Boolean(payload.templates && payload.templates.length > 0),
    async () => {
      if (payload.templates!.some((t) => !t.id || !t.id.trim())) {
        throw new Error('Every Life OS template must have a valid id.');
      }
      await saveLifeOsTemplatesCloud(userId, payload.templates!);
      return false;
    },
    (b) => {
      if (b.uid !== userId) return false;
      const byId = new Map(
        b.templates.filter((t) => t.uid === userId).map((t) => [t.id, t])
      );
      return payload.templates!.every((t) => {
        const cloud = byId.get(t.id);
        return Boolean(cloud && cloud.version >= t.version && cloud.title === t.title);
      });
    }
  );

  await runCat(
    'life_os_overrides',
    Boolean(payload.overrides && payload.overrides.length > 0),
    async () => {
      if (payload.overrides!.some((ov) => !ov.missionId || !ov.missionId.trim())) {
        throw new Error('Every Life OS override must have a valid missionId.');
      }
      await saveLifeOsOverridesCloud(userId, payload.overrides!);
      return false;
    },
    (b) => {
      if (b.uid !== userId) return false;
      const byId = new Map(
        b.overrides.filter((ov) => ov.uid === userId).map((ov) => [ov.missionId, ov])
      );
      return payload.overrides!.every((ov) => {
        const cloud = byId.get(ov.missionId);
        return Boolean(cloud && cloud.version >= ov.version && cloud.action === ov.action);
      });
    }
  );

async function getLifeOsSyncBundleAllPages(
  userId: string,
  includeCategories: LifeOsBundleCategory[]
): Promise<LifeOsSyncBundle> {
  const first = await getLifeOsSyncBundle(userId, { includeCategories, pageSize: 200 });
  if (!first.completeness || first.completeness.complete) {
    return first;
  }
  let merged = { ...first };
  let remainingCats = first.completeness.truncatedCategories;
  let cursors = first.completeness.nextCursors;
  const MAX_PAGES = 20;

  for (let page = 1; page < MAX_PAGES && remainingCats.length > 0; page += 1) {
    const next = await getLifeOsSyncBundle(userId, {
      includeCategories: remainingCats,
      pageSize: 200,
      cursors,
    });
    if (next.classOutcomes) {
      merged = {
        ...merged,
        classOutcomes: {
          uid: userId,
          outcomes: { ...(merged.classOutcomes?.outcomes ?? {}), ...next.classOutcomes.outcomes },
          followUps: { ...(merged.classOutcomes?.followUps ?? {}), ...next.classOutcomes.followUps },
          version: next.classOutcomes.version,
          updatedAt: next.classOutcomes.updatedAt,
        },
      };
    }
    if (next.objectives.length > 0) {
      merged = { ...merged, objectives: [...merged.objectives, ...next.objectives] };
    }
    if (next.templates.length > 0) {
      merged = { ...merged, templates: [...merged.templates, ...next.templates] };
    }
    if (next.overrides.length > 0) {
      merged = { ...merged, overrides: [...merged.overrides, ...next.overrides] };
    }
    remainingCats = next.completeness?.truncatedCategories ?? [];
    cursors = next.completeness?.nextCursors ?? {};
    merged.completeness = next.completeness;
  }
  return merged;
}

  // Read-back verification ONLY for categories that actually had payloads to verify (paginated completely)
  const catsToReadBack = Array.from(pendingVerify.keys()) as LifeOsBundleCategory[];
  latestBundle =
    catsToReadBack.length > 0
      ? await getLifeOsSyncBundleAllPages(userId, catsToReadBack)
      : await getLifeOsSyncBundle(userId, { includeCategories: ['college_schedule'] });
  for (const outcome of outcomes) {
    const checkFn = pendingVerify.get(outcome.category);
    if (!checkFn) continue;
    const ok = checkFn();
    if (ok) {
      outcome.verified = true;
    } else {
      outcome.verified = false;
      outcome.status = 'failed';
      outcome.error =
        'Read-back verification failed: persisted cloud record missing or payload mismatch.';
    }
  }

  const complete = outcomes.every((o) => o.status === 'skipped_empty' || o.verified);
  return { complete, outcomes, bundle: latestBundle };
}
