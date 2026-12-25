/**
 * Unified Memory Migration Engine
 *
 * Handles deterministic, idempotent migration from all legacy FocusFlow memory sources
 * into the Unified Memory Library (`PersonalMemoryStore.unifiedMemories`).
 *
 * Firebase Spark compliant:
 * - ZERO Firestore imports, reads, writes, or listeners in normal migration.
 * - Local sources only: Personal Memory OS (IndexedDB/localStorage), Mistake Memory,
 *   Decision Journal, Nightly Journal, and unlocked Time Capsule letters.
 * - Study Mistakes from Cloud/Firestore requires explicit user confirmation via
 *   `importCloudStudyMistakesWithConsent` and never executes automatically.
 *
 * Safety guarantees:
 * - Never deletes any legacy record after importing.
 * - Never silently overwrites existing records.
 * - Preserves original dates, UIDs, sources, and metadata.
 * - Deterministic duplicate protection (sourceModule + sourceRecordId + ownerUid,
 *   plus content fingerprint fallback).
 * - Resumable after interruption via MigrationCheckpoint & MigrationLogEntry.
 */

import type {
  ImportReport,
  LegacyDecisionJournalEntry,
  LegacyMistakeRecord,
  LegacyNightlyJournalEntry,
  LegacyPersonalMemoryRecord,
  LegacyTimeCapsuleLetter,
  MemoryImportance,
  MigrationCheckpoint,
  MigrationDedupKey,
  MigrationLogEntry,
  MigrationSource,
  PersonalMemoryCategory,
  PersonalMemoryStore,
  UnifiedMemoryItem,
} from '../types/personalMemory.ts';
import type { MistakeMemoryStore } from '../../../types/mistakeMemory.ts';
import type { StudyMistake } from '../../../types/study.ts';
import {
  computeContentFingerprint,
  savePersonalMemoryStore,
} from './personalMemoryEngine.ts';
import { readPersonalMemoryFromIndexedDb } from './personalMemoryIndexedDb.ts';

const PERSONAL_MEMORY_PREFIX = 'ff_personal_memory_os_v2_';
const MISTAKE_MEMORY_PREFIX = 'ff_mistake_memory_v1_';
const NIGHTLY_JOURNAL_PREFIX = 'ff_nightly_journal_v1_';
const DECISION_JOURNAL_PREFIX = 'focusflow_';
const TIME_CAPSULE_PREFIX = 'focusflow_';

function emptyBreakdown(): ImportReport['sourceBreakdown'] {
  return {
    personal_memory_os: { available: 0, newToImport: 0, duplicates: 0, skipped: 0 },
    mistake_memory: { available: 0, newToImport: 0, duplicates: 0, skipped: 0 },
    decision_journal: { available: 0, newToImport: 0, duplicates: 0, skipped: 0 },
    nightly_journal: { available: 0, newToImport: 0, duplicates: 0, skipped: 0 },
    study_mistakes_firestore: { available: 0, newToImport: 0, duplicates: 0, skipped: 0 },
    time_capsule: { available: 0, newToImport: 0, duplicates: 0, skipped: 0 },
    unknown: { available: 0, newToImport: 0, duplicates: 0, skipped: 0 },
  };
}

function stableUnifiedId(sourceModule: MigrationSource, sourceRecordId: string, ownerUid: string): string {
  const safeMod = sourceModule.replace(/[^a-z0-9_]/gi, '_');
  const safeId = sourceRecordId.replace(/[^a-z0-9_-]/gi, '_');
  const safeUid = ownerUid.replace(/[^a-z0-9_-]/gi, '_');
  return `uni_${safeUid}_${safeMod}_${safeId}`;
}

/**
 * Reads Personal Memory OS records from IndexedDB (primary) and localStorage (fallback),
 * deduplicated by ID and scoped strictly to `uid`.
 */
