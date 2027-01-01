/**
 * Personal Memory OS — Google Drive Visible Backup, Restore & Conflict Resolution
 *
 * - Visible Drive path: `Google Drive / FocusFlow Backups / Personal Memory Backup.json`
 * - Uses Google Drive API v3 with narrow `drive.file` scope.
 * - Never stores OAuth access tokens in localStorage, IndexedDB, or backup JSON.
 * - Skips upload when SHA-256 checksum matches last synced checksum.
 * - Searches Drive only during first-time setup or recovery (reuses cached file/folder IDs).
 * - Never silently overwrites newer local data on restore.
 */

import type {
  LessonMemoryItem,
  MemoryInboxItem,
  PersonalMemoryItem,
  PersonalMemoryStore,
} from '../types/personalMemory.ts';
import type { MistakeMemoryStore } from '../../../types/mistakeMemory.ts';
import type { UnifiedMemoryStore } from '../../unifiedMemory/types/memoryIntelligence.types.ts';
import type {
  LearningHubStoreSnapshot,
  LearningLectureItem,
  LearningPlaylistItem,
} from '../../learningHub/types.ts';
import {
  hydrateLearningHubSnapshotFromIdb,
  loadLearningHubSnapshot,
  saveLearningHubSnapshot,
} from '../../learningHub/learningHubStore.ts';
import {
  computeContentCoveredSeconds,
  mergeWatchedSegments,
} from '../../learningHub/playbackTracker.ts';
import {
  hydrateMistakeMemoryStoreAsync,
  hydrateUnifiedMemoryStoreAsync,
  saveMistakeMemoryStoreAsync,
  saveUnifiedMemoryStoreAsync,
} from '../../unifiedMemory/engine/memoryPersistenceCoordinator.ts';
import { validateRecordForWrite } from './memoryGatekeeper.ts';
import {
  buildVerifiedBackupEnvelope,
  verifyBackupEnvelope,
  type MemoryBackupEnvelope,
} from './memoryIntegrity.ts';

export const DRIVE_FOLDER_NAME = 'FocusFlow Backups';
export const DRIVE_MASTER_FILE_NAME = 'Personal Memory Backup.json';

export type FetchLike = typeof fetch;

export class DriveAuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'DriveAuthError';
    this.status = status;
  }
}

export interface SafeMergeImportReport {
  totalFound: number;
  imported: number;
  duplicatesSkipped: number;
  conflictsPreserved: number;
  invalidRejected: number;
  restoredCategories?: string[];
  completedAt: string;
  mergedStore: PersonalMemoryStore;
}

export interface SyncComparisonResult {
  newerSide: 'local' | 'remote' | 'equal' | 'diverged';
  localUpdatedAt: string | null;
  remoteUpdatedAt: string;
  remoteOnlyCount: number;
  localOnlyCount: number;
  conflictCount: number;
  identicalCount: number;
  requiresUserDecision: boolean;
}

