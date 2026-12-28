import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Habit } from '../src/types/index.ts';
import type {
  StudyPlanTask,
  StudyRevision,
  StudySubject,
  StudyTopic,
} from '../src/types/study.ts';
import type { UserConfiguredObjective } from '../src/features/dailyMissionEngine/types/missionSource.types.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';
import {
  buildOrderedHabitQueue,
  buildOrderedHealthQueue,
  buildOrderedStudyQueue,
  buildRotationOccurrenceKey,
  completeRotationOccurrenceAndAdvance,
  createInitialRotationState,
  mergeRotationStatesMonotonic,
  resolveSequentialRotation,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import {
  completeAndPersistRotationLocally,
  loadPersistedRotationState,
  resolveAndPersistRotationLocally,
  savePersistedRotationState,
} from '../src/features/dailyMissionEngine/services/sequentialRotationStore.ts';
import {
  completeServerSequentialRotationOccurrence,
  getServerRotationState,
  resetMemoryRotationStatesForTests,
  syncServerSequentialRotation,
} from '../server/dailyMissionRotationService.ts';

function makeSubject(p: Partial<StudySubject> & { id: string; code: string }): StudySubject {
  return {
    userId: 'u_rot',
    name: p.code,
    tierId: 'tier1_sem3',
    totalSubtopics: 10,
    completedSubtopics: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...p,
  };
}

function makeTopic(
  p: Partial<StudyTopic> & {
    id: string;
    topic: string;
    orderIndex?: number;
    position?: number;
    sequence?: number;
  }
): StudyTopic {
  return {
    userId: 'u_rot',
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
    userId: 'u_rot',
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

function makeRevision(
  p: Partial<StudyRevision> & { id: string; topicTitle: string }
): StudyRevision {
  return {
    userId: 'u_rot',
    topicId: 'top_rev_1',
    subjectCode: 'CS101',
    lastStudiedAt: '2026-12-20',
    nextRevisionAt: '2026-12-27',
    intervalDays: 7,
    repetition: 1,
    difficulty: 'medium',
    status: 'due',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    ...p,
  };
}

function makeHabit(
  p: Partial<Habit> & {
    id: string;
    title: string;
    orderIndex?: number;
    position?: number;
    sequence?: number;
  }
): Habit {
  return {
    userId: 'u_rot',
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
  p: Partial<UserConfiguredObjective> & {
    id: string;
    title: string;
    orderIndex?: number;
    position?: number;
    sequence?: number;
  }
): UserConfiguredObjective {
  return {
    userId: 'u_rot',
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
    userId: 'u_rot',
    todayStr: '2026-12-27', // Sunday
    timezone: 'Asia/Kolkata',
    nowIso: '2026-12-27T08:00:00.000Z',
    studySubjects: [makeSubject({ id: 'sub_1', code: 'CS101' })],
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

describe('Sequential Cross-OS Task Selection Engine', () => {
  beforeEach(() => {
    resetMemoryRotationStatesForTests();
    installMockLocalStorage();
  });

  it('1. rotates deterministically in Study -> Habit -> Health -> Study -> Habit -> Health order', () => {
    let subjects = [makeSubject({ id: 's1', code: 'CS101' }), makeSubject({ id: 's2', code: 'CS102' })];
    let topics = [
      // Deliberately scrambled array order to prove explicit ordering fields win
      makeTopic({ id: 't_cs102', subjectCode: 'CS102', topic: 'Sorting', rowIndex: 1 }),
      makeTopic({ id: 't_2', subjectCode: 'CS101', topic: 'Queues', orderIndex: 2, rowIndex: 1 }),
      makeTopic({ id: 't_1', subjectCode: 'CS101', topic: 'Stacks', orderIndex: 1, rowIndex: 5 }),
    ];
    let habits = [
      makeHabit({ id: 'h_2', title: 'Read 15m', reminderTime: '20:00', orderIndex: 2 }),
      makeHabit({ id: 'h_1', title: 'Morning Journal', reminderTime: '07:00', orderIndex: 1 }),
    ];
    let health = [
      makeHealth({ id: 'l_2', title: 'Stretch', position: 2 }),
      makeHealth({ id: 'l_1', title: 'Hydrate', position: 1 }),
    ];

    const picked: string[] = [];
    let state = createInitialRotationState('u_rot', '2026-12-27', '2026-12-27T08:00:00.000Z');

    for (let step = 0; step < 6; step++) {
      const sources = makeSources({
        nowIso: `2026-12-27T08:0${step}:00.000Z`,
        studySubjects: subjects,
        studyTopics: topics,
        habits,
        healthObjectives: health,
      });
      const res = resolveSequentialRotation({ currentState: state, sources });
      assert.ok(res.activeMission, `Step ${step} should select a mission`);
      assert.ok(res.state.activePointer);
      picked.push(`${res.state.activePointer.sourceModule}:${res.state.activePointer.sourceRecordId}`);

      // Complete via authoritative source mutation
      const ptr = res.state.activePointer;
      if (ptr.sourceKind === 'study_topic') {
        topics = topics.map((t) =>
          t.id === ptr.sourceRecordId
            ? { ...t, theory: true, practice: true, pyq: true }
            : t
        );
      } else if (ptr.sourceKind === 'habit') {
        habits = habits.map((h) =>
          h.id === ptr.sourceRecordId
            ? { ...h, completedDates: [...h.completedDates, '2026-12-27'] }
            : h
        );
      } else if (ptr.sourceKind === 'health_objective') {
        health = health.map((o) =>
          o.id === ptr.sourceRecordId
            ? { ...o, completedDates: [...o.completedDates, '2026-12-27'] }
            : o
        );
      }
      state = res.state;
    }

    assert.deepEqual(picked, [
      'study:t_1',
      'habit:h_1',
      'health:l_1',
      'study:t_2',
      'habit:h_2',
      'health:l_2',
    ]);
  });

  it('2. skips completed and deleted Study topics and advances pending stage sequence', () => {
    const queue = buildOrderedStudyQueue({
      userId: 'u_rot',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      subjects: [makeSubject({ id: 's1', code: 'CS101' })],
      topics: [
        makeTopic({ id: 'done', topic: 'Intro', rowIndex: 1, theory: true, practice: true, pyq: true }),
        makeTopic({ id: 'del', topic: 'Deleted', rowIndex: 2, deletedAt: '2026-12-26T00:00:00.000Z' }),
        makeTopic({ id: 'mid', topic: 'Trees', rowIndex: 3, theory: true, practice: false, pyq: false }),
        makeTopic({ id: 'fresh', topic: 'Graphs', rowIndex: 4 }),
      ],
    });

    assert.deepEqual(
      queue.map((c) => c.identity.canonicalKey),
      ['study:mid:topic_stage:practice', 'study:fresh:topic_stage:theory']
    );
  });

  it('3. never re-selects a completed Habit occurrence on the same scheduled day', () => {
    const sources = makeSources({
      habits: [
        makeHabit({ id: 'h1', title: 'Same Title', completedDates: ['2026-12-27'], orderIndex: 1 }),
        makeHabit({ id: 'h2', title: 'Same Title', completedDates: [], orderIndex: 2 }),
      ],
    });
    const res = resolveSequentialRotation({ currentState: null, sources });
    // Title-based deduplication must NOT hide h2 when h1 is completed!
    assert.equal(res.state.activePointer?.sourceRecordId, 'h2');
    assert.equal(res.state.activePointer?.occurrenceKey, '2026-12-27');

    // Completing h2 today leaves zero eligible habits on 2026-12-27
    const afterH2 = buildOrderedHabitQueue({
      userId: 'u_rot',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      habits: [
        makeHabit({ id: 'h1', title: 'Same Title', completedDates: ['2026-12-27'], orderIndex: 1 }),
        makeHabit({ id: 'h2', title: 'Same Title', completedDates: ['2026-12-27'], orderIndex: 2 }),
      ],
    });
    assert.equal(afterH2.length, 0);
  });

  it('4. makes recurring Habits eligible again on their next scheduled occurrence', () => {
    const dailyHabit = makeHabit({
      id: 'h_daily',
      title: 'Walk',
      frequency: 'daily',
      completedDates: ['2026-12-27'],
    });
    const customHabit = makeHabit({
      id: 'h_mon',
      title: 'Monday Review',
      frequency: 'custom',
      customDays: [1], // Monday only
      completedDates: [],
    });
    const weeklyHabit = makeHabit({
      id: 'h_wk',
      title: 'Deep Clean',
      frequency: 'weekly',
      targetDaysPerWeek: 1,
      completedDates: ['2026-12-22'], // Done earlier in week of Dec 21–27
    });

    // Sunday Dec 27: daily completed today, custom is Mon-only, weekly target already met this week
    const dec27 = buildOrderedHabitQueue({
      userId: 'u_rot',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      habits: [dailyHabit, customHabit, weeklyHabit],
    });
    assert.equal(dec27.length, 0);

    // Monday Dec 28 (new day & new ISO week!): all three become eligible again!
    const dec28 = buildOrderedHabitQueue({
      userId: 'u_rot',
      todayStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
      habits: [dailyHabit, customHabit, weeklyHabit],
    });
    assert.deepEqual(
      dec28.map((c) => c.identity.canonicalKey),
      ['habit:h_daily:2026-12-28', 'habit:h_mon:2026-12-28', 'habit:h_wk:2026-12-28']
    );
  });

  it('5. skips completed Health occurrences until their next scheduled date (and never repeats once)', () => {
    const dailyHealth = makeHealth({
      id: 'hl_daily',
      title: 'Water 2L',
      schedule: 'daily',
      completedDates: ['2026-12-27'],
    });
    const weekdayHealth = makeHealth({
      id: 'hl_wd',
      title: 'Posture check',
      schedule: 'weekdays',
      completedDates: [],
    });
    const onceHealth = makeHealth({
      id: 'hl_once',
      title: 'Book checkup',
      schedule: 'once',
      scheduledDate: '2026-12-27',
      completedDates: ['2026-12-27'],
    });

    // Sunday Dec 27: daily done today, weekday excluded on Sun, once completed
    const dec27 = buildOrderedHealthQueue({
      userId: 'u_rot',
      todayStr: '2026-12-27',
      objectives: [dailyHealth, weekdayHealth, onceHealth],
    });
    assert.equal(dec27.length, 0);

    // Monday Dec 28: daily & weekday eligible, once stays excluded permanently!
    const dec28 = buildOrderedHealthQueue({
      userId: 'u_rot',
      todayStr: '2026-12-28',
      objectives: [dailyHealth, weekdayHealth, onceHealth],
    });
    assert.deepEqual(
      dec28.map((c) => c.identity.canonicalKey),
      ['health:hl_daily:2026-12-28', 'health:hl_wd:2026-12-28']
    );
  });

  it('6. skips empty OS queues cleanly and runs unblocked when only one OS has tasks', () => {
    // Habit empty -> Study -> Health -> Study
    const noHabit = makeSources({
      studyTopics: [
        makeTopic({ id: 's1', topic: 'A', sequence: 1, theory: true, practice: true, pyq: false }),
        makeTopic({ id: 's2', topic: 'B', sequence: 2 }),
      ],
      healthObjectives: [makeHealth({ id: 'l1', title: 'Walk', sequence: 1 })],
    });
    const r1 = resolveSequentialRotation({ currentState: null, sources: noHabit });
    assert.equal(r1.state.activePointer?.sourceRecordId, 's1');

    const r2 = completeRotationOccurrenceAndAdvance({
      currentState: r1.state,
      canonicalKey: r1.state.activePointer!.canonicalKey,
      sources: noHabit,
      sourceConfirmedCompleted: true,
    });
    assert.equal(r2.state.activePointer?.sourceRecordId, 'l1');

    const r3 = completeRotationOccurrenceAndAdvance({
      currentState: r2.state,
      canonicalKey: r2.state.activePointer!.canonicalKey,
      sources: noHabit,
      sourceConfirmedCompleted: true,
    });
    assert.equal(r3.state.activePointer?.sourceRecordId, 's2');

    // Only Study OS populated
    const onlyStudy = makeSources({
      studyTopics: [
        makeTopic({ id: 'only1', topic: 'One', sequence: 1, theory: true, practice: true, pyq: false }),
        makeTopic({ id: 'only2', topic: 'Two', sequence: 2 }),
      ],
    });
    const o1 = resolveSequentialRotation({ currentState: null, sources: onlyStudy });
    assert.equal(o1.state.activePointer?.sourceRecordId, 'only1');
    const o2 = completeRotationOccurrenceAndAdvance({
      currentState: o1.state,
      canonicalKey: o1.state.activePointer!.canonicalKey,
      sources: onlyStudy,
      sourceConfirmedCompleted: true,
    });
    assert.equal(o2.state.activePointer?.sourceRecordId, 'only2');

    // All queues empty
    const empty = resolveSequentialRotation({ currentState: null, sources: makeSources() });
    assert.equal(empty.activeMission, null);
    assert.equal(empty.reason, 'all_queues_empty');
  });

  it('7. preserves rotation cursor and active mission across page refresh', async () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 's1', topic: 'OS', rowIndex: 1 })],
      habits: [makeHabit({ id: 'h1', title: 'Read' })],
      healthObjectives: [makeHealth({ id: 'l1', title: 'Stretch' })],
    });

    const first = await resolveAndPersistRotationLocally({ sources });
    assert.equal(first.state.activePointer?.sourceRecordId, 's1');

    // Complete s1 and persist -> next cursor should be habit:h1
    const afterComplete = await completeAndPersistRotationLocally({
      canonicalKey: first.state.activePointer!.canonicalKey,
      sources: {
        ...sources,
        studyTopics: [makeTopic({ id: 's1', topic: 'OS', rowIndex: 1, theory: true })],
      },
      sourceConfirmedCompleted: true,
    });
    assert.equal(afterComplete.state.activePointer?.sourceRecordId, 'h1');
    assert.equal(afterComplete.state.nextOsIndex, 1);

    // Simulate full browser reload: read directly from localStorage
    const reloadedState = loadPersistedRotationState('u_rot', '2026-12-27');
    assert.equal(reloadedState.nextOsIndex, 1);
    assert.equal(reloadedState.lastCompletedOs, 'study');
    assert.equal(reloadedState.activePointer?.sourceRecordId, 'h1');

    const afterReload = resolveSequentialRotation({ currentState: reloadedState, sources });
    assert.equal(afterReload.activeMission?.sourceId, 'h1');
    assert.equal(afterReload.reason, 'retained_active');
  });

  it('8. prevents duplicate missions and cursor drift across repeated generation requests', async () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 's1', topic: 'DBMS', rowIndex: 1 })],
      habits: [makeHabit({ id: 'h1', title: 'Journal' })],
    });
    const first = await resolveAndPersistRotationLocally({ sources, requestId: 'req_1' });
    const firstKey = first.state.activePointer!.canonicalKey;
    const firstVersion = first.state.version;

    for (let i = 0; i < 4; i++) {
      const repeat = await resolveAndPersistRotationLocally({ sources, requestId: `req_repeat_${i}` });
      assert.equal(repeat.state.activePointer?.canonicalKey, firstKey);
      assert.equal(repeat.state.version, firstVersion);
      assert.equal(repeat.reason, 'retained_active');
      assert.equal(
        repeat.state.assignedOccurrenceKeys.filter((k) => k === firstKey).length,
        1
      );
    }
  });

  it('9. serializes concurrent client and server requests so no occurrence is assigned twice', async () => {
    const sources = makeSources({
      studyTopics: [
        makeTopic({ id: 's1', topic: 'CN', rowIndex: 1 }),
        makeTopic({ id: 's2', topic: 'AI', rowIndex: 2 }),
      ],
      habits: [makeHabit({ id: 'h1', title: 'Meditate' })],
      healthObjectives: [makeHealth({ id: 'l1', title: 'Walk' })],
    });

    // Client concurrent burst
    const clientResults = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        resolveAndPersistRotationLocally({ sources, requestId: `c_req_${i}` })
      )
    );
    const clientKeys = new Set(clientResults.map((r) => r.state.activePointer?.canonicalKey));
    assert.equal(clientKeys.size, 1);
    assert.equal(clientResults[clientResults.length - 1].state.assignedOccurrenceKeys.length, 1);

    // Server concurrent burst
    const serverResults = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        syncServerSequentialRotation({
          userId: 'u_rot',
          todayStr: '2026-12-27',
          timezone: 'Asia/Kolkata',
          requestId: `s_req_${i}`,
          sourcesOverride: sources,
        })
      )
    );
    const serverKeys = new Set(serverResults.map((r) => r.result.state.activePointer?.canonicalKey));
    assert.equal(serverKeys.size, 1);
    const stored = await getServerRotationState('u_rot', '2026-12-27');
    assert.equal(stored.state.assignedOccurrenceKeys.length, 1);
    assert.equal(stored.state.version, 1);
  });

  it('10. retains an incomplete active mission even when earlier tasks appear or engine re-runs', () => {
    const initial = resolveSequentialRotation({
      currentState: null,
      sources: makeSources({
        studyTopics: [makeTopic({ id: 's2', topic: 'Later Topic', orderIndex: 2 })],
        habits: [makeHabit({ id: 'h1', title: 'Habit 1' })],
      }),
    });
    assert.equal(initial.state.activePointer?.sourceRecordId, 's2');

    // A brand-new higher-order task s1 appears while s2 is still incomplete
    const rerun = resolveSequentialRotation({
      currentState: initial.state,
      sources: makeSources({
        nowIso: '2026-12-27T09:00:00.000Z',
        studyTopics: [
          makeTopic({ id: 's1', topic: 'Urgent New Topic', orderIndex: 1 }),
          makeTopic({ id: 's2', topic: 'Later Topic', orderIndex: 2 }),
        ],
        habits: [makeHabit({ id: 'h1', title: 'Habit 1' })],
      }),
    });
    assert.equal(rerun.state.activePointer?.sourceRecordId, 's2');
    assert.equal(rerun.reason, 'retained_active');

    // Even attempting /complete on a still-pending source record must NOT advance cursor!
    const refused = completeRotationOccurrenceAndAdvance({
      currentState: rerun.state,
      canonicalKey: rerun.state.activePointer!.canonicalKey,
      sources: makeSources({
        studyTopics: [makeTopic({ id: 's2', topic: 'Later Topic', orderIndex: 2 })],
      }),
      sourceConfirmedCompleted: false,
    });
    assert.equal(refused.changed, false);
    assert.equal(refused.state.activePointer?.sourceRecordId, 's2');
  });

  it('11. merges out-of-order updates monotonically without regressing cursor or tombstones', () => {
    const newer = {
      ...createInitialRotationState('u_rot', '2026-12-27', '2026-12-27T10:00:00.000Z'),
      nextOsIndex: 2,
      lastCompletedOs: 'habit' as const,
      version: 5,
      assignedOccurrenceKeys: ['study:s1:topic_stage:theory', 'habit:h1:2026-12-27', 'health:l1:2026-12-27'],
      completedOccurrences: {
        'study:s1:topic_stage:theory': '2026-12-27T09:00:00.000Z',
        'habit:h1:2026-12-27': '2026-12-27T09:30:00.000Z',
      },
      activePointer: {
        sourceModule: 'health' as const,
        sourceKind: 'health_objective' as const,
        sourceRecordId: 'l1',
        occurrenceKey: '2026-12-27',
        canonicalKey: buildRotationOccurrenceKey('health', 'l1', '2026-12-27'),
        missionId: 'health_objective:l1:2026-12-27',
        scheduledDate: '2026-12-27',
        osIndex: 2,
        assignedDateStr: '2026-12-27',
        assignedAt: '2026-12-27T10:00:00.000Z',
        assignedVersion: 5,
      },
    };

    const staleIncoming = {
      ...createInitialRotationState('u_rot', '2026-12-27', '2026-12-27T08:00:00.000Z'),
      nextOsIndex: 0,
      version: 2,
      completedOccurrences: {},
      activePointer: {
        sourceModule: 'study' as const,
        sourceKind: 'study_topic' as const,
        sourceRecordId: 's1',
        occurrenceKey: 'topic_stage:theory',
        canonicalKey: buildRotationOccurrenceKey('study', 's1', 'topic_stage:theory'),
        missionId: 'study_topic:s1:theory',
        stage: 'theory' as const,
        scheduledDate: '2026-12-27',
        osIndex: 0,
        assignedDateStr: '2026-12-27',
        assignedAt: '2026-12-27T08:00:00.000Z',
        assignedVersion: 2,
      },
    };

    const merged = mergeRotationStatesMonotonic(newer, staleIncoming);
    assert.equal(merged.version, 5);
    assert.equal(merged.activePointer?.sourceRecordId, 'l1');
    assert.ok(merged.completedOccurrences['study:s1:topic_stage:theory']);
    assert.ok(merged.completedOccurrences['habit:h1:2026-12-27']);
  });

  it('12. prevents offline synchronization from reintroducing completed tasks', async () => {
    const preCompletionSources = makeSources({
      studyTopics: [makeTopic({ id: 's1', topic: 'Compilers', rowIndex: 1 })],
      habits: [makeHabit({ id: 'h1', title: 'Read' })],
      healthObjectives: [makeHealth({ id: 'l1', title: 'Walk' })],
    });

    // Server initially assigned study:s1
    const srvInitial = await syncServerSequentialRotation({
      userId: 'u_rot',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      sourcesOverride: preCompletionSources,
    });
    assert.equal(srvInitial.result.state.activePointer?.sourceRecordId, 's1');

    // User goes offline and completes study:s1 locally
    savePersistedRotationState('u_rot', srvInitial.result.state);
    const offlineDone = await completeAndPersistRotationLocally({
      canonicalKey: srvInitial.result.state.activePointer!.canonicalKey,
      sources: preCompletionSources,
      sourceConfirmedCompleted: true,
    });
    assert.ok(offlineDone.state.completedOccurrences['study:s1:topic_stage:theory']);
    assert.equal(offlineDone.state.activePointer?.sourceRecordId, 'h1');

    // Reconnect: authoritative source completion for s1 is synced to server before rotation sync
    const reconciledSources = makeSources({
      studyTopics: [makeTopic({ id: 's1', topic: 'Compilers', rowIndex: 1, theory: true })],
      habits: [makeHabit({ id: 'h1', title: 'Read' })],
      healthObjectives: [makeHealth({ id: 'l1', title: 'Walk' })],
    });
    const synced = await syncServerSequentialRotation({
      userId: 'u_rot',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      clientState: offlineDone.state,
      sourcesOverride: reconciledSources,
    });
    assert.ok(synced.result.state.completedOccurrences['study:s1:topic_stage:theory']);
    assert.equal(synced.result.state.activePointer?.sourceRecordId, 'h1');
    assert.notEqual(synced.result.state.activePointer?.sourceRecordId, 's1');

    // Server /complete must still reject unverified completion if target wasn't done on server
    const unverifiedAttempt = await completeServerSequentialRotationOccurrence({
      userId: 'u_rot',
      canonicalKey: 'habit:h1:2026-12-27',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      clientState: {
        ...synced.result.state,
        completedOccurrences: {
          ...synced.result.state.completedOccurrences,
          'habit:h1:2026-12-27': '2026-12-27T11:00:00.000Z',
        },
      },
      sourcesOverride: preCompletionSources, // habit h1 is still NOT completed here!
    });
    assert.equal(unverifiedAttempt.result.state.activePointer?.sourceRecordId, 'h1');
    assert.equal(unverifiedAttempt.result.changed, false);
  });

  it('bonus: deduplicates Study plan-task-owned topics and handles revision repetition occurrences', () => {
    const queue = buildOrderedStudyQueue({
      userId: 'u_rot',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      subjects: [makeSubject({ id: 's1', code: 'CS101' })],
      planTasks: [
        makePlanTask({ id: 'pt1', title: 'Finish Graphs', scheduledDate: '2026-12-27', topicId: 't_owned' }),
      ],
      revisions: [makeRevision({ id: 'rev1', topicTitle: 'DP', repetition: 1, nextRevisionAt: '2026-12-27' })],
      topics: [
        makeTopic({ id: 't_owned', topic: 'Graphs', rowIndex: 1 }),
        makeTopic({ id: 't_free', topic: 'Heaps', rowIndex: 2 }),
      ],
    });

    assert.deepEqual(
      queue.map((c) => c.identity.canonicalKey),
      [
        'study:pt1:plan_task:2026-12-27',
        'study:rev1:revision:rep1:2026-12-27',
        'study:t_free:topic_stage:theory',
      ]
    );
  });

  it('bonus: isolates persisted rotation state strictly per UID', () => {
    const stateA = resolveSequentialRotation({
      currentState: null,
      sources: makeSources({
        userId: 'user_A',
        studyTopics: [makeTopic({ id: 'sa', userId: 'user_A', topic: 'Private A' })],
      }),
    }).state;
    savePersistedRotationState('user_A', stateA);

    const stateB = loadPersistedRotationState('user_B', '2026-12-27');
    assert.equal(stateB.userId, 'user_B');
    assert.equal(stateB.activePointer, null);
    assert.equal(stateB.version, 0);
  });
});
