/**
 * FocusFlow — Mission Policy Versioning & Configuration Integrity
 *
 * Versioned scheduling policies, assignment-time configuration snapshots,
 * strict configuration validation, safe policy updates/migration/rollback,
 * and read-only historical decision replay.
 */

import {
  ROTATION_OS_ORDER,
  type ExcludedCandidateAudit,
  type RotationBacklogPolicy,
  type RotationCapacityPolicy,
  type RotationDiagnosticCandidateRef,
  type RotationOsId,
  type RotationOsParticipationEntry,
  type RotationSourceDataset,
  type SequentialRotationState,
} from '../types/sequentialRotation.types.ts';
import {
  detectDependencyCycles,
  previewSequentialRotation,
} from './sequentialRotation.ts';

export const CURRENT_MISSION_POLICY_VERSION = '2.0.0' as const;

export interface MissionPolicyDefinition {
  version: string;
  releasedAt: string;
  description: string;
  supportsGoalPrioritization: boolean;
  supportsSubjectDistribution: boolean;
  strictSameSubjectSequence: boolean;
}

export const MISSION_POLICY_REGISTRY: Readonly<Record<string, MissionPolicyDefinition>> = {
  '1.0.0': {
    version: '1.0.0',
    releasedAt: '2026-12-01',
    description: 'Deterministic Study -> Habit -> Health sequential round-robin',
    supportsGoalPrioritization: false,
    supportsSubjectDistribution: false,
    strictSameSubjectSequence: true,
  },
  '1.1.0': {
    version: '1.1.0',
    releasedAt: '2026-12-15',
    description: 'Sequential round-robin with backlog isolation & queue-integrity controls',
    supportsGoalPrioritization: false,
    supportsSubjectDistribution: false,
    strictSameSubjectSequence: true,
  },
  '2.0.0': {
    version: '2.0.0',
    releasedAt: '2026-12-28',
    description: 'Goal-aware prioritization, distribution, execution protection & rule precedence',
    supportsGoalPrioritization: true,
    supportsSubjectDistribution: true,
    strictSameSubjectSequence: true,
  },
};

export interface MissionConfigurationSnapshot {
  snapshotId: string;
  capturedAt: string;
  policyVersion: string;
  ownerUserId: string;
  osParticipation: Record<RotationOsId, RotationOsParticipationEntry>;
  rotationStrategy: 'round_robin_study_habit_health';
  priorityPolicy: {
    backlogMode: RotationBacklogPolicy['mode'] | 'default';
    difficultyPreference: RotationSourceDataset['difficultyPreference'] | null;
    maxConsecutiveSameSubject: number | null;
    maxConsecutiveSameCategory: number | null;
  };
  workloadLimits: RotationCapacityPolicy | null;
  recurrenceContext: {
    timezone: string;
    todayStr: string;
  };
  orderingRules: {
    strictSequenceEnforcement: boolean;
    prerequisiteEdgeCount: number;
  };
}

export interface PolicyValidationInput {
  policyVersion: string;
  osOrder?: readonly RotationOsId[];
  nextOsIndex?: number;
  registeredAdapterIds?: readonly string[];
  osParticipation?: Readonly<Record<RotationOsId, RotationOsParticipationEntry>>;
  capacityPolicy?: RotationCapacityPolicy | null;
  timezone?: string;
  todayStr?: string;
  maxConsecutiveSameSubject?: number;
  maxConsecutiveSameCategory?: number;
  prerequisiteSourceKeys?: Readonly<Record<string, readonly string[]>>;
  conflictingManualPriorities?: ReadonlyArray<{ sourceKey: string; priorities: string[] }>;
}

export interface PolicyValidationResult {
  valid: boolean;
  errors: string[];
}

export interface HistoricalAssignmentRecord {
  assignmentCanonicalKey: string;
  sourceTaskId: string;
  occurrenceKey: string;
  policyVersion: string;
  configurationSnapshot: MissionConfigurationSnapshot;
  cursorBefore: number;
  cursorAfter: number;
  sourceVersionsUsed: Record<RotationOsId, number>;
  eligibleCandidates: RotationDiagnosticCandidateRef[];
  excludedCandidates: ExcludedCandidateAudit[];
  finalDecision: string;
}

