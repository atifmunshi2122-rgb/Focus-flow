import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CrossModuleCompletionCoordinator,
  buildCanonicalCompletionId,
  computeSafeCompensatingRewardDelta,
  computeSubjectCompletedSubtopics,
  reconcileStudyProgressOnTaskReopen,
  resolveRecurringOccurrenceKey,
  syncLinkedTasksFromStudyTopic,
  syncTaskAndStudyLifecycle,
} from '../src/lib/crossModuleSync.ts';
import type { Task } from '../src/types/index.ts';
import type { StudySubject, StudyTopic } from '../src/types/study.ts';

function makeTask(overrides: Partial<Task> & { topicId?: string; activityType?: string }): Task {
  return {
    id: 'task-1',
    userId: 'uid-a',
    title: 'Solve Graph DP',
    status: 'todo',
    priority: 'medium',
    dueDate: '2026-12-29',
    createdAt: '2026-12-28T10:00:00.000Z',
    updatedAt: '2026-12-28T10:00:00.000Z',
    ...overrides,
  } as Task;
}

function makeTopic(overrides: Partial<StudyTopic>): StudyTopic {
  return {
    id: 'topic-1',
    userId: 'uid-a',
    subjectCode: 'CS101',
    topic: 'Algorithms',
    subtopic: 'Graph DP',
    theory: false,
    practice: false,
    pyq: false,
    revisionCount: 0,
    updatedAt: '2026-12-28T10:00:00.000Z',
    ...overrides,
  } as StudyTopic;
}

function makeSubject(overrides: Partial<StudySubject>): StudySubject {
  return {
    id: 'subj-1',
    userId: 'uid-a',
    code: 'CS101',
    name: 'Computer Science',
    totalSubtopics: 2,
    completedSubtopics: 0,
    updatedAt: '2026-12-28T10:00:00.000Z',
    ...overrides,
  } as StudySubject;
}

test('1. Unrelated normal task never modifies Study OS, while linked task syncs Topic & Subject and supports undo/reopen', async () => {
  const topics = [makeTopic({ id: 't-1' }), makeTopic({ id: 't-2', subtopic: 'Trees' })];
  const subjects = [makeSubject({ totalSubtopics: 2, completedSubtopics: 0 })];

  // Unrelated task
  const unrelated = makeTask({ id: 'normal-1', status: 'completed' });
  const unrelatedRes = await syncTaskAndStudyLifecycle({
    uid: 'uid-a',
    task: unrelated,
    previousStatus: 'todo',
    allTopics: topics,
    allSubjects: subjects,
    topicSaver: async (t) => t as StudyTopic,
    subjectSaver: async (s) => s as StudySubject,
  });
  assert.equal(unrelatedRes.updatedTopicIds.length, 0);
  assert.equal(subjects[0].completedSubtopics, 0);

  // Linked task completion
  const savedTopics: StudyTopic[] = [...topics];
  const savedSubjects: StudySubject[] = [...subjects];
  const linked = makeTask({ id: 'linked-1', status: 'completed', topicId: 't-1' });
  const compRes = await syncTaskAndStudyLifecycle({
    uid: 'uid-a',
    task: linked,
    previousStatus: 'todo',
    allTopics: savedTopics,
    allSubjects: savedSubjects,
    topicSaver: async (t) => {
      const full = t as StudyTopic;
      const idx = savedTopics.findIndex((x) => x.id === full.id);
      if (idx >= 0) savedTopics[idx] = full;
      return full;
    },
    subjectSaver: async (s) => {
      const full = s as StudySubject;
      const idx = savedSubjects.findIndex((x) => x.code === full.code);
      if (idx >= 0) savedSubjects[idx] = full;
      return full;
    },
  });
  assert.deepEqual(compRes.updatedTopicIds, ['t-1']);
  assert.equal(savedTopics[0].theory, true);
  assert.equal(savedTopics[0].practice, true);
  // Only 1 of 2 subtopics is complete -> Subject completedSubtopics = 1 (not 2)
  assert.equal(savedSubjects[0].completedSubtopics, 1);

  // Reopen / Undo linked task -> reconciles Topic & Subject back to 0
  const reopened = { ...linked, status: 'todo' as const };
  const reopenRes = await reconcileStudyProgressOnTaskReopen({
    task: reopened,
    allTopics: savedTopics,
    allSubjects: savedSubjects,
    topicSaver: async (t) => {
      const full = t as StudyTopic;
      const idx = savedTopics.findIndex((x) => x.id === full.id);
      if (idx >= 0) savedTopics[idx] = full;
      return full;
    },
    subjectSaver: async (s) => {
      const full = s as StudySubject;
      const idx = savedSubjects.findIndex((x) => x.code === full.code);
      if (idx >= 0) savedSubjects[idx] = full;
      return full;
    },
  });
  assert.deepEqual(reopenRes.updatedTopicIds, ['t-1']);
  assert.equal(savedTopics[0].theory, false);
  assert.equal(savedTopics[0].practice, false);
  assert.equal(savedSubjects[0].completedSubtopics, 0);
  assert.equal(computeSubjectCompletedSubtopics('CS101', savedTopics), 0);
});

