import type { FocusSession } from '../../../types/index.ts';
import {
  MISSION_CATEGORY_META,
  MISSION_CATEGORY_ORDER,
  type DailyMission,
} from '../types/mission.types.ts';
import type {
  DailyCyclePhase,
  DailyLifecycleSnapshot,
  LifecycleCategoryPerformance,
  SmartCarryForwardPlan,
} from '../types/addendum.types.ts';
import type { WorkloadBalanceReport } from '../types/scheduling.types.ts';
import { getDateKeyInTimezone } from '../../gamification/systemPopup/systemPopupStore.ts';

function getLocalHour(now: Date, timezone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? NaN);
    if (!Number.isFinite(h)) return 9;
    return h === 24 ? 0 : h;
  } catch {
    return now.getHours();
  }
}

export function resolveDailyCyclePhase(now: Date, timezone: string): {
  phase: DailyCyclePhase;
  localHour: number;
} {
  const localHour = getLocalHour(now, timezone);
  if (localHour >= 4 && localHour < 12) return { phase: 'morning', localHour };
  if (localHour >= 12 && localHour < 18) return { phase: 'midday', localHour };
  return { phase: 'evening', localHour };
}

function sumRealWorkFocusMinutes(
  sessions: readonly FocusSession[] | undefined,
  dateStr: string,
  timezone: string
): { minutes: number | null; count: number | null } {
  if (!sessions) return { minutes: null, count: null };
  let totalSec = 0;
  let count = 0;
  for (const s of sessions) {
    if (!s || s.mode !== 'work' || !s.startedAt) continue;
    const sessionDay = getDateKeyInTimezone(s.startedAt, timezone);
    if (sessionDay !== dateStr) continue;
    const sec =
      typeof s.actualDurationSeconds === 'number' && s.actualDurationSeconds > 0
        ? s.actualDurationSeconds
        : s.completed && typeof s.durationSeconds === 'number' && s.durationSeconds > 0
          ? s.durationSeconds
          : s.completed && typeof s.durationMinutes === 'number' && s.durationMinutes > 0
            ? s.durationMinutes * 60
            : 0;
    if (sec > 0) {
      totalSec += sec;
      count += 1;
    }
  }
  return { minutes: Math.round(totalSec / 60), count };
}

/**
 * Pure Daily Lifecycle Engine computing all three daily operating cycles
 * strictly from verified real data in the user's configured timezone.
 */
