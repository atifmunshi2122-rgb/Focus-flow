import {
  MISSION_CATEGORY_META,
  MISSION_CATEGORY_ORDER,
  type CategoryProgressSummary,
  type DailyMission,
  type DailyProgressSummary,
  type MissionCategoryId,
} from '../types/mission.types.ts';

/**
 * Computes accurate daily completion counts, category progress, and workload minutes
 * purely from real eligible DailyMission items.
 */
export function computeDailyProgressSummary(params: {
  missions: readonly DailyMission[];
  dateStr: string;
  timezone: string;
}): DailyProgressSummary {
  const { missions, dateStr, timezone } = params;

  const byCategory = {} as Record<MissionCategoryId, CategoryProgressSummary>;
  for (const cat of MISSION_CATEGORY_ORDER) {
    byCategory[cat] = {
      category: cat,
      label: MISSION_CATEGORY_META[cat].label,
      total: 0,
      completed: 0,
      pending: 0,
      overdue: 0,
      percent: 0,
      estimatedMinutesRemaining: 0,
    };
  }

  let totalEligible = 0;
  let completed = 0;
  let overdue = 0;
  let estimatedWorkloadMinutes = 0;
  let remainingWorkloadMinutes = 0;

  for (const m of missions) {
    totalEligible += 1;
    const catSummary = byCategory[m.category];
    catSummary.total += 1;

    const est = m.estimatedMinutes && m.estimatedMinutes > 0 ? m.estimatedMinutes : 0;
    estimatedWorkloadMinutes += est;

    if (m.status === 'completed') {
      completed += 1;
      catSummary.completed += 1;
    } else {
      catSummary.pending += 1;
      remainingWorkloadMinutes += est;
      catSummary.estimatedMinutesRemaining += est;
      if (m.isOverdue) {
        overdue += 1;
        catSummary.overdue += 1;
      }
    }
  }

  for (const cat of MISSION_CATEGORY_ORDER) {
    const s = byCategory[cat];
    s.percent = s.total > 0 ? Math.round((s.completed / s.total) * 100) : 0;
  }

  const remaining = Math.max(0, totalEligible - completed);
  const completionRate = totalEligible > 0 ? Math.round((completed / totalEligible) * 100) : 0;

  return {
    dateStr,
    timezone,
    totalEligible,
    completed,
    remaining,
    overdue,
    completionRate,
    estimatedWorkloadMinutes,
    remainingWorkloadMinutes,
    byCategory,
  };
}
