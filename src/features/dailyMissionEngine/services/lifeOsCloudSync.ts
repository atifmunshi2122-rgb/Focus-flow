/**
 * FocusFlow — Local-First Cloud Sync & Safe Migration Coordinator
 *
 * Bridges local-first College Schedule, Personal Routine, Class Outcomes,
 * and Life OS configs to the authenticated Express + Firestore endpoints.
 * - Change-detection hashes avoid redundant Firestore writes.
 * - Multi-tab migration lease prevents concurrent migration races.
 * - Guest data is never automatically uploaded to an authenticated account.
 * - Legacy localStorage keys are preserved until verified read-back succeeds.
 */

import {
  loadCollegeScheduleConfig,
  saveCollegeScheduleConfig,
  mergeCollegeScheduleConfigs,
  type CollegeScheduleConfig,
} from '../engine/collegeScheduleEngine.ts';
import {
  loadPersonalRoutineConfig,
  savePersonalRoutineConfig,
  mergePersonalRoutineConfigs,
  type PersonalRoutineConfig,
} from '../engine/personalRoutineEngine.ts';
import {
  loadClassOutcomeStore,
  saveClassOutcomeStore,
  mergeClassOutcomeStores,
  type ClassOutcomeStoreState,
} from '../engine/classOutcomeEngine.ts';

export type CategorySyncStatus =
  | 'synced'
  | 'pending'
  | 'syncing'
  | 'failed'
  | 'local_only'
  | 'migration_required';

export interface MigrationCheckpointRecord {
  uid: string;
  schemaVersion: 1;
  completedCategories: string[];
  skippedCategories?: string[];
  failedCategories: string[];
  lastSyncedHashes: Record<string, string>;
  lastSyncAt: string | null;
  complete: boolean;
}

const CHECKPOINT_PREFIX = 'ff_life_os_cloud_migration_v1_';
const TAB_LOCK_PREFIX = 'ff_life_os_migration_lock_v1_';

function hashPayload(input: unknown): string {
  const s = JSON.stringify(input);
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function loadMigrationCheckpoint(uid: string): MigrationCheckpointRecord {
  const clean = uid.trim();
    const empty: MigrationCheckpointRecord = {
      uid: clean,
      schemaVersion: 1,
      completedCategories: [],
      skippedCategories: [],
      failedCategories: [],
      lastSyncedHashes: {},
      lastSyncAt: null,
      complete: false,
    };
  if (typeof localStorage === 'undefined' || !clean || clean === 'guest') return empty;
  try {
    const raw = localStorage.getItem(`${CHECKPOINT_PREFIX}${clean}`);
    if (!raw) return empty;
    return { ...empty, ...(JSON.parse(raw) as Partial<MigrationCheckpointRecord>), uid: clean };
  } catch {
    return empty;
  }
}

export function saveMigrationCheckpoint(
  uid: string,
  checkpoint: MigrationCheckpointRecord
): void {
  if (typeof localStorage === 'undefined' || !uid || uid === 'guest') return;
  try {
    localStorage.setItem(`${CHECKPOINT_PREFIX}${uid}`, JSON.stringify(checkpoint));
  } catch {
    // ignore quota errors
  }
}

export function acquireMigrationTabLock(
  uid: string,
  tabId: string,
  ttlMs = 30_000,
  nowMs = Date.now()
): boolean {
  if (typeof localStorage === 'undefined') return true;
  const key = `${TAB_LOCK_PREFIX}${uid}`;
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as { tabId: string; expiresAtMs: number };
      if (parsed.tabId !== tabId && parsed.expiresAtMs > nowMs) {
        return false;
      }
    }
    localStorage.setItem(key, JSON.stringify({ tabId, expiresAtMs: nowMs + ttlMs }));
    return true;
  } catch {
    return true;
  }
}

