/**
 * FocusFlow Intelligent Daily Mission Engine — Unified Derived Mission Types
 *
 * Every DailyMission is a derived view model pointing back to its authoritative
 * source module via (sourceType, sourceId, sourceSubId). Zero duplicated source copies.
 */

import type { MissionSourceType, StudyTopicStage } from './missionSource.types.ts';
import type { MissionExplainability } from './contextIntelligence.types.ts';
import type { MissionLifecycleState } from '../engine/missionStateMachine.ts';

/**
 * Three Primary FocusFlow Life OS Sectors (Hunter System runs globally across all three).
 */
export type MissionSectorId = 'tasks' | 'study' | 'life_os';

export type MissionCategoryId =
  | 'tasks'
  | 'study'
  | 'hunter'
  | 'habits'
  | 'health'
  | 'maintenance';

/**
 * Deterministic Life OS Priority Tiers:
 *  P0 — Critical overdue objectives
 *  P1 — Deadlines due today
 *  P2 — Scheduled academic work (study plan / topic stage)
 *  P3 — Due revisions
 *  P4 — Scheduled habits and wellness (health)
 *  P5 — High-priority general tasks
 *  P6 — Long-term goals, milestones, weekly quests, boss directives
 *  P7 — Optional maintenance (never hides overdue academic/task deadlines)
 */
export type MissionPriorityTier = 'P0' | 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6' | 'P7';

export type MissionStatus = 'pending' | 'in_progress' | 'completed' | 'overdue';

export type MissionFilterMode = 'all' | 'pending' | 'completed' | 'overdue' | 'today' | 'upcoming';

export type MissionCompletionActionKind =
  | 'complete_task'
  | 'complete_study_topic_stage'
  | 'record_study_recall'
  | 'complete_study_plan_task'
  | 'advance_study_goal'
  | 'accept_hunter_quest'
  | 'toggle_habit'
  | 'complete_user_objective'
  | 'open_source';

export interface MissionCompletionAction {
  kind: MissionCompletionActionKind;
  sourceId: string;
  sourceSubId?: string | null;
  stage?: StudyTopicStage;
  dateStr?: string;
  /** False when completion must happen inside the authoritative module (e.g. quest verification / boss fight). */
  canQuickComplete: boolean;
  label: string;
}

export interface MissionNavigationTarget {
  tab: 'tasks' | 'study' | 'hunter_system' | 'gamification' | 'habits' | 'fitness' | 'focus' | 'daily_missions';
  /** Optional metadata to preserve mission context when navigating or starting Focus. */
  taskId?: string | null;
  subjectCode?: string | null;
  topicId?: string | null;
  questId?: string | null;
  subTab?: string | null;
}

export interface MissionRewardReference {
  /** Only populated from real authoritative reward fields (e.g. SystemQuest.rewardXP). */
  xp?: number;
  label?: string;
  verifiedByServer?: boolean;
}

export interface MissionProgressMetric {
  current: number;
  target: number;
  percent: number;
  unit?: string;
}

export interface DailyMission {
  missionId: string;
  sourceType: MissionSourceType;
  sourceId: string;
  sourceSubId: string | null;
  userId: string;
  title: string;
  description: string;
  category: MissionCategoryId;
  /** Primary Life OS sector ('tasks' | 'study' | 'life_os'). Hunter quests attach globally. */
  sector?: MissionSectorId;
  priority: MissionPriorityTier;
  /** Numeric rank (0 = P0 highest .. 7 = P7 lowest). */
  priorityRank: number;
  importanceScore: number;
  status: MissionStatus;
  /** Dependency evaluation status (never invented; derived from real source relationships or explicit config). */
  dependencyStatus?: 'available' | 'locked' | 'completed';
  blockedByIds?: string[];
  blockedReason?: string | null;
  /** Non-null when deferred past today's soft capacity (never discarded!). */
  deferredReason?: string | null;
  /** Derived User Control flags (never mutates underlying source records). */
  isPinned?: boolean;
  originalPriority?: MissionPriorityTier;
  userPriorityOverride?: MissionPriorityTier | null;
  estimatedMinutesOverride?: number | null;
  skippedForDate?: string | null;
  hiddenForDate?: string | null;
  postponedUntilDate?: string | null;
  /** True when user has recorded measurable partial progress without completing yet. */
  isPartiallyCompleted?: boolean;
  /** True when source schedule repeats (evaluated safely during carry-forward). */
  isRecurring?: boolean;
  /** True when item is optional on a user-selected Rest Day (no overdue penalty framing). */
  isRestDayProtected?: boolean;
  /** Linked real StudyExam id when prioritized by Exam Mode. */
  examLinkedId?: string | null;
  /** Deterministic explanation of why this mission was selected & prioritized. */
  explainability?: MissionExplainability;
  /** Explicit lifecycle state derived from authoritative source + derived flags. */
  lifecycleState?: MissionLifecycleState;
  /** True when completed on an earlier local date (kept distinct from today's completions). */
  isHistorical?: boolean;
  scheduledDate: string | null; // YYYY-MM-DD in user's local timezone
  scheduledStartMinute?: number | null;
  scheduledEndMinute?: number | null;
  dueDate: string | null; // YYYY-MM-DD in user's local timezone
  isOverdue: boolean;
  isDueToday: boolean;
  isImportant: boolean;
  estimatedMinutes: number | null;
  progress: MissionProgressMetric;
  completionAction: MissionCompletionAction;
  navigationTarget: MissionNavigationTarget;
  rewardReference: MissionRewardReference | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  tags?: string[];
}

