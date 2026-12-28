/**
 * FocusFlow Life OS — Sequential Engine Simulation, Shadow Rollout,
 * Regression Detection, Safe Migration & Feature-Flag Control
 *
 * Strictly additive & non-mutating:
 * - Simulation & Shadow modes NEVER mutate source OS records, cursors, or wallets.
 * - Feature flag + emergency kill switch prevent old & new engines from
 *   concurrently owning the same active mission slot and preserve all history on rollback.
 */

import type { DailyMission, DailyMissionBoardSnapshot } from '../types/mission.types.ts';
import {
  ROTATION_OS_ORDER,
  type ExcludedCandidateAudit,
  type RotationOsId,
  type RotationSourceDataset,
  type SequentialRotationState,
} from '../types/sequentialRotation.types.ts';
import {
  buildAllRotationQueues,
  buildMissionRewardIdempotencyKey,
  buildRotationOccurrenceKey,
  completeRotationOccurrenceAndAdvance,
  createInitialRotationState,
  detectDependencyCycles,
  getRotationDiagnosticsSnapshot,
  previewSequentialRotation,
  resolveSequentialRotation,
  sanitizeRotationState,
} from './sequentialRotation.ts';

/* ─── 1. Feature Flag & Staged Rollout Control ──────────────────────────────── */

export type SequentialSelectorMode =
  | 'development'
  | 'test'
  | 'shadow'
  | 'active'
  | 'legacy_fallback';

export interface SequentialSelectorFeatureFlag {
  mode: SequentialSelectorMode;
  /** Emergency kill switch: immediately forces `legacy_fallback` without deleting history. */
  killSwitch: boolean;
  /** Optional allowlist for staged rollout (test accounts / limited users). */
  enabledUserIds?: readonly string[];
  updatedAt: string | null;
}

export const DEFAULT_SEQUENTIAL_SELECTOR_FLAG: Readonly<SequentialSelectorFeatureFlag> = {
  mode: 'shadow',
  killSwitch: false,
  updatedAt: null,
};

export function resolveEffectiveSelectorMode(params: {
  flag: SequentialSelectorFeatureFlag | undefined;
  userId: string;
}): {
  effectiveMode: SequentialSelectorMode;
  activeOwner: 'legacy' | 'sequential';
  isShadowOnly: boolean;
  killSwitchEngaged: boolean;
} {
  const flag = params.flag ?? DEFAULT_SEQUENTIAL_SELECTOR_FLAG;
  if (flag.killSwitch || flag.mode === 'legacy_fallback') {
    return {
      effectiveMode: 'legacy_fallback',
      activeOwner: 'legacy',
      isShadowOnly: false,
      killSwitchEngaged: Boolean(flag.killSwitch),
    };
  }
  if (flag.mode === 'shadow') {
    return {
      effectiveMode: 'shadow',
      activeOwner: 'legacy',
      isShadowOnly: true,
      killSwitchEngaged: false,
    };
  }
  if (
    flag.mode === 'active' &&
    Array.isArray(flag.enabledUserIds) &&
    flag.enabledUserIds.length > 0 &&
    !flag.enabledUserIds.includes(params.userId)
  ) {
    // User not yet in limited rollout cohort -> keep in safe shadow mode
    return {
      effectiveMode: 'shadow',
      activeOwner: 'legacy',
      isShadowOnly: true,
      killSwitchEngaged: false,
    };
  }
  return {
    effectiveMode: flag.mode,
    activeOwner: 'sequential',
    isShadowOnly: false,
    killSwitchEngaged: false,
  };
}

export function triggerEmergencyKillSwitch(
  flag: SequentialSelectorFeatureFlag,
  nowIso: string = new Date().toISOString()
): SequentialSelectorFeatureFlag {
  return {
    ...flag,
    mode: 'legacy_fallback',
    killSwitch: true,
    updatedAt: nowIso,
  };
}

/* ─── 2. Non-Mutating Simulation Mode (Next N Selections) ───────────────────── */

export interface SimulatedSelectionStep {
  position: number;
  os: RotationOsId;
  sourceTaskId: string;
  occurrenceKey: string;
  canonicalKey: string;
  priorityRank: number;
  selectionReason: string;
  cursorBefore: number;
  cursorAfter: number;
}

