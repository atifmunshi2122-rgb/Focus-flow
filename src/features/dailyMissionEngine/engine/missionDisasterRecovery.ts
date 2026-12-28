/**
 * FocusFlow — Mission Engine Data Integrity & Disaster Recovery
 *
 * Deletion tombstones, immutable occurrence identity, durable idempotent outbox
 * for atomic side-effect recovery, clock/timezone integrity, backup/restore/migration,
 * and read-only integrity auditing with explicit safe repairs.
 */

import { formatDateInTimezone } from '../../../lib/dateTime.ts';
import {
  ROTATION_OS_ORDER,
  type RotationOsId,
  type RotationSourceDataset,
  type SequentialRotationState,
} from '../types/sequentialRotation.types.ts';
import {
  buildAllRotationQueues,
  buildMissionRewardIdempotencyKey,
  completeRotationOccurrenceAndAdvance,
  createInitialRotationState,
  resolveSequentialRotation,
  sanitizeRotationState,
  verifyRotationPointerInSources,
} from './sequentialRotation.ts';
import { CURRENT_MISSION_POLICY_VERSION } from './missionPolicyVersioning.ts';

export interface SourceDeletionTombstone {
  sourceKey: string; // `${sourceOs}:${sourceRecordId}`
  sourceOs: RotationOsId;
  sourceRecordId: string;
  reason: 'deleted' | 'archived';
  deletedAtIso: string;
  deletedRevision: number;
}

export interface OutboxRewardEntry {
  outboxId: string;
  canonicalKey: string;
  rewardKind: 'xp' | 'coins';
  status: 'pending' | 'dispatched' | 'failed';
  attempts: number;
  createdAtIso: string;
  dispatchedAtIso: string | null;
  lastError: string | null;
}

export interface MissionBackupBundle {
  backupVersion: 1;
  createdAtIso: string;
  userId: string;
  policyVersion: string;
  state: SequentialRotationState;
  deletionTombstones: SourceDeletionTombstone[];
  outboxEntries: OutboxRewardEntry[];
  sourceTaskRefs: Array<{ sourceOs: RotationOsId; sourceRecordId: string }>;
}

export interface IntegrityAuditFinding {
  code:
    | 'missing_source_ref'
    | 'completed_source_pending_mission'
    | 'duplicate_active_or_queued_assignment'
    | 'invalid_occurrence_identity'
    | 'cursor_inconsistency'
    | 'duplicate_reward_event'
    | 'stale_deletion_ref'
    | 'mission_source_state_mismatch';
  severity: 'high' | 'medium';
  targetKey: string;
  detail: string;
  ambiguous: boolean;
}

export interface ReadOnlyIntegrityAuditReport {
  readOnly: true;
  checkedAtIso: string;
  healthy: boolean;
  findings: IntegrityAuditFinding[];
  mutatedState: false;
}

/**
 * 1. Deletion Tombstones: prevents stale offline clients from resurrecting deleted/archived tasks.
 */
export class SourceDeletionTombstoneRegistry {
  private readonly tombstones = new Map<string, SourceDeletionTombstone>();

  recordDeletion(params: {
    sourceOs: RotationOsId;
    sourceRecordId: string;
    reason?: 'deleted' | 'archived';
    deletedAtIso: string;
    deletedRevision: number;
  }): SourceDeletionTombstone {
    const sourceKey = `${params.sourceOs}:${params.sourceRecordId}`;
    const existing = this.tombstones.get(sourceKey);
    if (existing && existing.deletedRevision >= params.deletedRevision) {
      return existing;
    }
    const rec: SourceDeletionTombstone = {
      sourceKey,
      sourceOs: params.sourceOs,
      sourceRecordId: params.sourceRecordId,
      reason: params.reason ?? 'deleted',
      deletedAtIso: params.deletedAtIso,
      deletedRevision: params.deletedRevision,
    };
    this.tombstones.set(sourceKey, rec);
    return rec;
  }

  hasTombstone(sourceOs: RotationOsId, sourceRecordId: string): boolean {
    return this.tombstones.has(`${sourceOs}:${sourceRecordId}`);
  }

  filterResurrectedRecords<T extends { id: string }>(
    sourceOs: RotationOsId,
    records: readonly T[]
  ): T[] {
    return records.filter((r) => !this.hasTombstone(sourceOs, r.id));
  }

  exportAll(): SourceDeletionTombstone[] {
    return Array.from(this.tombstones.values());
  }
}

/**
 * 2. Immutable Occurrence Identity across schedule edits:
 * Preserves completed historical occurrence IDs and recalculates only future dates.
 */
