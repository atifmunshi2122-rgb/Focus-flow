import { rebuildMetaMemoryIndex } from './metaMemoryEngine.ts';
import {
  governMemoryOperation,
  flushGovernedOfflineQueue,
  type MemoryBudgetGovernorState,
} from './memoryBudgetGovernor.ts';
import type { MistakeMemoryStore } from '../../../types/mistakeMemory.ts';
import type { PersonalMemoryStore } from '../../personal-memory/types/personalMemory.ts';
import type { StoreMigrationCheckpoint } from './memoryPersistenceCoordinator.ts';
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

/* -------------------------------------------------------------------------- */
/* 4. PHASE 6 — MASTER BACKUP MANIFEST & CROSS-STORE RESTORE UNIFICATION      */
/* -------------------------------------------------------------------------- */

export const MASTER_BACKUP_SCHEMA_VERSION = 1;
export type MasterBackupStoreKind = 'personal' | 'mistake' | 'unified';
export const ALL_MASTER_BACKUP_STORES: readonly MasterBackupStoreKind[] = [
  'personal',
  'mistake',
  'unified',
] as const;

export interface MasterMemoryBackupManifest {
  archiveId: string;
  schemaVersion: number;
  exportedAt: string;
  ownerUid: string;
  includedStores: MasterBackupStoreKind[];
  missingStores: MasterBackupStoreKind[];
  /** Strictly false whenever any of personal, mistake, or unified is omitted */
  isCompleteBackup: boolean;
  completenessWarning: string | null;
  storeSchemaVersions: Partial<Record<MasterBackupStoreKind, number>>;
  storeChecksums: Partial<Record<MasterBackupStoreKind, string>>;
  masterChecksum: string;
  localOnlyUnsyncedIds: string[];
  migrationMetadata: Partial<Record<MasterBackupStoreKind, StoreMigrationCheckpoint | null>>;
  encrypted: boolean;
}

export interface MasterMemoryBackupArchive {
  format: 'focusflow_master_memory_backup_v1';
  manifest: MasterMemoryBackupManifest;
  personalMemory?: PersonalMemoryStore;
  mistakeMemory?: MistakeMemoryStore;
  unifiedMemory?: UnifiedMemoryBackupArchive;
}

export interface ExportMasterBackupInput {
  personalMemory?: PersonalMemoryStore | null;
  mistakeMemory?: MistakeMemoryStore | null;
  unifiedMemory?: UnifiedMemoryStore | null;
  migrationMetadata?: Partial<Record<MasterBackupStoreKind, StoreMigrationCheckpoint | null>>;
}

export interface ExportMasterBackupOptions {
  stores?: MasterBackupStoreKind[];
  unifiedCategories?: MemoryBackupCategory[];
  governor?: MemoryBudgetGovernorState;
  nowIso?: string;
}

function computeMasterChecksum(
  ownerUid: string,
  schemaVersion: number,
  storeChecksums: Partial<Record<MasterBackupStoreKind, string>>,
  includedStores: MasterBackupStoreKind[]
): string {
  return hashString(
    JSON.stringify({ ownerUid, schemaVersion, includedStores, storeChecksums })
  );
}

/**
 * Exports a unified Master Backup Archive spanning Personal Memory, Mistake Memory,
 * Unified Memory Intelligence (learning, long-term, reflections, relationships, etc.),
 * and migration metadata. Never reports `isCompleteBackup: true` if any store is missing.
 */
