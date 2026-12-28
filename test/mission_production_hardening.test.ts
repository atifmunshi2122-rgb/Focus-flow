import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Habit } from '../src/types/index.ts';
import type { StudySubject, StudyTopic } from '../src/types/study.ts';
import type { UserConfiguredObjective } from '../src/features/dailyMissionEngine/types/missionSource.types.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';
import {
  createInitialRotationState,
  resolveSequentialRotation,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import {
  completeServerSequentialRotationOccurrence,
  getMissionRotationTelemetrySnapshot,
  getServerRotationState,
  MISSION_QUERY_LIMITS,
  recordShadowDivergenceTelemetry,
  resetMemoryRotationStatesForTests,
  syncServerSequentialRotation,
} from '../server/dailyMissionRotationService.ts';

function makeLargeDataset(userId: string): RotationSourceDataset {
  const subjects: StudySubject[] = ['CS101', 'MA101', 'PH101'].map((code) => ({
    id: `sub_${code}`,
    userId,
    code,
    name: code,
    tierId: 'tier1_sem3',
    totalSubtopics: 200,
    completedSubtopics: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  }));

  const studyTopics: StudyTopic[] = Array.from({ length: 500 }, (_, i) => ({
    id: `t_${i}`,
    userId,
    subjectCode: subjects[i % 3].code,
    unit: `Unit ${Math.floor(i / 20) + 1}`,
    topic: `Topic ${i}`,
    subtopic: 'Core',
    priority: 'Medium',
    theory: false,
    practice: false,
    pyq: false,
    revisionCount: 0,
    rowIndex: i + 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  }));

  const habits: Habit[] = Array.from({ length: 100 }, (_, i) => ({
    id: `h_${i}`,
    userId,
    title: `Habit ${i}`,
    category: 'productivity',
    color: '#10b981',
    frequency: 'daily',
    targetDaysPerWeek: 7,
    completedDates: ['2026-12-26', '2026-12-27'],
    bestStreakDays: 2,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  }));

  const healthObjectives: UserConfiguredObjective[] = Array.from({ length: 100 }, (_, i) => ({
    id: `hl_${i}`,
    userId,
    kind: 'health',
    title: `Health ${i}`,
    schedule: 'daily',
    estimatedMinutes: 15,
    completedDates: ['2026-12-27'],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  }));

  return {
    userId,
    todayStr: '2026-12-28',
    timezone: 'Asia/Kolkata',
    nowIso: '2026-12-28T09:00:00.000Z',
    studySubjects: subjects,
    studyTopics,
    studyPlanTasks: [],
    studyRevisions: [],
    habits,
    healthObjectives,
  };
}

describe('Mission Engine Production Hardening (Scale, Security & Telemetry)', () => {
  beforeEach(() => {
    resetMemoryRotationStatesForTests();
  });

  it('1. handles 700-item multi-OS dataset with bounded query limits and records telemetry', async () => {
    assert.equal(MISSION_QUERY_LIMITS.studyTopics, 500);
    assert.equal(MISSION_QUERY_LIMITS.habits, 200);

    const sources = makeLargeDataset('u_load');
    const res = await syncServerSequentialRotation({
      userId: 'u_load',
      todayStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
      requestId: 'req_load_1',
      sourcesOverride: sources,
    });
    assert.equal(res.result.activeMission?.sourceId, 't_0');
    assert.equal(res.result.queues.counts.study, 500);
    assert.equal(res.result.queues.counts.habit, 100);
    assert.equal(res.result.queues.counts.health, 100);

    const snap = getMissionRotationTelemetrySnapshot();
    assert.equal(snap.totalSelections, 1);
    assert.equal(snap.assignmentSuccessCount, 1);
    assert.equal(snap.lastCandidateQueueSize, 700);
    assert.equal(snap.perOsDistribution.study, 1);
    assert.ok(snap.lastLatencyMs >= 0);
  });

  it('2. prevents cross-user injection and untrusted client completion bypass', async () => {
    const attackerSources = makeLargeDataset('u_attacker');
    // Inject a foreign task belonging to u_victim into dataset
    attackerSources.studyTopics = [
      {
        ...attackerSources.studyTopics![0],
        id: 'victim_secret_topic',
        userId: 'u_victim',
      },
      ...attackerSources.studyTopics!.slice(0, 5),
    ];

    const forgedClientState = {
      ...createInitialRotationState('u_victim', '2026-12-28'),
      userId: 'u_victim',
      completedOccurrences: {
        'study:topic:t_0:topic_stage:theory': '2026-12-28T08:00:00.000Z',
      },
    };

    const res = await syncServerSequentialRotation({
      userId: 'u_attacker',
      todayStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
      requestId: 'req_sec_1',
      clientState: forgedClientState,
      sourcesOverride: attackerSources,
    });
    // Server enforces authenticated owner userId and excludes victim's topic
    assert.equal(res.result.state.userId, 'u_attacker');
    assert.equal(
      res.result.queues.study.some((c) => c.identity.sourceRecordId === 'victim_secret_topic'),
      false
    );

    // Explicit /complete rejects unverified client tombstone when source topic is still incomplete
    const completeAttempt = await completeServerSequentialRotationOccurrence({
      userId: 'u_attacker',
      canonicalKey: 'study:t_1:topic_stage:theory',
      todayStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
      requestId: 'req_sec_complete',
      clientState: {
        ...res.result.state,
        completedOccurrences: {
          'study:t_1:topic_stage:theory': '2026-12-28T08:30:00.000Z',
        },
      },
      sourcesOverride: attackerSources,
    });
    assert.equal(
      completeAttempt.result.state.completedOccurrences['study:t_1:topic_stage:theory'],
      undefined
    );
  });

  it('3. serializes 10 concurrent mission generation requests without duplicate assignments', async () => {
    const sources = makeLargeDataset('u_conc');
    sources.studyTopics = sources.studyTopics!.slice(0, 10);

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        syncServerSequentialRotation({
          userId: 'u_conc',
          todayStr: '2026-12-28',
          timezone: 'Asia/Kolkata',
          requestId: `req_conc_${idx}`,
          deviceId: `device_${idx % 3}`,
          sourcesOverride: sources,
        })
      )
    );

    const assignedIds = new Set(results.map((r) => r.result.activeMission?.sourceId));
    assert.deepEqual(Array.from(assignedIds), ['t_0']);

    const snap = getMissionRotationTelemetrySnapshot();
    assert.equal(snap.assignmentSuccessCount, 1);
    assert.equal(snap.duplicatePreventedCount, 9);
  });

  it('4. handles delayed offline sync without regressing cursor or completion history', async () => {
    const sources = makeLargeDataset('u_offline');
    sources.studyTopics = sources.studyTopics!.slice(0, 5);

    const r1 = await syncServerSequentialRotation({
      userId: 'u_offline',
      todayStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
      requestId: 'req_off_1',
      sourcesOverride: sources,
    });

    // Complete t_0 theory on server
    sources.studyTopics = [
      { ...sources.studyTopics[0], theory: true },
      ...sources.studyTopics.slice(1),
    ];
    const r2 = await completeServerSequentialRotationOccurrence({
      userId: 'u_offline',
      canonicalKey: r1.result.state.activePointer!.canonicalKey,
      todayStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
      requestId: 'req_off_2',
      sourcesOverride: sources,
    });
    assert.ok(r2.result.state.completedOccurrences[r1.result.state.activePointer!.canonicalKey]);

    // Delayed offline client syncs stale v1 state
    const r3 = await syncServerSequentialRotation({
      userId: 'u_offline',
      todayStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
      requestId: 'req_off_3',
      clientState: r1.result.state,
      sourcesOverride: sources,
    });
    assert.ok(r3.result.state.completedOccurrences[r1.result.state.activePointer!.canonicalKey]);
    assert.equal(r3.result.state.nextOsIndex, r2.result.state.nextOsIndex);
  });

  it('5. rejects stale source data and tracks stale + shadow divergence telemetry without PII', async () => {
    const sources = makeLargeDataset('u_stale');
    sources.studyTopics = sources.studyTopics!.slice(0, 3);
    sources.isSourceDataStale = true;

    const res = await syncServerSequentialRotation({
      userId: 'u_stale',
      todayStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
      requestId: 'req_stale_1',
      sourcesOverride: sources,
    });
    assert.equal(res.result.reason, 'deferred_stale_source');
    assert.equal(res.result.activeMission, null);

    recordShadowDivergenceTelemetry(true);
    const snap = getMissionRotationTelemetrySnapshot();
    assert.equal(snap.staleRejectedCount, 1);
    assert.equal(snap.shadowDivergenceCount, 1);
    // Telemetry contains numeric counters only (no task titles or userId)
    assert.equal('userId' in snap, false);

    // Clean initial state read preserves isolation
    const stored = await getServerRotationState('u_other', '2026-12-28');
    assert.equal(stored.state.userId, 'u_other');
    assert.equal(stored.state.activePointer, null);

    // Direct engine stale check matches server behavior
    const directStale = resolveSequentialRotation({
      currentState: null,
      sources,
    });
    assert.equal(directStale.reason, 'deferred_stale_source');
  });
});
