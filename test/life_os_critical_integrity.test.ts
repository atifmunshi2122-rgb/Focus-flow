import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  appendGenerationDiagnosticsBounded,
  buildCanonicalCompletionEventKey,
  buildCanonicalRewardKey,
  buildMissionGenerationDiagnostics,
  canTransitionMissionState,
  decodeVersionedMetadata,
  deriveMissionLifecycleState,
  detectDuplicateGenerationKeys,
  encodeVersionedMetadata,
  generateDailyMissionBoard,
  isHistoricalMission,
  loadContextIntelligencePrefs,
  loadRolloutFlags,
  mergeSourceStateMonotonic,
  MISSION_METADATA_SCHEMA_VERSION,
  missionCompletionCoordinator,
  reconcileMissionWithAuthoritativeSource,
  registerIdempotentEventKey,
  rollbackRolloutToSafeShadow,
  saveRolloutFlags,
  toSyncedEnvelope,
  unwrapForRollback,
  verifyMissionIntegrityBeforeCompletion,
} from '../src/features/dailyMissionEngine/index.ts';
import type { Habit, Task } from '../src/types/index.ts';
import type { StudyRevision, StudyTopic } from '../src/types/study.ts';
import type { SystemQuest } from '../src/features/gamification/systemPopup/systemPopupStore.ts';

function makeLocalStorageMock() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
}