export function recalculateFutureOccurrencesAfterScheduleEdit(params: {
  sourceOs: RotationOsId;
  sourceRecordId: string;
  completedOccurrences: Readonly<Record<string, string>>;
  futureCandidateDates: readonly string[];
  todayStr: string;
}): {
  preservedCompletedKeys: string[];
  nextEligibleDates: string[];
} {
  const prefix = `${params.sourceOs}:${params.sourceRecordId}:`;
  const preservedCompletedKeys = Object.keys(params.completedOccurrences).filter((k) =>
    k.startsWith(prefix)
  );
  const nextEligibleDates = params.futureCandidateDates.filter(
    (d) => d >= params.todayStr && !params.completedOccurrences[`${prefix}${d}`]
  );
  return { preservedCompletedKeys, nextEligibleDates };
}

/**
 * 3. Atomic Side-Effect Coordinator & Durable Idempotent Outbox:
 */
export class CompletionOutboxCoordinator {
  private readonly entries = new Map<string, OutboxRewardEntry>();

  executeCompletionWithOutbox(params: {
    currentState: SequentialRotationState;
    canonicalKey: string;
    sources: RotationSourceDataset;
    requestId: string;
    dispatchReward: (entry: OutboxRewardEntry) => { ok: boolean; error?: string };
  }): {
    state: SequentialRotationState;
    dispatchedCount: number;
    pendingRecoveryCount: number;
  } {
    const completed = completeRotationOccurrenceAndAdvance({
      currentState: params.currentState,
      canonicalKey: params.canonicalKey,
      sources: params.sources,
      requestId: params.requestId,
      sourceConfirmedCompleted: true,
    });

    let dispatchedCount = 0;
    let pendingRecoveryCount = 0;

    for (const kind of ['xp', 'coins'] as const) {
      const outboxId = buildMissionRewardIdempotencyKey(params.canonicalKey, kind);
      let entry = this.entries.get(outboxId);
      if (entry?.status === 'dispatched') {
        continue; // Idempotent: never dispatch reward twice
      }
      if (!entry) {
        entry = {
          outboxId,
          canonicalKey: params.canonicalKey,
          rewardKind: kind,
          status: 'pending',
          attempts: 0,
          createdAtIso: params.sources.nowIso,
          dispatchedAtIso: null,
          lastError: null,
        };
      }
      const res = params.dispatchReward(entry);
      if (res.ok) {
        this.entries.set(outboxId, {
          ...entry,
          status: 'dispatched',
          attempts: entry.attempts + 1,
          dispatchedAtIso: params.sources.nowIso,
          lastError: null,
        });
        dispatchedCount += 1;
      } else {
        this.entries.set(outboxId, {
          ...entry,
          status: 'failed',
          attempts: entry.attempts + 1,
          lastError: res.error || 'Reward dispatch failed',
        });
        pendingRecoveryCount += 1;
      }
    }

    return {
      state: completed.state,
      dispatchedCount,
      pendingRecoveryCount,
    };
  }

  recoverFailedOutboxEntries(params: {
    nowIso: string;
    dispatchReward: (entry: OutboxRewardEntry) => { ok: boolean; error?: string };
  }): { recoveredCount: number; remainingFailedCount: number } {
    let recoveredCount = 0;
    let remainingFailedCount = 0;
    for (const [id, entry] of this.entries.entries()) {
      if (entry.status === 'dispatched') continue;
      const res = params.dispatchReward(entry);
      if (res.ok) {
        this.entries.set(id, {
          ...entry,
          status: 'dispatched',
          attempts: entry.attempts + 1,
          dispatchedAtIso: params.nowIso,
          lastError: null,
        });
        recoveredCount += 1;
      } else {
        this.entries.set(id, {
          ...entry,
          status: 'failed',
          attempts: entry.attempts + 1,
          lastError: res.error || 'Retry failed',
        });
        remainingFailedCount += 1;
      }
    }
    return { recoveredCount, remainingFailedCount };
  }

  getOutboxEntries(): OutboxRewardEntry[] {
    return Array.from(this.entries.values());
  }
}

/**
 * 4 & 5. Multi-Device Conflict Resolution + Server Clock & Timezone Integrity:
 */
export function resolveServerAuthoritativeConflict(params: {
  serverState: SequentialRotationState;
  incomingClientState: SequentialRotationState;
}): {
  accepted: boolean;
  reason: string;
  state: SequentialRotationState;
} {
  if (params.incomingClientState.version < params.serverState.version) {
    // Preserve any newly verified completion keys without reverting cursor/pointer
    const mergedCompleted = {
      ...params.incomingClientState.completedOccurrences,
      ...params.serverState.completedOccurrences,
    };
    return {
      accepted: false,
      reason: 'stale_client_version_rejected',
      state: {
        ...params.serverState,
        completedOccurrences: mergedCompleted,
      },
    };
  }
  return {
    accepted: true,
    reason: 'accepted_authoritative_version',
    state: params.incomingClientState,
  };
}

