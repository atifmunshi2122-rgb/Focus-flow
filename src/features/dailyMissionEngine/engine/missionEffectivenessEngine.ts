/**
 * FocusFlow — Mission Effectiveness & Continuous Improvement Engine
 *
 * Evaluates mission outcomes, completion patterns, workload fit, repeated
 * deferrals, goal validation, and duration/difficulty calibration without
 * altering the deterministic selection algorithm or shaming the user.
 */

import {
  ROTATION_OS_ORDER,
  type GoalCoverageEntry,
  type RotationOsId,
  type RotationQueueSnapshot,
  type RotationSourceDataset,
  type RotationUserFeedbackKind,
  type SequentialRotationState,
} from '../types/sequentialRotation.types.ts';
import type { MissionExecutionRecord } from './missionExecutionManager.ts';
import { buildExecutionDurationAnalytics } from './missionExecutionManager.ts';
import {
  buildAllRotationQueues,
  evaluateGoalCoverage,
} from './sequentialRotation.ts';
import {
  applyMissionPolicyUpdate,
  CURRENT_MISSION_POLICY_VERSION,
} from './missionPolicyVersioning.ts';

export interface MissionOutcomeMetrics {
  assignedCount: number;
  startedCount: number;
  completedCount: number;
  partiallyCompletedCount: number;
  skippedCount: number;
  snoozedCount: number;
  rescheduledCount: number;
  totalActualActiveMs: number;
  feedbackCounts: Partial<Record<RotationUserFeedbackKind, number>>;
}

export interface CompletionPatternReport {
  sufficientData: boolean;
  sampleSize: number;
  minSampleSize: number;
  insufficientDataReason: string | null;
  completionRateByOs: Record<RotationOsId, number | null>;
  repeatedlyDeferredKeys: string[];
  carryForwardIncompleteCount: number;
  subjectDistribution: Record<string, number>;
  estimatedVsActualRatio: number | null;
}

export interface WorkloadFitReport {
  availableMinutes: number | null;
  estimatedPendingMinutes: number;
  actualAverageMinutes: number | null;
  activeCount: number;
  pendingCount: number;
  maxDailyMissions: number | null;
  unrealisticSchedule: boolean;
  shortfallMinutes: number;
  suggestions: string[];
}

export interface RepeatedDeferralInsight {
  canonicalKey: string;
  sourceOs: RotationOsId;
  sourceTaskId: string;
  skipCount: number;
  feedback: RotationUserFeedbackKind | null;
  prerequisitesValid: boolean;
  suggestedAction: 'reschedule' | 'split_task' | 'review_prerequisites';
  explanation: string;
}

export interface GoalOutcomeValidationReport {
  activityCompletedCount: number;
  learningProgressGoals: number;
  habitConsistencyGoals: number;
  healthScheduledCompletions: number;
  medicalInferenceAllowed: false;
  goals: GoalCoverageEntry[];
  goalsNeedingAttention: GoalCoverageEntry[];
}

export interface CalibrationSuggestion {
  canonicalKey: string;
  kind: 'duration_revision' | 'split_task' | 'schedule_adjustment' | 'difficulty_review';
  suggestedMinutes: number | null;
  reason: string;
  requiresUserApproval: true;
}

export interface MissionQualityEvaluation {
  canonicalKey: string;
  evaluationStatus: 'evaluated' | 'insufficient_evidence';
  goalRelevance: 'aligned' | 'unlinked';
  scheduleSuitability: 'suitable' | 'deferred_repeatedly' | 'unknown';
  workloadFit: 'within_budget' | 'over_budget' | 'unknown';
  prerequisiteCorrect: boolean;
  userFeedback: RotationUserFeedbackKind | null;
  completionOutcome: MissionExecutionRecord['state'] | 'untracked';
}

export interface PolicyAdaptationProposal {
  proposalId: string;
  targetPolicyVersion: string;
  explanation: string;
  approved: boolean;
  approvedAtIso: string | null;
  requiresUserApproval: true;
}

