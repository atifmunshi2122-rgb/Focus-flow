import type { TimeBlock } from '../../../types/index.ts';
import type { MissionSourceSnapshot } from '../types/missionSource.types.ts';
import type {
  DailyMissionBoardSnapshot,
  DailyMissionScheduleConfig,
} from '../types/mission.types.ts';
import type {
  DailySchedulePlan,
  LifeOSPreferences,
  MissedMissionRecoveryItem,
  SectorProgressSummary,
  WorkloadBalanceReport,
} from '../types/scheduling.types.ts';
import { collectAllDailyMissions } from './missionCollector.ts';
import { deduplicateMissions } from './missionDeduplicator.ts';
import { resolveMissionDependencies } from './dependencyResolver.ts';
import { prioritizeAndSortMissions } from './missionPriority.ts';
import { classifyCriticalDirectives, computeSectorProgressSummaries } from './missionClassifier.ts';
import { applyDailyWorkloadLimit, scheduleMissionsIntoTimeBlocks } from './missionScheduler.ts';
import { computeDailyProgressSummary } from './missionProgress.ts';
import { balanceDailyWorkload } from './workloadBalancer.ts';
import { buildMissedMissionRecoveryPlan } from './missionRecovery.ts';

export interface LifeOSMissionBoardSnapshot extends DailyMissionBoardSnapshot {
  sectorProgress: SectorProgressSummary[];
  workloadBalance: WorkloadBalanceReport;
  schedulePlan: DailySchedulePlan;
  recoveryItems: MissedMissionRecoveryItem[];
}

export interface GenerateBoardOptions {
  config?: Partial<DailyMissionScheduleConfig>;
  preferences?: Partial<LifeOSPreferences>;
  existingTimeBlocks?: readonly TimeBlock[];
  tomorrowScheduledMinutes?: number;
}

/**
 * Pure end-to-end Life OS Daily Mission Engine generator:
 * Collect -> Category Gate -> Deduplicate -> Resolve Dependencies ->
 * Prioritize (P0–P7) -> Balance Workload -> Smart Time-Block Schedule ->
 * Missed-Mission Recovery Plan -> Compute Sector & Category Progress.
 */
