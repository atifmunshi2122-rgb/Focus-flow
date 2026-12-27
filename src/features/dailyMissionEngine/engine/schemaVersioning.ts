/**
 * FocusFlow Life OS — Explicit Non-Destructive Schema Versioning
 *
 * Wraps persisted local metadata in versioned envelopes with backward-compatible
 * reads for legacy unversioned (v0) and v1 records, safe defaults, unknown-future-version
 * read-only protection, and documented rollback helpers.
 *
 * Zero new Firestore collections introduced.
 */

export const MISSION_METADATA_SCHEMA_VERSION = 2;

export interface VersionedEnvelope<T> {
  schemaVersion: number;
  updatedAt: string;
  migratedFrom?: number;
  payload: T;
}

export interface DecodeResult<T> {
  status: 'current' | 'migrated_legacy' | 'future_version_readonly' | 'default_fallback';
  schemaVersion: number;
  data: T;
}

export function encodeVersionedMetadata<T>(
  payload: T,
  schemaVersion: number = MISSION_METADATA_SCHEMA_VERSION,
  nowIso: string = new Date().toISOString()
): VersionedEnvelope<T> {
  return {
    schemaVersion,
    updatedAt: nowIso,
    payload,
  };
}

/**
 * Backward-compatible, non-destructive decoder:
 * - Parses v2 envelopes directly.
 * - Upgrades legacy unversioned (v0) or v1 objects cleanly via `mergeDefaults` / `migrate`.
 * - Preserves safety on unknown future versions without crashing or wiping stored data.
 */
export function decodeVersionedMetadata<T>(params: {
  raw: string | null | undefined;
  defaults: T;
  migrate?: (oldData: unknown, fromVersion: number) => T;
  currentVersion?: number;
}): DecodeResult<T> {
  const { raw, defaults, migrate, currentVersion = MISSION_METADATA_SCHEMA_VERSION } = params;
  if (!raw) {
    return { status: 'default_fallback', schemaVersion: currentVersion, data: defaults };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { status: 'default_fallback', schemaVersion: currentVersion, data: defaults };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { status: 'default_fallback', schemaVersion: currentVersion, data: defaults };
  }

  const obj = parsed as Record<string, unknown>;
  const hasEnvelope = typeof obj.schemaVersion === 'number' && 'payload' in obj;

  if (!hasEnvelope) {
    // Legacy v0 unversioned object: migrate non-destructively with safe defaults
    const data = migrate ? migrate(parsed, 0) : ({ ...defaults, ...obj } as T);
    return { status: 'migrated_legacy', schemaVersion: 0, data };
  }

  const foundVersion = obj.schemaVersion as number;
  if (foundVersion > currentVersion) {
    // Unknown newer schema: return payload merged safely as read-only fallback (never crash/wipe!)
    const safePayload =
      obj.payload && typeof obj.payload === 'object' && !Array.isArray(obj.payload)
        ? ({ ...defaults, ...(obj.payload as Partial<T>) } as T)
        : defaults;
    return { status: 'future_version_readonly', schemaVersion: foundVersion, data: safePayload };
  }

  if (foundVersion < currentVersion) {
    const data = migrate
      ? migrate(obj.payload, foundVersion)
      : ({ ...defaults, ...(obj.payload as Partial<T>) } as T);
    return { status: 'migrated_legacy', schemaVersion: foundVersion, data };
  }

  const payload =
    obj.payload && typeof obj.payload === 'object' && !Array.isArray(obj.payload)
      ? ({ ...defaults, ...(obj.payload as Partial<T>) } as T)
      : defaults;
  return { status: 'current', schemaVersion: currentVersion, data: payload };
}

/**
 * Clean rollback helper converting a v2 envelope back to an unversioned legacy v1 shape
 * without losing user fields.
 */
export function unwrapForRollback<T>(envelope: VersionedEnvelope<T>): T {
  return envelope.payload;
}