export interface EffectivenessDashboardSummary {
  progressingOs: RotationOsId[];
  goalsNeedingAttention: GoalCoverageEntry[];
  workloadAlert: string | null;
  repeatedlyDeferred: RepeatedDeferralInsight[];
  durationAccuracyNote: string;
  suggestedAdjustments: CalibrationSuggestion[];
  pendingProposals: PolicyAdaptationProposal[];
}

/**
 * 1. Mission Outcome Tracking (distinguishes assignment from execution & completion).
 */
export function computeMissionOutcomeMetrics(params: {
  state: SequentialRotationState;
  executions: readonly MissionExecutionRecord[];
}): MissionOutcomeMetrics {
  const { state, executions } = params;
  const feedbackCounts: Partial<Record<RotationUserFeedbackKind, number>> = {};
  for (const rec of Object.values(state.userFeedbackByKey ?? {})) {
    feedbackCounts[rec.feedback] = (feedbackCounts[rec.feedback] ?? 0) + 1;
  }

  let startedCount = 0;
  let completedExecCount = 0;
  let partiallyCompletedCount = 0;
  let totalActualActiveMs = 0;

  for (const ex of executions) {
    if (ex.startedAt) startedCount += 1;
    if (ex.state === 'completed') completedExecCount += 1;
    if (ex.sourceProgressCurrent > 0 && ex.sourceProgressCurrent < ex.sourceProgressTarget) {
      partiallyCompletedCount += 1;
    }
    totalActualActiveMs += ex.accumulatedActiveMs;
  }

  const audit = state.lifecycleAuditLog ?? [];
  const skippedCount = audit.filter((e) => e.eventType === 'skip').length;
  const rescheduledCount = audit.filter((e) => e.eventType === 'reschedule').length;
  const snoozedCount = Object.keys(state.userOverrides?.snoozedOccurrences ?? {}).length;

  return {
    assignedCount: state.assignedOccurrenceKeys.length,
    startedCount,
    completedCount: Math.max(
      Object.keys(state.completedOccurrences).length,
      completedExecCount
    ),
    partiallyCompletedCount,
    skippedCount,
    snoozedCount,
    rescheduledCount,
    totalActualActiveMs,
    feedbackCounts,
  };
}

/**
 * 2. Completion Pattern Analysis (never shames users; requires sufficient sample size).
 */
export function analyzeCompletionPatterns(params: {
  state: SequentialRotationState;
  executions: readonly MissionExecutionRecord[];
  minSampleSize?: number;
}): CompletionPatternReport {
  const minSampleSize = params.minSampleSize ?? 5;
  const assignedTotal = params.state.assignedOccurrenceKeys.length;
  const completedKeys = Object.keys(params.state.completedOccurrences);
  const sufficientData = assignedTotal >= minSampleSize || completedKeys.length >= minSampleSize;

  const assignedByOs: Record<RotationOsId, number> = { study: 0, habit: 0, health: 0 };
  const completedByOs: Record<RotationOsId, number> = { study: 0, habit: 0, health: 0 };

  for (const k of params.state.assignedOccurrenceKeys) {
    const os = k.split(':')[0] as RotationOsId;
    if (os === 'study' || os === 'habit' || os === 'health') assignedByOs[os] += 1;
  }
  for (const k of completedKeys) {
    const os = k.split(':')[0] as RotationOsId;
    if (os === 'study' || os === 'habit' || os === 'health') completedByOs[os] += 1;
  }

  const completionRateByOs: Record<RotationOsId, number | null> = {
    study: assignedByOs.study > 0 ? Math.round((completedByOs.study / assignedByOs.study) * 100) / 100 : null,
    habit: assignedByOs.habit > 0 ? Math.round((completedByOs.habit / assignedByOs.habit) * 100) / 100 : null,
    health: assignedByOs.health > 0 ? Math.round((completedByOs.health / assignedByOs.health) * 100) / 100 : null,
  };

  const repeatedlyDeferredKeys = Object.values(params.state.blockedTasks ?? {})
    .filter((b) => b.skips >= 2)
    .map((b) => b.canonicalKey);

  let estSum = 0;
  let actSum = 0;
  for (const ex of params.executions) {
    if (ex.state === 'completed' && ex.estimatedMinutes && ex.estimatedMinutes > 0 && ex.accumulatedActiveMs > 0) {
      estSum += ex.estimatedMinutes;
      actSum += ex.accumulatedActiveMs / 60_000;
    }
  }

  return {
    sufficientData,
    sampleSize: Math.max(assignedTotal, completedKeys.length),
    minSampleSize,
    insufficientDataReason: sufficientData
      ? null
      : `Need at least ${minSampleSize} tracked missions before drawing pattern conclusions.`,
    completionRateByOs,
    repeatedlyDeferredKeys,
    carryForwardIncompleteCount: params.state.previousDayIncompleteKeys?.length ?? 0,
    subjectDistribution: { ...(params.state.distributionTracker?.bySubject ?? {}) },
    estimatedVsActualRatio: estSum > 0 ? Math.round((actSum / estSum) * 100) / 100 : null,
  };
}