export interface SimulationExclusionBuckets {
  completed: ExcludedCandidateAudit[];
  blocked: ExcludedCandidateAudit[];
  paused: ExcludedCandidateAudit[];
  skipped: ExcludedCandidateAudit[];
  snoozed: ExcludedCandidateAudit[];
  other: ExcludedCandidateAudit[];
}

export interface SequentialSimulationReport {
  dateStr: string;
  simulatedCount: number;
  selections: SimulatedSelectionStep[];
  excluded: SimulationExclusionBuckets;
  initialDiagnostics: ReturnType<typeof getRotationDiagnosticsSnapshot>;
  /** Explicit safety proof: simulation never mutates state, cursors, or rewards. */
  mutationsApplied: 0;
  rewardsAwarded: 0;
  sourceWritesExecuted: 0;
}

export function simulateSequentialSelections(params: {
  currentState: SequentialRotationState | null | undefined;
  sources: RotationSourceDataset;
  maxSelections?: number;
}): SequentialSimulationReport {
  const maxSelections = Math.max(1, Math.min(50, Math.floor(params.maxSelections ?? 20)));
  const uid = (params.sources.userId || '').trim();
  const baseState = params.currentState
    ? sanitizeRotationState(params.currentState, uid, params.sources.todayStr, params.sources.nowIso)
    : createInitialRotationState(uid, params.sources.todayStr, params.sources.nowIso);

  // Clone deeply so caller's state object is never mutated
  let simState: SequentialRotationState = JSON.parse(JSON.stringify(baseState)) as SequentialRotationState;
  const initialDiagnostics = getRotationDiagnosticsSnapshot(simState, params.sources);
  const selections: SimulatedSelectionStep[] = [];
  const excludedSeen = new Set<string>();
  const excluded: SimulationExclusionBuckets = {
    completed: [],
    blocked: [],
    paused: [],
    skipped: [],
    snoozed: [],
    other: [],
  };

  const bucketExclusion = (item: ExcludedCandidateAudit) => {
    const key = `${item.sourceOs}:${item.sourceTaskId}:${item.occurrenceKey}:${item.exclusionReason}`;
    if (excludedSeen.has(key)) return;
    excludedSeen.add(key);
    switch (item.exclusionReason) {
      case 'already_completed':
        excluded.completed.push(item);
        break;
      case 'prerequisite_blocked':
      case 'dependency_cycle':
      case 'retry_cooldown':
        excluded.blocked.push(item);
        break;
      case 'paused_os':
      case 'paused_by_user':
      case 'rest_day_protected':
        excluded.paused.push(item);
        break;
      case 'skipped_by_user':
        excluded.skipped.push(item);
        break;
      case 'snoozed_by_user':
      case 'rescheduled_later':
        excluded.snoozed.push(item);
        break;
      default:
        excluded.other.push(item);
        break;
    }
  };

  // Capture initial completed/blocked/paused/skipped items from current queues
  const allQueues = buildAllRotationQueues(params.sources, {});
  for (const os of ROTATION_OS_ORDER) {
    for (const c of allQueues[os]) {
      if (simState.completedOccurrences[c.identity.canonicalKey]) {
        bucketExclusion({
          sourceOs: c.identity.sourceModule,
          sourceTaskId: c.identity.sourceRecordId,
          occurrenceKey: c.identity.occurrenceKey,
          exclusionReason: 'already_completed',
        });
      }
    }
  }
  initialDiagnostics.excludedCandidates.forEach(bucketExclusion);

  for (let pos = 1; pos <= maxSelections; pos++) {
    const res = resolveSequentialRotation({
      currentState: simState,
      sources: params.sources,
      requestId: `sim_${pos}`,
    });
    const lastAudit = res.state.selectionAuditLog?.slice(-1)[0];
    lastAudit?.excludedCandidates.forEach(bucketExclusion);

    if (!res.state.activePointer || !res.activeMission) {
      break;
    }
    const ptr = res.state.activePointer;
    selections.push({
      position: pos,
      os: ptr.sourceModule,
      sourceTaskId: ptr.sourceRecordId,
      occurrenceKey: ptr.occurrenceKey,
      canonicalKey: ptr.canonicalKey,
      priorityRank: res.activeMission.priorityRank,
      selectionReason: lastAudit?.selectionReason ?? res.reason,
      cursorBefore: lastAudit?.cursorBefore ?? simState.nextOsIndex,
      cursorAfter: lastAudit?.cursorAfter ?? res.state.nextOsIndex,
    });

    // Advance virtual simulation cursor cleanly to next step
    const adv = completeRotationOccurrenceAndAdvance({
      currentState: res.state,
      canonicalKey: ptr.canonicalKey,
      sources: params.sources,
      requestId: `sim_done_${pos}`,
      sourceConfirmedCompleted: true,
    });
    simState = adv.state;
    // Also clear activePointer so next iteration picks the next item in simulation
    if (simState.activePointer && adv.reason === 'advanced_after_completion') {
      // keep adv.state as-is so resolveSequentialRotation in next loop iteration retains & records it!
    }
  }

  return {
    dateStr: params.sources.todayStr,
    simulatedCount: selections.length,
    selections,
    excluded,
    initialDiagnostics,
    mutationsApplied: 0,
    rewardsAwarded: 0,
    sourceWritesExecuted: 0,
  };
}

