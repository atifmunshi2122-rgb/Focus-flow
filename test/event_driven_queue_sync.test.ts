import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Habit } from '../src/types/index.ts';
import type { StudySubject, StudyTopic } from '../src/types/study.ts';
import type { UserConfiguredObjective } from '../src/features/dailyMissionEngine/types/missionSource.types.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';
import {
  createInitialRotationState,
  resolveSequentialRotation,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import {
  EventDrivenQueueSynchronizer,
  runBoundedPeriodicReconciliation,
} from '../src/features/dailyMissionEngine/engine/eventDrivenQueueSync.ts';
import {
  DEFAULT_MISSION_SCHEDULE_CONFIG,
  type DailyMissionBoardSnapshot,
} from '../src/features/dailyMissionEngine/types/mission.types.ts';
import {
  getCachedMissionBoard,
  setCachedMissionBoard,
} from '../src/features/dailyMissionEngine/services/missionCache.ts';
import { syncServerSequentialRotation } from '../server/dailyMissionRotationService.ts';

function makeSources(overrides: Partial<RotationSourceDataset> = {}): RotationSourceDataset {
  const subj: StudySubject = {
    id: 'sub_CS101',
    userId: 'u_ev',
    code: 'CS101',
    name: 'CS101',
    tierId: 'tier1_sem3',
    totalSubtopics: 4,
    completedSubtopics: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const t1: StudyTopic = {
    id: 't_1',
    userId: 'u_ev',
    subjectCode: 'CS101',
    unit: 'Unit 1',
    topic: 'Arrays',
    subtopic: 'Core',
    priority: 'Medium',
    theory: false,
    practice: false,
    pyq: false,
    revisionCount: 0,
    rowIndex: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const t2: StudyTopic = { ...t1, id: 't_2', topic: 'Trees', rowIndex: 2 };
  const h1: Habit = {
    id: 'h_1',
    userId: 'u_ev',
    title: 'Journal',
    category: 'mindfulness',
    color: '#10b981',
    frequency: 'daily',
    targetDaysPerWeek: 7,
    completedDates: [],
    bestStreakDays: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const hl1: UserConfiguredObjective = {
    id: 'hl_1',
    userId: 'u_ev',
    kind: 'health',
    title: 'Walk',
    schedule: 'daily',
    estimatedMinutes: 20,
    completedDates: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };

  return {
    userId: 'u_ev',
    todayStr: '2026-12-28',
    timezone: 'Asia/Kolkata',
    nowIso: '2026-12-28T09:00:00.000Z',
    studySubjects: [subj],
    studyTopics: [t1, t2],
    studyPlanTasks: [],
    studyRevisions: [],
    habits: [h1],
    healthObjectives: [hl1],
    ...overrides,
  };
}

describe('Event-Driven Mission Recalculation & Queue Synchronization', () => {
  it('1. triggers immediate queue update on completion, invalidates cache, and prevents duplicate XP/Coins on replay', () => {
    const sync = new EventDrivenQueueSynchronizer();
    const sources = makeSources();
    const init = resolveSequentialRotation({
      currentState: createInitialRotationState('u_ev', '2026-12-28'),
      sources,
    });
    assert.equal(init.activeMission?.sourceId, 't_1');

    // Seed board cache and verify completion event invalidates it
    const cachedBoard: DailyMissionBoardSnapshot = {
      userId: 'u_ev',
      dateStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
      generatedAt: '2026-12-28T09:00:00.000Z',
      missions: [],
      criticalDirectives: [],
      focusedMissions: [],
      overflowMissions: [],
      completedMissions: [],
      progress: {
        dateStr: '2026-12-28',
        timezone: 'Asia/Kolkata',
        totalEligible: 0,
        completed: 0,
        remaining: 0,
        overdue: 0,
        completionRate: 0,
        estimatedWorkloadMinutes: 0,
        remainingWorkloadMinutes: 0,
        byCategory: {
          study: { category: 'study', label: 'Study', total: 0, completed: 0, pending: 0, overdue: 0, percent: 0, estimatedMinutesRemaining: 0 },
          hunter: { category: 'hunter', label: 'Hunter', total: 0, completed: 0, pending: 0, overdue: 0, percent: 0, estimatedMinutesRemaining: 0 },
          habits: { category: 'habits', label: 'Habits', total: 0, completed: 0, pending: 0, overdue: 0, percent: 0, estimatedMinutesRemaining: 0 },
          health: { category: 'health', label: 'Health', total: 0, completed: 0, pending: 0, overdue: 0, percent: 0, estimatedMinutesRemaining: 0 },
          maintenance: { category: 'maintenance', label: 'Maintenance', total: 0, completed: 0, pending: 0, overdue: 0, percent: 0, estimatedMinutesRemaining: 0 },
          tasks: { category: 'tasks', label: 'Tasks', total: 0, completed: 0, pending: 0, overdue: 0, percent: 0, estimatedMinutesRemaining: 0 },
        },
      },
      duplicatesRemoved: 0,
      config: DEFAULT_MISSION_SCHEDULE_CONFIG,
    };
    setCachedMissionBoard(cachedBoard);
    assert.ok(getCachedMissionBoard('u_ev', '2026-12-28'));

    const completedSources = makeSources();
    completedSources.studyTopics = [
      { ...completedSources.studyTopics![0], theory: true },
      completedSources.studyTopics![1],
    ];

    const ev = {
      eventId: 'ev_comp_1',
      eventType: 'task_completed' as const,
      sourceOs: 'study' as const,
      sourceRecordId: 't_1',
      canonicalKey: init.state.activePointer!.canonicalKey,
      sourceRevision: 10,
      emittedAtIso: '2026-12-28T09:10:00.000Z',
    };

    const res = sync.processEvent({
      event: ev,
      currentState: init.state,
      sources: completedSources,
    });
    assert.equal(res.outcome.status, 'processed');
    assert.equal(res.outcome.globalRotationRevalidated, true);
    // Rotated to Habit OS after Study completion
    assert.equal(res.state.activePointer?.sourceModule, 'habit');
    assert.equal(getCachedMissionBoard('u_ev', '2026-12-28'), null);
    assert.equal(res.outcome.rewardIdempotencyKeys.length, 2);

    // Replay same eventId -> duplicate_ignored, no duplicate XP/Coin keys
    const replay = sync.processEvent({
      event: ev,
      currentState: res.state,
      sources: completedSources,
    });
    assert.equal(replay.outcome.status, 'duplicate_ignored');
    assert.equal(sync.getGrantedRewardKeys().length, 2);
  });

  it('2. performs selective queue invalidation and rejects out-of-order stale events', () => {
    const sync = new EventDrivenQueueSynchronizer();
    const sources = makeSources();
    const init = resolveSequentialRotation({
      currentState: createInitialRotationState('u_ev', '2026-12-28'),
      sources,
    });

    // Warm up cache with initial study event
    const r1 = sync.processEvent({
      event: {
        eventId: 'ev_ins_1',
        eventType: 'task_created',
        sourceOs: 'study',
        sourceRecordId: 't_2',
        sourceRevision: 20,
        emittedAtIso: '2026-12-28T09:05:00.000Z',
      },
      currentState: init.state,
      sources,
    });
    const countsAfterWarm = sync.getRebuildCounts();

    // Task reorder in Study OS only rebuilds Study queue, not Habit or Health
    const r2 = sync.processEvent({
      event: {
        eventId: 'ev_reord_1',
        eventType: 'task_reordered',
        sourceOs: 'study',
        sourceRecordId: 't_2',
        sourceRevision: 25,
        emittedAtIso: '2026-12-28T09:06:00.000Z',
      },
      currentState: r1.state,
      sources,
    });
    assert.deepEqual(r2.outcome.rebuiltOsQueues, ['study']);
    const countsAfterStudyOnly = sync.getRebuildCounts();
    assert.equal(countsAfterStudyOnly.study, countsAfterWarm.study + 1);
    assert.equal(countsAfterStudyOnly.habit, countsAfterWarm.habit);
    assert.equal(countsAfterStudyOnly.health, countsAfterWarm.health);

    // Out-of-order older event (revision 15 < 25) is rejected
    const stale = sync.processEvent({
      event: {
        eventId: 'ev_stale_old',
        eventType: 'schedule_modified',
        sourceOs: 'study',
        sourceRecordId: 't_2',
        sourceRevision: 15,
        emittedAtIso: '2026-12-28T09:01:00.000Z',
      },
      currentState: r2.state,
      sources,
    });
    assert.equal(stale.outcome.status, 'stale_out_of_order');
  });

  it('3. coalesces bulk updates into a single affected-OS rebuild while flushing urgent completions immediately', () => {
    const sync = new EventDrivenQueueSynchronizer();
    const sources = makeSources();
    // Warm up queues
    sync.processEvent({
      event: {
        eventId: 'ev_warm',
        eventType: 'task_created',
        sourceOs: 'study',
        sourceRecordId: 't_1',
        sourceRevision: 1,
        emittedAtIso: '2026-12-28T09:00:00.000Z',
      },
      currentState: createInitialRotationState('u_ev', '2026-12-28'),
      sources,
    });
    const beforeStudyCount = sync.getRebuildCounts().study;

    const bulk = Array.from({ length: 5 }, (_, i) => ({
      eventId: `ev_bulk_${i}`,
      eventType: 'task_created' as const,
      sourceOs: 'study' as const,
      sourceRecordId: `t_bulk_${i}`,
      sourceRevision: 100 + i,
      emittedAtIso: '2026-12-28T09:05:00.000Z',
    }));

    const buffered = sync.enqueueOrFlushBatch({
      events: bulk,
      currentState: null,
      sources,
      flushNow: false,
    });
    assert.equal(buffered.flushed, false);

    // Urgent completion triggers immediate flush & coalesces all 5 Study events into 1 rebuild
    const flushed = sync.enqueueOrFlushBatch({
      events: [
        {
          eventId: 'ev_urgent_done',
          eventType: 'task_completed',
          sourceOs: 'study',
          sourceRecordId: 't_1',
          sourceRevision: 200,
          emittedAtIso: '2026-12-28T09:06:00.000Z',
        },
      ],
      currentState: null,
      sources,
    });
    assert.equal(flushed.flushed, true);
    assert.deepEqual(flushed.rebuiltOsQueues, ['study']);
    assert.equal(sync.getRebuildCounts().study, beforeStudyCount + 1);
  });

  it('4. retries failed events with bounded backoff and moves exhausted events to dead-letter queue', () => {
    const sync = new EventDrivenQueueSynchronizer({ maxRetries: 2, baseBackoffMs: 50 });
    const sources = makeSources();
    const failEvent = {
      eventId: 'ev_fail_1',
      eventType: 'schedule_modified' as const,
      sourceOs: 'habit' as const,
      sourceRecordId: 'h_1',
      sourceRevision: 5,
      emittedAtIso: '2026-12-28T09:00:00.000Z',
    };

    const attempt1 = sync.processEvent({
      event: failEvent,
      currentState: null,
      sources,
      simulateProcessorError: true,
      nowMs: 1_000,
    });
    assert.equal(attempt1.outcome.status, 'failed_scheduled_retry');
    assert.equal(sync.getRetryQueue().length, 1);
    assert.equal(sync.getRetryQueue()[0].nextRetryAtMs, 1_050);

    const attempt2 = sync.processEvent({
      event: failEvent,
      currentState: null,
      sources,
      simulateProcessorError: true,
      nowMs: 1_100,
    });
    assert.equal(attempt2.outcome.status, 'dead_lettered');
    assert.equal(sync.getRetryQueue().length, 0);
    assert.equal(sync.getDeadLetterQueue().length, 1);
    assert.equal(sync.getDeadLetterQueue()[0].event.eventId, 'ev_fail_1');
  });

  it('5. runs idempotent periodic reconciliation and handles concurrent event + assignment safely', async () => {
    const sources = makeSources();
    const init = resolveSequentialRotation({
      currentState: createInitialRotationState('u_ev', '2026-12-28'),
      sources,
    });

    // Simulate a missed completion event in Study OS (t_1.theory became true without event)
    const updatedSources = makeSources();
    updatedSources.studyTopics = [
      { ...updatedSources.studyTopics![0], theory: true },
      updatedSources.studyTopics![1],
    ];

    const recon1 = runBoundedPeriodicReconciliation({
      currentState: init.state,
      sources: updatedSources,
    });
    assert.equal(recon1.report.missingSourceEventsDetected, 1);
    assert.equal(recon1.state.activePointer?.sourceModule, 'habit');

    // Re-running reconciliation is idempotent
    const recon2 = runBoundedPeriodicReconciliation({
      currentState: recon1.state,
      sources: updatedSources,
    });
    assert.equal(recon2.report.missingSourceEventsDetected, 0);

    // Concurrent event & server sync serialization
    const sync = new EventDrivenQueueSynchronizer();
    const [evRes, srvRes] = await Promise.all([
      Promise.resolve(
        sync.processEvent({
          event: {
            eventId: 'ev_conc_1',
            eventType: 'task_created',
            sourceOs: 'study',
            sourceRecordId: 't_2',
            sourceRevision: 30,
            emittedAtIso: '2026-12-28T09:15:00.000Z',
          },
          currentState: recon1.state,
          sources: updatedSources,
        })
      ),
      syncServerSequentialRotation({
        userId: 'u_ev',
        todayStr: '2026-12-28',
        timezone: 'Asia/Kolkata',
        requestId: 'req_conc_srv',
        sourcesOverride: updatedSources,
      }),
    ]);
    assert.ok(evRes.state);
    assert.ok(srvRes.result.state);
  });
});
