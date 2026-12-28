/**
 * FocusFlow — Unified Memory Intelligence System Types
 *
 * Five-layer memory architecture:
 * 1. Working Memory (short-lived active operational context)
 * 2. Episodic Memory (immutable, idempotent event provenance)
 * 3. Semantic / Personal Memory (confirmed vs inferred preferences)
 * 4. Learning Memory (concept-level recall & spaced repetition)
 * 5. Long-Term Memory (periodic deterministic summaries with source links)
 */

export type MemoryLayerKind =
  | 'working'
  | 'episodic'
  | 'semantic'
  | 'learning'
  | 'long_term';

export type MemorySourceOs =
  | 'study'
  | 'habit'
  | 'health'
  | 'daily_mission'
  | 'focus'
  | 'rpg'
  | 'college';

export type EpisodicEventType =
  | 'task_completed'
  | 'study_session_completed'
  | 'habit_occurrence_completed'
  | 'mission_skipped'
  | 'mission_paused'
  | 'goal_milestone_achieved'
  | 'learning_mistake_recorded'
  | 'revision_performed';

export interface WorkingMemoryRecord {
  id: string;
  userId: string;
  activeMissionId?: string;
  activeStudySessionId?: string;
  currentTopicId?: string;
  currentSubtopic?: string;
  incompleteProgressPct?: number;
  temporaryContext?: string;
  currentTaskSequence?: string[];
  deviceId?: string;
  /** Working memory is NEVER authoritative completion data */
  authoritativeCompletion: false;
  expiresAtIso: string;
  updatedAt: string;
  version: number;
}

export interface EpisodicMemoryEvent {
  eventId: string;
  idempotencyKey: string;
  userId: string;
  sourceOs: MemorySourceOs;
  sourceRecordId: string;
  occurrenceId?: string;
  eventType: EpisodicEventType;
  occurredAtIso: string;
  sourceVersion: number;
  metadata?: Record<string, string | number | boolean>;
  recordedAtIso: string;
}

export type SemanticPreferenceStatus =
  | 'confirmed'
  | 'inferred_pending_confirmation'
  | 'stale'
  | 'conflicting';

export type MemoryClassification =
  | 'explicit_user_fact'
  | 'user_confirmed_preference'
  | 'verified_activity_record'
  | 'observed_behaviour_pattern'
  | 'ai_inferred_hypothesis'
  | 'temporary_context'
  | 'historical_fact'
  | 'user_corrected_information';

export type MemoryPrivacyClass =
  | 'standard'
  | 'personal'
  | 'health_restricted'
  | 'project_scoped';

export interface MemoryGovernanceMetadata {
  classification: MemoryClassification;
  origin: string;
  createdAtIso: string;
  lastVerifiedAtIso: string;
  confidenceFormula: string;
  evidenceCount: number;
  validFromIso?: string;
  validUntilIso?: string;
  relatedSourceRecordId?: string;
  privacyClass: MemoryPrivacyClass;
  category: MemoryLayerKind;
}

export interface NegativeAvoidanceMemory {
  id: string;
  userId: string;
  kind:
    | 'ineffective_learning_method'
    | 'rejected_mission_approach'
    | 'unsuitable_schedule'
    | 'explicit_avoidance';
  targetKey: string;
  label: string;
  reason: string;
  failureCount: number;
  userApproved: boolean;
  active: boolean;
  createdAtIso: string;
  updatedAtIso: string;
  version: number;
}

export interface MemoryCorrectionRecord {
  id: string;
  targetMemoryId: string;
  layer: MemoryLayerKind;
  previousValue: string;
  correctedValue: string;
  correctedAtIso: string;
  invalidatedSummaryIds: string[];
  reason?: string;
}

export interface MemoryRetrievalTraceEntry {
  memoryId: string;
  layer: MemoryLayerKind;
  classification: MemoryClassification;
  whyRetrieved: string;
  confirmationStatus: string;
  freshness: 'fresh' | 'aging' | 'stale' | 'expired';
  materiallyAffected: boolean;
}

