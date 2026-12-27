import type { DailyMission } from '../types/mission.types.ts';
import type { CarryForwardAction, CarryForwardItem, SmartCarryForwardPlan } from '../types/addendum.types.ts';

function addDays(dateStr: string, offset: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(Date.UTC(y, m - 1, d + offset, 12, 0, 0)).toISOString().slice(0, 10);
}

function estimateMinutes(m: DailyMission): number {
  if (typeof m.estimatedMinutes === 'number' && Number.isFinite(m.estimatedMinutes) && m.estimatedMinutes > 0) {
    return Math.round(m.estimatedMinutes);
  }
  return m.category === 'habits' || m.category === 'health' || m.category === 'maintenance' ? 15 : 25;
}

const RESCHEDULABLE_SOURCES = new Set<DailyMission['sourceType']>([
  'task',
  'study_plan_task',
  'health_objective',
  'maintenance_objective',
]);

/**
 * Pure Smart Carry-Forward Analyzer.
 *
 * - Detects incomplete missions at end-of-day.
 * - Preserves original sourceIds and original deadlines intact.
 * - Respects recurrence flags so recurring habits/tasks are NEVER duplicated.
 * - Evaluates next day's capacity before suggesting `reschedule_tomorrow` vs `defer_to_open_day`.
 * - NEVER auto-completes incomplete objectives or creates duplicate tasks.
 */
export function buildSmartCarryForwardPlan(params: {
  missions: readonly DailyMission[];
  fromDate: string;
  tomorrowCapacityMinutes: number;
  tomorrowExistingMinutes?: number;
}): SmartCarryForwardPlan {
  const {
    missions,
    fromDate,
    tomorrowCapacityMinutes,
    tomorrowExistingMinutes = 0,
  } = params;

  const nextDate = addDays(fromDate, 1);
  const twoDaysLater = addDays(fromDate, 2);
  const safeCap = Math.max(30, Math.round(tomorrowCapacityMinutes || 240));
  let projectedMinutes = Math.max(0, Math.round(tomorrowExistingMinutes));

  const incomplete = missions.filter((m) => m.status !== 'completed');
  const seenSourceKeys = new Set<string>();
  const items: CarryForwardItem[] = [];

  for (const m of incomplete) {
    // Strictly guard against duplicate carry-forward suggestions for the same source record
    const dedupeKey = `${m.sourceType}:${m.sourceId}:${m.sourceSubId ?? ''}`;
    if (seenSourceKeys.has(dedupeKey)) continue;
    seenSourceKeys.add(dedupeKey);

    const mins = estimateMinutes(m);
    const isRecurring =
      Boolean(m.isRecurring) ||
      m.sourceType === 'habit' ||
      Boolean(m.tags?.some((t) => /recur|daily|weekly|weekday|weekend/i.test(t)));
    const canRescheduleSource = !isRecurring && RESCHEDULABLE_SOURCES.has(m.sourceType);

    let suggestedAction: CarryForwardAction;
    let suggestedDate: string | null;
    let rationale: string;

    if (isRecurring) {
      suggestedAction = 'keep_overdue_recurring';
      suggestedDate = null;
      rationale = 'Recurring schedule repeats automatically — no duplicate carried task created.';
    } else if (!canRescheduleSource) {
      suggestedAction = 'keep_overdue';
      suggestedDate = null;
      rationale = 'Original deadline preserved; continue inside its source module.';
    } else if (projectedMinutes + mins <= safeCap) {
      suggestedAction = 'reschedule_tomorrow';
      suggestedDate = nextDate;
      projectedMinutes += mins;
      rationale = `Fits tomorrow's remaining capacity (${projectedMinutes}/${safeCap}m).`;
    } else {
      suggestedAction = 'defer_to_open_day';
      suggestedDate = twoDaysLater;
      rationale = `Tomorrow is near capacity (${projectedMinutes}/${safeCap}m); suggests spreading to ${twoDaysLater}.`;
    }

    items.push({
      missionId: m.missionId,
      sourceType: m.sourceType,
      sourceId: m.sourceId,
      title: m.title,
      category: m.category,
      originalDueDate: m.dueDate,
      isRecurring,
      estimatedMinutes: mins,
      canRescheduleSource,
      suggestedAction,
      suggestedDate,
      rationale,
    });
  }

  return {
    fromDate,
    nextDate,
    tomorrowCapacityMinutes: safeCap,
    tomorrowProjectedMinutes: projectedMinutes,
    incompleteCount: items.length,
    items,
    autoCompletedCount: 0,
    duplicateTasksCreated: 0,
  };
}