test('2. Bidirectional Study Topic -> Linked Task sync updates linked tasks and prevents ping-pong loops', async () => {
  const masteredTopic = makeTopic({ id: 't-1', theory: true, practice: true });
  const tasks = [
    makeTask({ id: 'linked-task', status: 'todo', topicId: 't-1' }),
    makeTask({ id: 'unrelated-task', status: 'todo' }),
  ];
  const updatedCalls: Array<{ id: string; status: string }> = [];

  const updatedIds = await syncLinkedTasksFromStudyTopic({
    topic: masteredTopic,
    tasks,
    updateTaskFn: async (id, patch) => {
      updatedCalls.push({ id, status: String(patch.status) });
    },
  });

  assert.deepEqual(updatedIds, ['linked-task']);
  assert.deepEqual(updatedCalls, [{ id: 'linked-task', status: 'completed' }]);
});

test('3. Recurring task occurrence isolation & UID partitioning', () => {
  const monTask = makeTask({
    id: 'rec-1',
    recurrence: 'daily',
    dueDate: '2026-12-28',
  });
  const tueTask = makeTask({
    id: 'rec-1',
    recurrence: 'daily',
    dueDate: '2026-12-29',
  });

  const monKey = resolveRecurringOccurrenceKey(monTask);
  const tueKey = resolveRecurringOccurrenceKey(tueTask);
  assert.equal(monKey, '2026-12-28');
  assert.equal(tueKey, '2026-12-29');

  const monId = buildCanonicalCompletionId({
    uid: 'uid-a',
    entityType: 'task',
    entityId: 'rec-1',
    occurrenceKey: monKey,
  });
  const tueId = buildCanonicalCompletionId({
    uid: 'uid-a',
    entityType: 'task',
    entityId: 'rec-1',
    occurrenceKey: tueKey,
  });
  const otherUserId = buildCanonicalCompletionId({
    uid: 'uid-b',
    entityType: 'task',
    entityId: 'rec-1',
    occurrenceKey: monKey,
  });

  assert.notEqual(monId.eventId, tueId.eventId);
  assert.notEqual(monId.eventId, otherUserId.eventId);
});

test('4. Concurrency, stale snapshot rejection, and retry recovery after failure', async () => {
  const coordinator = new CrossModuleCompletionCoordinator();

  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((r) => {
    releaseFirst = r;
  });

  const firstRun = coordinator.runExclusive({
    canonicalKey: 'uid-a|task|t-1|single',
    targetStatus: 'completed',
    updatedAtMs: 2000,
    executor: async () => {
      await firstGate;
      return 'ok';
    },
  });

  // Concurrent second tab request while first is in flight -> duplicate
  const concurrent = await coordinator.runExclusive({
    canonicalKey: 'uid-a|task|t-1|single',
    targetStatus: 'completed',
    updatedAtMs: 2000,
    executor: async () => 'should-not-run',
  });
  assert.equal(concurrent.outcome, 'duplicate');

  releaseFirst();
  const firstRes = await firstRun;
  assert.equal(firstRes.outcome, 'executed');

  // Older timestamp arrives late -> stale
  const stale = await coordinator.runExclusive({
    canonicalKey: 'uid-a|task|t-1|single',
    targetStatus: 'todo',
    updatedAtMs: 1500,
    executor: async () => 'stale',
  });
  assert.equal(stale.outcome, 'stale');

  // Failure releases lock so retry succeeds
  await assert.rejects(() =>
    coordinator.runExclusive({
      canonicalKey: 'uid-a|task|t-2|single',
      targetStatus: 'completed',
      updatedAtMs: 3000,
      executor: async () => {
        throw new Error('offline');
      },
    })
  );
  const retry = await coordinator.runExclusive({
    canonicalKey: 'uid-a|task|t-2|single',
    targetStatus: 'completed',
    updatedAtMs: 3001,
    executor: async () => 'recovered',
  });
  assert.equal(retry.outcome, 'executed');
});

test('5. Compensating reward delta on undo never produces negative balance when rewards were spent', () => {
  const full = computeSafeCompensatingRewardDelta({
    currentBalance: 100,
    originalAward: 25,
  });
  assert.equal(full.deducted, 25);
  assert.equal(full.remainingBalance, 75);
  assert.equal(full.unrecoveredDebt, 0);

  const clamped = computeSafeCompensatingRewardDelta({
    currentBalance: 10,
    originalAward: 25,
  });
  assert.equal(clamped.deducted, 10);
  assert.equal(clamped.remainingBalance, 0);
  assert.equal(clamped.unrecoveredDebt, 15);
});