export function exportMasterMemoryBackup(
  input: ExportMasterBackupInput,
  actorUid: string,
  options: ExportMasterBackupOptions = {}
): MasterMemoryBackupArchive {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const requestedStores = new Set<MasterBackupStoreKind>(
    options.stores && options.stores.length > 0
      ? options.stores
      : [...ALL_MASTER_BACKUP_STORES]
  );

  const includedStores: MasterBackupStoreKind[] = [];
  const missingStores: MasterBackupStoreKind[] = [];
  const storeSchemaVersions: Partial<Record<MasterBackupStoreKind, number>> = {};
  const storeChecksums: Partial<Record<MasterBackupStoreKind, string>> = {};

  let personalPayload: PersonalMemoryStore | undefined;
  let mistakePayload: MistakeMemoryStore | undefined;
  let unifiedPayload: UnifiedMemoryBackupArchive | undefined;

  if (requestedStores.has('personal') && input.personalMemory) {
    const clean = stripSecretsFromRecord(input.personalMemory);
    if (clean) {
      personalPayload = clean;
      includedStores.push('personal');
      storeSchemaVersions.personal = clean.schemaVersion ?? 2;
      storeChecksums.personal = hashString(JSON.stringify(clean));
    } else {
      missingStores.push('personal');
    }
  } else {
    missingStores.push('personal');
  }

  if (requestedStores.has('mistake') && input.mistakeMemory) {
    if (input.mistakeMemory.userId && input.mistakeMemory.userId !== actorUid) {
      throw new Error('Cross-user Mistake Memory export denied.');
    }
    const clean = stripSecretsFromRecord(input.mistakeMemory);
    if (clean) {
      mistakePayload = clean;
      includedStores.push('mistake');
      storeSchemaVersions.mistake = clean.schemaVersion ?? 2;
      storeChecksums.mistake = hashString(JSON.stringify(clean));
    } else {
      missingStores.push('mistake');
    }
  } else {
    missingStores.push('mistake');
  }

  if (requestedStores.has('unified') && input.unifiedMemory) {
    unifiedPayload = exportUnifiedMemoryBackup(input.unifiedMemory, actorUid, {
      categories: options.unifiedCategories,
      governor: options.governor,
      nowIso,
    });
    includedStores.push('unified');
    storeSchemaVersions.unified = unifiedPayload.manifest.schemaVersion;
    storeChecksums.unified = unifiedPayload.manifest.checksum;
  } else {
    missingStores.push('unified');
  }

  const isCompleteBackup = missingStores.length === 0;
  const completenessWarning = isCompleteBackup
    ? null
    : `Partial backup: missing store(s): ${missingStores.join(', ')}.`;

  const localOnlyUnsyncedIds = Array.from(
    new Set([
      ...(unifiedPayload?.manifest.localOnlyUnsyncedIds ?? []),
      ...((options.governor?.offlineQueue ?? [])
        .filter((q) => q.status !== 'synced')
        .map((q) => q.syncId)),
    ])
  );

  const masterChecksum = computeMasterChecksum(
    actorUid,
    MASTER_BACKUP_SCHEMA_VERSION,
    storeChecksums,
    includedStores
  );

  return {
    format: 'focusflow_master_memory_backup_v1',
    manifest: {
      archiveId: `mbk_${hashString(`${actorUid}:${nowIso}:${masterChecksum}`)}`,
      schemaVersion: MASTER_BACKUP_SCHEMA_VERSION,
      exportedAt: nowIso,
      ownerUid: actorUid,
      includedStores,
      missingStores,
      isCompleteBackup,
      completenessWarning,
      storeSchemaVersions,
      storeChecksums,
      masterChecksum,
      localOnlyUnsyncedIds,
      migrationMetadata: input.migrationMetadata ?? {},
      encrypted: false,
    },
    personalMemory: personalPayload,
    mistakeMemory: mistakePayload,
    unifiedMemory: unifiedPayload,
  };
}

export interface MasterBackupVerificationResult {
  valid: boolean;
  integrityValid: boolean;
  ownershipValid: boolean;  
  isCompleteBackup: boolean;
  includedStores: MasterBackupStoreKind[];
  missingStores: MasterBackupStoreKind[];
  corruptedStores: MasterBackupStoreKind[];
  errors: string[];
}

