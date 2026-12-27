import type { Habit, Task } from '../../../types/index.ts';
import type { StudyPlan, StudyPlanTask, StudyRevision, StudyTopic } from '../../../types/study.ts';
import type { SystemQuest } from '../../gamification/systemPopup/systemPopupStore.ts';
import type { UserConfiguredObjective } from '../types/missionSource.types.ts';
import type { WeeklyPerformanceReport } from '../types/scheduling.types.ts';
import { getDateKeyInTimezone } from '../../gamification/systemPopup/systemPopupStore.ts';

function buildLastSevenDateKeys(todayStr: string): string[] {
  const [y, m, d] = todayStr.split('-').map(Number);
  if (!y || !m || !d) return [todayStr];
  const keys: string[] = [];
  for (let i = 6; i >= 0; i--) {
    keys.push(new Date(Date.UTC(y, m - 1, d - i, 12, 0, 0)).toISOString().slice(0, 10));
  }
  return keys;
}

function toKey(raw: string | null | undefined, tz: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return raw.trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw.trim())) return getDateKeyInTimezone(raw.trim(), tz);
  return null;
}

/**
 * Pure 7-day Weekly Performance Report built strictly from real source datasets.
 * Zero fabricated metrics, zero synthetic trends, honest `null` rates when denominators are 0.
 */