/**
 * 3. Workload Fit Analysis (suggests adjustments; never silently edits limits/durations).
 */
export function analyzeWorkloadFit(params: {
  state: SequentialRotationState;
  sources: RotationSourceDataset;
  queues?: RotationQueueSnapshot;
  executions?: readonly MissionExecutionRecord[];
}): WorkloadFitReport {
  const queues =
    params.queues ?? buildAllRotationQueues(params.sources, params.state.completedOccurrences);
  const allPending = [...queues.study, ...queues.habit, ...queues.health];
  const estimatedPendingMinutes = allPending.reduce(
    (sum, c) => sum + (c.mission.estimatedMinutes ?? 15),
    0
  );
  const availableMinutes =
    typeof params.sources.capacityPolicy?.maxDailyMinutes === 'number'
      ? params.sources.capacityPolicy.maxDailyMinutes
      : null;
  const maxDailyMissions =
    typeof params.sources.capacityPolicy?.maxDailyMissions === 'number'
      ? params.sources.capacityPolicy.maxDailyMissions
      : null;

  const completedWithTime = (params.executions ?? []).filter(
    (e) => e.state === 'completed' && e.accumulatedActiveMs > 0
  );
  const actualAverageMinutes =
    completedWithTime.length > 0
      ? Math.round(
          (completedWithTime.reduce((s, e) => s + e.accumulatedActiveMs / 60_000, 0) /
            completedWithTime.length) *
            10
        ) / 10
      : null;

  const shortfallMinutes =
    availableMinutes !== null && estimatedPendingMinutes > availableMinutes
      ? estimatedPendingMinutes - availableMinutes
      : 0;
  const unrealisticSchedule =
    shortfallMinutes > 0 || (maxDailyMissions !== null && allPending.length > maxDailyMissions * 2);

  const suggestions: string[] = [];
  if (shortfallMinutes > 0) {
    suggestions.push(
      `Pending workload (${estimatedPendingMinutes}m) exceeds configured daily budget (${availableMinutes}m) by ${shortfallMinutes}m; consider deferring lower-priority items or raising your daily budget.`
    );
  }
  if (maxDailyMissions !== null && allPending.length > maxDailyMissions * 2) {
    suggestions.push(
      `Pending queue (${allPending.length} items) is over 2x your daily mission limit (${maxDailyMissions}); consider reviewing recurring schedules.`
    );
  }

  return {
    availableMinutes,
    estimatedPendingMinutes,
    actualAverageMinutes,
    activeCount: params.state.activePointer ? 1 : 0,
    pendingCount: allPending.length,
    maxDailyMissions,
    unrealisticSchedule,
    shortfallMinutes,
    suggestions,
  };
}

/**
 * 4. Repeated Deferral Intelligence (never deletes or auto-completes tasks).
 */
