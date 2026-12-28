/**
 * FocusFlow — Mission Modes & Configurable Rotation Profiles
 *
 * Deterministic weighted cross-OS rotation built on top of the existing
 * Sequential Cross-OS Mission Engine, Exam Mode evaluator, and Policy Versioning.
 * Zero randomness, zero duplicate schedulers, zero guardrail bypasses.
 */

import {
  ROTATION_OS_ORDER,
  type RotationCapacityPolicy,
  type RotationOsId,
  type RotationResolutionResult,
  type RotationSourceDataset,
  type SequentialRotationState,
} from '../types/sequentialRotation.types.ts';
import {
  resolveSequentialRotation,
} from './sequentialRotation.ts';
import { evaluateExamMode } from './examMode.ts';
import { CURRENT_MISSION_POLICY_VERSION } from './missionPolicyVersioning.ts';

export type MissionModeId =
  | 'balanced'
  | 'study_focus'
  | 'exam_preparation'
  | 'recovery'
  | 'high_performance'
  | 'single_os_focus'
  | 'custom';

export interface MissionModeProfile {
  modeId: MissionModeId;
  label: string;
  osWeights: Record<RotationOsId, number>;
  /** Max consecutive selections from one OS before starvation protection yields to other eligible OSes. */
  starvationThreshold: number;
  capacityOverride: RotationCapacityPolicy | null;
  focusedOs?: RotationOsId;
  policyVersion: string;
}

export const DEFAULT_MISSION_MODE_PROFILES: Readonly<
  Record<Exclude<MissionModeId, 'custom' | 'single_os_focus'>, MissionModeProfile>
> = {
  balanced: {
    modeId: 'balanced',
    label: 'Balanced',
    osWeights: { study: 1, habit: 1, health: 1 },
    starvationThreshold: 2,
    capacityOverride: null,
    policyVersion: CURRENT_MISSION_POLICY_VERSION,
  },
  study_focus: {
    modeId: 'study_focus',
    label: 'Study Focus',
    osWeights: { study: 3, habit: 1, health: 1 },
    starvationThreshold: 3,
    capacityOverride: null,
    policyVersion: CURRENT_MISSION_POLICY_VERSION,
  },
  exam_preparation: {
    modeId: 'exam_preparation',
    label: 'Exam Preparation',
    osWeights: { study: 3, habit: 1, health: 1 },
    starvationThreshold: 3,
    capacityOverride: null,
    policyVersion: CURRENT_MISSION_POLICY_VERSION,
  },
  recovery: {
    modeId: 'recovery',
    label: 'Recovery',
    osWeights: { study: 1, habit: 1, health: 2 },
    starvationThreshold: 2,
    capacityOverride: { maxDailyMissions: 3, maxDailyMinutes: 90 },
    policyVersion: CURRENT_MISSION_POLICY_VERSION,
  },
  high_performance: {
    modeId: 'high_performance',
    label: 'High Performance',
    osWeights: { study: 2, habit: 1, health: 1 },
    starvationThreshold: 3,
    // Always uses user-configured workload limits; never unlimited.
    capacityOverride: null,
    policyVersion: CURRENT_MISSION_POLICY_VERSION,
  },
};

export function createMissionModeProfile(params: {
  modeId: MissionModeId;
  focusedOs?: RotationOsId;
  customWeights?: Partial<Record<RotationOsId, number>>;
  customCapacity?: RotationCapacityPolicy | null;
  starvationThreshold?: number;
}): MissionModeProfile {
  if (params.modeId === 'single_os_focus') {
    const focus = params.focusedOs ?? 'study';
    return {
      modeId: 'single_os_focus',
      label: `Single OS Focus (${focus.toUpperCase()})`,
      osWeights: {
        study: focus === 'study' ? 4 : 1,
        habit: focus === 'habit' ? 4 : 1,
        health: focus === 'health' ? 4 : 1,
      },
      starvationThreshold: Math.max(1, Math.min(6, params.starvationThreshold ?? 4)),
      capacityOverride: params.customCapacity ?? null,
      focusedOs: focus,
      policyVersion: CURRENT_MISSION_POLICY_VERSION,
    };
  }
  if (params.modeId === 'custom') {
    return {
      modeId: 'custom',
      label: 'Custom Profile',
      osWeights: {
        study: Math.max(0, Math.min(10, Math.round(params.customWeights?.study ?? 1))),
        habit: Math.max(0, Math.min(10, Math.round(params.customWeights?.habit ?? 1))),
        health: Math.max(0, Math.min(10, Math.round(params.customWeights?.health ?? 1))),
      },
      starvationThreshold: Math.max(1, Math.min(8, params.starvationThreshold ?? 3)),
      capacityOverride: params.customCapacity ?? null,
      policyVersion: CURRENT_MISSION_POLICY_VERSION,
    };
  }
  return DEFAULT_MISSION_MODE_PROFILES[params.modeId];
}

