import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeScheduleFeasibility,
  buildWeeklySchedulePreview,
  collectBusyTimeNotificationCandidates,
  computeBoundedDurationEstimate,
  createDefaultPersonalRoutineConfig,
  matchTaskToEnergyWindow,
  planTaskSessionsWithSplitting,
  recalculateFutureSchedule,
  resolvePersonalRoutineForDate,
  type PersonalRoutineConfig,
} from '../src/features/dailyMissionEngine/engine/personalRoutineEngine.ts';
import {
  createDefaultCollegeScheduleConfig,
  resolveAcademicWeekParity,
  resolveCollegeDaySchedule,
} from '../src/features/dailyMissionEngine/engine/collegeScheduleEngine.ts';
import { computeFreeTimeWindows } from '../src/features/dailyMissionEngine/engine/calendarMissionAllocator.ts';

function buildBaseRoutine(): PersonalRoutineConfig {
  return {
    ...createDefaultPersonalRoutineConfig('Asia/Kolkata'),
    preferredStudyStartTime: '07:00',
    preferredStudyEndTime: '22:00',
    dailyWorkloadLimitMinutes: 240,
    transitionBufferMinutes: 10,
    minBreakBetweenDemandingMinutes: 10,
    blocks: [
      {
        id: 'sleep',
        title: 'Night Sleep',
        category: 'sleep',
        protectionType: 'hard_block',
        recurrence: 'daily',
        startTime: '23:00',
        endTime: '07:00',
        enabled: true,
      },
      {
        id: 'coaching_mwf',
        title: 'Evening Coaching',
        category: 'tuition_coaching',
        protectionType: 'hard_block',
        recurrence: 'weekdays',
        weekdays: [1, 3, 5],
        startTime: '17:00',
        endTime: '19:00',
        bufferBeforeMinutes: 20,
        bufferAfterMinutes: 15,
        enabled: true,
      },
    ],
  };
}

test('bufferBeforeMinutes and bufferAfterMinutes block adjacent commute windows without double-counting', () => {
  const routine = buildBaseRoutine();
  // Monday 2026-12-28
  const monNoon = new Date('2026-12-28T06:30:00Z'); // 12:00 IST
  const resolved = resolvePersonalRoutineForDate(routine, null, monNoon, 'uid_1');
  const bufBefore = resolved.intervals.find((i) => i.id.endsWith(':buf_before'));
  const bufAfter = resolved.intervals.find((i) => i.id.endsWith(':buf_after'));
  assert.ok(bufBefore, 'Expected buffer before coaching');
  assert.equal(bufBefore.startMinute, 16 * 60 + 40);
  assert.equal(bufBefore.endMinute, 17 * 60);
  assert.ok(bufAfter, 'Expected buffer after coaching');
  assert.equal(bufAfter.startMinute, 19 * 60);
  assert.equal(bufAfter.endMinute, 19 * 60 + 15);

  const free = computeFreeTimeWindows({
    intervals: resolved.intervals
      .filter((i) => !i.allowsMissionsNow)
      .map((b) => ({
        intervalId: b.id,
        startMinute: b.startMinute,
        endMinute: b.endMinute,
        kind: 'hard_block' as const,
      })),
    workStartMinute: 16 * 60,
    workEndMinute: 20 * 60,
  });
  // Free windows should be 16:00-16:40 (40m) and 19:15-20:00 (45m)
  assert.deepEqual(
    free.map((w) => [w.startMinute, w.endMinute]),
    [
      [16 * 60, 16 * 60 + 40],
      [19 * 60 + 15, 20 * 60],
    ]
  );
});

