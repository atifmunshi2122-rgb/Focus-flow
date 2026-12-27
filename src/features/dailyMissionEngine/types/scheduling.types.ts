/**
 * FocusFlow Life OS — Scheduling, Balancing, Dependencies, Recovery & Weekly Report Types
 */

import type {
  DailyMission,
  MissionCategoryId,
  MissionSectorId,
} from './mission.types.ts';

export interface LifeOSPreferences {
  /** Total realistic daily focus/mission minutes configured by the user. */
  dailyCapacityMinutes: number;
  /** Soft max mission count before lower-priority items surface in the deferred/overflow list. */
  dailyWorkloadLimit: number;
  /** Preferred start hour (0..23) for smart time-block placement. */
  preferredStudyStartHour: number;
  /** Preferred end hour (1..24) for smart time-block placement. */
  preferredStudyEndHour: number;
  /** Short recovery break between scheduled blocks in minutes. */
  breakMinutes: number;
  /** User-configurable toggle per optional category (Tasks & Study stay enabled by default). */
  enabledCategories: Record<MissionCategoryId, boolean>;
  /** Priority boost offset (-1 = higher priority, +1 = lower priority, 0 = default). */
  categoryPriorityBoost: Record<MissionCategoryId, -1 | 0 | 1>;
  /** Max items shown in compact briefing previews. */
  missionDisplayLimit: number;
  /** Explicit consent flag for controlled smart notifications. */
  notificationsEnabled: boolean;
  /** Optional explicit user-configured prerequisites: missionId -> prerequisite missionIds[]. */
  customDependencies: Record<string, string[]>;
  /** Optional reduced-motion override for Life OS components. */
  reducedMotionOverride: boolean;
}

export const DEFAULT_LIFE_OS_PREFERENCES: LifeOSPreferences = {
  dailyCapacityMinutes: 240,
  dailyWorkloadLimit: 12,
  preferredStudyStartHour: 8,
  preferredStudyEndHour: 22,
  breakMinutes: 10,
  enabledCategories: {
    tasks: true,
    study: true,
    hunter: true,
    habits: true,
    health: true,
    maintenance: true,
  },
  categoryPriorityBoost: {
    tasks: 0,
    study: 0,
    hunter: 0,
    habits: 0,
    health: 0,
    maintenance: 0,
  },
  missionDisplayLimit: 3,
  notificationsEnabled: false,
  customDependencies: {},
  reducedMotionOverride: false,
};

export interface DeferredMissionEntry {
  mission: DailyMission;
  reason: string;
  suggestedDate: string;
}

export interface WorkloadBalanceReport {
  capacityMinutes: number;
  totalEstimatedMinutes: number;
  remainingEstimatedMinutes: number;
  highPriorityMinutes: number;
  habitMinutes: number;
  healthMinutes: number;
  maintenanceMinutes: number;
  existingCalendarMinutes: number;
  availableFocusMinutes: number;
  overCapacityMinutes: number;
  isOverloaded: boolean;
  committedMissions: DailyMission[];
  deferredMissions: DeferredMissionEntry[];
  alternativeScheduleNote: string;
}

export interface ScheduledMissionBlock {
  missionId: string;
  title: string;
  category: MissionCategoryId;
  date: string;
  startMinute: number;
  endMinute: number;
  estimatedMinutes: number;
}

export interface ScheduleConflict {
  missionId: string;
  conflictingBlockId: string;
  conflictingTitle: string;
  startMinute: number;
  endMinute: number;
}

export interface DailySchedulePlan {
  dateStr: string;
  scheduledBlocks: ScheduledMissionBlock[];
  unscheduledQueue: DailyMission[];
  conflicts: ScheduleConflict[];
  preferredWindow: { startMinute: number; endMinute: number };
  breakMinutes: number;
}

export type RecoverySuggestionAction = 'reschedule_tomorrow' | 'postpone_two_days' | 'leave_overdue';

export interface MissedMissionRecoveryItem {
  missionId: string;
  sourceType: DailyMission['sourceType'];
  sourceId: string;
  title: string;
  category: MissionCategoryId;
  originalDueDate: string | null;
  daysOverdue: number;
  isRecurring: boolean;
  canRescheduleSource: boolean;
  tomorrowEstimatedLoadMinutes: number;
  suggestedAction: RecoverySuggestionAction;
  suggestedDate: string | null;
  rationale: string;
}

export interface SectorProgressSummary {
  sector: MissionSectorId;
  label: string;
  total: number;
  completed: number;
  pending: number;
  overdue: number;
  percent: number;
  estimatedMinutesRemaining: number;
}

export interface WeeklyPerformanceReport {
  windowStartDate: string;
  windowEndDate: string;
  timezone: string;
  tasks: {
    completedInWindow: number;
    overdueNow: number;
    onTimeCompleted: number;
    onTimeRate: number | null;
  };
  study: {
    topicsFullyCompleted: number;
    theoryDone: number;
    practiceDone: number;
    pyqDone: number;
    revisionsCompletedInWindow: number;
    activePlansCount: number;
    planTasksCompletedInWindow: number;
  };
  lifeOS: {
    habitCheckInsInWindow: number;
    scheduledHabitSlotsInWindow: number;
    habitCompletionRate: number | null;
    bestStreakDays: number;
    healthCompletedInWindow: number;
    maintenanceCompletedInWindow: number;
  };
  hunter: {
    questsCompletedInWindow: number;
    confirmedTotalXp: number | null;
    rankStageId: string | null;
  };
  dailyTrend: Array<{
    dateStr: string;
    tasksCompleted: number;
    habitCheckIns: number;
    healthAndMaintDone: number;
  }>;
  suggestedAdjustments: string[];
}

export interface LifeOSNotificationCandidate {
  dedupeKey: string;
  kind: 'critical_deadline' | 'overdue' | 'due_revision' | 'habit_reminder' | 'maintenance';
  title: string;
  description: string;
  missionId: string;
}