export function validateMissionModeProfile(profile: MissionModeProfile): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  const totalWeight =
    (profile.osWeights.study ?? 0) +
    (profile.osWeights.habit ?? 0) +
    (profile.osWeights.health ?? 0);
  if (totalWeight <= 0) {
    errors.push('At least one OS weight must be > 0.');
  }
  if (profile.capacityOverride) {
    if (
      typeof profile.capacityOverride.maxDailyMissions === 'number' &&
      profile.capacityOverride.maxDailyMissions <= 0
    ) {
      errors.push('maxDailyMissions must be > 0.');
    }
    if (
      typeof profile.capacityOverride.maxDailyMinutes === 'number' &&
      profile.capacityOverride.maxDailyMinutes < 5
    ) {
      errors.push('maxDailyMinutes must be >= 5.');
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Deterministic Smooth Weighted Round-Robin cycle generator (zero randomness).
 */
export function buildDeterministicWeightedOsSequence(
  weights: Readonly<Record<RotationOsId, number>>
): RotationOsId[] {
  const clean: Record<RotationOsId, number> = {
    study: Math.max(0, Math.min(10, Math.round(weights.study ?? 0))),
    habit: Math.max(0, Math.min(10, Math.round(weights.habit ?? 0))),
    health: Math.max(0, Math.min(10, Math.round(weights.health ?? 0))),
  };
  const total = clean.study + clean.habit + clean.health;
  if (total <= 0) return [...ROTATION_OS_ORDER];

  const current: Record<RotationOsId, number> = { study: 0, habit: 0, health: 0 };
  const sequence: RotationOsId[] = [];
  for (let step = 0; step < total; step++) {
    let bestOs: RotationOsId = 'study';
    let bestVal = -Infinity;
    for (const os of ROTATION_OS_ORDER) {
      if (clean[os] <= 0) continue;
      current[os] += clean[os];
      if (current[os] > bestVal) {
        bestVal = current[os];
        bestOs = os;
      }
    }
    current[bestOs] -= total;
    sequence.push(bestOs);
  }
  return sequence;
}

/**
 * Resolves the next mission under a MissionModeProfile while preserving
 * all guardrails (completion checks, prerequisites, workload limits, no duplicates).
 */
export function resolveMissionWithMode(params: {
  currentState: SequentialRotationState | null | undefined;
  sources: RotationSourceDataset;
  profile: MissionModeProfile;
  cycleStep?: number;
  consecutiveSameOsCount?: number;
  requestId?: string | null;
}): {
  resolution: RotationResolutionResult;
  effectiveMode: MissionModeId;
  policyVersion: string;
  selectedCycleOs: RotationOsId;
  starvationProtected: boolean;
  examModeActive: boolean;
} {
  const { profile, sources } = params;
  const validation = validateMissionModeProfile(profile);
  if (!validation.valid) {
    throw new Error(`Invalid mission mode profile: ${validation.errors.join('; ')}`);
  }

  // Merge workload limits conservatively: never exceed user-configured limits.
  let mergedCapacity = sources.capacityPolicy;
  if (profile.capacityOverride) {
    mergedCapacity = {
      maxDailyMissions:
        typeof sources.capacityPolicy?.maxDailyMissions === 'number' &&
        typeof profile.capacityOverride.maxDailyMissions === 'number'
          ? Math.min(
              sources.capacityPolicy.maxDailyMissions,
              profile.capacityOverride.maxDailyMissions
            )
          : (profile.capacityOverride.maxDailyMissions ??
              sources.capacityPolicy?.maxDailyMissions),
      maxDailyMinutes:
        typeof sources.capacityPolicy?.maxDailyMinutes === 'number' &&
        typeof profile.capacityOverride.maxDailyMinutes === 'number'
          ? Math.min(
              sources.capacityPolicy.maxDailyMinutes,
              profile.capacityOverride.maxDailyMinutes
            )
          : (profile.capacityOverride.maxDailyMinutes ??
              sources.capacityPolicy?.maxDailyMinutes),
    };
  }

  const examReport =
    profile.modeId === 'exam_preparation'
      ? evaluateExamMode({
          exams: sources.studyExams,
          subjects: sources.studySubjects,
          topics: sources.studyTopics,
          revisions: sources.studyRevisions,
          todayStr: sources.todayStr,
        })
      : null;

  const weightedSeq = buildDeterministicWeightedOsSequence(profile.osWeights);
  const step = Math.max(0, Math.floor(params.cycleStep ?? 0));
  let targetOs = weightedSeq[step % weightedSeq.length] ?? 'study';
  let starvationProtected = false;

  // Starvation protection: if one OS hit threshold, rotate to the next OS in round-robin
  if (
    typeof params.consecutiveSameOsCount === 'number' &&
    params.consecutiveSameOsCount >= profile.starvationThreshold
  ) {
    const idx = ROTATION_OS_ORDER.indexOf(targetOs);
    targetOs = ROTATION_OS_ORDER[(idx + 1) % ROTATION_OS_ORDER.length];
    starvationProtected = true;
  }

  const effectiveSources: RotationSourceDataset = {
    ...sources,
    capacityPolicy: mergedCapacity,
    availability:
      profile.modeId === 'recovery'
        ? { ...sources.availability, isRestDay: sources.availability?.isRestDay ?? false }
        : sources.availability,
  };

  // Only steer `nextOsIndex` when no active mission is locked!
  const steeredState =
    params.currentState && !params.currentState.activePointer
      ? {
          ...params.currentState,
          nextOsIndex: ROTATION_OS_ORDER.indexOf(targetOs),
        }
      : params.currentState;

  const resolution = resolveSequentialRotation({
    currentState: steeredState,
    sources: effectiveSources,
    requestId: params.requestId,
  });

  return {
    resolution,
    effectiveMode: profile.modeId,
    policyVersion: profile.policyVersion,
    selectedCycleOs: targetOs,
    starvationProtected,
    examModeActive: Boolean(examReport?.active),
  };
}

/**
 * 4. Safe Mode Switching:
 * Never replaces an active mission; preserves history, occurrences, and sequence cursors.
 */
export function switchMissionModeSafely(params: {
  state: SequentialRotationState;
  fromMode: MissionModeId;
  toProfile: MissionModeProfile;
  nowIso?: string;
}): {
  ok: boolean;
  activeMissionPreserved: boolean;
  appliesTo: 'future_unassigned_missions';
  effectiveMode: MissionModeId;
  policyVersion: string;
  state: SequentialRotationState;
  errors: string[];
} {
  const validation = validateMissionModeProfile(params.toProfile);
  if (!validation.valid) {
    return {
      ok: false,
      activeMissionPreserved: Boolean(params.state.activePointer),
      appliesTo: 'future_unassigned_missions',
      effectiveMode: params.fromMode,
      policyVersion: params.toProfile.policyVersion,
      state: params.state,
      errors: validation.errors,
    };
  }

  const nowIso = params.nowIso || new Date().toISOString();
  const nextState: SequentialRotationState = {
    ...params.state,
    lifecycleAuditLog: [
      ...(params.state.lifecycleAuditLog ?? []),
      {
        eventId: `mode:${params.fromMode}:${params.toProfile.modeId}:${nowIso}`,
        eventType: 'reschedule' as const,
        cursorBefore: params.state.nextOsIndex,
        cursorAfter: params.state.nextOsIndex,
        timestamp: nowIso,
        note: `Mode switched safely ${params.fromMode} -> ${params.toProfile.modeId} (policy ${params.toProfile.policyVersion}); active mission & history preserved.`,
      },
    ].slice(-60),
    version: params.state.version + 1,
    updatedAt: nowIso,
  };

  return {
    ok: true,
    activeMissionPreserved: Boolean(params.state.activePointer),
    appliesTo: 'future_unassigned_missions',
    effectiveMode: params.toProfile.modeId,
    policyVersion: params.toProfile.policyVersion,
    state: nextState,
    errors: [],
  };
}
