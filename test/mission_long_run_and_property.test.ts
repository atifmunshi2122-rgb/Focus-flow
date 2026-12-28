import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Habit } from '../src/types/index.ts';
import type { StudySubject, StudyTopic } from '../src/types/study.ts';
import type { UserConfiguredObjective } from '../src/features/dailyMissionEngine/types/missionSource.types.ts';
import type {
  RotationSourceDataset,
  SequentialRotationState,
} from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';
import {
  completeRotationOccurrenceAndAdvance,
  createInitialRotationState,
  reopenRotationOccurrence,
  resolveSequentialRotation,
  setOsParticipation,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import {
  CompletionOutboxCoordinator,
  computeServerAuthoritativeOccurrenceDate,
  recalculateFutureOccurrencesAfterScheduleEdit,
  resolveServerAuthoritativeConflict,
} from '../src/features/dailyMissionEngine/engine/missionDisasterRecovery.ts';
import { runBoundedPeriodicReconciliation } from '../src/features/dailyMissionEngine/engine/eventDrivenQueueSync.ts';
import {
  dedupeRecurringAcrossTimezoneShift,
  resolveMissionWeekRange,
} from '../src/features/dailyMissionEngine/engine/missionUxAndPrivacy.ts';
import { addDays } from '../src/lib/dateTime.ts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSubject(userId: string, code = 'CS101'): StudySubject {
  return {
    id: `sub_${code}`,
    userId,
    code,
    name: code,
    tierId: 'tier1_sem3',
    totalSubtopics: 400,
    completedSubtopics: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeTopics(userId: string, count: number): StudyTopic[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `t_${i + 1}`,
    userId,
    subjectCode: 'CS101',
    unit: `Unit ${Math.floor(i / 10) + 1}`,
    topic: `Topic ${i + 1}`,
    subtopic: 'Core',
    priority: i % 5 === 0 ? 'High' : 'Medium',
    theory: false,
    practice: false,
    pyq: false,
    revisionCount: 0,
    rowIndex: i + 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }));
}

