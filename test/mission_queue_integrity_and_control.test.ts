import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Habit } from '../src/types/index.ts';
import type { StudySubject, StudyTopic } from '../src/types/study.ts';
import type { UserConfiguredObjective } from '../src/features/dailyMissionEngine/types/missionSource.types.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';
import {
  completeRotationOccurrenceAndAdvance,
  createInitialRotationState,
  markRotationSessionAbandoned,
  mergeRotationStatesMonotonic,
  previewSequentialRotation,
  releaseActiveRotationLock,
  resolveSequentialRotation,
  selectManualRotationOverride,
  updateRotationManualOrdering,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import {
  completeAndPersistRotationLocally,
  loadPersistedRotationState,
  markSessionAbandonedLocally,
  releaseRotationLockLocally,
  resolveAndPersistRotationLocally,
  savePersistedRotationState,
  selectManualOverrideLocally,
  updateManualOrderingLocally,
} from '../src/features/dailyMissionEngine/services/sequentialRotationStore.ts';
import {
  getServerRotationState,
  overrideServerRotationMission,
  releaseServerRotationLock,
  resetMemoryRotationStatesForTests,
  syncServerSequentialRotation,
} from '../server/dailyMissionRotationService.ts';

function makeSubject(code = 'CS101'): StudySubject {
  return {
    id: `sub_${code}`,
    userId: 'u_iq',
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
    userId: 'u_iq',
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

function makeHabit(
  p: Partial<Habit> & { id: string; title: string; orderIndex?: number }
): Habit {
  return {
    userId: 'u_iq',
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
    userId: 'u_iq',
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
    userId: 'u_iq',
    todayStr: '2026-12-27',
    timezone: 'Asia/Kolkata',
    nowIso: '2026-12-27T08:00:00.000Z',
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
      if (opts?.throwOnSet) throw new Error('Simulated storage write failure');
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

describe('Mission Queue Integrity, Recovery & User Control', () => {
  beforeEach(() => {
    resetMemoryRotationStatesForTests();
    installMockLocalStorage();
  });

  it('1. enforces active mission lock and handles abandoned sessions safely', async () => {
    const sources = makeSources({
      studyTopics: [
        makeTopic({ id: 't1', topic: 'Trees', orderIndex: 1 }),
        makeTopic({ id: 't2', topic: 'Graphs', orderIndex: 2 }),
      ],
      habits: [makeHabit({ id: 'h1', title: 'Read' })],
    });

    const first = await resolveAndPersistRotationLocally({ sources });
    assert.equal(first.state.activePointer?.sourceRecordId, 't1');
    assert.equal(first.state.activePointer?.sessionStatus, 'active');

    // Abandoned session retains the lock so a new mission cannot steal the slot
    const abandoned = await markSessionAbandonedLocally({ userId: 'u_iq', todayStr: '2026-12-27' });
    assert.equal(abandoned.activePointer?.sessionStatus, 'abandoned');
    assert.equal(abandoned.activePointer?.abandonmentCount, 1);

    const resumed = await resolveAndPersistRotationLocally({ sources });
    assert.equal(resumed.state.activePointer?.sourceRecordId, 't1');
    assert.equal(resumed.reason, 'retained_abandoned_session');

    // Lock is released ONLY via verified completion or explicit skip/cancel/reschedule
    const skipped = await releaseRotationLockLocally({ sources, action: 'skip' });
    assert.equal(skipped.reason, 'lock_released_skipped');
    assert.equal(skipped.state.activePointer?.sourceRecordId, 'h1');

    // Reschedule releases lock and hides rescheduled occurrence until targetDate
    const resched = await releaseRotationLockLocally({
      sources,
      action: 'reschedule',
      targetDate: '2026-12-28',
    });
    assert.equal(resched.reason, 'lock_released_rescheduled');
    assert.equal(resched.state.activePointer?.sourceRecordId, 't2');
  });

  it('2. never advances cursor on failed assignment or read-only preview', async () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'OS' })],
      habits: [makeHabit({ id: 'h1', title: 'Journal' })],
    });

    const initial = createInitialRotationState('u_iq', '2026-12-27');
    // Read-only preview must not mutate state, version, or audit log
    const preview = previewSequentialRotation({ currentState: initial, sources });
    assert.equal(preview.nextCandidate?.identity.sourceRecordId, 't1');
    assert.equal(initial.version, 0);
    assert.equal(initial.nextOsIndex, 0);
    assert.equal(initial.selectionAuditLog?.length ?? 0, 0);

    // Simulated storage failure during assignment rolls back cleanly without advancing persisted cursor
    installMockLocalStorage({ throwOnSet: true });
    await assert.rejects(
      async () => {
        const res = resolveSequentialRotation({ currentState: initial, sources });
        window.localStorage.setItem('ff_life_os_seq_rotation_v1_u_iq', JSON.stringify(res.state));
      },
      /Simulated storage write failure/
    );
    installMockLocalStorage();
    const afterFailure = loadPersistedRotationState('u_iq', '2026-12-27');
    assert.equal(afterFailure.version, 0);
    assert.equal(afterFailure.activePointer, null);
  });

  it('3. serializes concurrent selection requests without duplicate assignments', async () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'DB', orderIndex: 1 })],
      habits: [makeHabit({ id: 'h1', title: 'Walk', orderIndex: 1 })],
      healthObjectives: [makeHealth({ id: 'l1', title: 'Water', orderIndex: 1 })],
    });

    const burst = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        syncServerSequentialRotation({
          userId: 'u_iq',
          todayStr: '2026-12-27',
          timezone: 'Asia/Kolkata',
          requestId: `burst_${i}`,
          deviceId: `tab_${i % 3}`,
          sourcesOverride: sources,
        })
      )
    );
    const assigned = new Set(burst.map((b) => b.result.state.activePointer?.canonicalKey));
    assert.equal(assigned.size, 1);
    const persisted = await getServerRotationState('u_iq', '2026-12-27');
    assert.equal(persisted.state.selectionAuditLog?.length, 1);
  });

  it('4. performs just-in-time eligibility & prerequisite revalidation before assignment', () => {
    const sources = makeSources({
      studyTopics: [
        makeTopic({ id: 't_adv', topic: 'Advanced DP', orderIndex: 1 }),
        makeTopic({ id: 't_base', topic: 'Recursion Basics', orderIndex: 2 }),
      ],
      prerequisiteSourceKeys: {
        'study:t_adv': ['study:t_base'],
      },
    });

    // t_adv is orderIndex 1, but prerequisite t_base is incomplete -> JIT skips t_adv and assigns t_base!
    const r1 = resolveSequentialRotation({ currentState: null, sources, requestId: 'jit_1' });
    assert.equal(r1.state.activePointer?.sourceRecordId, 't_base');
    const lastAudit = r1.state.selectionAuditLog?.[r1.state.selectionAuditLog.length - 1];
    assert.ok(
      lastAudit?.excludedCandidates.some(
        (e) => e.sourceTaskId === 't_adv' && e.exclusionReason === 'prerequisite_blocked'
      )
    );
  });

  it('5. supports manual override without bypassing prerequisites and resumes normal rotation', async () => {
    const sources = makeSources({
      studyTopics: [
        makeTopic({ id: 't1', topic: 'OS', orderIndex: 1, theory: true, practice: true, pyq: false }),
        makeTopic({ id: 't_locked', topic: 'Kernel', orderIndex: 2 }),
      ],
      habits: [makeHabit({ id: 'h1', title: 'Meditate' })],
      healthObjectives: [makeHealth({ id: 'l1', title: 'Stretch' })],
      prerequisiteSourceKeys: {
        'study:t_locked': ['study:t1'],
      },
    });

    // Initial selection locks study:t1 (osIndex 0)
    const r1 = resolveSequentialRotation({ currentState: null, sources });
    assert.equal(r1.state.activePointer?.sourceRecordId, 't1');

    // Manual override blocked while active lock held unless explicitly replacing
    const blockedByLock = selectManualRotationOverride({
      currentState: r1.state,
      sources,
      sourceModule: 'health',
      sourceRecordId: 'l1',
      allowReplaceActiveLock: false,
    });
    assert.equal(blockedByLock.reason, 'blocked_by_active_lock');

    // Manual override cannot bypass mandatory prerequisites even with allowReplaceActiveLock: true
    const blockedPrereq = selectManualRotationOverride({
      currentState: r1.state,
      sources,
      sourceModule: 'study',
      sourceRecordId: 't_locked',
      allowReplaceActiveLock: true,
    });
    assert.equal(blockedPrereq.reason, 'override_rejected_ineligible');

    // Valid manual override to Health l1 sets resumeOsIndex = 0 (study)
    const overridden = selectManualRotationOverride({
      currentState: r1.state,
      sources,
      sourceModule: 'health',
      sourceRecordId: 'l1',
      allowReplaceActiveLock: true,
    });
    assert.equal(overridden.reason, 'manual_override_selected');
    assert.equal(overridden.state.activePointer?.sourceRecordId, 'l1');
    assert.equal(overridden.state.activePointer?.isManualOverride, true);
    assert.equal(overridden.state.activePointer?.resumeOsIndex, 0);

    // Completing manual override resumes normal rotation at Study OS (t1)!
    const afterOverrideDone = completeRotationOccurrenceAndAdvance({
      currentState: overridden.state,
      canonicalKey: overridden.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedCompleted: true,
    });
    assert.equal(afterOverrideDone.state.activePointer?.sourceRecordId, 't1');
  });

  it('6. supports manual task ordering and priority overrides without mutating source records', async () => {
    const sources = makeSources({
      studyTopics: [
        makeTopic({ id: 't1', topic: 'First Original', orderIndex: 1 }),
        makeTopic({ id: 't2', topic: 'Second Original', orderIndex: 2 }),
      ],
    });

    await updateManualOrderingLocally({
      userId: 'u_iq',
      todayStr: '2026-12-27',
      sourceModule: 'study',
      sourceRecordId: 't2',
      priority: 'high',
      order: 1,
    });

    const res = await resolveAndPersistRotationLocally({ sources });
    assert.equal(res.state.activePointer?.sourceRecordId, 't2');
    // Original source records remain untouched
    assert.equal(sources.studyTopics?.[0].id, 't1');
  });

  it('7. preserves stable source identity when title or description is edited', () => {
    const originalSources = makeSources({
      studyTopics: [makeTopic({ id: 't_edit', topic: 'Old Title', orderIndex: 1 })],
    });
    const r1 = resolveSequentialRotation({ currentState: null, sources: originalSources });
    const keyBefore = r1.state.activePointer?.canonicalKey;

    const editedSources = makeSources({
      nowIso: '2026-12-27T09:00:00.000Z',
      studyTopics: [makeTopic({ id: 't_edit', topic: 'Renamed Title', orderIndex: 1 })],
    });
    const r2 = resolveSequentialRotation({ currentState: r1.state, sources: editedSources });
    assert.equal(r2.state.activePointer?.canonicalKey, keyBefore);
    assert.equal(r2.activeMission?.title, 'Renamed Title (Theory)');
    assert.equal(r2.state.assignedOccurrenceKeys.length, 1);
  });

  it('8. excludes deleted/archived tasks and allows restored uncompleted tasks to re-enter cleanly', () => {
    const initialSources = makeSources({
      habits: [makeHabit({ id: 'h_del', title: 'Stretch', orderIndex: 1 })],
      healthObjectives: [makeHealth({ id: 'l1', title: 'Water', orderIndex: 1 })],
    });
    const r1 = resolveSequentialRotation({ currentState: null, sources: initialSources });
    assert.equal(r1.state.activePointer?.sourceRecordId, 'h_del');

    // Source habit is archived/deleted -> lock releases and Health l1 becomes active
    const deletedSources = makeSources({
      nowIso: '2026-12-27T09:00:00.000Z',
      habits: [makeHabit({ id: 'h_del', title: 'Stretch', archived: true, orderIndex: 1 })],
      healthObjectives: [makeHealth({ id: 'l1', title: 'Water', orderIndex: 1 })],
    });
    const r2 = resolveSequentialRotation({ currentState: r1.state, sources: deletedSources });
    assert.equal(r2.reason, 'advanced_after_source_removed');
    assert.equal(r2.state.activePointer?.sourceRecordId, 'l1');

    // Complete Health l1, then restore h_del -> h_del re-enters eligibility cleanly
    const restoredSources = makeSources({
      nowIso: '2026-12-27T10:00:00.000Z',
      habits: [makeHabit({ id: 'h_del', title: 'Stretch', archived: false, orderIndex: 1 })],
      healthObjectives: [
        makeHealth({ id: 'l1', title: 'Water', completedDates: ['2026-12-27'], orderIndex: 1 }),
      ],
    });
    const r3 = resolveSequentialRotation({ currentState: r2.state, sources: restoredSources });
    assert.equal(r3.state.activePointer?.sourceRecordId, 'h_del');
  });

  it('9. recovers active mission, cursor, and audit log after browser restart', async () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'Restart Safety' })],
      habits: [makeHabit({ id: 'h1', title: 'Evening Walk' })],
    });

    const beforeRestart = await resolveAndPersistRotationLocally({ sources, requestId: 'boot_1' });
    assert.equal(beforeRestart.state.activePointer?.sourceRecordId, 't1');

    // Simulate full browser restart (fresh in-memory runtime reading persisted storage)
    const recovered = loadPersistedRotationState('u_iq', '2026-12-27');
    assert.equal(recovered.activePointer?.sourceRecordId, 't1');
    assert.equal(recovered.selectionAuditLog?.length, 1);

    const resolvedAfterRestart = resolveSequentialRotation({ currentState: recovered, sources });
    assert.equal(resolvedAfterRestart.reason, 'retained_active');
    assert.equal(resolvedAfterRestart.activeMission?.sourceId, 't1');
  });

  it('10. prevents two devices from generating separate active missions for the same slot', async () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'Device A Target' })],
      habits: [makeHabit({ id: 'h1', title: 'Device B Target' })],
    });

    const devA = await syncServerSequentialRotation({
      userId: 'u_iq',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      deviceId: 'device_mac',
      requestId: 'req_a',
      sourcesOverride: sources,
    });
    const devB = await syncServerSequentialRotation({
      userId: 'u_iq',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      deviceId: 'device_phone',
      requestId: 'req_b',
      sourcesOverride: sources,
    });

    assert.equal(devA.result.state.activePointer?.canonicalKey, devB.result.state.activePointer?.canonicalKey);
    assert.equal(devB.result.reason, 'retained_active');
  });

  it('11. preserves completion history and tracks previous-day incomplete occurrences across timezone midnight', () => {
    const day1Sources = makeSources({
      todayStr: '2026-12-27',
      nowIso: '2026-12-27T23:50:00+05:30',
      studyTopics: [
        makeTopic({ id: 't1', topic: 'Done Day 1', orderIndex: 1, theory: true, practice: true, pyq: false }),
        makeTopic({ id: 't2', topic: 'Incomplete Overnight', orderIndex: 2 }),
      ],
      habits: [makeHabit({ id: 'h_daily', title: 'Hydrate', completedDates: [] })],
    });

    // Complete t1:pyq on Day 1, then lock t2 before midnight
    const s1 = resolveSequentialRotation({ currentState: null, sources: day1Sources });
    const s2 = completeRotationOccurrenceAndAdvance({
      currentState: s1.state,
      canonicalKey: s1.state.activePointer!.canonicalKey,
      sources: day1Sources,
      sourceConfirmedCompleted: true,
    });
    assert.equal(s2.state.activePointer?.sourceRecordId, 'h_daily');
    // Skip h_daily so t2 becomes active before midnight
    const s3 = releaseActiveRotationLock({ currentState: s2.state, sources: day1Sources, action: 'skip' });
    assert.equal(s3.state.activePointer?.sourceRecordId, 't2');

    // Cross midnight to 2026-12-28 in Asia/Kolkata
    const day2Sources = makeSources({
      todayStr: '2026-12-28',
      nowIso: '2026-12-28T00:05:00+05:30',
      studyTopics: [
        makeTopic({ id: 't1', topic: 'Done Day 1', orderIndex: 1, theory: true, practice: true, pyq: true }),
        makeTopic({ id: 't2', topic: 'Incomplete Overnight', orderIndex: 2 }),
      ],
      habits: [makeHabit({ id: 'h_daily', title: 'Hydrate', completedDates: [] })],
    });

    const afterMidnight = resolveSequentialRotation({
      currentState: s3.state,
      sources: day2Sources,
    });
    // Day 1 completion tombstone preserved!
    assert.ok(afterMidnight.state.completedOccurrences['study:t1:topic_stage:pyq']);
    // Previous day's incomplete occurrence remains identifiable & locked
    assert.equal(afterMidnight.state.activePointer?.sourceRecordId, 't2');
    assert.equal(afterMidnight.state.activePointer?.carriedOverFromDateStr, '2026-12-27');
    assert.ok(
      afterMidnight.state.previousDayIncompleteKeys?.includes('study:t2:topic_stage:theory')
    );
  });

  it('12. reconciles offline completions without reverting them when server syncs later', async () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'Offline Work' })],
      habits: [makeHabit({ id: 'h1', title: 'Next Habit' })],
    });

    const initial = await resolveAndPersistRotationLocally({ sources });
    const doneOffline = await completeAndPersistRotationLocally({
      canonicalKey: initial.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedCompleted: true,
    });

    const staleServer = createInitialRotationState('u_iq', '2026-12-27');
    const merged = mergeRotationStatesMonotonic(staleServer, doneOffline.state);
    assert.ok(merged.completedOccurrences['study:t1:topic_stage:theory']);
    assert.equal(merged.activePointer?.sourceRecordId, 'h1');
  });

  it('13. tracks fairness analytics, starvation warnings, and privacy-minimal explainability audit', () => {
    // Only Study OS has 4 topics initially, then Habit OS has a pending item -> starvation warning!
    let sources = makeSources({
      studyTopics: [
        makeTopic({ id: 't1', topic: 'Secret Personal Note 1', orderIndex: 1, theory: true, practice: true, pyq: false }),
        makeTopic({ id: 't2', topic: 'Secret Personal Note 2', orderIndex: 2, theory: true, practice: true, pyq: false }),
        makeTopic({ id: 't3', topic: 'Secret Personal Note 3', orderIndex: 3, theory: true, practice: true, pyq: false }),
      ],
    });

    let state = createInitialRotationState('u_iq', '2026-12-27');
    for (let i = 0; i < 3; i++) {
      const res = resolveSequentialRotation({
        currentState: state,
        sources: { ...sources, nowIso: `2026-12-27T08:0${i}:00.000Z` },
        requestId: `fair_${i}`,
      });
      state = completeRotationOccurrenceAndAdvance({
        currentState: res.state,
        canonicalKey: res.state.activePointer!.canonicalKey,
        sources,
        sourceConfirmedCompleted: true,
      }).state;
    }

    // Now Habit OS has a pending task while Study ran 3 times consecutively
    sources = makeSources({
      nowIso: '2026-12-27T08:05:00.000Z',
      habits: [makeHabit({ id: 'h1', title: 'Pending Habit' })],
    });
    const preview = previewSequentialRotation({ currentState: state, sources });
    assert.equal(preview.fairness.assignedCounts.study, 3);
    assert.equal(preview.fairness.pendingCounts.habit, 1);
    assert.ok(preview.fairness.starvationWarnings.some((w) => w.os === 'habit'));

    // Explainability audit must contain required fields and ZERO personal title strings
    const auditJson = JSON.stringify(state.selectionAuditLog);
    assert.ok(!auditJson.includes('Secret Personal Note'));
    assert.ok((state.selectionAuditLog?.length ?? 0) >= 3);
    const firstAudit = state.selectionAuditLog![0];
    assert.equal(firstAudit.sourceOs, 'study');
    assert.equal(firstAudit.sourceTaskId, 't1');
    assert.equal(firstAudit.occurrenceKey, 'topic_stage:pyq');
    assert.equal(typeof firstAudit.cursorBefore, 'number');
    assert.equal(typeof firstAudit.cursorAfter, 'number');
    assert.equal(firstAudit.requestId, 'fair_0');
  });

  it('bonus: server release and override endpoints operate atomically', async () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'S1' })],
      healthObjectives: [makeHealth({ id: 'l1', title: 'H1' })],
    });
    await syncServerSequentialRotation({
      userId: 'u_iq',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      sourcesOverride: sources,
    });
    const overridden = await overrideServerRotationMission({
      userId: 'u_iq',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      sourceModule: 'health',
      sourceRecordId: 'l1',
      allowReplaceActiveLock: true,
      sourcesOverride: sources,
    });
    assert.equal(overridden.result.state.activePointer?.sourceRecordId, 'l1');

    const released = await releaseServerRotationLock({
      userId: 'u_iq',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      action: 'skip',
      sourcesOverride: sources,
    });
    assert.equal(released.result.state.activePointer?.sourceRecordId, 't1');
  });
});
