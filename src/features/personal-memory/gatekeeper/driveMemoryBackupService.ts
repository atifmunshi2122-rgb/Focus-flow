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

import type { PersonalMemoryItem, PersonalMemoryStore } from '../types/personalMemory.ts';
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
    const validMemories: PersonalMemoryItem[] = [];
    let invalidRejected = 0;
    for (const raw of params.remoteEnvelope.payload.memories) {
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
    return {
      totalFound: params.remoteEnvelope.payload.memories.length,
      imported: validMemories.length,
      duplicatesSkipped: 0,
      conflictsPreserved: 0,
      invalidRejected,
      completedAt: new Date().toISOString(),
      mergedStore: {
        ...params.currentStore,
        memories: validMemories,
        deletedIds: params.remoteEnvelope.payload.deletedIds || [],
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

  return {
    ok: true,
    report: {
      totalFound: verified.envelope.payload.memories.length,
      imported,
      duplicatesSkipped,
      conflictsPreserved,
      invalidRejected,
      completedAt: new Date().toISOString(),
      mergedStore: {
        ...params.currentStore,
        memories: nextMemories,
        deletedIds: Array.from(deletedSet).slice(-500),
      },
    },
  };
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
  envelope: MemoryBackupEnvelope;
  verifyReadBack?: boolean;
  fetchImpl?: FetchLike;
}): Promise<{
  fileId: string;
  folderId?: string;
  updatedExisting: boolean;
  skippedUnchanged: boolean;
  verifiedReadBack: boolean;
}> {
  if (params.lastSyncedChecksum && params.lastSyncedChecksum === params.envelope.checksum) {
    return {
      fileId: params.existingFileId || 'unchanged',
      folderId: params.existingFolderId || undefined,
      updatedExisting: true,
      skippedUnchanged: true,
      verifiedReadBack: true,
    };
  }

  const fetchImpl = params.fetchImpl ?? fetch;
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
  return { fileId: data.id, folderId, updatedExisting: false, skippedUnchanged: false, verifiedReadBack };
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