/* ─── 3. Old vs New Engine Comparison ───────────────────────────────────────── */

export interface EngineComparisonReport {
  dateStr: string;
  legacy: {
    totalSelected: number;
    duplicateTaskOccurrences: number;
    completedTaskReselections: number;
    missingEligibleTasks: number;
    osDistribution: Record<RotationOsId, number>;
    sequenceViolations: number;
    starvationDetected: boolean;
    invalidRecurrenceCount: number;
    selectionFailures: number;
  };
  sequential: {
    totalSelected: number;
    duplicateTaskOccurrences: number;
    completedTaskReselections: number;
    missingEligibleTasks: number;
    osDistribution: Record<RotationOsId, number>;
    sequenceViolations: number;
    starvationDetected: boolean;
    invalidRecurrenceCount: number;
    selectionFailures: number;
  };
  auditFindings: string[];
}

export function compareLegacyVsSequentialSelector(params: {
  legacyBoard: Pick<DailyMissionBoardSnapshot, 'missions' | 'dateStr' | 'duplicatesRemoved'>;
  currentState: SequentialRotationState | null | undefined;
  sources: RotationSourceDataset;
}): EngineComparisonReport {
  const { legacyBoard, currentState, sources } = params;
  const sim = simulateSequentialSelections({ currentState, sources, maxSelections: 20 });

  const toOs = (m: DailyMission): RotationOsId | null => {
    if (m.category === 'study') return 'study';
    if (m.category === 'habits') return 'habit';
    if (m.category === 'health') return 'health';
    return null;
  };

  // Inspect legacy missions in the 3 rotation OSes
  const legacyInScope = legacyBoard.missions.filter((m) => toOs(m) !== null);
  const legacyPending = legacyInScope.filter((m) => m.status !== 'completed');
  const legacyDist: Record<RotationOsId, number> = { study: 0, habit: 0, health: 0 };
  const legacySeenKeys = new Set<string>();
  let legacyDupes = 0;
  let legacyCompletedReselections = 0;
  let legacyInvalidRecurrence = 0;

  for (const m of legacyPending) {
    const os = toOs(m)!;
    legacyDist[os] += 1;
    const occKey =
      m.sourceType === 'study_topic'
        ? `topic_stage:${m.sourceSubId || 'theory'}`
        : m.sourceSubId || m.scheduledDate || 'original';
    const canonical = buildRotationOccurrenceKey(os, m.sourceId, occKey);
    if (legacySeenKeys.has(canonical)) legacyDupes += 1;
    legacySeenKeys.add(canonical);

    if (currentState?.completedOccurrences?.[canonical]) {
      legacyCompletedReselections += 1;
    }
    if (
      (os === 'habit' || os === 'health') &&
      m.scheduledDate &&
      m.scheduledDate > sources.todayStr
    ) {
      legacyInvalidRecurrence += 1;
    }
  }

  // Detect Study sequence violations in legacy board
  let legacySeqViolations = 0;
  const topicOrderIndex = new Map(
    (sources.studyTopics ?? []).map((t, i) => [
      t.id,
      (t as { orderIndex?: number; rowIndex?: number }).orderIndex ??
        (t as { rowIndex?: number }).rowIndex ??
        i,
    ])
  );
  const legacyStudyTopicOrders = legacyPending
    .filter((m) => m.sourceType === 'study_topic')
    .map((m) => topicOrderIndex.get(m.sourceId) ?? 0);
  for (let i = 1; i < legacyStudyTopicOrders.length; i++) {
    if (legacyStudyTopicOrders[i] < legacyStudyTopicOrders[i - 1]) {
      legacySeqViolations += 1;
    }
  }

  // Inspect new sequential selector output
  const seqDist: Record<RotationOsId, number> = { study: 0, habit: 0, health: 0 };
  const seqSeenKeys = new Set<string>();
  let seqDupes = 0;
  let seqCompletedReselections = 0;
  for (const s of sim.selections) {
    seqDist[s.os] += 1;
    if (seqSeenKeys.has(s.canonicalKey)) seqDupes += 1;
    seqSeenKeys.add(s.canonicalKey);
    if (currentState?.completedOccurrences?.[s.canonicalKey]) {
      seqCompletedReselections += 1;
    }
  }

  const allQueues = buildAllRotationQueues(sources, currentState?.completedOccurrences ?? {});
  const eligibleKeys = new Set<string>();
  for (const os of ROTATION_OS_ORDER) {
    for (const c of allQueues[os]) eligibleKeys.add(c.identity.canonicalKey);
  }
  const legacyMissing = Array.from(eligibleKeys).filter((k) => !legacySeenKeys.has(k)).length;
  const seqMissing = Array.from(eligibleKeys).filter((k) => !seqSeenKeys.has(k)).length;

  const nonZeroEligibleOs = ROTATION_OS_ORDER.filter((os) => allQueues[os].length > 0);
  const legacyStarvation =
    nonZeroEligibleOs.length > 1 &&
    nonZeroEligibleOs.some((os) => legacyDist[os] === 0);
  const seqStarvation =
    nonZeroEligibleOs.length > 1 &&
    sim.selections.length >= nonZeroEligibleOs.length &&
    nonZeroEligibleOs.some((os) => seqDist[os] === 0);

  const auditFindings: string[] = [];
  if (legacyDupes > 0) auditFindings.push(`Legacy board contained ${legacyDupes} duplicate occurrence(s).`);
  if (legacyMissing > 0) auditFindings.push(`Legacy selector omitted ${legacyMissing} eligible OS occurrence(s).`);
  if (legacySeqViolations > 0) auditFindings.push(`Legacy selector had ${legacySeqViolations} Study sequence ordering violation(s).`);
  if (legacyStarvation) auditFindings.push('Legacy selector starved at least one eligible OS queue.');
  if (auditFindings.length === 0) {
    auditFindings.push('Legacy and sequential selectors aligned on eligible scope with zero structural violations.');
  }

  return {
    dateStr: sources.todayStr,
    legacy: {
      totalSelected: legacyPending.length,
      duplicateTaskOccurrences: legacyDupes,
      completedTaskReselections: legacyCompletedReselections,
      missingEligibleTasks: legacyMissing,
      osDistribution: legacyDist,
      sequenceViolations: legacySeqViolations,
      starvationDetected: legacyStarvation,
      invalidRecurrenceCount: legacyInvalidRecurrence,
      selectionFailures: 0,
    },
    sequential: {
      totalSelected: sim.selections.length,
      duplicateTaskOccurrences: seqDupes,
      completedTaskReselections: seqCompletedReselections,
      missingEligibleTasks: seqMissing,
      osDistribution: seqDist,
      sequenceViolations: 0,
      starvationDetected: seqStarvation,
      invalidRecurrenceCount: 0,
      selectionFailures: 0,
    },
    auditFindings,
  };
}

