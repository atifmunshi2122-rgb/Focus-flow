import type { StudyRevision } from '../../../types/study.ts';
import type { Task } from '../../../types/index.ts';
import type { DailyMission } from '../types/mission.types.ts';
import type {
  RolloutFlags,
  ShadowDiscrepancyReport,
} from '../types/contextIntelligence.types.ts';

/**
 * Safe default rollout state: strictly READ-ONLY Shadow Preview mode.
 * Nothing is enabled for automated writes/XP in production without explicit opt-in.
 */
export const SAFE_SHADOW_DEFAULTS: Readonly<RolloutFlags> = {
  shadowMode: true,
  missionBoardEnabled: false,
  completionBridgeEnabled: false,
  schedulingAutomationEnabled: false,
  updatedAt: null,
};

export type RolloutAction =
  | 'complete_source'
  | 'award_xp'
  | 'schedule_write'
  | 'reschedule_source';

export function isActionAllowedByRollout(
  flags: RolloutFlags | undefined,
  action: RolloutAction
): { allowed: boolean; reason: string | null } {
  const effective = flags ?? SAFE_SHADOW_DEFAULTS;
  if (effective.shadowMode) {
    return {
      allowed: false,
      reason: 'Shadow preview mode active — read-only (no source writes or XP awarded).',
    };
  }
  if (!effective.missionBoardEnabled) {
    return {
      allowed: false,
      reason: 'Mission Board feature flag is disabled.',
    };
  }
  if ((action === 'complete_source' || action === 'award_xp') && !effective.completionBridgeEnabled) {
    return {
      allowed: false,
      reason: 'Completion bridge feature flag is disabled.',
    };
  }
  if (
    (action === 'schedule_write' || action === 'reschedule_source') &&
    !effective.schedulingAutomationEnabled
  ) {
    return {
      allowed: false,
      reason: 'Scheduling automation feature flag is disabled.',
    };
  }
  return { allowed: true, reason: null };
}

/**
 * Pure Shadow-Mode Discrepancy Comparator.
 * Compares generated missions against existing Task & Study OS workflows to surface
 * missing items, duplicate source keys, or mismatched deadlines — with 0 writes and 0 XP.
 */
export function compareShadowBoardWithSources(params: {
  missions: readonly DailyMission[];
  tasks?: readonly Task[];
  studyRevisions?: readonly StudyRevision[];
  dateStr: string;
  nowIso: string;
}): ShadowDiscrepancyReport {
  const { missions, tasks = [], studyRevisions = [], dateStr, nowIso } = params;

  const taskMissions = missions.filter((m) => m.sourceType === 'task');
  const eligibleTasks = tasks.filter(
    (t) =>
      t &&
      !t.deletedAt &&
      t.status !== 'completed' &&
      Boolean(t.dueDate && t.dueDate <= dateStr)
  );
  const taskMissionById = new Map(taskMissions.map((m) => [m.sourceId, m]));

  const missingSourceTaskIds: string[] = [];
  const mismatchedDeadlines: ShadowDiscrepancyReport['mismatchedDeadlines'] = [];
  for (const t of eligibleTasks) {
    const matched = taskMissionById.get(t.id);
    if (!matched) {
      missingSourceTaskIds.push(t.id);
    } else if (matched.dueDate !== t.dueDate) {
      mismatchedDeadlines.push({
        sourceId: t.id,
        sourceDue: t.dueDate ?? null,
        missionDue: matched.dueDate,
      });
    }
  }

  const dueRevs = studyRevisions.filter(
    (r) =>
      r &&
      !r.deletedAt &&
      r.status !== 'mastered' &&
      Boolean(r.nextRevisionAt && r.nextRevisionAt.slice(0, 10) <= dateStr)
  );
  const boardRevCount = missions.filter((m) => m.sourceType === 'study_revision').length;

  const seenKeys = new Set<string>();
  const duplicateSourceKeys: string[] = [];
  for (const m of missions) {
    const key = `${m.sourceType}:${m.sourceId}:${m.sourceSubId ?? ''}`;
    if (seenKeys.has(key)) duplicateSourceKeys.push(key);
    seenKeys.add(key);
  }

  const aligned =
    missingSourceTaskIds.length === 0 &&
    duplicateSourceKeys.length === 0 &&
    mismatchedDeadlines.length === 0;

  return {
    checkedAt: nowIso,
    dateStr,
    sourceTaskCount: eligibleTasks.length,
    boardTaskMissionCount: taskMissions.length,
    sourceStudyRevisionDueCount: dueRevs.length,
    boardRevisionMissionCount: boardRevCount,
    missingSourceTaskIds,
    duplicateSourceKeys,
    mismatchedDeadlines,
    xpSideEffectsDetected: 0,
    sourceWritesExecuted: 0,
    status: aligned ? 'aligned' : 'discrepancies_found',
  };
}