export function releaseMigrationTabLock(uid: string, tabId: string): void {
  if (typeof localStorage === 'undefined') return;
  const key = `${TAB_LOCK_PREFIX}${uid}`;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { tabId: string };
    if (parsed.tabId === tabId) {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

export function shouldUploadChangedPayload(
  uid: string,
  category: string,
  payload: unknown
): { changed: boolean; hash: string } {
  const cp = loadMigrationCheckpoint(uid);
  const hash = hashPayload(payload);
  return {
    changed: cp.lastSyncedHashes[category] !== hash,
    hash,
  };
}

export interface CloudSyncTransport {
  migrate: (payload: {
    collegeSchedule?: CollegeScheduleConfig | null;
    personalRoutine?: PersonalRoutineConfig | null;
    classOutcomes?: ClassOutcomeStoreState | null;
  }) => Promise<{
    complete: boolean;
    outcomes: Array<{ category: string; status: string; verified: boolean; error?: string }>;
    bundle: {
      collegeSchedule: CollegeScheduleConfig | null;
      personalRoutine: PersonalRoutineConfig | null;
      classOutcomes: ClassOutcomeStoreState | null;
    };
  }>;
}

/**
 * Safely migrates local-only College Schedule, Personal Routine, and Class Outcomes
 * to cloud for an authenticated non-guest UID without deleting legacy local keys.
 */
export async function executeSafeLocalToCloudMigration(
  uid: string,
  transport: CloudSyncTransport,
  options: { tabId?: string; nowIso?: string } = {}
): Promise<MigrationCheckpointRecord> {
  const cleanUid = (uid || '').trim();
  if (!cleanUid || cleanUid === 'guest') {
    throw new Error('Guest data cannot be uploaded to an authenticated account without explicit linking.');
  }

  const tabId = options.tabId ?? 'default_tab';
  if (!acquireMigrationTabLock(cleanUid, tabId)) {
    throw new Error('Another tab is currently running migration for this account.');
  }

  const nowIso = options.nowIso ?? new Date().toISOString();
  const prevCheckpoint = loadMigrationCheckpoint(cleanUid);

  try {
    const localCollege = loadCollegeScheduleConfig(cleanUid);
    const localRoutine = loadPersonalRoutineConfig(cleanUid);
    const localOutcomes = loadClassOutcomeStore(cleanUid);

    const hasLocalCollege =
      localCollege.enabled ||
      localCollege.version > 1 ||
      Boolean(localCollege.collegeName?.trim());
    const hasLocalRoutine = localRoutine.blocks.length > 0 || localRoutine.enabled;
    const hasLocalOutcomes =
      Object.keys(localOutcomes.outcomes).length > 0 ||
      Object.keys(localOutcomes.followUps).length > 0;

    const uploadCollege =
      hasLocalCollege &&
      shouldUploadChangedPayload(cleanUid, 'college_schedule', localCollege).changed;
    const uploadRoutine =
      hasLocalRoutine &&
      shouldUploadChangedPayload(cleanUid, 'personal_routine', localRoutine).changed;
    const uploadOutcomes =
      hasLocalOutcomes &&
      shouldUploadChangedPayload(cleanUid, 'class_outcomes', localOutcomes).changed;

    const res = await transport.migrate({
      collegeSchedule: uploadCollege ? localCollege : null,
      personalRoutine: uploadRoutine ? localRoutine : null,
      classOutcomes: uploadOutcomes ? localOutcomes : null,
    });

    // Hydrate merged cloud baseline back into local working cache without erasing legacy keys
    let nextLocalCollege = localCollege;
    if (res.bundle.collegeSchedule) {
      nextLocalCollege = saveCollegeScheduleConfig(
        cleanUid,
        mergeCollegeScheduleConfigs(localCollege, res.bundle.collegeSchedule)
      );
    }
    let nextLocalRoutine = localRoutine;
    if (res.bundle.personalRoutine) {
      nextLocalRoutine = savePersonalRoutineConfig(
        cleanUid,
        mergePersonalRoutineConfigs(localRoutine, res.bundle.personalRoutine)
      );
    }
    let nextLocalOutcomes = localOutcomes;
    if (res.bundle.classOutcomes) {
      nextLocalOutcomes = saveClassOutcomeStore(
        cleanUid,
        mergeClassOutcomeStores(localOutcomes, res.bundle.classOutcomes)
      );
    }

    const completedSet = new Set<string>();
    const skippedSet = new Set<string>();
    const failedSet = new Set<string>();

    const localPresence: Record<string, { hasLocal: boolean; uploaded: boolean }> = {
      college_schedule: { hasLocal: hasLocalCollege, uploaded: uploadCollege },
      personal_routine: { hasLocal: hasLocalRoutine, uploaded: uploadRoutine },
      class_outcomes: { hasLocal: hasLocalOutcomes, uploaded: uploadOutcomes },
    };

    for (const o of res.outcomes) {
      if (o.status === 'skipped_empty') {
        const localInfo = localPresence[o.category];
        // If local data exists and wasn't uploaded because its hash already matched a verified prior sync, preserve it as completed;
        // otherwise it's genuinely empty/skipped.
        if (
          localInfo?.hasLocal &&
          !localInfo.uploaded &&
          prevCheckpoint.completedCategories.includes(o.category)
        ) {
          completedSet.add(o.category);
        } else {
          skippedSet.add(o.category);
        }
      } else if (o.verified && (o.status === 'migrated' || o.status === 'merged_cloud_newer')) {
        completedSet.add(o.category);
      } else {
        failedSet.add(o.category);
      }
    }

    const nextHashes: Record<string, string> = { ...prevCheckpoint.lastSyncedHashes };
    if (completedSet.has('college_schedule') && res.bundle.collegeSchedule) {
      nextHashes.college_schedule = hashPayload(nextLocalCollege);
    } else if (failedSet.has('college_schedule')) {
      delete nextHashes.college_schedule;
    }
    if (completedSet.has('personal_routine') && res.bundle.personalRoutine) {
      nextHashes.personal_routine = hashPayload(nextLocalRoutine);
    } else if (failedSet.has('personal_routine')) {
      delete nextHashes.personal_routine;
    }
    if (completedSet.has('class_outcomes') && res.bundle.classOutcomes) {
      nextHashes.class_outcomes = hashPayload(nextLocalOutcomes);
    } else if (failedSet.has('class_outcomes')) {
      delete nextHashes.class_outcomes;
    }

    const nextCheckpoint: MigrationCheckpointRecord = {
      uid: cleanUid,
      schemaVersion: 1,
      completedCategories: Array.from(completedSet),
      skippedCategories: Array.from(skippedSet),
      failedCategories: Array.from(failedSet),
      lastSyncedHashes: nextHashes,
      lastSyncedAt: nowIso,
      lastSyncAt: nowIso,
      complete: res.complete && failedSet.size === 0,
    } as MigrationCheckpointRecord;

    saveMigrationCheckpoint(cleanUid, nextCheckpoint);
    return nextCheckpoint;
  } finally {
    releaseMigrationTabLock(cleanUid, tabId);
  }
}