export function buildWeeklyPerformanceReport(params: {
  userId: string;
  todayStr: string;
  timezone: string;
  tasks?: readonly Task[];
  studyTopics?: readonly StudyTopic[];
  studyRevisions?: readonly StudyRevision[];
  studyPlans?: readonly StudyPlan[];
  studyPlanTasks?: readonly StudyPlanTask[];
  habits?: readonly Habit[];
  healthObjectives?: readonly UserConfiguredObjective[];
  maintenanceObjectives?: readonly UserConfiguredObjective[];
  hunterQuests?: readonly SystemQuest[];
  confirmedTotalXp?: number | null;
  rankStageId?: string | null;
}): WeeklyPerformanceReport {
  const {
    userId,
    todayStr,
    timezone,
    tasks = [],
    studyTopics = [],
    studyRevisions = [],
    studyPlans = [],
    studyPlanTasks = [],
    habits = [],
    healthObjectives = [],
    maintenanceObjectives = [],
    hunterQuests = [],
    confirmedTotalXp = null,
    rankStageId = null,
  } = params;

  const dateKeys = buildLastSevenDateKeys(todayStr);
  const windowSet = new Set(dateKeys);
  const trendMap = new Map<string, { tasksCompleted: number; habitCheckIns: number; healthAndMaintDone: number }>();
  for (const k of dateKeys) {
    trendMap.set(k, { tasksCompleted: 0, habitCheckIns: 0, healthAndMaintDone: 0 });
  }

  // Tasks
  let tasksCompletedInWindow = 0;
  let overdueNow = 0;
  let onTimeCompleted = 0;
  let completedWithDueDate = 0;

  for (const t of tasks) {
    if (!t || t.deletedAt || (t.userId && t.userId !== userId)) continue;
    const dueKey = toKey(t.dueDate, timezone);
    if (t.status === 'completed') {
      const doneKey = toKey(t.completedAt, timezone);
      if (doneKey && windowSet.has(doneKey)) {
        tasksCompletedInWindow += 1;
        const slot = trendMap.get(doneKey);
        if (slot) slot.tasksCompleted += 1;
        if (dueKey) {
          completedWithDueDate += 1;
          if (doneKey <= dueKey) onTimeCompleted += 1;
        }
      }
    } else if (dueKey && dueKey < todayStr) {
      overdueNow += 1;
    }
  }

  // Study OS
  let topicsFullyCompleted = 0;
  let theoryDone = 0;
  let practiceDone = 0;
  let pyqDone = 0;
  for (const topic of studyTopics) {
    if (!topic || topic.deletedAt || (topic.userId && topic.userId !== userId)) continue;
    if (topic.theory) theoryDone += 1;
    if (topic.practice) practiceDone += 1;
    if (topic.pyq) pyqDone += 1;
    if (topic.theory && topic.practice && topic.pyq) topicsFullyCompleted += 1;
  }

  let revisionsCompletedInWindow = 0;
  for (const rev of studyRevisions) {
    if (!rev || rev.deletedAt || (rev.userId && rev.userId !== userId)) continue;
    const studiedKey = toKey(rev.lastStudiedAt, timezone);
    if (studiedKey && windowSet.has(studiedKey)) revisionsCompletedInWindow += 1;
  }

  const activePlansCount = studyPlans.filter(
    (p) => p && !p.deletedAt && p.status === 'active' && (!p.userId || p.userId === userId)
  ).length;

  let planTasksCompletedInWindow = 0;
  for (const pt of studyPlanTasks) {
    if (!pt || pt.deletedAt || (pt.userId && pt.userId !== userId)) continue;
    if (pt.status === 'completed') {
      const doneKey = toKey(pt.completedAt, timezone);
      if (doneKey && windowSet.has(doneKey)) planTasksCompletedInWindow += 1;
    }
  }

  // Life OS
  let habitCheckInsInWindow = 0;
  let scheduledHabitSlotsInWindow = 0;
  let bestStreakDays = 0;

  for (const h of habits) {
    if (!h || h.archived || h.deletedAt || (h.userId && h.userId !== userId)) continue;
    if ((h.bestStreakDays || 0) > bestStreakDays) bestStreakDays = h.bestStreakDays || 0;
    const dates = Array.isArray(h.completedDates) ? h.completedDates : [];
    const target =
      h.frequency === 'daily'
        ? 7
        : h.frequency === 'custom'
          ? Math.max(1, (h.customDays || []).length)
          : Math.max(1, Math.min(7, h.targetDaysPerWeek || 7));
    scheduledHabitSlotsInWindow += target;
    for (const d of dates) {
      if (windowSet.has(d)) {
        habitCheckInsInWindow += 1;
        const slot = trendMap.get(d);
        if (slot) slot.habitCheckIns += 1;
      }
    }
  }

  let healthCompletedInWindow = 0;
  for (const obj of healthObjectives) {
    if (!obj || obj.kind !== 'health' || obj.deletedAt || (obj.userId && obj.userId !== userId)) continue;
    for (const d of obj.completedDates || []) {
      if (windowSet.has(d)) {
        healthCompletedInWindow += 1;
        const slot = trendMap.get(d);
        if (slot) slot.healthAndMaintDone += 1;
      }
    }
  }

  let maintenanceCompletedInWindow = 0;
  for (const obj of maintenanceObjectives) {
    if (!obj || obj.kind !== 'maintenance' || obj.deletedAt || (obj.userId && obj.userId !== userId)) continue;
    for (const d of obj.completedDates || []) {
      if (windowSet.has(d)) {
        maintenanceCompletedInWindow += 1;
        const slot = trendMap.get(d);
        if (slot) slot.healthAndMaintDone += 1;
      }
    }
  }

  // Hunter
  const questsCompletedInWindow = hunterQuests.filter((q) => {
    if (!q || q.status !== 'completed') return false;
    const k = toKey(q.completedAt, timezone);
    return Boolean(k && windowSet.has(k));
  }).length;

  const suggestedAdjustments: string[] = [];
  if (overdueNow >= 3) {
    suggestedAdjustments.push(
      `You have ${overdueNow} overdue tasks — review the Recovery tab to reschedule or drop non-essential items.`
    );
  }
  if (scheduledHabitSlotsInWindow > 0 && habitCheckInsInWindow / scheduledHabitSlotsInWindow < 0.5) {
    suggestedAdjustments.push(
      'Habit completion is under 50% this week — consider reducing daily targets or pairing habits with a focus anchor.'
    );
  }
  if (theoryDone > practiceDone + 5) {
    suggestedAdjustments.push(
      `Theory (${theoryDone}) is well ahead of Practice (${practiceDone}) — prioritize Practice or PYQ stages next week.`
    );
  }
  if (suggestedAdjustments.length === 0) {
    suggestedAdjustments.push('Balanced week so far — keep your current daily capacity and revision cadence steady.');
  }

  return {
    windowStartDate: dateKeys[0],
    windowEndDate: dateKeys[dateKeys.length - 1],
    timezone,
    tasks: {
      completedInWindow: tasksCompletedInWindow,
      overdueNow,
      onTimeCompleted,
      onTimeRate: completedWithDueDate > 0 ? Math.round((onTimeCompleted / completedWithDueDate) * 100) : null,
    },
    study: {
      topicsFullyCompleted,
      theoryDone,
      practiceDone,
      pyqDone,
      revisionsCompletedInWindow,
      activePlansCount,
      planTasksCompletedInWindow,
    },
    lifeOS: {
      habitCheckInsInWindow,
      scheduledHabitSlotsInWindow,
      habitCompletionRate:
        scheduledHabitSlotsInWindow > 0
          ? Math.min(100, Math.round((habitCheckInsInWindow / scheduledHabitSlotsInWindow) * 100))
          : null,
      bestStreakDays,
      healthCompletedInWindow,
      maintenanceCompletedInWindow,
    },
    hunter: {
      questsCompletedInWindow,
      confirmedTotalXp:
        typeof confirmedTotalXp === 'number' && Number.isFinite(confirmedTotalXp)
          ? Math.floor(confirmedTotalXp)
          : null,
      rankStageId,
    },
    dailyTrend: dateKeys.map((dateStr) => ({
      dateStr,
      ...(trendMap.get(dateStr) || { tasksCompleted: 0, habitCheckIns: 0, healthAndMaintDone: 0 }),
    })),
    suggestedAdjustments,
  };
}