export async function loadLegacyPersonalMemoryRecords(uid: string): Promise<LegacyPersonalMemoryRecord[]> {
  const idbRes = await readPersonalMemoryFromIndexedDb(uid);
  const idbRecords: LegacyPersonalMemoryRecord[] =
    idbRes.ok && idbRes.store
      ? idbRes.store.memories
          .filter((m) => !m.ownerUid || m.ownerUid === uid)
          .map((m) => ({
            id: m.id,
            ownerUid: m.ownerUid || uid,
            title: m.title,
            content: m.content,
            category: m.category,
            tags: m.tags || [],
            topicId: m.topicId,
            subjectId: m.subjectId,
            taskId: m.taskId,
            importance: m.importance || 'normal',
            pinned: m.pinned || false,
            archived: m.archived || false,
            source: m.source || 'user_created',
            sourceEventIds: m.sourceEventIds,
            occurrenceCount: m.occurrenceCount,
            observationKind: m.observationKind,
            confidence: m.confidence,
            version: m.version,
            versionHistory: m.versionHistory,
            reviewIntervalDays: m.reviewIntervalDays,
            nextReviewAt: m.nextReviewAt,
            reviewCount: m.reviewCount,
            status: m.status,
            createdAt: m.createdAt,
            updatedAt: m.updatedAt,
            schemaVersion: m.schemaVersion,
          }))
      : [];

  let localRecords: LegacyPersonalMemoryRecord[] = [];
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(`${PERSONAL_MEMORY_PREFIX}${uid}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { memories?: LegacyPersonalMemoryRecord[] };
        localRecords = (parsed.memories || []).filter((m) => !m.ownerUid || m.ownerUid === uid);
      }
    } catch {
      // ignore malformed localStorage
    }
  }

  const seen = new Set<string>();
  const deduped: LegacyPersonalMemoryRecord[] = [];
  for (const rec of [...idbRecords, ...localRecords]) {
    if (!rec?.id || seen.has(rec.id)) continue;
    seen.add(rec.id);
    deduped.push(rec);
  }
  return deduped;
}

/** Reads Mistake Memory records from `ff_mistake_memory_v1_<uid>`. */
export function loadLegacyMistakeRecords(uid: string): LegacyMistakeRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${MISTAKE_MEMORY_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { records?: LegacyMistakeRecord[] };
    return (parsed.records || []).filter((r) => !r.userId || r.userId === uid);
  } catch {
    return [];
  }
}

/** Reads Decision Journal entries from `focusflow_<uid>_decision_journal_v1`. */
export function loadLegacyDecisionEntries(uid: string): LegacyDecisionJournalEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${DECISION_JOURNAL_PREFIX}${uid}_decision_journal_v1`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LegacyDecisionJournalEntry[];
    return Array.isArray(parsed) ? parsed.filter((d) => !d.userId || d.userId === uid) : [];
  } catch {
    return [];
  }
}