export function analyzeRepeatedDeferrals(params: {
  state: SequentialRotationState;
  sources: RotationSourceDataset;
}): RepeatedDeferralInsight[] {
  const insights: RepeatedDeferralInsight[] = [];
  for (const b of Object.values(params.state.blockedTasks ?? {})) {
    if (b.skips < 2) continue;
    const sourceKey = `${b.sourceOs}:${b.sourceTaskId}`;
    const fb =
      params.state.userFeedbackByKey?.[b.canonicalKey]?.feedback ??
      params.state.userFeedbackByKey?.[sourceKey]?.feedback ??
      null;
    const prereqs = params.sources.prerequisiteSourceKeys?.[sourceKey] ?? [];
    const prerequisitesValid = prereqs.every((pk) =>
      Object.keys(params.state.completedOccurrences).some((ck) => ck.includes(pk))
    );
    const suggestedAction: RepeatedDeferralInsight['suggestedAction'] =
      !prerequisitesValid
        ? 'review_prerequisites'
        : fb === 'too_difficult' || fb === 'need_more_time'
          ? 'split_task'
          : 'reschedule';

    insights.push({
      canonicalKey: b.canonicalKey,
      sourceOs: b.sourceOs,
      sourceTaskId: b.sourceTaskId,
      skipCount: b.skips,
      feedback: fb,
      prerequisitesValid,
      suggestedAction,
      explanation: `Deferred ${b.skips} time(s); suggested action: ${suggestedAction.replace('_', ' ')}.`,
    });
  }
  return insights;
}

/**
 * 5. Goal Outcome Validation (never infers medical improvement from Health OS completions).
 */
export function validateGoalOutcomes(params: {
  state: SequentialRotationState;
  sources: RotationSourceDataset;
}): GoalOutcomeValidationReport {
  const goals = evaluateGoalCoverage(params.sources);
  const completedKeys = Object.keys(params.state.completedOccurrences);
  return {
    activityCompletedCount: completedKeys.length,
    learningProgressGoals: goals.filter((g) => g.sourceOs === 'study').length,
    habitConsistencyGoals: goals.filter((g) => g.sourceOs === 'habit').length,
    healthScheduledCompletions: completedKeys.filter((k) => k.startsWith('health:')).length,
    medicalInferenceAllowed: false,
    goals,
    goalsNeedingAttention: goals.filter((g) => g.isFallingBehind),
  };
}

/**
 * 6. Difficulty & Duration Calibration (strictly requires user approval).
 */
export function calibrateDifficultyAndDuration(params: {
  state: SequentialRotationState;
  executions: readonly MissionExecutionRecord[];
}): CalibrationSuggestion[] {
  const suggestions: CalibrationSuggestion[] = [];
  for (const ex of params.executions) {
    const analytics = buildExecutionDurationAnalytics(ex);
    if (analytics.suggestedEstimateMinutes !== null) {
      suggestions.push({
        canonicalKey: ex.canonicalKey,
        kind: 'duration_revision',
        suggestedMinutes: analytics.suggestedEstimateMinutes,
        reason: `Actual execution averaged ${analytics.actualActiveMinutes}m vs ${analytics.estimatedMinutes}m estimate.`,
        requiresUserApproval: true,
      });
    }
    const fb = params.state.userFeedbackByKey?.[ex.canonicalKey]?.feedback;
    if (fb === 'too_difficult') {
      suggestions.push({
        canonicalKey: ex.canonicalKey,
        kind: 'difficulty_review',
        suggestedMinutes: null,
        reason: 'User flagged task as too difficult; consider breaking into smaller steps.',
        requiresUserApproval: true,
      });
    }
  }
  return suggestions;
}

/**
 * 7. Mission Quality Evaluation (honest evidence-based check, no opaque score).
 */
