/**
 * FocusFlow Life OS — Data Integrity Guardian
 *
 * Validates authentication ownership, source existence, eligibility, completion
 * status, action validity, and duplicate completion/reward keys BEFORE any
 * authoritative write executes. On failure, keeps the mission incomplete,
 * records actionable diagnostics, and reconciles before safe retry.
 */

import type { DailyMission } from '../types/mission.types.ts';
import type { RolloutFlags } from '../types/contextIntelligence.types.ts';
import { isActionAllowedByRollout } from './rolloutControl.ts';
import {
  reconcileMissionWithAuthoritativeSource,
  type AuthoritativeSourceRecord,
  type SourceConflictResolution,
} from './sourceConflictResolver.ts';

export type IntegrityCheckCode =
  | 'ok'
  | 'rollout_blocked'
  | 'ownership_mismatch'
  | 'unauthenticated'
  | 'source_missing_or_deleted'
  | 'already_completed_in_source'
  | 'source_rescheduled'
  | 'action_not_supported'
  | 'prerequisite_blocked'
  | 'duplicate_completion_event'
  | 'duplicate_reward_callback';

export interface IntegrityVerificationResult {
  ok: boolean;
  action: 'proceed' | 'reconcile_completed' | 'remove_deleted' | 'block';
  code: IntegrityCheckCode;
  message: string;
  resolution?: SourceConflictResolution;
}

export function buildCanonicalCompletionEventKey(mission: DailyMission, uid: string): string {
  return `${uid}|${mission.sourceType}|${mission.sourceId}|${mission.completionAction.kind}|${mission.completionAction.dateStr ?? ''}|${mission.completionAction.stage ?? ''}`;
}

export function buildCanonicalRewardKey(mission: DailyMission, uid: string): string {
  return `xp|${uid}|${mission.sourceType}|${mission.sourceId}|${mission.completionAction.dateStr ?? ''}|${mission.completionAction.stage ?? ''}`;
}

export function verifyMissionIntegrityBeforeCompletion(params: {
  mission: DailyMission;
  authenticatedUid: string | null | undefined;
  freshSource: AuthoritativeSourceRecord;
  rolloutFlags?: RolloutFlags;
  processedCompletionKeys: ReadonlySet<string>;
  processedRewardKeys?: ReadonlySet<string>;
}): IntegrityVerificationResult {
  const {
    mission,
    authenticatedUid,
    freshSource,
    rolloutFlags,
    processedCompletionKeys,
    processedRewardKeys,
  } = params;

  // 1. Authenticated user identity check
  const uid = typeof authenticatedUid === 'string' ? authenticatedUid.trim() : '';
  if (!uid) {
    return {
      ok: false,
      action: 'block',
      code: 'unauthenticated',
      message: 'Sign in required before modifying mission state.',
    };
  }

  // 2. Ownership isolation (both derived mission & source record)
  if (mission.userId && mission.userId !== uid) {
    return {
      ok: false,
      action: 'block',
      code: 'ownership_mismatch',
      message: 'Mission ownership mismatch — action blocked.',
    };
  }
  const sourceOwner =
    freshSource.record && 'userId' in freshSource.record
      ? (freshSource.record as { userId?: string }).userId
      : undefined;
  if (sourceOwner && sourceOwner !== uid) {
    return {
      ok: false,
      action: 'block',
      code: 'ownership_mismatch',
      message: 'Source record belongs to a different user — action blocked.',
    };
  }

  // 3. Rollout flag gate (Shadow Mode stays strictly read-only)
  const gate = isActionAllowedByRollout(rolloutFlags, 'complete_source');
  if (!gate.allowed) {
    return {
      ok: false,
      action: 'block',
      code: 'rollout_blocked',
      message: gate.reason || 'Completion bridge disabled by rollout flag.',
    };
  }

  // 4. Prerequisite / eligibility check
  if (mission.dependencyStatus === 'locked') {
    return {
      ok: false,
      action: 'block',
      code: 'prerequisite_blocked',
      message: mission.blockedReason || 'Complete prerequisite mission before this objective.',
    };
  }

  // 5. Action validity check
  if (!mission.completionAction.canQuickComplete || mission.completionAction.kind === 'open_source') {
    return {
      ok: false,
      action: 'block',
      code: 'action_not_supported',
      message: 'Open the original module to complete this objective.',
    };
  }
  if (
    mission.completionAction.kind === 'complete_study_topic_stage' &&
    !mission.completionAction.stage
  ) {
    return {
      ok: false,
      action: 'block',
      code: 'action_not_supported',
      message: 'Missing required study stage target.',
    };
  }
  if (
    (mission.completionAction.kind === 'toggle_habit' ||
      mission.completionAction.kind === 'complete_user_objective') &&
    !mission.completionAction.dateStr
  ) {
    return {
      ok: false,
      action: 'block',
      code: 'action_not_supported',
      message: 'Missing target date for recurring completion.',
    };
  }

  // 6. Reconcile live source existence & status BEFORE writing
  const resolution = reconcileMissionWithAuthoritativeSource(mission, freshSource);
  if (resolution.outcome === 'removed_deleted_source') {
    return {
      ok: false,
      action: 'remove_deleted',
      code: 'source_missing_or_deleted',
      message: resolution.resolutionNote,
      resolution,
    };
  }
  if (resolution.outcome === 'resolved_to_completed' || mission.status === 'completed') {
    return {
      ok: false,
      action: 'reconcile_completed',
      code: 'already_completed_in_source',
      message: resolution.resolutionNote,
      resolution,
    };
  }

  // 7. Duplicate completion event & duplicate reward callback guards
  const eventKey = buildCanonicalCompletionEventKey(mission, uid);
  if (processedCompletionKeys.has(eventKey)) {
    return {
      ok: false,
      action: 'block',
      code: 'duplicate_completion_event',
      message: 'Completion event already processed — duplicate write blocked.',
    };
  }
  const rewardKey = buildCanonicalRewardKey(mission, uid);
  if (processedRewardKeys?.has(rewardKey)) {
    return {
      ok: false,
      action: 'block',
      code: 'duplicate_reward_callback',
      message: 'Reward callback already granted for this source action.',
    };
  }

  return {
    ok: true,
    action: 'proceed',
    code: 'ok',
    message: 'Integrity checks passed.',
    resolution,
  };
}