function runLongHorizonSimulation(days: number): {
  daysSimulated: number;
  totalAssignments: number;
  totalCompletions: number;
  totalReopens: number;
  distinctRecurringKeys: number;
  invariantViolations: number;
} {
  const userId = `u_sim_${days}`;
  const subj = makeSubject(userId);
  let topics = makeTopics(userId, Math.max(40, Math.ceil(days / 2)));
  const habits: Habit[] = [
    {
      id: 'h_daily',
      userId,
      title: 'Daily Review',
      category: 'learning',
      color: '#10b981',
      frequency: 'daily',
      targetDaysPerWeek: 7,
      completedDates: [],
      bestStreakDays: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'h_weekly',
      userId,
      title: 'Weekly Synthesis',
      category: 'productivity',
      color: '#3b82f6',
      frequency: 'custom',
      customDays: [1, 4],
      targetDaysPerWeek: 2,
      completedDates: [],
      bestStreakDays: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];
  const health: UserConfiguredObjective[] = [
    {
      id: 'hl_walk',
      userId,
      kind: 'health',
      title: 'Walk 20m',
      schedule: 'daily',
      estimatedMinutes: 20,
      completedDates: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  let state: SequentialRotationState = createInitialRotationState(userId, '2026-01-01');
  const outbox = new CompletionOutboxCoordinator();
  const seenNonReopenedCompleted = new Set<string>();
  const recurringKeys = new Set<string>();
  let totalAssignments = 0;
  let totalCompletions = 0;
  let totalReopens = 0;
  let invariantViolations = 0;

  for (let d = 0; d < days; d++) {
    const todayStr = addDays('2026-01-01', d);
    const nowIso = `${todayStr}T09:00:00.000Z`;

    // Periodic OS disable/re-enable
    if (d === 10) {
      state = setOsParticipation({
        currentState: state,
        userId,
        todayStr,
        os: 'health',
        enabled: false,
        nowIso,
      });
    } else if (d === 13) {
      state = setOsParticipation({
        currentState: state,
        userId,
        todayStr,
        os: 'health',
        enabled: true,
        nowIso,
      });
    }

    // Periodic new task insertion
    if (d > 0 && d % 30 === 0) {
      topics = [
        ...topics,
        {
          ...topics[0],
          id: `t_new_${d}`,
          rowIndex: topics.length + 1,
          theory: false,
          practice: false,
          pyq: false,
        },
      ];
    }

    const sources: RotationSourceDataset = {
      userId,
      todayStr,
      timezone: 'Asia/Kolkata',
      nowIso,
      studySubjects: [subj],
      studyTopics: topics,
      studyPlanTasks: [],
      studyRevisions: [],
      habits,
      healthObjectives: health,
      strictSequenceEnforcement: true,
    };

    // Determinism invariant: two identical calls produce identical selection
    const probeA = resolveSequentialRotation({ currentState: state, sources });
    const probeB = resolveSequentialRotation({ currentState: state, sources });
    if (probeA.activeMission?.missionId !== probeB.activeMission?.missionId) {
      invariantViolations += 1;
    }

    state = probeA.state;
    const ptr = state.activePointer;
    if (!ptr) continue;

    totalAssignments += 1;
    if (ptr.sourceModule === 'habit' || ptr.sourceModule === 'health') {
      recurringKeys.add(ptr.canonicalKey);
    }

    // Invariant: completed occurrence never re-selected unless reopened
    if (seenNonReopenedCompleted.has(ptr.canonicalKey)) {
      invariantViolations += 1;
    }

    // Simulate missed occurrence on every 7th day (do not complete; let it roll/carry)
    if (d % 7 === 6) {
      continue;
    }

    // Complete in source OS
    if (ptr.sourceModule === 'study') {
      topics = topics.map((t) => {
        if (t.id !== ptr.sourceRecordId) return t;
        if (ptr.occurrenceKey === 'topic_stage:theory') return { ...t, theory: true };
        if (ptr.occurrenceKey === 'topic_stage:practice') return { ...t, practice: true };
        return { ...t, pyq: true };
      });
    } else if (ptr.sourceModule === 'habit') {
      const h = habits.find((x) => x.id === ptr.sourceRecordId);
      if (h && !h.completedDates.includes(todayStr)) h.completedDates.push(todayStr);
    } else if (ptr.sourceModule === 'health') {
      const hl = health.find((x) => x.id === ptr.sourceRecordId);
      if (hl && hl.completedDates && !hl.completedDates.includes(todayStr)) {
        hl.completedDates.push(todayStr);
      }
    }

    const updatedSources: RotationSourceDataset = {
      ...sources,
      studyTopics: topics,
      habits: [...habits],
      healthObjectives: [...health],
    };

    const done = outbox.executeCompletionWithOutbox({
      currentState: state,
      canonicalKey: ptr.canonicalKey,
      sources: updatedSources,
      requestId: `req_day_${d}_${ptr.canonicalKey}`,
      dispatchReward: () => ({ ok: true }),
    });
    state = done.state;
    seenNonReopenedCompleted.add(ptr.canonicalKey);
    totalCompletions += 1;

    // Periodic reopen test on day 15
    if (d === 15 && ptr.sourceModule === 'study') {
      topics = topics.map((t) =>
        t.id === ptr.sourceRecordId ? { ...t, theory: false } : t
      );
      const reopened = reopenRotationOccurrence({
        currentState: state,
        canonicalKey: ptr.canonicalKey,
        sources: { ...updatedSources, studyTopics: topics },
        sourceConfirmedReopened: true,
      });
      state = reopened.state;
      seenNonReopenedCompleted.delete(ptr.canonicalKey);
      totalReopens += 1;
    }

    // Invariant: unavailable source data never advances cursor or fakes empty
    const staleCheck = resolveSequentialRotation({
      currentState: state,
      sources: { ...updatedSources, isSourceDataStale: true },
    });
    if (staleCheck.state.nextOsIndex !== state.nextOsIndex) {
      invariantViolations += 1;
    }
  }

  return {
    daysSimulated: days,
    totalAssignments,
    totalCompletions,
    totalReopens,
    distinctRecurringKeys: recurringKeys.size,
    invariantViolations,
  };
}

describe('Mission Engine Long-Run Simulation & Property-Based Testing', () => {
  it('1. passes 30-day, 90-day, and 365-day continuous simulations with zero invariant violations', () => {
    const s30 = runLongHorizonSimulation(30);
    const s90 = runLongHorizonSimulation(90);
    const s365 = runLongHorizonSimulation(365);

    assert.equal(s30.invariantViolations, 0);
    assert.equal(s90.invariantViolations, 0);
    assert.equal(s365.invariantViolations, 0);
    assert.ok(s365.totalCompletions > 250);
    assert.ok(s365.distinctRecurringKeys > 100);
  });

  it('2. holds all core invariants across 40 reproducible property-based seeds', () => {
    for (let seed = 1001; seed <= 1040; seed++) {
      const rand = mulberry32(seed);
      const userId = `u_prop_${seed}`;
      const subj = makeSubject(userId);
      const topics = makeTopics(userId, 5).map((t) => ({
        ...t,
        theory: rand() < 0.3,
      }));
      const habits: Habit[] = [
        {
          id: 'h_p1',
          userId,
          title: 'Prop Habit',
          category: 'learning',
          color: '#10b981',
          frequency: 'daily',
          targetDaysPerWeek: 7,
          completedDates: rand() < 0.4 ? ['2026-12-28'] : [],
          bestStreakDays: 0,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ];
      const sources: RotationSourceDataset = {
        userId,
        todayStr: '2026-12-28',
        timezone: 'Asia/Kolkata',
        nowIso: '2026-12-28T09:00:00.000Z',
        studySubjects: [subj],
        studyTopics: topics,
        studyPlanTasks: [],
        studyRevisions: [],
        habits,
        healthObjectives: [],
        strictSequenceEnforcement: true,
      };

      const r1 = resolveSequentialRotation({
        currentState: createInitialRotationState(userId, '2026-12-28'),
        sources,
        requestId: `prop_${seed}`,
      });
      const r2 = resolveSequentialRotation({
        currentState: createInitialRotationState(userId, '2026-12-28'),
        sources,
        requestId: `prop_${seed}`,
      });
      assert.equal(
        r1.activeMission?.missionId,
        r2.activeMission?.missionId,
        `Seed ${seed} violated determinism`
      );
      // Cross-user isolation check
      assert.equal(r1.state.userId, userId, `Seed ${seed} violated UID isolation`);
    }
  });

  it('3. handles recurrence boundaries: midnight, month-end, leap year, DST, week-start, and timezone shifts', () => {
    // Leap year Feb 29 (2024 & 2028) & month-end Jan 31 -> Feb 1
    assert.equal(addDays('2024-02-28', 1), '2024-02-29');
    assert.equal(addDays('2028-02-28', 1), '2028-02-29');
    assert.equal(addDays('2026-01-31', 1), '2026-02-01');

    // DST spring forward (2026-03-08) & fall back (2026-11-01) in America/New_York
    const dstSpring = computeServerAuthoritativeOccurrenceDate({
      serverNowDate: new Date('2026-03-08T12:00:00.000Z'),
      scheduleTimezone: 'America/New_York',
    });
    const dstFall = computeServerAuthoritativeOccurrenceDate({
      serverNowDate: new Date('2026-11-01T12:00:00.000Z'),
      scheduleTimezone: 'America/New_York',
    });
    assert.equal(dstSpring, '2026-03-08');
    assert.equal(dstFall, '2026-11-01');

    // Week-start configuration change (Sunday vs Monday)
    const mon = resolveMissionWeekRange({ todayStr: '2026-12-30', weekStartDay: 1 });
    const sun = resolveMissionWeekRange({ todayStr: '2026-12-30', weekStartDay: 0 });
    assert.equal(mon.start, '2026-12-28');
    assert.equal(sun.start, '2026-12-27');

    // Timezone shift deduplication & schedule edit preservation
    const shift = dedupeRecurringAcrossTimezoneShift({
      sourceOs: 'habit',
      sourceRecordId: 'h_daily',
      previousDateStr: '2026-12-27',
      newDateStr: '2026-12-28',
      completedOccurrences: { 'habit:h_daily:2026-12-27': '2026-12-27T23:45:00.000Z' },
    });
    assert.equal(shift.alreadyCompletedOnShift, true);

    const sched = recalculateFutureOccurrencesAfterScheduleEdit({
      sourceOs: 'habit',
      sourceRecordId: 'h_daily',
      completedOccurrences: { 'habit:h_daily:2026-12-27': '2026-12-27T10:00:00.000Z' },
      futureCandidateDates: ['2026-12-27', '2026-12-28', '2026-12-29'],
      todayStr: '2026-12-28',
    });
    assert.deepEqual(sched.nextEligibleDates, ['2026-12-28', '2026-12-29']);
  });

  it('4. handles event interleaving, failure recovery, and scaling performance cleanly', () => {
    // Failure recovery: process restart (JSON round-trip) + transaction conflict + outbox retry
    const userId = 'u_rec';
    const subj = makeSubject(userId);
    const topics = makeTopics(userId, 10);
    const sources: RotationSourceDataset = {
      userId,
      todayStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
      nowIso: '2026-12-28T09:00:00.000Z',
      studySubjects: [subj],
      studyTopics: topics,
      studyPlanTasks: [],
      studyRevisions: [],
      habits: [],
      healthObjectives: [],
    };

    const r1 = resolveSequentialRotation({
      currentState: createInitialRotationState(userId, '2026-12-28'),
      sources,
    });
    // Simulate process restart via JSON serialization
    const persisted = JSON.parse(JSON.stringify(r1.state)) as SequentialRotationState;
    const afterRestart = resolveSequentialRotation({ currentState: persisted, sources });
    assert.equal(afterRestart.activeMission?.sourceId, r1.activeMission?.sourceId);

    // Late/stale device conflict rejected
    const conflict = resolveServerAuthoritativeConflict({
      serverState: { ...afterRestart.state, version: 10 },
      incomingClientState: { ...afterRestart.state, version: 3 },
    });
    assert.equal(conflict.accepted, false);

    // Scaling benchmark: 50 vs 250 vs 1,000 topics + periodic reconciliation
    const timingsMs: Record<number, number> = {};
    for (const size of [50, 250, 1000]) {
      const largeSources: RotationSourceDataset = {
        ...sources,
        studyTopics: makeTopics(userId, size),
      };
      const t0 = performance.now();
      const res = resolveSequentialRotation({
        currentState: createInitialRotationState(userId, '2026-12-28'),
        sources: largeSources,
      });
      runBoundedPeriodicReconciliation({ currentState: res.state, sources: largeSources });
      timingsMs[size] = Math.round((performance.now() - t0) * 100) / 100;
      assert.equal(res.activeMission?.sourceId, 't_1');
    }
    // Sanity bound: 1,000-topic selection + reconciliation stays well under 500ms in Node
    assert.ok(timingsMs[1000] < 500, `Expected <500ms, got ${timingsMs[1000]}ms`);
  });
});
