/**
 * Personal Memory OS — Memory Gatekeeper Engine (Zero AI)
 * Application-level validation & security checkpoint executed BEFORE any Firestore write,
 * Drive export, or Drive import.
 *
 * IMPORTANT: Client-side Gatekeeper complements — never replaces — Firestore Security Rules.
 */

export type GatekeeperDecision =
  | 'ALLOWED'
  | 'REJECTED'
  | 'DUPLICATE'
  | 'CONFLICT'
  | 'INVALID_SCHEMA'
  | 'UNAUTHORIZED'
  | 'SIZE_LIMIT_EXCEEDED'
  | 'NEEDS_USER_ACTION';

export type GatekeeperRecordType = 'memory' | 'mistake' | 'lesson' | 'inbox' | 'review_schedule' | 'archive_ref';

export interface GatekeeperAuditEntry {
  id: string;
  decision: GatekeeperDecision;
  recordType: GatekeeperRecordType;
  recordId: string;
  reason: string;
  timestamp: string;
}

export interface GatekeeperCheckResult {
  decision: GatekeeperDecision;
  allowed: boolean;
  reason: string;
  sizeBytes: number;
}

const MAX_RECORD_BYTES = 131_072; // 128 KB safe cap per document
const SUPPORTED_SCHEMA_VERSIONS = new Set([1, 2]);
const AUDIT_STORAGE_PREFIX = 'ff_memory_gk_audit_v1_';

export function validateRecordForWrite(params: {
  authenticatedUid: string | null | undefined;
  recordType: GatekeeperRecordType;
  record: unknown;
  existingById?: { updatedAt?: string; version?: number; contentHash?: string } | null;
  incomingContentHash?: string;
}): GatekeeperCheckResult {
  // 1. Authenticated session check
  if (!params.authenticatedUid || !params.authenticatedUid.trim()) {
    return {
      decision: 'UNAUTHORIZED',
      allowed: false,
      reason: 'User is not authenticated.',
      sizeBytes: 0,
    };
  }

  // 2. Basic object check
  if (!params.record || typeof params.record !== 'object' || Array.isArray(params.record)) {
    return {
      decision: 'INVALID_SCHEMA',
      allowed: false,
      reason: 'Record must be a non-null JSON object.',
      sizeBytes: 0,
    };
  }

  const rec = params.record as Record<string, unknown>;

  // 3. Required ID check
  if (typeof rec.id !== 'string' || !rec.id.trim()) {
    return {
      decision: 'INVALID_SCHEMA',
      allowed: false,
      reason: 'Missing required string field: id.',
      sizeBytes: 0,
    };
  }

  // 4. Owner UID match (never trust arbitrary UID from UI or backup)
  if (typeof rec.ownerUid !== 'string' || rec.ownerUid !== params.authenticatedUid) {
    return {
      decision: 'UNAUTHORIZED',
      allowed: false,
      reason: 'Record ownerUid does not match the authenticated user.',
      sizeBytes: 0,
    };
  }

  // 5. Schema version check
  const schemaVersion = typeof rec.schemaVersion === 'number' ? rec.schemaVersion : 1;
  if (!SUPPORTED_SCHEMA_VERSIONS.has(schemaVersion)) {
    return {
      decision: 'INVALID_SCHEMA',
      allowed: false,
      reason: `Unsupported schemaVersion: ${schemaVersion}.`,
      sizeBytes: 0,
    };
  }

  // 6. Required title check for memories/lessons/mistakes
  if (
    (params.recordType === 'memory' || params.recordType === 'lesson' || params.recordType === 'mistake') &&
    (typeof rec.title !== 'string' || !rec.title.trim())
  ) {
    return {
      decision: 'REJECTED',
      allowed: false,
      reason: 'Missing required field: title.',
      sizeBytes: 0,
    };
  }

  // 7. Payload size guard (prevents oversized Firestore docs)
  const serialized = JSON.stringify(rec);
  const sizeBytes = new TextEncoder().encode(serialized).length;
  if (sizeBytes > MAX_RECORD_BYTES) {
    return {
      decision: 'SIZE_LIMIT_EXCEEDED',
      allowed: false,
      reason: `Record exceeds ${MAX_RECORD_BYTES} byte limit (${sizeBytes} bytes).`,
      sizeBytes,
    };
  }

  // 8. Duplicate / Conflict check against existing record
  if (params.existingById) {
    if (
      params.incomingContentHash &&
      params.existingById.contentHash &&
      params.incomingContentHash === params.existingById.contentHash
    ) {
      return {
        decision: 'DUPLICATE',
        allowed: false,
        reason: 'Identical record already exists (same ID and checksum).',
        sizeBytes,
      };
    }

    const existingVer = params.existingById.version ?? 0;
    const incomingVer = typeof rec.version === 'number' ? rec.version : 0;
    if (
      params.existingById.updatedAt &&
      typeof rec.updatedAt === 'string' &&
      params.existingById.updatedAt > rec.updatedAt &&
      incomingVer <= existingVer
    ) {
      return {
        decision: 'CONFLICT',
        allowed: false,
        reason: 'Existing record is newer than incoming update; refusing silent overwrite.',
        sizeBytes,
      };
    }
  }

  return {
    decision: 'ALLOWED',
    allowed: true,
    reason: 'Record passed all Gatekeeper checks.',
    sizeBytes,
  };
}

export function loadGatekeeperAuditLog(uid?: string | null): GatekeeperAuditEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${AUDIT_STORAGE_PREFIX}${uid || 'usr_guest'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendGatekeeperAuditLog(
  uid: string | null | undefined,
  entry: Omit<GatekeeperAuditEntry, 'id' | 'timestamp'>
): GatekeeperAuditEntry[] {
  const prev = loadGatekeeperAuditLog(uid);
  const next: GatekeeperAuditEntry[] = [
    {
      ...entry,
      id: `gka_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
    },
    ...prev,
  ].slice(0, 100);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${AUDIT_STORAGE_PREFIX}${uid || 'usr_guest'}`, JSON.stringify(next));
    } catch {
      // ignore quota error
    }
  }
  return next;
}
