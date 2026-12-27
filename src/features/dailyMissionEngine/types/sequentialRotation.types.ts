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

export interface ExcludedCandidateAudit {
  sourceOs: RotationOsId;
  sourceTaskId: string;
  occurrenceKey: string;
  exclusionReason:
    | 'already_completed'
    | 'prerequisite_blocked'
    | 'skipped_by_user'
    | 'rescheduled_later'
    | 'not_scheduled_today'
    | 'archived_or_deleted'
    | 'lower_manual_order';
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
  /** Incomplete occurrence keys carried forward from earlier local dates. */
  previousDayIncompleteKeys?: string[];
  /** User overrides: manual ordering, priority, skip, cancel, reschedule. */
  userOverrides?: RotationUserOverrides;
  /** Fairness & starvation tracking (never alters selection order randomly). */
  fairness?: RotationFairnessAnalytics;
  /** Privacy-minimal bounded explainability audit log (zero personal titles/notes). */
  selectionAuditLog?: RotationSelectionAuditEntry[];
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
  habits?: readonly Habit[];
  healthObjectives?: readonly UserConfiguredObjective[];
  /** Optional prerequisite map: `${sourceModule}:${sourceRecordId}` -> required `${sourceModule}:${sourceRecordId}`[] */
  prerequisiteSourceKeys?: Readonly<Record<string, readonly string[]>>;
}

export type RotationResolutionReason =
  | 'retained_active'
  | 'retained_rolled_day'
  | 'retained_abandoned_session'
  | 'selected_next'
  | 'manual_override_selected'
  | 'lock_released_skipped'
  | 'lock_released_cancelled'
  | 'lock_released_rescheduled'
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
  verificationSource: 'server_firestore' | 'server_local_db' | 'client_local';
  pendingServerSync: boolean;
  syncedAt: string | null;
}
