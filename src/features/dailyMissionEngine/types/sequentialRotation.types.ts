/**
 * FocusFlow Life OS — Sequential Cross-OS Task Rotation Types
 *
 * Strictly additive pointer-only model: Study OS, Habit OS, and Health OS remain
 * the authoritative source of truth. The rotation state NEVER stores duplicated
 * copies of task titles, descriptions, or source records — only stable occurrence
 * identities: `${sourceModule}:${sourceRecordId}:${occurrenceKey}`.
 */

import type { Habit } from '../../../types/index.ts';
import type {
  StudyExam,
  StudyGoal,
  StudyPlanTask,
  StudyRevision,
  StudySubject,
  StudyTopic,
} from '../../../types/study.ts';
import type { StudyTopicStage, UserConfiguredObjective } from './missionSource.types.ts';
import type { DailyMission } from './mission.types.ts';

export type RotationOsId = 'study' | 'habit' | 'health';

export const ROTATION_OS_ORDER: readonly RotationOsId[] = ['study', 'habit', 'health'] as const;

export const ROTATION_OS_META: Readonly<
  Record<RotationOsId, { label: string; shortLabel: string; accentHex: string }>
> = {
  study: { label: 'Study OS', shortLabel: 'Study', accentHex: '#818CF8' },
  habit: { label: 'Habit OS', shortLabel: 'Habit', accentHex: '#F59E0B' },
  health: { label: 'Health OS', shortLabel: 'Health', accentHex: '#34D399' },
};

export type RotationSourceKind =
  | 'study_topic'
  | 'study_plan_task'
  | 'study_revision'
  | 'habit'
  | 'health_objective';

/**
 * Stable, title-independent occurrence identity pointing back to the authoritative record.
 */
export interface RotationOccurrenceIdentity {
  sourceModule: RotationOsId;
  sourceKind: RotationSourceKind;
  sourceRecordId: string;
  /** Non-recurring Study topic stage / plan task key, or scheduled YYYY-MM-DD for Habit/Health. */
  occurrenceKey: string;
  /** Canonical identity string: `${sourceModule}:${sourceRecordId}:${occurrenceKey}` */
  canonicalKey: string;
  /** Derived missionId matching Daily Mission Engine conventions. */
  missionId: string;
  /** Optional stage for staged Study topics (`theory` -> `practice` -> `pyq`). */
  stage?: StudyTopicStage;
  /** Relevant scheduled date (YYYY-MM-DD) in the user's local timezone. */
  scheduledDate: string | null;
}

export type RotationSessionStatus = 'active' | 'abandoned';

export type RotationLockReleaseReason =
  | 'completed'
  | 'skipped'
  | 'cancelled'
  | 'rescheduled'
  | 'source_removed';

/**
 * Persisted active assignment pointer (zero duplicated task content).
 */
export interface ActiveRotationPointer extends RotationOccurrenceIdentity {
  /** OS slot index in ROTATION_OS_ORDER (`0 = study`, `1 = habit`, `2 = health`). */
  osIndex: number;
  /** Configured slot identifier (default: 'primary'). */
  slotId?: string;
  assignedDateStr: string;
  assignedAt: string;
  /** Monotonic state version at assignment time. */
  assignedVersion: number;
  /** Active session lifecycle (abandoned sessions remain locked until explicitly resolved). */
  sessionStatus?: RotationSessionStatus;
  abandonedAt?: string | null;
  abandonmentCount?: number;
  /** True when selected via explicit user override. */
  isManualOverride?: boolean;
  /** Cursor index to resume normal round-robin from after a manual override completes. */
  resumeOsIndex?: number | null;
  /** Stable fingerprint of non-identity source metadata to detect edits without changing ID. */
  sourceContentFingerprint?: string;
  /** Device/tab identifier that acquired the lock. */
  assignedByDeviceId?: string | null;
  /** Previous day's date if carried over across a timezone midnight boundary. */
  carriedOverFromDateStr?: string | null;
}

