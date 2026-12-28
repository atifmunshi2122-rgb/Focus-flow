import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Habit } from '../src/types/index.ts';
import type { StudySubject, StudyTopic } from '../src/types/study.ts';
import type { UserConfiguredObjective } from '../src/features/dailyMissionEngine/types/missionSource.types.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';
import {
  buildMissionRewardIdempotencyKey,
  completeRotationOccurrenceAndAdvance,
  createInitialRotationState,
  detectCrossOsDuplicateSources,
  detectDependencyCycles,
  getRotationDiagnosticsSnapshot,
  mergeRotationStatesMonotonic,
  releaseActiveRotationLock,
  replaySequentialSelectionFromAudit,
  resolveSequentialRotation,
  setOsParticipation,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import {
  completeAndPersistRotationLocally,
  resolveAndPersistRotationLocally,
} from '../src/features/dailyMissionEngine/services/sequentialRotationStore.ts';
import {
  completeServerSequentialRotationOccurrence,
  resetMemoryRotationStatesForTests,
  syncServerSequentialRotation,
} from '../server/dailyMissionRotationService.ts';
import { recordServerUnifiedEvent } from '../server/unifiedRpgServerService.ts';
import type { DatabaseSchema } from '../server/db.ts';

function makeSubject(code = 'CS101'): StudySubject {
  return {
    id: `sub_${code}`,
    userId: 'u_fin',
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
    userId: 'u_fin',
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
    userId: 'u_fin',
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
    userId: 'u_fin',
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
    userId: 'u_fin',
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

describe('Cross-OS Mission Engine — Final Intelligence & Integrity Layer', () => {
  beforeEach(() => {
    resetMemoryRotationStatesForTests();
    installMockLocalStorage();
  });

  it('1. detects duplicate source representation across queues without merging distinct IDs', () => {
    const dupSet = detectCrossOsDuplicateSources({
      study: [
        {
          identity: {
            sourceModule: 'study',
            sourceKind: 'habit',
            sourceRecordId: 'shared_1',
            occurrenceKey: '2026-12-28',
            canonicalKey: 'study:shared_1:2026-12-28',
            missionId: 'm1',
            scheduledDate: '2026-12-28',
          },
          sortOrder: 0,
          sourceUpdatedAt: null,
          mission: {} as never,
        },
      ],
      habit: [
        {
          identity: {
            sourceModule: 'habit',
            sourceKind: 'habit',
            sourceRecordId: 'shared_1',
            occurrenceKey: '2026-12-28',
            canonicalKey: 'habit:shared_1:2026-12-28',
            missionId: 'm2',
            scheduledDate: '2026-12-28',
          },
          sortOrder: 0,
          sourceUpdatedAt: null,
          mission: {} as never,
        },
      ],
      health: [],
      counts: { study: 1, habit: 1, health: 0 },
      totalEligible: 2,
    });
    assert.ok(dupSet.has('habit:shared_1:2026-12-28'));
  });

  it('2. never merges distinct tasks solely because their titles are identical', () => {
    const sources = makeSources({
      studyTopics: [
        makeTopic({ id: 't_1', topic: 'Chapter 1 Revision', orderIndex: 1, theory: true, practice: true, pyq: false }),
        makeTopic({ id: 't_2', topic: 'Chapter 1 Revision', orderIndex: 2 }),
      ],
      habits: [
        makeHabit({ id: 'h_1', title: 'Read 20m', orderIndex: 1 }),
        makeHabit({ id: 'h_2', title: 'Read 20m', orderIndex: 2 }),
      ],
    });
    const r1 = resolveSequentialRotation({ currentState: null, sources });
    assert.equal(r1.state.activePointer?.sourceRecordId, 't_1');
    const r2 = completeRotationOccurrenceAndAdvance({
      currentState: r1.state,
      canonicalKey: r1.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedCompleted: true,
    });
    assert.equal(r2.state.activePointer?.sourceRecordId, 'h_1');
    const r3 = completeRotationOccurrenceAndAdvance({
      currentState: r2.state,
      canonicalKey: r2.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedCompleted: true,
    });
    assert.equal(r3.state.activePointer?.sourceRecordId, 't_2');
    const r4 = completeRotationOccurrenceAndAdvance({
      currentState: r3.state,
      canonicalKey: r3.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedCompleted: true,
    });
    assert.equal(r4.state.activePointer?.sourceRecordId, 'h_2');
  });

  it('3. enforces source-specific completion contracts across Study, Habit & Health OS', () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't_open', topic: 'Opened Not Done', theory: false, practice: false, pyq: false })],
      habits: [makeHabit({ id: 'h_day', title: 'Hydrate', completedDates: [] })],
      healthObjectives: [makeHealth({ id: 'l_day', title: 'Stretch', completedDates: [] })],
    });

    // Opening/previewing Study topic does not complete it; explicit /complete with pending source refuses!
    const r1 = resolveSequentialRotation({ currentState: null, sources });
    const refused = completeRotationOccurrenceAndAdvance({
      currentState: r1.state,
      canonicalKey: r1.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedCompleted: false,
    });
    assert.equal(refused.changed, false);
    assert.equal(refused.reason, 'retained_active');

    // Habit check-in on 2026-12-28 completes only 2026-12-28 occurrence, remains eligible on 2026-12-29
    const hDone = resolveSequentialRotation({
      currentState: null,
      sources: makeSources({
        habits: [makeHabit({ id: 'h_day', title: 'Hydrate', completedDates: ['2026-12-28'] })],
      }),
    });
    assert.equal(hDone.activeMission, null);
    const hNextDay = resolveSequentialRotation({
      currentState: hDone.state,
      sources: makeSources({
        todayStr: '2026-12-29',
        habits: [makeHabit({ id: 'h_day', title: 'Hydrate', completedDates: ['2026-12-28'] })],
      }),
    });
    assert.equal(hNextDay.state.activePointer?.sourceRecordId, 'h_day');
  });

  it('4. preserves and restores partial progress without resetting source state', () => {
    const sources = makeSources({
      studyTopics: [
        makeTopic({ id: 't_part', topic: 'OS Scheduling', theory: true, practice: false, pyq: false }),
      ],
      healthObjectives: [
        makeHealth({
          id: 'l_part',
          title: 'Walk 30 min',
          targetProgress: 30,
          progressUnit: 'min',
          progressByDate: { '2026-12-28': 15 },
        }),
      ],
    });

    const r1 = resolveSequentialRotation({ currentState: null, sources });
    assert.equal(r1.activeMission?.progress.current, 1);
    assert.equal(r1.activeMission?.progress.target, 3);
    assert.equal(r1.state.activePointer?.stage, 'practice');

    const r2 = completeRotationOccurrenceAndAdvance({
      currentState: r1.state,
      canonicalKey: r1.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedCompleted: true,
    });
    assert.equal(r2.activeMission?.sourceId, 'l_part');
    assert.equal(r2.activeMission?.progress.current, 15);
    assert.equal(r2.activeMission?.progress.target, 30);
    assert.equal(r2.activeMission?.isPartiallyCompleted, true);
  });

  it('5. automatically recovers blocked tasks when their blocking condition resolves', () => {
    const blockedSources = makeSources({
      studyTopics: [
        makeTopic({ id: 't_blocked', topic: 'Locked Topic', orderIndex: 1 }),
      ],
      habits: [makeHabit({ id: 'h_req', title: 'Prereq Habit', completedDates: [] })],
      prerequisiteSourceKeys: {
        'study:t_blocked': ['habit:h_req'],
      },
    });

    // t_blocked is blocked by habit:h_req -> habit:h_req selected, t_blocked recorded in blockedTasks
    const r1 = resolveSequentialRotation({ currentState: null, sources: blockedSources });
    assert.equal(r1.state.activePointer?.sourceRecordId, 'h_req');
    assert.equal(
      r1.state.blockedTasks?.['study:t_blocked:topic_stage:theory']?.blockCategory,
      'prerequisite'
    );

    // Complete habit:h_req -> t_blocked recovers automatically and becomes active!
    const r2 = completeRotationOccurrenceAndAdvance({
      currentState: r1.state,
      canonicalKey: r1.state.activePointer!.canonicalKey,
      sources: {
        ...blockedSources,
        habits: [makeHabit({ id: 'h_req', title: 'Prereq Habit', completedDates: ['2026-12-28'] })],
      },
      sourceConfirmedCompleted: true,
    });
    assert.equal(r2.state.activePointer?.sourceRecordId, 't_blocked');
    assert.equal(r2.state.blockedTasks?.['study:t_blocked:topic_stage:theory'], undefined);
  });

  it('6. supports disabling/re-enabling an OS while preserving its sequence cursor', () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'Study 1' })],
      habits: [makeHabit({ id: 'h1', title: 'Habit 1' })],
      healthObjectives: [makeHealth({ id: 'l1', title: 'Health 1' })],
    });

    // Assign Study (perOsSequenceCursor: 1), then disable Habit OS
    const r1 = resolveSequentialRotation({ currentState: null, sources });
    assert.equal(r1.state.osParticipation?.study.perOsSequenceCursor, 1);

    const habitDisabled = setOsParticipation({
      currentState: r1.state,
      userId: 'u_fin',
      todayStr: '2026-12-28',
      os: 'habit',
      enabled: false,
    });
    assert.equal(habitDisabled.osParticipation?.habit.enabled, false);
    assert.equal(habitDisabled.osParticipation?.habit.perOsSequenceCursor, 0);

    // Completing Study skips disabled Habit OS cleanly and selects Health OS
    const r2 = completeRotationOccurrenceAndAdvance({
      currentState: habitDisabled,
      canonicalKey: r1.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedCompleted: true,
    });
    assert.equal(r2.state.activePointer?.sourceRecordId, 'l1');

    // Re-enabling Habit OS restores participation with its cursor intact; after Health->Study, Habit h1 runs!
    const habitReenabled = setOsParticipation({
      currentState: r2.state,
      userId: 'u_fin',
      todayStr: '2026-12-28',
      os: 'habit',
      enabled: true,
    });
    const r3 = completeRotationOccurrenceAndAdvance({
      currentState: habitReenabled,
      canonicalKey: r2.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedCompleted: true,
    });
    assert.equal(r3.state.activePointer?.sourceRecordId, 't1');
    const r4 = completeRotationOccurrenceAndAdvance({
      currentState: r3.state,
      canonicalKey: r3.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedCompleted: true,
    });
    assert.equal(r4.state.activePointer?.sourceRecordId, 'h1');
  });

  it('7. separates Skip, Snooze, Pause, Blocked & Completed states and enforces skip cooldown', () => {
    const sources = makeSources({
      nowIso: '2026-12-28T08:00:00.000Z',
      studyTopics: [
        makeTopic({ id: 't1', topic: 'Topic 1', orderIndex: 1 }),
        makeTopic({ id: 't2', topic: 'Topic 2', orderIndex: 2 }),
      ],
      habits: [makeHabit({ id: 'h1', title: 'Habit 1' })],
    });

    const r1 = resolveSequentialRotation({ currentState: null, sources });
    // Skip t1 -> must NOT appear in completedOccurrences, cannot immediately re-select t1
    const skipped = releaseActiveRotationLock({
      currentState: r1.state,
      sources,
      action: 'skip',
    });
    assert.equal(skipped.state.completedOccurrences['study:t1:topic_stage:theory'], undefined);
    assert.ok(skipped.state.userOverrides?.skippedOccurrences['study:t1:topic_stage:theory']);
    assert.equal(skipped.state.activePointer?.sourceRecordId, 'h1');

    // Snooze h1 for 10 minutes -> snoozed state tracked distinctly
    const snoozed = releaseActiveRotationLock({
      currentState: skipped.state,
      sources,
      action: 'snooze',
      snoozeUntilIso: '2026-12-28T08:10:00.000Z',
    });
    assert.equal(snoozed.reason, 'lock_released_snoozed');
    assert.ok(snoozed.state.userOverrides?.snoozedOccurrences?.['habit:h1:2026-12-28']);
    assert.equal(snoozed.state.completedOccurrences['habit:h1:2026-12-28'], undefined);
    assert.equal(snoozed.state.activePointer?.sourceRecordId, 't2');
  });

  it('8. enforces daily workload count & time budgets while keeping overflow tasks pending', () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'Topic 1' })], // 30m default
      habits: [makeHabit({ id: 'h1', title: 'Habit 1' })], // 10m default
      capacityPolicy: {
        maxDailyMissions: 1,
        maxDailyMinutes: 35,
      },
    });

    const r1 = resolveSequentialRotation({ currentState: null, sources });
    assert.equal(r1.state.activePointer?.sourceRecordId, 't1');
    assert.equal(r1.state.dailyWorkload?.['2026-12-28']?.assignedCount, 1);

    // Completing t1 hits capacity (maxDailyMissions: 1) -> defers h1 without deleting/completing it!
    const r2 = completeRotationOccurrenceAndAdvance({
      currentState: r1.state,
      canonicalKey: r1.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedCompleted: true,
    });
    assert.equal(r2.activeMission, null);
    assert.equal(r2.state.completedOccurrences['habit:h1:2026-12-28'], undefined);
    assert.equal(r2.queues.habit.length, 1);
  });

  it('9. validates cross-OS dependencies and detects dependency cycles cleanly', () => {
    const cycles = detectDependencyCycles({
      'study:t_cyc': ['habit:h_cyc'],
      'habit:h_cyc': ['study:t_cyc'],
    });
    assert.ok(cycles.has('study:t_cyc'));
    assert.ok(cycles.has('habit:h_cyc'));

    const sources = makeSources({
      studyTopics: [
        makeTopic({ id: 't_cyc', topic: 'Cyclic Study', orderIndex: 1 }),
        makeTopic({ id: 't_ok', topic: 'Safe Study', orderIndex: 2 }),
      ],
      habits: [makeHabit({ id: 'h_cyc', title: 'Cyclic Habit' })],
      prerequisiteSourceKeys: {
        'study:t_cyc': ['habit:h_cyc'],
        'habit:h_cyc': ['study:t_cyc'],
      },
    });

    // Cyclic items are excluded safely; non-cyclic t_ok is assigned without deadlock
    const res = resolveSequentialRotation({ currentState: null, sources });
    assert.equal(res.state.activePointer?.sourceRecordId, 't_ok');
    const diag = getRotationDiagnosticsSnapshot(res.state, sources);
    assert.ok(diag.excludedCandidates.some((e) => e.exclusionReason === 'dependency_cycle'));
  });

  it('10. supports deterministic selection replay and privacy-minimal diagnostics', () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'Sensitive Private Topic Title' })],
      habits: [makeHabit({ id: 'h1', title: 'Sensitive Private Habit Title' })],
    });
    const stateBefore = createInitialRotationState('u_fin', '2026-12-28', '2026-12-28T08:00:00.000Z');
    const r1 = resolveSequentialRotation({
      currentState: stateBefore,
      sources,
      requestId: 'replay_req_1',
    });
    const audit = r1.state.selectionAuditLog![0];
    assert.ok(audit.eligibleCandidates && audit.eligibleCandidates.length >= 1);
    assert.ok(audit.sourceVersionsUsed);
    assert.ok(audit.perOsSequencePositions);
    assert.equal(audit.finalDecision, 'study:t1');

    // No personal titles leaked in diagnostics/audit
    const auditStr = JSON.stringify(r1.state.selectionAuditLog);
    assert.ok(!auditStr.includes('Sensitive Private'));

    const replay = replaySequentialSelectionFromAudit({
      stateBefore,
      sources,
      expectedAudit: audit,
    });
    assert.equal(replay.matches, true);
  });

  it('11. isolates reward idempotency keys and blocks duplicate XP/Coin rewards on repeated completion', async () => {
    const k1 = buildMissionRewardIdempotencyKey('study:t1:topic_stage:pyq', 'xp');
    const k2 = buildMissionRewardIdempotencyKey('study:t1:topic_stage:pyq', 'coins');
    assert.notEqual(k1, k2);
    assert.equal(k1, 'reward:xp:study:t1:topic_stage:pyq');

    const uid = `u_fin_rep_${Date.now()}`;
    const db = {
      users: [{ id: uid, name: 'Fin User', email: 'fin@example.com' }],
      tasks: [],
      focusSessions: [],
      studyRevisions: [],
      studyTopics: [],
      gamificationProfiles: [],
      xpTransactions: [],
      userSettings: [],
    } as unknown as DatabaseSchema;

    // Seed baseline unified state before task completes, then mark task completed in DB
    const { loadUnifiedServerState } = await import('../server/unifiedRpgServerService.ts');
    await loadUnifiedServerState(db, uid);
    (db.tasks as unknown as Array<Record<string, unknown>>).push({
      id: 'task_fin_1',
      userId: uid,
      title: 'Verified Task',
      status: 'completed',
      completedAt: '2026-12-28T08:00:00.000Z',
      createdAt: '2026-12-28T07:00:00.000Z',
      updatedAt: '2026-12-28T08:00:00.000Z',
    });

    const first = await recordServerUnifiedEvent(db, uid, {
      eventId: 'req_r1',
      sourceKey: 'task:task_fin_1',
      ownerUid: uid,
      type: 'TASK_COMPLETED',
      sourceRecordId: 'task_fin_1',
      occurredAt: '2026-12-28T08:00:00.000Z',
      verified: true,
    });
    const duplicate = await recordServerUnifiedEvent(db, uid, {
      eventId: 'req_r2_retry',
      sourceKey: 'task:task_fin_1',
      ownerUid: uid,
      type: 'TASK_COMPLETED',
      sourceRecordId: 'task_fin_1',
      occurredAt: '2026-12-28T08:00:05.000Z',
      verified: true,
    });
    assert.equal(first.status, 'applied');
    assert.equal(duplicate.status, 'duplicate');
    assert.equal(duplicate.xpAwarded, 0);
    assert.equal(duplicate.coinsAwarded, 0);
  });

  it('12. handles offline & concurrent completion requests without duplicate rotation or lost work', async () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'T1' })],
      habits: [makeHabit({ id: 'h1', title: 'H1' })],
      healthObjectives: [makeHealth({ id: 'l1', title: 'L1' })],
    });

    const init = await resolveAndPersistRotationLocally({ sources });
    const key = init.state.activePointer!.canonicalKey;

    // Concurrent completion burst for the same occurrence -> advances cursor at most ONCE
    const [c1, c2] = await Promise.all([
      completeAndPersistRotationLocally({
        canonicalKey: key,
        sources,
        requestId: 'conc_1',
        sourceConfirmedCompleted: true,
      }),
      completeAndPersistRotationLocally({
        canonicalKey: key,
        sources,
        requestId: 'conc_2',
        sourceConfirmedCompleted: true,
      }),
    ]);
    assert.equal(c1.changed, true);
    assert.equal(c2.changed, false);
    assert.equal(c2.reason, 'already_completed_idempotent');

    // Reconnect: authoritative source completion is synced to server before rotation sync
    const reconciledSources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'T1', theory: true })],
      habits: [makeHabit({ id: 'h1', title: 'H1' })],
      healthObjectives: [makeHealth({ id: 'l1', title: 'L1' })],
    });
    const srv = await syncServerSequentialRotation({
      userId: 'u_fin',
      todayStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
      clientState: c1.state,
      sourcesOverride: reconciledSources,
    });
    assert.ok(srv.result.state.completedOccurrences[key]);
    assert.equal(srv.result.state.activePointer?.sourceRecordId, 'h1');
  });
});