function escapeDriveQuery(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function assertDriveResponseOk(res: Response, action: string): void {
  if (res.status === 401 || res.status === 403) {
    throw new DriveAuthError(
      `Google Drive authorization expired or revoked during ${action} (HTTP ${res.status}). Please reconnect Google Drive.`,
      res.status
    );
  }
  if (!res.ok) {
    throw new Error(`Google Drive ${action} failed (HTTP ${res.status})`);
  }
}

/**
 * Finds or creates the visible `FocusFlow Backups` folder in Google Drive.
 * Skips searching if `knownFolderId` is already provided.
 */
export async function findOrCreateDriveBackupFolder(params: {
  accessToken: string;
  knownFolderId?: string | null;
  fetchImpl?: FetchLike;
}): Promise<string> {
  if (params.knownFolderId) return params.knownFolderId;
  const fetchImpl = params.fetchImpl ?? fetch;
  const headers = { Authorization: `Bearer ${params.accessToken}` };

  const q = `name='${escapeDriveQuery(DRIVE_FOLDER_NAME)}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const searchRes = await fetchImpl(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5`,
    { method: 'GET', headers }
  );
  assertDriveResponseOk(searchRes, 'folder search');
  const searchData = (await searchRes.json()) as { files?: Array<{ id?: string }> };
  const existingId = searchData.files?.[0]?.id;
  if (existingId) return existingId;

  const createRes = await fetchImpl('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  assertDriveResponseOk(createRes, 'folder creation');
  const created = (await createRes.json()) as { id?: string };
  if (!created.id) throw new Error('Drive API did not return a folder ID.');
  return created.id;
}

/**
 * Searches for an existing `Personal Memory Backup.json` file (used on first setup or recovery).
 */
export async function findDriveBackupFile(params: {
  accessToken: string;
  folderId?: string | null;
  fetchImpl?: FetchLike;
}): Promise<{ fileId: string; folderId?: string; modifiedTime?: string } | null> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const headers = { Authorization: `Bearer ${params.accessToken}` };

  const parentClause = params.folderId ? ` and '${escapeDriveQuery(params.folderId)}' in parents` : '';
  const q = `name='${escapeDriveQuery(DRIVE_MASTER_FILE_NAME)}' and trashed=false${parentClause}`;
  const res = await fetchImpl(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,parents,modifiedTime)&orderBy=modifiedTime desc&pageSize=5`,
    { method: 'GET', headers }
  );
  assertDriveResponseOk(res, 'backup search');
  const data = (await res.json()) as {
    files?: Array<{ id?: string; parents?: string[]; modifiedTime?: string }>;
  };
  const match = data.files?.[0];
  if (!match?.id) return null;
  return {
    fileId: match.id,
    folderId: match.parents?.[0] || params.folderId || undefined,
    modifiedTime: match.modifiedTime,
  };
}

/**
 * Downloads and cryptographically verifies `Personal Memory Backup.json` from Google Drive.
 */
export async function downloadMasterBackupFromDrive(params: {
  accessToken: string;
  fileId: string;
  authenticatedUid: string;
  fetchImpl?: FetchLike;
}): Promise<MemoryBackupEnvelope> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const res = await fetchImpl(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(params.fileId)}?alt=media`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${params.accessToken}` },
    }
  );
  assertDriveResponseOk(res, 'backup download');
  const raw = (await res.json()) as unknown;
  const verified = await verifyBackupEnvelope(raw, params.authenticatedUid);
  if (!verified.ok) {
    throw new Error(verified.error);
  }
  return verified.envelope;
}

/**
 * Verifies an uploaded Drive backup by reading it back and checking owner UID + SHA-256 checksum.
 */
export async function verifyUploadedDriveBackupReadBack(params: {
  accessToken: string;
  fileId: string;
  authenticatedUid: string;
  expectedChecksum: string;
  fetchImpl?: FetchLike;
}): Promise<{ verified: boolean; envelope: MemoryBackupEnvelope }> {
  const envelope = await downloadMasterBackupFromDrive({
    accessToken: params.accessToken,
    fileId: params.fileId,
    authenticatedUid: params.authenticatedUid,
    fetchImpl: params.fetchImpl,
  });
  if (envelope.checksum !== params.expectedChecksum) {
    throw new Error('Drive read-back verification failed: uploaded checksum mismatch.');
  }
  return { verified: true, envelope };
}

/**
 * Compares local store vs remote Drive backup before restoring so newer local data
 * is never silently overwritten.
 */
export function compareLocalAndRemoteBackup(
  localStore: PersonalMemoryStore,
  remoteEnvelope: MemoryBackupEnvelope
): SyncComparisonResult {
  const localMap = new Map(localStore.memories.map((m) => [m.id, m]));
  const remoteMemories = remoteEnvelope.payload.memories as unknown as PersonalMemoryItem[];
  const remoteIds = new Set<string>();

  let remoteOnlyCount = 0;
  let conflictCount = 0;
  let identicalCount = 0;

  for (const rm of remoteMemories) {
    if (!rm || !rm.id) continue;
    remoteIds.add(rm.id);
    const lm = localMap.get(rm.id);
    if (!lm) {
      remoteOnlyCount += 1;
    } else if (lm.updatedAt === rm.updatedAt && lm.version === rm.version) {
      identicalCount += 1;
    } else {
      conflictCount += 1;
    }
  }

  let localOnlyCount = 0;
  for (const lm of localStore.memories) {
    if (!remoteIds.has(lm.id)) localOnlyCount += 1;
  }

  const localTs = Date.parse(localStore.updatedAt || '') || 0;
  const remoteTs = Date.parse(remoteEnvelope.storeUpdatedAt || remoteEnvelope.exportedAt) || 0;

  let newerSide: SyncComparisonResult['newerSide'] = 'equal';
  if (conflictCount > 0 && localOnlyCount > 0 && remoteOnlyCount > 0) {
    newerSide = 'diverged';
  } else if (localTs > remoteTs) {
    newerSide = 'local';
  } else if (remoteTs > localTs) {
    newerSide = 'remote';
  } else if (remoteOnlyCount > 0 && localOnlyCount === 0) {
    newerSide = 'remote';
  } else if (localOnlyCount > 0 && remoteOnlyCount === 0) {
    newerSide = 'local';
  }

  return {
    newerSide,
    localUpdatedAt: localStore.updatedAt || null,
    remoteUpdatedAt: remoteEnvelope.storeUpdatedAt || remoteEnvelope.exportedAt,
    remoteOnlyCount,
    localOnlyCount,
    conflictCount,
    identicalCount,
    requiresUserDecision: conflictCount > 0 || (localOnlyCount > 0 && remoteOnlyCount > 0),
  };
}

/**
 * Applies an explicit user-chosen restore strategy (never silent overwrite).
 */
export async function applyDriveRestoreStrategy(params: {
  currentStore: PersonalMemoryStore;
  authenticatedUid: string;
  remoteEnvelope: MemoryBackupEnvelope;
  strategy: 'merge' | 'keep_local' | 'replace_with_remote';
}): Promise<SafeMergeImportReport> {
  if (params.strategy === 'keep_local') {
    return {
      totalFound: params.remoteEnvelope.payload.memories.length,
      imported: 0,
      duplicatesSkipped: params.remoteEnvelope.payload.memories.length,
      conflictsPreserved: 0,
      invalidRejected: 0,
      completedAt: new Date().toISOString(),
      mergedStore: params.currentStore,
    };
  }

  if (params.strategy === 'replace_with_remote') {
    if (params.remoteEnvelope.ownerUid !== params.authenticatedUid) {
      throw new Error('Backup owner mismatch: cannot restore another account backup.');
    }
    const deletedIds = params.remoteEnvelope.payload.deletedIds || [];
    const deletedSet = new Set(deletedIds);

    const validMemories: PersonalMemoryItem[] = [];
    let invalidRejected = 0;
    for (const raw of params.remoteEnvelope.payload.memories) {
      if (typeof raw?.id === 'string' && deletedSet.has(raw.id)) {
        continue;
      }
      const check = validateRecordForWrite({
        authenticatedUid: params.authenticatedUid,
        recordType: 'memory',
        record: raw,
      });
      if (check.allowed) {
        validMemories.push(raw as unknown as PersonalMemoryItem);
      } else {
        invalidRejected += 1;
      }
    }

    const validLessons: LessonMemoryItem[] = [];
    for (const rawLesson of params.remoteEnvelope.payload.lessons || []) {
      const l = rawLesson as unknown as LessonMemoryItem;
      if (typeof l?.id !== 'string' || deletedSet.has(l.id)) continue;
      if (l.ownerUid && l.ownerUid !== params.authenticatedUid) {
        invalidRejected += 1;
        continue;
      }
      validLessons.push(l);
    }

    const validInbox: MemoryInboxItem[] = [];
    for (const rawInbox of params.remoteEnvelope.payload.inbox || []) {
      const item = rawInbox as unknown as MemoryInboxItem;
      if (typeof item?.id !== 'string' || deletedSet.has(item.id)) continue;
      if (item.ownerUid && item.ownerUid !== params.authenticatedUid) {
        invalidRejected += 1;
        continue;
      }
      validInbox.push(item);
    }

    return {
      totalFound: params.remoteEnvelope.payload.memories.length,
      imported: validMemories.length + validLessons.length + validInbox.length,
      duplicatesSkipped: 0,
      conflictsPreserved: 0,
      invalidRejected,
      restoredCategories: ['memories', 'lessons', 'inbox'],
      completedAt: new Date().toISOString(),
      mergedStore: {
        ...params.currentStore,
        memories: validMemories,
        lessons: validLessons,
        inbox: validInbox,
        deletedIds,
        lastBackupAt: params.remoteEnvelope.exportedAt,
      },
    };
  }

  const mergeRes = await safeMergeImportFromBackup({
    currentStore: params.currentStore,
    authenticatedUid: params.authenticatedUid,
    rawBackup: params.remoteEnvelope,
  });
  if (!mergeRes.ok) {
    throw new Error(mergeRes.error);
  }
  return mergeRes.report;
}

/** Safe one-click merge: missing→create, deleted→skip, identical→skip, conflicting→preserve newer. */
export async function safeMergeImportFromBackup(params: {
  currentStore: PersonalMemoryStore;
  authenticatedUid: string;
  rawBackup: unknown;
}): Promise<
  | { ok: true; report: SafeMergeImportReport }
  | { ok: false; error: string }
> {
  const verified = await verifyBackupEnvelope(params.rawBackup, params.authenticatedUid);
  if (!verified.ok) return verified;

  const existingMap = new Map(params.currentStore.memories.map((m) => [m.id, m]));
  const deletedSet = new Set([
    ...(params.currentStore.deletedIds || []),
    ...(verified.envelope.payload.deletedIds || []),
  ]);
  const nextMemories = [...params.currentStore.memories].filter((m) => !deletedSet.has(m.id));
  let imported = 0;
  let duplicatesSkipped = 0;
  let conflictsPreserved = 0;
  let invalidRejected = 0;

  for (const rawItem of verified.envelope.payload.memories) {
    const rec = rawItem as Partial<PersonalMemoryItem>;
    if (rec.id && deletedSet.has(rec.id)) {
      duplicatesSkipped += 1;
      continue;
    }
    const existing = rec.id ? existingMap.get(rec.id) : undefined;
    const check = validateRecordForWrite({
      authenticatedUid: params.authenticatedUid,
      recordType: 'memory',
      record: rawItem,
      existingById: existing
        ? { updatedAt: existing.updatedAt, version: existing.version }
        : null,
    });

    if (check.decision === 'DUPLICATE') {
      duplicatesSkipped += 1;
    } else if (check.decision === 'CONFLICT') {
      // Keep newer local memory, do not overwrite
      conflictsPreserved += 1;
    } else if (!check.allowed) {
      invalidRejected += 1;
    } else if (!existing) {
      nextMemories.push(rawItem as unknown as PersonalMemoryItem);
      existingMap.set((rawItem as { id: string }).id, rawItem as unknown as PersonalMemoryItem);
      imported += 1;
    } else if (existing.updatedAt === (rawItem as { updatedAt?: string }).updatedAt) {
      duplicatesSkipped += 1;
    } else {
      // Incoming is strictly newer: update safely while preserving version history
      const incoming = rawItem as unknown as PersonalMemoryItem;
      const idx = nextMemories.findIndex((m) => m.id === existing.id);
      if (idx >= 0) {
        nextMemories[idx] = incoming;
      }
      imported += 1;
    }
  }

  // Merge lessons and inbox items while honoring deleted tombstones & owner validation
  const lessonMap = new Map(params.currentStore.lessons.map((l) => [l.id, l]));
  const nextLessons = [...params.currentStore.lessons].filter((l) => !deletedSet.has(l.id));
  for (const rawLesson of verified.envelope.payload.lessons || []) {
    const l = rawLesson as unknown as LessonMemoryItem;
    if (!l?.id || deletedSet.has(l.id)) continue;
    if (l.ownerUid && l.ownerUid !== params.authenticatedUid) {
      invalidRejected += 1;
      continue;
    }
    if (!lessonMap.has(l.id)) {
      nextLessons.push(l);
      lessonMap.set(l.id, l);
      imported += 1;
    }
  }

  const inboxMap = new Map(params.currentStore.inbox.map((i) => [i.id, i]));
  const nextInbox = [...params.currentStore.inbox].filter((i) => !deletedSet.has(i.id));
  for (const rawInbox of verified.envelope.payload.inbox || []) {
    const item = rawInbox as unknown as MemoryInboxItem;
    if (!item?.id || deletedSet.has(item.id)) continue;
    if (item.ownerUid && item.ownerUid !== params.authenticatedUid) {
      invalidRejected += 1;
      continue;
    }
    if (!inboxMap.has(item.id)) {
      nextInbox.push(item);
      inboxMap.set(item.id, item);
      imported += 1;
    }
  }

  return {
    ok: true,
    report: {
      totalFound: verified.envelope.payload.memories.length,
      imported,
      duplicatesSkipped,
      conflictsPreserved,
      invalidRejected,
      restoredCategories: ['memories', 'lessons', 'inbox'],
      completedAt: new Date().toISOString(),
      mergedStore: {
        ...params.currentStore,
        memories: nextMemories,
        lessons: nextLessons,
        inbox: nextInbox,
        deletedIds: Array.from(deletedSet).slice(-500),
      },
    },
  };
}

function mergeLearningLecture(
  localLec: LearningLectureItem,
  remoteLec: LearningLectureItem
): LearningLectureItem {
  const durationSeconds = Math.max(localLec.durationSeconds || 0, remoteLec.durationSeconds || 0);
  const mergedSegments = mergeWatchedSegments(
    [...(localLec.watchedSegments || []), ...(remoteLec.watchedSegments || [])],
    durationSeconds
  );
  const contentCoveredSeconds = Math.max(
    localLec.contentCoveredSeconds || 0,
    remoteLec.contentCoveredSeconds || 0,
    computeContentCoveredSeconds(mergedSegments, durationSeconds)
  );
  const actualPlaybackSeconds = Math.max(
    localLec.actualPlaybackSeconds || 0,
    remoteLec.actualPlaybackSeconds || 0
  );
  const completionStatus =
    localLec.completionStatus === 'completed' || remoteLec.completionStatus === 'completed'
      ? 'completed'
      : localLec.completionStatus === 'in_progress' || remoteLec.completionStatus === 'in_progress'
        ? 'in_progress'
        : 'not_started';
  return {
    ...remoteLec,
    ...localLec,
    durationSeconds,
    watchedSegments: mergedSegments,
    contentCoveredSeconds,
    actualPlaybackSeconds,
    lastPositionSeconds: Math.max(localLec.lastPositionSeconds || 0, remoteLec.lastPositionSeconds || 0),
    completionStatus,
    completionSource:
      localLec.completionStatus === 'completed'
        ? localLec.completionSource
        : remoteLec.completionSource ?? localLec.completionSource,
    linkedTopicId: localLec.linkedTopicId || remoteLec.linkedTopicId,
    linkedTaskId: localLec.linkedTaskId || remoteLec.linkedTaskId,
  };
}

function mergeLearningPlaylist(
  localPl: LearningPlaylistItem,
  remotePl: LearningPlaylistItem
): LearningPlaylistItem {
  const lecMap = new Map<string, LearningLectureItem>();
  for (const lec of localPl.lectures || []) {
    lecMap.set(lec.videoId, lec);
  }
  for (const rLec of remotePl.lectures || []) {
    const existing = lecMap.get(rLec.videoId);
    lecMap.set(rLec.videoId, existing ? mergeLearningLecture(existing, rLec) : rLec);
  }
  const lectures = Array.from(lecMap.values()).sort((a, b) => a.position - b.position);
  return {
    ...remotePl,
    ...localPl,
    title: localPl.isCustomTitle ? localPl.title : remotePl.isCustomTitle ? remotePl.title : localPl.title || remotePl.title,
    isCustomTitle: Boolean(localPl.isCustomTitle || remotePl.isCustomTitle),
    lectures,
    linkedTopicId: localPl.linkedTopicId || remotePl.linkedTopicId,
    linkedTaskId: localPl.linkedTaskId || remotePl.linkedTaskId,
    updatedAt: new Date().toISOString(),
  };
}

function extractRecordTimestampMs(rec: unknown): number {
  if (!rec || typeof rec !== 'object') return 0;
  const r = rec as Record<string, unknown>;
  const candidates = [
    r.updatedAt,
    r.lastUpdatedAt,
    r.lastVerifiedAtIso,
    r.lastConfirmedAtIso,
    r.effectiveFromIso,
    r.occurredAtIso,
    r.recordedAtIso,
    r.createdAt,
    r.timestamp,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) {
      const ts = Date.parse(c);
      if (Number.isFinite(ts) && ts > 0) return ts;
    }
  }
  return 0;
}

function mergeRecordMapByTimestamp<T>(
  localMap: Record<string, T> | undefined,
  remoteMap: Record<string, T> | undefined,
  tombstones: Record<string, string>
): Record<string, T> {
  const out: Record<string, T> = {};
  const allKeys = new Set([
    ...Object.keys(remoteMap ?? {}),
    ...Object.keys(localMap ?? {}),
  ]);
  for (const key of allKeys) {
    if (tombstones[key]) continue;
    const localVal = localMap?.[key];
    const remoteVal = remoteMap?.[key];
    if (localVal === undefined && remoteVal !== undefined) {
      out[key] = remoteVal;
    } else if (remoteVal === undefined && localVal !== undefined) {
      out[key] = localVal;
    } else if (localVal !== undefined && remoteVal !== undefined) {
      const localTs = extractRecordTimestampMs(localVal);
      const remoteTs = extractRecordTimestampMs(remoteVal);
      out[key] = remoteTs > localTs ? remoteVal : localVal;
    }
  }
  return out;
}

function mergeArrayByKey<T>(
  localArr: T[] | undefined,
  remoteArr: T[] | undefined,
  getKey: (item: T) => string | undefined,
  tombstones: Record<string, string> = {}
): T[] {
  const byKey = new Map<string, T>();
  const anon: T[] = [];
  for (const item of [...(localArr ?? []), ...(remoteArr ?? [])]) {
    if (!item) continue;
    const k = getKey(item);
    if (!k) {
      anon.push(item);
      continue;
    }
    if (tombstones[k]) continue;
    const existing = byKey.get(k);
    if (!existing) {
      byKey.set(k, item);
    } else {
      const exTs = extractRecordTimestampMs(existing);
      const incTs = extractRecordTimestampMs(item);
      if (incTs > exTs) {
        byKey.set(k, item);
      }
    }
  }
  return [...Array.from(byKey.values()), ...anon];
}

function mergeUnifiedMemoryStores(
  localUnified: UnifiedMemoryStore,
  remoteUnified: Partial<UnifiedMemoryStore>,
  uid: string
): UnifiedMemoryStore {
  const mergedTombstones: Record<string, string> = {
    ...(remoteUnified.deletedTombstones ?? {}),
    ...(localUnified.deletedTombstones ?? {}),
  };
  for (const [k, rIso] of Object.entries(remoteUnified.deletedTombstones ?? {})) {
    const lIso = localUnified.deletedTombstones?.[k];
    if (!lIso || Date.parse(rIso) > Date.parse(lIso)) {
      mergedTombstones[k] = rIso;
    }
  }

  const mergedEpisodic = mergeArrayByKey(
    localUnified.episodic,
    remoteUnified.episodic,
    (e) => e.eventId || e.idempotencyKey,
    mergedTombstones
  ).sort((a, b) => (a.occurredAtIso || '').localeCompare(b.occurredAtIso || ''));

  const mergedSeenKeys = Array.from(
    new Set([
      ...(localUnified.seenEpisodicIdempotencyKeys ?? []),
      ...(remoteUnified.seenEpisodicIdempotencyKeys ?? []),
    ])
  ).slice(-1000);

  const localTs = Date.parse(localUnified.updatedAt || '') || 0;
  const remoteTs = Date.parse(remoteUnified.updatedAt || '') || 0;

  return {
    ...localUnified,
    userId: uid,
    working: mergeRecordMapByTimestamp(localUnified.working, remoteUnified.working, mergedTombstones),
    episodic: mergedEpisodic,
    episodicArchiveSummary:
      (remoteUnified.episodicArchiveSummary?.archivedCount ?? 0) >
      (localUnified.episodicArchiveSummary?.archivedCount ?? 0)
        ? remoteUnified.episodicArchiveSummary
        : localUnified.episodicArchiveSummary ?? remoteUnified.episodicArchiveSummary,
    seenEpisodicIdempotencyKeys: mergedSeenKeys,
    semantic: mergeRecordMapByTimestamp(localUnified.semantic, remoteUnified.semantic, mergedTombstones),
    learning: mergeRecordMapByTimestamp(localUnified.learning, remoteUnified.learning, mergedTombstones),
    longTerm: mergeRecordMapByTimestamp(localUnified.longTerm, remoteUnified.longTerm, mergedTombstones),
    negativeMemories: mergeRecordMapByTimestamp(
      localUnified.negativeMemories,
      remoteUnified.negativeMemories,
      mergedTombstones
    ),
    correctionHistory: mergeArrayByKey(
      localUnified.correctionHistory,
      remoteUnified.correctionHistory,
      (c) => c.id
    ),
    deletedTombstones: mergedTombstones,
    retrievalTraces: mergeArrayByKey(
      localUnified.retrievalTraces,
      remoteUnified.retrievalTraces,
      (t) => `${t.layer}:${t.memoryId}`
    ).slice(-200),
    contextualPreferences: mergeRecordMapByTimestamp(
      localUnified.contextualPreferences,
      remoteUnified.contextualPreferences,
      mergedTombstones
    ),
    personalBoundaries: mergeRecordMapByTimestamp(
      localUnified.personalBoundaries,
      remoteUnified.personalBoundaries,
      mergedTombstones
    ),
    decisionMemories: mergeRecordMapByTimestamp(
      localUnified.decisionMemories,
      remoteUnified.decisionMemories,
      mergedTombstones
    ),
    successMemories: mergeRecordMapByTimestamp(
      localUnified.successMemories,
      remoteUnified.successMemories,
      mergedTombstones
    ),
    behaviourPatterns: mergeRecordMapByTimestamp(
      localUnified.behaviourPatterns,
      remoteUnified.behaviourPatterns,
      mergedTombstones
    ),
    crossMemoryLinks: mergeArrayByKey(
      localUnified.crossMemoryLinks,
      remoteUnified.crossMemoryLinks,
      (l) => l.linkId
    ),
    mistakeContexts:
      localUnified.mistakeContexts || remoteUnified.mistakeContexts
        ? {
            fingerprints: mergeRecordMapByTimestamp(
              localUnified.mistakeContexts?.fingerprints,
              remoteUnified.mistakeContexts?.fingerprints,
              mergedTombstones
            ),
            nearMisses: mergeArrayByKey(
              localUnified.mistakeContexts?.nearMisses,
              remoteUnified.mistakeContexts?.nearMisses,
              (n) => n.nearMissId
            ),
          }
        : undefined,
    proceduralMemories: mergeRecordMapByTimestamp(
      localUnified.proceduralMemories,
      remoteUnified.proceduralMemories,
      mergedTombstones
    ),
    prospectiveMemories: mergeRecordMapByTimestamp(
      localUnified.prospectiveMemories,
      remoteUnified.prospectiveMemories,
      mergedTombstones
    ),
    relationshipMemories: mergeRecordMapByTimestamp(
      localUnified.relationshipMemories,
      remoteUnified.relationshipMemories,
      mergedTombstones
    ),
    referenceMemories: mergeRecordMapByTimestamp(
      localUnified.referenceMemories,
      remoteUnified.referenceMemories,
      mergedTombstones
    ),
    reflections: mergeRecordMapByTimestamp(
      localUnified.reflections,
      remoteUnified.reflections,
      mergedTombstones
    ),
    personalLessons: mergeRecordMapByTimestamp(
      localUnified.personalLessons,
      remoteUnified.personalLessons,
      mergedTombstones
    ),
    reflectionActions: mergeRecordMapByTimestamp(
      localUnified.reflectionActions,
      remoteUnified.reflectionActions,
      mergedTombstones
    ),
    reflectionPrivacy:
      remoteTs > localTs
        ? remoteUnified.reflectionPrivacy ?? localUnified.reflectionPrivacy
        : localUnified.reflectionPrivacy ?? remoteUnified.reflectionPrivacy,
    metacognitiveMemory:
      localUnified.metacognitiveMemory || remoteUnified.metacognitiveMemory
        ? {
            ...(remoteUnified.metacognitiveMemory ?? {}),
            ...(localUnified.metacognitiveMemory ?? {}),
            conceptStates: mergeRecordMapByTimestamp(
              localUnified.metacognitiveMemory?.conceptStates,
              remoteUnified.metacognitiveMemory?.conceptStates,
              mergedTombstones
            ),
            knowledgeGaps: mergeRecordMapByTimestamp(
              localUnified.metacognitiveMemory?.knowledgeGaps,
              remoteUnified.metacognitiveMemory?.knowledgeGaps,
              mergedTombstones
            ),
            falseMasterySignals: mergeRecordMapByTimestamp(
              localUnified.metacognitiveMemory?.falseMasterySignals,
              remoteUnified.metacognitiveMemory?.falseMasterySignals,
              mergedTombstones
            ),
            attempts: mergeArrayByKey(
              localUnified.metacognitiveMemory?.attempts,
              remoteUnified.metacognitiveMemory?.attempts,
              (c) => c.attemptId
            ),
          } as UnifiedMemoryStore['metacognitiveMemory']
        : undefined,
    metaMemory:
      localUnified.metaMemory || remoteUnified.metaMemory
        ? {
            ...(remoteUnified.metaMemory ?? {}),
            ...(localUnified.metaMemory ?? {}),
            indexByMemoryId: mergeRecordMapByTimestamp(
              localUnified.metaMemory?.indexByMemoryId,
              remoteUnified.metaMemory?.indexByMemoryId,
              mergedTombstones
            ),
            feedbackHistory: mergeArrayByKey(
              localUnified.metaMemory?.feedbackHistory,
              remoteUnified.metaMemory?.feedbackHistory,
              (f) => f.feedbackId
            ),
          } as UnifiedMemoryStore['metaMemory']
        : undefined,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Restores Unified Memory (including Learning & Reflection Memory), Mistake Memory,
 * and Learning Hub from a verified Drive backup envelope without overwriting newer local data during `merge`.
 * Verifies persistence read-back and reports partial failures truthfully.
 */
export async function restoreUnifiedAndMistakeFromEnvelope(params: {
  authenticatedUid: string;
  remoteEnvelope: MemoryBackupEnvelope;
  strategy: 'merge' | 'keep_local' | 'replace_with_remote';
}): Promise<{
  restoredStores: string[];
  skippedStores: string[];
  failedStores: Array<{ store: string; error: string }>;
}> {
  if (params.strategy === 'keep_local') {
    return { restoredStores: [], skippedStores: ['unified', 'mistake', 'learningHub'], failedStores: [] };
  }
  const restoredStores: string[] = [];
  const skippedStores: string[] = [];
  const failedStores: Array<{ store: string; error: string }> = [];

  const remoteUnified = params.remoteEnvelope.payload.unifiedMemory as unknown as
    | Partial<UnifiedMemoryStore>
    | undefined;
  if (remoteUnified && (!remoteUnified.userId || remoteUnified.userId === params.authenticatedUid)) {
    try {
      const localUnified = (await hydrateUnifiedMemoryStoreAsync(params.authenticatedUid)).store;
      const nextUnified: UnifiedMemoryStore =
        params.strategy === 'replace_with_remote'
          ? {
              ...localUnified,
              ...(remoteUnified as UnifiedMemoryStore),
              userId: params.authenticatedUid,
            }
          : mergeUnifiedMemoryStores(localUnified, remoteUnified, params.authenticatedUid);
      const saveRes = await saveUnifiedMemoryStoreAsync(params.authenticatedUid, nextUnified, {
        priorityClass: 'essential',
        moduleId: 'drive_restore',
      });
      if (!saveRes.ok) {
        failedStores.push({ store: 'unified', error: saveRes.error || 'Save failed' });
      } else {
        const readBack = await hydrateUnifiedMemoryStoreAsync(params.authenticatedUid);
        const rb = readBack.store;
        const countsMatch =
          rb.userId === params.authenticatedUid &&
          Object.keys(rb.semantic ?? {}).length >= Object.keys(nextUnified.semantic ?? {}).length &&
          Object.keys(rb.learning ?? {}).length >= Object.keys(nextUnified.learning ?? {}).length &&
          Object.keys(rb.reflections ?? {}).length >= Object.keys(nextUnified.reflections ?? {}).length &&
          (rb.episodic?.length ?? 0) >= (nextUnified.episodic?.length ?? 0);
        if (!countsMatch) {
          failedStores.push({ store: 'unified', error: 'Read-back verification failed: restored record count mismatch' });
        } else {
          restoredStores.push('unified', 'learning', 'reflection');
        }
      }
    } catch (err) {
      failedStores.push({ store: 'unified', error: err instanceof Error ? err.message : 'Unified restore failed' });
    }
  } else {
    skippedStores.push('unified');
  }

  const remoteMistake = params.remoteEnvelope.payload.mistakeMemory as unknown as
    | Partial<MistakeMemoryStore>
    | undefined;
  if (
    remoteMistake &&
    Array.isArray(remoteMistake.records) &&
    (!remoteMistake.userId || remoteMistake.userId === params.authenticatedUid)
  ) {
    try {
      const localMistake = (await hydrateMistakeMemoryStoreAsync(params.authenticatedUid)).store;
      let mergedRecords = [...localMistake.records];
      if (params.strategy === 'replace_with_remote') {
        mergedRecords = remoteMistake.records;
      } else {
        const byId = new Map(localMistake.records.map((r) => [r.id, r]));
        for (const inc of remoteMistake.records) {
          if (!inc?.id) continue;
          const prev = byId.get(inc.id);
          if (!prev) {
            mergedRecords.push(inc);
          } else if (Date.parse(inc.updatedAt || '') > Date.parse(prev.updatedAt || '')) {
            const idx = mergedRecords.findIndex((r) => r.id === inc.id);
            if (idx >= 0) mergedRecords[idx] = inc;
          }
        }
      }
      const nextMistake: MistakeMemoryStore = {
        ...localMistake,
        userId: params.authenticatedUid,
        records: mergedRecords,
        processedEventIds: Array.from(
          new Set([
            ...localMistake.processedEventIds,
            ...(remoteMistake.processedEventIds ?? []),
          ])
        ).slice(-500),
        updatedAt: new Date().toISOString(),
      };
      const saveRes = await saveMistakeMemoryStoreAsync(params.authenticatedUid, nextMistake, {
        priorityClass: 'essential',
        moduleId: 'drive_restore',
      });
      if (!saveRes.ok) {
        failedStores.push({ store: 'mistake', error: saveRes.error || 'Save failed' });
      } else {
        const readBack = await hydrateMistakeMemoryStoreAsync(params.authenticatedUid);
        if (readBack.store.records.length < nextMistake.records.length && params.strategy === 'replace_with_remote') {
          failedStores.push({ store: 'mistake', error: 'Read-back count mismatch' });
        } else {
          restoredStores.push('mistake');
        }
      }
    } catch (err) {
      failedStores.push({ store: 'mistake', error: err instanceof Error ? err.message : 'Mistake restore failed' });
    }
  } else {
    skippedStores.push('mistake');
  }

  const remoteLearningHub = params.remoteEnvelope.payload.learningHub as unknown as
    | Partial<LearningHubStoreSnapshot>
    | undefined;
  if (
    remoteLearningHub &&
    Array.isArray(remoteLearningHub.playlists) &&
    (!remoteLearningHub.uid || remoteLearningHub.uid === params.authenticatedUid)
  ) {
    try {
      const localHub = await hydrateLearningHubSnapshotFromIdb(params.authenticatedUid);
      let nextPlaylists: LearningPlaylistItem[];
      if (params.strategy === 'replace_with_remote') {
        nextPlaylists = remoteLearningHub.playlists;
      } else {
        const byId = new Map<string, LearningPlaylistItem>();
        for (const pl of localHub.playlists) {
          byId.set(pl.id, pl);
        }
        for (const rPl of remoteLearningHub.playlists) {
          const existing = byId.get(rPl.id);
          byId.set(rPl.id, existing ? mergeLearningPlaylist(existing, rPl) : rPl);
        }
        nextPlaylists = Array.from(byId.values());
      }
      const savedHub = saveLearningHubSnapshot(
        {
          schemaVersion: 1,
          uid: params.authenticatedUid,
          playlists: nextPlaylists,
          updatedAt: new Date().toISOString(),
        },
        { suppressBackupNotify: true }
      );
      const readBack = loadLearningHubSnapshot(params.authenticatedUid);
      if (readBack.uid !== params.authenticatedUid || readBack.playlists.length !== savedHub.playlists.length) {
        failedStores.push({ store: 'learningHub', error: 'Learning Hub read-back verification failed' });
      } else {
        restoredStores.push('learningHub');
      }
    } catch (err) {
      failedStores.push({
        store: 'learningHub',
        error: err instanceof Error ? err.message : 'Learning Hub restore failed',
      });
    }
  } else {
    skippedStores.push('learningHub');
  }

  return { restoredStores, skippedStores, failedStores };
}

/**
 * Verify-Before-Delete Archive Planner:
 * Confirms backup checksum & record IDs BEFORE authorizing removal from active store.
 */
export async function verifyArchiveBeforeRemoval(params: {
  ownerUid: string;
  selectedMemories: PersonalMemoryItem[];
  uploadedBackup: unknown;
}): Promise<{ ok: true; envelope: MemoryBackupEnvelope; removableIds: string[] } | { ok: false; error: string }> {
  const verified = await verifyBackupEnvelope(params.uploadedBackup, params.ownerUid);
  if (!verified.ok) return verified;

  const backedUpIds = new Set(
    verified.envelope.payload.memories.map((m) => String((m as { id?: string }).id || ''))
  );
  const missing = params.selectedMemories.filter((m) => !backedUpIds.has(m.id));
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Archive aborted: ${missing.length} selected record(s) missing from verified backup.`,
    };
  }

  return {
    ok: true,
    envelope: verified.envelope,
    removableIds: params.selectedMemories.map((m) => m.id),
  };
}

