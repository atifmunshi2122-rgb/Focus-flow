/**
 * Unified Memory Migration Engine
 *
 * Handles deterministic, idempotent, resumable migration from all legacy FocusFlow
 * memory sources into the Unified Memory Library (`PersonalMemoryStore.unifiedMemories`).
 *
 * Firebase Spark compliant:
 * - ZERO Firestore imports, reads, writes, or listeners in normal migration.
 * - Local sources: Personal Memory OS, Lesson Memory, Memory Inbox, Personal Diary,
 *   Mistake Memory, Decision Journal, Nightly Journal, and unlocked Time Capsule letters.
 * - Cloud-only imports (Study Mistakes, Decision Journal, Time Capsule) require explicit
 *   user confirmation and never run automatically on startup.
 *
 * Safety guarantees:
 * - Never deletes or modifies any legacy source record.
 * - Never duplicates base64 Diary attachment bytes into unified records.
 * - Never exposes Diary locationLabel or sealed Time Capsule content.
 * - Never silently overwrites existing records.
 * - Supports chunked batching with durable MigrationCheckpoint recovery.
 */

import type {
  ImportReport,
  LegacyDecisionJournalEntry,
  LegacyMistakeRecord,
  LegacyNightlyJournalEntry,
  LegacyPersonalMemoryRecord,
  LegacyTimeCapsuleLetter,
  LessonMemoryItem,
  MemoryImportance,
  MemoryInboxItem,
  MigrationCheckpoint,
  MigrationDedupKey,
  MigrationLogEntry,
  MigrationSource,
  PersonalMemoryCategory,
  PersonalMemoryItem,
  PersonalMemoryStore,
  UnifiedMemoryItem,
} from '../types/personalMemory.ts';
import type { MistakeMemoryStore } from '../../../types/mistakeMemory.ts';
import type { StudyMistake } from '../../../types/study.ts';
import type { DiaryEntry } from '../../../types/diary.ts';
import type { DecisionEntry, TimeCapsuleLetter } from '../../../types/features15.ts';
import { loadDiaryStore } from '../../../lib/diary/diaryEngine.ts';
import {
  computeContentFingerprint,
  savePersonalMemoryStore,
  savePersonalMemoryStoreAsync,
} from './personalMemoryEngine.ts';
import { readPersonalMemoryFromIndexedDb } from './personalMemoryIndexedDb.ts';

const PERSONAL_MEMORY_PREFIX = 'ff_personal_memory_os_v2_';
const MISTAKE_MEMORY_PREFIX = 'ff_mistake_memory_v1_';
const NIGHTLY_JOURNAL_PREFIX = 'ff_nightly_journal_v1_';
const DECISION_JOURNAL_PREFIX = 'focusflow_';
const TIME_CAPSULE_PREFIX = 'focusflow_';
const CHECKPOINT_FALLBACK_PREFIX = 'ff_unified_migration_ckpt_v1_';

function emptyBreakdown(): ImportReport['sourceBreakdown'] {
  return {
    personal_memory_os: { available: 0, newToImport: 0, duplicates: 0, skipped: 0 },
    lesson_memory: { available: 0, newToImport: 0, duplicates: 0, skipped: 0 },
    memory_inbox: { available: 0, newToImport: 0, duplicates: 0, skipped: 0 },
    personal_diary: { available: 0, newToImport: 0, duplicates: 0, skipped: 0 },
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

async function loadPersonalMemoryStoreRaw(uid: string): Promise<PersonalMemoryStore | null> {
  const idbRes = await readPersonalMemoryFromIndexedDb(uid);
  if (idbRes.ok && idbRes.store) return idbRes.store;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(`${PERSONAL_MEMORY_PREFIX}${uid}`);
      if (raw) return JSON.parse(raw) as PersonalMemoryStore;
    } catch {
      // ignore malformed localStorage
    }
  }
  return null;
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

/** Reads LessonMemoryItem records from Personal Memory OS IndexedDB + localStorage fallback. */
export async function loadLegacyLessonMemoryRecords(uid: string): Promise<LessonMemoryItem[]> {
  const idbRes = await readPersonalMemoryFromIndexedDb(uid);
  const idbLessons: LessonMemoryItem[] =
    idbRes.ok && idbRes.store && Array.isArray(idbRes.store.lessons)
      ? idbRes.store.lessons.filter((l) => l && l.id && (!l.ownerUid || l.ownerUid === uid))
      : [];

  let localLessons: LessonMemoryItem[] = [];
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(`${PERSONAL_MEMORY_PREFIX}${uid}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { lessons?: LessonMemoryItem[] };
        if (Array.isArray(parsed.lessons)) {
          localLessons = parsed.lessons.filter((l) => l && l.id && (!l.ownerUid || l.ownerUid === uid));
        }
      }
    } catch {
      // ignore malformed localStorage
    }
  }

  const seen = new Set<string>();
  const deduped: LessonMemoryItem[] = [];
  for (const item of [...idbLessons, ...localLessons]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    deduped.push(item);
  }
  return deduped;
}

/** Reads MemoryInboxItem records from Personal Memory OS IndexedDB + localStorage fallback. */
export async function loadLegacyMemoryInboxRecords(uid: string): Promise<MemoryInboxItem[]> {
  const idbRes = await readPersonalMemoryFromIndexedDb(uid);
  const idbInbox: MemoryInboxItem[] =
    idbRes.ok && idbRes.store && Array.isArray(idbRes.store.inbox)
      ? idbRes.store.inbox.filter((i) => i && i.id && (!i.ownerUid || i.ownerUid === uid))
      : [];

  let localInbox: MemoryInboxItem[] = [];
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(`${PERSONAL_MEMORY_PREFIX}${uid}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { inbox?: MemoryInboxItem[] };
        if (Array.isArray(parsed.inbox)) {
          localInbox = parsed.inbox.filter((i) => i && i.id && (!i.ownerUid || i.ownerUid === uid));
        }
      }
    } catch {
      // ignore malformed localStorage
    }
  }

  const seen = new Set<string>();
  const deduped: MemoryInboxItem[] = [];
  for (const item of [...idbInbox, ...localInbox]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    deduped.push(item);
  }
  return deduped;
}