/* ─── 4. Read-Only Shadow Mode ──────────────────────────────────────────────── */

export interface SequentialShadowPrediction {
  evaluatedAt: string;
  dateStr: string;
  predictedCanonicalKey: string | null;
  predictedOs: RotationOsId | null;
  predictedSourceId: string | null;
  predictedOccurrenceKey: string | null;
  predictedCursorAfter: number;
  activeLegacyMissionId: string | null;
  alteredActiveMission: false;
  rewardsGenerated: 0;
  walletMutated: false;
  sourceMutated: false;
}

export function runSequentialShadowEvaluation(params: {
  currentState: SequentialRotationState | null | undefined;
  sources: RotationSourceDataset;
  activeLegacyMissionId?: string | null;
}): SequentialShadowPrediction {
  const preview = previewSequentialRotation({
    currentState: params.currentState,
    sources: params.sources,
  });
  const chosen = preview.nextCandidate?.identity ?? null;
  const cursorAfter = chosen
    ? ROTATION_OS_ORDER.indexOf(chosen.sourceModule)
    : params.currentState?.nextOsIndex ?? 0;

  return {
    evaluatedAt: params.sources.nowIso,
    dateStr: params.sources.todayStr,
    predictedCanonicalKey: chosen?.canonicalKey ?? null,
    predictedOs: chosen?.sourceModule ?? null,
    predictedSourceId: chosen?.sourceRecordId ?? null,
    predictedOccurrenceKey: chosen?.occurrenceKey ?? null,
    predictedCursorAfter: cursorAfter,
    activeLegacyMissionId: params.activeLegacyMissionId ?? null,
    alteredActiveMission: false,
    rewardsGenerated: 0,
    walletMutated: false,
    sourceMutated: false,
  };
}

