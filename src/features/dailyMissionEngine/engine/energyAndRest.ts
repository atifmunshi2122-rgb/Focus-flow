import type { DailyMission } from '../types/mission.types.ts';
import type {
  DayProfileConfig,
  EnergyAdaptationSummary,
  EnergyLevel,
  RestProtectionSummary,
} from '../types/contextIntelligence.types.ts';

const ENERGY_MULTIPLIER: Record<EnergyLevel, number> = {
  low: 0.65,
  normal: 1.0,
  high: 1.15,
};

/**
 * Pure Energy-Aware & Rest-Protection Calculator.
 *
 * - Energy level is strictly user-selected (never inferred medically).
 * - Never modifies academic goals or deadlines.
 * - Reserves workload buffer & enforces sleep window boundaries.
 * - Prevents overwork warnings & overdue framing on legitimate Rest Days.
 */
export function evaluateEnergyAndRestProtection(params: {
  baseCapacityMinutes: number;
  profile: DayProfileConfig;
  energyLevel: EnergyLevel;
  sleepStartHour: number;
  sleepEndHour: number;
  workloadBufferPercent?: number;
  totalEstimatedMinutes?: number;
}): {
  energy: EnergyAdaptationSummary;
  rest: RestProtectionSummary;
} {
  const {
    baseCapacityMinutes,
    profile,
    energyLevel,
    sleepStartHour,
    sleepEndHour,
    totalEstimatedMinutes = 0,
  } = params;

  const multiplier = ENERGY_MULTIPLIER[energyLevel] ?? 1.0;
  const safeBase = Math.max(30, Math.round(baseCapacityMinutes || profile.availableMinutes));
  const energyAdjusted = Math.max(30, Math.round(safeBase * multiplier));

  const bufferPct = Math.max(
    0,
    Math.min(50, Math.round(params.workloadBufferPercent ?? profile.workloadBufferPercent))
  );
  const bufferMinutesReserved = Math.round((energyAdjusted * bufferPct) / 100);
  const bufferedCapacityMinutes = Math.max(20, energyAdjusted - bufferMinutesReserved);

  const safeSleepStart = Math.max(18, Math.min(23, Math.round(sleepStartHour || 23)));
  const safeSleepEnd = Math.max(4, Math.min(12, Math.round(sleepEndHour || 7)));

  // Clamp scheduling window strictly outside the user's configured sleep window
  const clampedWindowStartHour = Math.max(profile.preferredStudyStartHour, safeSleepEnd);
  const clampedWindowEndHour = Math.min(profile.preferredStudyEndHour, safeSleepStart);
  const finalEndHour = Math.max(clampedWindowStartHour + 1, clampedWindowEndHour);

  const orderingNote =
    energyLevel === 'low'
      ? 'Lighter, shorter items surface first within each priority tier. Goals remain unchanged.'
      : energyLevel === 'high'
        ? 'Sustained deep-work items fit comfortably alongside priority deadlines. Goals remain unchanged.'
        : 'Standard deterministic priority order active.';

  const overworkWarning =
    totalEstimatedMinutes > bufferedCapacityMinutes
      ? profile.isRestProtected
        ? 'Rest Day active — extra tasks can safely wait until tomorrow without penalty.'
        : `Planned workload (${totalEstimatedMinutes}m) exceeds buffered capacity (${bufferedCapacityMinutes}m). Protect your breaks and consider postponing optional items.`
      : null;

  const restProtectionNote = profile.isRestProtected
    ? 'Rest Day protected: missed optional items are not framed as overdue penalties.'
    : `Protected ${bufferPct}% buffer (${bufferMinutesReserved}m) and sleep hours (${safeSleepStart}:00–${safeSleepEnd}:00).`;

  return {
    energy: {
      energyLevel,
      workloadMultiplier: multiplier,
      baseCapacityMinutes: safeBase,
      effectiveCapacityMinutes: energyAdjusted,
      orderingNote,
      goalsUnchanged: true,
      medicalInferenceMade: false,
    },
    rest: {
      isRestDay: profile.isRestProtected,
      sleepStartHour: safeSleepStart,
      sleepEndHour: safeSleepEnd,
      clampedWindowStartHour,
      clampedWindowEndHour: finalEndHour,
      workloadBufferPercent: bufferPct,
      bufferMinutesReserved,
      breakMinutes: profile.breakMinutes,
      bufferedCapacityMinutes,
      overworkWarning,
      restProtectionNote,
    },
  };
}

/**
 * Gently orders shorter tasks first when user selects Low Energy — strictly
 * within the same priority tier so critical P0/P1 items are never buried.
 */
export function sortMissionsForEnergyLevel(
  missions: readonly DailyMission[],
  energyLevel: EnergyLevel
): DailyMission[] {
  if (energyLevel === 'normal') return [...missions];
  return [...missions].sort((a, b) => {
    const aDone = a.status === 'completed' ? 1 : 0;
    const bDone = b.status === 'completed' ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;

    const aPin = a.isPinned && a.status !== 'completed' ? 0 : 1;
    const bPin = b.isPinned && b.status !== 'completed' ? 0 : 1;
    if (aPin !== bPin) return aPin - bPin;

    if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;

    const am = a.estimatedMinutes ?? 25;
    const bm = b.estimatedMinutes ?? 25;
    if (energyLevel === 'low' && am !== bm) return am - bm;
    if (energyLevel === 'high' && am !== bm) return bm - am;
    return 0;
  });
}
