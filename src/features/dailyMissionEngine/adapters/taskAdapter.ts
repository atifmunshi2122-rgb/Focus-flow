import type { Task } from '../../../types/index.ts';
import type { DailyMission } from '../types/mission.types.ts';
import { getDateKeyInTimezone } from '../../gamification/systemPopup/systemPopupStore.ts';

function extractDateKey(raw: string | null | undefined, timezone: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    return getDateKeyInTimezone(trimmed, timezone);
  }
  return null;
}

function getSubtaskProgress(task: Task): { current: number; target: number; percent: number } {
  const list = Array.isArray(task.subtasks) ? task.subtasks : [];
  if (list.length === 0) {
    const done = task.status === 'completed' ? 1 : 0;
    return { current: done, target: 1, percent: done * 100 };
  }
  const done = list.filter((s) => Boolean(s?.done)).length;
  const target = list.length;
  return {
    current: task.status === 'completed' ? target : done,
    target,
    percent: task.status === 'completed' ? 100 : Math.round((done / target) * 100),
  };
}

/**
 * Adapts existing Task OS records into normalized DailyMission items.
 * - Excludes deleted and cross-UID records strictly.
 * - Includes overdue, due today, in-progress, recurring today, high-priority active tasks,
 *   and tasks completed today (in the user's local timezone).
 * - Excludes future-dated pending tasks from overdue/today unless actively in progress.
 */
export function adaptTasksToMissions(params: {
  tasks: readonly Task[];
  userId: string;
  todayStr: string;
  timezone: string;
  importantTaskIds?: Record<string, boolean>;
}): DailyMission[] {
  const { tasks, userId, todayStr, timezone, importantTaskIds = {} } = params;
  const out: DailyMission[] = [];

  for (const task of Array.isArray(tasks) ? tasks : []) {
    if (!task || task.deletedAt) continue;
    if (task.userId && task.userId !== userId) continue;

    const dueKey = extractDateKey(task.dueDate, timezone);
    const completedKey = extractDateKey(task.completedAt, timezone);
    const isCompleted = task.status === 'completed';

    if (isCompleted) {
      // Only show tasks completed on today's local date in the Daily Mission Board
      if (completedKey !== todayStr) continue;
    }

    const isOverdue = Boolean(!isCompleted && dueKey && dueKey < todayStr);
    const isDueToday = Boolean(!isCompleted && dueKey && dueKey === todayStr);
    const isFuture = Boolean(!isCompleted && dueKey && dueKey > todayStr);
    const isRecurring = Boolean(task.recurrence && task.recurrence !== 'none');
    const isHigh = task.priority === 'high';
    const isImportant = Boolean(task.important || importantTaskIds[task.id] || isHigh);
    const isInProgress = task.status === 'in_progress';

    // Future-dated tasks only appear if the user actively started them today
    if (isFuture && !isInProgress) continue;

    // Eligible pending tasks: overdue, due today, in-progress, recurring (no future date),
    // high-priority, important, or unscheduled active tasks.
    const eligible =
      isCompleted ||
      isOverdue ||
      isDueToday ||
      isInProgress ||
      (isRecurring && !isFuture) ||
      isHigh ||
      isImportant ||
      dueKey === null;
    if (!eligible) continue;

    const estMinutes =
      Number.isFinite(Number(task.estimatedPomodoros)) && Number(task.estimatedPomodoros) > 0
        ? Math.min(480, Math.round(Number(task.estimatedPomodoros) * 25))
        : null;

    const tags: string[] = [];
    if (task.category) tags.push(task.category);
    if (isRecurring) tags.push(`recurring:${task.recurrence}`);
    if (task.subjectCode) tags.push(task.subjectCode);

    const descParts: string[] = [];
    if (task.description?.trim()) descParts.push(task.description.trim());
    else if (task.subjectCode) descParts.push(`Linked to ${task.subjectCode}${task.unit ? ` · ${task.unit}` : ''}`);
    else descParts.push(task.category ? `${task.category} task` : 'Task OS objective');

    out.push({
      missionId: `task:${task.id}`,
      sourceType: 'task',
      sourceId: task.id,
      sourceSubId: null,
      userId,
      title: task.title,
      description: descParts.join(' · ').slice(0, 180),
      category: 'tasks',
      priority: 'P4', // Refined by missionPriority.ts
      priorityRank: 4,
      importanceScore: (isImportant ? 20 : 0) + (isHigh ? 15 : task.priority === 'medium' ? 8 : 2),
      status: isCompleted ? 'completed' : isOverdue ? 'overdue' : isInProgress ? 'in_progress' : 'pending',
      scheduledDate: dueKey ?? (isInProgress ? todayStr : null),
      dueDate: dueKey,
      isOverdue,
      isDueToday,
      isImportant,
      estimatedMinutes: estMinutes,
      progress: getSubtaskProgress(task),
      completionAction: {
        kind: 'complete_task',
        sourceId: task.id,
        canQuickComplete: !isCompleted,
        label: isCompleted ? 'Completed' : 'Complete Task',
      },
      navigationTarget: {
        tab: 'tasks',
        taskId: task.id,
        subjectCode: task.subjectCode || null,
        topicId: task.topicId || null,
      },
      rewardReference: null,
      completedAt: isCompleted ? task.completedAt || task.updatedAt || null : null,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      tags,
    });
  }

  return out;
}