export function verifyMasterMemoryBackup(
  archive: MasterMemoryBackupArchive,
  expectedOwnerUid?: string
): MasterBackupVerificationResult {
  const errors: string[] = [];
  const corruptedStores: MasterBackupStoreKind[] = [];

  if (!archive || archive.format !== 'focusflow_master_memory_backup_v1' || !archive.manifest) {
    return {
      valid: false,
      integrityValid: false,
      ownershipValid: false,
      isCompleteBackup: false,
      includedStores: [],
      missingStores: [...ALL_MASTER_BACKUP_STORES],
      corruptedStores: [],
      errors: ['Invalid master backup format or missing manifest.'],
    };
  }

  if (containsDangerousKeys(archive)) {
    return {
      valid: false,
      integrityValid: false,
      ownershipValid: false,
      isCompleteBackup: false,
      includedStores: [],
      missingStores: [...ALL_MASTER_BACKUP_STORES],
      corruptedStores: [],
      errors: ['Archive rejected due to unsafe keys.'],
    };
  }

  const { manifest } = archive;
  const ownershipValid = !expectedOwnerUid || manifest.ownerUid === expectedOwnerUid;
  if (!ownershipValid) {
    errors.push(`Owner mismatch: archive belongs to "${manifest.ownerUid}", not "${expectedOwnerUid}".`);
  }

  const actualIncluded: MasterBackupStoreKind[] = [];
  if (archive.personalMemory) {
    actualIncluded.push('personal');
    const actualHash = hashString(JSON.stringify(archive.personalMemory));
    if (manifest.storeChecksums.personal !== actualHash) {
      corruptedStores.push('personal');
      errors.push('Personal Memory checksum mismatch.');
    }
  } else if (manifest.includedStores.includes('personal')) {
    corruptedStores.push('personal');
    errors.push('Manifest claims Personal Memory is included, but payload is missing.');
  }

  if (archive.mistakeMemory) {
    actualIncluded.push('mistake');
    const actualHash = hashString(JSON.stringify(archive.mistakeMemory));
    if (manifest.storeChecksums.mistake !== actualHash) {
      corruptedStores.push('mistake');
      errors.push('Mistake Memory checksum mismatch.');
    }
  } else if (manifest.includedStores.includes('mistake')) {
    corruptedStores.push('mistake');
    errors.push('Manifest claims Mistake Memory is included, but payload is missing.');
  }

  if (archive.unifiedMemory) {
    actualIncluded.push('unified');
    const expectedUnified = computeArchiveChecksum(
      archive.unifiedMemory.manifest.ownerUid,
      archive.unifiedMemory.manifest.schemaVersion,
      archive.unifiedMemory.records
    );
    if (
      expectedUnified !== archive.unifiedMemory.manifest.checksum ||
      manifest.storeChecksums.unified !== archive.unifiedMemory.manifest.checksum
    ) {
      corruptedStores.push('unified');
      errors.push('Unified Memory checksum mismatch.');
    }
  } else if (manifest.includedStores.includes('unified')) {
    corruptedStores.push('unified');
    errors.push('Manifest claims Unified Memory is included, but payload is missing.');
  }

  const expectedMaster = computeMasterChecksum(
    manifest.ownerUid,
    manifest.schemaVersion,
    manifest.storeChecksums,
    manifest.includedStores
  );
  if (expectedMaster !== manifest.masterChecksum) {
    errors.push('Master manifest checksum mismatch.');
  }

  const missingStores = ALL_MASTER_BACKUP_STORES.filter((s) => !actualIncluded.includes(s));
  const isCompleteBackup = missingStores.length === 0;
  const integrityValid = corruptedStores.length === 0 && expectedMaster === manifest.masterChecksum;

  return {
    valid: integrityValid && ownershipValid && errors.length === 0,
    integrityValid,
    ownershipValid,
    isCompleteBackup,
    includedStores: actualIncluded,
    missingStores,
    corruptedStores,
    errors,
  };
}

export interface MasterRestoreTargets {
  personalMemory?: PersonalMemoryStore;
  mistakeMemory?: MistakeMemoryStore;
  unifiedMemory?: UnifiedMemoryStore;
}

export interface MasterRestoreStoreOutcome {
  storeKind: MasterBackupStoreKind;
  status: 'restored' | 'skipped_not_in_backup' | 'skipped_not_selected' | 'failed';
  restoredCount: number;
  skippedDuplicateCount: number;
  skippedNewerLocalConflictCount: number;
  error?: string;
}

export interface MasterMemoryRestoreResult {
  applied: boolean;
  partialFailure: boolean;
  isCompleteBackup: boolean;
  storeOutcomes: Record<MasterBackupStoreKind, MasterRestoreStoreOutcome>;
  personalMemory?: PersonalMemoryStore;
  mistakeMemory?: MistakeMemoryStore;
  unifiedMemory?: UnifiedMemoryStore;
  errors: string[];
}

export interface MasterRestoreOptions {
  confirmed: boolean;
  selectedStores?: MasterBackupStoreKind[];
  selectedUnifiedCategories?: MemoryBackupCategory[];
  governor?: MemoryBudgetGovernorState;
  nowIso?: string;
  /** Optional async persistence hooks per store to surface partial persistence failures truthfully */
  persistStore?: (storeKind: MasterBackupStoreKind, payload: unknown) => Promise<{ ok: boolean; error?: string }>;
}

/**
 * Restores a Master Memory Backup across Personal, Mistake, and Unified stores.
 * - Never silently overwrites newer local records.
 * - Supports store-level and category-level selection.
 * - Reports partial restore failures truthfully per store.
 */
