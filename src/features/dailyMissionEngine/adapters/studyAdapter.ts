import type {
  StudyGoal,
  StudyPlan,
  StudyPlanTask,
  StudyRevision,
  StudyTopic,
} from '../../../types/study.ts';
import type { StudyTopicStage } from '../types/missionSource.types.ts';
import type { DailyMission } from '../types/mission.types.ts';
import { getDateKeyInTimezone } from '../../gamification/systemPopup/systemPopupStore.ts';

function toLocalDateKey(raw: string | null | undefined, timezone: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) return getDateKeyInTimezone(trimmed, timezone);
  return null;
}

/**
 * Adapts Study OS & Study RPG data into normalized DailyMission items.
 *
 * Key eligibility rules:
 * - Does NOT dump every unfinished syllabus topic blindly into today's missions.
 * - Includes:
 *   1. Study Plan Tasks scheduled today, overdue, in-progress, or completed today.
 *   2. Study Revisions due today, overdue, or studied today.
 *   3. Study Topics referenced by today's/overdue study plan tasks (stage-by-stage:
 *      theory -> practice -> pyq), OR high-priority incomplete topics when enabled.
 *   4. Active Study Goals (with due dates / milestones) and incomplete milestones.
 *   5. Active Study Plans scheduled across today's date (when no granular task covers them).
 */
