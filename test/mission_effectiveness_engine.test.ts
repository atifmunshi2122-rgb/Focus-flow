import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { StudyGoal, StudySubject, StudyTopic } from '../src/types/study.ts';
import type { DailyMission } from '../src/features/dailyMissionEngine/types/mission.types.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';
import {
  createInitialRotationState,
  resolveSequentialRotation,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import {
  completeMissionExecution,
  createAssignedExecutionRecord,
  startMissionExecution,
} from '../src/features/dailyMissionEngine/engine/missionExecutionManager.ts';
import {
  analyzeCompletionPatterns,
  analyzeRepeatedDeferrals,
  analyzeWorkloadFit,
  approveControlledAdaptation,
  buildEffectivenessDashboard,
  calibrateDifficultyAndDuration,
  computeMissionOutcomeMetrics,
  evaluateMissionQuality,
  proposeControlledAdaptation,
  validateGoalOutcomes,
} from '../src/features/dailyMissionEngine/engine/missionEffectivenessEngine.ts';

function makeMission(id: string, estimatedMinutes = 25): DailyMission {
  return {
    missionId: `study_topic:${id}`,
    sourceType: 'study_topic',
    sourceId: id,
    sourceSubId: null,
    userId: 'u_eff',
    title: `Topic ${id}`,
    description: 'Core',
    category: 'study',
    priority: 'P1',
    priorityRank: 1,
    importanceScore: 20,
    status: 'pending',
    isRecurring: false,
    scheduledDate: '2026-12-28',
    dueDate: '2026-12-28',
    isOverdue: false,
    isDueToday: true,
    isImportant: true,
    estimatedMinutes,
    progress: { current: 0, target: 1, percent: 0 },
    completionAction: {
      kind: 'complete_study_topic_stage',
      sourceId: id,
      sourceSubId: null,
      canQuickComplete: true,
      label: 'Complete',
    },
    navigationTarget: { tab: 'study' },
    rewardReference: null,
    completedAt: null,
    createdAt: '2026-12-28T08:00:00.000Z',
    updatedAt: '2026-12-28T08:00:00.000Z',
  };
}

function makeSources(overrides: Partial<RotationSourceDataset> = {}): RotationSourceDataset {
  const subj: StudySubject = {
    id: 'sub_CS101',
    userId: 'u_eff',
    code: 'CS101',
    name: 'CS101',
    tierId: 'tier1_sem3',
    totalSubtopics: 4,
    completedSubtopics: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const topics: StudyTopic[] = [1, 2, 3].map((i) => ({
    id: `t_${i}`,
    userId: 'u_eff',
    subjectCode: 'CS101',
    unit: 'Unit 1',
    topic: `Topic ${i}`,
    subtopic: 'Core',
    priority: 'Medium',
    theory: false,
    practice: false,
    pyq: false,
    revisionCount: 0,
    rowIndex: i,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  }));
  const goal: StudyGoal = {
    id: 'g_cs',
    userId: 'u_eff',
    title: 'Complete CS101',
    description: '',
    goalType: 'weekly',
    subjectId: 'sub_CS101',
    subjectCode: 'CS101',
    targetValue: 10,
    currentValue: 1,
    unit: 'topics',
    startDate: '2026-12-01',
    endDate: '2026-12-30',
    status: 'active',
    priority: 'medium',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: null,
  };
  return {
    userId: 'u_eff',
    todayStr: '2026-12-28',
    timezone: 'Asia/Kolkata',
    nowIso: '2026-12-28T09:00:00.000Z',
    studySubjects: [subj],
    studyTopics: topics,
    studyPlanTasks: [],
    studyRevisions: [],
    studyGoals: [goal],
    habits: [],
    healthObjectives: [],
    capacityPolicy: { maxDailyMissions: 5, maxDailyMinutes: 40 },
    ...overrides,
  };
}

describe('Mission Effectiveness & Continuous Improvement Engine', () => {
  it('1. computes accurate outcome metrics and guards against insufficient historical data', () => {
    const state = {
      ...createInitialRotationState('u_eff', '2026-12-28'),
      assignedOccurrenceKeys: ['study:t_1:topic_stage:theory'],
      completedOccurrences: { 'study:t_1:topic_stage:theory': '2026-12-28T09:30:00.000Z' },
    };
    const exec = completeMissionExecution(
      startMissionExecution(
        createAssignedExecutionRecord({
          userId: 'u_eff',
          mission: makeMission('t_1', 25),
          canonicalKey: 'study:t_1:topic_stage:theory',
          sourceOs: 'study',
          nowIso: '2026-12-28T09:00:00.000Z',
        }),
        { nowIso: '2026-12-28T09:00:00.000Z' }
      ),
      { sourceConfirmed: true, nowIso: '2026-12-28T09:40:00.000Z' }
    );

    const metrics = computeMissionOutcomeMetrics({ state, executions: [exec] });
    assert.equal(metrics.assignedCount, 1);
    assert.equal(metrics.startedCount, 1);
    assert.equal(metrics.completedCount, 1);
    assert.equal(metrics.totalActualActiveMs, 2_400_000);

    const patterns = analyzeCompletionPatterns({ state, executions: [exec], minSampleSize: 5 });
    assert.equal(patterns.sufficientData, false);
    assert.ok(patterns.insufficientDataReason);
  });

  it('2. detects repeated deferrals, workload mismatches, and duration calibration suggestions without mutating tasks', () => {
    const state = {
      ...createInitialRotationState('u_eff', '2026-12-28'),
      blockedTasks: {
        'study:t_2:topic_stage:theory': {
          canonicalKey: 'study:t_2:topic_stage:theory',
          sourceOs: 'study' as const,
          sourceTaskId: 't_2',
          blockCategory: 'schedule' as const,
          skips: 3,
          blocks: 0,
          failedAssignments: 0,
          lastAttemptAt: '2026-12-28T08:00:00.000Z',
          cooldownUntilIso: null,
          reason: 'Skipped 3 times',
        },
      },
      userFeedbackByKey: {
        'study:t_2:topic_stage:theory': {
          canonicalKey: 'study:t_2:topic_stage:theory',
          sourceOs: 'study' as const,
          sourceRecordId: 't_2',
          feedback: 'too_difficult' as const,
          recordedAt: '2026-12-28T08:05:00.000Z',
        },
      },
    };
    const sources = makeSources();

    const deferrals = analyzeRepeatedDeferrals({ state, sources });
    assert.equal(deferrals.length, 1);
    assert.equal(deferrals[0].suggestedAction, 'split_task');

    const workload = analyzeWorkloadFit({ state, sources });
    assert.equal(workload.unrealisticSchedule, true);
    assert.ok(workload.shortfallMinutes > 0);
    assert.ok(workload.suggestions.length >= 1);

    const exec = completeMissionExecution(
      startMissionExecution(
        createAssignedExecutionRecord({
          userId: 'u_eff',
          mission: makeMission('t_2', 20),
          canonicalKey: 'study:t_2:topic_stage:theory',
          sourceOs: 'study',
          nowIso: '2026-12-28T09:00:00.000Z',
        }),
        { nowIso: '2026-12-28T09:00:00.000Z' }
      ),
      { sourceConfirmed: true, nowIso: '2026-12-28T09:35:00.000Z' }
    );
    const calibrations = calibrateDifficultyAndDuration({ state, executions: [exec] });
    assert.equal(calibrations.length, 2);
    assert.equal(calibrations.every((c) => c.requiresUserApproval), true);

    const quality = evaluateMissionQuality({
      canonicalKey: 'study:t_2:topic_stage:theory',
      sourceOs: 'study',
      execution: exec,
      goalAligned: true,
      workloadFit: workload,
      state,
    });
    assert.equal(quality.evaluationStatus, 'evaluated');
    assert.equal(quality.scheduleSuitability, 'deferred_repeatedly');
  });

  it('3. validates goal outcomes without medical inference, requires user approval for adaptation, and preserves determinism', () => {
    const sources = makeSources();
    const state = {
      ...createInitialRotationState('u_eff', '2026-12-28'),
      completedOccurrences: { 'health:hl_1:2026-12-28': '2026-12-28T08:00:00.000Z' },
    };
    const goalReport = validateGoalOutcomes({ state, sources });
    assert.equal(goalReport.healthScheduledCompletions, 1);
    assert.equal(goalReport.medicalInferenceAllowed, false);
    assert.equal(goalReport.goalsNeedingAttention.length, 1);

    const proposal = proposeControlledAdaptation({
      targetPolicyVersion: '2.0.0',
      explanation: 'Enable goal-aware balancing',
    });
    assert.equal(proposal.approved, false);
    const denied = approveControlledAdaptation({
      proposal,
      userApproved: false,
      state,
      sources,
    });
    assert.equal(denied.applied, false);

    const approved = approveControlledAdaptation({
      proposal,
      userApproved: true,
      state,
      sources,
    });
    assert.equal(approved.applied, true);
    assert.equal(approved.proposal.approved, true);

    // Deterministic selection & history remain untouched after running dashboard analytics
    const beforePick = resolveSequentialRotation({ currentState: state, sources });
    const dashboard = buildEffectivenessDashboard({ state, sources, executions: [] });
    const afterPick = resolveSequentialRotation({ currentState: state, sources });

    assert.ok(dashboard.workloadAlert);
    assert.equal(beforePick.activeMission?.missionId, afterPick.activeMission?.missionId);
    assert.deepEqual(state.completedOccurrences, {
      'health:hl_1:2026-12-28': '2026-12-28T08:00:00.000Z',
    });
  });
});
