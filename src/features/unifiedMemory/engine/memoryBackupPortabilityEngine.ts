import { rebuildMetaMemoryIndex } from './metaMemoryEngine.ts';
import {
  governMemoryOperation,
  flushGovernedOfflineQueue,
  type MemoryBudgetGovernorState,
} from './memoryBudgetGovernor.ts';
import type {
  EncryptedMemoryBackupEnvelope,
  MemoryBackupCategory,
  MemoryImportPreviewResult,
  MemoryRecoveryMode,
  MemoryRestoreExecutionResult,
  UnifiedMemoryBackupArchive,
  UnifiedMemoryStore,
} from '../types/memoryIntelligence.types.ts';

export const CURRENT_BACKUP_SCHEMA_VERSION = 2;
const MAX_ARCHIVE_BYTES = 5 * 1024 * 1024;

export const ALL_BACKUP_CATEGORIES: MemoryBackupCategory[] = [
  'personal',
  'learning',
  'mistake',
  'success',
  'long_term',
  'episodic',
  'procedural',
  'reference',
  'reflections',
  'relationships',
];

const SECRET_VALUE_REGEX =
  /(bearer\s+[a-z0-9\-._~+/]+=*|sk-[a-z0-9]{16,}|aiza[0-9a-z\-_]{20,}|ghp_[a-z0-9]{20,}|-----begin [a-z ]*private key-----)/i;