export interface HistoricalReplayReport {
  readOnly: true;
  policyVersion: string;
  policyDefinition: MissionPolicyDefinition | null;
  configurationSnapshot: MissionConfigurationSnapshot;
  cursorBefore: number;
  cursorAfter: number;
  eligibleCandidates: RotationDiagnosticCandidateRef[];
  excludedCandidates: ExcludedCandidateAudit[];
  finalDecision: string;
  replayedPreviewDecision: string | null;
  mutatedState: false;
  triggeredRewards: false;
}

/**
 * 2. Configuration Snapshot (zero sensitive task descriptions).
 */
export function buildMissionConfigurationSnapshot(params: {
  policyVersion?: string;
  state: SequentialRotationState;
  sources: RotationSourceDataset;
  nowIso?: string;
}): MissionConfigurationSnapshot {
  const version = params.policyVersion ?? CURRENT_MISSION_POLICY_VERSION;
  const nowIso = params.nowIso || params.sources.nowIso;
  return {
    snapshotId: `cfg:${params.state.userId}:${version}:${nowIso}`,
    capturedAt: nowIso,
    policyVersion: version,
    ownerUserId: params.state.userId,
    osParticipation: {
      study: { ...(params.state.osParticipation?.study ?? { enabled: true, pausedUntilDate: null, perOsSequenceCursor: 0 }) },
      habit: { ...(params.state.osParticipation?.habit ?? { enabled: true, pausedUntilDate: null, perOsSequenceCursor: 0 }) },
      health: { ...(params.state.osParticipation?.health ?? { enabled: true, pausedUntilDate: null, perOsSequenceCursor: 0 }) },
    },
    rotationStrategy: 'round_robin_study_habit_health',
    priorityPolicy: {
      backlogMode: params.sources.backlogPolicy?.mode ?? 'default',
      difficultyPreference: params.sources.difficultyPreference ?? null,
      maxConsecutiveSameSubject:
        params.sources.studyDistributionPolicy?.maxConsecutiveSameSubject ?? null,
      maxConsecutiveSameCategory:
        params.sources.varietyPolicy?.maxConsecutiveSameCategory ?? null,
    },
    workloadLimits: params.sources.capacityPolicy ? { ...params.sources.capacityPolicy } : null,
    recurrenceContext: {
      timezone: params.sources.timezone,
      todayStr: params.sources.todayStr,
    },
    orderingRules: {
      strictSequenceEnforcement: params.sources.strictSequenceEnforcement ?? true,
      prerequisiteEdgeCount: Object.keys(params.sources.prerequisiteSourceKeys ?? {}).length,
    },
  };
}

/**
 * 4. Comprehensive Configuration Validation.
 */