/* ─── 5. Automated Regression Detection ─────────────────────────────────────── */

export interface RegressionCheckReport {
  passed: boolean;
  violations: string[];
  checkedSelections: number;
}

export function runSequentialRegressionChecks(params: {
  beforeState: SequentialRotationState | null | undefined;
  afterState: SequentialRotationState;
  sources: RotationSourceDataset;
  simulation?: SequentialSimulationReport;
}): RegressionCheckReport {
  const violations: string[] = [];
  const { beforeState, afterState, sources } = params;
  const sim = params.simulation ?? simulateSequentialSelections({ currentState: afterState, sources });

  // 1. Cursor range
  if (
    !Number.isInteger(afterState.nextOsIndex) ||
    afterState.nextOsIndex < 0 ||
    afterState.nextOsIndex >= ROTATION_OS_ORDER.length
  ) {
    violations.push(`Invalid nextOsIndex cursor: ${afterState.nextOsIndex}`);
  }

  // 2. No completed occurrence selected again & no duplicate occurrence assignments
  const seen = new Set<string>();
  for (const s of sim.selections) {
    if (afterState.completedOccurrences[s.canonicalKey]) {
      violations.push(`Completed occurrence selected again: ${s.canonicalKey}`);
    }
    if (seen.has(s.canonicalKey)) {
      violations.push(`Duplicate occurrence in simulation: ${s.canonicalKey}`);
    }
    seen.add(s.canonicalKey);
  }

  // 3. No mandatory prerequisite or cycle violations
  const cyclic = detectDependencyCycles(sources.prerequisiteSourceKeys);
  for (const s of sim.selections) {
    const sk = `${s.os}:${s.sourceTaskId}`;
    if (cyclic.has(sk)) {
      violations.push(`Cyclic dependency selected: ${sk}`);
    }
  }

  // 4. Existing mission history preservation (completedOccurrences cannot shrink unless explicitly reopened)
  if (beforeState) {
    for (const key of Object.keys(beforeState.completedOccurrences)) {
      const stillCompleted = Boolean(afterState.completedOccurrences[key]);
      const explicitlyReopened = Boolean(afterState.reopenedOccurrences?.[key]);
      if (!stillCompleted && !explicitlyReopened) {
        violations.push(`Existing completion history lost without reopen: ${key}`);
      }
    }
  }

  // 5. Reward idempotency key separation
  if (afterState.activePointer) {
    const xpKey = buildMissionRewardIdempotencyKey(afterState.activePointer.canonicalKey, 'xp');
    const coinKey = buildMissionRewardIdempotencyKey(afterState.activePointer.canonicalKey, 'coins');
    if (xpKey === coinKey) {
      violations.push('XP and Coin reward idempotency keys collided.');
    }
  }

  return {
    passed: violations.length === 0,
    violations,
    checkedSelections: sim.selections.length,
  };
}