test('A/B rotating week parity filters subject-wise college classes accurately', () => {
  const college = createDefaultCollegeScheduleConfig('Asia/Kolkata');
  college.enabled = true;
  college.weekCycleEnabled = true;
  college.weekCycleAnchorDate = '2026-12-28'; // Monday = Week A
  college.activeWeekdays = [1];
  college.weekdaySchedules[1] = {
    enabled: true,
    startTime: '09:00',
    endTime: '13:00',
    commuteBeforeMinutes: 0,
    commuteAfterMinutes: 0,
    blocks: [
      {
        id: 'lab_a',
        title: 'DBMS Lab (Week A)',
        kind: 'college_class',
        startTime: '09:00',
        endTime: '11:00',
        weekParity: 'week_a',
        allowMissions: false,
      },
      {
        id: 'lab_b',
        title: 'COA Lab (Week B)',
        kind: 'college_class',
        startTime: '09:00',
        endTime: '11:00',
        weekParity: 'week_b',
        allowMissions: false,
      },
    ],
  };

  assert.equal(resolveAcademicWeekParity(college, '2026-12-28'), 'week_a');
  assert.equal(resolveAcademicWeekParity(college, '2027-01-04'), 'week_b');

  const dayA = resolveCollegeDaySchedule(college, new Date('2026-12-28T05:00:00Z'), 'uid_1');
  const dayB = resolveCollegeDaySchedule(college, new Date('2027-01-04T05:00:00Z'), 'uid_1');
  assert.equal(dayA.allBlocks.some((b) => b.sourceBlockId === 'lab_a'), true);
  assert.equal(dayA.allBlocks.some((b) => b.sourceBlockId === 'lab_b'), false);
  assert.equal(dayB.allBlocks.some((b) => b.sourceBlockId === 'lab_b'), true);
  assert.equal(dayB.allBlocks.some((b) => b.sourceBlockId === 'lab_a'), false);
});

test('planTaskSessionsWithSplitting splits only splittable tasks and merges tiny tails', () => {
  const intact = planTaskSessionsWithSplitting({
    taskId: 'exam_mock',
    title: 'Full Mock Exam',
    totalMinutes: 120,
    splittable: false,
  });
  assert.equal(intact.length, 1);
  assert.equal(intact[0].durationMinutes, 120);

  const split = planTaskSessionsWithSplitting({
    taskId: 'dbms_rev',
    title: 'DBMS Revision',
    totalMinutes: 130,
    splittable: true,
    minSessionMinutes: 20,
    maxSessionMinutes: 60,
  });
  // 130 with max 60 and min 20 -> 60 + 70 (tail 10 merged into previous chunk)
  assert.deepEqual(
    split.map((s) => s.durationMinutes),
    [60, 70]
  );
  assert.equal(split[0].partIndex, 1);
  assert.equal(split[1].totalParts, 2);
});

test('matchTaskToEnergyWindow scores optional user energy preferences without health inference', () => {
  const neutral = matchTaskToEnergyWindow({
    slotStartMinute: 9 * 60,
    taskDemand: 'high',
  });
  assert.equal(neutral.score, 0);
  assert.equal(neutral.matchedLevel, null);

  const windows = [
    { id: 'w1', label: 'Morning Peak', level: 'high' as const, startTime: '08:00', endTime: '11:00' },
    { id: 'w2', label: 'Late Wind-down', level: 'low' as const, startTime: '20:00', endTime: '22:00' },
  ];
  const matched = matchTaskToEnergyWindow({
    slotStartMinute: 9 * 60,
    taskDemand: 'high',
    energyWindows: windows,
  });
  const mismatched = matchTaskToEnergyWindow({
    slotStartMinute: 20 * 60 + 30,
    taskDemand: 'high',
    energyWindows: windows,
  });
  assert.ok(matched.score > mismatched.score);
});

test('computeBoundedDurationEstimate respects opt-out and bounds shift within +/-35%', () => {
  const off = computeBoundedDurationEstimate({
    plannedMinutes: 60,
    actualSamplesMinutes: [120, 120, 120],
    enabled: false,
  });
  assert.equal(off.adaptedEstimateMinutes, 60);
  assert.equal(off.adjustmentApplied, false);

  const cappedHigh = computeBoundedDurationEstimate({
    plannedMinutes: 60,
    actualSamplesMinutes: [200, 200, 200],
    enabled: true,
  });
  assert.equal(cappedHigh.plannedMinutes, 60);
  assert.equal(cappedHigh.adaptedEstimateMinutes, 81); // 60 * 1.35 = 81

  const cappedLow = computeBoundedDurationEstimate({
    plannedMinutes: 60,
    actualSamplesMinutes: [10, 10, 10],
    enabled: true,
  });
  assert.equal(cappedLow.adaptedEstimateMinutes, 40); // blended 60*0.6 + 10*0.4 = 40 (>= 39)
});

