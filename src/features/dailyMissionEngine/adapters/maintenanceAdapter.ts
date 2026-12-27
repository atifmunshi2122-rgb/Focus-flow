import type { UserConfiguredObjective } from '../types/missionSource.types.ts';
import type { DailyMission } from '../types/mission.types.ts';

function isMaintenanceScheduledForDate(obj: UserConfiguredObjective, todayStr: string): boolean {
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
      return Array.isArray(obj.daysOfWeek) ? obj.daysOfWeek.includes(dow) : dow === 0;
    case 'once':
      return Boolean(obj.scheduledDate && obj.scheduledDate <= todayStr);
    default:
      return true;
  }
}

/**
 * Adapts user-configured personal & digital Maintenance objectives.
 * Never fabricates arbitrary maintenance tasks without explicit user configuration.
 * Always ranked P6 (optional maintenance) so it never hides overdue academic/task deadlines.
 */
export function adaptMaintenanceObjectivesToMissions(params: {
  objectives: readonly UserConfiguredObjective[];
  userId: string;
  todayStr: string;
}): DailyMission[] {
  const { objectives, userId, todayStr } = params;
  const out: DailyMission[] = [];

  for (const obj of Array.isArray(objectives) ? objectives : []) {
    if (!obj || obj.kind !== 'maintenance' || obj.archived || obj.deletedAt) continue;
    if (obj.userId && obj.userId !== userId) continue;
    if (!isMaintenanceScheduledForDate(obj, todayStr)) continue;

    const completedDates = Array.isArray(obj.completedDates) ? obj.completedDates : [];
    const completedToday = completedDates.includes(todayStr);
    if (obj.schedule === 'once' && obj.scheduledDate && obj.scheduledDate < todayStr && completedDates.includes(obj.scheduledDate)) {
      continue;
    }

    const isOnceOverdue =
      obj.schedule === 'once' &&
      !completedToday &&
      Boolean(obj.scheduledDate && obj.scheduledDate < todayStr);

    const targetProgress =
      typeof obj.targetProgress === 'number' && Number.isFinite(obj.targetProgress) && obj.targetProgress > 1
        ? Math.round(obj.targetProgress)
        : 1;
    const rawProgress = obj.progressByDate?.[todayStr] ?? 0;
    const clampedProgress = completedToday
      ? targetProgress
      : Math.max(0, Math.min(targetProgress, Number.isFinite(rawProgress) ? rawProgress : 0));
    const isPartial = !completedToday && targetProgress > 1 && clampedProgress > 0 && clampedProgress < targetProgress;

    out.push({
      missionId: `maintenance_objective:${obj.id}:${todayStr}`,
      sourceType: 'maintenance_objective',
      sourceId: obj.id,
      sourceSubId: todayStr,
      userId,
      title: obj.title,
      description: obj.description?.trim() || 'Personal / digital upkeep (user-configured)',
      category: 'maintenance',
      priority: 'P6',
      priorityRank: 6,
      importanceScore: obj.importance === 'high' ? 8 : obj.importance === 'medium' ? 4 : 1,
      status: completedToday ? 'completed' : isOnceOverdue ? 'overdue' : isPartial ? 'in_progress' : 'pending',
      isPartiallyCompleted: isPartial,
      isRecurring: obj.schedule !== 'once',
      scheduledDate: obj.schedule === 'once' ? obj.scheduledDate || todayStr : todayStr,
      dueDate: obj.schedule === 'once' ? obj.scheduledDate || todayStr : todayStr,
      isOverdue: isOnceOverdue,
      isDueToday: !completedToday && !isOnceOverdue,
      isImportant: false, // Maintenance stays P6 so it never crowds out overdue academic/task items
      estimatedMinutes: obj.estimatedMinutes && obj.estimatedMinutes > 0 ? Math.round(obj.estimatedMinutes) : 15,
      progress: {
        current: clampedProgress,
        target: targetProgress,
        percent: Math.round((clampedProgress / targetProgress) * 100),
        unit: targetProgress > 1 ? obj.progressUnit || 'units' : undefined,
      },
      completionAction: {
        kind: 'complete_user_objective',
        sourceId: obj.id,
        sourceSubId: todayStr,
        dateStr: todayStr,
        canQuickComplete: !completedToday,
        label: completedToday ? 'Done Today' : 'Mark Done',
      },
      navigationTarget: {
        tab: 'daily_missions',
        subTab: 'maintenance',
      },
      rewardReference: null,
      completedAt: completedToday ? `${todayStr}T12:00:00.000Z` : null,
      createdAt: obj.createdAt,
      updatedAt: obj.updatedAt,
      tags: ['maintenance', 'user_configured', obj.schedule],
    });
  }

  return out;
}