export async function applyMasterMemoryRestore(
  targets: MasterRestoreTargets,
  actorUid: string,
  archive: MasterMemoryBackupArchive,
  options: MasterRestoreOptions
): Promise<MasterMemoryRestoreResult> {
  const verification = verifyMasterMemoryBackup(archive, actorUid);
  const defaultOutcome = (storeKind: MasterBackupStoreKind): MasterRestoreStoreOutcome => ({
    storeKind,
    status: 'skipped_not_in_backup',
    restoredCount: 0,
    skippedDuplicateCount: 0,
    skippedNewerLocalConflictCount: 0,
  });

  const storeOutcomes: Record<MasterBackupStoreKind, MasterRestoreStoreOutcome> = {
    personal: defaultOutcome('personal'),
    mistake: defaultOutcome('mistake'),
    unified: defaultOutcome('unified'),
  };

  if (!options.confirmed) {
    return {
      applied: false,
      partialFailure: false,
      isCompleteBackup: verification.isCompleteBackup,
      storeOutcomes,
      errors: ['Explicit user confirmation is required before applying master restore.'],
    };
  }

  if (!verification.valid) {
    return {
      applied: false,
      partialFailure: true,
      isCompleteBackup: verification.isCompleteBackup,
      storeOutcomes,
      errors: verification.errors,
    };
  }

  const selected = new Set<MasterBackupStoreKind>(
    options.selectedStores && options.selectedStores.length > 0
      ? options.selectedStores
      : [...ALL_MASTER_BACKUP_STORES]
  );
  const errors: string[] = [];
  const nowIso = options.nowIso ?? new Date().toISOString();

  let nextPersonal = targets.personalMemory;
  let nextMistake = targets.mistakeMemory;
  let nextUnified = targets.unifiedMemory;

  // 1. Personal Memory merge (never overwrite newer local memory items)
  if (!selected.has('personal')) {
    storeOutcomes.personal.status = 'skipped_not_selected';
  } else if (archive.personalMemory && targets.personalMemory) {
    const localById = new Map(targets.personalMemory.memories.map((m) => [m.id, m]));
    const mergedMemories = [...targets.personalMemory.memories];
    let restored = 0;
    let dupes = 0;
    let conflicts = 0;

    for (const incoming of archive.personalMemory.memories) {
      const existing = localById.get(incoming.id);
      if (!existing) {
        mergedMemories.push(incoming);
        localById.set(incoming.id, incoming);
        restored += 1;
      } else if (existing.updatedAt === incoming.updatedAt && existing.content === incoming.content) {
        dupes += 1;
      } else if (existing.updatedAt > incoming.updatedAt) {
        conflicts += 1;
      } else {
        const idx = mergedMemories.findIndex((m) => m.id === incoming.id);
        if (idx >= 0) mergedMemories[idx] = incoming;
        restored += 1;
      }
    }

    const candidatePersonal: PersonalMemoryStore = {
      ...targets.personalMemory,
      memories: mergedMemories,
      updatedAt: nowIso,
    };

    if (options.persistStore) {
      const pRes = await options.persistStore('personal', candidatePersonal);
      if (!pRes.ok) {
        storeOutcomes.personal = {
          storeKind: 'personal',
          status: 'failed',
          restoredCount: 0,
          skippedDuplicateCount: dupes,
          skippedNewerLocalConflictCount: conflicts,
          error: pRes.error || 'Personal Memory persistence failed during restore.',
        };
        errors.push(storeOutcomes.personal.error!);
      } else {
        nextPersonal = candidatePersonal;
        storeOutcomes.personal = {
          storeKind: 'personal',
          status: 'restored',
          restoredCount: restored,
          skippedDuplicateCount: dupes,
          skippedNewerLocalConflictCount: conflicts,
        };
      }
    } else {
      nextPersonal = candidatePersonal;
      storeOutcomes.personal = {
        storeKind: 'personal',
        status: 'restored',
        restoredCount: restored,
        skippedDuplicateCount: dupes,
        skippedNewerLocalConflictCount: conflicts,
      };
    }
  }

  // 2. Mistake Memory merge (never overwrite newer local mistake records)
  if (!selected.has('mistake')) {
    storeOutcomes.mistake.status = 'skipped_not_selected';
  } else if (archive.mistakeMemory && targets.mistakeMemory) {
    const localById = new Map(targets.mistakeMemory.records.map((r) => [r.id, r]));
    const mergedRecords = [...targets.mistakeMemory.records];
    let restored = 0;
    let dupes = 0;
    let conflicts = 0;

    for (const incoming of archive.mistakeMemory.records) {
      const existing = localById.get(incoming.id);
      if (!existing) {
        mergedRecords.push(incoming);
        localById.set(incoming.id, incoming);
        restored += 1;
      } else if (
        existing.lastOccurredAt === incoming.lastOccurredAt &&
        existing.occurrenceCount === incoming.occurrenceCount
      ) {
        dupes += 1;
      } else if (existing.lastOccurredAt > incoming.lastOccurredAt) {
        conflicts += 1;
      } else {
        const idx = mergedRecords.findIndex((r) => r.id === incoming.id);
        if (idx >= 0) mergedRecords[idx] = incoming;
        restored += 1;
      }
    }

    const candidateMistake: MistakeMemoryStore = {
      ...targets.mistakeMemory,
      records: mergedRecords,
      processedEventIds: Array.from(
        new Set([
          ...targets.mistakeMemory.processedEventIds,
          ...archive.mistakeMemory.processedEventIds,
        ])
      ).slice(-1000),
      updatedAt: nowIso,
    };

    if (options.persistStore) {
      const pRes = await options.persistStore('mistake', candidateMistake);
      if (!pRes.ok) {
        storeOutcomes.mistake = {
          storeKind: 'mistake',
          status: 'failed',
          restoredCount: 0,
          skippedDuplicateCount: dupes,
          skippedNewerLocalConflictCount: conflicts,
          error: pRes.error || 'Mistake Memory persistence failed during restore.',
        };
        errors.push(storeOutcomes.mistake.error!);
      } else {
        nextMistake = candidateMistake;
        storeOutcomes.mistake = {
          storeKind: 'mistake',
          status: 'restored',
          restoredCount: restored,
          skippedDuplicateCount: dupes,
          skippedNewerLocalConflictCount: conflicts,
        };
      }
    } else {
      nextMistake = candidateMistake;
      storeOutcomes.mistake = {
        storeKind: 'mistake',
        status: 'restored',
        restoredCount: restored,
        skippedDuplicateCount: dupes,
        skippedNewerLocalConflictCount: conflicts,
      };
    }
  }

  // 3. Unified Memory merge (reuses applyUnifiedMemoryRestore)
  if (!selected.has('unified')) {
    storeOutcomes.unified.status = 'skipped_not_selected';
  } else if (archive.unifiedMemory && targets.unifiedMemory) {
    const clonedUnified: UnifiedMemoryStore = JSON.parse(JSON.stringify(targets.unifiedMemory));
    const res = applyUnifiedMemoryRestore(clonedUnified, actorUid, archive.unifiedMemory, {
      confirmed: true,
      mode: options.selectedUnifiedCategories ? 'selected_categories' : 'full',
      selectedCategories: options.selectedUnifiedCategories,
      governor: options.governor,
      nowIso,
    });
    if (res.errorReason) {
      storeOutcomes.unified = {
        storeKind: 'unified',
        status: 'failed',
        restoredCount: 0,
        skippedDuplicateCount: res.skippedDuplicateCount,
        skippedNewerLocalConflictCount: res.skippedOlderConflictCount,
        error: res.errorReason,
      };
      errors.push(res.errorReason);
    } else if (options.persistStore) {
      const pRes = await options.persistStore('unified', clonedUnified);
      if (!pRes.ok) {
        storeOutcomes.unified = {
          storeKind: 'unified',
          status: 'failed',
          restoredCount: 0,
          skippedDuplicateCount: res.skippedDuplicateCount,
          skippedNewerLocalConflictCount: res.skippedOlderConflictCount,
          error: pRes.error || 'Unified Memory persistence failed during restore.',
        };
        errors.push(storeOutcomes.unified.error!);
      } else {
        nextUnified = clonedUnified;
        storeOutcomes.unified = {
          storeKind: 'unified',
          status: 'restored',
          restoredCount: res.restoredCount,
          skippedDuplicateCount: res.skippedDuplicateCount,
          skippedNewerLocalConflictCount: res.skippedOlderConflictCount,
        };
      }
    } else {
      nextUnified = clonedUnified;
      storeOutcomes.unified = {
        storeKind: 'unified',
        status: 'restored',
        restoredCount: res.restoredCount,
        skippedDuplicateCount: res.skippedDuplicateCount,
        skippedNewerLocalConflictCount: res.skippedOlderConflictCount,
      };
    }
  }

  const restoredAny = Object.values(storeOutcomes).some((o) => o.status === 'restored');
  const failedAny = Object.values(storeOutcomes).some((o) => o.status === 'failed');

  return {
    applied: restoredAny,
    partialFailure: failedAny,
    isCompleteBackup: verification.isCompleteBackup,
    storeOutcomes,
    personalMemory: nextPersonal,
    mistakeMemory: nextMistake,
    unifiedMemory: nextUnified,
    errors,
  };
}