export type ExcludedCandidateReason =
  | 'already_completed'
  | 'prerequisite_blocked'
  | 'dependency_cycle'
  | 'duplicate_source_across_os'
  | 'skipped_by_user'
  | 'snoozed_by_user'
  | 'paused_by_user'
  | 'rescheduled_later'
  | 'not_scheduled_today'
  | 'archived_or_deleted'
  | 'lower_manual_order'
  | 'parent_child_deduped'
  | 'rest_day_protected'
  | 'paused_os'
  | 'capacity_overflow'
  | 'retry_cooldown'
  | 'stale_source_deferred';

export interface ExcludedCandidateAudit {
  sourceOs: RotationOsId;
  sourceTaskId: string;
  occurrenceKey: string;
  exclusionReason: ExcludedCandidateReason;
}

export interface RotationQueueRevisionEntry {
  revisionHash: string;
  version: number;
  updatedAt: string;
}

export type RotationBlockCategory =
  | 'prerequisite'
  | 'schedule'
  | 'missing_source'
  | 'paused_os'
  | 'unavailable_data'
  | 'dependency_cycle'
  | 'capacity_overflow'
  | 'retry_cooldown';

export interface RotationBlockedTaskRecord {
  canonicalKey: string;
  sourceOs: RotationOsId;
  sourceTaskId: string;
  blockCategory?: RotationBlockCategory;
  skips: number;
  blocks: number;
  failedAssignments: number;
  lastAttemptAt: string;
  cooldownUntilIso?: string | null;
  reason: string;
}

export interface RotationOsParticipationEntry {
  enabled: boolean;
  pausedUntilDate?: string | null;
  perOsSequenceCursor: number;
}

export type RotationOccurrenceBucket =
  | 'current_scheduled'
  | 'carry_forward'
  | 'overdue'
  | 'snoozed'
  | 'blocked';

export interface RotationBacklogPolicy {
  mode: 'fair_interleave' | 'current_first' | 'backlog_first';
  /** Max consecutive backlog (overdue/carry_forward) picks before preferring current_scheduled. */
  maxConsecutiveBacklog?: number;
}
export type RotationUserFeedbackKind =
  | 'too_difficult'
  | 'too_easy'
  | 'wrong_time'
  | 'not_relevant'
  | 'need_more_time';

export interface RotationUserFeedbackRecord {
  canonicalKey: string;
  sourceOs: RotationOsId;
  sourceRecordId: string;
  feedback: RotationUserFeedbackKind;
  recordedAt: string;
  deferUntilIso?: string | null;
  extraMinutesHint?: number;
}

export interface GoalCoverageEntry {
  goalId: string;
  sourceOs: RotationOsId;
  title: string;
  status: 'active' | 'paused' | 'completed' | 'cancelled' | 'archived';
  subjectCode?: string | null;
  endDate: string | null;
  progressRatio: number;
  expectedRatio: number;
  isFallingBehind: boolean;
  daysRemaining: number | null;
}

export interface WorkloadDeadlineConflictReport {
  conflictDetected: boolean;
  availableMinutes: number | null;
  requiredDeadlineMinutes: number;
  shortfallMinutes: number;
  preservedCount: number;
  deferredItems: Array<{
    sourceOs: RotationOsId;
    sourceTaskId: string;
    dueDate: string | null;
    estimatedMinutes: number;
    reason: string;
  }>;
  explanation: string | null;
}

export interface MissionTransparencySummary {
  whySelected: string;
  supportedGoal: {
    goalId: string;
    title: string;
    sourceOs: RotationOsId;
    isFallingBehind: boolean;
  } | null;
  deadlineOrSchedule: string | null;
  deferredCompetitors: Array<{
    sourceOs: RotationOsId;
    sourceTaskId: string;
    reason: string;
  }>;
  expectedNextTask: {
    sourceOs: RotationOsId;
    sourceTaskId: string;
    occurrenceKey: string;
  } | null;
  workloadConflict: WorkloadDeadlineConflictReport | null;
}

export interface RotationDistributionTracker {
  bySubject: Record<string, number>;
  byChapter: Record<string, number>;
  consecutiveSubject: { subjectCode: string | null; count: number };
  consecutiveCategory: { category: string | null; count: number };
}
export interface RotationCapacityPolicy {
  maxDailyMissions?: number;
  maxDailyMinutes?: number;
}

