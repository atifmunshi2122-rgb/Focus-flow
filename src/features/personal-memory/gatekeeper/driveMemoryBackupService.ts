/**
 * Personal Memory OS — Safe Merge Import & Verify-Before-Delete Archive Services
 * Plus lightweight Google Drive API v3 REST helpers using narrow `drive.file` scope.
 * Never stores short-lived OAuth access tokens in localStorage or IndexedDB.
 */

import type { PersonalMemoryItem, PersonalMemoryStore } from '../types/personalMemory.ts';
import { validateRecordForWrite } from './memoryGatekeeper.ts';
import {
  buildVerifiedBackupEnvelope,
  verifyBackupEnvelope,
  type MemoryBackupEnvelope,
} from './memoryIntegrity.ts';

export const DRIVE_FOLDER_NAME = 'FocusFlow Memory Backup';
export const DRIVE_MASTER_FILE_NAME = 'PersonalMemory_Master.json';

export interface SafeMergeImportReport {
  totalFound: number;
  imported: number;
  duplicatesSkipped: number;
  conflictsPreserved: number;
  invalidRejected: number;
  completedAt: string;
  mergedStore: PersonalMemoryStore;
}

/** Safe one-click merge: missing→create, identical→skip, conflicting→preserve & report. */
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
  const nextMemories = [...params.currentStore.memories];
  let imported = 0;
  let duplicatesSkipped = 0;
  let conflictsPreserved = 0;
  let invalidRejected = 0;

  for (const rawItem of verified.envelope.payload.memories) {
    const rec = rawItem as Partial<PersonalMemoryItem>;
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
      conflictsPreserved += 1;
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

/** Creates or updates PersonalMemory_Master.json inside Drive using an in-memory access token. */
export async function uploadOrUpdateMasterBackupOnDrive(params: {
  accessToken: string;
  existingFileId?: string | null;
  envelope: MemoryBackupEnvelope;
}): Promise<{ fileId: string; updatedExisting: boolean }> {
  const body = JSON.stringify(params.envelope, null, 2);
  const headers = {
    Authorization: `Bearer ${params.accessToken}`,
  };

  if (params.existingFileId) {
    const res = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(params.existingFileId)}?uploadType=media`,
      {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body,
      }
    );
    if (!res.ok) {
      throw new Error(`Drive backup update failed (HTTP ${res.status})`);
    }
    return { fileId: params.existingFileId, updatedExisting: true };
  }

  const boundary = `ff_boundary_${Date.now()}`;
  const metadata = JSON.stringify({
    name: DRIVE_MASTER_FILE_NAME,
    mimeType: 'application/json',
  });
  const multipart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n${body}\r\n` +
    `--${boundary}--`;

  const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipart,
  });
  if (!res.ok) {
    throw new Error(`Drive backup upload failed (HTTP ${res.status})`);
  }
  const data = (await res.json()) as { id?: string };
  if (!data.id) throw new Error('Drive API did not return a file ID.');
  return { fileId: data.id, updatedExisting: false };
}

export { buildVerifiedBackupEnvelope };