test('buildWeeklySchedulePreview honors Exam Mode boost and reports honest feasibility', () => {
  const routine = buildBaseRoutine();
  const basePreview = buildWeeklySchedulePreview({
    startDateStr: '2026-12-28',
    routineConfig: routine,
    pendingWorkloadMinutes: 2000,
    uid: 'uid_1',
  });
  assert.equal(basePreview.days.length, 7);
  assert.equal(basePreview.feasibility.feasible, false);
  assert.ok(basePreview.feasibility.shortfallMinutes > 0);

  const examRoutine: PersonalRoutineConfig = {
    ...routine,
    examMode: {
      enabled: true,
      examName: 'DBMS Finals',
      examDate: '2027-01-05',
      dailyStudyBoostMinutes: 60,
    },
  };
  const examPreview = buildWeeklySchedulePreview({
    startDateStr: '2026-12-28',
    routineConfig: examRoutine,
    pendingWorkloadMinutes: 2000,
    uid: 'uid_1',
  });
  assert.equal(examPreview.totalCapacityMinutes, basePreview.totalCapacityMinutes + 7 * 60);
  assert.equal(examPreview.feasibility.feasible, true);
});

test('recalculateFutureSchedule preserves completed/manual items and is idempotent on re-run', () => {
  const routine = buildBaseRoutine();
  const items = [
    {
      id: 'done_past',
      title: 'Completed yesterday',
      date: '2026-12-27',
      startMinute: 10 * 60,
      endMinute: 11 * 60,
      completed: true,
      isManual: false,
    },
    {
      id: 'manual_today',
      title: 'Doctor Visit (Manual)',
      date: '2026-12-28',
      startMinute: 14 * 60,
      endMinute: 15 * 60,
      completed: false,
      isManual: true,
    },
    {
      id: 'auto_missed',
      title: 'Auto DBMS Practice',
      date: '2026-12-28',
      startMinute: 9 * 60,
      endMinute: 10 * 60,
      completed: false,
      isManual: false,
    },
  ];

  const run1 = recalculateFutureSchedule({
    nowDateStr: '2026-12-28',
    nowMinuteOfDay: 13 * 60,
    items,
    routineConfig: routine,
    uid: 'uid_1',
  });
  assert.equal(run1.preservedPastOrCompleted.length, 1);
  assert.equal(run1.preservedManual.length, 1);
  assert.equal(run1.rescheduledFuture.length, 1);
  // Must land at 13:00 (before manual 14:00 block)
  assert.equal(run1.rescheduledFuture[0].newStartMinute, 13 * 60);
  assert.equal(run1.rescheduledFuture[0].newEndMinute, 14 * 60);

  // Re-run with already-moved state -> stays identically placed
  const run2 = recalculateFutureSchedule({
    nowDateStr: '2026-12-28',
    nowMinuteOfDay: 13 * 60,
    items: [
      items[0],
      items[1],
      {
        ...items[2],
        date: run1.rescheduledFuture[0].newDate,
        startMinute: run1.rescheduledFuture[0].newStartMinute,
        endMinute: run1.rescheduledFuture[0].newEndMinute,
      },
    ],
    routineConfig: routine,
    uid: 'uid_1',
  });
  assert.deepEqual(run2.rescheduledFuture[0].newStartMinute, run1.rescheduledFuture[0].newStartMinute);
  assert.deepEqual(run2.rescheduledFuture[0].newDate, run1.rescheduledFuture[0].newDate);
});

test('collectBusyTimeNotificationCandidates suppresses duplicates and respects disabled flag', () => {
  const routine = buildBaseRoutine();
  const disabled = collectBusyTimeNotificationCandidates({
    dateStr: '2026-12-28',
    minuteOfDay: 16 * 60 + 30,
    routineConfig: routine,
    notificationsEnabled: false,
    leadMinutes: 15,
  });
  assert.equal(disabled.length, 0);

  const first = collectBusyTimeNotificationCandidates({
    dateStr: '2026-12-28',
    minuteOfDay: 16 * 60 + 30,
    routineConfig: routine,
    notificationsEnabled: true,
    leadMinutes: 15,
  });
  assert.ok(first.length >= 1);
  const seen = new Set(first.map((n) => n.dedupeKey));
  const second = collectBusyTimeNotificationCandidates({
    dateStr: '2026-12-28',
    minuteOfDay: 16 * 60 + 30,
    routineConfig: routine,
    notificationsEnabled: true,
    leadMinutes: 15,
    seenDedupeKeys: seen,
  });
  assert.equal(second.length, 0);
});

test('analyzeScheduleFeasibility returns actionable suggestions when short on time', () => {
  const report = analyzeScheduleFeasibility({
    requiredMinutes: 300,
    availableMinutes: 180,
  });
  assert.equal(report.feasible, false);
  assert.equal(report.shortfallMinutes, 120);
  assert.ok(report.suggestions.length >= 2);
});
