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
  schemaVersion: 1;
}