function hashString(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function containsDangerousKeys(obj: unknown, depth = 0): boolean {
  if (depth > 20 || obj === null || typeof obj !== 'object') return false;
  if (Array.isArray(obj)) {
    return obj.some((item) => containsDangerousKeys(item, depth + 1));
  }
  for (const key of Object.keys(obj as Record<string, unknown>)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return true;
    }
    if (containsDangerousKeys((obj as Record<string, unknown>)[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

function stripSecretsFromRecord<T>(value: T): T | null {
  const serialized = JSON.stringify(value);
  if (SECRET_VALUE_REGEX.test(serialized)) {
    return null;
  }
  return JSON.parse(serialized) as T;
}

function computeArchiveChecksum(
  ownerUid: string,
  schemaVersion: number,
  records: UnifiedMemoryBackupArchive['records']
): string {
  return hashString(JSON.stringify({ ownerUid, schemaVersion, records }));
}

/* -------------------------------------------------------------------------- */
/* 1. SELECTIVE MEMORY EXPORT                                                 */
/* -------------------------------------------------------------------------- */

export interface ExportMemoryBackupOptions {
  categories?: MemoryBackupCategory[];
  governor?: MemoryBudgetGovernorState;
  nowIso?: string;
}

export function exportUnifiedMemoryBackup(
  store: UnifiedMemoryStore,
  actorUid: string,
  options: ExportMemoryBackupOptions = {}
): UnifiedMemoryBackupArchive {
  if (actorUid !== store.userId) {
    throw new Error('Cross-user export denied.');
  }

  const nowIso = options.nowIso ?? new Date().toISOString();
  const selectedCategories =
    options.categories && options.categories.length > 0
      ? Array.from(new Set(options.categories))
      : [...ALL_BACKUP_CATEGORIES];

  const records: UnifiedMemoryBackupArchive['records'] = {};
  const recordCounts: Partial<Record<MemoryBackupCategory, number>> = {};
  const tombstones = store.deletedTombstones ?? {};

  const filterAndSanitizeMap = <T extends Record<string, unknown>>(
    source: Record<string, T> | undefined,
    predicate?: (item: T) => boolean
  ): Record<string, T> => {
    const out: Record<string, T> = {};
    for (const [id, item] of Object.entries(source ?? {})) {
      if (tombstones[id]) continue;
      if (predicate && !predicate(item)) continue;
      const clean = stripSecretsFromRecord(item);
      if (clean) out[id] = clean;
    }
    return out;
  };

  for (const cat of selectedCategories) {
    if (cat === 'personal') {
      records.personal = filterAndSanitizeMap(store.semantic as Record<string, any>);
      recordCounts.personal = Object.keys(records.personal).length;
    } else if (cat === 'learning') {
      records.learning = filterAndSanitizeMap(store.learning as Record<string, any>);
      recordCounts.learning = Object.keys(records.learning).length;
    } else if (cat === 'mistake') {
      records.mistake = filterAndSanitizeMap(
        store.mistakeContexts?.fingerprints as Record<string, any> | undefined
      );
      recordCounts.mistake = Object.keys(records.mistake).length;
    } else if (cat === 'success') {
      records.success = filterAndSanitizeMap(store.successMemories as Record<string, any> | undefined);
      recordCounts.success = Object.keys(records.success).length;
    } else if (cat === 'long_term') {
      records.long_term = filterAndSanitizeMap(store.longTerm as Record<string, any>);
      recordCounts.long_term = Object.keys(records.long_term).length;
    } else if (cat === 'episodic') {
      records.episodic = store.episodic
        .map((e) => stripSecretsFromRecord(e))
        .filter((e): e is NonNullable<typeof e> => Boolean(e));
      recordCounts.episodic = records.episodic.length;
    } else if (cat === 'procedural') {
      records.procedural = filterAndSanitizeMap(
        store.proceduralMemories as Record<string, any> | undefined,
        (p) => p.status !== 'deleted'
      );
      recordCounts.procedural = Object.keys(records.procedural).length;
    } else if (cat === 'reference') {
      records.reference = filterAndSanitizeMap(
        store.referenceMemories as Record<string, any> | undefined,
        (r) => r.status !== 'deleted'
      );
      recordCounts.reference = Object.keys(records.reference).length;
    } else if (cat === 'reflections') {
      records.reflections = filterAndSanitizeMap(
        store.reflections as Record<string, any> | undefined,
        (r) =>
          !r.deleted &&
          (r.saved || r.insights.some((i: { status: string }) => i.status === 'confirmed'))
      );
      recordCounts.reflections = Object.keys(records.reflections).length;
    } else if (cat === 'relationships') {
      records.relationships = filterAndSanitizeMap(
        store.relationshipMemories as Record<string, any> | undefined,
        (rel) => rel.status !== 'deleted'
      );
      recordCounts.relationships = Object.keys(records.relationships).length;
    }
  }

  const localOnlyUnsyncedIds = (options.governor?.offlineQueue ?? [])
    .filter((q) => q.status !== 'synced')
    .map((q) => q.syncId);

  const checksum = computeArchiveChecksum(
    store.userId,
    CURRENT_BACKUP_SCHEMA_VERSION,
    records
  );

  return {
    manifest: {
      archiveId: `bk_${hashString(`${store.userId}:${nowIso}:${checksum}`)}`,
      schemaVersion: CURRENT_BACKUP_SCHEMA_VERSION,
      exportedAt: nowIso,
      ownerUid: store.userId,
      selectedCategories,
      recordCounts,
      checksum,
      encrypted: false,
      isAuthoritativeCloudBackup: false,
      localOnlyUnsyncedIds,
    },
    records,
  };
}

/* -------------------------------------------------------------------------- */
/* 2. OPTIONAL CLIENT-SIDE ENCRYPTION (WEB CRYPTO AES-GCM + PBKDF2)           */
/* -------------------------------------------------------------------------- */

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptMemoryBackupArchive(
  archive: UnifiedMemoryBackupArchive,
  password: string
): Promise<EncryptedMemoryBackupEnvelope> {
  if (!password || password.length < 6) {
    throw new Error('Encryption password must be at least 6 characters.');
  }
  const iterations = 100_000;
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(password, salt, iterations);
  const plaintext = new TextEncoder().encode(
    JSON.stringify({
      ...archive,
      manifest: { ...archive.manifest, encrypted: true },
    })
  );
  const cipherBuf = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plaintext
  );
  return {
    format: 'focusflow_encrypted_memory_backup_v1',
    algorithm: 'AES-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations,
    saltBase64: toBase64(salt),
    ivBase64: toBase64(iv),
    ciphertextBase64: toBase64(new Uint8Array(cipherBuf)),
    ownerUid: archive.manifest.ownerUid,
    exportedAt: archive.manifest.exportedAt,
  };
}

export async function decryptMemoryBackupArchive(
  envelope: EncryptedMemoryBackupEnvelope,
  password: string
): Promise<UnifiedMemoryBackupArchive> {
  if (envelope.format !== 'focusflow_encrypted_memory_backup_v1') {
    throw new Error('Unsupported encrypted backup format.');
  }
  const salt = fromBase64(envelope.saltBase64);
  const iv = fromBase64(envelope.ivBase64);
  const ciphertext = fromBase64(envelope.ciphertextBase64);
  const key = await deriveAesKey(password, salt, envelope.iterations);
  try {
    const plainBuf = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as UnifiedMemoryBackupArchive;
    return parsed;
  } catch {
    throw new Error('Decryption failed: incorrect password or corrupted encrypted archive.');
  }
}

/* -------------------------------------------------------------------------- */
/* 3. SCHEMA MIGRATION, IMPORT PREVIEW & SAFE RESTORE                         */
/* -------------------------------------------------------------------------- */

export function migrateBackupArchiveIfNeeded(
  archive: UnifiedMemoryBackupArchive
): { archive: UnifiedMemoryBackupArchive; unsupported: boolean } {
  const ver = archive?.manifest?.schemaVersion;
  if (typeof ver !== 'number' || ver < 1 || ver > CURRENT_BACKUP_SCHEMA_VERSION) {
    return { archive, unsupported: true };
  }
  if (ver === 1) {
    // Migrate v1 -> v2 deterministically
    const migratedRecords = { ...archive.records };
    const checksum = computeArchiveChecksum(
      archive.manifest.ownerUid,
      CURRENT_BACKUP_SCHEMA_VERSION,
      migratedRecords
    );
    return {
      unsupported: false,
      archive: {
        manifest: {
          ...archive.manifest,
          schemaVersion: CURRENT_BACKUP_SCHEMA_VERSION,
          checksum,
          isAuthoritativeCloudBackup: false,
          localOnlyUnsyncedIds: archive.manifest.localOnlyUnsyncedIds ?? [],
        },
        records: migratedRecords,
      },
    };
  }
  return { archive, unsupported: false };
}

export function previewUnifiedMemoryImport(
  store: UnifiedMemoryStore,
  actorUid: string,
  rawArchive: UnifiedMemoryBackupArchive,
  options: { allowDeviceMigrationFromUid?: string } = {}
): MemoryImportPreviewResult {
  const rawStr = JSON.stringify(rawArchive);
  if (rawStr.length > MAX_ARCHIVE_BYTES || containsDangerousKeys(rawArchive)) {
    return {
      valid: false,
      integrityValid: false,
      ownershipValid: false,
      unsupportedSchemaVersion: false,
      requiresExplicitConfirmation: true,
      newRecords: 0,
      existingDuplicates: 0,
      conflictingRecords: [],
      invalidRecords: 1,
      missingSourceRefs: [],
      errorReason: 'Archive failed size or security validation.',
    };
  }

  const migrated = migrateBackupArchiveIfNeeded(rawArchive);
  if (migrated.unsupported) {
    return {
      valid: false,
      integrityValid: false,
      ownershipValid: false,
      unsupportedSchemaVersion: true,
      requiresExplicitConfirmation: true,
      newRecords: 0,
      existingDuplicates: 0,
      conflictingRecords: [],
      invalidRecords: 0,
      missingSourceRefs: [],
      errorReason: `Unsupported schema version: ${rawArchive?.manifest?.schemaVersion}`,
    };
  }

  const archive = migrated.archive;
  const expectedChecksum = computeArchiveChecksum(
    archive.manifest.ownerUid,
    archive.manifest.schemaVersion,
    archive.records
  );
  const integrityValid =
    rawArchive.manifest.schemaVersion === 1
      ? true
      : expectedChecksum === archive.manifest.checksum;

  const expectedOwner = options.allowDeviceMigrationFromUid ?? actorUid;
  const ownershipValid =
    actorUid === store.userId && archive.manifest.ownerUid === expectedOwner;

  if (!integrityValid || !ownershipValid) {
    return {
      valid: false,
      integrityValid,
      ownershipValid,
      unsupportedSchemaVersion: false,
      requiresExplicitConfirmation: true,
      newRecords: 0,
      existingDuplicates: 0,
      conflictingRecords: [],
      invalidRecords: 0,
      missingSourceRefs: [],
      errorReason: !integrityValid
        ? 'Archive integrity checksum mismatch.'
        : 'Cross-user archive ownership mismatch.',
    };
  }

  let newRecords = 0;
  let existingDuplicates = 0;
  const conflictingRecords: MemoryImportPreviewResult['conflictingRecords'] = [];
  const missingSourceRefs: string[] = [];

  for (const [id, pref] of Object.entries(archive.records.personal ?? {})) {
    const existing = store.semantic[id];
    if (!existing) {
      newRecords += 1;
    } else if (existing.value === pref.value && existing.status === pref.status) {
      existingDuplicates += 1;
    } else if (
      existing.status === 'confirmed' &&
      existing.updatedAt > pref.updatedAt
    ) {
      conflictingRecords.push({
        category: 'personal',
        recordId: id,
        reason: 'Local confirmed preference is newer than backup value.',
      });
    } else {
      newRecords += 1;
    }
  }

  for (const [id] of Object.entries(archive.records.learning ?? {})) {
    if (store.learning[id]) existingDuplicates += 1;
    else newRecords += 1;
  }

  for (const ev of archive.records.episodic ?? []) {
    if (store.episodic.some((e) => e.eventId === ev.eventId)) existingDuplicates += 1;
    else newRecords += 1;
  }

  for (const [id, lt] of Object.entries(archive.records.long_term ?? {})) {
    if (lt.sourceEventIds.length === 0) missingSourceRefs.push(id);
    if (store.longTerm[id]) existingDuplicates += 1;
    else newRecords += 1;
  }

  for (const [id] of Object.entries(archive.records.mistake ?? {})) {
    if (store.mistakeContexts?.fingerprints[id]) existingDuplicates += 1;
    else newRecords += 1;
  }
  for (const [id] of Object.entries(archive.records.success ?? {})) {
    if (store.successMemories?.[id]) existingDuplicates += 1;
    else newRecords += 1;
  }
  for (const [id] of Object.entries(archive.records.procedural ?? {})) {
    if (store.proceduralMemories?.[id]) existingDuplicates += 1;
    else newRecords += 1;
  }
  for (const [id] of Object.entries(archive.records.reference ?? {})) {
    if (store.referenceMemories?.[id]) existingDuplicates += 1;
    else newRecords += 1;
  }
  for (const [id] of Object.entries(archive.records.relationships ?? {})) {
    if (store.relationshipMemories?.[id]) existingDuplicates += 1;
    else newRecords += 1;
  }

  return {
    valid: true,
    integrityValid: true,
    ownershipValid: true,
    unsupportedSchemaVersion: false,
    requiresExplicitConfirmation: true,
    newRecords,
    existingDuplicates,
    conflictingRecords,
    invalidRecords: 0,
    missingSourceRefs,
  };
}

export interface RestoreExecutionOptions {
  confirmed: boolean;
  mode: MemoryRecoveryMode;
  selectedCategories?: MemoryBackupCategory[];
  selectedRecordIds?: string[];
  allowDeviceMigrationFromUid?: string;
  governor?: MemoryBudgetGovernorState;
  batchLimit?: number;
  nowIso?: string;
}

export function applyUnifiedMemoryRestore(
  store: UnifiedMemoryStore,
  actorUid: string,
  rawArchive: UnifiedMemoryBackupArchive,
  options: RestoreExecutionOptions
): MemoryRestoreExecutionResult {
  const nowIso = options.nowIso ?? new Date().toISOString();

  if (options.mode === 'local_cache_rebuild') {
    const idx = rebuildMetaMemoryIndex(store, nowIso);
    return {
      applied: true,
      interrupted: false,
      mode: 'local_cache_rebuild',
      restoredCount: 0,
      skippedDuplicateCount: 0,
      skippedOlderConflictCount: 0,
      pendingRemainingCount: 0,
      rebuiltLocalIndexCount: Object.keys(idx.indexByMemoryId).length,
      authoritativeCloudConfirmed: false,
    };
  }

  if (options.mode === 'pending_sync_recovery' && options.governor) {
    const flushed = flushGovernedOfflineQueue(
      options.governor,
      () => true,
      () => true
    );
    return {
      applied: flushed.synced > 0,
      interrupted: flushed.circuitOpen,
      mode: 'pending_sync_recovery',
      restoredCount: flushed.synced,
      skippedDuplicateCount: 0,
      skippedOlderConflictCount: 0,
      pendingRemainingCount: flushed.pending,
      rebuiltLocalIndexCount: 0,
      authoritativeCloudConfirmed: flushed.synced > 0 && !flushed.circuitOpen,
    };
  }

  if (!options.confirmed) {
    return {
      applied: false,
      interrupted: false,
      mode: options.mode,
      restoredCount: 0,
      skippedDuplicateCount: 0,
      skippedOlderConflictCount: 0,
      pendingRemainingCount: 0,
      rebuiltLocalIndexCount: 0,
      authoritativeCloudConfirmed: false,
      errorReason: 'Explicit user confirmation is required before applying restore.',
    };
  }

  const preview = previewUnifiedMemoryImport(store, actorUid, rawArchive, {
    allowDeviceMigrationFromUid: options.allowDeviceMigrationFromUid,
  });
  if (!preview.valid) {
    return {
      applied: false,
      interrupted: false,
      mode: options.mode,
      restoredCount: 0,
      skippedDuplicateCount: 0,
      skippedOlderConflictCount: 0,
      pendingRemainingCount: 0,
      rebuiltLocalIndexCount: 0,
      authoritativeCloudConfirmed: false,
      errorReason: preview.errorReason,
    };
  }

  const archive = migrateBackupArchiveIfNeeded(rawArchive).archive;
  const allowCategory = (cat: MemoryBackupCategory) =>
    options.mode !== 'selected_categories' ||
    !options.selectedCategories ||
    options.selectedCategories.includes(cat);
  const allowRecord = (id: string) =>
    options.mode !== 'selected_records' ||
    !options.selectedRecordIds ||
    options.selectedRecordIds.includes(id);

  let restoredCount = 0;
  let skippedDuplicateCount = 0;
  let skippedOlderConflictCount = 0;
  let processedInBatch = 0;
  const batchLimit = options.batchLimit ?? 1000;
  let interrupted = false;

  const canWriteNext = (id: string, cat: MemoryBackupCategory): boolean => {
    if (processedInBatch >= batchLimit) {
      interrupted = true;
      return false;
    }
    if (options.governor) {
      const dec = governMemoryOperation(options.governor, {
        kind: 'write',
        moduleId: 'backup_restore',
        category: cat,
        priorityClass: cat === 'personal' ? 'essential' : 'important',
        userId: actorUid,
        idempotencyKey: `restore:${archive.manifest.archiveId}:${cat}:${id}`,
        estimatedBytes: 256,
      });
      if (!dec.allowed) {
        if (dec.deferred) interrupted = true;
        return false;
      }
    }
    processedInBatch += 1;
    return true;
  };

  if (allowCategory('personal')) {
    for (const [id, pref] of Object.entries(archive.records.personal ?? {})) {
      if (!allowRecord(id)) continue;
      const existing = store.semantic[id];
      if (existing && existing.status === 'confirmed' && existing.updatedAt >= pref.updatedAt) {
        if (existing.value === pref.value) skippedDuplicateCount += 1;
        else skippedOlderConflictCount += 1;
        continue;
      }
      if (!canWriteNext(id, 'personal')) break;
      store.semantic[id] = { ...pref, userId: store.userId };
      restoredCount += 1;
    }
  }

  if (!interrupted && allowCategory('learning')) {
    for (const [id, item] of Object.entries(archive.records.learning ?? {})) {
      if (!allowRecord(id)) continue;
      if (store.learning[id]) {
        skippedDuplicateCount += 1;
        continue;
      }
      if (!canWriteNext(id, 'learning')) break;
      store.learning[id] = { ...item, userId: store.userId };
      restoredCount += 1;
    }
  }

  if (!interrupted && allowCategory('episodic')) {
    const existingIds = new Set(store.episodic.map((e) => e.eventId));
    for (const ev of archive.records.episodic ?? []) {
      if (!allowRecord(ev.eventId)) continue;
      if (existingIds.has(ev.eventId)) {
        skippedDuplicateCount += 1;
        continue;
      }
      if (!canWriteNext(ev.eventId, 'episodic')) break;
      store.episodic.push({ ...ev, userId: store.userId });
      existingIds.add(ev.eventId);
      restoredCount += 1;
    }
  }

  if (!interrupted && allowCategory('long_term')) {
    for (const [id, lt] of Object.entries(archive.records.long_term ?? {})) {
      if (!allowRecord(id)) continue;
      if (store.longTerm[id]) {
        skippedDuplicateCount += 1;
        continue;
      }
      if (!canWriteNext(id, 'long_term')) break;
      store.longTerm[id] = { ...lt, userId: store.userId };
      restoredCount += 1;
    }
  }

  if (!interrupted && allowCategory('mistake')) {
    if (!store.mistakeContexts) store.mistakeContexts = { fingerprints: {}, nearMisses: [] };
    for (const [id, fp] of Object.entries(archive.records.mistake ?? {})) {
      if (!allowRecord(id)) continue;
      if (store.mistakeContexts.fingerprints[id]) {
        skippedDuplicateCount += 1;
        continue;
      }
      if (!canWriteNext(id, 'mistake')) break;
      store.mistakeContexts.fingerprints[id] = fp;
      restoredCount += 1;
    }
  }

  if (!interrupted && allowCategory('success')) {
    if (!store.successMemories) store.successMemories = {};
    for (const [id, suc] of Object.entries(archive.records.success ?? {})) {
      if (!allowRecord(id)) continue;
      if (store.successMemories[id]) {
        skippedDuplicateCount += 1;
        continue;
      }
      if (!canWriteNext(id, 'success')) break;
      store.successMemories[id] = suc;
      restoredCount += 1;
    }
  }

  if (!interrupted && allowCategory('procedural')) {
    if (!store.proceduralMemories) store.proceduralMemories = {};
    for (const [id, proc] of Object.entries(archive.records.procedural ?? {})) {
      if (!allowRecord(id)) continue;
      if (store.proceduralMemories[id]) {
        skippedDuplicateCount += 1;
        continue;
      }
      if (!canWriteNext(id, 'procedural')) break;
      store.proceduralMemories[id] = { ...proc, ownerId: store.userId };
      restoredCount += 1;
    }
  }

  if (!interrupted && allowCategory('reference')) {
    if (!store.referenceMemories) store.referenceMemories = {};
    for (const [id, ref] of Object.entries(archive.records.reference ?? {})) {
      if (!allowRecord(id)) continue;
      if (store.referenceMemories[id]) {
        skippedDuplicateCount += 1;
        continue;
      }
      if (!canWriteNext(id, 'reference')) break;
      store.referenceMemories[id] = { ...ref, ownerId: store.userId };
      restoredCount += 1;
    }
  }

  if (!interrupted && allowCategory('relationships')) {
    if (!store.relationshipMemories) store.relationshipMemories = {};
    for (const [id, rel] of Object.entries(archive.records.relationships ?? {})) {
      if (!allowRecord(id)) continue;
      if (store.relationshipMemories[id]) {
        skippedDuplicateCount += 1;
        continue;
      }
      if (!canWriteNext(id, 'relationships')) break;
      store.relationshipMemories[id] = { ...rel, ownerId: store.userId };
      restoredCount += 1;
    }
  }

  const rebuilt = rebuildMetaMemoryIndex(store, nowIso);
  store.version += 1;
  store.updatedAt = nowIso;

  const totalPreviewNew = preview.newRecords;
  const pendingRemainingCount = Math.max(0, totalPreviewNew - restoredCount);

  return {
    applied: restoredCount > 0,
    interrupted,
    mode: options.mode,
    restoredCount,
    skippedDuplicateCount,
    skippedOlderConflictCount,
    pendingRemainingCount,
    rebuiltLocalIndexCount: Object.keys(rebuilt.indexByMemoryId).length,
    authoritativeCloudConfirmed: false,
  };
}