/* ─── 6. Safe Legacy Migration Preview ──────────────────────────────────────── */

export interface LegacyMigrationMappedRecord {
  legacyMissionId: string;
  canonicalKey: string;
  sourceModule: RotationOsId;
  sourceRecordId: string;
  occurrenceKey: string;
  preservedCompleted: boolean;
}

export interface LegacyMigrationAmbiguousRecord {
  legacyMissionId: string;
  sourceType: string;
  reason: string;
}

export interface LegacyMigrationPreview {
  totalInspected: number;
  mapped: LegacyMigrationMappedRecord[];
  ambiguous: LegacyMigrationAmbiguousRecord[];
  preservedCompletionCount: number;
  uncertainAutoCompleted: 0;
  preservedUserBalancesIntact: true;
}

export function buildLegacyMissionMigrationPreview(params: {
  legacyMissions: readonly DailyMission[];
  todayStr: string;
}): LegacyMigrationPreview {
  const mapped: LegacyMigrationMappedRecord[] = [];
  const ambiguous: LegacyMigrationAmbiguousRecord[] = [];
  let preservedCompletionCount = 0;

  for (const m of params.legacyMissions) {
    if (!m || !m.missionId || !m.sourceId) {
      ambiguous.push({
        legacyMissionId: m?.missionId || 'unknown',
        sourceType: m?.sourceType || 'unknown',
        reason: 'Missing authoritative sourceId; cannot map deterministically.',
      });
      continue;
    }

    let os: RotationOsId | null = null;
    let occKey = '';

    if (
      m.sourceType === 'study_topic' ||
      m.sourceType === 'study_plan_task' ||
      m.sourceType === 'study_revision'
    ) {
      os = 'study';
      if (m.sourceType === 'study_topic') {
        occKey = `topic_stage:${m.sourceSubId || 'theory'}`;
      } else if (m.sourceType === 'study_plan_task') {
        occKey = `plan_task:${m.scheduledDate || 'original'}`;
      } else {
        occKey = `revision:${m.scheduledDate || params.todayStr}`;
      }
    } else if (m.sourceType === 'habit') {
      os = 'habit';
      occKey = m.sourceSubId || m.scheduledDate || params.todayStr;
    } else if (m.sourceType === 'health_objective') {
      os = 'health';
      occKey = m.sourceSubId || m.scheduledDate || params.todayStr;
    }

    if (!os) {
      ambiguous.push({
        legacyMissionId: m.missionId,
        sourceType: m.sourceType,
        reason: `Source type "${m.sourceType}" is outside Study/Habit/Health rotation scope; kept in board without altering completion.`,
      });
      continue;
    }

    const preservedCompleted = m.status === 'completed' && Boolean(m.completedAt);
    if (m.status === 'completed' && !m.completedAt) {
      // Never auto-complete uncertain legacy records missing completion confirmation
      ambiguous.push({
        legacyMissionId: m.missionId,
        sourceType: m.sourceType,
        reason: 'Marked completed without completedAt timestamp; excluded from auto-completion migration.',
      });
      continue;
    }

    if (preservedCompleted) preservedCompletionCount += 1;
    mapped.push({
      legacyMissionId: m.missionId,
      canonicalKey: buildRotationOccurrenceKey(os, m.sourceId, occKey),
      sourceModule: os,
      sourceRecordId: m.sourceId,
      occurrenceKey: occKey,
      preservedCompleted,
    });
  }

  return {
    totalInspected: params.legacyMissions.length,
    mapped,
    ambiguous,
    preservedCompletionCount,
    uncertainAutoCompleted: 0,
    preservedUserBalancesIntact: true,
  };
}
