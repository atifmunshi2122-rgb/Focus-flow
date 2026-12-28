/**
 * Mistake Memory OS — Strongly Typed Data Model
 * Central, evidence-based, deterministic mistake capture & contextual reminder system.
 * Zero AI, strictly distinguishes personal learning mistakes from system errors & missed commitments.
 */

export type MistakeSourceModule =
  | 'study_quiz'
  | 'exam_simulator'
  | 'study_revision'
  | 'career_coding'
  | 'tasks_planner'
  | 'finance_input'
  | 'manual';

export type MistakeClassification =
  | 'learning_mistake'
  | 'repeated_incorrect'
  | 'missed_commitment'
  | 'incorrect_input'
  | 'system_error'
  | 'user_confirmed';

export type MistakeEvidenceLevel =
  | 'verified_source_event'
  | 'user_confirmed'
  | 'inferred_repeated'
  | 'needs_review';

export type MistakeStatus =
  | 'new'
  | 'needs_review'
  | 'reviewing'
  | 'learned'
  | 'repeated'
  | 'archived';

export type ReviewOutcome =
  | 'recalled_correctly'
  | 'still_incorrect'
  | 'partially_understood'
  | 'needs_practice'
  | 'marked_learned';

export interface NormalizedMistakeEvent {
  eventId: string;
  userId: string;
  sourceModule: MistakeSourceModule;
  sourceRecordId: string;
  classification: MistakeClassification;
  evidenceLevel: MistakeEvidenceLevel;
  topicId?: string;
  topicName?: string;
  questionId?: string;
  title: string;
  userAnswer?: string;
  correctAnswer?: string;
  explanation?: string;
  occurredAt: string; // ISO
}

export interface MistakeReviewLog {
  id: string;
  outcome: ReviewOutcome;
  reviewedAt: string; // ISO
  nextReviewAt: string | null; // YYYY-MM-DD
}

export type AcademicMistakeCategory =
  | 'conceptual_misunderstanding'
  | 'knowledge_gap'
  | 'formula_misunderstanding'
  | 'calculation_error'
  | 'sign_or_notation_error'
  | 'recall_failure'
  | 'misreading_question'
  | 'incorrect_method_application'
  | 'repeated_exam_mistake'
  | 'incomplete_revision';

export type ExecutionMistakeCategory =
  | 'repeated_task_abandonment'
  | 'incorrect_task_sequencing'
  | 'unrealistic_planning'
  | 'repeated_scheduling_conflict'
  | 'routine_adherence_failure';

export type DetailedMistakeCategory =
  | AcademicMistakeCategory
  | ExecutionMistakeCategory;

export type RootCauseConfidence =
  | 'confirmed_root_cause'
  | 'probable_cause'
  | 'unknown_cause';

export type MistakeResolutionState =
  | 'detected'
  | 'under_analysis'
  | 'correction_pending'
  | 'practicing'
  | 'verification_pending'
  | 'resolved'
  | 'reopened'
  | 'archived';

export interface CorrectionStrategyRecord {
  id: string;
  methodText: string;
  linkedMaterialRefs?: string[];
  practiceSuggestion?: string;
  workedCount: number;
  failedCount: number;
  lastUsedAt?: string;
}

export interface MistakeRecord {
  id: string;
  userId: string;
  compositeKey: string; // Deterministic match key for repeated mistakes
  title: string;
  sourceModule: MistakeSourceModule;
  sourceRecordIds: string[];
  eventIds: string[];
  classification: MistakeClassification;
  evidenceLevel: MistakeEvidenceLevel;
  topicId?: string;
  topicName?: string;
  questionId?: string;
  userAnswer?: string;
  correctAnswer?: string;
  explanation?: string;
  reason: string; // Defaults to 'Reason not recorded' — never fabricated
  lesson: string; // User-editable
  tags: string[];
  occurrenceCount: number;
  firstOccurredAt: string;
  lastOccurredAt: string;
  status: MistakeStatus;
  reviewIntervalDays: number;
  nextReviewAt: string | null; // YYYY-MM-DD
  reviewHistory: MistakeReviewLog[];
  createdAt: string;
  updatedAt: string;
  /** Extended Mistake Intelligence fields (backward-compatible) */
  detailedCategory?: DetailedMistakeCategory;
  subjectCode?: string;
  conceptName?: string;
  occurrenceReference?: string;
  rootCauseConfidence?: RootCauseConfidence;
  rootCauseSummary?: string;
  resolutionState?: MistakeResolutionState;
  correctionStrategy?: CorrectionStrategyRecord;
  verificationSuccessCount?: number;
  requiredVerifications?: number;
  reopenCount?: number;
  trend?: 'increasing' | 'decreasing' | 'stable';
  /** Bounded-history overflow counters (preserves historical evidence without unbounded arrays) */
  archivedEventIdsCount?: number;
  archivedReviewCount?: number;
  schemaVersion: 1;
}

export interface MistakeCaptureSettings {
  captureStudyQuiz: boolean;
  captureExamSimulator: boolean;
  captureCodingAttempts: boolean;
  captureMissedCommitments: boolean;
  captureFinanceInput: boolean;
  contextualPopupsEnabled: boolean;
  popupFrequency: 'once_per_session' | 'repeated_only' | 'always' | 'disabled';
  hiddenPreviewInNotifications: boolean;
  quietStartHour: number;
  quietEndHour: number;
}

export interface MistakeMemoryStore {
  records: MistakeRecord[];
  processedEventIds: string[];
  shownPopupKeys: string[];
  settings: MistakeCaptureSettings;
  schemaVersion: 1 | 2;
  /** Optimistic concurrency & persistence metadata (backward-compatible) */
  userId?: string;
  version?: number;
  updatedAt?: string;
  archivedRecordsCount?: number;
}
