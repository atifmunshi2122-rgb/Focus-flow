import type { DailyMission, MissionPriorityTier } from '../types/mission.types.ts';
import type { MissionUserOverride } from '../types/addendum.types.ts';

const TIER_RANK: Record<MissionPriorityTier, number> = {
  P0: 0,
  P1: 1,
  P2: 2,
  P3: 3,
  P4: 4,
  P5: 5,
  P6: 6,
  P7: 7,
};

/**
 * Pure Derived-Layer User Controls.
 *
 * Applies pin, display priority override, duration override, postpone, skip, and hide
 * strictly onto derived DailyMission view models. NEVER mutates, hides permanently,
 * or deletes the underlying source task, study record, or habit!
 */
export function applyMissionUserOverrides(params: {
  missions: readonly DailyMission[];
  overrides: Record<string, MissionUserOverride>;
  todayStr: string;
}): {
  activeMissions: DailyMission[];
  suppressedMissions: DailyMission[];
} {
  const { missions, overrides, todayStr } = params;
  const activeMissions: DailyMission[] = [];
  const suppressedMissions: DailyMission[] = [];

  for (const m of missions) {
    const ov = overrides[m.missionId];
    const isPartiallyCompleted =
      m.status !== 'completed' &&
      m.progress.target > 1 &&
      m.progress.current > 0 &&
      m.progress.current < m.progress.target;
    const isRecurring =
      Boolean(m.isRecurring) ||
      Boolean(m.tags?.some((t) => /recur|daily|weekly|weekday|weekend/i.test(t)));

    if (!ov) {
      activeMissions.push({
        ...m,
        isPartiallyCompleted,
        isRecurring,
      });
      continue;
    }

    const displayPriority = ov.displayPriority ?? null;
    const nextPriority = displayPriority ?? m.priority;
    const nextRank = displayPriority ? TIER_RANK[displayPriority] : m.priorityRank;
    const nextMinutes =
      typeof ov.estimatedMinutesOverride === 'number' &&
      Number.isFinite(ov.estimatedMinutesOverride) &&
      ov.estimatedMinutesOverride > 0
        ? Math.min(480, Math.round(ov.estimatedMinutesOverride))
        : m.estimatedMinutes;

    const patched: DailyMission = {
      ...m,
      originalPriority: m.originalPriority ?? m.priority,
      priority: nextPriority,
      priorityRank: nextRank,
      userPriorityOverride: displayPriority,
      isPinned: Boolean(ov.pinned),
      estimatedMinutes: nextMinutes,
      estimatedMinutesOverride: ov.estimatedMinutesOverride ?? null,
      skippedForDate: ov.skippedDate ?? null,
      hiddenForDate: ov.hiddenDate ?? null,
      postponedUntilDate: ov.postponedUntilDate ?? null,
      isPartiallyCompleted,
      isRecurring,
    };

    const suppressedToday =
      m.status !== 'completed' &&
      (ov.hiddenDate === todayStr ||
        ov.skippedDate === todayStr ||
        (Boolean(ov.postponedUntilDate) && ov.postponedUntilDate! > todayStr));

    if (suppressedToday) {
      suppressedMissions.push(patched);
    } else {
      activeMissions.push(patched);
    }
  }

  // Pinned incomplete missions float to the top without breaking deterministic ordering
  activeMissions.sort((a, b) => {
    const aDone = a.status === 'completed' ? 1 : 0;
    const bDone = b.status === 'completed' ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;

    const aPin = a.isPinned && a.status !== 'completed' ? 0 : 1;
    const bPin = b.isPinned && b.status !== 'completed' ? 0 : 1;
    if (aPin !== bPin) return aPin - bPin;

    if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;

    const aLocked = a.dependencyStatus === 'locked' ? 1 : 0;
    const bLocked = b.dependencyStatus === 'locked' ? 1 : 0;
    if (aLocked !== bLocked) return aLocked - bLocked;

    const da = a.dueDate || '9999-99-99';
    const db = b.dueDate || '9999-99-99';
    if (da !== db) return da.localeCompare(db);

    if (b.importanceScore !== a.importanceScore) return b.importanceScore - a.importanceScore;
    const titleCmp = a.title.localeCompare(b.title);
    if (titleCmp !== 0) return titleCmp;
    return a.missionId.localeCompare(b.missionId);
  });

  return { activeMissions, suppressedMissions };
}