/** Reads Nightly Journal entries from `ff_nightly_journal_v1_<uid>`. */
export function loadLegacyNightlyJournalEntries(uid: string): LegacyNightlyJournalEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${NIGHTLY_JOURNAL_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LegacyNightlyJournalEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Reads Time Capsule letters from `focusflow_<uid>_time_capsules_v1`. */
export function loadLegacyTimeCapsuleLetters(uid: string): LegacyTimeCapsuleLetter[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${TIME_CAPSULE_PREFIX}${uid}_time_capsules_v1`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LegacyTimeCapsuleLetter[];
    return Array.isArray(parsed) ? parsed.filter((l) => !l.userId || l.userId === uid) : [];
  } catch {
    return [];
  }
}

export function migratePersonalMemoryRecord(
  record: LegacyPersonalMemoryRecord,
  uid: string
): UnifiedMemoryItem {
  const now = new Date().toISOString();
  const owner = record.ownerUid || uid;
  return {
    id: stableUnifiedId('personal_memory_os', record.id, owner),
    ownerUid: owner,
    originalTitle: record.title,
    originalContent: record.content,
    category: record.category || 'Personal Memory',
    originalCreatedAt: record.createdAt,
    originalUpdatedAt: record.updatedAt,
    subjectId: record.subjectId || record.topicId,
    sourceModule: 'personal_memory_os',
    sourceRecordId: record.id,
    tags: Array.isArray(record.tags) ? record.tags : [],
    importance: record.importance || 'normal',
    resolved: record.status === 'learned',
    migrationStatus: 'migrated',
    originalMetadata: {
      originalTitle: record.title,
      originalContent: record.content,
      originalCreatedAt: record.createdAt,
      originalUpdatedAt: record.updatedAt,
      originalCategory: record.category,
      originalSourceModule: record.source || 'personal_memory_os',
      originalSourceRecordId: record.id,
      originalTags: record.tags || [],
      originalImportance: record.importance || 'normal',
      originalResolved: record.status === 'learned',
      archived: record.archived,
      pinned: record.pinned,
      occurrenceCount: record.occurrenceCount,
    },
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
}

export function migrateMistakeRecord(
  record: LegacyMistakeRecord,
  uid: string
): UnifiedMemoryItem {
  const categoryMap: Record<string, PersonalMemoryCategory> = {
    learning_mistake: 'Study Mistake',
    repeated_incorrect: 'Repeated Mistake',
    missed_commitment: 'Repeated Task Misses',
    incorrect_input: 'Study Mistake',
    user_confirmed: 'Study Mistake',
  };
  const cls = record.classification || 'learning_mistake';
  const category: PersonalMemoryCategory =
    record.occurrenceCount >= 2 ? 'Repeated Mistake' : categoryMap[cls] || 'Study Mistake';
  const now = new Date().toISOString();
  const owner = record.userId || uid;
  const contentParts = [
    record.explanation,
    record.reason && record.reason !== 'Reason not recorded' ? `Reason: ${record.reason}` : '',
    record.lesson ? `Lesson: ${record.lesson}` : '',
    record.userAnswer ? `Your answer: ${record.userAnswer}` : '',
    record.correctAnswer ? `Correct answer: ${record.correctAnswer}` : '',
  ].filter(Boolean);

  const importance: MemoryImportance =
    record.occurrenceCount >= 2 || record.evidenceLevel === 'verified_source_event'
      ? 'high'
      : 'normal';

  return {
    id: stableUnifiedId('mistake_memory', record.id, owner),
    ownerUid: owner,
    originalTitle: record.title,
    originalContent: contentParts.join(' | ') || record.reason || record.title,
    category,
    originalCreatedAt: record.createdAt || record.firstOccurredAt,
    originalUpdatedAt: record.updatedAt || record.lastOccurredAt,
    subjectId: record.topicId || record.topicName,
    sourceModule: 'mistake_memory',
    sourceRecordId: record.id,
    tags: Array.from(new Set([...(record.tags || []), record.sourceModule])).filter(Boolean),
    importance,
    resolved: record.status === 'learned' || record.status === 'archived',
    migrationStatus: 'migrated',
    originalMetadata: {
      originalTitle: record.title,
      originalContent: record.explanation || record.reason,
      originalCreatedAt: record.createdAt,
      originalUpdatedAt: record.updatedAt,
      originalSourceModule: record.sourceModule,
      originalSourceRecordId: record.id,
      originalClassification: record.classification,
      originalEvidenceLevel: record.evidenceLevel,
      originalOccurrenceCount: record.occurrenceCount,
      originalFirstOccurredAt: record.firstOccurredAt,
      originalLastOccurredAt: record.lastOccurredAt,
      originalStatus: record.status,
    },
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
}

export function migrateDecisionJournalEntry(
  entry: LegacyDecisionJournalEntry,
  uid: string
): UnifiedMemoryItem {
  const now = new Date().toISOString();
  const owner = entry.userId || uid;
  const contentParts = [
    `Rationale: ${entry.rationale}`,
    entry.expectedOutcome ? `Expected: ${entry.expectedOutcome}` : '',
    entry.actualOutcome ? `Actual: ${entry.actualOutcome}` : '',
    entry.lessonsLearned ? `Lesson: ${entry.lessonsLearned}` : '',
  ].filter(Boolean);

  return {
    id: stableUnifiedId('decision_journal', entry.id, owner),
    ownerUid: owner,
    originalTitle: entry.title,
    originalContent: contentParts.join(' | '),
    category: 'Decision',
    originalCreatedAt: entry.createdAt,
    originalUpdatedAt: entry.reviewedAt || entry.createdAt,
    subjectId: entry.category,
    sourceModule: 'decision_journal',
    sourceRecordId: entry.id,
    tags: ['decision', entry.category],
    importance: entry.confidenceScore >= 8 ? 'high' : 'normal',
    resolved: entry.status === 'reviewed',
    migrationStatus: 'migrated',
    originalMetadata: {
      originalTitle: entry.title,
      originalContent: entry.rationale,
      originalCreatedAt: entry.createdAt,
      originalUpdatedAt: entry.reviewedAt || entry.createdAt,
      originalCategory: entry.category,
      originalSourceModule: 'decision_journal',
      originalSourceRecordId: entry.id,
      originalRationale: entry.rationale,
      expectedOutcome: entry.expectedOutcome,
      actualOutcome: entry.actualOutcome,
      lessonsLearned: entry.lessonsLearned,
      confidenceScore: entry.confidenceScore,
      expectedReviewDate: entry.expectedReviewDate,
    },
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
}

export function migrateNightlyJournalEntry(
  entry: LegacyNightlyJournalEntry,
  uid: string
): UnifiedMemoryItem {
  const now = new Date().toISOString();
  const recordId = `journal_${entry.date}`;
  const content = [
    entry.win ? `Win: ${entry.win}` : '',
    entry.blocker ? `Blocker: ${entry.blocker}` : '',
    entry.tomorrowTopGoal ? `Tomorrow's Priority: ${entry.tomorrowTopGoal}` : '',
    `Energy: ${entry.energy}/5`,
  ]
    .filter(Boolean)
    .join(' • ');

  return {
    id: stableUnifiedId('nightly_journal', recordId, uid),
    ownerUid: uid,
    originalTitle: `Nightly Journal — ${entry.date}`,
    originalContent: content,
    category: 'Journal',
    originalCreatedAt: entry.date,
    originalUpdatedAt: entry.date,
    sourceModule: 'nightly_journal',
    sourceRecordId: recordId,
    tags: ['journal', 'nightly-shutdown'],
    importance: 'normal',
    resolved: Boolean(entry.shutdownCompleted),
    migrationStatus: 'migrated',
    originalMetadata: {
      originalTitle: `Nightly Journal — ${entry.date}`,
      originalContent: content,
      originalCreatedAt: entry.date,
      originalDate: entry.date,
      originalWin: entry.win,
      originalBlocker: entry.blocker,
      originalTomorrowTopGoal: entry.tomorrowTopGoal,
      originalEnergy: entry.energy,
      originalShutdownCompleted: entry.shutdownCompleted,
    },
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
}

export function migrateTimeCapsuleLetter(
  letter: LegacyTimeCapsuleLetter,
  uid: string
): UnifiedMemoryItem | null {
  if (!letter.isUnlocked) return null;
  const now = new Date().toISOString();
  const owner = letter.userId || uid;
  const titleLower = letter.title.toLowerCase();
  const contentLower = letter.content.toLowerCase();
  let category: PersonalMemoryCategory = 'Reflection';
  if (titleLower.includes('lesson') || contentLower.includes('lesson')) {
    category = 'Lesson Learned';
  } else if (titleLower.includes('goal') || contentLower.includes('goal')) {
    category = 'Important Event';
  }

  return {
    id: stableUnifiedId('time_capsule', letter.id, owner),
    ownerUid: owner,
    originalTitle: letter.title,
    originalContent: letter.content,
    category,
    originalCreatedAt: letter.createdAt,
    originalUpdatedAt: letter.sealedAt || letter.createdAt,
    sourceModule: 'time_capsule',
    sourceRecordId: letter.id,
    tags: ['time-capsule', 'reflection'],
    importance: 'normal',
    resolved: Boolean(letter.isUnlocked),
    migrationStatus: 'migrated',
    originalMetadata: {
      originalTitle: letter.title,
      originalContent: letter.content,
      originalCreatedAt: letter.createdAt,
      originalUnlockDate: letter.unlockDate,
      originalSealedAt: letter.sealedAt,
      originalIsUnlocked: letter.isUnlocked,
      originalIsSealed: letter.isSealed,
    },
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
}

export function migrateStudyMistakeRecord(
  mistake: StudyMistake,
  uid: string
): UnifiedMemoryItem {
  const now = new Date().toISOString();
  const owner = mistake.userId || uid;
  const content = [
    mistake.trap ? `Trap: ${mistake.trap}` : '',
    mistake.rootCause ? `Root Cause: ${mistake.rootCause}` : '',
    mistake.goldenRule ? `Golden Rule: ${mistake.goldenRule}` : '',
  ]
    .filter(Boolean)
    .join(' | ');
  const importance: MemoryImportance =
    mistake.severity === 'High' ? 'high' : mistake.severity === 'Low' ? 'low' : 'normal';

  return {
    id: stableUnifiedId('study_mistakes_firestore', mistake.id, owner),
    ownerUid: owner,
    originalTitle: `${mistake.subjectCode ? `[${mistake.subjectCode}] ` : ''}${mistake.topic || 'Study Mistake'}`,
    originalContent: content || mistake.trap || mistake.topic,
    category: 'Study Mistake',
    originalCreatedAt: mistake.createdAt || mistake.date,
    originalUpdatedAt: mistake.updatedAt || mistake.createdAt,
    subjectId: mistake.subjectCode || mistake.topic,
    sourceModule: 'study_mistakes_firestore',
    sourceRecordId: mistake.id,
    tags: [mistake.subjectCode, mistake.topic, mistake.source].filter(Boolean) as string[],
    importance,
    resolved: Boolean(mistake.resolved),
    migrationStatus: 'migrated',
    originalMetadata: {
      originalTitle: mistake.topic,
      originalContent: content,
      originalCreatedAt: mistake.createdAt,
      originalUpdatedAt: mistake.updatedAt,
      originalSeverity: mistake.severity,
      originalResolved: mistake.resolved,
      subjectCode: mistake.subjectCode,
      subjectName: mistake.subjectName,
      trap: mistake.trap,
      rootCause: mistake.rootCause,
      goldenRule: mistake.goldenRule,
      source: mistake.source,
    },
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
}

export function generateDedupKey(item: UnifiedMemoryItem): MigrationDedupKey {
  return {
    sourceModule: item.sourceModule,
    sourceRecordId: item.sourceRecordId,
    ownerUid: item.ownerUid,
  };
}

/**
 * Deterministic duplicate check:
 * 1. Primary: exact (sourceModule + sourceRecordId + ownerUid) match.
 * 2. Fallback: exact (ownerUid + sourceModule + contentFingerprint) ONLY when sourceRecordId is absent.
 * Never merges two distinct sourceRecordIds from the same module just because text looks similar.
 */
export function recordExistsInStore(
  store: UnifiedMemoryItem[],
  dedupKey: MigrationDedupKey,
  candidateItem?: UnifiedMemoryItem
): boolean {
  if (dedupKey.sourceRecordId) {
    return store.some(
      (item) =>
        item.ownerUid === dedupKey.ownerUid &&
        item.sourceModule === dedupKey.sourceModule &&
        item.sourceRecordId === dedupKey.sourceRecordId
    );
  }
  if (candidateItem) {
    const fp = computeContentFingerprint(candidateItem.originalTitle, candidateItem.originalContent);
    return store.some(
      (item) =>
        item.ownerUid === dedupKey.ownerUid &&
        item.sourceModule === dedupKey.sourceModule &&
        computeContentFingerprint(item.originalTitle, item.originalContent) === fp
    );
  }
  return false;
}

export interface MigrationScanOptions {
  /** Optional hook to simulate/handle per-source failures safely in tests or recovery. */
  customSourceLoaders?: Partial<{
    personal_memory_os: (uid: string) => Promise<LegacyPersonalMemoryRecord[]>;
    mistake_memory: (uid: string) => LegacyMistakeRecord[];
    decision_journal: (uid: string) => LegacyDecisionJournalEntry[];
    nightly_journal: (uid: string) => LegacyNightlyJournalEntry[];
    time_capsule: (uid: string) => LegacyTimeCapsuleLetter[];
  }>;
}

/**
 * Scans all local legacy sources and produces a deterministic dry-run preview or migration batch.
 * Never mutates existing stores and performs ZERO Firestore operations.
 */
export async function migrateAllLegacyRecords(
  uid: string,
  existingStore: UnifiedMemoryItem[] = [],
  onProgress?: (step: string, count: number) => void,
  options?: MigrationScanOptions
): Promise<ImportReport> {
  const breakdown = emptyBreakdown();
  const details: ImportReport['details'] = [];
  const migratedItems: UnifiedMemoryItem[] = [];
  const workingStore = [...existingStore];
  const errors: string[] = [];
  let imported = 0;
  let duplicatesSkipped = 0;
  let skipped = 0;
  let totalAvailable = 0;

  const tryAccept = (item: UnifiedMemoryItem, source: MigrationSource, rawId: string) => {
    const dedupKey = generateDedupKey(item);
    if (item.ownerUid !== uid) {
      skipped += 1;
      breakdown[source].skipped += 1;
      details.push({
        id: rawId,
        sourceModule: source,
        action: 'skipped_policy',
        reason: 'UID isolation: record belongs to a different user',
      });
      return;
    }
    if (!item.originalTitle.trim() && !item.originalContent.trim()) {
      skipped += 1;
      breakdown[source].skipped += 1;
      details.push({
        id: rawId,
        sourceModule: source,
        action: 'skipped_policy',
        reason: 'Empty title and content — refusing to fabricate content',
      });
      return;
    }
    if (recordExistsInStore(workingStore, dedupKey, item)) {
      duplicatesSkipped += 1;
      breakdown[source].duplicates += 1;
      details.push({
        id: rawId,
        sourceModule: source,
        action: 'skipped_duplicate',
        reason: 'Already exists in Unified Memory Library',
      });
      return;
    }
    workingStore.push(item);
    migratedItems.push(item);
    imported += 1;
    breakdown[source].newToImport += 1;
    details.push({
      id: rawId,
      sourceModule: source,
      action: 'imported',
      reason: `Eligible from ${source}`,
    });
  };

  // Phase 1: Personal Memory OS
  try {
    onProgress?.('personal_memory_os', 0);
    const pmLoader = options?.customSourceLoaders?.personal_memory_os ?? loadLegacyPersonalMemoryRecords;
    const pmRecords = await pmLoader(uid);
    totalAvailable += pmRecords.length;
    breakdown.personal_memory_os.available = pmRecords.length;
    onProgress?.('personal_memory_os', pmRecords.length);

    for (const rec of pmRecords) {
      try {
        tryAccept(migratePersonalMemoryRecord(rec, uid), 'personal_memory_os', rec.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        errors.push(`Personal Memory ${rec?.id || 'unknown'}: ${msg}`);
        skipped += 1;
        breakdown.personal_memory_os.skipped += 1;
        details.push({ id: rec?.id || 'unknown', sourceModule: 'personal_memory_os', action: 'skipped_error', reason: msg });
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Source load failed';
    errors.push(`Personal Memory OS source error: ${msg}`);
  }

  // Phase 2: Mistake Memory
  try {
    onProgress?.('mistake_memory', 0);
    const mmLoader = options?.customSourceLoaders?.mistake_memory ?? loadLegacyMistakeRecords;
    const mistakeRecords = mmLoader(uid);
    totalAvailable += mistakeRecords.length;
    breakdown.mistake_memory.available = mistakeRecords.length;
    onProgress?.('mistake_memory', mistakeRecords.length);

    for (const rec of mistakeRecords) {
      try {
        if (rec.classification === 'system_error') {
          skipped += 1;
          breakdown.mistake_memory.skipped += 1;
          details.push({
            id: rec.id,
            sourceModule: 'mistake_memory',
            action: 'skipped_policy',
            reason: 'System errors are excluded from personal mistake memories',
          });
          continue;
        }
        tryAccept(migrateMistakeRecord(rec, uid), 'mistake_memory', rec.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        errors.push(`Mistake Memory ${rec?.id || 'unknown'}: ${msg}`);
        skipped += 1;
        breakdown.mistake_memory.skipped += 1;
        details.push({ id: rec?.id || 'unknown', sourceModule: 'mistake_memory', action: 'skipped_error', reason: msg });
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Source load failed';
    errors.push(`Mistake Memory source error: ${msg}`);
  }

  // Phase 3: Decision Journal
  try {
    onProgress?.('decision_journal', 0);
    const djLoader = options?.customSourceLoaders?.decision_journal ?? loadLegacyDecisionEntries;
    const decisionEntries = djLoader(uid);
    totalAvailable += decisionEntries.length;
    breakdown.decision_journal.available = decisionEntries.length;
    onProgress?.('decision_journal', decisionEntries.length);

    for (const entry of decisionEntries) {
      try {
        tryAccept(migrateDecisionJournalEntry(entry, uid), 'decision_journal', entry.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        errors.push(`Decision Journal ${entry?.id || 'unknown'}: ${msg}`);
        skipped += 1;
        breakdown.decision_journal.skipped += 1;
        details.push({ id: entry?.id || 'unknown', sourceModule: 'decision_journal', action: 'skipped_error', reason: msg });
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Source load failed';
    errors.push(`Decision Journal source error: ${msg}`);
  }

  // Phase 4: Nightly Journal
  try {
    onProgress?.('nightly_journal', 0);
    const njLoader = options?.customSourceLoaders?.nightly_journal ?? loadLegacyNightlyJournalEntries;
    const journalEntries = njLoader(uid);
    totalAvailable += journalEntries.length;
    breakdown.nightly_journal.available = journalEntries.length;
    onProgress?.('nightly_journal', journalEntries.length);

    for (const entry of journalEntries) {
      const entryId = `journal_${entry.date}`;
      try {
        if (!entry.win?.trim() && !entry.blocker?.trim() && !entry.tomorrowTopGoal?.trim()) {
          skipped += 1;
          breakdown.nightly_journal.skipped += 1;
          details.push({
            id: entryId,
            sourceModule: 'nightly_journal',
            action: 'skipped_policy',
            reason: 'Empty journal entry',
          });
          continue;
        }
        tryAccept(migrateNightlyJournalEntry(entry, uid), 'nightly_journal', entryId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        errors.push(`Nightly Journal ${entryId}: ${msg}`);
        skipped += 1;
        breakdown.nightly_journal.skipped += 1;
        details.push({ id: entryId, sourceModule: 'nightly_journal', action: 'skipped_error', reason: msg });
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Source load failed';
    errors.push(`Nightly Journal source error: ${msg}`);
  }

  // Phase 5: Time Capsule (unlocked letters only)
  try {
    onProgress?.('time_capsule', 0);
    const tcLoader = options?.customSourceLoaders?.time_capsule ?? loadLegacyTimeCapsuleLetters;
    const capsuleLetters = tcLoader(uid);
    totalAvailable += capsuleLetters.length;
    breakdown.time_capsule.available = capsuleLetters.length;
    onProgress?.('time_capsule', capsuleLetters.length);

    for (const letter of capsuleLetters) {
      try {
        const item = migrateTimeCapsuleLetter(letter, uid);
        if (!item) {
          skipped += 1;
          breakdown.time_capsule.skipped += 1;
          details.push({
            id: letter.id,
            sourceModule: 'time_capsule',
            action: 'skipped_policy',
            reason: 'Sealed letter cannot be migrated before its unlock date',
          });
          continue;
        }
        tryAccept(item, 'time_capsule', letter.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        errors.push(`Time Capsule ${letter?.id || 'unknown'}: ${msg}`);
        skipped += 1;
        breakdown.time_capsule.skipped += 1;
        details.push({ id: letter?.id || 'unknown', sourceModule: 'time_capsule', action: 'skipped_error', reason: msg });
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Source load failed';
    errors.push(`Time Capsule source error: ${msg}`);
  }

  return {
    totalAvailable,
    alreadyExists: existingStore.filter((m) => m.ownerUid === uid).length,
    imported,
    duplicatesSkipped,
    skipped,
    errors,
    migratedItems,
    sourceBreakdown: breakdown,
    details,
  };
}

/**
 * Executes confirmed local migration, persists to `PersonalMemoryStore` (IndexedDB-first),
 * records a `MigrationLogEntry`, and clears any previous `MigrationCheckpoint`.
 * Supports resuming if `store.migrationCheckpoint` has pending items from an interrupted run.
 */
export function commitUnifiedMigrationToStore(
  store: PersonalMemoryStore,
  uid: string,
  report: ImportReport,
  options?: { persist?: boolean; resumedFromCheckpoint?: boolean }
): { store: PersonalMemoryStore; committedCount: number } {
  const existingUnified = Array.isArray(store.unifiedMemories) ? store.unifiedMemories : [];
  const checkpointPending =
    store.migrationCheckpoint?.ownerUid === uid ? store.migrationCheckpoint.pendingItems : [];

  const merged = [...existingUnified];
  let committedCount = 0;

  for (const candidate of [...checkpointPending, ...report.migratedItems]) {
    if (candidate.ownerUid !== uid) continue;
    const key = generateDedupKey(candidate);
    if (recordExistsInStore(merged, key, candidate)) continue;
    merged.push({ ...candidate, migrationStatus: 'migrated' });
    committedCount += 1;
  }

  const sourcesScanned = (Object.keys(report.sourceBreakdown) as MigrationSource[]).filter(
    (s) => report.sourceBreakdown[s].available > 0
  );

  const logEntry: MigrationLogEntry = {
    id: `mig_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ownerUid: uid,
    runAt: new Date().toISOString(),
    sourcesScanned,
    importedCount: committedCount,
    duplicatesSkipped: report.duplicatesSkipped,
    skippedCount: report.skipped,
    errorCount: report.errors.length,
    resumedFromCheckpoint: Boolean(options?.resumedFromCheckpoint || checkpointPending.length > 0),
  };

  const nextStore: PersonalMemoryStore = {
    ...store,
    unifiedMemories: merged,
    migrationLog: [logEntry, ...(store.migrationLog || [])].slice(0, 50),
    migrationCheckpoint: null,
  };

  if (options?.persist !== false) {
    savePersonalMemoryStore(uid, nextStore);
  }

  return { store: nextStore, committedCount };
}

/**
 * Saves an interrupted migration checkpoint so the next run can safely resume
 * without duplicating already-committed items or losing pending items.
 */
export function saveMigrationCheckpoint(
  store: PersonalMemoryStore,
  uid: string,
  checkpoint: MigrationCheckpoint,
  persist = true
): PersonalMemoryStore {
  const nextStore: PersonalMemoryStore = {
    ...store,
    migrationCheckpoint: checkpoint,
  };
  if (persist) {
    savePersonalMemoryStore(uid, nextStore);
  }
  return nextStore;
}

/**
 * User-controlled one-time Cloud Study Mistakes import.
 * Never runs automatically. Caller must obtain explicit user confirmation before invoking.
 */
export async function importCloudStudyMistakesWithConsent(params: {
  store: PersonalMemoryStore;
  uid: string;
  userConfirmedCloudRead: boolean;
  fetchStudyMistakes: () => Promise<StudyMistake[]>;
  persist?: boolean;
}): Promise<{
  ok: boolean;
  store: PersonalMemoryStore;
  importedCount: number;
  duplicatesSkipped: number;
  skipped: number;
  error?: string;
}> {
  if (!params.userConfirmedCloudRead) {
    return {
      ok: false,
      store: params.store,
      importedCount: 0,
      duplicatesSkipped: 0,
      skipped: 0,
      error: 'Explicit user confirmation is required before reading cloud Study Mistakes.',
    };
  }

  try {
    const cloudMistakes = await params.fetchStudyMistakes();
    const existingUnified = Array.isArray(params.store.unifiedMemories)
      ? [...params.store.unifiedMemories]
      : [];

    let importedCount = 0;
    let duplicatesSkipped = 0;
    let skipped = 0;

    for (const m of cloudMistakes) {
      if (!m || m.deletedAt) {
        skipped += 1;
        continue;
      }
      if (m.userId && m.userId !== params.uid) {
        skipped += 1;
        continue;
      }
      const unified = migrateStudyMistakeRecord(m, params.uid);
      if (recordExistsInStore(existingUnified, generateDedupKey(unified), unified)) {
        duplicatesSkipped += 1;
        continue;
      }
      existingUnified.push(unified);
      importedCount += 1;
    }

    const logEntry: MigrationLogEntry = {
      id: `mig_cloud_${Date.now()}`,
      ownerUid: params.uid,
      runAt: new Date().toISOString(),
      sourcesScanned: ['study_mistakes_firestore'],
      importedCount,
      duplicatesSkipped,
      skippedCount: skipped,
      errorCount: 0,
      cloudStudyMistakesImported: importedCount,
    };

    const nextStore: PersonalMemoryStore = {
      ...params.store,
      unifiedMemories: existingUnified,
      migrationLog: [logEntry, ...(params.store.migrationLog || [])].slice(0, 50),
    };

    if (params.persist !== false) {
      savePersonalMemoryStore(params.uid, nextStore);
    }

    return {
      ok: true,
      store: nextStore,
      importedCount,
      duplicatesSkipped,
      skipped,
    };
  } catch (err) {
    return {
      ok: false,
      store: params.store,
      importedCount: 0,
      duplicatesSkipped: 0,
      skipped: 0,
      error: err instanceof Error ? err.message : 'Failed to import cloud study mistakes.',
    };
  }
}

export function getImportSummary(report: ImportReport): {
  totalAvailable: number;
  alreadyExists: number;
  imported: number;
  duplicatesSkipped: number;
  skipped: number;
  errors: number;
  newRecords: number;
} {
  return {
    totalAvailable: report.totalAvailable,
    alreadyExists: report.alreadyExists,
    imported: report.imported,
    duplicatesSkipped: report.duplicatesSkipped,
    skipped: report.skipped,
    errors: report.errors.length,
    newRecords: report.imported,
  };
}

/**
 * Validates that existing Personal Memory OS and Mistake Memory stores remain intact.
 */
export function verifyMigrationSafety(
  personalMemoryStore: PersonalMemoryStore,
  mistakeMemoryStore: MistakeMemoryStore
): { safe: boolean; issues: string[] } {
  const issues: string[] = [];

  if (!personalMemoryStore) {
    issues.push('Personal Memory store is missing');
  } else {
    if (personalMemoryStore.memories.some((m) => !m.id)) {
      issues.push('Personal Memory contains records without IDs');
    }
    if (personalMemoryStore.schemaVersion !== 2) {
      issues.push(`Personal Memory schema version unexpected: ${personalMemoryStore.schemaVersion}`);
    }
  }

  if (!mistakeMemoryStore) {
    issues.push('Mistake Memory store is missing');
  } else {
    if (mistakeMemoryStore.records.some((r) => !r.id)) {
      issues.push('Mistake Memory contains records without IDs');
    }
    if (mistakeMemoryStore.schemaVersion !== 1) {
      issues.push(`Mistake Memory schema version unexpected: ${mistakeMemoryStore.schemaVersion}`);
    }
  }

  return {
    safe: issues.length === 0,
    issues,
  };
}
