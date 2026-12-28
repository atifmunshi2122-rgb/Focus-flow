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

// ---------------------------------------------------------------------------
// Canonical 13-State Mission Lifecycle Contract
// ---------------------------------------------------------------------------

export type CanonicalMissionState =
  | 'pending'
  | 'eligible'
  | 'assigned'
  | 'active'
  | 'partially_completed'
  | 'completed'
  | 'skipped'
  | 'snoozed'
  | 'paused'
  | 'blocked'
  | 'expired'
  | 'reopened'
  | 'cancelled';

export type CanonicalTransitionActor = 'system' | 'user' | 'source_os';

export interface CanonicalTransitionPolicy {
  allowedTargets: readonly CanonicalMissionState[];
  allowedActors: readonly CanonicalTransitionActor[];
  updatesSourceOs: boolean;
  affectsCursor: boolean;
  canTriggerRewards: boolean;
}

export const CANONICAL_MISSION_TRANSITIONS: Readonly<
  Record<CanonicalMissionState, CanonicalTransitionPolicy>
> = {
  pending: {
    allowedTargets: ['eligible', 'blocked', 'paused', 'snoozed', 'expired', 'cancelled'],
    allowedActors: ['system', 'user', 'source_os'],
    updatesSourceOs: false,
    affectsCursor: false,
    canTriggerRewards: false,
  },
  eligible: {
    allowedTargets: ['assigned', 'blocked', 'paused', 'snoozed', 'skipped', 'expired', 'cancelled'],
    allowedActors: ['system', 'user', 'source_os'],
    updatesSourceOs: false,
    affectsCursor: false,
    canTriggerRewards: false,
  },
  assigned: {
    allowedTargets: ['active', 'completed', 'skipped', 'snoozed', 'paused', 'blocked', 'expired', 'cancelled'],
    allowedActors: ['system', 'user', 'source_os'],
    updatesSourceOs: false,
    affectsCursor: true,
    canTriggerRewards: false,
  },
  active: {
    allowedTargets: ['partially_completed', 'completed', 'skipped', 'snoozed', 'paused', 'blocked', 'expired', 'cancelled'],
    allowedActors: ['system', 'user', 'source_os'],
    updatesSourceOs: true,
    affectsCursor: true,
    canTriggerRewards: true,
  },
  partially_completed: {
    allowedTargets: ['active', 'completed', 'skipped', 'snoozed', 'paused', 'blocked', 'expired', 'cancelled'],
    allowedActors: ['system', 'user', 'source_os'],
    updatesSourceOs: true,
    affectsCursor: true,
    canTriggerRewards: true,
  },
  completed: {
    allowedTargets: ['reopened'],
    allowedActors: ['user', 'source_os'],
    updatesSourceOs: true,
    affectsCursor: false,
    canTriggerRewards: false,
  },
  skipped: {
    allowedTargets: ['eligible', 'pending', 'cancelled'],
    allowedActors: ['system', 'user'],
    updatesSourceOs: false,
    affectsCursor: true,
    canTriggerRewards: false,
  },
  snoozed: {
    allowedTargets: ['eligible', 'pending', 'expired', 'cancelled'],
    allowedActors: ['system', 'user'],
    updatesSourceOs: false,
    affectsCursor: false,
    canTriggerRewards: false,
  },
  paused: {
    allowedTargets: ['eligible', 'pending', 'cancelled'],
    allowedActors: ['system', 'user'],
    updatesSourceOs: false,
    affectsCursor: false,
    canTriggerRewards: false,
  },
  blocked: {
    allowedTargets: ['eligible', 'pending', 'expired', 'cancelled'],
    allowedActors: ['system', 'source_os'],
    updatesSourceOs: false,
    affectsCursor: false,
    canTriggerRewards: false,
  },
  expired: {
    allowedTargets: ['pending', 'cancelled'],
    allowedActors: ['system', 'source_os'],
    updatesSourceOs: false,
    affectsCursor: false,
    canTriggerRewards: false,
  },
  reopened: {
    allowedTargets: ['eligible', 'pending', 'blocked', 'cancelled'],
    allowedActors: ['system', 'user', 'source_os'],
    updatesSourceOs: true,
    affectsCursor: false,
    canTriggerRewards: false,
  },
  cancelled: {
    allowedTargets: ['reopened'],
    allowedActors: ['user', 'source_os'],
    updatesSourceOs: false,
    affectsCursor: false,
    canTriggerRewards: false,
  },
};

export function validateCanonicalMissionTransition(params: {
  from: CanonicalMissionState;
  to: CanonicalMissionState;
  actor: CanonicalTransitionActor;
  sourceConfirmed?: boolean;
}): {
  allowed: boolean;
  reason: string;
  updatesSourceOs: boolean;
  affectsCursor: boolean;
  canTriggerRewards: boolean;
} {
  const { from, to, actor, sourceConfirmed } = params;
  const policy = CANONICAL_MISSION_TRANSITIONS[from];
  if (!policy) {
    return {
      allowed: false,
      reason: `Unknown state: ${from}`,
      updatesSourceOs: false,
      affectsCursor: false,
      canTriggerRewards: false,
    };
  }
  if (!policy.allowedTargets.includes(to)) {
    return {
      allowed: false,
      reason: `Invalid transition ${from} -> ${to}`,
      updatesSourceOs: false,
      affectsCursor: false,
      canTriggerRewards: false,
    };
  }
  if (!policy.allowedActors.includes(actor)) {
    return {
      allowed: false,
      reason: `Actor '${actor}' cannot transition from ${from} to ${to}`,
      updatesSourceOs: false,
      affectsCursor: false,
      canTriggerRewards: false,
    };
  }
  if (to === 'completed' && !sourceConfirmed) {
    return {
      allowed: false,
      reason: 'Completion requires authoritative source confirmation.',
      updatesSourceOs: false,
      affectsCursor: false,
      canTriggerRewards: false,
    };
  }
  if (from === 'completed' && to === 'reopened' && !sourceConfirmed) {
    return {
      allowed: false,
      reason: 'Reopening a completed mission requires source reversal confirmation.',
      updatesSourceOs: false,
      affectsCursor: false,
      canTriggerRewards: false,
    };
  }
  return {
    allowed: true,
    reason: `Valid canonical transition ${from} -> ${to} by ${actor}`,
    updatesSourceOs: to === 'completed' || to === 'partially_completed' || to === 'reopened',
    affectsCursor: to === 'assigned' || (from === 'active' && (to === 'completed' || to === 'skipped' || to === 'cancelled')),
    canTriggerRewards: to === 'completed' && Boolean(sourceConfirmed),
  };
}
