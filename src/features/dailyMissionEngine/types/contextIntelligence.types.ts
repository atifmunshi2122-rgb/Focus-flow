/**
 * FocusFlow Life OS — Context-Aware Daily Mission Intelligence Types
 *
 * Covers: Exam Mode (real StudyExam integration), Day Profiles, Energy-Aware Planning,
 * Recovery & Rest Protection, Mission Explainability, and Safe Rollout / Shadow Mode.
 */

import type { MissionCategoryId, MissionPriorityTier } from './mission.types.ts';

/* ─── 1. EXAM MODE ──────────────────────────────────────────────────────────── */

export interface ExamModeItemSummary {
  examId: string;
  title: string;
  examType: string;
  examDate: string; // YYYY-MM-DD from real StudyExam
  daysRemaining: number;
  phase: 'upcoming' | 'exam_day' | 'completed';
  isWithinWindow: boolean;
  subjectIds: string[];
  relevantTopicIds: string[];
  incompleteTheoryCount: number;
  incompletePracticeCount: number;
  incompletePyqCount: number;
  dueRevisionsCount: number;
  overdueRevisionsCount: number;
  estimatedRemainingMinutes: number;
  suggestedDailyMinutes: number;
}

export interface ExamModeReport {
  active: boolean;
  windowDays: number;
  exams: ExamModeItemSummary[];
  nextExam: ExamModeItemSummary | null;
  totalRemainingMinutes: number;
  suggestedDailyAllocationMinutes: number;
  priorityTopicIds: string[];
  prioritySubjectCodes: string[];
  statusNote: string;
}

/* ─── 2. DAY PROFILES ───────────────────────────────────────────────────────── */

export type DayProfileId =
  | 'normal_day'
  | 'college_day'
  | 'holiday'
  | 'weekend'
  | 'exam_prep_day'
  | 'busy_day'
  | 'rest_day';

export interface DayProfileConfig {
  id: DayProfileId;
  label: string;
  description: string;
  availableMinutes: number;
  preferredStudyStartHour: number;
  preferredStudyEndHour: number;
  maxWorkloadLimit: number;
  breakMinutes: number;
  workloadBufferPercent: number;
  isRestProtected: boolean;
  enabledCategories: Record<MissionCategoryId, boolean>;
}

/* ─── 3. ENERGY-AWARE PLANNING ──────────────────────────────────────────────── */

export type EnergyLevel = 'low' | 'normal' | 'high';

export interface EnergyAdaptationSummary {
  energyLevel: EnergyLevel;
  workloadMultiplier: number;
  baseCapacityMinutes: number;
  effectiveCapacityMinutes: number;
  orderingNote: string;
  goalsUnchanged: true;
  medicalInferenceMade: false;
}

/* ─── 4. RECOVERY & REST PROTECTION ─────────────────────────────────────────── */

export interface RestProtectionSummary {
  isRestDay: boolean;
  sleepStartHour: number;
  sleepEndHour: number;
  clampedWindowStartHour: number;
  clampedWindowEndHour: number;
  workloadBufferPercent: number;
  bufferMinutesReserved: number;
  breakMinutes: number;
  bufferedCapacityMinutes: number;
  overworkWarning: string | null;
  restProtectionNote: string;
}

export interface ContextIntelligencePreferences {
  activeDayProfile: DayProfileId;
  energyLevel: EnergyLevel;
  sleepStartHour: number; // 0..23 (e.g., 23 = 11 PM)
  sleepEndHour: number;   // 1..12 (e.g., 7 = 7 AM)
  workloadBufferPercent: number; // 0..50
  examWindowDays: number; // 1..90
}

/* ─── 5. MISSION EXPLAINABILITY ─────────────────────────────────────────────── */

export type MissionReasonCode =
  | 'user_pinned'
  | 'priority_override'
  | 'overdue'
  | 'due_today'
  | 'exam_preparation'
  | 'revision_scheduled'
  | 'study_plan'
  | 'high_priority'
  | 'habit_scheduled'
  | 'goal_milestone'
  | 'wellness_routine'
  | 'maintenance'
  | 'rest_day_optional';

export interface MissionExplainability {
  primaryReasonCode: MissionReasonCode;
  primaryReasonLabel: string;
  secondaryReasons: string[];
  priorityTier: MissionPriorityTier;
  priorityFormula: string;
  sourceSummary: string;
}

/* ─── 6. SAFE ROLLOUT & SHADOW MODE ─────────────────────────────────────────── */

export interface RolloutFlags {
  /** Read-only preview mode: blocks source writes, XP grants, and scheduling mutations. */
  shadowMode: boolean;
  /** Feature flag for interactive Mission Board actions. */
  missionBoardEnabled: boolean;
  /** Feature flag for authoritative source completion & XP bridge. */
  completionBridgeEnabled: boolean;
  /** Feature flag for explicit scheduling/rescheduling automation. */
  schedulingAutomationEnabled: boolean;
  updatedAt: string | null;
}

export interface ShadowDiscrepancyReport {
  checkedAt: string;
  dateStr: string;
  sourceTaskCount: number;
  boardTaskMissionCount: number;
  sourceStudyRevisionDueCount: number;
  boardRevisionMissionCount: number;
  missingSourceTaskIds: string[];
  duplicateSourceKeys: string[];
  mismatchedDeadlines: Array<{ sourceId: string; sourceDue: string | null; missionDue: string | null }>;
  xpSideEffectsDetected: 0;
  sourceWritesExecuted: 0;
  status: 'aligned' | 'discrepancies_found';
}