export function generateDailyMissionBoard(
  snapshot: MissionSourceSnapshot,
  configOrOpts?: Partial<DailyMissionScheduleConfig> | GenerateBoardOptions
): LifeOSMissionBoardSnapshot {
  const isOpts = Boolean(
    configOrOpts &&
      ('preferences' in configOrOpts ||
        'existingTimeBlocks' in configOrOpts ||
        'config' in configOrOpts)
  );
  const opts: GenerateBoardOptions = isOpts
    ? (configOrOpts as GenerateBoardOptions)
    : { config: configOrOpts as Partial<DailyMissionScheduleConfig> | undefined };

  const prefs = opts.preferences ?? {};
  const mergedConfig: Partial<DailyMissionScheduleConfig> = {
    dailyWorkloadLimit: prefs.dailyWorkloadLimit ?? opts.config?.dailyWorkloadLimit,
    includeUnscheduledHighPriorityTopics: opts.config?.includeUnscheduledHighPriorityTopics,
  };

  const collected = collectAllDailyMissions(snapshot, mergedConfig).filter((m) => {
    if (!prefs.enabledCategories) return true;
    return prefs.enabledCategories[m.category] !== false;
  });

  const { unique, duplicatesRemoved } = deduplicateMissions(collected);
  const withDeps = resolveMissionDependencies(unique, prefs.customDependencies);
  const sorted = prioritizeAndSortMissions(withDeps, prefs.categoryPriorityBoost);
  const { focused, overflow, completed, resolvedConfig } = applyDailyWorkloadLimit(sorted, mergedConfig);

  const existingCalMinutes = (opts.existingTimeBlocks ?? [])
    .filter((b) => b && !b.deletedAt && b.date === snapshot.todayStr && b.endMinute > b.startMinute)
    .reduce((sum, b) => sum + (b.endMinute - b.startMinute), 0);

  const workloadBalance = balanceDailyWorkload({
    sortedMissions: sorted,
    todayStr: snapshot.todayStr,
    capacityMinutes: prefs.dailyCapacityMinutes ?? 240,
    existingCalendarMinutes: existingCalMinutes,
    dailyWorkloadLimit: resolvedConfig.dailyWorkloadLimit,
  });

  const schedulePlan = scheduleMissionsIntoTimeBlocks({
    missions: workloadBalance.committedMissions,
    existingBlocks: opts.existingTimeBlocks,
    dateStr: snapshot.todayStr,
    preferredStartHour: prefs.preferredStudyStartHour ?? 8,
    preferredEndHour: prefs.preferredStudyEndHour ?? 22,
    breakMinutes: prefs.breakMinutes ?? 10,
  });

  // Stamp non-destructive suggested time range on matching missions
  const placedMap = new Map(schedulePlan.scheduledBlocks.map((b) => [b.missionId, b]));
  const deferredMap = new Map(workloadBalance.deferredMissions.map((d) => [d.mission.missionId, d.reason]));
  const enrichedSorted = sorted.map((m) => {
    const slot = placedMap.get(m.missionId);
    const defReason = deferredMap.get(m.missionId) ?? null;
    if (!slot && !defReason) return m;
    return {
      ...m,
      scheduledStartMinute: slot ? slot.startMinute : m.scheduledStartMinute ?? null,
      scheduledEndMinute: slot ? slot.endMinute : m.scheduledEndMinute ?? null,
      deferredReason: defReason,
    };
  });

  const recoveryItems = buildMissedMissionRecoveryPlan({
    missions: enrichedSorted,
    todayStr: snapshot.todayStr,
    capacityMinutes: prefs.dailyCapacityMinutes ?? 240,
    tomorrowScheduledMinutes: opts.tomorrowScheduledMinutes ?? 0,
  });

  const criticalDirectives = classifyCriticalDirectives(
    enrichedSorted,
    prefs.missionDisplayLimit ?? 3
  );
  const progress = computeDailyProgressSummary({
    missions: enrichedSorted,
    dateStr: snapshot.todayStr,
    timezone: snapshot.timezone,
  });
  const sectorProgress = computeSectorProgressSummaries(enrichedSorted);

  return {
    userId: snapshot.userId,
    dateStr: snapshot.todayStr,
    timezone: snapshot.timezone,
    generatedAt: snapshot.nowIso,
    missions: enrichedSorted,
    criticalDirectives,
    focusedMissions: focused,
    overflowMissions: overflow,
    completedMissions: completed,
    progress,
    duplicatesRemoved,
    config: resolvedConfig,
    sectorProgress,
    workloadBalance,
    schedulePlan,
    recoveryItems,
  };
}

/**
 * Concise, calm System Voice narration summarizing real top directives (never reads the whole board).
 */
export function buildEngineVoiceSummary(board: DailyMissionBoardSnapshot): string {
  const top = board.criticalDirectives;
  if (top.length === 0) {
    return 'System notification. All eligible daily missions are complete. Ready for a focus session whenever you choose.';
  }

  const parts: string[] = [
    'System notification.',
    `You have ${board.progress.remaining} ${board.progress.remaining === 1 ? 'objective' : 'objectives'} today.`,
  ];

  if (board.progress.overdue > 0) {
    parts.push(`${board.progress.overdue} ${board.progress.overdue === 1 ? 'item is' : 'items are'} overdue.`);
  }

  top.forEach((m) => {
    const cleanTitle = m.title.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (m.isOverdue) parts.push(`${cleanTitle} is overdue.`);
    else parts.push(`${cleanTitle} is pending.`);
  });

  return parts.join(' ');
}