/**
 * Creates or updates `FocusFlow Backups / Personal Memory Backup.json` inside Drive
 * using an in-memory access token. Skips upload if checksum matches `lastSyncedChecksum`.
 */
export async function uploadOrUpdateMasterBackupOnDrive(params: {
  accessToken: string;
  existingFileId?: string | null;
  existingFolderId?: string | null;
  lastSyncedChecksum?: string | null;
  lastVerifiedRemoteChecksum?: string | null;
  verifyRemoteOnUnchanged?: boolean;
  envelope: MemoryBackupEnvelope;
  verifyReadBack?: boolean;
  fetchImpl?: FetchLike;
}): Promise<{
  fileId: string;
  folderId?: string;
  updatedExisting: boolean;
  skippedUnchanged: boolean;
  locallyUnchanged: boolean;
  verifiedReadBack: boolean;
}> {
  const fetchImpl = params.fetchImpl ?? fetch;

  if (params.lastSyncedChecksum && params.lastSyncedChecksum === params.envelope.checksum) {
    let verifiedReadBack = false;
    if (params.verifyRemoteOnUnchanged && params.existingFileId) {
      await verifyUploadedDriveBackupReadBack({
        accessToken: params.accessToken,
        fileId: params.existingFileId,
        authenticatedUid: params.envelope.ownerUid,
        expectedChecksum: params.envelope.checksum,
        fetchImpl,
      });
      verifiedReadBack = true;
    }
    return {
      fileId: params.existingFileId || 'unchanged',
      folderId: params.existingFolderId || undefined,
      updatedExisting: true,
      skippedUnchanged: true,
      locallyUnchanged: true,
      verifiedReadBack,
    };
  }

  const body = JSON.stringify(params.envelope, null, 2);
  const headers = {
    Authorization: `Bearer ${params.accessToken}`,
  };

  if (params.existingFileId) {
    const res = await fetchImpl(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(params.existingFileId)}?uploadType=media`,
      {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body,
      }
    );
    assertDriveResponseOk(res, 'backup update');
    let verifiedReadBack = false;
    if (params.verifyReadBack) {
      await verifyUploadedDriveBackupReadBack({
        accessToken: params.accessToken,
        fileId: params.existingFileId,
        authenticatedUid: params.envelope.ownerUid,
        expectedChecksum: params.envelope.checksum,
        fetchImpl,
      });
      verifiedReadBack = true;
    }
    return {
      fileId: params.existingFileId,
      folderId: params.existingFolderId || undefined,
      updatedExisting: true,
      skippedUnchanged: false,
      locallyUnchanged: false,
      verifiedReadBack,
    };
  }

  const folderId = await findOrCreateDriveBackupFolder({
    accessToken: params.accessToken,
    knownFolderId: params.existingFolderId,
    fetchImpl,
  });

  // Check once on first-time setup if backup file already exists in folder
  const existingInFolder = await findDriveBackupFile({
    accessToken: params.accessToken,
    folderId,
    fetchImpl,
  });
  if (existingInFolder?.fileId) {
    const patchRes = await fetchImpl(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingInFolder.fileId)}?uploadType=media`,
      {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body,
      }
    );
    assertDriveResponseOk(patchRes, 'backup update');
    let verifiedReadBack = false;
    if (params.verifyReadBack) {
      await verifyUploadedDriveBackupReadBack({
        accessToken: params.accessToken,
        fileId: existingInFolder.fileId,
        authenticatedUid: params.envelope.ownerUid,
        expectedChecksum: params.envelope.checksum,
        fetchImpl,
      });
      verifiedReadBack = true;
    }
    return {
      fileId: existingInFolder.fileId,
      folderId,
      updatedExisting: true,
      skippedUnchanged: false,
      locallyUnchanged: false,
      verifiedReadBack,
    };
  }

  const boundary = `ff_boundary_${Date.now()}`;
  const metadata = JSON.stringify({
    name: DRIVE_MASTER_FILE_NAME,
    mimeType: 'application/json',
    parents: [folderId],
  });
  const multipart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n${body}\r\n` +
    `--${boundary}--`;

  const res = await fetchImpl(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
    {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipart,
    }
  );
  assertDriveResponseOk(res, 'backup upload');
  const data = (await res.json()) as { id?: string };
  if (!data.id) throw new Error('Drive API did not return a file ID.');
  let verifiedReadBack = false;
  if (params.verifyReadBack) {
    await verifyUploadedDriveBackupReadBack({
      accessToken: params.accessToken,
      fileId: data.id,
      authenticatedUid: params.envelope.ownerUid,
      expectedChecksum: params.envelope.checksum,
      fetchImpl,
    });
    verifiedReadBack = true;
  }
  return { fileId: data.id, folderId, updatedExisting: false, skippedUnchanged: false, locallyUnchanged: false, verifiedReadBack };
}

/**
 * Retries a transient Drive operation with capped exponential backoff.
 * Does NOT retry 401/403 auth errors.
 */
export async function runWithBackoff<T>(
  fn: () => Promise<T>,
  options?: { maxRetries?: number; baseDelayMs?: number; maxDelayMs?: number }
): Promise<T> {
  const maxRetries = options?.maxRetries ?? 2;
  const baseDelayMs = options?.baseDelayMs ?? 400;
  const maxDelayMs = options?.maxDelayMs ?? 4000;

  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof DriveAuthError || attempt >= maxRetries) {
        throw err;
      }
      const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      attempt += 1;
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

export { buildVerifiedBackupEnvelope };