export function evaluateMissionQuality(params: {
  canonicalKey: string;
  sourceOs: RotationOsId;
  execution?: MissionExecutionRecord | null;
  goalAligned: boolean;
  workloadFit: WorkloadFitReport;
  state: SequentialRotationState;
}): MissionQualityEvaluation {
  const skips = params.state.blockedTasks?.[params.canonicalKey]?.skips ?? 0;
  const fb = params.state.userFeedbackByKey?.[params.canonicalKey]?.feedback ?? null;
  const hasEvidence = Boolean(params.execution || skips > 0 || fb);
  return {
    canonicalKey: params.canonicalKey,
    evaluationStatus: hasEvidence ? 'evaluated' : 'insufficient_evidence',
    goalRelevance: params.goalAligned ? 'aligned' : 'unlinked',
    scheduleSuitability:
      skips >= 2 ? 'deferred_repeatedly' : hasEvidence ? 'suitable' : 'unknown',
    workloadFit:
      params.workloadFit.availableMinutes === null
        ? 'unknown'
        : params.workloadFit.unrealisticSchedule
          ? 'over_budget'
          : 'within_budget',
    prerequisiteCorrect: true,
    userFeedback: fb,
    completionOutcome: params.execution?.state ?? 'untracked',
  };
}

/**
 * 8. Controlled Adaptation (requires explicit user approval; preserves deterministic selection).
 */
export function proposeControlledAdaptation(params: {
  targetPolicyVersion?: string;
  explanation: string;
}): PolicyAdaptationProposal {
  const target = params.targetPolicyVersion ?? CURRENT_MISSION_POLICY_VERSION;
  return {
    proposalId: `prop:${target}:${Date.now()}`,
    targetPolicyVersion: target,
    explanation: params.explanation,
    approved: false,
    approvedAtIso: null,
    requiresUserApproval: true,
  };
}

export function approveControlledAdaptation(params: {
  proposal: PolicyAdaptationProposal;
  userApproved: boolean;
  state: SequentialRotationState;
  sources: RotationSourceDataset;
  nowIso?: string;
}): {
  applied: boolean;
  proposal: PolicyAdaptationProposal;
  state: SequentialRotationState;
} {
  if (!params.userApproved) {
    return { applied: false, proposal: params.proposal, state: params.state };
  }
  const update = applyMissionPolicyUpdate({
    state: params.state,
    sources: params.sources,
    targetPolicyVersion: params.proposal.targetPolicyVersion,
  });
  if (!update.applied) {
    return { applied: false, proposal: params.proposal, state: params.state };
  }
  return {
    applied: true,
    proposal: {
      ...params.proposal,
      approved: true,
      approvedAtIso: params.nowIso || params.sources.nowIso,
    },
    state: update.state,
  };
}

/**
 * 9. User Effectiveness Dashboard (non-shaming, actionable).
 */
export function buildEffectivenessDashboard(params: {
  state: SequentialRotationState;
  sources: RotationSourceDataset;
  executions: readonly MissionExecutionRecord[];
  pendingProposals?: readonly PolicyAdaptationProposal[];
}): EffectivenessDashboardSummary {
  const patterns = analyzeCompletionPatterns({
    state: params.state,
    executions: params.executions,
  });
  const workload = analyzeWorkloadFit({
    state: params.state,
    sources: params.sources,
    executions: params.executions,
  });
  const goalReport = validateGoalOutcomes({
    state: params.state,
    sources: params.sources,
  });
  const deferrals = analyzeRepeatedDeferrals({
    state: params.state,
    sources: params.sources,
  });
  const calibrations = calibrateDifficultyAndDuration({
    state: params.state,
    executions: params.executions,
  });

  const progressingOs = ROTATION_OS_ORDER.filter(
    (os) => (patterns.completionRateByOs[os] ?? 0) > 0
  );

  return {
    progressingOs,
    goalsNeedingAttention: goalReport.goalsNeedingAttention,
    workloadAlert: workload.unrealisticSchedule ? workload.suggestions[0] ?? null : null,
    repeatedlyDeferred: deferrals,
    durationAccuracyNote:
      patterns.estimatedVsActualRatio !== null
        ? `Actual execution averages ${Math.round(patterns.estimatedVsActualRatio * 100)}% of estimated duration.`
        : 'More completed timed sessions are needed to calibrate duration estimates.',
    suggestedAdjustments: calibrations,
    pendingProposals: [...(params.pendingProposals ?? [])],
  };
}
