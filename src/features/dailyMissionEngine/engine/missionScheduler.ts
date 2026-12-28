import type { TimeBlock } from '../../../types/index.ts';
import type {
  DailySchedulePlan,
  ScheduleConflict,
  ScheduledMissionBlock,
} from '../types/scheduling.types.ts';
import {
  DEFAULT_MISSION_SCHEDULE_CONFIG,
  type DailyMission,
  type DailyMissionScheduleConfig,
} from '../types/mission.types.ts';
import { DEFAULT_TIMEZONE } from '../../../lib/dateTime.ts';
import { getDateKeyInTimezone } from '../../gamification/systemPopup/systemPopupStore.ts';

/**
 * Resolves the user's local YYYY-MM-DD date string strictly in their configured timezone.
 * Never assumes UTC equals local date.
 */
export function resolveLocalDateKey(
  nowIsoOrDate: string | Date = new Date(),
  timezone: string = DEFAULT_TIMEZONE
): string {
  return getDateKeyInTimezone(nowIsoOrDate, timezone || DEFAULT_TIMEZONE);
}

export function formatMinuteOfDay(minute: number): string {
  const safe = Math.max(0, Math.min(1440, Math.round(minute)));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function intervalsOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Places eligible incomplete missions into non-overlapping time slots inside the
 * user's preferred study/work window, strictly respecting existing calendar `TimeBlock`s.
 *
 * - Never moves or modifies existing calendar events.
 * - Keeps unplaceable missions safely in `unscheduledQueue`.
 * - Adds configured break gap between consecutive placed blocks.
 */
export function scheduleMissionsIntoTimeBlocks(params: {
  missions: readonly DailyMission[];
  existingBlocks?: readonly TimeBlock[];
  /** Optional busy time intervals from PersonalRoutine / CollegeSchedule (treated as hard unavailable). */
  busyIntervals?: readonly { id: string; title: string; startMinute: number; endMinute: number }[];
  dateStr: string;
  preferredStartHour?: number;
  preferredEndHour?: number;
  /** Optional exact preferred window start in minutes (overrides preferredStartHour). */
  preferredStartMinute?: number;
  /** Optional exact preferred window end in minutes (overrides preferredEndHour). */
  preferredEndMinute?: number;
  breakMinutes?: number;
  /** Optional daily maximum productive minutes cap across scheduled missions. */
  dailyMaxProductiveMinutes?: number;
}): DailySchedulePlan {
  const {
    missions,
    existingBlocks = [],
    busyIntervals = [],
    dateStr,
    preferredStartHour = 8,
    preferredEndHour = 22,
    preferredStartMinute,
    preferredEndMinute,
    breakMinutes = 10,
    dailyMaxProductiveMinutes,
  } = params;

  const startBound =
    typeof preferredStartMinute === 'number' && Number.isFinite(preferredStartMinute)
      ? Math.max(0, Math.min(1410, Math.round(preferredStartMinute)))
      : Math.max(0, Math.min(23, Math.floor(preferredStartHour))) * 60;
  const endBound =
    typeof preferredEndMinute === 'number' && Number.isFinite(preferredEndMinute)
      ? Math.max(startBound + 30, Math.min(1440, Math.round(preferredEndMinute)))
      : Math.max(startBound + 30, Math.min(24, Math.floor(preferredEndHour)) * 60);
  const safeBreak = Math.max(0, Math.min(60, Math.round(breakMinutes)));

  // Active occupied slots from real existing calendar TimeBlocks + hard busy intervals
  const occupied: Array<{ id: string; title: string; start: number; end: number }> = [];
  for (const blk of existingBlocks) {
    if (!blk || blk.deletedAt || blk.date !== dateStr) continue;
    if (!Number.isFinite(blk.startMinute) || !Number.isFinite(blk.endMinute)) continue;
    if (blk.endMinute <= blk.startMinute) continue;
    occupied.push({
      id: blk.id,
      title: blk.title,
      start: Math.max(0, Math.round(blk.startMinute)),
      end: Math.min(1440, Math.round(blk.endMinute)),
    });
  }
  for (const busy of busyIntervals) {
    if (!busy || !Number.isFinite(busy.startMinute) || !Number.isFinite(busy.endMinute)) continue;
    if (busy.endMinute <= busy.startMinute) continue;
    occupied.push({
      id: busy.id,
      title: busy.title,
      start: Math.max(0, Math.round(busy.startMinute)),
      end: Math.min(1440, Math.round(busy.endMinute)),
    });
  }
  occupied.sort((a, b) => a.start - b.start);

  const scheduledBlocks: ScheduledMissionBlock[] = [];
  const unscheduledQueue: DailyMission[] = [];
  const conflicts: ScheduleConflict[] = [];
  let scheduledMinutesTotal = 0;
  const maxMinutesCap =
    typeof dailyMaxProductiveMinutes === 'number' && dailyMaxProductiveMinutes > 0
      ? Math.round(dailyMaxProductiveMinutes)
      : null;

  for (const mission of missions) {
    if (mission.status === 'completed') continue;
    if (mission.dependencyStatus === 'locked') {
      unscheduledQueue.push(mission);
      continue;
    }

    const duration = Math.max(
      10,
      Math.min(
        240,
        mission.estimatedMinutes && mission.estimatedMinutes > 0
          ? Math.round(mission.estimatedMinutes)
          : mission.category === 'habits' || mission.category === 'health' || mission.category === 'maintenance'
            ? 15
            : 25
      )
    );

    if (maxMinutesCap !== null && scheduledMinutesTotal + duration > maxMinutesCap) {
      unscheduledQueue.push(mission);
      continue;
    }

    let cursor = startBound;
    let placed: ScheduledMissionBlock | null = null;

    while (cursor + duration <= endBound) {
      const candidateEnd = cursor + duration;
      const blocker = occupied.find((slot) => intervalsOverlap(cursor, candidateEnd, slot.start, slot.end));
      if (!blocker) {
        placed = {
          missionId: mission.missionId,
          title: mission.title,
          category: mission.category,
          date: dateStr,
          startMinute: cursor,
          endMinute: candidateEnd,
          estimatedMinutes: duration,
        };
        scheduledMinutesTotal += duration;
        occupied.push({
          id: mission.missionId,
          title: mission.title,
          start: cursor,
          end: Math.min(1440, candidateEnd + safeBreak),
        });
        occupied.sort((a, b) => a.start - b.start);
        break;
      }
      // Record real calendar conflict if mission is explicitly due/high priority
      if (mission.priorityRank <= 1 && !conflicts.some((c) => c.missionId === mission.missionId && c.conflictingBlockId === blocker.id)) {
        conflicts.push({
          missionId: mission.missionId,
          conflictingBlockId: blocker.id,
          conflictingTitle: blocker.title,
          startMinute: blocker.start,
          endMinute: blocker.end,
        });
      }
      cursor = Math.max(cursor + 5, blocker.end);
    }

    if (placed) scheduledBlocks.push(placed);
    else unscheduledQueue.push(mission);
  }

  return {
    dateStr,
    scheduledBlocks,
    unscheduledQueue,
    conflicts,
    preferredWindow: { startMinute: startBound, endMinute: endBound },
    breakMinutes: safeBreak,
  };
}

/**
 * Applies a soft daily workload cap cleanly:
 * - Never discards or deletes lower-priority missions.
 * - Completed missions always stay in their completed bucket.
 * - Incomplete missions past the cap are returned in `overflow` so the Full Mission Board
 *   always displays them transparently.
 */
export function applyDailyWorkloadLimit(
  sortedMissions: readonly DailyMission[],
  config: Partial<DailyMissionScheduleConfig> = {}
): {
  focused: DailyMission[];
  overflow: DailyMission[];
  completed: DailyMission[];
  resolvedConfig: DailyMissionScheduleConfig;
} {
  const resolvedConfig: DailyMissionScheduleConfig = {
    dailyWorkloadLimit:
      Number.isFinite(Number(config.dailyWorkloadLimit)) && Number(config.dailyWorkloadLimit) >= 1
        ? Math.min(100, Math.round(Number(config.dailyWorkloadLimit)))
        : DEFAULT_MISSION_SCHEDULE_CONFIG.dailyWorkloadLimit,
    includeUnscheduledHighPriorityTopics:
      config.includeUnscheduledHighPriorityTopics !== undefined
        ? Boolean(config.includeUnscheduledHighPriorityTopics)
        : DEFAULT_MISSION_SCHEDULE_CONFIG.includeUnscheduledHighPriorityTopics,
  };

  const completed: DailyMission[] = [];
  const active: DailyMission[] = [];

  for (const m of sortedMissions) {
    if (m.status === 'completed') completed.push(m);
    else active.push(m);
  }

  return {
    focused: active.slice(0, resolvedConfig.dailyWorkloadLimit),
    overflow: active.slice(resolvedConfig.dailyWorkloadLimit),
    completed,
    resolvedConfig,
  };
}

/**
 * Computes milliseconds until the next local midnight boundary in the user's timezone
 * (bounded between 60s and 24h) so the UI refreshes cleanly at day rollover with zero polling.
 */
export function msUntilNextLocalDay(
  now: Date = new Date(),
  timezone: string = DEFAULT_TIMEZONE
): number {
  const todayKey = resolveLocalDateKey(now, timezone);
  // Step forward in 15-minute increments up to 26 hours to locate exact local midnight safely
  const stepMs = 15 * 60 * 1000;
  for (let offset = stepMs; offset <= 26 * 60 * 60 * 1000; offset += stepMs) {
    const candidate = new Date(now.getTime() + offset);
    if (resolveLocalDateKey(candidate, timezone) !== todayKey) {
      return Math.max(60_000, offset);
    }
  }
  return 60 * 60 * 1000;
}
