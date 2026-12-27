import type { DailyMission } from '../types/mission.types.ts';
import type {
  MissedMissionRecoveryItem,
  RecoverySuggestionAction,
} from '../types/scheduling.types.ts';

function daysBetweenDateKeys(earlier: string, later: string): number {
  const a = Date.parse(`${earlier}T12:00:00Z`);
  const b = Date.parse(`${later}T12:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

function addDays(dateStr: string, offset: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(Date.UTC(y, m - 1, d + offset, 12, 0, 0)).toISOString().slice(0, 10);
}

/**
 * Missed-Mission Recovery Analyzer (Pure, Non-Destructive).
 *
 * - Keeps original source records and original due dates completely intact.
 * - Never auto-completes missed missions or duplicates overdue tasks.
 * - Inspects tomorrow's existing scheduled workload to recommend realistic recovery:
 *   * `reschedule_tomorrow` when tomorrow has comfortable headroom.
 *   * `postpone_two_days` when tomorrow is near/over capacity.
 *   * `leave_overdue` for recurring items or non-reschedulable sources so user keeps full control.
 */
export function buildMissedMissionRecoveryPlan(params: {
  missions: readonly DailyMission[];
  todayStr: string;
  capacityMinutes: number;
  tomorrowScheduledMinutes?: number;
}): MissedMissionRecoveryItem[] {
  const { missions, todayStr, capacityMinutes, tomorrowScheduledMinutes = 0 } = params;
  const safeCap = Math.max(30, capacityMinutes || 240);
  const tomorrowKey = addDays(todayStr, 1);
  const twoDaysKey = addDays(todayStr, 2);

  let projectedTomorrowLoad = Math.max(0, tomorrowScheduledMinutes);

  return missions
    .filter((m) => m.status !== 'completed' && m.isOverdue)
    .map((mission) => {
      const est = mission.estimatedMinutes && mission.estimatedMinutes > 0 ? mission.estimatedMinutes : 25;
      const isRecurring = Boolean(
        mission.tags?.some((t) => t.startsWith('recurring:')) ||
          mission.sourceType === 'habit'
      );
      const canRescheduleSource =
        !isRecurring &&
        (mission.sourceType === 'task' ||
          mission.sourceType === 'study_plan_task' ||
          mission.sourceType === 'health_objective' ||
          mission.sourceType === 'maintenance_objective');

      const daysOverdue = mission.dueDate ? daysBetweenDateKeys(mission.dueDate, todayStr) : 1;

      let suggestedAction: RecoverySuggestionAction;
      let suggestedDate: string | null;
      let rationale: string;

      if (!canRescheduleSource) {
        suggestedAction = 'leave_overdue';
        suggestedDate = null;
        rationale = isRecurring
          ? 'Recurring schedule preserved — complete in its original cadence rather than cloning.'
          : 'Complete or adjust directly inside the source module to keep spaced-repetition/goal logic intact.';
      } else if (projectedTomorrowLoad + est <= safeCap) {
        suggestedAction = 'reschedule_tomorrow';
        suggestedDate = tomorrowKey;
        projectedTomorrowLoad += est;
        rationale = `Tomorrow has capacity (${projectedTomorrowLoad}/${safeCap}m projected). Reschedule keeps source record unique.`;
      } else {
        suggestedAction = 'postpone_two_days';
        suggestedDate = twoDaysKey;
        rationale = `Tomorrow is near capacity (${projectedTomorrowLoad}/${safeCap}m). Consider spacing to ${twoDaysKey}.`;
      }

      return {
        missionId: mission.missionId,
        sourceType: mission.sourceType,
        sourceId: mission.sourceId,
        title: mission.title,
        category: mission.category,
        originalDueDate: mission.dueDate,
        daysOverdue,
        isRecurring,
        canRescheduleSource,
        tomorrowEstimatedLoadMinutes: projectedTomorrowLoad,
        suggestedAction,
        suggestedDate,
        rationale,
      };
    });
}
