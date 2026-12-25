/**
 * Personal Memory OS 1.0 + 2.0 + Unified — Strongly Typed Local-First Data Model
 * Firebase Spark compliant: ZERO Firestore reads/writes/deletes during normal module operation.
 * Zero AI, zero fabricated memories or speculative connections.
 * Unified Memory Library supports migration from legacy sources.
 */

export type MemoryImportance = 'low' | 'normal' | 'high' | 'critical';

export type PersonalMemoryCategory =
  | 'Study Mistakes'
  | 'Repeated Task Misses'
  | 'Productivity Patterns'
  | 'Habit Patterns'
  | 'Important Decisions'
  | 'User Preferences'
  | 'Lessons Learned'
  | 'Personal Preferences'
  | 'Important Information'
  | 'Goals'
  | 'Future Plans'
  | 'Important Dates'
  | 'Personal Rules'
  | 'Ideas and Notes'
  | string;

export interface MemoryVersionSnapshot {
  version: number;
  title: string;
  content: string;
  updatedAt: string;
}

export type MemoryObservationKind = 'observed' | 'inferred';

export interface PersonalMemoryItem {
  id: string;
  ownerUid: string;
  conflictKey?: string; // Optional user-defined key for deterministic conflict detection
  dedupeKey?: string; // Deterministic key for automatic capture deduplication/recurrence
  title: string;
  content: string;
  category: PersonalMemoryCategory;
  tags: string[];
  topicId?: string;
  subjectId?: string;
  taskId?: string;
  importance: MemoryImportance;
  pinned: boolean;
  archived: boolean;
  reminderEnabled: boolean;
  reminderAt?: string | null;
  dismissedUntil?: string | null;
  resolved?: boolean;
  source: 'user_created' | 'inbox_classified' | 'auto_captured' | 'drive_restored';
  sourceEventIds?: string[];
  occurrenceCount?: number;
  observationKind?: MemoryObservationKind;
  confidence?: number; // 0..1 (1.0 for direct observed facts, <1.0 for inferred patterns)
  version: number;
  versionHistory: MemoryVersionSnapshot[];
  reviewIntervalDays: number;
  nextReviewAt: string | null; // YYYY-MM-DD
  reviewCount: number;
  status: 'active' | 'learned' | 'needs_practice';
  createdAt: string;
  updatedAt: string;
  schemaVersion: 1;
}