export interface RotationPendingTransaction {
  txId: string;
  status: 'prepared' | 'committed' | 'rolled_back';
  targetCanonicalKey: string;
  cursorBefore: number;
  startedAt: string;
}

export type RotationLifecycleEventType =
  | 'assignment'
  | 'completion'
  | 'completion_reversed'
  | 'skip'
  | 'cancel'
  | 'reschedule'
  | 'reopen'
  | 'rollback'
  | 'deferred_stale';

export interface RotationLifecycleAuditEntry {
  eventId: string;
  eventType: RotationLifecycleEventType;
  sourceOs?: RotationOsId;
  sourceTaskId?: string;
  occurrenceKey?: string;
  cursorBefore: number;
  cursorAfter: number;
  timestamp: string;
  note: string;
}

export interface RotationAvailabilityPolicy {
  isRestDay?: boolean;
  blockedOs?: readonly RotationOsId[];
  /** Explicit mandatory source keys (`${os}:${id}`) preserved even on Rest Days. */
  mandatorySourceKeys?: readonly string[];
}
export interface RotationDiagnosticCandidateRef {
  sourceOs: RotationOsId;
  sourceTaskId: string;
  occurrenceKey: string;
}

export interface RotationSelectionAuditEntry {
  sourceOs: RotationOsId;
  sourceTaskId: string;
  occurrenceKey: string;
  cursorBefore: number;
  cursorAfter: number;
  selectedAt: string;
  selectionReason: string;
  excludedCandidates: ExcludedCandidateAudit[];
  requestId: string;
  /** Deterministic replay & diagnostics fields (privacy-minimal: zero titles/notes). */
  eligibleCandidates?: RotationDiagnosticCandidateRef[];
  sourceVersionsUsed?: Record<RotationOsId, number>;
  perOsSequencePositions?: Record<RotationOsId, number>;
  tieBreakRule?: string;
  finalDecision?: string;
  eligibleOsQueues?: RotationOsId[];
  cursorUpdateResult?: 'committed' | 'unchanged' | 'rolled_back';
}

export interface RotationStarvationWarning {
  os: RotationOsId;
  pendingCount: number;
  consecutiveOtherSelections: number;
  message: string;
}

export interface RotationFairnessAnalytics {
  assignedCounts: Record<RotationOsId, number>;
  pendingCounts: Record<RotationOsId, number>;
  lastSelectedAt: Record<RotationOsId, string | null>;
  consecutiveSelections: {
    os: RotationOsId | null;
    count: number;
  };
  skippedCount: number;
  blockedCount: number;
  starvationWarnings: RotationStarvationWarning[];
}

export interface RotationUserOverrides {
  /** Manual relative ordering by stable `${sourceModule}:${sourceRecordId}` (lower runs first). */
  manualOrderBySource: Record<string, number>;
  /** Manual priority adjustment by stable `${sourceModule}:${sourceRecordId}`. */
  manualPriorityBySource: Record<string, 'high' | 'normal' | 'low'>;
  /** Explicitly skipped occurrence keys -> ISO timestamp. */
  skippedOccurrences: Record<string, string>;
  /** Explicitly snoozed occurrence keys -> ISO snoozeUntil timestamp. */
  snoozedOccurrences?: Record<string, string>;
  /** Explicitly paused occurrence keys -> ISO timestamp. */
  pausedOccurrences?: Record<string, string>;
  /** Explicitly cancelled occurrence keys -> ISO timestamp. */
  cancelledOccurrences: Record<string, string>;
  /** Explicitly rescheduled occurrence keys -> target YYYY-MM-DD. */
  rescheduledOccurrences: Record<string, string>;
}

/**
 * Minimal UID-scoped persisted rotation state (safe for localStorage AND
 * `users/{uid}/settings/daily_mission_rotation` without exceeding Spark limits).
 */
