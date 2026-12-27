/**
 * FocusFlow Intelligent Daily Mission Engine — Source Types & User-Configured Objective Types
 *
 * Strictly normalized view-model types. Health and Maintenance objectives are
 * private, user-configured local goals (never medical advice, never invented data).
 */

import type { Task, Habit } from '../../../types/index.ts';
import type {
  StudyTopic,
  StudyRevision,
  StudyPlan,
  StudyPlanTask,
  StudyGoal,
  StudyExam,
  StudySubject,
  RevisionDifficulty,
} from '../../../types/study.ts';
import type { SystemQuest } from '../../gamification/systemPopup/systemPopupStore.ts';

export type MissionSourceType =
  | 'task'
  | 'study_topic'
  | 'study_revision'
  | 'study_plan'
  | 'study_plan_task'
  | 'study_goal'
  | 'hunter_quest'
  | 'habit'
  | 'health_objective'
  | 'maintenance_objective';

export type StudyTopicStage = 'theory' | 'practice' | 'pyq';

export type UserObjectiveSchedule = 'daily' | 'weekdays' | 'weekends' | 'weekly' | 'once';

export interface UserConfiguredObjective {
  id: string;
  userId: string;
  kind: 'health' | 'maintenance';
  title: string;
  description?: string;
  schedule: UserObjectiveSchedule;
  /** Required when schedule === 'weekly' (0 = Sun .. 6 = Sat). */
  daysOfWeek?: number[];
  /** Required when schedule === 'once' (YYYY-MM-DD). */
  scheduledDate?: string;
  estimatedMinutes?: number;
  importance?: 'low' | 'medium' | 'high';
  /** YYYY-MM-DD keys confirmed completed by the user. */
  completedDates: string[];
  /** Optional measurable target for partial completion tracking (e.g., 30 min, 20 pages). */
  targetProgress?: number;
  /** Optional unit label for measurable progress (e.g., 'min', 'pages'). */
  progressUnit?: string;
  /** Per-date recorded partial progress (YYYY-MM-DD -> numeric progress). */
  progressByDate?: Record<string, number>;
  /** Optional archived/deleted flags so old objectives exclude cleanly without data loss. */
  archived?: boolean;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MissionSourceSnapshot {
  userId: string;
  todayStr: string;
  timezone: string;
  nowIso: string;
  tasks?: readonly Task[];
  studyTopics?: readonly StudyTopic[];
  studyRevisions?: readonly StudyRevision[];
  studyPlans?: readonly StudyPlan[];
  studyPlanTasks?: readonly StudyPlanTask[];
  studyGoals?: readonly StudyGoal[];
  studyExams?: readonly StudyExam[];
  studySubjects?: readonly StudySubject[];
  hunterQuests?: readonly SystemQuest[];
  habits?: readonly Habit[];
  healthObjectives?: readonly UserConfiguredObjective[];
  maintenanceObjectives?: readonly UserConfiguredObjective[];
  importantTaskIds?: Record<string, boolean>;
  /** Optional active boss / rank progression summary from Hunter System snapshot. */
  hunterBossObjective?: {
    id: string;
    title: string;
    currentHp: number;
    maxHp: number;
    rewardNote?: string;
  } | null;
}

export interface MissionRevisionRecallInput {
  difficulty: RevisionDifficulty;
}