/** Reads completed DiaryEntry records from `ff_personal_diary_v1_<uid>` (never drafts). */
export function loadLegacyDiaryEntries(uid: string): DiaryEntry[] {
  const diaryStore = loadDiaryStore(uid);
  return diaryStore.entries.filter((e) => e && e.id && (!e.userId || e.userId === uid));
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

export function migrateLessonMemoryRecord(
  lesson: LessonMemoryItem,
  uid: string
): UnifiedMemoryItem {
  const now = new Date().toISOString();
  const owner = lesson.ownerUid || uid;
  const contentParts = [
    lesson.whatHappened ? `What happened: ${lesson.whatHappened}` : '',
    lesson.whatIWasTryingToDo ? `Attempted action: ${lesson.whatIWasTryingToDo}` : '',
    lesson.whatIShouldRemember ? `Remember: ${lesson.whatIShouldRemember}` : '',
    lesson.nextAction ? `Next action: ${lesson.nextAction}` : '',
  ].filter(Boolean);

  return {
    id: stableUnifiedId('lesson_memory', lesson.id, owner),
    ownerUid: owner,
    originalTitle: lesson.title,
    originalContent: contentParts.join(' | ') || lesson.whatIShouldRemember || lesson.title,
    category: 'Lesson Learned',
    originalCreatedAt: lesson.createdAt,
    originalUpdatedAt: lesson.updatedAt,
    subjectId: lesson.topicId,
    sourceModule: 'lesson_memory',
    sourceRecordId: lesson.id,
    tags: Array.isArray(lesson.tags) ? lesson.tags : [],
    importance: lesson.important ? 'high' : 'normal',
    resolved: Boolean(lesson.archived),
    migrationStatus: 'migrated',
    originalMetadata: {
      originalTitle: lesson.title,
      originalCreatedAt: lesson.createdAt,
      originalUpdatedAt: lesson.updatedAt,
      originalSourceModule: 'lesson_memory',
      originalSourceRecordId: lesson.id,
      whatHappened: lesson.whatHappened,
      whatIWasTryingToDo: lesson.whatIWasTryingToDo,
      whatIShouldRemember: lesson.whatIShouldRemember,
      nextAction: lesson.nextAction,
      linkedMistakeId: lesson.linkedMistakeId ?? null,
      topicId: lesson.topicId,
      archived: lesson.archived,
      important: lesson.important,
    },
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
}

export function migrateMemoryInboxRecord(
  item: MemoryInboxItem,
  uid: string
): UnifiedMemoryItem {
  const now = new Date().toISOString();
  const owner = item.ownerUid || uid;
  return {
    id: stableUnifiedId('memory_inbox', item.id, owner),
    ownerUid: owner,
    originalTitle: item.title,
    originalContent: item.content,
    category: 'Memory Inbox',
    originalCreatedAt: item.createdAt,
    originalUpdatedAt: item.createdAt,
    sourceModule: 'memory_inbox',
    sourceRecordId: item.id,
    tags: item.tag ? [item.tag] : [],
    importance: 'normal',
    resolved: Boolean(item.archived),
    migrationStatus: 'migrated',
    originalMetadata: {
      originalTitle: item.title,
      originalContent: item.content,
      originalCreatedAt: item.createdAt,
      originalSourceModule: 'memory_inbox',
      originalSourceRecordId: item.id,
      fingerprint: item.fingerprint,
      sourceRef: item.sourceRef,
      archived: item.archived,
    },
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
}

/**
 * Converts a completed DiaryEntry into a private UnifiedMemoryItem.
 * - Never duplicates base64 attachment `dataUrl` bytes (metadata refs only).
 * - Never silently copies `locationLabel`.
 */
export function migrateDiaryEntry(
  entry: DiaryEntry,
  uid: string
): UnifiedMemoryItem {
  const now = new Date().toISOString();
  const owner = entry.userId || uid;
  const attachmentRefs = Array.isArray(entry.attachments)
    ? entry.attachments.map((att) => ({
        attachmentId: att.attachmentId,
        fileName: att.fileName,
        mimeType: att.mimeType,
        sizeBytes: att.sizeBytes,
        uploadedAt: att.uploadedAt,
        ...(att.caption ? { caption: att.caption } : {}),
      }))
    : [];

  return {
    id: stableUnifiedId('personal_diary', entry.id, owner),
    ownerUid: owner,
    originalTitle: entry.title || `Diary — ${entry.entryDate}`,
    originalContent: entry.content,
    category: 'Personal Diary',
    originalCreatedAt: entry.createdAt || entry.entryDate,
    originalUpdatedAt: entry.updatedAt || entry.createdAt,
    subjectId: entry.category,
    sourceModule: 'personal_diary',
    sourceRecordId: entry.id,
    tags: Array.from(new Set([...(entry.tags || []), entry.category].filter(Boolean))),
    importance: entry.isPinned || entry.favourite ? 'high' : 'normal',
    resolved: Boolean(entry.isArchived || entry.deletedAt),
    migrationStatus: 'migrated',
    originalMetadata: {
      originalTitle: entry.title,
      originalCreatedAt: entry.createdAt,
      originalUpdatedAt: entry.updatedAt,
      originalCategory: entry.category,
      originalSourceModule: 'personal_diary',
      originalSourceRecordId: entry.id,
      entryDate: entry.entryDate,
      moodLabel: entry.moodLabel,
      energyLabel: entry.energyLabel,
      isArchived: entry.isArchived,
      deletedAt: entry.deletedAt,
      privateEntry: true,
      ...(attachmentRefs.length > 0 ? { attachmentRefs } : {}),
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
  if (!letter.isUnlocked || letter.isSealed) return null;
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
  existingPersonalMemories?: PersonalMemoryItem[];
  customSourceLoaders?: Partial<{
    personal_memory_os: (uid: string) => Promise<LegacyPersonalMemoryRecord[]>;
    lesson_memory: (uid: string) => Promise<LessonMemoryItem[]>;
    memory_inbox: (uid: string) => Promise<MemoryInboxItem[]>;
    personal_diary: (uid: string) => DiaryEntry[];
    mistake_memory: (uid: string) => LegacyMistakeRecord[];
    decision_journal: (uid: string) => LegacyDecisionJournalEntry[];
    nightly_journal: (uid: string) => LegacyNightlyJournalEntry[];
    time_capsule: (uid: string) => LegacyTimeCapsuleLetter[];
  }>;
}

/**
 * Scans all 8 local legacy sources and produces a deterministic dry-run preview or migration batch.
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

  const existingPmFingerprints = new Set<string>(
    (options?.existingPersonalMemories || [])
      .filter((m) => !m.ownerUid || m.ownerUid === uid)
      .map((m) => computeContentFingerprint(m.title, m.content))
  );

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
    errors.push(`Personal Memory OS source error: ${err instanceof Error ? err.message : 'Source load failed'}`);
  }

  // Phase 2: Lesson Memory
  try {
    onProgress?.('lesson_memory', 0);
    const lesLoader = options?.customSourceLoaders?.lesson_memory ?? loadLegacyLessonMemoryRecords;
    const lessonRecords = await lesLoader(uid);
    totalAvailable += lessonRecords.length;
    breakdown.lesson_memory.available = lessonRecords.length;
    onProgress?.('lesson_memory', lessonRecords.length);

    for (const les of lessonRecords) {
      try {
        tryAccept(migrateLessonMemoryRecord(les, uid), 'lesson_memory', les.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        errors.push(`Lesson Memory ${les?.id || 'unknown'}: ${msg}`);
        skipped += 1;
        breakdown.lesson_memory.skipped += 1;
        details.push({ id: les?.id || 'unknown', sourceModule: 'lesson_memory', action: 'skipped_error', reason: msg });
      }
    }
  } catch (err) {
    errors.push(`Lesson Memory source error: ${err instanceof Error ? err.message : 'Source load failed'}`);
  }

  // Phase 3: Memory Inbox (avoids duplicating already-classified Personal Memories)
  try {
    onProgress?.('memory_inbox', 0);
    const inbLoader = options?.customSourceLoaders?.memory_inbox ?? loadLegacyMemoryInboxRecords;
    const inboxRecords = await inbLoader(uid);
    totalAvailable += inboxRecords.length;
    breakdown.memory_inbox.available = inboxRecords.length;
    onProgress?.('memory_inbox', inboxRecords.length);

    for (const inb of inboxRecords) {
      try {
        const fp = inb.fingerprint || computeContentFingerprint(inb.title, inb.content);
        if (existingPmFingerprints.has(fp)) {
          duplicatesSkipped += 1;
          breakdown.memory_inbox.duplicates += 1;
          details.push({
            id: inb.id,
            sourceModule: 'memory_inbox',
            action: 'skipped_duplicate',
            reason: 'Already classified into Personal Memory OS',
          });
          continue;
        }
        tryAccept(migrateMemoryInboxRecord(inb, uid), 'memory_inbox', inb.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        errors.push(`Memory Inbox ${inb?.id || 'unknown'}: ${msg}`);
        skipped += 1;
        breakdown.memory_inbox.skipped += 1;
        details.push({ id: inb?.id || 'unknown', sourceModule: 'memory_inbox', action: 'skipped_error', reason: msg });
      }
    }
  } catch (err) {
    errors.push(`Memory Inbox source error: ${err instanceof Error ? err.message : 'Source load failed'}`);
  }

  // Phase 4: Personal Diary (completed entries only, never drafts)
  try {
    onProgress?.('personal_diary', 0);
    const diaryLoader = options?.customSourceLoaders?.personal_diary ?? loadLegacyDiaryEntries;
    const diaryEntries = diaryLoader(uid);
    totalAvailable += diaryEntries.length;
    breakdown.personal_diary.available = diaryEntries.length;
    onProgress?.('personal_diary', diaryEntries.length);

    for (const entry of diaryEntries) {
      try {
        tryAccept(migrateDiaryEntry(entry, uid), 'personal_diary', entry.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        errors.push(`Personal Diary ${entry?.id || 'unknown'}: ${msg}`);
        skipped += 1;
        breakdown.personal_diary.skipped += 1;
        details.push({ id: entry?.id || 'unknown', sourceModule: 'personal_diary', action: 'skipped_error', reason: msg });
      }
    }
  } catch (err) {
    errors.push(`Personal Diary source error: ${err instanceof Error ? err.message : 'Source load failed'}`);
  }

  // Phase 5: Mistake Memory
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
    errors.push(`Mistake Memory source error: ${err instanceof Error ? err.message : 'Source load failed'}`);
  }

  // Phase 6: Decision Journal (local)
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
    errors.push(`Decision Journal source error: ${err instanceof Error ? err.message : 'Source load failed'}`);
  }

  // Phase 7: Nightly Journal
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
    errors.push(`Nightly Journal source error: ${err instanceof Error ? err.message : 'Source load failed'}`);
  }

  // Phase 8: Time Capsule (local unlocked letters only)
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
    errors.push(`Time Capsule source error: ${err instanceof Error ? err.message : 'Source load failed'}`);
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

function saveLightweightCheckpointFallback(uid: string, checkpoint: MigrationCheckpoint | null): void {
  if (typeof window === 'undefined') return;
  try {
    const key = `${CHECKPOINT_FALLBACK_PREFIX}${uid}`;
    if (!checkpoint) {
      window.localStorage.removeItem(key);
    } else {
      // Store compact metadata only (avoid writing huge payloads to localStorage)
      window.localStorage.setItem(
        key,
        JSON.stringify({
          ownerUid: checkpoint.ownerUid,
          startedAt: checkpoint.startedAt,
          pendingCount: checkpoint.pendingItems.length,
          committedCount: checkpoint.committedIds?.length || 0,
          lastError: checkpoint.lastError || null,
        })
      );
    }
  } catch {
    // ignore quota errors
  }
}

export async function saveMigrationCheckpointAsync(
  store: PersonalMemoryStore,
  uid: string,
  checkpoint: MigrationCheckpoint | null,
  persist = true
): Promise<{ ok: true; store: PersonalMemoryStore } | { ok: false; store: PersonalMemoryStore; error: string }> {
  const nextStore: PersonalMemoryStore = {
    ...store,
    migrationCheckpoint: checkpoint,
  };
  saveLightweightCheckpointFallback(uid, checkpoint);
  if (persist) {
    const saveRes = await savePersonalMemoryStoreAsync(uid, nextStore);
    if (!saveRes.ok) {
      return { ok: false, store, error: saveRes.error };
    }
    return { ok: true, store: saveRes.store };
  }
  return { ok: true, store: nextStore };
}

export function saveMigrationCheckpoint(
  store: PersonalMemoryStore,
  uid: string,
  checkpoint: MigrationCheckpoint | null,
  persist = true
): PersonalMemoryStore {
  const nextStore: PersonalMemoryStore = {
    ...store,
    migrationCheckpoint: checkpoint,
  };
  saveLightweightCheckpointFallback(uid, checkpoint);
  if (persist) {
    savePersonalMemoryStore(uid, nextStore);
  }
  return nextStore;
}

/**
 * Real chunked migration with durable checkpointing.
 * - Commits eligible items in batches (`batchSize`, default 25).
 * - Persists checkpoint after each batch; never clears checkpoint if any batch fails or items remain pending.
 */
export function executeChunkedMigrationWithCheckpoint(params: {
  store: PersonalMemoryStore;
  uid: string;
  report: ImportReport;
  batchSize?: number;
  persist?: boolean;
  onBatchCommitted?: (batchIndex: number, committedSoFar: number, total: number) => void;
  simulateBatchFailureAt?: number;
}): {
  store: PersonalMemoryStore;
  committedCount: number;
  remainingPendingCount: number;
  completed: boolean;
  error?: string;
} {
  const batchSize = Math.max(1, params.batchSize ?? 25);
  const persist = params.persist !== false;
  const existingUnified = Array.isArray(params.store.unifiedMemories)
    ? [...params.store.unifiedMemories]
    : [];
  const checkpointPending =
    params.store.migrationCheckpoint?.ownerUid === params.uid
      ? params.store.migrationCheckpoint.pendingItems
      : [];
  const resumed = checkpointPending.length > 0;

  // Deduplicate pending queue
  const queue: UnifiedMemoryItem[] = [];
  const working = [...existingUnified];
  for (const candidate of [...checkpointPending, ...params.report.migratedItems]) {
    if (candidate.ownerUid !== params.uid) continue;
    if (recordExistsInStore(working, generateDedupKey(candidate), candidate)) continue;
    working.push(candidate);
    queue.push({ ...candidate, migrationStatus: 'migrated' });
  }

  let currentStore: PersonalMemoryStore = {
    ...params.store,
    unifiedMemories: existingUnified,
  };

  let committedCount = 0;
  const committedIds = [...(params.store.migrationCheckpoint?.committedIds || [])];
  const startedAt = params.store.migrationCheckpoint?.startedAt || new Date().toISOString();

  for (let offset = 0, batchIndex = 0; offset < queue.length; offset += batchSize, batchIndex += 1) {
    if (params.simulateBatchFailureAt === batchIndex) {
      const remaining = queue.slice(offset);
      const checkpoint: MigrationCheckpoint = {
        ownerUid: params.uid,
        startedAt,
        completedSources: [],
        pendingItems: remaining,
        committedIds,
        batchSize,
        lastError: `Interrupted at batch ${batchIndex}`,
      };
      currentStore = saveMigrationCheckpoint(currentStore, params.uid, checkpoint, persist);
      return {
        store: currentStore,
        committedCount,
        remainingPendingCount: remaining.length,
        completed: false,
        error: checkpoint.lastError || undefined,
      };
    }

    const batch = queue.slice(offset, offset + batchSize);
    const nextUnified = [...(currentStore.unifiedMemories || []), ...batch];
    for (const item of batch) {
      committedIds.push(item.id);
    }
    committedCount += batch.length;

    const remaining = queue.slice(offset + batch.length);
    const checkpoint: MigrationCheckpoint | null =
      remaining.length > 0 || params.report.errors.length > 0
        ? {
            ownerUid: params.uid,
            startedAt,
            completedSources: [],
            pendingItems: remaining,
            committedIds,
            batchSize,
            lastError: params.report.errors.length > 0 ? params.report.errors[0] : null,
          }
        : null;

    currentStore = {
      ...currentStore,
      unifiedMemories: nextUnified,
      migrationCheckpoint: checkpoint,
    };
    saveLightweightCheckpointFallback(params.uid, checkpoint);
    if (persist) {
      savePersonalMemoryStore(params.uid, currentStore);
    }
    params.onBatchCommitted?.(batchIndex, committedCount, queue.length);
  }

  const sourcesScanned = (Object.keys(params.report.sourceBreakdown) as MigrationSource[]).filter(
    (s) => params.report.sourceBreakdown[s].available > 0
  );

  const logEntry: MigrationLogEntry = {
    id: `mig_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ownerUid: params.uid,
    runAt: new Date().toISOString(),
    sourcesScanned,
    importedCount: committedCount,
    duplicatesSkipped: params.report.duplicatesSkipped,
    skippedCount: params.report.skipped,
    errorCount: params.report.errors.length,
    resumedFromCheckpoint: resumed,
  };

  const finalCheckpoint =
    params.report.errors.length > 0 ? currentStore.migrationCheckpoint ?? null : null;

  currentStore = {
    ...currentStore,
    migrationLog: [logEntry, ...(currentStore.migrationLog || [])].slice(0, 50),
    migrationCheckpoint: finalCheckpoint,
  };
  saveLightweightCheckpointFallback(params.uid, finalCheckpoint);
  if (persist) {
    savePersonalMemoryStore(params.uid, currentStore);
  }

  return {
    store: currentStore,
    committedCount,
    remainingPendingCount: finalCheckpoint?.pendingItems.length || 0,
    completed: params.report.errors.length === 0,
  };
}

export async function executeChunkedMigrationWithCheckpointAsync(params: {
  store: PersonalMemoryStore;
  uid: string;
  report: ImportReport;
  batchSize?: number;
  persist?: boolean;
  onBatchCommitted?: (batchIndex: number, committedSoFar: number, total: number) => void;
  simulateBatchFailureAt?: number;
}): Promise<{
  store: PersonalMemoryStore;
  committedCount: number;
  remainingPendingCount: number;
  completed: boolean;
  error?: string;
}> {
  const batchSize = Math.max(1, params.batchSize ?? 25);
  const persist = params.persist !== false;
  const existingUnified = Array.isArray(params.store.unifiedMemories)
    ? [...params.store.unifiedMemories]
    : [];
  const checkpointPending =
    params.store.migrationCheckpoint?.ownerUid === params.uid
      ? params.store.migrationCheckpoint.pendingItems
      : [];
  const resumed = checkpointPending.length > 0;

  const queue: UnifiedMemoryItem[] = [];
  const working = [...existingUnified];
  for (const candidate of [...checkpointPending, ...params.report.migratedItems]) {
    if (candidate.ownerUid !== params.uid) continue;
    if (recordExistsInStore(working, generateDedupKey(candidate), candidate)) continue;
    working.push(candidate);
    queue.push({ ...candidate, migrationStatus: 'migrated' });
  }

  let currentStore: PersonalMemoryStore = {
    ...params.store,
    unifiedMemories: existingUnified,
  };

  let committedCount = 0;
  const committedIds = [...(params.store.migrationCheckpoint?.committedIds || [])];
  const startedAt = params.store.migrationCheckpoint?.startedAt || new Date().toISOString();

  for (let offset = 0, batchIndex = 0; offset < queue.length; offset += batchSize, batchIndex += 1) {
    if (params.simulateBatchFailureAt === batchIndex) {
      const remaining = queue.slice(offset);
      const checkpoint: MigrationCheckpoint = {
        ownerUid: params.uid,
        startedAt,
        completedSources: [],
        pendingItems: remaining,
        committedIds,
        batchSize,
        lastError: `Interrupted at batch ${batchIndex}`,
      };
      const cpRes = await saveMigrationCheckpointAsync(currentStore, params.uid, checkpoint, persist);
      return {
        store: cpRes.store,
        committedCount,
        remainingPendingCount: remaining.length,
        completed: false,
        error: cpRes.ok ? (checkpoint.lastError || undefined) : cpRes.error,
      };
    }

    const batch = queue.slice(offset, offset + batchSize);
    const nextUnified = [...(currentStore.unifiedMemories || []), ...batch];
    for (const item of batch) {
      committedIds.push(item.id);
    }
    committedCount += batch.length;

    const remaining = queue.slice(offset + batch.length);
    const checkpoint: MigrationCheckpoint | null =
      remaining.length > 0 || params.report.errors.length > 0
        ? {
            ownerUid: params.uid,
            startedAt,
            completedSources: [],
            pendingItems: remaining,
            committedIds,
            batchSize,
            lastError: params.report.errors.length > 0 ? params.report.errors[0] : null,
          }
        : null;

    currentStore = {
      ...currentStore,
      unifiedMemories: nextUnified,
      migrationCheckpoint: checkpoint,
    };
    saveLightweightCheckpointFallback(params.uid, checkpoint);
    if (persist) {
      const saveRes = await savePersonalMemoryStoreAsync(params.uid, currentStore);
      if (!saveRes.ok) {
        return {
          store: params.store,
          committedCount: 0,
          remainingPendingCount: queue.length,
          completed: false,
          error: saveRes.error,
        };
      }
      currentStore = saveRes.store;
    }
    params.onBatchCommitted?.(batchIndex, committedCount, queue.length);
  }

  const sourcesScanned = (Object.keys(params.report.sourceBreakdown) as MigrationSource[]).filter(
    (s) => params.report.sourceBreakdown[s].available > 0
  );

  const logEntry: MigrationLogEntry = {
    id: `mig_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ownerUid: params.uid,
    runAt: new Date().toISOString(),
    sourcesScanned,
    importedCount: committedCount,
    duplicatesSkipped: params.report.duplicatesSkipped,
    skippedCount: params.report.skipped,
    errorCount: params.report.errors.length,
    resumedFromCheckpoint: resumed,
  };

  const finalCheckpoint =
    params.report.errors.length > 0 ? currentStore.migrationCheckpoint ?? null : null;

  currentStore = {
    ...currentStore,
    migrationLog: [logEntry, ...(currentStore.migrationLog || [])].slice(0, 50),
    migrationCheckpoint: finalCheckpoint,
  };
  saveLightweightCheckpointFallback(params.uid, finalCheckpoint);
  if (persist) {
    const saveRes = await savePersonalMemoryStoreAsync(params.uid, currentStore);
    if (!saveRes.ok) {
      return {
        store: currentStore,
        committedCount,
        remainingPendingCount: finalCheckpoint?.pendingItems.length || 0,
        completed: false,
        error: saveRes.error,
      };
    }
    currentStore = saveRes.store;
  }

  return {
    store: currentStore,
    committedCount,
    remainingPendingCount: finalCheckpoint?.pendingItems.length || 0,
    completed: params.report.errors.length === 0,
  };
}

export function commitUnifiedMigrationToStore(
  store: PersonalMemoryStore,
  uid: string,
  report: ImportReport,
  options?: { persist?: boolean; resumedFromCheckpoint?: boolean; batchSize?: number }
): { store: PersonalMemoryStore; committedCount: number } {
  const res = executeChunkedMigrationWithCheckpoint({
    store,
    uid,
    report,
    batchSize: options?.batchSize ?? 25,
    persist: options?.persist,
  });
  return { store: res.store, committedCount: res.committedCount };
}

/**
 * User-controlled one-time Cloud Study Mistakes import.
 */
export async function importCloudStudyMistakesWithConsent(params: {
  store: PersonalMemoryStore;
  uid: string;
  userConfirmedCloudRead: boolean;
  cachedStudyMistakes?: StudyMistake[] | null;
  fetchStudyMistakes: () => Promise<StudyMistake[]>;
  persist?: boolean;
}): Promise<{
  ok: boolean;
  store: PersonalMemoryStore;
  importedCount: number;
  duplicatesSkipped: number;
  skipped: number;
  firestoreReadPerformed: boolean;
  error?: string;
}> {
  if (!params.userConfirmedCloudRead) {
    return {
      ok: false,
      store: params.store,
      importedCount: 0,
      duplicatesSkipped: 0,
      skipped: 0,
      firestoreReadPerformed: false,
      error: 'Explicit user confirmation is required before reading cloud Study Mistakes.',
    };
  }

  try {
    const usedCache = Array.isArray(params.cachedStudyMistakes) && params.cachedStudyMistakes.length > 0;
    const cloudMistakes = usedCache
      ? params.cachedStudyMistakes!
      : await params.fetchStudyMistakes();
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
      id: `mig_cloud_sm_${Date.now()}`,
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
      if (typeof indexedDB !== 'undefined') {
        const saveRes = await savePersonalMemoryStoreAsync(params.uid, nextStore);
        if (!saveRes.ok) {
          return {
            ok: false,
            store: params.store,
            importedCount: 0,
            duplicatesSkipped: 0,
            skipped: 0,
            firestoreReadPerformed: !usedCache,
            error: saveRes.error,
          };
        }
      } else {
        savePersonalMemoryStore(params.uid, nextStore);
      }
    }

    return {
      ok: true,
      store: nextStore,
      importedCount,
      duplicatesSkipped,
      skipped,
      firestoreReadPerformed: !usedCache,
    };
  } catch (err) {
    return {
      ok: false,
      store: params.store,
      importedCount: 0,
      duplicatesSkipped: 0,
      skipped: 0,
      firestoreReadPerformed: true,
      error: err instanceof Error ? err.message : 'Failed to import cloud study mistakes.',
    };
  }
}

/**
 * User-controlled one-time Cloud Decision Journal import.
 */
export async function importCloudDecisionJournalWithConsent(params: {
  store: PersonalMemoryStore;
  uid: string;
  userConfirmedCloudRead: boolean;
  fetchDecisionEntries: () => Promise<DecisionEntry[]>;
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
      error: 'Explicit user confirmation is required before reading cloud Decision Journal.',
    };
  }

  try {
    const cloudEntries = await params.fetchDecisionEntries();
    const existingUnified = Array.isArray(params.store.unifiedMemories)
      ? [...params.store.unifiedMemories]
      : [];

    let importedCount = 0;
    let duplicatesSkipped = 0;
    let skipped = 0;

    for (const entry of cloudEntries) {
      if (!entry || !entry.id) {
        skipped += 1;
        continue;
      }
      if (entry.userId && entry.userId !== params.uid) {
        skipped += 1;
        continue;
      }
      const unified = migrateDecisionJournalEntry(entry as LegacyDecisionJournalEntry, params.uid);
      if (recordExistsInStore(existingUnified, generateDedupKey(unified), unified)) {
        duplicatesSkipped += 1;
        continue;
      }
      existingUnified.push(unified);
      importedCount += 1;
    }

    const logEntry: MigrationLogEntry = {
      id: `mig_cloud_dj_${Date.now()}`,
      ownerUid: params.uid,
      runAt: new Date().toISOString(),
      sourcesScanned: ['decision_journal'],
      importedCount,
      duplicatesSkipped,
      skippedCount: skipped,
      errorCount: 0,
    };

    const nextStore: PersonalMemoryStore = {
      ...params.store,
      unifiedMemories: existingUnified,
      migrationLog: [logEntry, ...(params.store.migrationLog || [])].slice(0, 50),
    };

    if (params.persist !== false) {
      if (typeof indexedDB !== 'undefined') {
        const saveRes = await savePersonalMemoryStoreAsync(params.uid, nextStore);
        if (!saveRes.ok) {
          return {
            ok: false,
            store: params.store,
            importedCount: 0,
            duplicatesSkipped: 0,
            skipped: 0,
            error: saveRes.error,
          };
        }
      } else {
        savePersonalMemoryStore(params.uid, nextStore);
      }
    }

    return { ok: true, store: nextStore, importedCount, duplicatesSkipped, skipped };
  } catch (err) {
    return {
      ok: false,
      store: params.store,
      importedCount: 0,
      duplicatesSkipped: 0,
      skipped: 0,
      error: err instanceof Error ? err.message : 'Failed to import cloud Decision Journal.',
    };
  }
}

/**
 * User-controlled one-time Cloud Time Capsule import.
 * Strictly imports unlocked letters only; never exposes or unlocks sealed letters.
 */
export async function importCloudTimeCapsuleWithConsent(params: {
  store: PersonalMemoryStore;
  uid: string;
  userConfirmedCloudRead: boolean;
  fetchTimeCapsules: () => Promise<TimeCapsuleLetter[]>;
  persist?: boolean;
}): Promise<{
  ok: boolean;
  store: PersonalMemoryStore;
  importedCount: number;
  duplicatesSkipped: number;
  skippedSealed: number;
  error?: string;
}> {
  if (!params.userConfirmedCloudRead) {
    return {
      ok: false,
      store: params.store,
      importedCount: 0,
      duplicatesSkipped: 0,
      skippedSealed: 0,
      error: 'Explicit user confirmation is required before reading cloud Time Capsules.',
    };
  }

  try {
    const cloudLetters = await params.fetchTimeCapsules();
    const existingUnified = Array.isArray(params.store.unifiedMemories)
      ? [...params.store.unifiedMemories]
      : [];

    let importedCount = 0;
    let duplicatesSkipped = 0;
    let skippedSealed = 0;

    for (const letter of cloudLetters) {
      if (!letter || !letter.id) {
        skippedSealed += 1;
        continue;
      }
      if (letter.userId && letter.userId !== params.uid) {
        skippedSealed += 1;
        continue;
      }
      const unified = migrateTimeCapsuleLetter(letter as LegacyTimeCapsuleLetter, params.uid);
      if (!unified) {
        skippedSealed += 1;
        continue;
      }
      if (recordExistsInStore(existingUnified, generateDedupKey(unified), unified)) {
        duplicatesSkipped += 1;
        continue;
      }
      existingUnified.push(unified);
      importedCount += 1;
    }

    const logEntry: MigrationLogEntry = {
      id: `mig_cloud_tc_${Date.now()}`,
      ownerUid: params.uid,
      runAt: new Date().toISOString(),
      sourcesScanned: ['time_capsule'],
      importedCount,
      duplicatesSkipped,
      skippedCount: skippedSealed,
      errorCount: 0,
    };

    const nextStore: PersonalMemoryStore = {
      ...params.store,
      unifiedMemories: existingUnified,
      migrationLog: [logEntry, ...(params.store.migrationLog || [])].slice(0, 50),
    };

    if (params.persist !== false) {
      if (typeof indexedDB !== 'undefined') {
        const saveRes = await savePersonalMemoryStoreAsync(params.uid, nextStore);
        if (!saveRes.ok) {
          return {
            ok: false,
            store: params.store,
            importedCount: 0,
            duplicatesSkipped: 0,
            skippedSealed: 0,
            error: saveRes.error,
          };
        }
      } else {
        savePersonalMemoryStore(params.uid, nextStore);
      }
    }

    return { ok: true, store: nextStore, importedCount, duplicatesSkipped, skippedSealed };
  } catch (err) {
    return {
      ok: false,
      store: params.store,
      importedCount: 0,
      duplicatesSkipped: 0,
      skippedSealed: 0,
      error: err instanceof Error ? err.message : 'Failed to import cloud Time Capsules.',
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
