import type { DailyMission } from '../types/mission.types.ts';
import type {
  DeferredMissionEntry,
  WorkloadBalanceReport,
} from '../types/scheduling.types.ts';

function addDaysToDateKey(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0)).toISOString().slice(0, 10);
}

function effectiveMinutes(m: DailyMission): number {
  if (typeof m.estimatedMinutes === 'number' && Number.isFinite(m.estimatedMinutes) && m.estimatedMinutes > 0) {
    return Math.round(m.estimatedMinutes);
  }
  return m.category === 'habits' || m.category === 'health' || m.category === 'maintenance' ? 10 : 25;
}

/**
 * Intelligent Workload Balancer (Pure, Non-Destructive).
 *
 * - Calculates total workload vs user-configured daily focus capacity minus existing calendar events.
 * - Preserves critical deadlines (P0/P1), due revisions (P3), and essential recurring habits (P4) first.
 * - Defers optional lower-priority objectives transparently with a clear reason and suggested date.
 * - NEVER discards a mission or alters any original source due date.
 */
export function balanceDailyWorkload(params: {
  sortedMissions: readonly DailyMission[];
  todayStr: string;
  capacityMinutes: number;
  existingCalendarMinutes?: number;
  dailyWorkloadLimit?: number;
}): WorkloadBalanceReport {
  const {
    sortedMissions,
    todayStr,
    existingCalendarMinutes = 0,
    dailyWorkloadLimit = 12,
  } = params;

  const capacityMinutes = Math.max(30, Math.min(960, Math.round(params.capacityMinutes || 240)));
  const safeCalMinutes = Math.max(0, Math.round(existingCalendarMinutes));
  const availableFocusMinutes = Math.max(0, capacityMinutes - safeCalMinutes);

  const active = sortedMissions.filter((m) => m.status !== 'completed');

  let totalEstimatedMinutes = 0;
  let highPriorityMinutes = 0;
  let habitMinutes = 0;
  let healthMinutes = 0;
  let maintenanceMinutes = 0;

  for (const m of active) {
    const mins = effectiveMinutes(m);
    totalEstimatedMinutes += mins;
    if (m.priorityRank <= 1) highPriorityMinutes += mins;
    if (m.category === 'habits') habitMinutes += mins;
    if (m.category === 'health') healthMinutes += mins;
    if (m.category === 'maintenance') maintenanceMinutes += mins;
  }

  const committedMissions: DailyMission[] = [];
  const deferredMissions: DeferredMissionEntry[] = [];
  const tomorrowKey = addDaysToDateKey(todayStr, 1);
  let usedMinutes = 0;

  for (const mission of active) {
    const mins = effectiveMinutes(mission);
    const isProtected =
      mission.priority === 'P0' ||
      mission.priority === 'P1' ||
      mission.priority === 'P3' ||
      (mission.category === 'habits' && Boolean(mission.tags?.includes('streak_protection')));

    const exceedsTime = usedMinutes + mins > availableFocusMinutes && committedMissions.length > 0;
    const exceedsCount = committedMissions.length >= Math.max(1, dailyWorkloadLimit);

    if (isProtected || (!exceedsTime && !exceedsCount && mission.dependencyStatus !== 'locked')) {
      committedMissions.push({ ...mission, deferredReason: null });
      usedMinutes += mins;
    } else {
      const reason =
        mission.dependencyStatus === 'locked'
          ? mission.blockedReason || 'Waiting on prerequisite stage completion.'
          : exceedsTime
            ? `Exceeds remaining daily capacity (${availableFocusMinutes}m available after calendar blocks).`
            : `Beyond soft daily mission limit (${dailyWorkloadLimit}).`;

      deferredMissions.push({
        mission: { ...mission, deferredReason: reason },
        reason,
        suggestedDate: tomorrowKey,
      });
    }
  }

  const overCapacityMinutes = Math.max(0, totalEstimatedMinutes - availableFocusMinutes);
  const isOverloaded = overCapacityMinutes > 0 || deferredMissions.length > 0;

  const alternativeScheduleNote = isOverloaded
    ? deferredMissions.length > 0
      ? `Deferred ${deferredMissions.length} optional/lower-priority mission(s) to preserve ${highPriorityMinutes}m of critical work within your ${capacityMinutes}m capacity. Original due dates remain unchanged.`
      : `Planned workload exceeds available focus time by ${overCapacityMinutes}m. Consider trimming optional items or adjusting your daily capacity.`
    : `Workload fits comfortably inside your ${availableFocusMinutes}m available focus window.`;

  return {
    capacityMinutes,
    totalEstimatedMinutes,
    remainingEstimatedMinutes: totalEstimatedMinutes,
    highPriorityMinutes,
    habitMinutes,
    healthMinutes,
    maintenanceMinutes,
    existingCalendarMinutes: safeCalMinutes,
    availableFocusMinutes,
    overCapacityMinutes,
    isOverloaded,
    committedMissions,
    deferredMissions,
    alternativeScheduleNote,
  };
}
