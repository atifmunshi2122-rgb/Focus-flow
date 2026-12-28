import test from 'node:test';
import assert from 'node:assert/strict';
import type { StudySubject, StudyTopic } from '../src/types/study.ts';
import type { Task } from '../src/types/index.ts';
import {
  analyzeSyllabusWorkload,
  applySyllabusTaskCompletion,
  buildSyllabusOccurrenceId,
  computeSyllabusGoalDashboard,
  deriveTopicThreeDimensionProgress,
  generateSyllabusDailyPlan,
  getSyllabusGoalsStorageKey,
  recoverMissedSyllabusTasks,
  replanSyllabusGoal,
  selectExistingSyllabusTopics,
  type SyllabusCompletionGoal,
} from '../src/lib/study/syllabusCompletionEngine.ts';
import { syncStudyProgressFromTask } from '../src/lib/study/studyTaskIntegration.ts';
import {
  createDefaultPersonalRoutineConfig,
  type PersonalRoutineConfig,
} from '../src/features/dailyMissionEngine/engine/personalRoutineEngine.ts';

const SUBJECTS: StudySubject[] = [
  {
    id: 'sub_dbms',
    userId: 'uid_a',
    code: 'Sub_DBMS',
    name: 'Database Management Systems',
    tierId: 'tier1_sem3',
    totalSubtopics: 4,
    completedSubtopics: 1,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
  {
    id: 'sub_os',
    userId: 'uid_a',
    code: 'Sub_OS',
    name: 'Operating Systems',
    tierId: 'tier1_sem3',
    totalSubtopics: 1,
    completedSubtopics: 0,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
];

function makeTopics(): StudyTopic[] {
  return [
    {
      id: 't1',
      userId: 'uid_a',
      subjectCode: 'Sub_DBMS',
      unit: 'Unit 1',
      topic: 'ER Model',
      subtopic: 'Entities & Keys',
      priority: 'High',
      theory: true,
      practice: true,
      pyq: false,
      revisionCount: 1,
      rowIndex: 1,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 't2',
      userId: 'uid_a',
      subjectCode: 'Sub_DBMS',
      unit: 'Unit 1',
      topic: 'Normalization',
      subtopic: '1NF to 3NF',
      priority: 'High',
      theory: true,
      practice: false,
      pyq: false,
      revisionCount: 0,
      rowIndex: 2,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 't3',
      userId: 'uid_a',
      subjectCode: 'Sub_DBMS',
      unit: 'Unit 2',
      topic: 'Transactions',
      subtopic: 'ACID Properties',
      priority: 'Medium',
      theory: false,
      practice: false,
      pyq: false,
      revisionCount: 0,
      rowIndex: 3,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 't_del',
      userId: 'uid_a',
      subjectCode: 'Sub_DBMS',
      unit: 'Unit 2',
      topic: 'Deleted',
      subtopic: 'Ignored',
      priority: 'Low',
      theory: false,
      practice: false,
      pyq: false,
      revisionCount: 0,
      deletedAt: '2026-12-10T00:00:00Z',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-10T00:00:00Z',
    },
    {
      id: 't_os1',
      userId: 'uid_a',
      subjectCode: 'Sub_OS',
      unit: 'Unit 1',
      topic: 'Scheduling',
      subtopic: 'CPU Scheduling',
      priority: 'High',
      theory: false,
      practice: false,
      pyq: false,
      revisionCount: 0,
      rowIndex: 1,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
}

function makeGoal(overrides?: Partial<SyllabusCompletionGoal>): SyllabusCompletionGoal {
  return {
    id: 'goal_dbms',
    userId: 'uid_a',
    name: 'DBMS Completion',
    scope: 'subject',
    subjectIds: ['sub_dbms'],
    topicIds: ['t1', 't2', 't3'],
    startDate: '2026-12-28',
    targetDate: '2027-01-03',
    availableWeekdays: [1, 2, 3, 4, 5, 6],
    dailyStudyMinutes: 90,
    maxDailyStudyMinutes: 90,
    preferredStudyStartTime: '19:30',
    preferredStudyEndTime: '22:00',
    priority: 'high',
    requirePractice: true,
    requireRevision: true,
    status: 'active',
    createdAt: '2026-12-28T00:00:00Z',
    updatedAt: '2026-12-28T00:00:00Z',
    ...overrides,
  };
}

function makeRoutine(): PersonalRoutineConfig {
  return {
    ...createDefaultPersonalRoutineConfig('Asia/Kolkata'),
    preferredStudyStartTime: '19:30',
    preferredStudyEndTime: '22:00',
    blocks: [
      {
        id: 'college',
        title: 'College',
        category: 'college',
        protectionType: 'hard_block',
        recurrence: 'weekdays',
        weekdays: [1, 2, 3, 4, 5, 6],
        startTime: '09:00',
        endTime: '16:00',
        enabled: true,
      },
      {
        id: 'coaching',
        title: 'Coaching',
        category: 'tuition_coaching',
        protectionType: 'hard_block',
        recurrence: 'weekdays',
        weekdays: [1, 3, 5],
        startTime: '17:00',
        endTime: '19:00',
        enabled: true,
      },
    ],
  };
}

test('1-4. selectExistingSyllabusTopics filters by semester, subject, module, and topics without soft-deleted items', () => {
  const topics = makeTopics();
  const sem = selectExistingSyllabusTopics({
    subjects: SUBJECTS,
    topics,
    scope: 'semester',
    tierId: 'tier1_sem3',
  });
  assert.deepEqual(sem.map((t) => t.id), ['t1', 't2', 't3', 't_os1']);

  const sub = selectExistingSyllabusTopics({
    subjects: SUBJECTS,
    topics,
    scope: 'subject',
    subjectIds: ['sub_dbms'],
  });
  assert.deepEqual(sub.map((t) => t.id), ['t1', 't2', 't3']);

  const mod = selectExistingSyllabusTopics({
    subjects: SUBJECTS,
    topics,
    scope: 'module',
    subjectIds: ['sub_dbms'],
    units: ['Unit 1'],
  });
  assert.deepEqual(mod.map((t) => t.id), ['t1', 't2']);

  const picked = selectExistingSyllabusTopics({
    subjects: SUBJECTS,
    topics,
    scope: 'topics',
    topicIds: ['t3', 't_del'],
  });
  assert.deepEqual(picked.map((t) => t.id), ['t3']);
});

test('5-7. Three independent dimensions exclude completed topics and keep learning/practice/revision separate', () => {
  const topics = makeTopics();
  const goal = makeGoal();

  const s1 = deriveTopicThreeDimensionProgress({ topic: topics[0], goal });
  assert.equal(s1.isFullyComplete, true);
  assert.deepEqual(s1.pendingActivities, []);

  const s2 = deriveTopicThreeDimensionProgress({ topic: topics[1], goal });
  assert.equal(s2.learning, 'learned');
  assert.equal(s2.practice, 'not_started');
  assert.equal(s2.revision, 'not_scheduled');
  assert.equal(s2.isFullyComplete, false);
  assert.deepEqual(s2.pendingActivities, ['practice', 'revision']);

  const afterLearn = applySyllabusTaskCompletion(topics[2], 'learning');
  assert.equal(afterLearn.updatedTopic.theory, true);
  assert.equal(afterLearn.updatedTopic.practice, false);
  assert.equal(afterLearn.updatedTopic.revisionCount, 0);

  const afterPractice = applySyllabusTaskCompletion(afterLearn.updatedTopic, 'practice');
  assert.equal(afterPractice.updatedTopic.theory, true);
  assert.equal(afterPractice.updatedTopic.practice, true);
  assert.equal(afterPractice.updatedTopic.revisionCount, 0);

  const afterRev = applySyllabusTaskCompletion(afterPractice.updatedTopic, 'revision');
  assert.equal(afterRev.updatedTopic.theory, true);
  assert.equal(afterRev.updatedTopic.practice, true);
  assert.equal(afterRev.updatedTopic.revisionCount, 1);
});

test('8-9. generateSyllabusDailyPlan enforces prerequisites and mandatory practice gate', () => {
  const topics = makeTopics();
  const goal = makeGoal({
    prerequisiteMap: { t3: ['t2'] },
    requirePracticeBeforeNextDependent: true,
  });
  const plan = generateSyllabusDailyPlan({
    goal,
    topics,
    routineConfig: makeRoutine(),
    uid: 'uid_a',
  });
  assert.ok(plan.blockedByPrerequisiteTopicIds.includes('t3'));
  assert.equal(plan.tasks.some((t) => t.topicId === 't3'), false);
  assert.equal(plan.tasks.some((t) => t.topicId === 't1'), false); // already complete
  assert.equal(plan.tasks.some((t) => t.topicId === 't2' && t.activityType === 'practice'), true);
});

test('11-16. workload analysis, impossible deadline detection, busy-window respect, and idempotency', () => {
  const topics = makeTopics();
  const impossibleGoal = makeGoal({
    startDate: '2026-12-28',
    targetDate: '2026-12-28',
    dailyStudyMinutes: 60,
    maxDailyStudyMinutes: 60,
  });
  const analysis = analyzeSyllabusWorkload({
    goal: impossibleGoal,
    topics,
    routineConfig: makeRoutine(),
    uid: 'uid_a',
  });
  assert.equal(analysis.completedTopics, 1);
  assert.equal(analysis.inProgressTopics, 1);
  assert.equal(analysis.pendingTopics, 1);
  assert.equal(analysis.feasibility.feasible, false);
  assert.ok(analysis.feasibility.shortfallMinutes > 0);

  const goal = makeGoal();
  const plan1 = generateSyllabusDailyPlan({
    goal,
    topics,
    routineConfig: makeRoutine(),
    uid: 'uid_a',
  });
  for (const t of plan1.tasks) {
    assert.ok((t.startMinute ?? 0) >= 19 * 60 + 30, 'Must never schedule before 19:30 preferred window / during coaching');
    assert.ok((t.endMinute ?? 0) <= 22 * 60, 'Must stay inside preferred study window');
  }

  // Re-run with locked task -> preserved without duplicates
  const lockedTask = { ...plan1.tasks[0], locked: true };
  const plan2 = generateSyllabusDailyPlan({
    goal,
    topics,
    existingTasks: [lockedTask],
    routineConfig: makeRoutine(),
    uid: 'uid_a',
  });
  const occIds = plan2.tasks.map((t) => t.occurrenceId);
  assert.equal(new Set(occIds).size, occIds.length, 'No duplicate occurrence IDs allowed');
  assert.equal(plan2.preservedLockedCount, 1);
});

test('17-19. syncStudyProgressFromTask updates only the matching dimension for tagged tasks', async () => {
  const saved: StudyTopic[] = [];
  const topic: StudyTopic = {
    id: 't_sync',
    userId: 'uid_a',
    subjectCode: 'Sub_DBMS',
    unit: 'Unit 2',
    topic: 'Indexing',
    subtopic: 'B+ Trees',
    priority: 'High',
    theory: false,
    practice: false,
    pyq: false,
    revisionCount: 0,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };

  const learnTask = {
    id: 'task_learn',
    title: '[DBMS] Learn: B+ Trees',
    status: 'completed',
    topicId: 't_sync',
    subjectCode: 'Sub_DBMS',
    estimatedPomodoros: 2,
    completedPomodoros: 2,
    priority: 'high',
    description: '',
    createdAt: '2026-12-28T00:00:00Z',
    updatedAt: '2026-12-28T00:00:00Z',
    activityType: 'learning',
  } as unknown as Task;

  await syncStudyProgressFromTask(
    learnTask,
    [topic],
    SUBJECTS,
    async (t) => {
      saved.push(t as StudyTopic);
      return t as StudyTopic;
    }
  );
  assert.equal(saved.length, 1);
  assert.equal(saved[0].theory, true);
  assert.equal(saved[0].practice, false, 'Completing learning must not auto-complete practice');
  assert.equal(saved[0].revisionCount, 0);

  const revTask = {
    ...learnTask,
    id: 'task_rev',
    title: '[DBMS] Revise: B+ Trees',
    activityType: 'revision',
  } as unknown as Task;

  await syncStudyProgressFromTask(
    revTask,
    [saved[0]],
    SUBJECTS,
    async (t) => {
      saved.push(t as StudyTopic);
      return t as StudyTopic;
    }
  );
  assert.equal(saved[1].theory, true);
  assert.equal(saved[1].revisionCount, 1);
});

test('20-26. missed task recovery, pause/resume, replan, dashboard accuracy, and UID isolation', () => {
  const topics = makeTopics();
  const goal = makeGoal();
  const plan = generateSyllabusDailyPlan({
    goal,
    topics,
    routineConfig: makeRoutine(),
    uid: 'uid_a',
  });

  const missed = recoverMissedSyllabusTasks({
    tasks: plan.tasks,
    todayStr: '2026-12-30',
  });
  assert.ok(missed.newlyMissedCount >= 1);
  const firstMissed = missed.updatedTasks.find((t) => t.status === 'missed');
  assert.ok(firstMissed);
  assert.equal(firstMissed.originalPlannedDate, firstMissed.scheduledDate);

  const paused = replanSyllabusGoal({
    goal,
    patch: { status: 'paused' },
    topics,
    existingTasks: missed.updatedTasks,
  });
  assert.equal(paused.updatedGoal.status, 'paused');

  const dash = computeSyllabusGoalDashboard({
    goal,
    topics,
    tasks: missed.updatedTasks,
  });
  assert.equal(dash.totalTopics, 3);
  assert.equal(dash.fullyCompletedTopics, 1);
  assert.equal(dash.learningCompletedTopics, 2);
  assert.equal(dash.practiceCompletedTopics, 1);
  assert.equal(dash.revisionCompletedTopics, 1);
  assert.equal(dash.overallCompletionPct, 33);
  assert.equal(dash.missedTasksCount, missed.newlyMissedCount);
  assert.ok(dash.explainableRule.includes('Learning + Practice + Revision'));

  assert.notEqual(getSyllabusGoalsStorageKey('uid_a'), getSyllabusGoalsStorageKey('uid_b'));
  assert.equal(
    buildSyllabusOccurrenceId('goal_1', 't2', 'practice'),
    'syl:goal_1:t2:practice'
  );
});