export function adaptStudyToMissions(params: {
  userId: string;
  todayStr: string;
  timezone: string;
  studyTopics?: readonly StudyTopic[];
  studyRevisions?: readonly StudyRevision[];
  studyPlans?: readonly StudyPlan[];
  studyPlanTasks?: readonly StudyPlanTask[];
  studyGoals?: readonly StudyGoal[];
  includeUnscheduledHighPriorityTopics?: boolean;
}): DailyMission[] {
  const {
    userId,
    todayStr,
    timezone,
    studyTopics = [],
    studyRevisions = [],
    studyPlans = [],
    studyPlanTasks = [],
    studyGoals = [],
    includeUnscheduledHighPriorityTopics = true,
  } = params;

  const out: DailyMission[] = [];
  const referencedTopicIds = new Set<string>();
  const activePlanIdsWithTasks = new Set<string>();
  const hasAuthoritativeTopics = Array.isArray(params.studyTopics);
  const activeTopicIds = new Set<string>(
    (Array.isArray(studyTopics) ? studyTopics : [])
      .filter((t) => Boolean(t) && !t.deletedAt && (!t.userId || t.userId === userId))
      .map((t) => t.id)
  );

  // 1. Study Plan Tasks
  for (const pt of Array.isArray(studyPlanTasks) ? studyPlanTasks : []) {
    if (!pt || pt.deletedAt || pt.status === 'skipped') continue;
    if (pt.userId && pt.userId !== userId) continue;

    const scheduledKey = toLocalDateKey(pt.scheduledDate, timezone);
    const completedKey = toLocalDateKey(pt.completedAt, timezone);
    const isCompleted = pt.status === 'completed';

    if (isCompleted) {
      if (completedKey !== todayStr) continue;
    } else if (scheduledKey && scheduledKey > todayStr && pt.status !== 'in_progress') {
      // Strictly exclude future-scheduled study plan tasks
      continue;
    }

    if (pt.planId) activePlanIdsWithTasks.add(pt.planId);
    if (pt.topicId) referencedTopicIds.add(pt.topicId);

    const isOverdue = Boolean(!isCompleted && scheduledKey && scheduledKey < todayStr);
    const isDueToday = Boolean(!isCompleted && scheduledKey === todayStr);
    const isHigh = pt.priority === 'high';

    out.push({
      missionId: `study_plan_task:${pt.id}`,
      sourceType: 'study_plan_task',
      sourceId: pt.id,
      sourceSubId: pt.planId || null,
      userId,
      title: pt.title,
      description: pt.description?.trim() || 'Scheduled Study Plan task',
      category: 'study',
      priority: 'P2',
      priorityRank: 2,
      importanceScore: isHigh ? 22 : pt.priority === 'medium' ? 12 : 6,
      status: isCompleted ? 'completed' : isOverdue ? 'overdue' : pt.status === 'in_progress' ? 'in_progress' : 'pending',
      scheduledDate: scheduledKey,
      dueDate: scheduledKey,
      isOverdue,
      isDueToday,
      isImportant: isHigh,
      estimatedMinutes: pt.estimatedMinutes > 0 ? Math.min(480, Math.round(pt.estimatedMinutes)) : null,
      progress: {
        current: isCompleted ? 1 : 0,
        target: 1,
        percent: isCompleted ? 100 : 0,
      },
      completionAction: {
        kind: 'complete_study_plan_task',
        sourceId: pt.id,
        sourceSubId: pt.planId || null,
        canQuickComplete: !isCompleted,
        label: isCompleted ? 'Completed' : 'Complete Plan Task',
      },
      navigationTarget: {
        tab: 'study',
        topicId: pt.topicId || null,
        subTab: 'plans',
      },
      rewardReference: null,
      completedAt: isCompleted ? pt.completedAt || pt.updatedAt || null : null,
      createdAt: pt.createdAt,
      updatedAt: pt.updatedAt,
      tags: ['study_plan_task'],
    });
  }

  // 2. Study Revisions (preserve spaced-repetition recall flow, exclude orphaned revisions of deleted topics)
  for (const rev of Array.isArray(studyRevisions) ? studyRevisions : []) {
    if (!rev || rev.deletedAt || rev.status === 'mastered') continue;
    if (rev.userId && rev.userId !== userId) continue;
    if (hasAuthoritativeTopics && rev.topicId && !activeTopicIds.has(rev.topicId)) continue;

    const nextKey = toLocalDateKey(rev.nextRevisionAt, timezone);
    const lastStudiedKey = toLocalDateKey(rev.lastStudiedAt, timezone);
    const completedToday = Boolean(lastStudiedKey === todayStr && nextKey && nextKey > todayStr);

    if (!completedToday) {
      // Strictly exclude future scheduled revisions
      if (nextKey && nextKey > todayStr) continue;
    }

    if (rev.topicId) referencedTopicIds.add(rev.topicId);
    const isOverdue = Boolean(!completedToday && nextKey && nextKey < todayStr);
    const isDueToday = Boolean(!completedToday && nextKey === todayStr);

    out.push({
      missionId: `study_revision:${rev.id}`,
      sourceType: 'study_revision',
      sourceId: rev.id,
      sourceSubId: rev.topicId || null,
      userId,
      title: `Revise: ${rev.topicTitle}`,
      description: `${rev.subjectCode} · Rep ${rev.repetition} · Interval ${rev.intervalDays}d (${rev.difficulty})`,
      category: 'study',
      priority: 'P2',
      priorityRank: 2,
      importanceScore: isOverdue ? 26 : 16,
      status: completedToday ? 'completed' : isOverdue ? 'overdue' : 'pending',
      scheduledDate: nextKey,
      dueDate: nextKey,
      isOverdue,
      isDueToday,
      isImportant: isOverdue,
      estimatedMinutes: 20,
      progress: {
        current: completedToday ? 1 : 0,
        target: 1,
        percent: completedToday ? 100 : 0,
      },
      completionAction: {
        kind: 'record_study_recall',
        sourceId: rev.id,
        sourceSubId: rev.topicId || null,
        canQuickComplete: !completedToday,
        label: completedToday ? 'Reviewed' : 'Log Recall',
      },
      navigationTarget: {
        tab: 'study',
        subjectCode: rev.subjectCode,
        topicId: rev.topicId || null,
        subTab: 'revisions',
      },
      rewardReference: null,
      completedAt: completedToday ? rev.updatedAt || null : null,
      createdAt: rev.createdAt,
      updatedAt: rev.updatedAt,
      tags: ['revision', rev.subjectCode],
    });
  }

  // 3. Study Topics — strictly stage-by-stage (theory -> practice -> pyq)
  // Only include topics linked to today's plan/revisions, or high-priority incomplete topics (capped at 3)
  let unscheduledTopicCount = 0;
  const MAX_UNSCHEDULED_HIGH_TOPICS = 3;

  for (const topic of Array.isArray(studyTopics) ? studyTopics : []) {
    if (!topic || topic.deletedAt) continue;
    if (topic.userId && topic.userId !== userId) continue;

    const stagesDone = Number(Boolean(topic.theory)) + Number(Boolean(topic.practice)) + Number(Boolean(topic.pyq));
    if (stagesDone >= 3) continue; // Fully mastered

    const isReferenced = referencedTopicIds.has(topic.id);
    const isHighPriorityCandidate =
      includeUnscheduledHighPriorityTopics &&
      topic.priority === 'High' &&
      unscheduledTopicCount < MAX_UNSCHEDULED_HIGH_TOPICS;

    if (!isReferenced && !isHighPriorityCandidate) continue;
    if (!isReferenced) unscheduledTopicCount += 1;

    const nextStage: StudyTopicStage = !topic.theory
      ? 'theory'
      : !topic.practice
        ? 'practice'
        : 'pyq';
    const stageLabel = nextStage === 'pyq' ? 'PYQ' : nextStage[0].toUpperCase() + nextStage.slice(1);
    const topicLabel = topic.subtopic?.trim()
      ? `${topic.topic} — ${topic.subtopic}`
      : topic.topic;

    out.push({
      missionId: `study_topic:${topic.id}:${nextStage}`,
      sourceType: 'study_topic',
      sourceId: topic.id,
      sourceSubId: nextStage,
      userId,
      title: `${topicLabel} (${stageLabel})`,
      description: `${topic.subjectCode} · ${topic.unit} · Stage ${stagesDone}/3`,
      category: 'study',
      priority: 'P2',
      priorityRank: 2,
      importanceScore: topic.priority === 'High' ? 20 : topic.priority === 'Medium' ? 12 : 6,
      status: stagesDone > 0 ? 'in_progress' : 'pending',
      scheduledDate: isReferenced ? todayStr : null,
      dueDate: isReferenced ? todayStr : null,
      isOverdue: false,
      isDueToday: isReferenced,
      isImportant: topic.priority === 'High',
      estimatedMinutes: nextStage === 'pyq' ? 35 : 30,
      progress: {
        current: stagesDone,
        target: 3,
        percent: Math.round((stagesDone / 3) * 100),
        unit: 'stages',
      },
      completionAction: {
        kind: 'complete_study_topic_stage',
        sourceId: topic.id,
        sourceSubId: nextStage,
        stage: nextStage,
        canQuickComplete: true,
        label: `Complete ${stageLabel}`,
      },
      navigationTarget: {
        tab: 'study',
        subjectCode: topic.subjectCode,
        topicId: topic.id,
        subTab: 'syllabus',
      },
      rewardReference: null,
      completedAt: null,
      createdAt: topic.createdAt,
      updatedAt: topic.updatedAt,
      tags: ['syllabus', topic.subjectCode, nextStage],
    });
  }

  // 4. Active Study Goals & incomplete milestones
  for (const goal of Array.isArray(studyGoals) ? studyGoals : []) {
    if (!goal || goal.deletedAt || goal.status === 'cancelled' || goal.status === 'paused') continue;
    if (goal.userId && goal.userId !== userId) continue;

    const endKey = toLocalDateKey(goal.endDate, timezone);
    const startKey = toLocalDateKey(goal.startDate, timezone);
    const isCompleted = goal.status === 'completed';

    if (isCompleted) {
      const updatedKey = toLocalDateKey(goal.updatedAt, timezone);
      if (updatedKey !== todayStr) continue;
    } else if (startKey && startKey > todayStr) {
      continue;
    }

    const isOverdue = Boolean(!isCompleted && endKey && endKey < todayStr);
    const isDueToday = Boolean(!isCompleted && endKey === todayStr);
    const safeTarget = Math.max(1, Number(goal.targetValue) || 1);
    const safeCurrent = Math.max(0, Number(goal.currentValue) || 0);
    const pct = isCompleted ? 100 : Math.min(100, Math.round((safeCurrent / safeTarget) * 100));

    const openMilestone = (goal.milestones || []).find((m: { id: string; title: string; completed: boolean }) => !m.completed);
    const desc = openMilestone
      ? `Next milestone: ${openMilestone.title} · ${safeCurrent}/${safeTarget} ${goal.unit}`
      : `${safeCurrent}/${safeTarget} ${goal.unit}${endKey ? ` · Due ${endKey}` : ''}`;

    out.push({
      missionId: `study_goal:${goal.id}`,
      sourceType: 'study_goal',
      sourceId: goal.id,
      sourceSubId: openMilestone?.id ?? null,
      userId,
      title: goal.title,
      description: desc,
      category: 'study',
      priority: 'P5',
      priorityRank: 5,
      importanceScore: goal.priority === 'high' ? 18 : goal.priority === 'medium' ? 10 : 4,
      status: isCompleted ? 'completed' : isOverdue ? 'overdue' : 'pending',
      scheduledDate: endKey,
      dueDate: endKey,
      isOverdue,
      isDueToday,
      isImportant: goal.priority === 'high',
      estimatedMinutes: null,
      progress: {
        current: Math.min(safeCurrent, safeTarget),
        target: safeTarget,
        percent: pct,
        unit: goal.unit,
      },
      completionAction: {
        kind: 'advance_study_goal',
        sourceId: goal.id,
        sourceSubId: openMilestone?.id ?? null,
        canQuickComplete: !isCompleted,
        label: isCompleted ? 'Completed' : '+1 Progress',
      },
      navigationTarget: {
        tab: 'study',
        subjectCode: goal.subjectCode || null,
        subTab: 'goals',
      },
      rewardReference: null,
      completedAt: isCompleted ? goal.updatedAt || null : null,
      createdAt: goal.createdAt,
      updatedAt: goal.updatedAt,
      tags: ['study_goal', goal.goalType],
    });
  }

  // 5. Active Study Plans active today without granular plan tasks already emitted
  for (const plan of Array.isArray(studyPlans) ? studyPlans : []) {
    if (!plan || plan.deletedAt || plan.status !== 'active') continue;
    if (plan.userId && plan.userId !== userId) continue;
    if (activePlanIdsWithTasks.has(plan.id)) continue;

    const startKey = toLocalDateKey(plan.startDate, timezone);
    const endKey = toLocalDateKey(plan.endDate, timezone);
    if (startKey && startKey > todayStr) continue;
    const isOverdue = Boolean(endKey && endKey < todayStr);
    const isDueToday = Boolean(endKey === todayStr);

    out.push({
      missionId: `study_plan:${plan.id}`,
      sourceType: 'study_plan',
      sourceId: plan.id,
      sourceSubId: null,
      userId,
      title: plan.title,
      description:
        plan.description?.trim() ||
        `Target ${Math.max(15, Math.round(plan.dailyTargetMinutes || 60))} min/day`,
      category: 'study',
      priority: 'P2',
      priorityRank: 2,
      importanceScore: 10,
      status: isOverdue ? 'overdue' : 'pending',
      scheduledDate: todayStr,
      dueDate: endKey,
      isOverdue,
      isDueToday,
      isImportant: false,
      estimatedMinutes: plan.dailyTargetMinutes > 0 ? Math.min(480, Math.round(plan.dailyTargetMinutes)) : null,
      progress: { current: 0, target: 1, percent: 0 },
      completionAction: {
        kind: 'open_source',
        sourceId: plan.id,
        canQuickComplete: false,
        label: 'Open Study Plan',
      },
      navigationTarget: {
        tab: 'study',
        subTab: 'plans',
      },
      rewardReference: null,
      completedAt: null,
      createdAt: plan.createdAt,
      updatedAt: plan.updatedAt,
      tags: ['study_plan', plan.planType],
    });
  }

  return out;
}
