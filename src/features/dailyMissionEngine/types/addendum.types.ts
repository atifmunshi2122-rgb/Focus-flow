/**
 * FocusFlow Life OS — Final Advanced Addendum Types
 *
 * Covers: Daily Lifecycle (Morning/Midday/Evening), Read-Only Calendar Interoperability,
 * Partial Completion Tracking, Derived User Controls, Reusable Templates, Smart Carry-Forward,
 * Mission History / Audit Trail, and Per-Category Sync Reliability.
 */

import type {
  DailyMission,
  MissionCategoryId,
  MissionPriorityTier,
} from './mission.types.ts';
import type { UserObjectiveSchedule } from './missionSource.types.ts';
import type { ScheduleConflict } from './scheduling.types.ts';

/* ─── 1. DAILY LIFECYCLE ENGINE ─────────────────────────────────────────────── */

export type DailyCyclePhase = 'morning' | 'midday' | 'evening';

export interface LifecycleCategoryPerformance {
  category: MissionCategoryId;
  label: string;
  total: number;
  completed: number;
  partial: number;
  incomplete: number;
  overdue: number;
  completionRate: number;
}

export interface MorningBriefingReport {
  phase: 'morning';
  dateStr: string;
  timezone: string;
  generatedAt: string;
  totalEligible: number;
  criticalPriorities: DailyMission[];
  scheduledCount: number;
  deadlineCount: number;
  estimatedMinutes: number;
  availableFocusMinutes: number;
  overCapacityMinutes: number;
  notificationsAllowed: boolean;
  summary: string;
}

export interface MiddayReassessmentReport {
  phase: 'midday';
  dateStr: string;
  timezone: string;
  completedCount: number;
  partiallyCompletedCount: number;
  partiallyCompletedMissions: DailyMission[];
  remainingCount: number;
  remainingMinutes: number;
  newlyOverdueCount: number;
  newlyOverdueMissions: DailyMission[];
  suggestedAdjustments: string[];
  originalDeadlinesPreserved: true;
}

export interface EveningReviewReport {
  phase: 'evening';
  dateStr: string;
  timezone: string;
  completedCount: number;
  completedMissions: DailyMission[];
  incompleteCount: number;
  incompleteMissions: DailyMission[];
  /** Sum of real FocusSession work minutes on today's local date; null when unavailable. */
  actualFocusMinutes: number | null;
  focusSessionsCount: number | null;
  categoryPerformance: LifecycleCategoryPerformance[];
  carryForwardPreviewCount: number;
  nextDayPlanningNote: string;
}

export interface DailyLifecycleSnapshot {
  currentPhase: DailyCyclePhase;
  localHour: number;
  dateStr: string;
  timezone: string;
  morning: MorningBriefingReport;
  midday: MiddayReassessmentReport;
  evening: EveningReviewReport;
}

/* ─── 2. READ-ONLY CALENDAR INTEROPERABILITY ────────────────────────────────── */

export interface ReadOnlyCalendarBlock {
  id: string;
  title: string;
  date: string;
  startMinute: number;
  endMinute: number;
  source: 'google_calendar';
  managePolicy: 'focusflow_managed' | 'external_readonly';
  linkedSourceType?: 'task' | 'timeblock' | 'study_plan' | 'external';
  linkedSourceId?: string;
}

export interface CalendarInteroperabilityStatus {
  connected: boolean;
  readOnly: true;
  status: 'disconnected' | 'synced' | 'offline' | 'error';
  lastSyncAt: string | null;
  eventsCount: number;
  externalEvents: ReadOnlyCalendarBlock[];
  conflicts: ScheduleConflict[];
  errorMessage: string | null;
}

/* ─── 3. PARTIAL COMPLETION TRACKING ────────────────────────────────────────── */

export interface PartialProgressUpdate {
  currentValue: number;
  targetValue: number;
  unit?: string;
}

export interface PartialProgressResult {
  status: 'updated' | 'completed' | 'unsupported' | 'failed';
  message: string;
  newCurrent?: number;
  target?: number;
  unit?: string;
  error?: string;
}

/* ─── 4. USER CONTROL CENTER (DERIVED LAYER — NEVER MUTATES SOURCE) ─────────── */

export interface MissionUserOverride {
  missionId: string;
  pinned?: boolean;
  displayPriority?: MissionPriorityTier | null;
  postponedUntilDate?: string | null;
  skippedDate?: string | null;
  hiddenDate?: string | null;
  estimatedMinutesOverride?: number | null;
  updatedAt: string;
}

/* ─── 5. REUSABLE MISSION TEMPLATES ─────────────────────────────────────────── */

export interface MissionTemplate {
  id: string;
  userId: string;
  title: string;
  description: string;
  category: 'health' | 'maintenance' | 'study' | 'tasks' | 'habits';
  objectiveStructure: string[];
  schedule: UserObjectiveSchedule;
  daysOfWeek?: number[];
  estimatedMinutes: number;
  priority: MissionPriorityTier;
  targetProgress?: number;
  progressUnit?: string;
  prerequisiteTemplateIds?: string[];
  createdAt: string;
  updatedAt: string;
}

/* ─── 6. SMART CARRY-FORWARD ────────────────────────────────────────────────── */

export type CarryForwardAction =
  | 'reschedule_tomorrow'
  | 'defer_to_open_day'
  | 'keep_overdue_recurring'
  | 'keep_overdue';

export interface CarryForwardItem {
  missionId: string;
  sourceType: DailyMission['sourceType'];
  sourceId: string;
  title: string;
  category: MissionCategoryId;
  originalDueDate: string | null;
  isRecurring: boolean;
  estimatedMinutes: number;
  canRescheduleSource: boolean;
  suggestedAction: CarryForwardAction;
  suggestedDate: string | null;
  rationale: string;
}

export interface SmartCarryForwardPlan {
  fromDate: string;
  nextDate: string;
  tomorrowCapacityMinutes: number;
  tomorrowProjectedMinutes: number;
  incompleteCount: number;
  items: CarryForwardItem[];
  autoCompletedCount: 0;
  duplicateTasksCreated: 0;
}

/* ─── 7. MISSION HISTORY & AUDIT TRAIL ──────────────────────────────────────── */

export type MissionAuditEventType =
  | 'mission_generated'
  | 'mission_viewed'
  | 'mission_started'
  | 'progress_updated'
  | 'mission_completed'
  | 'mission_postponed'
  | 'mission_skipped'
  | 'completion_failed'
  | 'mission_rescheduled';

export interface MissionAuditEntry {
  id: string;
  userId: string;
  eventType: MissionAuditEventType;
  missionId: string | null;
  sourceType?: DailyMission['sourceType'] | null;
  sourceId?: string | null;
  category?: MissionCategoryId | null;
  dateStr: string;
  timestamp: string;
  note: string;
}

/* ─── 8. DATA RELIABILITY & ERROR MANAGEMENT ────────────────────────────────── */

export type CategorySyncStatus = 'live' | 'cached' | 'stale' | 'offline' | 'failed' | 'loading';

export interface CategorySyncState {
  category: MissionCategoryId;
  label: string;
  status: CategorySyncStatus;
  lastSyncedAt: string | null;
  errorMessage: string | null;
  failedActionsCount: number;
  retryAvailable: boolean;
  usingStaleCache: boolean;
}

export interface FailedCompletionRecord {
  missionId: string;
  sourceType: DailyMission['sourceType'];
  sourceId: string;
  title: string;
  category: MissionCategoryId;
  error: string;
  failedAt: string;
  attempts: number;
}