function makeTask(overrides: Partial<Task> & { id: string; title: string }): Task {
  return {
    userId: 'u_alpha',
    description: 'Sensitive personal details should not enter diagnostics',
    status: 'todo',
    priority: 'high',
    dueDate: '2026-12-27',
    completedAt: null,
    estimatedPomodoros: 1,
    completedPomodoros: 0,
    createdAt: '2026-12-20T08:00:00.000Z',
    updatedAt: '2026-12-27T08:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
}

const LIVE_FLAGS = {
  shadowMode: false,
  missionBoardEnabled: true,
  completionBridgeEnabled: true,
  schedulingAutomationEnabled: true,
  updatedAt: '2026-12-27T08:00:00.000Z',
};

describe('Critical System Addendum — State, Sync, Conflicts & Data Integrity', () => {
  it('1. Mission State Machine enforces valid transitions & separates deferred/skipped/historical from completed', () => {
    const baseBoard = generateDailyMissionBoard({
      userId: 'u_alpha',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      nowIso: '2026-12-27T09:00:00Z',
      tasks: [
        makeTask({ id: 't_ok', title: 'Active Task' }),
        makeTask({ id: 't_old', title: 'Old Completed', status: 'completed', completedAt: '2026-12-25T10:00:00.000Z' }),
        makeTask({ id: 't_today_done', title: 'Today Completed', status: 'completed', completedAt: '2026-12-27T08:00:00.000Z' }),
      ],
    });

    const active = baseBoard.missions.find((m) => m.sourceId === 't_ok')!;
    const todayDone = baseBoard.missions.find((m) => m.sourceId === 't_today_done')!;
    assert.ok(active);
    assert.ok(todayDone);
    // Earlier-day completed task is excluded from today's active mission board
    assert.equal(baseBoard.missions.some((m) => m.sourceId === 't_old'), false);
    const oldDone = { ...todayDone, completedAt: '2026-12-25T10:00:00.000Z' };

    assert.equal(deriveMissionLifecycleState(active, { todayStr: '2026-12-27' }), 'available');
    assert.equal(
      deriveMissionLifecycleState({ ...active, skippedForDate: '2026-12-27' }, { todayStr: '2026-12-27' }),
      'skipped'
    );
    assert.equal(
      deriveMissionLifecycleState({ ...active, deferredReason: 'Capacity full' }, { todayStr: '2026-12-27' }),
      'deferred'
    );
    assert.equal(
      deriveMissionLifecycleState({ ...active, dependencyStatus: 'locked' }, { todayStr: '2026-12-27' }),
      'blocked'
    );
    assert.equal(
      deriveMissionLifecycleState(active, { todayStr: '2026-12-27', failedMissionIds: new Set([active.missionId]) }),
      'failed'
    );
    assert.equal(isHistoricalMission(oldDone, '2026-12-27'), true);
    assert.equal(isHistoricalMission(todayDone, '2026-12-27'), false);

    // Invalid & repeated transitions blocked
    assert.equal(canTransitionMissionState('deferred', 'completed').allowed, false);
    assert.equal(canTransitionMissionState('skipped', 'completed').allowed, false);
    assert.equal(canTransitionMissionState('blocked', 'completed', { sourceConfirmed: true, prerequisiteIncomplete: true }).allowed, false);
    assert.equal(canTransitionMissionState('completed', 'completed').allowed, false);
    assert.equal(canTransitionMissionState('completed', 'available').allowed, false);
    // Authoritative source confirmation allowed for external completion & reversal
    assert.equal(canTransitionMissionState('deferred', 'completed', { sourceConfirmed: true }).allowed, true);
    assert.equal(canTransitionMissionState('completed', 'available', { sourceConfirmed: true }).allowed, true);
  });

  it('2. Concurrent completion from two devices executes exactly 1 write and 0 duplicate XP rewards', async () => {
    missionCompletionCoordinator.resetForTests();
    const task = makeTask({ id: 't_race', title: 'Concurrent Task' });
    const board = generateDailyMissionBoard({
      userId: 'u_alpha',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      nowIso: '2026-12-27T09:00:00Z',
      tasks: [task],
    });
    const mission = board.missions[0];

    let sourceWrites = 0;
    let xpAwards = 0;
    const processedRewards = new Set<string>();
    const rewardKey = buildCanonicalRewardKey(mission, 'u_alpha');

    const deps = {
      completeTask: async () => {
        await new Promise((r) => setTimeout(r, 15));
        sourceWrites += 1;
        if (registerIdempotentEventKey(processedRewards, rewardKey).accepted) {
          xpAwards += 1;
        }
      },
      completeStudyTopicStage: async () => {},
      recordStudyRecall: async () => {},
      completeStudyPlanTask: async () => {},
      advanceStudyGoal: async () => {},
      acceptHunterQuest: async () => {},
      toggleHabitForDate: async () => {},
      completeUserObjective: async () => {},
    };

    const [deviceA, deviceB] = await Promise.all([
      missionCompletionCoordinator.execute(mission, deps),
      missionCompletionCoordinator.execute(mission, deps),
    ]);

    const statuses = [deviceA.status, deviceB.status].sort();
    assert.deepEqual(statuses, ['completed', 'duplicate']);
    assert.equal(sourceWrites, 1);
    assert.equal(xpAwards, 1);

    // Repeated reward callback after completion is strictly ignored
    const dupReward = registerIdempotentEventKey(processedRewards, rewardKey);
    assert.equal(dupReward.accepted, false);
    assert.equal(dupReward.duplicate, true);
    assert.equal(xpAwards, 1);
  });

  it('3. Multi-device delayed sync & stale cache cannot overwrite newer server state', () => {
    const olderBoard = generateDailyMissionBoard({
      userId: 'u_alpha',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      nowIso: '2026-12-27T09:00:00Z',
      tasks: [makeTask({ id: 't_1', title: 'Sync Task', status: 'todo', updatedAt: '2026-12-27T08:00:00Z' })],
    });
    const newerBoard = generateDailyMissionBoard({
      userId: 'u_alpha',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      nowIso: '2026-12-27T10:00:00Z',
      tasks: [makeTask({ id: 't_1', title: 'Sync Task', status: 'completed', completedAt: '2026-12-27T09:30:00Z', updatedAt: '2026-12-27T09:30:00Z' })],
    });

    const currentNewer = toSyncedEnvelope(newerBoard.missions[0], 2);
    const delayedOlder = toSyncedEnvelope(olderBoard.missions[0], 1);

    const mergeResult = mergeSourceStateMonotonic({ current: currentNewer, incoming: delayedOlder });
    assert.equal(mergeResult.appliedIncoming, false);
    assert.equal(mergeResult.winner.mission.status, 'completed');

    // Equal timestamp favors authoritative completion
    const equalTsTodo = toSyncedEnvelope({ ...olderBoard.missions[0], updatedAt: '2026-12-27T09:30:00Z' }, 2);
    const equalTsDone = toSyncedEnvelope({ ...newerBoard.missions[0], updatedAt: '2026-12-27T09:30:00Z' }, 2);
    assert.equal(mergeSourceStateMonotonic({ current: equalTsTodo, incoming: equalTsDone }).winner.mission.status, 'completed');
    assert.deepEqual(detectDuplicateGenerationKeys(newerBoard.missions), []);
  });

  it('4. Source Conflict Resolution: external completion, deletion, habit check-in, revision reschedule & quest completion', () => {
    const taskBoard = generateDailyMissionBoard({
      userId: 'u_alpha',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      nowIso: '2026-12-27T09:00:00Z',
      tasks: [makeTask({ id: 't_del', title: 'Deleted Task' })],
    });
    const delMission = taskBoard.missions[0];

    // Deleted task
    const delRes = reconcileMissionWithAuthoritativeSource(delMission, {
      kind: 'task',
      record: makeTask({ id: 't_del', title: 'Deleted Task', deletedAt: '2026-12-27T09:10:00Z' }),
    });
    assert.equal(delRes.outcome, 'removed_deleted_source');
    assert.equal(delRes.invalidateCache, true);
    assert.equal(delRes.sourceMutated, false);

    // Missing task
    assert.equal(
      reconcileMissionWithAuthoritativeSource(delMission, { kind: 'task', record: null }).outcome,
      'removed_deleted_source'
    );

    // Study topic completed outside board
    const topicRes = reconcileMissionWithAuthoritativeSource(
      { ...delMission, sourceType: 'study_topic', sourceId: 'top_1' },
      {
        kind: 'study_topic',
        stage: 'practice',
        record: {
          id: 'top_1',
          userId: 'u_alpha',
          subjectCode: 'OS',
          unit: 'U1',
          topic: 'Scheduling',
          subtopic: 'RR',
          priority: 'High',
          theory: true,
          practice: true,
          pyq: false,
          revisionCount: 1,
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-27T09:20:00Z',
        } as StudyTopic,
      }
    );
    assert.equal(topicRes.outcome, 'resolved_to_completed');

    // Habit checked in on device B
    const habitRes = reconcileMissionWithAuthoritativeSource(
      { ...delMission, sourceType: 'habit', sourceId: 'hb_1' },
      {
        kind: 'habit',
        dateStr: '2026-12-27',
        record: {
          id: 'hb_1',
          userId: 'u_alpha',
          title: 'Walk',
          category: 'health',
          color: '#34D399',
          frequency: 'daily',
          targetDaysPerWeek: 7,
          completedDates: ['2026-12-27'],
          bestStreakDays: 4,
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-27T09:25:00Z',
        } as Habit,
      }
    );
    assert.equal(habitRes.outcome, 'resolved_to_completed');

    // Revision rescheduled outside board
    const revRes = reconcileMissionWithAuthoritativeSource(
      { ...delMission, sourceType: 'study_revision', sourceId: 'rev_1', dueDate: '2026-12-27' },
      {
        kind: 'study_revision',
        todayStr: '2026-12-27',
        record: {
          id: 'rev_1',
          userId: 'u_alpha',
          topicId: 'top_1',
          subjectCode: 'OS',
          topicTitle: 'RR',
          lastStudiedAt: '2026-12-27',
          nextRevisionAt: '2027-01-03',
          intervalDays: 7,
          repetition: 2,
          difficulty: 'easy',
          status: 'scheduled',
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-27T09:30:00Z',
        } as StudyRevision,
      }
    );
    assert.equal(revRes.outcome, 'rescheduled_from_source');
    assert.equal(revRes.updatedDueDate, '2027-01-03');
    assert.equal(revRes.nextLifecycleState, 'deferred');

    // Hunter quest completed externally
    const questRes = reconcileMissionWithAuthoritativeSource(
      { ...delMission, sourceType: 'hunter_quest', sourceId: 'q_1' },
      {
        kind: 'hunter_quest',
        record: {
          id: 'q_1',
          status: 'completed',
        } as SystemQuest,
      }
    );
    assert.equal(questRes.outcome, 'resolved_to_completed');
  });

  it('5. Data Integrity Guardian verifies ownership, existence, status, duplicates & reconciles before retry', () => {
    const task = makeTask({ id: 't_guard', title: 'Guarded Task' });
    const board = generateDailyMissionBoard({
      userId: 'u_alpha',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      nowIso: '2026-12-27T09:00:00Z',
      tasks: [task],
    });
    const mission = board.missions[0];

    // Ownership mismatch blocked
    const wrongOwner = verifyMissionIntegrityBeforeCompletion({
      mission,
      authenticatedUid: 'u_beta',
      freshSource: { kind: 'task', record: task },
      rolloutFlags: LIVE_FLAGS,
      processedCompletionKeys: new Set(),
    });
    assert.equal(wrongOwner.ok, false);
    assert.equal(wrongOwner.code, 'ownership_mismatch');

    // Already completed externally -> reconcile instead of double write
    const alreadyDone = verifyMissionIntegrityBeforeCompletion({
      mission,
      authenticatedUid: 'u_alpha',
      freshSource: { kind: 'task', record: { ...task, status: 'completed' } },
      rolloutFlags: LIVE_FLAGS,
      processedCompletionKeys: new Set(),
    });
    assert.equal(alreadyDone.ok, false);
    assert.equal(alreadyDone.action, 'reconcile_completed');

    // Deleted source -> remove cleanly
    const deletedCheck = verifyMissionIntegrityBeforeCompletion({
      mission,
      authenticatedUid: 'u_alpha',
      freshSource: { kind: 'task', record: { ...task, deletedAt: '2026-12-27T09:10:00Z' } },
      rolloutFlags: LIVE_FLAGS,
      processedCompletionKeys: new Set(),
    });
    assert.equal(deletedCheck.action, 'remove_deleted');

    // Duplicate completion event key blocked
    const evKey = buildCanonicalCompletionEventKey(mission, 'u_alpha');
    const dupCheck = verifyMissionIntegrityBeforeCompletion({
      mission,
      authenticatedUid: 'u_alpha',
      freshSource: { kind: 'task', record: task },
      rolloutFlags: LIVE_FLAGS,
      processedCompletionKeys: new Set([evKey]),
    });
    assert.equal(dupCheck.code, 'duplicate_completion_event');

    // Happy path proceeds
    const okCheck = verifyMissionIntegrityBeforeCompletion({
      mission,
      authenticatedUid: 'u_alpha',
      freshSource: { kind: 'task', record: task },
      rolloutFlags: LIVE_FLAGS,
      processedCompletionKeys: new Set(),
    });
    assert.equal(okCheck.ok, true);
    assert.equal(okCheck.action, 'proceed');
  });

  it('6. Schema versioning supports v0 legacy, v2 current, unknown future read-only & non-destructive rollback', () => {
    const origWindow = (globalThis as { window?: unknown }).window;
    const ls = makeLocalStorageMock();
    (globalThis as { window?: unknown }).window = { localStorage: ls };

    try {
      // Seed legacy unversioned v0 payload directly
      ls.setItem(
        'ff_life_os_context_v1_u_alpha',
        JSON.stringify({ activeDayProfile: 'weekend', energyLevel: 'high' })
      );
      const migrated = loadContextIntelligencePrefs('u_alpha');
      assert.equal(migrated.activeDayProfile, 'weekend');
      assert.equal(migrated.energyLevel, 'high');
      assert.equal(migrated.sleepStartHour, 23); // safe default filled

      // Unknown future schema version stays readable without wiping
      const future = decodeVersionedMetadata({
        raw: JSON.stringify({
          schemaVersion: 99,
          updatedAt: '2030-01-01T00:00:00Z',
          payload: { activeDayProfile: 'holiday' },
        }),
        defaults: { activeDayProfile: 'college_day', sleepStartHour: 23 },
      });
      assert.equal(future.status, 'future_version_readonly');
      assert.equal(future.data.activeDayProfile, 'holiday');
      assert.equal(future.data.sleepStartHour, 23);

      // Save v2 envelope & verify rollback helper
      const savedFlags = saveRolloutFlags('u_alpha', { shadowMode: false, missionBoardEnabled: true });
      const rawStored = JSON.parse(ls.getItem('ff_life_os_rollout_v1_u_alpha')!);
      assert.equal(rawStored.schemaVersion, MISSION_METADATA_SCHEMA_VERSION);
      assert.equal(unwrapForRollback(encodeVersionedMetadata(savedFlags)).missionBoardEnabled, true);

      const rolled = rollbackRolloutToSafeShadow('u_alpha');
      assert.equal(rolled.shadowMode, true);
      assert.equal(loadRolloutFlags('u_alpha').completionBridgeEnabled, false);
    } finally {
      (globalThis as { window?: unknown }).window = origWindow;
    }
  });

  it('7. Generation history diagnostics stay compact with zero personal titles or descriptions', () => {
    const board = generateDailyMissionBoard({
      userId: 'u_alpha',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      nowIso: '2026-12-27T09:00:00Z',
      tasks: [makeTask({ id: 't_secret', title: 'Private Medical Followup' })],
    });
    const diag = buildMissionGenerationDiagnostics(board);
    assert.equal(diag.length, 1);
    const serialized = JSON.stringify(diag[0]);
    assert.equal(serialized.includes('Private Medical Followup'), false);
    assert.equal(serialized.includes('Sensitive personal details'), false);
    assert.equal(diag[0].sourceRef, 'task:t_secret');
    assert.equal(diag[0].generationDate, '2026-12-27');

    const bounded = appendGenerationDiagnosticsBounded(diag, diag, 10);
    assert.equal(bounded.length, 1);
  });
});
