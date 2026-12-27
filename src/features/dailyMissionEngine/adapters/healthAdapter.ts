import type { UserConfiguredObjective } from '../types/missionSource.types.ts';
import type { DailyMission } from '../types/mission.types.ts';

function isObjectiveScheduledForDate(obj: UserConfiguredObjective, todayStr: string): boolean {
  const [y, m, d] = todayStr.split('-').map(Number);
  if (!y || !m || !d) return true;
  const dow = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();

  switch (obj.schedule) {
    case 'daily':
      return true;
    case 'weekdays':
      return dow >= 1 && dow <= 5;
    case 'weekends':
      return dow === 0 || dow === 6;
    case 'weekly':
      return Array.isArray(obj.daysOfWeek) ? obj.daysOfWeek.includes(dow) : dow === 1;
    case 'once':
      return Boolean(obj.scheduledDate && obj.scheduledDate <= todayStr);
    default:
      return true;
  }
}

/**
 * Adapts private, user-configured Health & Wellness objectives.
 * Non-medical, zero fabricated health metrics, never transmits data externally.
 */
export function adaptHealthObjectivesToMissions(params: {
  objectives: readonly UserConfiguredObjective[];
  userId: string;
  todayStr: string;
}): DailyMission[] {
  const { objectives, userId, todayStr } = params;
  const out: DailyMission[] = [];

  for (const obj of Array.isArray(objectives) ? objectives : []) {
    if (!obj || obj.kind !== 'health' || obj.archived || obj.deletedAt) continue;
    if (obj.userId && obj.userId !== userId) continue;
    if (!isObjectiveScheduledForDate(obj, todayStr)) continue;

    const completedDates = Array.isArray(obj.completedDates) ? obj.completedDates : [];
    const completedToday = completedDates.includes(todayStr);
    const isOnceOverdue =
      obj.schedule === 'once' &&
      !completedToday &&
      Boolean(obj.scheduledDate && obj.scheduledDate < todayStr);
    if (obj.schedule === 'once' && obj.scheduledDate && obj.scheduledDate < todayStr && completedDates.includes(obj.scheduledDate)) {
      continue;
    }

    out.push({
      missionId: `health_objective:${obj.id}:${todayStr}`,
      sourceType: 'health_objective',
      sourceId: obj.id,
      sourceSubId: todayStr,
      userId,
      title: obj.title,
      description: obj.description?.trim() || 'Personal wellness goal (user-configured)',
      category: 'health',
      priority: 'P3',
      priorityRank: 3,
      importanceScore: obj.importance === 'high' ? 14 : obj.importance === 'medium' ? 8 : 4,
      status: completedToday ? 'completed' : isOnceOverdue ? 'overdue' : 'pending',
      scheduledDate: obj.schedule === 'once' ? obj.scheduledDate || todayStr : todayStr,
      dueDate: obj.schedule === 'once' ? obj.scheduledDate || todayStr : todayStr,
      isOverdue: isOnceOverdue,
      isDueToday: !completedToday && !isOnceOverdue,
      isImportant: obj.importance === 'high',
      estimatedMinutes: obj.estimatedMinutes && obj.estimatedMinutes > 0 ? Math.round(obj.estimatedMinutes) : 15,
      progress: {
        current: completedToday ? 1 : 0,
        target: 1,
        percent: completedToday ? 100 : 0,
      },
      completionAction: {
        kind: 'complete_user_objective',
        sourceId: obj.id,
        sourceSubId: todayStr,
        dateStr: todayStr,
        canQuickComplete: !completedToday,
        label: completedToday ? 'Logged Today' : 'Mark Done',
      },
      navigationTarget: {
        tab: 'daily_missions',
        subTab: 'health',
      },
      rewardReference: null,
      completedAt: completedToday ? `${todayStr}T12:00:00.000Z` : null,
      createdAt: obj.createdAt,
      updatedAt: obj.updatedAt,
      tags: ['health', 'user_configured', obj.schedule],
    });
  }

  return out;
}