export interface MemoryContradictionReport {
  id: string;
  kind:
    | 'preference_conflict'
    | 'summary_source_mismatch'
    | 'inference_vs_explicit_fact'
    | 'historical_vs_current';
  memoryAId: string;
  memoryBId: string;
  explanation: string;
  requiresUserResolution: boolean;
  resolved: boolean;
}

export interface SemanticPreferenceMemory {
  id: string;
  userId: string;
  key: string;
  label: string;
  value: string;
  status: SemanticPreferenceStatus;
  confidence: number;
  observedCount: number;
  lastConfirmedAtIso?: string;
  effectiveFromIso?: string;
  effectiveUntilIso?: string;
  classification?: MemoryClassification;
  privacyClass?: MemoryPrivacyClass;
  domain?: 'study' | 'habit' | 'health' | 'project' | 'personal';
  origin?: string;
  sourceEvidenceIds: string[];
  updatedAt: string;
  version: number;
}

export interface LearningConceptMemory {
  id: string;
  userId: string;
  /** Linked to original Study OS topic */
  topicId: string;
  subjectCode: string;
  conceptName: string;
  understandingScore: number;
  recallAttempts: number;
  correctRecalls: number;
  mistakeCount: number;
  isWeakConcept: boolean;
  masteryEvidenceCount: number;
  intervalDays: number;
  easeFactor: number;
  nextReviewAtIso: string;
  lastReviewedAtIso?: string;
  updatedAt: string;
  version: number;
}

export type LongTermSummaryKind =
  | 'goal_milestone'
  | 'learning_trend'
  | 'project_context'
  | 'verified_pattern'
  | 'progress_summary'
  | 'stable_preference';

export interface LongTermMemorySummary {
  id: string;
  userId: string;
  kind: LongTermSummaryKind;
  title: string;
  summaryText: string;
  sourceEventIds: string[];
  createdAtIso: string;
  refreshedAtIso: string;
  version: number;
}

export interface MemoryPrivacySettings {
  pausedLayers: MemoryLayerKind[];
  consentedLayers: Record<MemoryLayerKind, boolean>;
  stalePreferenceAfterDays: number;
}

export interface UnifiedMemoryStore {
  userId: string;
  working: Record<string, WorkingMemoryRecord>;
  episodic: EpisodicMemoryEvent[];
  semantic: Record<string, SemanticPreferenceMemory>;
  learning: Record<string, LearningConceptMemory>;
  longTerm: Record<string, LongTermMemorySummary>;
  negativeMemories?: Record<string, NegativeAvoidanceMemory>;
  correctionHistory?: MemoryCorrectionRecord[];
  deletedTombstones?: Record<string, string>;
  retrievalTraces?: MemoryRetrievalTraceEntry[];
  privacy: MemoryPrivacySettings;
  version: number;
  updatedAt: string;
}

export type MemoryRetrievalContext =
  | 'study'
  | 'habit'
  | 'health'
  | 'daily_mission'
  | 'ai_assistance';

export interface MemoryRetrievalResult {
  accessDenied: boolean;
  context: MemoryRetrievalContext;
  working: WorkingMemoryRecord[];
  episodic: EpisodicMemoryEvent[];
  semantic: SemanticPreferenceMemory[];
  learning: LearningConceptMemory[];
  longTerm: LongTermMemorySummary[];
  staleDetectedIds: string[];
  totalReturned: number;
}

export interface MissionMemoryAdvisory {
  suggestedRevisionTopicIds: string[];
  weakConceptNames: string[];
  recommendedSessionMinutes: number | null;
  repeatedDeferralSourceIds: string[];
  personalizedExplanationHint: string | null;
  /** Memory NEVER mutates source OS state, cursors, or rewards */
  canMarkTaskComplete: false;
  canOverridePrerequisites: false;
  canMutateRotationCursor: false;
  canAwardXpOrCoins: false;
}