export interface SequentialRotationState {
  schemaVersion: 1;
  userId: string;
  slotId?: string;
  /** Next OS index in ROTATION_OS_ORDER to pull from when advancing (`0..2`). */
  nextOsIndex: number;
  lastSelectedOs: RotationOsId | null;
  lastCompletedOs: RotationOsId | null;
  /** Currently assigned incomplete mission pointer, or null when all queues are empty. */
  activePointer: ActiveRotationPointer | null;
  /** Last resolved local date key (YYYY-MM-DD). */
  dateStr: string;
  /** Bounded list of canonical occurrence keys assigned (prevents duplicate assignments). */
  assignedOccurrenceKeys: string[];
  /** Monotonic tombstone map: canonicalKey -> ISO completedAt timestamp (bounded). */
  completedOccurrences: Record<string, string>;
  /** Monotonic reopen timestamps: canonicalKey -> ISO reopenedAt timestamp (bounded). */
  reopenedOccurrences?: Record<string, string>;
  /** Incomplete occurrence keys carried forward from earlier local dates. */
  previousDayIncompleteKeys?: string[];
  /** Per-OS deterministic queue version & revision hash (rebuilt only for changed OS). */
  queueRevisions?: Record<RotationOsId, RotationQueueRevisionEntry>;
  /** Retry, skip, and block diagnostics with cooldowns (never silently drops tasks). */
  blockedTasks?: Record<string, RotationBlockedTaskRecord>;
  /** Per-OS participation & preserved individual sequence cursor. */
  osParticipation?: Record<RotationOsId, RotationOsParticipationEntry>;
  /** Daily workload tracking per YYYY-MM-DD (count & estimated minutes). */
  dailyWorkload?: Record<string, { assignedCount: number; assignedMinutes: number }>;
  /** Consecutive backlog (overdue / carry-forward) assignments for starvation prevention. */
  consecutiveBacklogSelections?: number;
  /** User feedback records per canonicalKey (never deletes or completes source tasks). */
  userFeedbackByKey?: Record<string, RotationUserFeedbackRecord>;
  /** Subject, chapter & category distribution tracker for variety without breaking sequence. */
  distributionTracker?: RotationDistributionTracker;
  /** Crash-recovery transaction journal for interrupted assignments. */
  pendingTransaction?: RotationPendingTransaction | null;
  /** User overrides: manual ordering, priority, skip, cancel, reschedule. */
  userOverrides?: RotationUserOverrides;
  /** Fairness & starvation tracking (never alters selection order randomly). */
  fairness?: RotationFairnessAnalytics;
  /** Privacy-minimal bounded explainability audit log (zero personal titles/notes). */
  selectionAuditLog?: RotationSelectionAuditEntry[];
  /** Auditable lifecycle history of assignment, completion, skip, reopen & reschedule. */
  lifecycleAuditLog?: RotationLifecycleAuditEntry[];
  /** Bounded list of processed idempotent request IDs (server + client retries). */
  processedRequestIds: string[];
  /** Strictly monotonic version integer incremented on state transitions. */
  version: number;
  updatedAt: string;
}

export interface RotationCandidate {
  identity: RotationOccurrenceIdentity;
  /** Deterministic order tuple key used strictly for queue ordering & debugging. */
  sortOrder: number;
  /** Derived DailyMission hydrated directly from the authoritative source record. */
  mission: DailyMission;
  sourceUpdatedAt: string | null;
}

export interface RotationQueueSnapshot {
  study: RotationCandidate[];
  habit: RotationCandidate[];
  health: RotationCandidate[];
  counts: Record<RotationOsId, number>;
  totalEligible: number;
}