export function buildDailyLifecycleSnapshot(params: {
  now: Date;
  dateStr: string;
  timezone: string;
  missions: readonly DailyMission[];
  criticalDirectives: readonly DailyMission[];
  workloadBalance: WorkloadBalanceReport;
  carryForwardPlan: SmartCarryForwardPlan;
  scheduledCount: number;
  notificationsAllowed: boolean;
  focusSessions?: readonly FocusSession[];
  previousMorningOverdueIds?: readonly string[];
}): DailyLifecycleSnapshot {
  const {
    now,
    dateStr,
    timezone,
    missions,
    criticalDirectives,
    workloadBalance,
    carryForwardPlan,
    scheduledCount,
    notificationsAllowed,
    focusSessions,
    previousMorningOverdueIds,
  } = params;

  const { phase, localHour } = resolveDailyCyclePhase(now, timezone);
  const completedMissions = missions.filter((m) => m.status === 'completed');
  const incompleteMissions = missions.filter((m) => m.status !== 'completed');
  const partialMissions = incompleteMissions.filter(
    (m) =>
      m.isPartiallyCompleted ||
      (m.progress.target > 1 && m.progress.current > 0 && m.progress.current < m.progress.target)
  );
  const overdueMissions = incompleteMissions.filter((m) => m.isOverdue);
  const prevOverdueSet = new Set(previousMorningOverdueIds ?? []);
  const newlyOverdueMissions = previousMorningOverdueIds
    ? overdueMissions.filter((m) => !prevOverdueSet.has(m.missionId))
    : overdueMissions;

  const deadlineCount = incompleteMissions.filter((m) => m.isDueToday || m.isOverdue).length;

  // Morning Briefing
  const morningSummary =
    incompleteMissions.length === 0
      ? 'Zero pending missions left to plan today.'
      : workloadBalance.isOverloaded
        ? `${incompleteMissions.length} missions queued (${workloadBalance.overCapacityMinutes}m over capacity). Focus on P0–P1 directives first.`
        : `${incompleteMissions.length} missions fit comfortably within ${workloadBalance.availableFocusMinutes}m available.`;

  // Midday Reassessment
  const suggestedAdjustments: string[] = [];
  if (newlyOverdueMissions.length > 0) {
    suggestedAdjustments.push(
      `Prioritize ${newlyOverdueMissions.length} overdue item(s) before optional maintenance.`
    );
  }
  if (partialMissions.length > 0) {
    suggestedAdjustments.push(
      `Continue ${partialMissions.length} partially completed mission(s) to close open loops.`
    );
  }
  if (workloadBalance.isOverloaded) {
    suggestedAdjustments.push(
      `Consider postponing ${workloadBalance.deferredMissions.length} low-priority item(s) via User Controls (original deadlines remain untouched).`
    );
  }
  if (suggestedAdjustments.length === 0) {
    suggestedAdjustments.push('Pace is on track — no schedule adjustments needed.');
  }

  // Evening Review
  const { minutes: actualFocusMinutes, count: focusSessionsCount } = sumRealWorkFocusMinutes(
    focusSessions,
    dateStr,
    timezone
  );

  const categoryPerformance: LifecycleCategoryPerformance[] = MISSION_CATEGORY_ORDER.map((cat) => {
    const items = missions.filter((m) => m.category === cat);
    const done = items.filter((m) => m.status === 'completed').length;
    const part = items.filter(
      (m) =>
        m.status !== 'completed' &&
        (m.isPartiallyCompleted ||
          (m.progress.target > 1 && m.progress.current > 0 && m.progress.current < m.progress.target))
    ).length;
    const ov = items.filter((m) => m.status !== 'completed' && m.isOverdue).length;
    return {
      category: cat,
      label: MISSION_CATEGORY_META[cat].label,
      total: items.length,
      completed: done,
      partial: part,
      incomplete: items.length - done,
      overdue: ov,
      completionRate: items.length > 0 ? Math.round((done / items.length) * 100) : 0,
    };
  });

  const nextDayPlanningNote =
    carryForwardPlan.incompleteCount === 0
      ? `Clean slate for ${carryForwardPlan.nextDate}.`
      : `${carryForwardPlan.incompleteCount} incomplete item(s) reviewed for ${carryForwardPlan.nextDate} (projected ${carryForwardPlan.tomorrowProjectedMinutes}/${carryForwardPlan.tomorrowCapacityMinutes}m). Zero auto-completions performed.`;

  return {
    currentPhase: phase,
    localHour,
    dateStr,
    timezone,
    morning: {
      phase: 'morning',
      dateStr,
      timezone,
      generatedAt: now.toISOString(),
      totalEligible: missions.length,
      criticalPriorities: [...criticalDirectives],
      scheduledCount,
      deadlineCount,
      estimatedMinutes: workloadBalance.totalEstimatedMinutes,
      availableFocusMinutes: workloadBalance.availableFocusMinutes,
      overCapacityMinutes: workloadBalance.overCapacityMinutes,
      notificationsAllowed,
      summary: morningSummary,
    },
    midday: {
      phase: 'midday',
      dateStr,
      timezone,
      completedCount: completedMissions.length,
      partiallyCompletedCount: partialMissions.length,
      partiallyCompletedMissions: partialMissions,
      remainingCount: incompleteMissions.length,
      remainingMinutes: workloadBalance.remainingEstimatedMinutes,
      newlyOverdueCount: newlyOverdueMissions.length,
      newlyOverdueMissions,
      suggestedAdjustments,
      originalDeadlinesPreserved: true,
    },
    evening: {
      phase: 'evening',
      dateStr,
      timezone,
      completedCount: completedMissions.length,
      completedMissions,
      incompleteCount: incompleteMissions.length,
      incompleteMissions,
      actualFocusMinutes,
      focusSessionsCount,
      categoryPerformance,
      carryForwardPreviewCount: carryForwardPlan.incompleteCount,
      nextDayPlanningNote,
    },
  };
}
