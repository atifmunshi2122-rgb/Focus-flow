import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Habit } from '../src/types/index.ts';
import type { StudyExam, StudySubject, StudyTopic } from '../src/types/study.ts';
import type { UserConfiguredObjective } from '../src/features/dailyMissionEngine/types/missionSource.types.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';
import {
  createInitialRotationState,
  mergeRotationStatesMonotonic,
  resolveSequentialRotation,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import {
  buildDeterministicWeightedOsSequence,
  createMissionModeProfile,
  resolveMissionWithMode,
  switchMissionModeSafely,
  validateMissionModeProfile,
} from '../src/features/dailyMissionEngine/engine/missionModes.ts';

function makeSources(overrides: Partial<RotationSourceDataset> = {}): RotationSourceDataset {
  const subj: StudySubject = {
    id: 'sub_CS101',
    userId: 'u_mode',
    code: 'CS101',
    name: 'CS101',
    tierId: 'tier1_sem3',
    totalSubtopics: 4,
    completedSubtopics: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const topics: StudyTopic[] = [1, 2].map((i) => ({
    id: `t_m${i}`,
    userId: 'u_mode',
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
  const habit: Habit = {
    id: 'h_m1',
    userId: 'u_mode',
    title: 'Daily Habit',
    category: 'learning',
    color: '#10b981',
    frequency: 'daily',
    targetDaysPerWeek: 7,
    completedDates: [],
    bestStreakDays: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const health: UserConfiguredObjective = {
    id: 'hl_m1',
    userId: 'u_mode',
    kind: 'health',
    title: 'Walk 20m',
    schedule: 'daily',
    estimatedMinutes: 20,
    completedDates: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const exam: StudyExam = {
    id: 'ex_m1',
    userId: 'u_mode',
    title: 'CS Midterm',
    examType: 'midterm',
    subjectIds: ['CS101'],
    examDate: '2026-12-30',
    startTime: '10:00',
    durationMinutes: 90,
    totalMarks: 100,
    obtainedMarks: null,
    syllabusTopicIds: ['t_m1'],
    preparationStatus: 'preparing',
    resultStatus: 'pending',
    notes: '',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: null,
  };
  return {
    userId: 'u_mode',
    todayStr: '2026-12-28',
    timezone: 'Asia/Kolkata',
    nowIso: '2026-12-28T09:00:00.000Z',
    studySubjects: [subj],
    studyTopics: topics,
    studyPlanTasks: [],
    studyRevisions: [],
    studyExams: [exam],
    habits: [habit],
    healthObjectives: [health],
    capacityPolicy: { maxDailyMissions: 6, maxDailyMinutes: 180 },
    ...overrides,
  };
}

describe('Mission Modes & Configurable Rotation Profiles', () => {
  it('1. supports all 7 mission modes with deterministic weighted rotation and starvation protection', () => {
    const seqBalanced = buildDeterministicWeightedOsSequence({ study: 1, habit: 1, health: 1 });
    assert.deepEqual(seqBalanced, ['study', 'habit', 'health']);

    const seqStudyFocus = buildDeterministicWeightedOsSequence({ study: 3, habit: 1, health: 1 });
    assert.equal(seqStudyFocus.length, 5);
    assert.equal(seqStudyFocus.filter((x) => x === 'study').length, 3);

    const sources = makeSources();
    const state = createInitialRotationState('u_mode', '2026-12-28');

    const modes = [
      createMissionModeProfile({ modeId: 'balanced' }),
      createMissionModeProfile({ modeId: 'study_focus' }),
      createMissionModeProfile({ modeId: 'exam_preparation' }),
      createMissionModeProfile({ modeId: 'recovery' }),
      createMissionModeProfile({ modeId: 'high_performance' }),
      createMissionModeProfile({ modeId: 'single_os_focus', focusedOs: 'health' }),
      createMissionModeProfile({
        modeId: 'custom',
        customWeights: { study: 2, habit: 2, health: 1 },
        customCapacity: { maxDailyMissions: 4, maxDailyMinutes: 120 },
      }),
    ];

    for (const profile of modes) {
      assert.equal(validateMissionModeProfile(profile).valid, true);
      const rA = resolveMissionWithMode({ currentState: state, sources, profile, cycleStep: 0 });
      const rB = resolveMissionWithMode({ currentState: state, sources, profile, cycleStep: 0 });
      // Deterministic for identical inputs
      assert.equal(
        rA.resolution.activeMission?.missionId,
        rB.resolution.activeMission?.missionId
      );
      if (profile.modeId === 'exam_preparation') {
        assert.equal(rA.examModeActive, true);
      }
      if (profile.modeId === 'single_os_focus') {
        assert.equal(rA.selectedCycleOs, 'health');
        assert.equal(rA.resolution.activeMission?.sourceId, 'hl_m1');
      }
    }

    // Starvation protection yields when consecutiveSameOsCount >= threshold
    const studyFocus = createMissionModeProfile({ modeId: 'study_focus' });
    const starved = resolveMissionWithMode({
      currentState: state,
      sources,
      profile: studyFocus,
      cycleStep: 0,
      consecutiveSameOsCount: studyFocus.starvationThreshold,
    });
    assert.equal(starved.starvationProtected, true);
    assert.equal(starved.selectedCycleOs, 'habit');
  });

  it('2. switches modes safely without replacing an active mission or losing history/cursors', () => {
    const sources = makeSources();
    const initial = {
      ...createInitialRotationState('u_mode', '2026-12-28'),
      completedOccurrences: { 'habit:h_m1:2026-12-27': '2026-12-27T10:00:00.000Z' },
    };
    const r1 = resolveSequentialRotation({ currentState: initial, sources });
    assert.equal(r1.activeMission?.sourceId, 't_m1');

    const examProfile = createMissionModeProfile({ modeId: 'exam_preparation' });
    const switched = switchMissionModeSafely({
      state: r1.state,
      fromMode: 'balanced',
      toProfile: examProfile,
      nowIso: '2026-12-28T09:10:00.000Z',
    });
    assert.equal(switched.ok, true);
    assert.equal(switched.activeMissionPreserved, true);
    assert.equal(switched.appliesTo, 'future_unassigned_missions');
    assert.equal(switched.state.activePointer?.sourceRecordId, 't_m1');
    assert.ok(switched.state.completedOccurrences['habit:h_m1:2026-12-27']);

    // Resolving after mode switch still retains active mission until completed/released
    const r2 = resolveMissionWithMode({
      currentState: switched.state,
      sources,
      profile: examProfile,
    });
    assert.equal(r2.resolution.activeMission?.sourceId, 't_m1');
  });

  it('3. enforces empty queues, workload guardrails, and multi-device monotonic sync', () => {
    const emptySources = makeSources({
      studyTopics: [],
      habits: [],
      healthObjectives: [],
    });
    const recovery = createMissionModeProfile({ modeId: 'recovery' });
    const emptyRes = resolveMissionWithMode({
      currentState: createInitialRotationState('u_mode', '2026-12-28'),
      sources: emptySources,
      profile: recovery,
    });
    assert.equal(emptyRes.resolution.activeMission, null);

    // Invalid custom profile rejected cleanly
    const invalidCustom = createMissionModeProfile({
      modeId: 'custom',
      customWeights: { study: 0, habit: 0, health: 0 },
    });
    assert.equal(validateMissionModeProfile(invalidCustom).valid, false);

    // Multi-device monotonic merge compatibility
    const sources = makeSources();
    const devA = resolveMissionWithMode({
      currentState: createInitialRotationState('u_mode', '2026-12-28'),
      sources,
      profile: recovery,
    }).resolution.state;
    const devB = switchMissionModeSafely({
      state: devA,
      fromMode: 'recovery',
      toProfile: createMissionModeProfile({ modeId: 'high_performance' }),
    }).state;
    const merged = mergeRotationStatesMonotonic(devA, devB);
    assert.equal(merged.version, devB.version);
  });
});