export interface CategoryProgressSummary {
  category: MissionCategoryId;
  label: string;
  total: number;
  completed: number;
  pending: number;
  overdue: number;
  percent: number;
  estimatedMinutesRemaining: number;
}

export interface DailyProgressSummary {
  dateStr: string;
  timezone: string;
  totalEligible: number;
  completed: number;
  remaining: number;
  overdue: number;
  completionRate: number;
  estimatedWorkloadMinutes: number;
  remainingWorkloadMinutes: number;
  byCategory: Record<MissionCategoryId, CategoryProgressSummary>;
}

export interface DailyMissionScheduleConfig {
  /** Soft daily workload cap used for focus views; overflow missions stay visible in Full Mission Board. */
  dailyWorkloadLimit: number;
  /** Include pending high-priority unscheduled study topics even without a study plan. */
  includeUnscheduledHighPriorityTopics: boolean;
}

export const DEFAULT_MISSION_SCHEDULE_CONFIG: DailyMissionScheduleConfig = {
  dailyWorkloadLimit: 12,
  includeUnscheduledHighPriorityTopics: true,
};

export interface DailyMissionBoardSnapshot {
  userId: string;
  dateStr: string;
  timezone: string;
  generatedAt: string;
  missions: DailyMission[];
  /** Highest priority 2–3 incomplete directives. */
  criticalDirectives: DailyMission[];
  /** Active missions within the configured soft daily workload limit. */
  focusedMissions: DailyMission[];
  /** Lower-priority missions deferred beyond the soft limit (never discarded!). */
  overflowMissions: DailyMission[];
  completedMissions: DailyMission[];
  progress: DailyProgressSummary;
  duplicatesRemoved: number;
  config: DailyMissionScheduleConfig;
}

export const MISSION_CATEGORY_META: Readonly<
  Record<MissionCategoryId, { label: string; shortLabel: string; accentHex: string; description: string }>
> = {
  tasks: {
    label: 'Tasks',
    shortLabel: 'Tasks',
    accentHex: '#38BDF8',
    description: 'Pending, due today, overdue, and recurring Task OS items.',
  },
  study: {
    label: 'Study RPG',
    shortLabel: 'Study',
    accentHex: '#818CF8',
    description: 'Scheduled syllabus stages, revisions, study plans, and active academic goals.',
  },
  hunter: {
    label: 'Hunter System',
    shortLabel: 'Hunter',
    accentHex: '#22D3EE',
    description: 'Active daily/weekly quests, rank progression, and boss objectives.',
  },
  habits: {
    label: 'Habit OS',
    shortLabel: 'Habits',
    accentHex: '#F59E0B',
    description: 'Habits scheduled today and streak-protection commitments.',
  },
  health: {
    label: 'Health',
    shortLabel: 'Health',
    accentHex: '#34D399',
    description: 'Private, user-configured daily wellness routines (non-medical).',
  },
  maintenance: {
    label: 'Maintenance',
    shortLabel: 'Maint.',
    accentHex: '#A78BFA',
    description: 'User-configured personal and digital workspace upkeep.',
  },
};

export const MISSION_CATEGORY_ORDER: readonly MissionCategoryId[] = [
  'tasks',
  'study',
  'hunter',
  'habits',
  'health',
  'maintenance',
];

export const LIFE_OS_SECTOR_META: Readonly<
  Record<
    MissionSectorId,
    { label: string; subtitle: string; accentHex: string; categories: MissionCategoryId[] }
  >
> = {
  tasks: {
    label: 'Tasks',
    subtitle: 'Assignments, deadlines, recurring & active Task OS items',
    accentHex: '#38BDF8',
    categories: ['tasks'],
  },
  study: {
    label: 'Study OS',
    subtitle: 'Syllabus stages, spaced-repetition revisions, plans & goals',
    accentHex: '#818CF8',
    categories: ['study'],
  },
  life_os: {
    label: 'Life OS',
    subtitle: 'Habit OS schedules, private health routines & maintenance',
    accentHex: '#34D399',
    categories: ['habits', 'health', 'maintenance'],
  },
};

export const LIFE_OS_SECTOR_ORDER: readonly MissionSectorId[] = ['tasks', 'study', 'life_os'];

export function resolveMissionSector(category: MissionCategoryId): MissionSectorId {
  if (category === 'tasks') return 'tasks';
  if (category === 'study') return 'study';
  return 'life_os';
}
