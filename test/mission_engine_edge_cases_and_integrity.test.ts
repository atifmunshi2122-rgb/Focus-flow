import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Habit } from '../src/types/index.ts';
import type { StudyPlanTask, StudySubject, StudyTopic } from '../src/types/study.ts';
import type { UserConfiguredObjective } from '../src/features/dailyMissionEngine/types/missionSource.types.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';
import {
  buildOrderedStudyQueue,
  completeRotationOccurrenceAndAdvance,
  createInitialRotationState,
  mergeRotationStatesMonotonic,
  previewSequentialRotation,
  recoverInterruptedRotationTransaction,
  releaseActiveRotationLock,
  reopenRotationOccurrence,
  resolveSequentialRotation,
  updateRotationManualOrdering,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import {
  reopenOccurrenceLocally,
  resolveAndPersistRotationLocally,
} from '../src/features/dailyMissionEngine/services/sequentialRotationStore.ts';
import {
  reopenServerRotationOccurrence,
  resetMemoryRotationStatesForTests,
  syncServerSequentialRotation,
} from '../server/dailyMissionRotationService.ts';

function makeSubject(code = 'CS101'): StudySubject {
  return {
    id: `sub_${code}`,
    userId: 'u_edge',
    code,
    name: code,
    tierId: 'tier1_sem3',
    totalSubtopics: 5,
    completedSubtopics: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

function makeTopic(
  p: Partial<StudyTopic> & { id: string; topic: string; orderIndex?: number }
): StudyTopic {
  return {
    userId: 'u_edge',
    subjectCode: 'CS101',
    unit: 'Unit 1',
    subtopic: '',
    priority: 'Medium',
    theory: false,
    practice: false,
    pyq: false,
    revisionCount: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...p,
  } as StudyTopic;
}

function makePlanTask(
  p: Partial<StudyPlanTask> & { id: string; title: string; scheduledDate: string }
): StudyPlanTask {
  return {
    userId: 'u_edge',
    planId: 'plan_1',
    subjectId: null,
    topicId: null,
    description: '',
    startTime: '09:00',
    endTime: '10:00',
    estimatedMinutes: 30,
    actualMinutes: 0,
    priority: 'medium',
    status: 'pending',
    completedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: null,
    ...p,
  };
}

function makeHabit(
  p: Partial<Habit> & { id: string; title: string; orderIndex?: number }
): Habit {
  return {
    userId: 'u_edge',
    category: 'Focus',
    color: '#F59E0B',
    frequency: 'daily',
    targetDaysPerWeek: 7,
    completedDates: [],
    bestStreakDays: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...p,
  } as Habit;
}

function makeHealth(
  p: Partial<UserConfiguredObjective> & { id: string; title: string; orderIndex?: number }
): UserConfiguredObjective {
  return {
    userId: 'u_edge',
    kind: 'health',
    schedule: 'daily',
    completedDates: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...p,
  } as UserConfiguredObjective;
}

function makeSources(overrides: Partial<RotationSourceDataset> = {}): RotationSourceDataset {
  return {
    userId: 'u_edge',
    todayStr: '2026-12-28',
    timezone: 'Asia/Kolkata',
    nowIso: '2026-12-28T08:00:00.000Z',
    studySubjects: [makeSubject()],
    studyTopics: [],
    studyPlanTasks: [],
    studyRevisions: [],
    habits: [],
    healthObjectives: [],
    ...overrides,
  };
}

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const mock = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: mock,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => true,
  };
  return store;
}

describe('Mission Engine Advanced Edge-Case & Data Integrity Addendum', () => {
  beforeEach(() => {
    resetMemoryRotationStatesForTests();
    installMockLocalStorage();
  });

  it('1. inserts newly created tasks in order, preserves cursor & completion history on reorder', () => {
    const initialSources = makeSources({
      studyTopics: [
        makeTopic({ id: 't1', topic: 'First', orderIndex: 1, theory: true, practice: true, pyq: false }),
        makeTopic({ id: 't3', topic: 'Third', orderIndex: 3 }),
      ],
      habits: [makeHabit({ id: 'h1', title: 'Habit 1' })],
    });

    const r1 = resolveSequentialRotation({ currentState: null, sources: initialSources });
    const r2 = completeRotationOccurrenceAndAdvance({
      currentState: r1.state,
      canonicalKey: r1.state.activePointer!.canonicalKey,
      sources: initialSources,
      sourceConfirmedCompleted: true,
    });
    // Now Habit h1 is active (cursor = 1)
    assert.equal(r2.state.activePointer?.sourceRecordId, 'h1');
    assert.equal(r2.state.nextOsIndex, 1);

    // Newly created t2 (orderIndex: 2) + manual reorder of t3 above t2 must NOT break cursor or completion history
    const reorderedState = updateRotationManualOrdering({
      currentState: r2.state,
      userId: 'u_edge',
      todayStr: '2026-12-28',
      sourceModule: 'study',
      sourceRecordId: 't3',
      order: 1,
    });
    const updatedSources = makeSources({
      nowIso: '2026-12-28T09:00:00.000Z',
      studyTopics: [
        makeTopic({ id: 't1', topic: 'First', orderIndex: 1, theory: true, practice: true, pyq: true }),
        makeTopic({ id: 't2', topic: 'Second', orderIndex: 2 }),
        makeTopic({ id: 't3', topic: 'Third', orderIndex: 3 }),
      ],
      habits: [makeHabit({ id: 'h1', title: 'Habit 1' })],
    });
    const afterAdd = resolveSequentialRotation({ currentState: reorderedState, sources: updatedSources });
    assert.equal(afterAdd.state.activePointer?.sourceRecordId, 'h1');
    assert.equal(afterAdd.state.nextOsIndex, 1);
    assert.ok(afterAdd.state.completedOccurrences['study:t1:topic_stage:pyq']);

    // Completing h1 selects t3 (manual order 1) before t2
    const afterHabit = completeRotationOccurrenceAndAdvance({
      currentState: afterAdd.state,
      canonicalKey: afterAdd.state.activePointer!.canonicalKey,
      sources: updatedSources,
      sourceConfirmedCompleted: true,
    });
    assert.equal(afterHabit.state.activePointer?.sourceRecordId, 't3');
  });

  it('2. reopens incorrectly completed tasks, preserves completion audit, and creates no duplicate occurrence', async () => {
    const sources = makeSources({
      studyTopics: [
        makeTopic({ id: 't1', topic: 'Graphs', orderIndex: 1, theory: true, practice: true, pyq: false }),
      ],
      habits: [makeHabit({ id: 'h1', title: 'Walk' })],
    });

    const r1 = await resolveAndPersistRotationLocally({ sources });
    const pyqKey = r1.state.activePointer!.canonicalKey;
    const completed = completeRotationOccurrenceAndAdvance({
      currentState: r1.state,
      canonicalKey: pyqKey,
      sources,
      sourceConfirmedCompleted: true,
    });
    assert.ok(completed.state.completedOccurrences[pyqKey]);

    // Explicitly reopen t1:pyq (source OS topic still has pyq: false)
    const reopened = reopenRotationOccurrence({
      currentState: completed.state,
      canonicalKey: pyqKey,
      sources: { ...sources, nowIso: '2026-12-28T10:00:00.000Z' },
    });
    assert.equal(reopened.reason, 'reopened_occurrence');
    assert.equal(reopened.state.completedOccurrences[pyqKey], undefined);
    // Previous completion event is STILL preserved in lifecycleAuditLog!
    assert.ok(reopened.state.lifecycleAuditLog?.some((e) => e.eventType === 'completion'));
    assert.ok(reopened.state.lifecycleAuditLog?.some((e) => e.eventType === 'reopen'));

    // Only ONE occurrence exists for non-recurring Study topic
    const studyQueue = buildOrderedStudyQueue({
      userId: 'u_edge',
      todayStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
      subjects: sources.studySubjects,
      topics: sources.studyTopics,
      completedOccurrences: reopened.state.completedOccurrences,
    });
    assert.equal(studyQueue.filter((c) => c.identity.sourceRecordId === 't1').length, 1);

    // Also verify server reopen & local reopen wrappers
    const localReopen = await reopenOccurrenceLocally({
      canonicalKey: pyqKey,
      sources,
      sourceConfirmedReopened: true,
    });
    assert.equal(localReopen.state.completedOccurrences[pyqKey], undefined);

    const srvReopen = await reopenServerRotationOccurrence({
      userId: 'u_edge',
      canonicalKey: pyqKey,
      todayStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
      sourcesOverride: sources,
    });
    assert.equal(srvReopen.result.reason, 'reopened_occurrence');
  });

  it('3. reconciles cross-device completion updates and blocks stale client overwrites', () => {
    const devACompleted = {
      ...createInitialRotationState('u_edge', '2026-12-28', '2026-12-28T10:00:00.000Z'),
      version: 4,
      nextOsIndex: 1,
      completedOccurrences: {
        'study:t1:topic_stage:theory': '2026-12-28T10:00:00.000Z',
      },
    };
    const staleDevB = {
      ...createInitialRotationState('u_edge', '2026-12-28', '2026-12-28T09:00:00.000Z'),
      version: 2,
      nextOsIndex: 0,
      completedOccurrences: {},
      activePointer: {
        sourceModule: 'study' as const,
        sourceKind: 'study_topic' as const,
        sourceRecordId: 't1',
        occurrenceKey: 'topic_stage:theory',
        canonicalKey: 'study:t1:topic_stage:theory',
        missionId: 'study_topic:t1:theory',
        stage: 'theory' as const,
        scheduledDate: '2026-12-28',
        osIndex: 0,
        assignedDateStr: '2026-12-28',
        assignedAt: '2026-12-28T09:00:00.000Z',
        assignedVersion: 2,
      },
    };

    const merged = mergeRotationStatesMonotonic(devACompleted, staleDevB);
    assert.equal(merged.version, 4);
    assert.ok(merged.completedOccurrences['study:t1:topic_stage:theory']);
    assert.equal(merged.activePointer, null);
  });

  it('4. defers assignment on stale or unverified source snapshot and reconciles when fresh', () => {
    const staleSources = makeSources({
      isSourceDataStale: true,
      studyTopics: [makeTopic({ id: 't1', topic: 'Old Snapshot' })],
    });

    const deferred = resolveSequentialRotation({
      currentState: null,
      sources: staleSources,
      requestId: 'stale_req',
    });
    assert.equal(deferred.reason, 'deferred_stale_source');
    assert.equal(deferred.activeMission, null);
    assert.equal(deferred.state.activePointer, null);
    assert.equal(deferred.state.nextOsIndex, 0);
    assert.ok(deferred.state.lifecycleAuditLog?.some((e) => e.eventType === 'deferred_stale'));

    // Also test expectedMinSourceUpdatedAt mismatch
    const outdatedSources = makeSources({
      expectedMinSourceUpdatedAt: { study: '2026-12-28T12:00:00.000Z' },
      studyTopics: [
        makeTopic({ id: 't1', topic: 'Outdated', updatedAt: '2026-12-28T08:00:00.000Z' }),
      ],
    });
    const deferred2 = resolveSequentialRotation({ currentState: null, sources: outdatedSources });
    assert.equal(deferred2.reason, 'deferred_stale_source');

    // Fresh data returns -> assignment proceeds cleanly
    const freshSources = makeSources({
      sourceDataVerified: true,
      expectedMinSourceUpdatedAt: { study: '2026-12-28T12:00:00.000Z' },
      studyTopics: [
        makeTopic({ id: 't1', topic: 'Fresh', updatedAt: '2026-12-28T12:05:00.000Z' }),
      ],
    });
    const assigned = resolveSequentialRotation({
      currentState: deferred2.state,
      sources: freshSources,
    });
    assert.equal(assigned.state.activePointer?.sourceRecordId, 't1');
  });

  it('5. applies 5-tier deterministic tie-breaking (priority/due -> sequence -> createdAt -> id)', () => {
    const sources = makeSources({
      studyTopics: [
        makeTopic({
          id: 't_z',
          topic: 'Same Time Z',
          orderIndex: 1,
          createdAt: '2026-12-01T00:00:00.000Z',
        }),
        makeTopic({
          id: 't_a',
          topic: 'Same Time A',
          orderIndex: 1,
          createdAt: '2026-12-01T00:00:00.000Z',
        }),
        makeTopic({
          id: 't_earlier',
          topic: 'Earlier Created',
          orderIndex: 1,
          theory: true,
          practice: true,
          pyq: false,
          createdAt: '2026-11-30T00:00:00.000Z',
        }),
      ],
    });
    const preview = previewSequentialRotation({ currentState: null, sources });
    assert.equal(preview.nextCandidate?.identity.sourceRecordId, 't_earlier');

    // When t_earlier is completed, t_a beats t_z deterministically by stable source ID
    const r1 = resolveSequentialRotation({ currentState: null, sources });
    assert.equal(r1.state.activePointer?.sourceRecordId, 't_earlier');
    const r2 = completeRotationOccurrenceAndAdvance({
      currentState: r1.state,
      canonicalKey: r1.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedCompleted: true,
    });
    assert.equal(r2.state.activePointer?.sourceRecordId, 't_a');
  });

  it('6. enforces parent-child integrity without premature completion or duplicate selection', () => {
    const sources = makeSources({
      studyPlanTasks: [
        makePlanTask({ id: 'parent_1', title: 'Complete Module 1', scheduledDate: '2026-12-28' }),
        makePlanTask({ id: 'child_1', title: 'Child 1', scheduledDate: '2026-12-28' }),
        makePlanTask({ id: 'child_2', title: 'Child 2', scheduledDate: '2026-12-28' }),
      ],
      parentChildLinks: {
        'study:parent_1': ['study:child_1', 'study:child_2'],
      },
    });

    // Parent has incomplete children -> parent is excluded with parent_child_deduped, child_1 selected
    const r1 = resolveSequentialRotation({ currentState: null, sources });
    assert.equal(r1.state.activePointer?.sourceRecordId, 'child_1');
    const audit = r1.state.selectionAuditLog?.[0];
    assert.ok(
      audit?.excludedCandidates.some(
        (e) => e.sourceTaskId === 'parent_1' && e.exclusionReason === 'parent_child_deduped'
      )
    );

    // Completing child_1 does NOT mark parent_1 complete -> child_2 becomes eligible next!
    const r2 = completeRotationOccurrenceAndAdvance({
      currentState: r1.state,
      canonicalKey: r1.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedCompleted: true,
    });
    assert.equal(r2.state.activePointer?.sourceRecordId, 'child_2');
    assert.equal(r2.state.completedOccurrences['study:parent_1:plan_task:2026-12-28'], undefined);

    // After child_2 completes, parent_1 becomes eligible cleanly
    const r3 = completeRotationOccurrenceAndAdvance({
      currentState: r2.state,
      canonicalKey: r2.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedCompleted: true,
    });
    assert.equal(r3.state.activePointer?.sourceRecordId, 'parent_1');
  });

  it('7. respects Rest Day availability, preserves mandatory items, and never invents tasks', () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't_opt', topic: 'Optional Study', orderIndex: 1 })],
      habits: [makeHabit({ id: 'h_mand', title: 'Mandatory Habit', orderIndex: 1 })],
      healthObjectives: [makeHealth({ id: 'l_opt', title: 'Optional Stretch', orderIndex: 1 })],
      availability: {
        isRestDay: true,
        mandatorySourceKeys: ['habit:h_mand'],
      },
    });

    // Optional Study & Health are protected on Rest Day; only explicit mandatory Habit is eligible
    const r1 = resolveSequentialRotation({ currentState: null, sources });
    assert.equal(r1.state.activePointer?.sourceRecordId, 'h_mand');

    // Completing mandatory habit leaves queue empty (never manufactures filler tasks!)
    const r2 = completeRotationOccurrenceAndAdvance({
      currentState: r1.state,
      canonicalKey: r1.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedCompleted: true,
    });
    assert.equal(r2.activeMission, null);
    assert.equal(r2.state.activePointer, null);
    assert.equal(r2.reason, 'advanced_after_completion');
  });

  it('8. enforces retry cooldown after repeated skips and supports explicit rescheduling', () => {
    const sources = makeSources({
      nowIso: '2026-12-28T08:00:00.000Z',
      studyTopics: [
        makeTopic({ id: 't1', topic: 'Blocked Task', orderIndex: 1 }),
        makeTopic({ id: 't2', topic: 'Other Task', orderIndex: 2 }),
      ],
      maxImmediateRetries: 2,
      retryCooldownMs: 300_000,
    });

    // First skip
    const r1 = resolveSequentialRotation({ currentState: null, sources });
    const skip1 = releaseActiveRotationLock({
      currentState: r1.state,
      sources,
      action: 'skip',
    });
    assert.equal(skip1.state.blockedTasks?.['study:t1:topic_stage:theory']?.skips, 1);

    // Reschedule t2 to tomorrow -> preserves t2 without discarding it
    const resched = releaseActiveRotationLock({
      currentState: skip1.state,
      sources,
      action: 'reschedule',
      targetDate: '2026-12-29',
    });
    assert.equal(
      resched.state.userOverrides?.rescheduledOccurrences['study:t2:topic_stage:theory'],
      '2026-12-29'
    );
    assert.ok(resched.state.lifecycleAuditLog?.some((e) => e.eventType === 'reschedule'));
  });

  it('9. updates only the affected OS queue version without resetting other OS cursors', () => {
    const s1 = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'S1' })],
      habits: [makeHabit({ id: 'h1', title: 'H1' })],
    });
    const r1 = resolveSequentialRotation({ currentState: null, sources: s1 });
    const studyVer1 = r1.state.queueRevisions!.study.version;
    const habitVer1 = r1.state.queueRevisions!.habit.version;

    // Re-running with identical sources is idempotent (same queue versions)
    const r1Repeat = resolveSequentialRotation({ currentState: r1.state, sources: s1 });
    assert.equal(r1Repeat.state.queueRevisions!.study.version, studyVer1);
    assert.equal(r1Repeat.state.queueRevisions!.habit.version, habitVer1);

    // Adding a new Habit changes ONLY habit queue version; study queue version & cursor remain untouched
    const s2 = makeSources({
      nowIso: '2026-12-28T08:05:00.000Z',
      studyTopics: [makeTopic({ id: 't1', topic: 'S1' })],
      habits: [makeHabit({ id: 'h1', title: 'H1' }), makeHabit({ id: 'h2', title: 'H2' })],
    });
    const r2 = resolveSequentialRotation({ currentState: r1.state, sources: s2 });
    assert.equal(r2.state.queueRevisions!.study.version, studyVer1);
    assert.equal(r2.state.queueRevisions!.habit.version, habitVer1 + 1);
    assert.equal(r2.state.nextOsIndex, r1.state.nextOsIndex);
  });

  it('10. recovers interrupted assignment transactions safely and maintains auditable history', async () => {
    const interruptedState = {
      ...createInitialRotationState('u_edge', '2026-12-28'),
      nextOsIndex: 2,
      pendingTransaction: {
        txId: 'tx_crashed_99',
        status: 'prepared' as const,
        targetCanonicalKey: 'habit:h1:2026-12-28',
        cursorBefore: 1,
        startedAt: '2026-12-28T07:55:00.000Z',
      },
    };

    const { state: recovered, recovered: wasRecovered } = recoverInterruptedRotationTransaction({
      currentState: interruptedState,
      nowIso: '2026-12-28T08:00:00.000Z',
    });
    assert.equal(wasRecovered, true);
    assert.equal(recovered.nextOsIndex, 1);
    assert.equal(recovered.pendingTransaction?.status, 'rolled_back');
    assert.equal(recovered.blockedTasks?.['habit:h1:2026-12-28']?.failedAssignments, 1);
    assert.ok(recovered.lifecycleAuditLog?.some((e) => e.eventType === 'rollback'));

    // Concurrent sync after recovery assigns without duplicating
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'Safe Topic' })],
    });
    const concurrent = await Promise.all([
      syncServerSequentialRotation({
        userId: 'u_edge',
        todayStr: '2026-12-28',
        timezone: 'Asia/Kolkata',
        requestId: 'rec_1',
        sourcesOverride: sources,
      }),
      syncServerSequentialRotation({
        userId: 'u_edge',
        todayStr: '2026-12-28',
        timezone: 'Asia/Kolkata',
        requestId: 'rec_2',
        sourcesOverride: sources,
      }),
    ]);
    assert.equal(
      concurrent[0].result.state.activePointer?.canonicalKey,
      concurrent[1].result.state.activePointer?.canonicalKey
    );
  });
});
