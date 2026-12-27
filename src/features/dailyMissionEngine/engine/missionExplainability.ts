import type { DailyMission } from '../types/mission.types.ts';
import type {
  ExamModeItemSummary,
  MissionExplainability,
  MissionReasonCode,
} from '../types/contextIntelligence.types.ts';

/**
 * Deterministic, transparent Mission Explainability builder.
 * Guarantees every generated DailyMission explains WHY it was selected and prioritized.
 */
export function buildMissionExplainability(
  mission: DailyMission,
  ctx?: {
    matchedExam?: ExamModeItemSummary | null;
    isRestDay?: boolean;
  }
): MissionExplainability {
  const matchedExam = ctx?.matchedExam ?? null;
  const isRestDay = Boolean(ctx?.isRestDay);
  const secondary: string[] = [];

  let primaryCode: MissionReasonCode;
  let primaryLabel: string;

  if (mission.isPinned) {
    primaryCode = 'user_pinned';
    primaryLabel = 'User Pinned';
  } else if (mission.userPriorityOverride) {
    primaryCode = 'priority_override';
    primaryLabel = `Display Priority Override (${mission.priority})`;
  } else if (isRestDay && mission.priorityRank >= 2 && mission.status !== 'completed') {
    primaryCode = 'rest_day_optional';
    primaryLabel = 'Optional on Rest Day';
  } else if (mission.isOverdue) {
    primaryCode = 'overdue';
    primaryLabel = 'Overdue';
  } else if (matchedExam) {
    primaryCode = 'exam_preparation';
    primaryLabel = `Exam Preparation (${matchedExam.daysRemaining}d left)`;
  } else if (mission.isDueToday && mission.category === 'tasks') {
    primaryCode = 'due_today';
    primaryLabel = 'Due Today';
  } else if (mission.sourceType === 'study_revision') {
    primaryCode = 'revision_scheduled';
    primaryLabel = 'Revision Scheduled';
  } else if (mission.sourceType === 'study_goal') {
    primaryCode = 'goal_milestone';
    primaryLabel = 'Goal Milestone';
  } else if (
    mission.sourceType === 'study_plan_task' ||
    mission.sourceType === 'study_topic' ||
    mission.sourceType === 'study_plan'
  ) {
    primaryCode = 'study_plan';
    primaryLabel = 'Study Plan Scheduled';
  } else if (mission.category === 'habits') {
    primaryCode = 'habit_scheduled';
    primaryLabel = 'Habit Scheduled';
  } else if (mission.category === 'health') {
    primaryCode = 'wellness_routine';
    primaryLabel = 'Personal Wellness Routine';
  } else if (mission.category === 'maintenance') {
    primaryCode = 'maintenance';
    primaryLabel = 'Optional Maintenance';
  } else if (mission.isImportant) {
    primaryCode = 'high_priority';
    primaryLabel = 'High Priority';
  } else {
    primaryCode = 'due_today';
    primaryLabel = 'Active Objective';
  }

  if (mission.isDueToday && primaryCode !== 'due_today') secondary.push('Due Today');
  if (mission.isOverdue && primaryCode !== 'overdue') secondary.push('Overdue');
  if (mission.isImportant && primaryCode !== 'high_priority') secondary.push('High Priority');
  if (matchedExam && primaryCode !== 'exam_preparation') {
    secondary.push(`Exam Preparation: ${matchedExam.title} (${matchedExam.daysRemaining}d left)`);
  }
  if (mission.dependencyStatus === 'locked') {
    secondary.push(mission.blockedReason || 'Waiting on prerequisite');
  }
  if (mission.deferredReason) {
    secondary.push(mission.deferredReason);
  }
  if (mission.isRestDayProtected) {
    secondary.push('Protected on Rest Day — no overdue penalty');
  }

  const priorityFormula = mission.userPriorityOverride
    ? `Manual override ${mission.priority} (auto: ${mission.originalPriority || mission.priority})`
    : `Tier ${mission.priority} (rank ${mission.priorityRank}) · score ${mission.importanceScore}`;

  return {
    primaryReasonCode: primaryCode,
    primaryReasonLabel: primaryLabel,
    secondaryReasons: secondary,
    priorityTier: mission.priority,
    priorityFormula,
    sourceSummary: `${mission.sourceType} (${mission.sourceId})`,
  };
}
