import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Habit } from '../src/types/index.ts';
import type { StudyPlanTask, StudySubject, StudyTopic } from '../src/types/study.ts';
import type { UserConfiguredObjective } from '../src/features/dailyMissionEngine/types/missionSource.types.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';
import {
  buildOrderedHealthQueue,
  completeRotationOccurrenceAndAdvance,
  createInitialRotationState,
  resolveSequentialRotation,
  selectManualRotationOverride,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import { resolveAndPersistRotationLocally } from '../src/features/dailyMissionEngine/services/sequentialRotationStore.ts';
import {
  resetMemoryRotationStatesForTests,
  syncServerSequentialRotation,
} from '../server/dailyMissionRotationService.ts';

function makeSubject(code = 'CS101'): StudySubject {
  return {
    id: `sub_${code}`,
    userId: 'u_dsc',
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
    userId: 'u_dsc',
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
    userId: 'u_dsc',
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
    userId: 'u_dsc',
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
    userId: 'u_dsc',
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
    userId: 'u_dsc',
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

function installMockLocalStorage(opts?: { throwOnSet?: boolean }) {
  const store = new Map<string, string>();
  const mock = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (opts?.throwOnSet) throw new Error('Storage failed');
      store.set(k, String(v));
    },
    removeItem: (k: string) => store.delete(k),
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

describe('Deterministic Mission Selection Contract — 13 Required Tests', () => {
  beforeEach(() => {
    resetMemoryRotationStatesForTests();
    installMockLocalStorage();
  });

  it('1. preserves mandatory Study sequence even when a later topic has higher priority', () => {
    const sources = makeSources({
      strictSequenceEnforcement: true,
      studyTopics: [
        makeTopic({ id: 't_early', topic: 'Chapter 1', priority: 'Low', orderIndex: 1 }),
        makeTopic({ id: 't_later_high', topic: 'Chapter 2', priority: 'High', orderIndex: 2 }),
      ],
    });
    const res = resolveSequentialRotation({ currentState: null, sources });
    assert.equal(res.state.activePointer?.sourceRecordId, 't_early');
  });

  it('2. rejects ineligible high-priority tasks (e.g., prerequisite incomplete)', () => {
    const sources = makeSources({
      studyTopics: [
        makeTopic({ id: 't_high_blocked', topic: 'Advanced High', priority: 'High', orderIndex: 1 }),
        makeTopic({ id: 't_low_ready', topic: 'Prereq Low', priority: 'Low', orderIndex: 2 }),
      ],
      prerequisiteSourceKeys: {
        'study:t_high_blocked': ['study:t_low_ready'],
      },
    });
    const res = resolveSequentialRotation({ currentState: null, sources });
    assert.equal(res.state.activePointer?.sourceRecordId, 't_low_ready');

    const overrideAttempt = selectManualRotationOverride({
      currentState: res.state,
      sources,
      sourceModule: 'study',
      sourceRecordId: 't_high_blocked',
      allowReplaceActiveLock: true,
    });
    assert.equal(overrideAttempt.reason, 'override_rejected_ineligible');
  });

  it('3. prefers eligible high-priority task when sequence constraints are not blocking', () => {
    const sources = makeSources({
      healthObjectives: [
        makeHealth({ id: 'l_low', title: 'Optional', importance: 'low', orderIndex: 1 }),
        makeHealth({ id: 'l_high', title: 'Important', importance: 'high', schedule: 'once', scheduledDate: '2026-12-27', orderIndex: 2 }),
      ],
    });
    // l_high is overdue once (P1) while l_low is P4 -> l_high is eligible and preferred
    const res = resolveSequentialRotation({ currentState: null, sources });
    assert.equal(res.state.activePointer?.sourceRecordId, 'l_high');
  });

  it('4. balances backlog vs newly scheduled occurrences so old tasks never starve new tasks', () => {
    const sources = makeSources({
      strictSequenceEnforcement: false,
      backlogPolicy: { mode: 'fair_interleave', maxConsecutiveBacklog: 1 },
      studyPlanTasks: [
        makePlanTask({ id: 'old_1', title: 'Overdue 1', scheduledDate: '2026-12-26', priority: 'low' }),
        makePlanTask({ id: 'old_2', title: 'Overdue 2', scheduledDate: '2026-12-26', priority: 'low' }),
        makePlanTask({ id: 'today_1', title: 'Today Task', scheduledDate: '2026-12-28', priority: 'medium' }),
      ],
    });

    // Pick 1: old_1 (P0 overdue) -> consecutiveBacklogSelections becomes 1
    const r1 = resolveSequentialRotation({ currentState: null, sources });
    assert.equal(r1.state.activePointer?.sourceRecordId, 'old_1');
    assert.equal(r1.state.consecutiveBacklogSelections, 1);

    // Pick 2: consecutiveBacklogSelections (1) >= maxConsecutiveBacklog (1) -> today_1 wins over old_2!
    const r2 = completeRotationOccurrenceAndAdvance({
      currentState: r1.state,
      canonicalKey: r1.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedCompleted: true,
    });
    assert.equal(r2.state.activePointer?.sourceRecordId, 'today_1');
    assert.equal(r2.state.consecutiveBacklogSelections, 0);
  });

  it('5. skips empty OS queues cleanly without advancing cursor when all queues are empty', () => {
    const emptySources = makeSources();
    const emptyRes = resolveSequentialRotation({ currentState: null, sources: emptySources });
    assert.equal(emptyRes.activeMission, null);
    assert.equal(emptyRes.state.nextOsIndex, 0);

    // Study empty, Habit empty -> Health selected directly
    const onlyHealth = makeSources({
      healthObjectives: [makeHealth({ id: 'l1', title: 'Water' })],
    });
    const res = resolveSequentialRotation({ currentState: null, sources: onlyHealth });
    assert.equal(res.state.activePointer?.sourceModule, 'health');
    assert.deepEqual(res.skippedOs, ['study', 'habit']);
  });

  it('6. updates cursor and audit cursorUpdateResult=committed only after successful assignment', () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'Study 1', theory: true, practice: true, pyq: false })],
      habits: [makeHabit({ id: 'h1', title: 'Habit 1' })],
    });
    const r1 = resolveSequentialRotation({ currentState: null, sources, requestId: 'c_1' });
    assert.equal(r1.state.selectionAuditLog?.[0].cursorUpdateResult, 'committed');
    assert.deepEqual(r1.state.selectionAuditLog?.[0].eligibleOsQueues, ['study', 'habit']);

    const r2 = completeRotationOccurrenceAndAdvance({
      currentState: r1.state,
      canonicalKey: r1.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedCompleted: true,
    });
    assert.equal(r2.state.nextOsIndex, 1);
    assert.equal(r2.state.activePointer?.sourceRecordId, 'h1');
  });

  it('7. leaves cursor unchanged after failed assignment', () => {
    const initial = createInitialRotationState('u_dsc', '2026-12-28');
    // Stale/unverified source snapshot fails assignment validation -> cursor stays 0
    const failed = resolveSequentialRotation({
      currentState: initial,
      sources: makeSources({
        isSourceDataStale: true,
        studyTopics: [makeTopic({ id: 't1', topic: 'T1' })],
      }),
    });
    assert.equal(failed.reason, 'deferred_stale_source');
    assert.equal(failed.state.nextOsIndex, 0);
    assert.equal(failed.state.activePointer, null);
  });

  it('8. prevents two devices from assigning different active missions in a race', async () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'Shared Study' })],
      habits: [makeHabit({ id: 'h1', title: 'Shared Habit' })],
    });
    const [d1, d2] = await Promise.all([
      syncServerSequentialRotation({
        userId: 'u_dsc',
        todayStr: '2026-12-28',
        timezone: 'Asia/Kolkata',
        deviceId: 'laptop',
        requestId: 'race_1',
        sourcesOverride: sources,
      }),
      syncServerSequentialRotation({
        userId: 'u_dsc',
        todayStr: '2026-12-28',
        timezone: 'Asia/Kolkata',
        deviceId: 'phone',
        requestId: 'race_2',
        sourcesOverride: sources,
      }),
    ]);
    assert.equal(d1.result.state.activePointer?.canonicalKey, d2.result.state.activePointer?.canonicalKey);
  });

  it('9. handles source completion occurring mid-selection via atomic pre-commit revalidation', () => {
    const staleSelect = makeSources({
      studyTopics: [
        makeTopic({ id: 't1', topic: 'Completed Mid-Flight', orderIndex: 1, theory: true, practice: true, pyq: false }),
      ],
      habits: [makeHabit({ id: 'h1', title: 'Fallback Habit' })],
      revalidateSourcesBeforeCommit: () =>
        makeSources({
          nowIso: '2026-12-28T08:00:02.000Z',
          studyTopics: [
            makeTopic({ id: 't1', topic: 'Completed Mid-Flight', orderIndex: 1, theory: true, practice: true, pyq: true }),
          ],
          habits: [makeHabit({ id: 'h1', title: 'Fallback Habit' })],
        }),
    });

    const res = resolveSequentialRotation({ currentState: null, sources: staleSelect });
    // Pre-commit revalidation caught t1 completion -> rolled back & selected Habit h1!
    assert.equal(res.state.activePointer?.sourceRecordId, 'h1');
    assert.ok(res.state.lifecycleAuditLog?.some((e) => e.eventType === 'rollback'));
  });

  it('10. handles source schedule change occurring mid-selection via pre-commit revalidation', () => {
    const sources = makeSources({
      studyPlanTasks: [
        makePlanTask({
          id: 'pt_sched',
          title: 'Rescheduled Mid-Flight',
          scheduledDate: '2026-12-28',
          updatedAt: '2026-12-28T08:00:00.000Z',
        }),
      ],
      habits: [makeHabit({ id: 'h1', title: 'Habit Fallback' })],
      revalidateSourcesBeforeCommit: () =>
        makeSources({
          nowIso: '2026-12-28T08:00:03.000Z',
          studyPlanTasks: [
            makePlanTask({
              id: 'pt_sched',
              title: 'Rescheduled Mid-Flight',
              scheduledDate: '2026-12-30',
              updatedAt: '2026-12-28T08:00:02.000Z',
            }),
          ],
          habits: [makeHabit({ id: 'h1', title: 'Habit Fallback' })],
        }),
    });

    const res = resolveSequentialRotation({ currentState: null, sources });
    assert.equal(res.state.activePointer?.sourceRecordId, 'h1');
    assert.ok(res.state.lifecycleAuditLog?.some((e) => e.eventType === 'rollback'));
  });

  it('11. separates daily Habit occurrences and weekly Health occurrences cleanly', () => {
    // Weekly Health task completed on Monday 2026-12-28 (ISO week 2026-W53)
    const weeklyHealth = makeHealth({
      id: 'l_wk',
      title: 'Weekly Health Check',
      schedule: 'weekly',
      daysOfWeek: [1], // Mondays
      completedDates: ['2026-12-28'],
    });
    const sameWeek = buildOrderedHealthQueue({
      userId: 'u_dsc',
      todayStr: '2026-12-28',
      objectives: [weeklyHealth],
    });
    assert.equal(sameWeek.length, 0);

    // Next Monday 2027-01-04 (ISO week 2027-W01) -> eligible again with distinct week occurrence key!
    const nextWeek = buildOrderedHealthQueue({
      userId: 'u_dsc',
      todayStr: '2027-01-04',
      objectives: [weeklyHealth],
    });
    assert.equal(nextWeek.length, 1);
    assert.equal(nextWeek[0].identity.occurrenceKey, 'week:2027-W01');
  });

  it('12. enforces repeated request idempotency without cursor drift', async () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'Study 1' })],
      habits: [makeHabit({ id: 'h1', title: 'Habit 1' })],
    });
    const r1 = await resolveAndPersistRotationLocally({ sources, requestId: 'idem_1' });
    const r2 = await resolveAndPersistRotationLocally({ sources, requestId: 'idem_1' });
    assert.equal(r1.state.activePointer?.canonicalKey, r2.state.activePointer?.canonicalKey);
    assert.equal(r1.state.version, r2.state.version);
    assert.equal(r2.reason, 'retained_active');
  });

  it('13. prevents starvation across non-empty OS queues in continuous round-robin', () => {
    const sources = makeSources({
      studyTopics: [
        makeTopic({ id: 's1', topic: 'S1', orderIndex: 1, theory: true, practice: true, pyq: false }),
        makeTopic({ id: 's2', topic: 'S2', orderIndex: 2, theory: true, practice: true, pyq: false }),
      ],
      habits: [
        makeHabit({ id: 'h1', title: 'H1', orderIndex: 1 }),
        makeHabit({ id: 'h2', title: 'H2', orderIndex: 2 }),
      ],
      healthObjectives: [
        makeHealth({ id: 'l1', title: 'L1', orderIndex: 1 }),
        makeHealth({ id: 'l2', title: 'L2', orderIndex: 2 }),
      ],
    });

    let state = resolveSequentialRotation({ currentState: null, sources }).state;
    const order: string[] = [];
    for (let i = 0; i < 6; i++) {
      assert.ok(state.activePointer);
      order.push(state.activePointer.sourceModule);
      state = completeRotationOccurrenceAndAdvance({
        currentState: state,
        canonicalKey: state.activePointer.canonicalKey,
        sources,
        sourceConfirmedCompleted: true,
      }).state;
    }
    assert.deepEqual(order, ['study', 'habit', 'health', 'study', 'habit', 'health']);
    assert.equal(state.fairness?.starvationWarnings.length ?? 0, 0);
  });
});