export interface RotationSourceDataset {
  userId: string;
  todayStr: string;
  timezone: string;
  nowIso: string;
  studySubjects?: readonly StudySubject[];
  studyTopics?: readonly StudyTopic[];
  studyPlanTasks?: readonly StudyPlanTask[];
  studyRevisions?: readonly StudyRevision[];
  studyGoals?: readonly StudyGoal[];
  studyExams?: readonly StudyExam[];
  habits?: readonly Habit[];
  healthObjectives?: readonly UserConfiguredObjective[];
  /** Optional policy for Study subject/chapter variety among independently eligible tasks. */
  studyDistributionPolicy?: { maxConsecutiveSameSubject?: number };
  /** Optional policy for category variety among independently eligible tasks. */
  varietyPolicy?: { maxConsecutiveSameCategory?: number };
  /** Optional difficulty progression preference (only applied when source difficulty exists). */
  difficultyPreference?: 'easy_first' | 'hard_first' | 'balanced';
  /** Optional prerequisite map: `${sourceModule}:${sourceRecordId}` -> required `${sourceModule}:${sourceRecordId}`[] */
  prerequisiteSourceKeys?: Readonly<Record<string, readonly string[]>>;
  /** Optional parent -> child source keys (`${os}:${id}` -> child `${os}:${id}`[]). */
  parentChildLinks?: Readonly<Record<string, readonly string[]>>;
  /** Optional Rest Day & availability constraints (never fabricates filler tasks). */
  availability?: RotationAvailabilityPolicy;
  /** Optional daily count & time budget policy (overflow stays pending). */
  capacityPolicy?: RotationCapacityPolicy;
  /** Optional backlog isolation policy (prevents old tasks from starving current occurrences). */
  backlogPolicy?: RotationBacklogPolicy;
  /** Enforce strict source sequence before priority (default: true for Study OS). */
  strictSequenceEnforcement?: boolean;
  /** Optional pre-commit fresh source provider to simulate/guard mid-selection source changes. */
  revalidateSourcesBeforeCommit?: () => RotationSourceDataset;
  /** Source freshness guard: true when snapshot is stale/unverified so assignment defers. */
  isSourceDataStale?: boolean;
  sourceDataVerified?: boolean;
  /** Minimum expected source updatedAt ISO per OS for freshness verification. */
  expectedMinSourceUpdatedAt?: Partial<Record<RotationOsId, string>>;
  /** Retry cooldown window in milliseconds (default 5 minutes after repeated skips/blocks). */
  retryCooldownMs?: number;
  maxImmediateRetries?: number;
}

export type RotationResolutionReason =
  | 'retained_active'
  | 'retained_rolled_day'
  | 'retained_abandoned_session'
  | 'selected_next'
  | 'manual_override_selected'
  | 'lock_released_skipped'
  | 'lock_released_snoozed'
  | 'lock_released_paused'
  | 'lock_released_cancelled'
  | 'lock_released_rescheduled'
  | 'reopened_occurrence'
  | 'deferred_stale_source'
  | 'deferred_daily_capacity'
  | 'recovered_interrupted_tx'
  | 'advanced_after_source_completion'
  | 'advanced_after_completion'
  | 'advanced_after_source_removed'
  | 'advanced_after_source_unscheduled'
  | 'skipped_empty_os'
  | 'all_queues_empty'
  | 'already_completed_idempotent'
  | 'blocked_by_active_lock'
  | 'override_rejected_ineligible';

export interface RotationResolutionResult {
  state: SequentialRotationState;
  activeMission: DailyMission | null;
  queues: RotationQueueSnapshot;
  skippedOs: RotationOsId[];
  changed: boolean;
  reason: RotationResolutionReason;
  note: string;
  /** Optional completed occurrence when source verification detected a completion. */
  completedCanonicalKey?: string | null;
  /** User-facing transparency breakdown for the active/selected mission. */
  transparency?: MissionTransparencySummary | null;
}

/**
 * Privacy-minimal Health scheduling input accepted by the server sync route
 * (omits free-text descriptions so personal notes never need to leave the device).
 */
export interface MinimalHealthScheduleInput {
  id: string;
  schedule: UserConfiguredObjective['schedule'];
  daysOfWeek?: number[];
  scheduledDate?: string;
  completedDates: string[];
  archived?: boolean;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  orderIndex?: number;
  position?: number;
  sequence?: number;
}

export interface RotationSyncEnvelope {
  state: SequentialRotationState;
  activeMission: DailyMission | null;
  counts: Record<RotationOsId, number>;
  skippedOs: RotationOsId[];
  reason: RotationResolutionReason;
  note: string;
  transparency?: MissionTransparencySummary | null;
  verificationSource: 'server_firestore' | 'server_local_db' | 'client_local';
  pendingServerSync: boolean;
  syncedAt: string | null;
}