export interface LessonMemoryItem {
  id: string;
  ownerUid: string;
  linkedMistakeId?: string | null;
  topicId?: string;
  title: string;
  whatHappened: string;
  whatIWasTryingToDo: string;
  whatIShouldRemember: string;
  nextAction: string;
  tags: string[];
  important: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryInboxItem {
  id: string;
  ownerUid: string;
  title: string;
  content: string;
  fingerprint: string;
  tag?: string;
  sourceRef?: string;
  archived: boolean;
  createdAt: string;
}

export type MemoryTimelineEventType =
  | 'memory_created'
  | 'memory_updated'
  | 'memory_auto_captured'
  | 'memory_recurred'
  | 'memory_resolved'
  | 'memory_archived'
  | 'memory_restored'
  | 'memory_deleted'
  | 'memory_reviewed'
  | 'memory_learned'
  | 'lesson_created'
  | 'inbox_captured'
  | 'inbox_classified';

export interface MemoryTimelineEvent {
  id: string;
  ownerUid: string;
  eventType: MemoryTimelineEventType;
  title: string;
  relatedId: string;
  occurredAt: string; // ISO
  dateKey: string; // YYYY-MM-DD
}

export type MemoryRelationType =
  | 'related_to'
  | 'derived_from'
  | 'linked_to'
  | 'occurred_in'
  | 'learned_from'
  | 'requires_review';

export interface MemoryRelationshipEdge {
  id: string;
  ownerUid: string;
  fromId: string;
  fromType: 'memory' | 'lesson' | 'mistake' | 'topic' | 'task';
  toId: string;
  toType: 'memory' | 'lesson' | 'mistake' | 'topic' | 'task';
  relation: MemoryRelationType;
  createdAt: string;
}

export interface PersonalMemorySettings {
  automaticMemoryEnabled: boolean;
  automaticMistakeCapture: boolean;
  googleDriveBackupEnabled: boolean;
  driveSyncIntervalMs: number;
  personalMemoryReminders: boolean;
  beforeYouStartEnabled: boolean;
  popupFrequency: 'once_per_session' | 'due_only' | 'disabled';
  quietStartHour: number;
  quietEndHour: number;
  dailyReminderLimit: number;
}

export interface MigrationLogEntry {
  id: string;
  ownerUid: string;
  runAt: string;
  sourcesScanned: MigrationSource[];
  importedCount: number;
  duplicatesSkipped: number;
  skippedCount: number;
  errorCount: number;
  resumedFromCheckpoint?: boolean;
  cloudStudyMistakesImported?: number;
}

export interface MigrationCheckpoint {
  ownerUid: string;
  startedAt: string;
  completedSources: MigrationSource[];
  pendingItems: UnifiedMemoryItem[];
  committedIds?: string[];
  failedSources?: Array<{ source: MigrationSource; error: string }>;
  batchSize?: number;
  lastError?: string | null;
}

export interface PersonalMemoryStore {
  memories: PersonalMemoryItem[];
  lessons: LessonMemoryItem[];
  inbox: MemoryInboxItem[];
  timeline: MemoryTimelineEvent[];
  relationships: MemoryRelationshipEdge[];
  customCategories: string[];
  deletedIds?: string[]; // Tombstones to prevent deleted memories from resurrecting during merge/restore
  unifiedMemories?: UnifiedMemoryItem[];
  migrationLog?: MigrationLogEntry[];
  migrationCheckpoint?: MigrationCheckpoint | null;
  settings: PersonalMemorySettings;
  lastBackupAt: string | null;
  updatedAt?: string;
  schemaVersion: 2;
}

/**
 * UNIFIED MEMORY LIBRARY TYPES (new — migration support)
 */

// Migration source identifiers
export type MigrationSource =
  | 'personal_memory_os'
  | 'lesson_memory'
  | 'memory_inbox'
  | 'personal_diary'
  | 'mistake_memory'
  | 'decision_journal'
  | 'nightly_journal'
  | 'study_mistakes_firestore'
  | 'time_capsule'
  | 'unknown';

// Migration status tracking
export type MigrationStatus =
  | 'pending'
  | 'migrated'
  | 'duplicate'
  | 'skipped'
  | 'error';

// Metadata preserved from original source record
export interface MigrationRecordMetadata {
  originalTitle?: string;
  originalContent?: string;
  originalCreatedAt?: string;
  originalUpdatedAt?: string;
  originalCategory?: string;
  originalSourceModule?: string;
  originalSourceRecordId?: string;
  originalTags?: string[];
  originalImportance?: MemoryImportance;
  originalResolved?: boolean;
  originalSeverity?: 'High' | 'Medium' | 'Low';
  originalUnlockDate?: string;
  originalSealedAt?: string;
  originalIsUnlocked?: boolean;
  originalIsSealed?: boolean;
  attachmentRefs?: Array<{
    attachmentId: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    uploadedAt: string;
    caption?: string;
  }>;
  [key: string]: unknown;
}

// A unified memory item that can hold records from any legacy source
export interface UnifiedMemoryItem {
  id: string;
  ownerUid: string;
  originalTitle: string;
  originalContent: string;
  category: PersonalMemoryCategory;
  originalCreatedAt: string;
  originalUpdatedAt?: string;
  subjectId?: string;
  sourceModule: MigrationSource;
  sourceRecordId: string;
  tags: string[];
  importance: MemoryImportance;
  resolved?: boolean;
  migrationStatus: MigrationStatus;
  originalMetadata: MigrationRecordMetadata;
  createdAt: string; // ISO — when migrated into unified store
  updatedAt: string; // ISO — last update in unified store
  schemaVersion: 1;
}

// Legacy record interfaces (for migration engine to read from various sources)

// Legacy Personal Memory OS record (from IndexedDB/localStorage)
export interface LegacyPersonalMemoryRecord {
  id: string;
  ownerUid: string;
  title: string;
  content: string;
  category: PersonalMemoryCategory;
  tags?: string[];
  topicId?: string;
  subjectId?: string;
  taskId?: string;
  importance?: MemoryImportance;
  pinned?: boolean;
  archived?: boolean;
  source?: string;
  sourceEventIds?: string[];
  occurrenceCount?: number;
  observationKind?: 'observed' | 'inferred';
  confidence?: number;
  version?: number;
  versionHistory?: Array<{
    version: number;
    title: string;
    content: string;
    updatedAt: string;
  }>;
  reviewIntervalDays?: number;
  nextReviewAt?: string | null;
  reviewCount?: number;
  status?: 'active' | 'learned' | 'needs_practice';
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;
}

// Legacy Mistake Memory record (from localStorage)
export interface LegacyMistakeRecord {
  id: string;
  userId: string;
  title: string;
  sourceModule: 'study_quiz' | 'exam_simulator' | 'study_revision' | 'career_coding' | 'tasks_planner' | 'finance_input' | 'manual';
  classification?: 'learning_mistake' | 'repeated_incorrect' | 'missed_commitment' | 'incorrect_input' | 'system_error' | 'user_confirmed';
  evidenceLevel?: 'verified_source_event' | 'user_confirmed' | 'inferred_repeated' | 'needs_review';
  topicId?: string;
  topicName?: string;
  questionId?: string;
  userAnswer?: string;
  correctAnswer?: string;
  explanation?: string;
  reason: string;
  lesson: string;
  tags: string[];
  occurrenceCount: number;
  firstOccurredAt: string;
  lastOccurredAt: string;
  status: 'new' | 'needs_review' | 'reviewing' | 'learned' | 'repeated' | 'archived';
  reviewIntervalDays: number;
  nextReviewAt: string | null;
  reviewHistory?: Array<{
    outcome: 'recalled_correctly' | 'still_incorrect' | 'partially_understood' | 'needs_practice' | 'marked_learned';
    reviewedAt: string;
    nextReviewAt: string | null;
  }>;
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;
}

// Legacy Decision Journal entry (from localStorage)
export interface LegacyDecisionJournalEntry {
  id: string;
  userId: string;
  title: string;
  category: 'career' | 'academic' | 'financial' | 'personal' | 'health';
  rationale: string;
  expectedOutcome: string;
  confidenceScore: number;
  expectedReviewDate: string;
  reviewIntervalDays: number;
  status: 'pending_review' | 'reviewed';
  actualOutcome?: string;
  lessonsLearned?: string;
  reviewedAt?: string;
  createdAt: string;
}

// Legacy Nightly Journal entry (from localStorage)
export interface LegacyNightlyJournalEntry {
  date: string;
  win: string;
  blocker: string;
  tomorrowTopGoal: string;
  energy: 1 | 2 | 3 | 4 | 5;
  shutdownCompleted: boolean;
}

// Legacy Time Capsule letter (from localStorage + API)
export interface LegacyTimeCapsuleLetter {
  id: string;
  userId: string;
  title: string;
  content: string;
  unlockDate: string;
  isUnlocked: boolean;
  isSealed: boolean;
  sealedAt: string;
  createdAt: string;
}

// Dedup key for deterministic duplicate detection
export interface MigrationDedupKey {
  sourceModule: MigrationSource;
  sourceRecordId: string;
  ownerUid: string;
}

// Import result report
export interface ImportReport {
  totalAvailable: number;
  alreadyExists: number;
  imported: number;
  duplicatesSkipped: number;
  skipped: number;
  errors: string[];
  migratedItems: UnifiedMemoryItem[];
  sourceBreakdown: Record<
    MigrationSource,
    {
      available: number;
      newToImport: number;
      duplicates: number;
      skipped: number;
    }
  >;
  details: Array<{
    id: string;
    sourceModule?: MigrationSource;
    action: 'imported' | 'skipped_duplicate' | 'skipped_error' | 'skipped_policy' | 'already_exists';
    reason?: string;
  }>;
}