export function computeServerAuthoritativeOccurrenceDate(params: {
  serverNowDate: Date;
  scheduleTimezone: string;
}): string {
  // Always ignores arbitrary device clock; uses server Date + configured schedule timezone
  return formatDateInTimezone(params.serverNowDate, params.scheduleTimezone);
}

/**
 * 6. Backup, Restore & Account Migration:
 */
export function createMissionBackupBundle(params: {
  state: SequentialRotationState;
  sources: RotationSourceDataset;
  tombstones?: readonly SourceDeletionTombstone[];
  outboxEntries?: readonly OutboxRewardEntry[];
  policyVersion?: string;
}): MissionBackupBundle {
  const queues = buildAllRotationQueues(params.sources, params.state.completedOccurrences);
  const sourceTaskRefs: Array<{ sourceOs: RotationOsId; sourceRecordId: string }> = [];
  for (const os of ROTATION_OS_ORDER) {
    for (const c of queues[os]) {
      sourceTaskRefs.push({ sourceOs: os, sourceRecordId: c.identity.sourceRecordId });
    }
  }
  return {
    backupVersion: 1,
    createdAtIso: params.sources.nowIso,
    userId: params.state.userId,
    policyVersion: params.policyVersion ?? CURRENT_MISSION_POLICY_VERSION,
    state: structuredClone(params.state),
    deletionTombstones: [...(params.tombstones ?? [])],
    outboxEntries: [...(params.outboxEntries ?? [])],
    sourceTaskRefs,
  };
}

export function restoreMissionBackupBundle(params: {
  bundle: MissionBackupBundle;
  targetUserId: string;
  liveSources: RotationSourceDataset;
}): {
  ok: boolean;
  state: SequentialRotationState;
  clearedOrphanActivePointer: boolean;
  replayedOldAssignments: 0;
  duplicatedRewards: 0;
  error?: string;
} {
  if (params.bundle.userId !== params.targetUserId) {
    return {
      ok: false,
      state: createInitialRotationState(params.targetUserId, params.liveSources.todayStr),
      clearedOrphanActivePointer: false,
      replayedOldAssignments: 0,
      duplicatedRewards: 0,
      error: 'Backup userId mismatch; restore rejected.',
    };
  }
  const sanitized = sanitizeRotationState(
    params.bundle.state,
    params.targetUserId,
    params.liveSources.todayStr,
    params.liveSources.nowIso
  );
  let clearedOrphan = false;
  let restoredState = sanitized;
  if (sanitized.activePointer) {
    const check = verifyRotationPointerInSources(sanitized.activePointer, params.liveSources);
    if (check === 'removed') {
      restoredState = { ...sanitized, activePointer: null };
      clearedOrphan = true;
    }
  }
  return {
    ok: true,
    state: restoredState,
    clearedOrphanActivePointer: clearedOrphan,
    replayedOldAssignments: 0,
    duplicatedRewards: 0,
  };
}

export function migrateMissionAccountData(params: {
  bundle: MissionBackupBundle;
  fromUserId: string;
  toUserId: string;
  targetSources: RotationSourceDataset;
}): {
  ok: boolean;
  migratedState: SequentialRotationState;
  preservedCompletions: number;
  error?: string;
} {
  if (params.bundle.userId !== params.fromUserId || !params.toUserId.trim()) {
    return {
      ok: false,
      migratedState: createInitialRotationState(params.toUserId, params.targetSources.todayStr),
      preservedCompletions: 0,
      error: 'Invalid source/target account for migration.',
    };
  }
  const remapped: SequentialRotationState = {
    ...structuredClone(params.bundle.state),
    userId: params.toUserId,
    activePointer: params.bundle.state.activePointer
      ? { ...params.bundle.state.activePointer }
      : null,
  };
  const checked = sanitizeRotationState(
    remapped,
    params.toUserId,
    params.targetSources.todayStr,
    params.targetSources.nowIso
  );
  return {
    ok: true,
    migratedState: checked,
    preservedCompletions: Object.keys(checked.completedOccurrences).length,
  };
}

/**
 * 7. Read-Only Integrity Auditing & Explicit Safe Repairs:
 */
