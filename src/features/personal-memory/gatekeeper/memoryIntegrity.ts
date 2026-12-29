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
    learningHubPlaylists?: number;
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
    learningHub?: Record<string, unknown>;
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
  learningHub?: Record<string, unknown> | null;
  storeUpdatedAt?: string;
}): Promise<MemoryBackupEnvelope> {
  const payload = {
    memories: params.memories,
    lessons: params.lessons,
    inbox: params.inbox,
    ...(params.deletedIds && params.deletedIds.length > 0 ? { deletedIds: params.deletedIds } : {}),
    ...(params.unifiedMemory ? { unifiedMemory: params.unifiedMemory } : {}),
    ...(params.mistakeMemory ? { mistakeMemory: params.mistakeMemory } : {}),
    ...(params.learningHub ? { learningHub: params.learningHub } : {}),
  };
  const includedStores = ['personal'];
  if (params.unifiedMemory) includedStores.push('unified', 'learning', 'reflection');
  if (params.mistakeMemory) includedStores.push('mistake');
  if (params.learningHub) includedStores.push('learningHub');

  const checksum = await computeSha256Hex(JSON.stringify(payload));
  const now = new Date().toISOString();
  const mistakeRecords = Array.isArray((params.mistakeMemory as { records?: unknown[] } | null)?.records)
    ? ((params.mistakeMemory as { records: unknown[] }).records.length)
    : 0;
  const learningHubPlaylists = Array.isArray((params.learningHub as { playlists?: unknown[] } | null)?.playlists)
    ? ((params.learningHub as { playlists: unknown[] }).playlists.length)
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
      ...(params.learningHub ? { learningHubPlaylists } : {}),
    },
    checksum,
    payload,
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function validatePersonalArray(
  items: unknown,
  expectedOwnerUid: string,
  label: string
): string | null {
  if (!Array.isArray(items)) return `Backup ${label} must be an array.`;
  for (const item of items) {
    if (!isPlainObject(item)) return `Backup ${label} contains an invalid entry.`;
    if (typeof item.id !== 'string' || !item.id.trim()) {
      return `Backup ${label} entry is missing a valid id.`;
    }
    const nestedOwner =
      typeof item.ownerUid === 'string'
        ? item.ownerUid
        : typeof item.ownerId === 'string'
          ? item.ownerId
          : null;
    if (nestedOwner && nestedOwner !== expectedOwnerUid) {
      return `Backup ${label} contains a record belonging to another user.`;
    }
  }
  return null;
}

export async function verifyBackupEnvelope(
  raw: unknown,
  expectedOwnerUid: string
): Promise<
  | { ok: true; envelope: MemoryBackupEnvelope }
  | { ok: false; error: string }
> {
  if (!isPlainObject(raw)) {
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
  if (!isPlainObject(env.payload)) {
    return { ok: false, error: 'Backup payload structure is incomplete.' };
  }

  const memErr = validatePersonalArray(env.payload.memories, expectedOwnerUid, 'memories');
  if (memErr) return { ok: false, error: memErr };
  const lessonErr = validatePersonalArray(env.payload.lessons, expectedOwnerUid, 'lessons');
  if (lessonErr) return { ok: false, error: lessonErr };
  if (env.payload.inbox !== undefined) {
    const inboxErr = validatePersonalArray(env.payload.inbox, expectedOwnerUid, 'inbox');
    if (inboxErr) return { ok: false, error: inboxErr };
  }
  if (env.payload.deletedIds !== undefined) {
    if (!Array.isArray(env.payload.deletedIds) || env.payload.deletedIds.some((id) => typeof id !== 'string')) {
      return { ok: false, error: 'Backup deletedIds must be an array of strings.' };
    }
  }

  if (env.payload.unifiedMemory !== undefined) {
    const um = env.payload.unifiedMemory;
    if (!isPlainObject(um)) {
      return { ok: false, error: 'Backup unifiedMemory payload is malformed.' };
    }
    if (typeof um.userId === 'string' && um.userId !== expectedOwnerUid) {
      return { ok: false, error: 'Backup unifiedMemory owner UID mismatch.' };
    }
    if (um.episodic !== undefined && !Array.isArray(um.episodic)) {
      return { ok: false, error: 'Backup unifiedMemory episodic field must be an array.' };
    }
  }

  if (env.payload.mistakeMemory !== undefined) {
    const mm = env.payload.mistakeMemory;
    if (!isPlainObject(mm)) {
      return { ok: false, error: 'Backup mistakeMemory payload is malformed.' };
    }
    if (typeof mm.userId === 'string' && mm.userId !== expectedOwnerUid) {
      return { ok: false, error: 'Backup mistakeMemory owner UID mismatch.' };
    }
    if (mm.records !== undefined && !Array.isArray(mm.records)) {
      return { ok: false, error: 'Backup mistakeMemory records must be an array.' };
    }
  }

  if (env.payload.learningHub !== undefined) {
    const lh = env.payload.learningHub;
    if (!isPlainObject(lh)) {
      return { ok: false, error: 'Backup learningHub payload is malformed.' };
    }
    if (typeof lh.uid === 'string' && lh.uid !== expectedOwnerUid) {
      return { ok: false, error: 'Backup learningHub owner UID mismatch.' };
    }
    if (!Array.isArray(lh.playlists)) {
      return { ok: false, error: 'Backup learningHub playlists must be an array.' };
    }
    for (const pl of lh.playlists) {
      if (!isPlainObject(pl) || typeof pl.id !== 'string' || typeof pl.title !== 'string' || !Array.isArray(pl.lectures)) {
        return { ok: false, error: 'Backup learningHub contains a malformed playlist entry.' };
      }
    }
  }

  const computed = await computeSha256Hex(JSON.stringify(env.payload));
  if (computed !== env.checksum) {
    return { ok: false, error: 'Backup SHA-256 checksum mismatch — file may be corrupted or modified.' };
  }
  return { ok: true, envelope: env as MemoryBackupEnvelope };
}
