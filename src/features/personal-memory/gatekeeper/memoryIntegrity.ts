/**
 * Personal Memory OS — Cryptographic Integrity Helpers (Web Crypto SHA-256)
 * Used to verify Drive backups, safe-merge imports, and archive-before-delete steps.
 */

export async function computeSha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface MemoryBackupEnvelope {
  backupId: string;
  format: 'focusflow-personal-memory-drive-v2';
  schemaVersion: 2;
  backupVersion: number;
  ownerUid: string;
  createdAt: string;
  exportedAt: string;
  recordCounts: {
    memories: number;
    lessons: number;
    inbox: number;
    unifiedCategories?: number;
    mistakes?: number;
  };
  includedStores?: string[];
  checksum: string;
  storeUpdatedAt?: string;
  payload: {
    memories: Array<Record<string, unknown>>;
    lessons: Array<Record<string, unknown>>;
    inbox: Array<Record<string, unknown>>;
    deletedIds?: string[];
    unifiedMemory?: Record<string, unknown>;
    mistakeMemory?: Record<string, unknown>;
  };
}

export async function buildVerifiedBackupEnvelope(params: {
  ownerUid: string;
  backupVersion: number;
  memories: Array<Record<string, unknown>>;
  lessons: Array<Record<string, unknown>>;
  inbox: Array<Record<string, unknown>>;
  deletedIds?: string[];
  unifiedMemory?: Record<string, unknown> | null;
  mistakeMemory?: Record<string, unknown> | null;
  storeUpdatedAt?: string;
}): Promise<MemoryBackupEnvelope> {
  const payload = {
    memories: params.memories,
    lessons: params.lessons,
    inbox: params.inbox,
    ...(params.deletedIds && params.deletedIds.length > 0 ? { deletedIds: params.deletedIds } : {}),
    ...(params.unifiedMemory ? { unifiedMemory: params.unifiedMemory } : {}),
    ...(params.mistakeMemory ? { mistakeMemory: params.mistakeMemory } : {}),
  };
  const includedStores = ['personal'];
  if (params.unifiedMemory) includedStores.push('unified', 'learning', 'reflection');
  if (params.mistakeMemory) includedStores.push('mistake');

  const checksum = await computeSha256Hex(JSON.stringify(payload));
  const now = new Date().toISOString();
  const mistakeRecords = Array.isArray((params.mistakeMemory as { records?: unknown[] } | null)?.records)
    ? ((params.mistakeMemory as { records: unknown[] }).records.length)
    : 0;
  return {
    backupId: `bkp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    format: 'focusflow-personal-memory-drive-v2',
    schemaVersion: 2,
    backupVersion: params.backupVersion,
    ownerUid: params.ownerUid,
    createdAt: now,
    exportedAt: now,
    storeUpdatedAt: params.storeUpdatedAt || now,
    includedStores,
    recordCounts: {
      memories: params.memories.length,
      lessons: params.lessons.length,
      inbox: params.inbox.length,
      ...(params.unifiedMemory ? { unifiedCategories: Object.keys(params.unifiedMemory).length } : {}),
      ...(params.mistakeMemory ? { mistakes: mistakeRecords } : {}),
    },
    checksum,
    payload,
  };
}

export async function verifyBackupEnvelope(
  raw: unknown,
  expectedOwnerUid: string
): Promise<
  | { ok: true; envelope: MemoryBackupEnvelope }
  | { ok: false; error: string }
> {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Backup payload is not a JSON object.' };
  }
  const env = raw as Partial<MemoryBackupEnvelope>;
  if (env.format !== 'focusflow-personal-memory-drive-v2') {
    return { ok: false, error: 'Unsupported backup format.' };
  }
  if (env.schemaVersion !== 2) {
    return { ok: false, error: `Unsupported schemaVersion: ${String(env.schemaVersion)}.` };
  }
  if (!env.ownerUid || env.ownerUid !== expectedOwnerUid) {
    return { ok: false, error: 'Backup owner UID mismatch — refusing cross-account import.' };
  }
  if (!env.payload || !Array.isArray(env.payload.memories) || !Array.isArray(env.payload.lessons)) {
    return { ok: false, error: 'Backup payload structure is incomplete.' };
  }
  const computed = await computeSha256Hex(JSON.stringify(env.payload));
  if (computed !== env.checksum) {
    return { ok: false, error: 'Backup SHA-256 checksum mismatch — file may be corrupted or modified.' };
  }
  return { ok: true, envelope: env as MemoryBackupEnvelope };
}