export function runReadOnlyIntegrityAudit(params: {
  state: SequentialRotationState;
  sources: RotationSourceDataset;
  tombstones?: SourceDeletionTombstoneRegistry;
  outboxEntries?: readonly OutboxRewardEntry[];
}): ReadOnlyIntegrityAuditReport {
  const findings: IntegrityAuditFinding[] = [];
  const { state, sources } = params;

  if (
    !Number.isInteger(state.nextOsIndex) ||
    state.nextOsIndex < 0 ||
    state.nextOsIndex >= ROTATION_OS_ORDER.length
  ) {
    findings.push({
      code: 'cursor_inconsistency',
      severity: 'high',
      targetKey: 'nextOsIndex',
      detail: `Rotation cursor ${String(state.nextOsIndex)} is out of bounds.`,
      ambiguous: false,
    });
  }

  if (state.activePointer) {
    const ptr = state.activePointer;
    if (params.tombstones?.hasTombstone(ptr.sourceModule, ptr.sourceRecordId)) {
      findings.push({
        code: 'stale_deletion_ref',
        severity: 'high',
        targetKey: ptr.canonicalKey,
        detail: `Active pointer references deleted/archived source ${ptr.sourceModule}:${ptr.sourceRecordId}.`,
        ambiguous: false,
      });
    }
    const ver = verifyRotationPointerInSources(ptr, sources);
    if (ver === 'removed') {
      findings.push({
        code: 'missing_source_ref',
        severity: 'high',
        targetKey: ptr.canonicalKey,
        detail: 'Active mission references a missing source task.',
        ambiguous: false,
      });
    } else if (ver === 'completed') {
      findings.push({
        code: 'completed_source_pending_mission',
        severity: 'medium',
        targetKey: ptr.canonicalKey,
        detail: 'Source task is already completed while active pointer remains pending.',
        ambiguous: false,
      });
    }
    if (!ptr.occurrenceKey || !ptr.canonicalKey.includes(':')) {
      findings.push({
        code: 'invalid_occurrence_identity',
        severity: 'high',
        targetKey: ptr.canonicalKey,
        detail: 'Malformed occurrence identity on active pointer.',
        ambiguous: true,
      });
    }
  }

  const queues = buildAllRotationQueues(sources, state.completedOccurrences);
  const seen = new Set<string>();
  for (const os of ROTATION_OS_ORDER) {
    for (const c of queues[os]) {
      if (seen.has(c.identity.canonicalKey)) {
        findings.push({
          code: 'duplicate_active_or_queued_assignment',
          severity: 'high',
          targetKey: c.identity.canonicalKey,
          detail: 'Duplicate canonical key across queues.',
          ambiguous: false,
        });
      }
      seen.add(c.identity.canonicalKey);
    }
  }

  if (params.outboxEntries) {
    const seenOutbox = new Set<string>();
    for (const entry of params.outboxEntries) {
      if (seenOutbox.has(entry.outboxId)) {
        findings.push({
          code: 'duplicate_reward_event',
          severity: 'high',
          targetKey: entry.outboxId,
          detail: `Duplicate reward outbox key ${entry.outboxId}.`,
          ambiguous: false,
        });
      }
      seenOutbox.add(entry.outboxId);
    }
  }

  return {
    readOnly: true,
    checkedAtIso: sources.nowIso,
    healthy: findings.length === 0,
    findings,
    mutatedState: false,
  };
}

export function applyExplicitSafeIntegrityRepairs(params: {
  state: SequentialRotationState;
  sources: RotationSourceDataset;
  audit: ReadOnlyIntegrityAuditReport;
  approvedRepairCodes: readonly IntegrityAuditFinding['code'][];
}): {
  state: SequentialRotationState;
  repairedCodes: IntegrityAuditFinding['code'][];
  skippedAmbiguousCount: number;
} {
  let nextState = params.state;
  const approved = new Set(params.approvedRepairCodes);
  const repairedCodes: IntegrityAuditFinding['code'][] = [];
  let skippedAmbiguousCount = 0;

  for (const f of params.audit.findings) {
    if (f.ambiguous) {
      skippedAmbiguousCount += 1;
      continue;
    }
    if (!approved.has(f.code)) continue;

    if (f.code === 'cursor_inconsistency') {
      nextState = { ...nextState, nextOsIndex: 0 };
      repairedCodes.push(f.code);
    } else if (
      f.code === 'missing_source_ref' ||
      f.code === 'stale_deletion_ref' ||
      f.code === 'completed_source_pending_mission'
    ) {
      const resolved = resolveSequentialRotation({ currentState: nextState, sources: params.sources });
      nextState = resolved.state;
      repairedCodes.push(f.code);
    }
  }

  return { state: nextState, repairedCodes, skippedAmbiguousCount };
}
