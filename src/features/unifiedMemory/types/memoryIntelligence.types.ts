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

export type MistakeErrorNature =
  | 'careless'
  | 'conceptual'
  | 'calculation'
  | 'recall'
  | 'application';

export interface ErrorFingerprintRecord {
  fingerprintId: string;
  signature: string;
  errorNature: MistakeErrorNature;
  subjectId?: string;
  topicId?: string;
  rootCause: string;
  questionRef?: string;
  attemptRef?: string;
  occurrenceCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  /** Similar incorrect answers can still have different root causes; collisions never auto-merge. */
  collisionSafeKeys: string[];
  failedStrategyIds: string[];
  delayedVerificationStatus: 'pending' | 'scheduled' | 'passed' | 'failed';
  delayedVerificationDueAt?: string;
  independentPracticeCount: number;
}

export interface NearMissRecord {
  nearMissId: string;
  topicId?: string;
  subjectId?: string;
  questionRef?: string;
  attemptRef?: string;
  selfCorrected: boolean;
  errorNature: MistakeErrorNature;
  note?: string;
  recordedAt: string;
}

export type PreferenceContextScope =
  | 'new_topic'
  | 'revision'
  | 'limited_time'
  | 'focus_mode'
  | 'exam_prep'
  | 'global';

export interface ContextualPreference {
  preferenceId: string;
  key: string;
  value: string | number | boolean;
  scope: PreferenceContextScope;
  origin: 'explicit' | 'inferred';
  confirmationStatus: 'confirmed' | 'unconfirmed' | 'rejected';
  priority: number;
  effectiveFrom: string;
  effectiveUntil?: string;
  lastVerifiedAt: string;
  /** Explicit justification required before any scoped preference can be promoted globally. */
  globalPromotionJustified?: boolean;
}

export type PersonalBoundaryKind =
  | 'dnd_period'
  | 'unwanted_notification'
  | 'interaction_limit'
  | 'scheduling_restriction'
  | 'rejected_recommendation_style'
  | 'excluded_activity';

