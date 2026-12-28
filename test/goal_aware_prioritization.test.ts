import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Habit } from '../src/types/index.ts';
import type {
  StudyExam,
  StudyGoal,
  StudyPlanTask,
  StudyRevision,
  StudySubject,
  StudyTopic,
} from '../src/types/study.ts';
import type { UserConfiguredObjective } from '../src/features/dailyMissionEngine/types/missionSource.types.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';
import {
  createInitialRotationState,
  detectWorkloadAndDeadlineConflicts,
  evaluateGoalCoverage,
  recordMissionFeedback,
  resolveSequentialRotation,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';

function makeSubject(code: string): StudySubject {
  return {
    id: `sub_${code}`,
    userId: 'u_goal',
    code,
    name: code,
    tierId: 'tier1_sem3',
    totalSubtopics: 4,
    completedSubtopics: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

function makeTopic(
  id: string,
  subjectCode: string,
  rowIndex: number,
  overrides: Partial<StudyTopic> = {}
): StudyTopic {
  return {
    id,
    userId: 'u_goal',
    subjectCode,
    unit: overrides.unit ?? 'Unit 1',
    topic: overrides.topic ?? `Topic ${id}`,
    subtopic: overrides.subtopic ?? 'Core',
    priority: overrides.priority ?? 'Medium',
    theory: false,
    practice: false,
    pyq: false,
    revisionCount: 0,
    rowIndex,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeGoal(
  id: string,
  subjectCode: string,
  overrides: Partial<StudyGoal> = {}
): StudyGoal {
  return {
    id,
    userId: 'u_goal',
    title: overrides.title ?? `Master ${subjectCode}`,
    description: 'Goal description',
    goalType: 'weekly',
    subjectId: `sub_${subjectCode}`,
    subjectCode,
    targetValue: 10,
    currentValue: 1,
    unit: 'topics',
    startDate: '2026-12-01',
    endDate: '2026-12-10',
    status: 'active',
    priority: 'medium',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
}

function makeSources(overrides: Partial<RotationSourceDataset> = {}): RotationSourceDataset {
  return {
    userId: 'u_goal',
    todayStr: '2026-12-08',
    timezone: 'Asia/Kolkata',
    nowIso: '2026-12-08T09:00:00.000Z',
    studySubjects: [makeSubject('CS101'), makeSubject('MA101')],
    studyTopics: [],
    studyPlanTasks: [],
    studyRevisions: [],
    studyGoals: [],
    studyExams: [],
    habits: [],
    healthObjectives: [],
    ...overrides,
  };
}

describe('Goal-Aware Mission Prioritization Layer', () => {
  it('detects falling-behind goals and prioritizes supporting eligible tasks without breaking Study sequence', () => {
    const tCs1 = makeTopic('t_cs1', 'CS101', 1);
    const tCs2 = makeTopic('t_cs2', 'CS101', 2);
    const tMa1 = makeTopic('t_ma1', 'MA101', 1);

    const sources = makeSources({
      studyTopics: [tCs1, tCs2, tMa1],
      studyGoals: [
        // On track: 8/10
        makeGoal('g_cs', 'CS101', { currentValue: 8, targetValue: 10, endDate: '2026-12-15' }),
        // Falling behind: 1/10 with endDate in 2 days
        makeGoal('g_ma', 'MA101', { currentValue: 1, targetValue: 10, endDate: '2026-12-10' }),
      ],
    });

    const coverage = evaluateGoalCoverage(sources);
    const maGoal = coverage.find((g) => g.subjectCode === 'MA101');
    const csGoal = coverage.find((g) => g.subjectCode === 'CS101');
    assert.ok(maGoal && csGoal);
    assert.equal(maGoal.isFallingBehind, true);
    assert.equal(csGoal.isFallingBehind, false);

    const res = resolveSequentialRotation({
      currentState: createInitialRotationState('u_goal', '2026-12-08'),
      sources,
    });
    assert.equal(res.activeMission?.sourceId, 't_ma1');
    assert.equal(res.transparency?.supportedGoal?.goalId, 'g_ma');
    assert.equal(res.transparency?.supportedGoal?.isFallingBehind, true);
    assert.ok(res.transparency?.whySelected.includes('falling-behind'));

    // Now verify strict sequence inside MA101 is NEVER bypassed even if t_ma2 has High priority
    const tMa2High = makeTopic('t_ma2', 'MA101', 2, { priority: 'High' });
    const seqRes = resolveSequentialRotation({
      currentState: createInitialRotationState('u_goal', '2026-12-08'),
      sources: makeSources({
        studyTopics: [tMa1, tMa2High],
        studyGoals: [makeGoal('g_ma', 'MA101', { currentValue: 1, targetValue: 10 })],
        strictSequenceEnforcement: true,
      }),
    });
    assert.equal(seqRes.activeMission?.sourceId, 't_ma1');
  });

  it('respects paused, cancelled, completed, and deleted goals without discarding tasks or wiping history', () => {
    const tCs1 = makeTopic('t_cs1', 'CS101', 1);
    const tMa1 = makeTopic('t_ma1', 'MA101', 1);

    const pausedGoal = makeGoal('g_cs', 'CS101', { status: 'paused', currentValue: 0 });
    const cancelledGoal = makeGoal('g_ma', 'MA101', { status: 'cancelled', currentValue: 0 });
    const deletedGoal = makeGoal('g_del', 'CS101', {
      status: 'active',
      deletedAt: '2026-12-07T00:00:00.000Z',
    });

    const sources = makeSources({
      studyTopics: [tCs1, tMa1],
      studyGoals: [pausedGoal, cancelledGoal, deletedGoal],
    });

    const coverage = evaluateGoalCoverage(sources);
    assert.equal(coverage.some((g) => g.goalId === 'g_del'), false);
    assert.equal(
      coverage.find((g) => g.goalId === 'g_cs')?.status,
      'paused'
    );
    assert.equal(
      coverage.find((g) => g.goalId === 'g_ma')?.status,
      'cancelled'
    );

    const initialState = createInitialRotationState('u_goal', '2026-12-08');
    const stateWithHistory = {
      ...initialState,
      completedOccurrences: { 'study:topic:t_prev:once': '2026-12-08T08:00:00.000Z' },
    };

    const res = resolveSequentialRotation({
      currentState: stateWithHistory,
      sources,
    });
    // Tasks are still available and completion history is preserved
    assert.ok(res.activeMission);
    assert.equal(
      res.state.completedOccurrences['study:topic:t_prev:once'],
      '2026-12-08T08:00:00.000Z'
    );
    assert.equal(res.transparency?.supportedGoal, null);
  });

  it('applies deadline and exam urgency deterministically without inventing deadlines or picking ineligible tasks', () => {
    const t1 = makeTopic('t_1', 'CS101', 1);
    const t2 = makeTopic('t_2', 'MA101', 1);
    const exam: StudyExam = {
      id: 'ex_1',
      userId: 'u_goal',
      title: 'Math Midterm',
      examType: 'midterm',
      subjectIds: ['MA101'],
      examDate: '2026-12-09', // tomorrow
      startTime: '10:00',
      durationMinutes: 90,
      totalMarks: 100,
      obtainedMarks: null,
      syllabusTopicIds: ['t_2'],
      preparationStatus: 'preparing',
      resultStatus: 'pending',
      notes: '',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      deletedAt: null,
    };

    const res = resolveSequentialRotation({
      currentState: createInitialRotationState('u_goal', '2026-12-08'),
      sources: makeSources({
        studyTopics: [t1, t2],
        studyExams: [exam],
      }),
    });
    assert.equal(res.activeMission?.sourceId, 't_2');
    // Does not invent artificial dueDate on t_1 when none exists
    const t1QueueItem = res.queues.study.find((c) => c.identity.sourceRecordId === 't_1');
    assert.equal(t1QueueItem?.mission.dueDate ?? null, null);
  });

  it('balances Study subject distribution among independently eligible topics while preserving mandatory sequence', () => {
    const tCs1 = makeTopic('t_cs1', 'CS101', 1, { unit: 'Unit A' });
    const tMa1 = makeTopic('t_ma1', 'MA101', 1, { unit: 'Unit B' });

    const baseState = createInitialRotationState('u_goal', '2026-12-08');
    const stateAfterCs = {
      ...baseState,
      distributionTracker: {
        bySubject: { CS101: 2 },
        byChapter: { 'Unit A': 2 },
        consecutiveSubject: { subjectCode: 'CS101', count: 1 },
        consecutiveCategory: { category: 'study', count: 1 },
      },
    };

    const res = resolveSequentialRotation({
      currentState: stateAfterCs,
      sources: makeSources({
        studyTopics: [tCs1, tMa1],
        studyDistributionPolicy: { maxConsecutiveSameSubject: 1 },
      }),
    });
    assert.equal(res.activeMission?.sourceId, 't_ma1');
    assert.equal(res.state.distributionTracker?.bySubject.MA101, 1);
    assert.equal(res.state.distributionTracker?.byChapter['Unit B'], 1);
  });

  it('uses existing StudyRevision difficulty without inventing difficulty or inferring mastery from one stage', () => {
    const tEasy = makeTopic('t_easy', 'CS101', 1, { theory: true }); // partially done, not mastered
    const tHard = makeTopic('t_hard', 'MA101', 1);

    const revEasy: StudyRevision = {
      id: 'rev_1',
      userId: 'u_goal',
      topicId: 't_easy',
      subjectCode: 'CS101',
      topicTitle: 'Easy Topic',
      lastStudiedAt: '2026-12-05',
      nextRevisionAt: '2026-12-08',
      intervalDays: 3,
      repetition: 1,
      difficulty: 'easy',
      status: 'due',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    };
    const revHard: StudyRevision = {
      ...revEasy,
      id: 'rev_2',
      topicId: 't_hard',
      subjectCode: 'MA101',
      topicTitle: 'Hard Topic',
      difficulty: 'hard',
    };

    const res = resolveSequentialRotation({
      currentState: createInitialRotationState('u_goal', '2026-12-08'),
      sources: makeSources({
        studyTopics: [tHard, tEasy],
        studyRevisions: [revHard, revEasy],
        difficultyPreference: 'easy_first',
      }),
    });
    assert.equal(res.activeMission?.sourceId, 'rev_1');
    // Partial topic (theory=true, practice=false, pyq=false) is still eligible & not treated as mastered
    assert.equal(
      res.queues.study.some((c) => c.identity.sourceRecordId === 't_easy'),
      true
    );
  });

  it('records all 5 user feedback states without completing or deleting the source task', () => {
    const t1 = makeTopic('t_fb', 'CS101', 1);
    const sources = makeSources({ studyTopics: [t1] });
    let state = createInitialRotationState('u_goal', '2026-12-08');

    const kinds = [
      'too_difficult',
      'too_easy',
      'wrong_time',
      'not_relevant',
      'need_more_time',
    ] as const;

    for (const feedback of kinds) {
      state = recordMissionFeedback({
        currentState: state,
        userId: 'u_goal',
        todayStr: '2026-12-08',
        canonicalKey: 'study:topic:t_fb:once',
        sourceOs: 'study',
        sourceRecordId: 't_fb',
        feedback,
        nowIso: '2026-12-08T09:05:00.000Z',
      });
      const rec = state.userFeedbackByKey?.['study:topic:t_fb:once'];
      assert.equal(rec?.feedback, feedback);
      // Never completes the source task
      assert.equal(Object.keys(state.completedOccurrences).length, 0);
    }

    // Source topic still exists and remains eligible in future resolution
    const res = resolveSequentialRotation({ currentState: state, sources });
    assert.equal(res.activeMission?.sourceId, 't_fb');
  });

  it('enforces deterministic mission variety across categories when configured', () => {
    const p1: StudyPlanTask = {
      id: 'pt_1',
      userId: 'u_goal',
      planId: 'plan_1',
      subjectId: 'sub_MA101',
      topicId: null,
      title: 'Math Drill',
      description: '',
      scheduledDate: '2026-12-08',
      startTime: null,
      endTime: null,
      estimatedMinutes: 25,
      actualMinutes: 0,
      priority: 'medium',
      status: 'pending',
      completedAt: null,
      createdAt: '2026-12-08T08:00:00.000Z',
      updatedAt: '2026-12-08T08:00:00.000Z',
      deletedAt: null,
    };
    const h1: Habit = {
      id: 'hab_1',
      userId: 'u_goal',
      title: 'Deep Focus Habit',
      category: 'productivity',
      color: '#10b981',
      frequency: 'daily',
      targetDaysPerWeek: 7,
      completedDates: [],
      bestStreakDays: 0,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    const health1: UserConfiguredObjective = {
      id: 'hl_1',
      userId: 'u_goal',
      kind: 'health',
      title: 'Evening Walk',
      schedule: 'daily',
      estimatedMinutes: 20,
      completedDates: [],
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };

    const state = createInitialRotationState('u_goal', '2026-12-08');
    const sources = makeSources({
      studyPlanTasks: [p1],
      habits: [h1],
      healthObjectives: [health1],
      varietyPolicy: { maxConsecutiveSameCategory: 1 },
    });

    const r1 = resolveSequentialRotation({ currentState: state, sources });
    const r2 = resolveSequentialRotation({ currentState: state, sources });
    // Deterministic: identical input produces identical output
    assert.equal(r1.activeMission?.sourceId, r2.activeMission?.sourceId);
    assert.ok(r1.transparency?.expectedNextTask);
    assert.ok(Array.isArray(r1.transparency?.deferredCompetitors));
  });

  it('detects workload and deadline conflicts, preserves highest-priority eligible work, and explains overflow', () => {
    const due1: StudyPlanTask = {
      id: 'due_1',
      userId: 'u_goal',
      planId: 'plan_1',
      subjectId: 'sub_CS101',
      topicId: null,
      title: 'Urgent Assignment',
      description: '',
      scheduledDate: '2026-12-08',
      startTime: null,
      endTime: null,
      estimatedMinutes: 45,
      actualMinutes: 0,
      priority: 'high',
      status: 'pending',
      completedAt: null,
      createdAt: '2026-12-08T08:00:00.000Z',
      updatedAt: '2026-12-08T08:00:00.000Z',
      deletedAt: null,
    };
    const due2: StudyPlanTask = {
      ...due1,
      id: 'due_2',
      title: 'Secondary Assignment',
      estimatedMinutes: 45,
      priority: 'medium',
      createdAt: '2026-12-08T08:05:00.000Z',
    };

    const state = createInitialRotationState('u_goal', '2026-12-08');
    const sources = makeSources({
      studyPlanTasks: [due1, due2],
      capacityPolicy: { maxDailyMinutes: 50 },
    });

    const res = resolveSequentialRotation({ currentState: state, sources });
    assert.equal(res.activeMission?.sourceId, 'due_1');
    assert.equal(res.transparency?.workloadConflict?.conflictDetected, true);
    assert.equal(res.transparency?.workloadConflict?.shortfallMinutes, 40);
    assert.ok(res.transparency?.workloadConflict?.explanation);

    const directReport = detectWorkloadAndDeadlineConflicts({
      queues: res.queues,
      state,
      sources,
    });
    assert.equal(directReport.conflictDetected, true);
    assert.equal(directReport.preservedCount, 1);
    assert.equal(directReport.deferredItems.length, 1);
  });
});
