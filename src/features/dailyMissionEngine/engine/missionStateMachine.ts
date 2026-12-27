/**
 * FocusFlow Life OS — Explicit Mission Lifecycle State Machine
 *
 * Enforces strict valid transitions and prevents deferred/skipped/blocked/failed
 * states from ever being confused with authoritatively completed missions.
 */

import type { DailyMission } from '../types/mission.types.ts';

export type MissionLifecycleState =
  | 'available'
  | 'in_progress'
  | 'partially_completed'
  | 'completed'
  | 'overdue'
  | 'deferred'
  | 'skipped'
  | 'blocked'
  | 'failed';

export const VALID_MISSION_TRANSITIONS: Readonly<
  Record<MissionLifecycleState, readonly MissionLifecycleState[]>
> = {
  available: ['in_progress', 'partially_completed', 'completed', 'overdue', 'deferred', 'skipped', 'blocked', 'failed'],
  in_progress: ['partially_completed', 'completed', 'overdue', 'deferred', 'skipped', 'blocked', 'failed', 'available'],
  partially_completed: ['in_progress', 'completed', 'overdue', 'deferred', 'skipped', 'blocked', 'failed'],
  // Completed is terminal unless an authoritative source reversal explicitly reconciles it.
  completed: [],
  overdue: ['in_progress', 'partially_completed', 'completed', 'deferred', 'skipped', 'blocked', 'failed'],
  deferred: ['available', 'in_progress', 'partially_completed', 'overdue', 'skipped', 'blocked'],
  skipped: ['available', 'in_progress', 'deferred'],
  blocked: ['available', 'overdue', 'deferred', 'skipped'],
  failed: ['available', 'in_progress', 'partially_completed', 'overdue', 'deferred', 'skipped', 'completed'],
};

export interface StateTransitionContext {
  /** True ONLY when the original source module confirmed completion or reversal. */
  sourceConfirmed?: boolean;
  /** True when prerequisite dependency is still incomplete. */
  prerequisiteIncomplete?: boolean;
}

export interface StateTransitionResult {
  allowed: boolean;
  from: MissionLifecycleState;
  to: MissionLifecycleState;
  reason: string;
}

/**
 * Deterministically derives the explicit lifecycle state of a DailyMission.
 * Never maps deferred, skipped, blocked, or failed to `completed`.
 */
export function deriveMissionLifecycleState(
  mission: DailyMission,
  ctx?: {
    todayStr?: string;
    failedMissionIds?: ReadonlySet<string>;
  }
): MissionLifecycleState {
  // Authoritative completion always takes precedence when confirmed by source.
  if (mission.status === 'completed') return 'completed';

  if (ctx?.failedMissionIds?.has(mission.missionId)) return 'failed';

  const todayStr = ctx?.todayStr;
  if (todayStr && mission.skippedForDate === todayStr) return 'skipped';
  if (
    Boolean(mission.deferredReason) ||
    (todayStr && Boolean(mission.postponedUntilDate) && mission.postponedUntilDate! > todayStr)
  ) {
    return 'deferred';
  }
  if (mission.dependencyStatus === 'locked') return 'blocked';

  if (
    mission.isPartiallyCompleted ||
    (mission.progress.target > 1 &&
      mission.progress.current > 0 &&
      mission.progress.current < mission.progress.target)
  ) {
    return 'partially_completed';
  }
  if (mission.status === 'in_progress') return 'in_progress';
  if (mission.isOverdue) return 'overdue';
  return 'available';
}

/**
 * Keeps completed missions from earlier local dates strictly distinguishable from
 * today's completed missions so historical records are never mixed into active KPIs.
 */
export function isHistoricalMission(mission: DailyMission, todayStr: string): boolean {
  if (mission.status !== 'completed') return false;
  if (!mission.completedAt) return false;
  const completedDay = mission.completedAt.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(completedDay) && completedDay < todayStr;
}

export function canTransitionMissionState(
  from: MissionLifecycleState,
  to: MissionLifecycleState,
  ctx: StateTransitionContext = {}
): StateTransitionResult {
  if (from === to) {
    return {
      allowed: false,
      from,
      to,
      reason: `Repeated transition ignored: mission is already "${from}".`,
    };
  }

  // Only authoritative source confirmation may mark a mission completed
  if (to === 'completed' && !ctx.sourceConfirmed) {
    return {
      allowed: false,
      from,
      to,
      reason: `Cannot transition "${from}" -> "completed" without authoritative source confirmation.`,
    };
  }

  // Blocked missions cannot complete while prerequisites are incomplete
  if (to === 'completed' && ctx.prerequisiteIncomplete) {
    return {
      allowed: false,
      from,
      to,
      reason: 'Prerequisite dependency is still incomplete.',
    };
  }

  // Authoritative source module reconciliation overrides terminal or deferred/skipped local states
  if (ctx.sourceConfirmed && (to === 'completed' || (from === 'completed' && to === 'available'))) {
    return {
      allowed: true,
      from,
      to,
      reason:
        to === 'completed'
          ? 'Confirmed by authoritative source module.'
          : 'Reverted to available via authoritative source reconciliation.',
    };
  }

  const allowedTargets = VALID_MISSION_TRANSITIONS[from] ?? [];
  if (!allowedTargets.includes(to)) {
    return {
      allowed: false,
      from,
      to,
      reason: `Invalid transition "${from}" -> "${to}".`,
    };
  }

  return {
    allowed: true,
    from,
    to,
    reason: `Valid transition "${from}" -> "${to}".`,
  };
}