export interface PersonalBoundary {
  boundaryId: string;
  kind: PersonalBoundaryKind;
  label: string;
  rule: string;
  hardBoundary: boolean;
  active: boolean;
  startHour?: number;
  endHour?: number;
  blockedValues?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface DecisionContextRecord {
  decisionId: string;
  decision: string;
  /** Must be user-provided or empty; engine never invents rationales. */
  userRationale: string;
  relatedGoalId?: string;
  effectiveDate: string;
  status: 'active' | 'superseded' | 'reverted' | 'paused';
  historicalContext?: string;
  changes: Array<{
    changedAt: string;
    previousStatus: string;
    nextStatus: string;
    userNote?: string;
  }>;
}

export type SuccessMemoryCategory =
  | 'study_method'
  | 'correction_strategy'
  | 'task_duration'
  | 'revision_approach'
  | 'habit_pattern'
  | 'planning_strategy'
  | 'mission_config';

export interface SuccessMemoryRecord {
  successId: string;
  category: SuccessMemoryCategory;
  title: string;
  strategyKey: string;
  maturity: 'one_time_success' | 'repeatable_pattern';
  verifiedCount: number;
  evidenceRefs: string[];
  userApproved: boolean;
  firstSucceededAt: string;
  lastSucceededAt: string;
  /** Tracks whether it is still working recently. */
  active: boolean;
}

export interface BehaviourPatternRecord {
  patternId: string;
  description: string;
  domain: 'study' | 'habit' | 'health' | 'focus' | 'planning';
  supportingEventRefs: string[];
  sampleSize: number;
  confidence: number;
  /** Always true unless explicitly proven; prevents causal overclaiming. */
  correlationOnly: true;
  status: 'active' | 'stale' | 'rejected' | 'corrected';
  userCorrectionNote?: string;
  detectedAt: string;
  lastObservedAt: string;
}

export interface PersonalChangeDetectionResult {
  changeId: string;
  fieldKey: string;
  previousValue: unknown;
  observedValue: unknown;
  ambiguous: boolean;
  requiresUserConfirmation: boolean;
  applied: boolean;
  reason: string;
  detectedAt: string;
}

export type CrossMemorySourceKind =
  | 'mistake'
  | 'success'
  | 'learning'
  | 'personal'
  | 'behaviour_pattern'
  | 'episodic';

export interface CrossMemoryLink {
  linkId: string;
  fromKind: CrossMemorySourceKind;
  fromId: string;
  toKind: CrossMemorySourceKind;
  toId: string;
  relationship: 'supports' | 'mitigates' | 'contextualizes' | 'supersedes';
  provenanceNote: string;
  createdAt: string;
}

export interface SafeMemoryRecommendation {
  recommendationId: string;
  title: string;
  suggestion: string;
  epistemicStatus: 'verified_fact' | 'observed_pattern' | 'hypothesis';
  evidenceSummary: string;
  evidenceRefs: string[];
  respectedBoundaryIds: string[];
  isSuggestionOnly: true;
  canMutateSourceCompletion: false;
  canMutateRotationCursor: false;
  canAwardRewards: false;
}

export type ProceduralOrigin = 'user_defined' | 'inferred';
export type ExtendedMemoryLifecycleStatus =
  | 'active'
  | 'archived'
  | 'expired'
  | 'deleted';

export interface ProceduralWorkflowVersion {
  version: number;
  steps: string[];
  preferredMethod?: string;
  updatedAt: string;
  changeNote?: string;
}

export interface ProceduralMemoryRecord {
  procedureId: string;
  ownerId: string;
  title: string;
  category:
    | 'user_workflow'
    | 'learning_process'
    | 'project_workflow'
    | 'task_template'
    | 'execution_method';
  origin: ProceduralOrigin;
  steps: string[];
  preferredMethod?: string;
  relatedTopicOrProject?: string;
  currentVersion: number;
  versionHistory: ProceduralWorkflowVersion[];
  successfulExecutionRefs: string[];
  /** One successful attempt never proves universal effectiveness. */
  effectivenessStatus: 'unverified' | 'single_success' | 'proven_effective';
  status: ExtendedMemoryLifecycleStatus;
  provenance: string;
  createdAt: string;
  updatedAt: string;
}

export type ProspectiveTriggerKind =
  | 'time_based'
  | 'event_triggered'
  | 'condition_based'
  | 'review_date'
  | 'follow_up';

export type ProspectiveMemoryState =
  | 'pending'
  | 'triggered'
  | 'completed'
  | 'cancelled'
  | 'expired';

export interface ProspectiveMemoryRecord {
  prospectiveId: string;
  ownerId: string;
  intention: string;
  triggerKind: ProspectiveTriggerKind;
  triggerCondition: string;
  dueAtIso?: string;
  reviewPolicy?: string;
  state: ProspectiveMemoryState;
  /** Preserves original Task OS / Calendar identity; never duplicates task DB. */
  sourceTaskId?: string;
  calendarEventId?: string;
  respectAvailability: boolean;
  respectNotificationSettings: boolean;
  dedupeKey: string;
  provenance: string;
  createdAt: string;
  updatedAt: string;
  expiresAtIso?: string;
}

export type TypedRelationshipKind =
  | 'concept_to_mistake'
  | 'mistake_to_correction_strategy'
  | 'correction_to_verified_success'
  | 'topic_to_learning_evidence'
  | 'goal_to_project'
  | 'project_to_decision'
  | 'resource_to_topic'
  | 'preference_to_successful_workflow';

export interface RelationshipMemoryRecord {
  relationshipId: string;
  ownerId: string;
  sourceMemoryId: string;
  targetMemoryId: string;
  relationshipType: TypedRelationshipKind;
  sourceEvidence: string;
  confidence?: number;
  effectiveFrom: string;
  expiresAt?: string;
  status: ExtendedMemoryLifecycleStatus;
  provenance: string;
  createdAt: string;
  updatedAt: string;
}

export type ReferenceResourceType =
  | 'note'
  | 'book'
  | 'document'
  | 'pdf'
  | 'website'
  | 'project_doc'
  | 'study_material'
  | 'saved_explanation';

export interface ReferenceMemoryRecord {
  resourceId: string;
  ownerId: string;
  title: string;
  sourceRefOrUrl: string;
  resourceType: ReferenceResourceType;
  relatedTopicOrProject?: string;
  tags: string[];
  userAnnotation?: string;
  attribution: string;
  lastAccessedAt: string;
  usefulnessScore?: number;
  isAvailable: boolean;
  lastVerifiedAt: string;
  visibility: 'private' | 'shared';
  status: ExtendedMemoryLifecycleStatus;
  createdAt: string;
  updatedAt: string;
}

export interface UnifiedSessionRetrievalResult {
  sessionKind: 'study_session' | 'project_session' | 'future_reminder';
  boundedLimit: number;
  learning: LearningConceptMemory[];
  mistakes: ErrorFingerprintRecord[];
  successes: SuccessMemoryRecord[];
  procedural: ProceduralMemoryRecord[];
  references: ReferenceMemoryRecord[];
  personal: SemanticPreferenceMemory[];
  decisions: DecisionContextRecord[];
  episodic: EpisodicMemoryEvent[];
  prospective: ProspectiveMemoryRecord[];
  respectedBoundaryIds: string[];
}

export type ReflectionKind =
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'goal_based'
  | 'project_based'
  | 'learning_based';

export type ReflectionInsightStatus =
  | 'pending'
  | 'confirmed'
  | 'corrected'
  | 'rejected';

export interface ReflectionInsight {
  insightId: string;
  category:
    | 'achievement'
    | 'challenge'
    | 'repeated_mistake'
    | 'successful_strategy'
    | 'unfinished_commitment'
    | 'preference_change'
    | 'important_decision'
    | 'lesson_learned'
    | 'potential_improvement';
  /** Recorded factual observation vs interpretation */
  factStatement: string;
  interpretation?: string;
  isCorrelationOnly: boolean;
  supportingMemoryIds: string[];
  supportingEventIds: string[];
  status: ReflectionInsightStatus;
  userContextNote?: string;
  promotedToPreferenceId?: string;
}

export interface ReflectionRecord {
  reflectionId: string;
  ownerId: string;
  kind: ReflectionKind;
  title: string;
  periodStartIso: string;
  periodEndIso: string;
  targetGoalOrProjectId?: string;
  /** Strictly separated recorded facts vs interpretations */
  verifiedAchievements: string[];
  recurringChallenges: string[];
  repeatedMistakes: string[];
  successfulStrategies: string[];
  unfinishedCommitments: string[];
  goalAndPreferenceChanges: string[];
  importantDecisions: string[];
  lessonsLearned: string[];
  potentialImprovements: string[];
  insights: ReflectionInsight[];
  saved: boolean;
  deleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HistoricalComparisonMetric {
  metricName: string;
  previousPeriodValue: number;
  currentPeriodValue: number;
  delta: number;
  /** Only reported when both periods have non-zero/valid comparable evidence */
  comparable: boolean;
  evidenceSummary: string;
}

export interface HistoricalComparisonResult {
  comparisonType:
    | 'weekly'
    | 'monthly'
    | 'learning_performance'
    | 'preferences'
    | 'goal_progress'
    | 'strategy_effectiveness';
  previousLabel: string;
  currentLabel: string;
  metrics: HistoricalComparisonMetric[];
  qualitativeNotes: string[];
  insufficientEvidence: boolean;
}

export interface PersonalLessonRecord {
  lessonId: string;
  ownerId: string;
  title: string;
  lessonText: string;
  dedupeKey: string;
  consolidatedTargets: Array<
    'personal' | 'success' | 'mistake' | 'procedural' | 'long_term'
  >;
  sourceReflectionId?: string;
  supportingRefs: string[];
  confirmedAt: string;
  updatedAt: string;
}

export interface ReflectionRecallResponse {
  query: string;
  answered: boolean;
  summary: string;
  matchingReflections: ReflectionRecord[];
  supportingMemoryIds: string[];
  missingEvidenceNote?: string;
}

export type ReflectionActionTarget =
  | 'study_revision'
  | 'mistake_correction'
  | 'habit_adjustment'
  | 'goal_review'
  | 'project_follow_up'
  | 'mission_recommendation';

export interface ReflectionActionDraft {
  actionId: string;
  dedupeKey: string;
  sourceInsightId: string;
  target: ReflectionActionTarget;
  title: string;
  description: string;
  createdViaSourceService: true;
  /** Never mutates source completion, goals, schedules, rewards, or cursors automatically */
  mutatesGoalsOrSchedules: false;
  mutatesRewardsOrCursors: false;
  createdAt: string;
}

export interface ReflectionPrivacySettings {
  autoReflectionsEnabled: boolean;
  hideSensitiveDetailsInNotifications: boolean;
}

export type MetacognitiveKnowledgeState =
  | 'not_encountered'
  | 'introduced'
  | 'learning'
  | 'practicing'
  | 'uncertain'
  | 'recall_verified'
  | 'mastery_provisional'
  | 'mastery_sustained';

export type ConfidenceCalibrationStatus =
  | 'overconfident'
  | 'underconfident'
  | 'accurate'
  | 'insufficient_evidence';

export type KnowledgeGapKind =
  | 'not_learned'
  | 'partially_understood'
  | 'unanswered_question'
  | 'weak_prerequisite'
  | 'uncertain'
  | 'awaiting_verification';

export type FalseMasteryPatternKind =
  | 'high_confidence_poor_performance'
  | 'recognition_without_recall'
  | 'familiar_only_fragility'
  | 'immediate_only_decay';

export interface ConfidenceAttemptRecord {
  attemptId: string;
  sourceTopicId: string;
  questionRef?: string;
  /** Optional pre-attempt user estimate (0..1); never forced on every question. */
  userConfidence?: number;
  perceivedDifficulty?: 'easy' | 'medium' | 'hard';
  expectedCorrectness?: boolean;
  actualCorrectness: boolean;
  attemptMode: 'recognition' | 'independent_recall' | 'variation' | 'delayed_recall' | 'standard';
  errorCategory?: string;
  confidenceVsResult: 'calibrated' | 'overconfident' | 'underconfident' | 'unrated';
  supportingEvidence: string;
  recordedAt: string;
}

export interface ConceptMetacognitiveStateRecord {
  sourceTopicId: string;
  conceptName: string;
  state: MetacognitiveKnowledgeState;
  totalAttempts: number;
  independentRecallSuccesses: number;
  delayedRecallSuccesses: number;
  recentCorrectnessHistory: boolean[];
  lastAttemptAt?: string;
  updatedAt: string;
}

export interface KnowledgeGapRecord {
  gapId: string;
  sourceTopicId: string;
  subjectId?: string;
  prerequisiteTopicId?: string;
  kind: KnowledgeGapKind;
  description: string;
  evidenceRefs: string[];
  resolved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FalseMasterySignal {
  signalId: string;
  sourceTopicId: string;
  patternKind: FalseMasteryPatternKind;
  explanation: string;
  evidenceRefs: string[];
  detectedAt: string;
}

export interface ConfidenceCalibrationSummary {
  sampleCount: number;
  /** Explicitly separates user estimate from objectively measured accuracy */
  averageUserConfidence: number | null;
  measuredAccuracy: number | null;
  calibrationStatus: ConfidenceCalibrationStatus;
  confidenceTrend: 'rising' | 'falling' | 'stable' | 'insufficient_evidence';
}

export interface MetacognitiveMissionAdvisory {
  advisoryId: string;
  sourceTopicId: string;
  actionType:
    | 'targeted_revision'
    | 'independent_recall'
    | 'variation_practice'
    | 'prerequisite_review'
    | 'delayed_verification';
  reason: string;
  evidenceRefs: string[];
  /** Read-only guarantees */
  canMarkTopicComplete: false;
  canReduceUserRank: false;
  canMutateRotationCursor: false;
  canOverrideStudySequence: false;
}

export interface MetacognitiveMemoryStoreSlice {
  attempts: ConfidenceAttemptRecord[];
  conceptStates: Record<string, ConceptMetacognitiveStateRecord>;
  knowledgeGaps: Record<string, KnowledgeGapRecord>;
  falseMasterySignals: Record<string, FalseMasterySignal>;
}

export type MetaMemoryPriority =
  | 'critical'
  | 'high'
  | 'normal'
  | 'historical'
  | 'temporary';

export type MetaMemoryValidityState =
  | 'valid'
  | 'stale'
  | 'permanently_invalid'
  | 'historical_preserved';

export type MetaMemoryUtilityDomain =
  | 'study_recommendation'
  | 'mistake_correction'
  | 'mission_scheduling'
  | 'personalization'
  | 'project_decision';

export type MetaMemoryFeedbackKind =
  | 'useful'
  | 'not_relevant'
  | 'incorrect'
  | 'outdated'
  | 'important'
  | 'do_not_use_for_purpose';

export interface MetaMemoryIndexEntry {
  memoryId: string;
  layer: MemoryLayerKind;
  sourceOs?: string;
  priority: MetaMemoryPriority;
  importanceScore: number;
  validityState: MetaMemoryValidityState;
  userImportanceOverride?: MetaMemoryPriority;
  relevantToActiveGoal: boolean;
  explicitlyConfirmed: boolean;
  historicalSignificant: boolean;
  /** Frequent access alone never promotes permanent importance */
  accessCount: number;
  retrievedCount: number;
  helpedCount: number;
  notHelpedCount: number;
  utilityScore: number;
  relevanceScore: number;
  excludedPurposes: string[];
  updatedAt: string;
}

export interface MetaMemoryRetrievalStats {
  totalRequests: number;
  successfulRetrievals: number;
  failedSearches: number;
  frequentlyNeededIds: Record<string, number>;
  lastFailedQueries: string[];
}

export interface MetaMemoryFeedbackRecord {
  feedbackId: string;
  memoryId: string;
  kind: MetaMemoryFeedbackKind;
  purposeTag?: string;
  note?: string;
  recordedAt: string;
}

export interface MetaMemoryRecoveryReport {
  corruptedIndexesDetected: boolean;
  rebuiltIndexCount: number;
  corruptedSummaryIds: string[];
  recoveredSummaryIds: string[];
  unrecoverableSummaryIds: string[];
  recoveredAt: string;
}

export interface MetaMemorySlice {
  indexByMemoryId: Record<string, MetaMemoryIndexEntry>;
  byLayer: Record<MemoryLayerKind, string[]>;
  byPriority: Record<MetaMemoryPriority, string[]>;
  indexChecksum: string;
  retrievalStats: MetaMemoryRetrievalStats;
  feedbackHistory: MetaMemoryFeedbackRecord[];
  lastRecoveryReport?: MetaMemoryRecoveryReport;
}

export interface SparkMemoryQuotaConfig {
  maxDailyEstimatedReads: number;
  maxDailyEstimatedWrites: number;
  maxDailyEstimatedDeletes: number;
  maxDocBytes: number;
  warningRatio: number;
}

export interface SparkMemoryUsageSnapshot {
  dateKey: string;
  /** Locally estimated memory operations (distinct from actual Firebase billing metrics) */
  estimatedReads: number;
  estimatedWrites: number;
  estimatedDeletes: number;
  estimatedStoredBytes: number;
  activeListeners: number;
  warningTriggered: boolean;
  quotaExhausted: boolean;
  degradedMode: boolean;
}

export interface OfflineMemorySyncItem {
  syncId: string;
  idempotencyKey: string;
  userId: string;
  category: 'personal' | 'mistake' | 'learning' | 'success' | 'episodic' | 'long_term';
  payloadHash: string;
  essential: boolean;
  queuedAt: string;
  attempts: number;
}

export interface SparkSafeCloudCheckpoint {
  schemaVersion: 1;
  userId: string;
  payloadHash: string;
  byteSize: number;
  /** Only minimal meaningful cloud records; excludes working context & drafts */
  confirmedPersonal: Record<string, SemanticPreferenceMemory>;
  decisions: Record<string, DecisionContextRecord>;
  mistakeFingerprints: Record<string, ErrorFingerprintRecord>;
  learningSummaries: Record<string, LearningConceptMemory>;
  successPatterns: Record<string, SuccessMemoryRecord>;
  episodicPage: EpisodicMemoryEvent[];
  longTermSummaries: Record<string, LongTermMemorySummary>;
  aggregatedMetaStats: {
    totalRequests: number;
    successfulRetrievals: number;
    failedSearches: number;
    indexedCount: number;
  };
  checkpointedAt: string;
}

export interface EpisodicArchiveSummary {
  archivedCount: number;
  bySourceOs: Record<string, number>;
  byEventType: Record<string, number>;
  oldestArchivedAtIso?: string;
  newestArchivedAtIso?: string;
  lastArchivedAtIso?: string;
  archiveChunkIds: string[];
}

export interface UnifiedMemoryStore {
  userId: string;
  working: Record<string, WorkingMemoryRecord>;
  episodic: EpisodicMemoryEvent[];
  /** Compact aggregate preserving historical evidence when episodic window rotates */
  episodicArchiveSummary?: EpisodicArchiveSummary;
  /** Bounded recent idempotency keys for archived episodic events */
  seenEpisodicIdempotencyKeys?: string[];
  semantic: Record<string, SemanticPreferenceMemory>;
  learning: Record<string, LearningConceptMemory>;
  longTerm: Record<string, LongTermMemorySummary>;
  negativeMemories?: Record<string, NegativeAvoidanceMemory>;
  correctionHistory?: MemoryCorrectionRecord[];
  deletedTombstones?: Record<string, string>;
  retrievalTraces?: MemoryRetrievalTraceEntry[];
  contextualPreferences?: Record<string, ContextualPreference>;
  personalBoundaries?: Record<string, PersonalBoundary>;
  decisionMemories?: Record<string, DecisionContextRecord>;
  successMemories?: Record<string, SuccessMemoryRecord>;
  behaviourPatterns?: Record<string, BehaviourPatternRecord>;
  crossMemoryLinks?: CrossMemoryLink[];
  mistakeContexts?: {
    fingerprints: Record<string, ErrorFingerprintRecord>;
    nearMisses: NearMissRecord[];
  };
  proceduralMemories?: Record<string, ProceduralMemoryRecord>;
  prospectiveMemories?: Record<string, ProspectiveMemoryRecord>;
  relationshipMemories?: Record<string, RelationshipMemoryRecord>;
  referenceMemories?: Record<string, ReferenceMemoryRecord>;
  reflections?: Record<string, ReflectionRecord>;
  personalLessons?: Record<string, PersonalLessonRecord>;
  reflectionActions?: Record<string, ReflectionActionDraft>;
  reflectionPrivacy?: ReflectionPrivacySettings;
  metacognitiveMemory?: MetacognitiveMemoryStoreSlice;
  metaMemory?: MetaMemorySlice;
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

export type MemoryOperationPriorityClass =
  | 'essential'
  | 'important'
  | 'optional'
  | 'regenerable';

export type QuotaPressureState =
  | 'normal'
  | 'elevated'
  | 'high'
  | 'critical'
  | 'quota_exhausted';

export interface MemoryBudgetConfig {
  maxDailyReads: number;
  maxDailyWrites: number;
  maxDailyDeletes: number;
  maxStorageBytes: number;
  perCategoryMaxBytes: number;
  maxPendingSyncQueue: number;
  maxDocBytes: number;
  /** Reserves headroom for non-memory Firestore collections sharing Spark quotas */
  sharedProjectHeadroomRatio: number;
  stormWindowMs: number;
  maxEventsPerModuleWindow: number;
}

export interface GovernorCategoryMetrics {
  reads: number;
  writes: number;
  estimatedBytes: number;
}

export interface GovernedOfflineQueueItem {
  syncId: string;
  idempotencyKey: string;
  userId: string;
  moduleId: string;
  category: string;
  priorityClass: MemoryOperationPriorityClass;
  payloadHash: string;
  expectedSourceRevision?: number;
  status: 'pending' | 'synced' | 'failed';
  queuedAt: string;
  attempts: number;
  lastError?: string;
}

export interface MemoryResourceDashboardSnapshot {
  /** Explicitly distinguishes local estimates from actual Firebase Console billing metrics */
  isLocalEstimate: true;
  actualFirebaseUsageAvailable: false;
  pressureState: QuotaPressureState;
  circuitOpen: boolean;
  estimatedStorageBytes: number;
  estimatedReads: number;
  estimatedWrites: number;
  estimatedDeletes: number;
  outboundTransferBytes: number;
  activeListeners: number;
  pendingSyncCount: number;
  syncedCount: number;
  failedSyncCount: number;
  optionalOperationsDeferred: number;
  duplicateWritesPrevented: number;
  blockedStormModules: string[];
  unsyncedAtRiskWarning: boolean;
  byCategory: Record<string, GovernorCategoryMetrics>;
  /** Explicit channel separation: IndexedDB/localStorage/Drive vs Firestore (0 normal Memory ops) */
  localIndexedDbOps?: { reads: number; writes: number; deletes: number; estimatedBytes: number };
  localStorageFallbackOps?: { reads: number; writes: number; deletes: number };
  driveBackupOps?: { uploads: number; downloads: number };
  firestoreOps?: { reads: number; writes: number; deletes: number; note: string };
  storageChannelNote?: string;
}

export type MemoryBackupCategory =
  | 'personal'
  | 'learning'
  | 'mistake'
  | 'success'
  | 'long_term'
  | 'episodic'
  | 'procedural'
  | 'reference'
  | 'reflections'
  | 'relationships';

export type MemoryRecoveryMode =
  | 'full'
  | 'selected_categories'
  | 'selected_records'
  | 'local_cache_rebuild'
  | 'pending_sync_recovery';

export interface UnifiedMemoryBackupManifest {
  archiveId: string;
  schemaVersion: number;
  exportedAt: string;
  ownerUid: string;
  selectedCategories: MemoryBackupCategory[];
  recordCounts: Partial<Record<MemoryBackupCategory, number>>;
  checksum: string;
  encrypted: boolean;
  isAuthoritativeCloudBackup: false;
  localOnlyUnsyncedIds: string[];
}

export interface UnifiedMemoryBackupArchive {
  manifest: UnifiedMemoryBackupManifest;
  records: {
    personal?: Record<string, SemanticPreferenceMemory>;
    learning?: Record<string, LearningConceptMemory>;
    mistake?: Record<string, ErrorFingerprintRecord>;
    success?: Record<string, SuccessMemoryRecord>;
    long_term?: Record<string, LongTermMemorySummary>;
    episodic?: EpisodicMemoryEvent[];
    procedural?: Record<string, ProceduralMemoryRecord>;
    reference?: Record<string, ReferenceMemoryRecord>;
    reflections?: Record<string, ReflectionRecord>;
    relationships?: Record<string, RelationshipMemoryRecord>;
  };
}

export interface EncryptedMemoryBackupEnvelope {
  format: 'focusflow_encrypted_memory_backup_v1';
  algorithm: 'AES-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  saltBase64: string;
  ivBase64: string;
  ciphertextBase64: string;
  ownerUid: string;
  exportedAt: string;
}

export interface MemoryImportPreviewResult {
  valid: boolean;
  integrityValid: boolean;
  ownershipValid: boolean;
  unsupportedSchemaVersion: boolean;
  requiresExplicitConfirmation: true;
  newRecords: number;
  existingDuplicates: number;
  conflictingRecords: Array<{
    category: MemoryBackupCategory;
    recordId: string;
    reason: string;
  }>;
  invalidRecords: number;
  missingSourceRefs: string[];
  errorReason?: string;
}

export interface MemoryRestoreExecutionResult {
  applied: boolean;
  interrupted: boolean;
  mode: MemoryRecoveryMode;
  restoredCount: number;
  skippedDuplicateCount: number;
  skippedOlderConflictCount: number;
  pendingRemainingCount: number;
  rebuiltLocalIndexCount: number;
  authoritativeCloudConfirmed: boolean;
  errorReason?: string;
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