export function validateMissionPolicyConfiguration(
  input: PolicyValidationInput
): PolicyValidationResult {
  const errors: string[] = [];

  if (!MISSION_POLICY_REGISTRY[input.policyVersion]) {
    errors.push(`Unsupported policy version: '${input.policyVersion}'.`);
  }

  if (input.osOrder) {
    if (input.osOrder.length === 0 || new Set(input.osOrder).size !== input.osOrder.length) {
      errors.push('Invalid rotation configuration: osOrder must be non-empty without duplicates.');
    }
  }

  if (
    typeof input.nextOsIndex === 'number' &&
    (!Number.isInteger(input.nextOsIndex) ||
      input.nextOsIndex < 0 ||
      input.nextOsIndex >= (input.osOrder?.length ?? ROTATION_OS_ORDER.length))
  ) {
    errors.push(`Invalid rotation cursor index: ${String(input.nextOsIndex)}.`);
  }

  if (input.registeredAdapterIds && input.osParticipation) {
    const regSet = new Set(input.registeredAdapterIds);
    for (const os of ROTATION_OS_ORDER) {
      if (input.osParticipation[os]?.enabled && !regSet.has(os)) {
        errors.push(`Missing required OS adapter for enabled module '${os}'.`);
      }
    }
  }

  if (input.conflictingManualPriorities) {
    for (const item of input.conflictingManualPriorities) {
      if (new Set(item.priorities).size > 1) {
        errors.push(`Contradictory priority configuration for '${item.sourceKey}'.`);
      }
    }
  }

  if (
    typeof input.maxConsecutiveSameSubject === 'number' &&
    input.maxConsecutiveSameSubject < 1
  ) {
    errors.push('maxConsecutiveSameSubject must be >= 1.');
  }

  if (input.capacityPolicy) {
    if (
      typeof input.capacityPolicy.maxDailyMissions === 'number' &&
      input.capacityPolicy.maxDailyMissions <= 0
    ) {
      errors.push('Impossible workload limit: maxDailyMissions must be > 0.');
    }
    if (
      typeof input.capacityPolicy.maxDailyMinutes === 'number' &&
      input.capacityPolicy.maxDailyMinutes < 5
    ) {
      errors.push('Impossible workload limit: maxDailyMinutes must be >= 5 minutes.');
    }
  }

  if (input.timezone) {
    try {
      Intl.DateTimeFormat('en-US', { timeZone: input.timezone }).format(new Date());
    } catch {
      errors.push(`Invalid recurrence timezone: '${input.timezone}'.`);
    }
  }

  if (input.todayStr && !/^\d{4}-\d{2}-\d{2}$/.test(input.todayStr)) {
    errors.push(`Invalid schedule date format: '${input.todayStr}' (expected YYYY-MM-DD).`);
  }

  if (input.prerequisiteSourceKeys) {
    const cycles = detectDependencyCycles(input.prerequisiteSourceKeys);
    if (cycles.size > 0) {
      errors.push(`Circular prerequisite dependencies detected (${Array.from(cycles).join(', ')}).`);
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * 3. Safe Policy Update:
 * Validates before activation, never replaces an active mission, preserves
 * completed occurrences & cursor, and documents recalculation boundary.
 */
export function applyMissionPolicyUpdate(params: {
  state: SequentialRotationState;
  sources: RotationSourceDataset;
  targetPolicyVersion: string;
  validationInput?: Partial<PolicyValidationInput>;
}): {
  applied: boolean;
  errors: string[];
  activeMissionPreserved: boolean;
  recalculationTiming: 'deferred_to_next_boundary' | 'pending_queue_recalculated' | 'rejected';
  snapshot: MissionConfigurationSnapshot | null;
  state: SequentialRotationState;
} {
  const validation = validateMissionPolicyConfiguration({
    policyVersion: params.targetPolicyVersion,
    nextOsIndex: params.state.nextOsIndex,
    capacityPolicy: params.sources.capacityPolicy,
    timezone: params.sources.timezone,
    todayStr: params.sources.todayStr,
    prerequisiteSourceKeys: params.sources.prerequisiteSourceKeys,
    ...params.validationInput,
  });

  if (!validation.valid) {
    return {
      applied: false,
      errors: validation.errors,
      activeMissionPreserved: Boolean(params.state.activePointer),
      recalculationTiming: 'rejected',
      snapshot: null,
      state: params.state,
    };
  }

  const snapshot = buildMissionConfigurationSnapshot({
    policyVersion: params.targetPolicyVersion,
    state: params.state,
    sources: params.sources,
  });

  // Never unexpectedly replace an active mission; recalculate pending queue at boundary
  const hasActive = Boolean(params.state.activePointer);
  return {
    applied: true,
    errors: [],
    activeMissionPreserved: hasActive,
    recalculationTiming: hasActive ? 'deferred_to_next_boundary' : 'pending_queue_recalculated',
    snapshot,
    state: params.state,
  };
}

/**
 * 5. Controlled Policy Migration & Rollback (preserves history, occurrences, rewards).
 */
export function migrateOrRollbackPolicy(params: {
  state: SequentialRotationState;
  fromVersion: string;
  toVersion: string;
  nowIso?: string;
}): {
  ok: boolean;
  mode: 'upgrade' | 'rollback' | 'noop' | 'rejected';
  fromVersion: string;
  toVersion: string;
  preservedCompletedCount: number;
  replayedOldMissionsCount: 0;
  rewardReversalsCount: 0;
  state: SequentialRotationState;
  error?: string;
} {
  if (!MISSION_POLICY_REGISTRY[params.fromVersion] || !MISSION_POLICY_REGISTRY[params.toVersion]) {
    return {
      ok: false,
      mode: 'rejected',
      fromVersion: params.fromVersion,
      toVersion: params.toVersion,
      preservedCompletedCount: Object.keys(params.state.completedOccurrences).length,
      replayedOldMissionsCount: 0,
      rewardReversalsCount: 0,
      state: params.state,
      error: `Unsupported migration path ${params.fromVersion} -> ${params.toVersion}.`,
    };
  }

  const mode =
    params.fromVersion === params.toVersion
      ? 'noop'
      : params.toVersion > params.fromVersion
        ? 'upgrade'
        : 'rollback';

  const nowIso = params.nowIso || new Date().toISOString();
  const nextState: SequentialRotationState = {
    ...params.state,
    // Keep completedOccurrences, assignedOccurrenceKeys, cursor, and activePointer untouched
    lifecycleAuditLog: [
      ...(params.state.lifecycleAuditLog ?? []),
      {
        eventId: `pol:${params.fromVersion}:${params.toVersion}:${nowIso}`,
        eventType: 'reschedule' as const,
        cursorBefore: params.state.nextOsIndex,
        cursorAfter: params.state.nextOsIndex,
        timestamp: nowIso,
        note: `Policy ${mode}: ${params.fromVersion} -> ${params.toVersion}; history and rewards preserved.`,
      },
    ].slice(-60),
    version: params.state.version + 1,
    updatedAt: nowIso,
  };

  return {
    ok: true,
    mode,
    fromVersion: params.fromVersion,
    toVersion: params.toVersion,
    preservedCompletedCount: Object.keys(nextState.completedOccurrences).length,
    replayedOldMissionsCount: 0,
    rewardReversalsCount: 0,
    state: nextState,
  };
}

/**
 * 6. Read-Only Historical Decision Replay:
 * Reconstructs the original decision without mutating state, cursors, or rewards.
 */
export function replayHistoricalMissionDecision(params: {
  record: HistoricalAssignmentRecord;
  stateBefore?: SequentialRotationState | null;
  sources?: RotationSourceDataset | null;
}): HistoricalReplayReport {
  const { record, stateBefore, sources } = params;
  let replayedPreviewDecision: string | null = null;
  if (stateBefore && sources) {
    const preview = previewSequentialRotation({ currentState: stateBefore, sources });
    replayedPreviewDecision = preview.nextCandidate
      ? `${preview.nextCandidate.identity.sourceModule}:${preview.nextCandidate.identity.sourceRecordId}`
      : null;
  }

  return {
    readOnly: true,
    policyVersion: record.policyVersion,
    policyDefinition: MISSION_POLICY_REGISTRY[record.policyVersion] ?? null,
    configurationSnapshot: record.configurationSnapshot,
    cursorBefore: record.cursorBefore,
    cursorAfter: record.cursorAfter,
    eligibleCandidates: [...record.eligibleCandidates],
    excludedCandidates: [...record.excludedCandidates],
    finalDecision: record.finalDecision,
    replayedPreviewDecision,
    mutatedState: false,
    triggeredRewards: false,
  };
}

/**
 * 7. Per-User Isolated Policy Configuration Store.
 */
export class IsolatedUserPolicyStore {
  private readonly configs = new Map<string, MissionConfigurationSnapshot>();

  saveSnapshot(
    authenticatedUserId: string,
    snapshot: MissionConfigurationSnapshot
  ): { ok: boolean; error?: string } {
    if (!authenticatedUserId || authenticatedUserId !== snapshot.ownerUserId) {
      return { ok: false, error: 'Unauthorized: cross-user policy snapshot write denied.' };
    }
    this.configs.set(authenticatedUserId, snapshot);
    return { ok: true };
  }

  getSnapshot(
    authenticatedUserId: string,
    requestedUserId: string
  ): { ok: true; snapshot: MissionConfigurationSnapshot | null } | { ok: false; error: string } {
    if (!authenticatedUserId || authenticatedUserId !== requestedUserId) {
      return { ok: false, error: 'Unauthorized: cross-user policy snapshot read denied.' };
    }
    return { ok: true, snapshot: this.configs.get(authenticatedUserId) ?? null };
  }
}
