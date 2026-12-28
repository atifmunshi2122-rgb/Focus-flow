import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCollegeBlockDeterministicId,
  createDefaultCollegeScheduleConfig,
  evaluateCollegeAvailability,
  evaluateTaskAgainstCollegeSchedule,
  mergeCollegeScheduleConfigs,
  resolveCollegeDaySchedule,
  resumeAfterCollegeBlock,
  type CollegeScheduleConfig,
} from '../src/features/dailyMissionEngine/engine/collegeScheduleEngine.ts';
import { createInitialRotationState } from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';

function makeUtcDateForIst(dateStr: string, hhmm: string): Date {
  // IST is UTC+05:30
  return new Date(`${dateStr}T${hhmm}:00+05:30`);
}

function makeBaseConfig(): CollegeScheduleConfig {
  const cfg = createDefaultCollegeScheduleConfig('Asia/Kolkata');
  cfg.enabled = true;
  cfg.collegeName = 'Tech Institute';
  cfg.semester = {
    name: 'Fall 2026',
    startDate: '2026-08-01',
    endDate: '2026-12-31',
  };
  return cfg;
}

function makeDataset(dateStr = '2026-10-12', nowIso = '2026-10-12T11:45:00Z'): RotationSourceDataset {
  return {
    userId: 'u1',
    todayStr: dateStr,
    timezone: 'Asia/Kolkata',
    nowIso,
    studySubjects: [
      { id: 'sub_1', code: 'CS101', name: 'Algorithms', orderIndex: 0 } as any,
    ],
    studyTopics: [
      {
        id: 'top_1',
        subjectCode: 'CS101',
        title: 'Dynamic Programming',
        orderIndex: 0,
        theory: false,
        practice: false,
        pyq: false,
        estimatedMinutes: 45,
      } as any,
    ],
    habits: [
      {
        id: 'hab_1',
        title: 'Read 15 pages',
        frequency: 'daily',
        orderIndex: 0,
        completedDates: [],
      } as any,
    ],
    healthObjectives: [
      {
        id: 'hlth_1',
        kind: 'health',
        title: 'Mobility Stretch',
        schedule: 'daily',
        estimatedMinutes: 15,
        orderIndex: 0,
        completedDates: [],
      } as any,
    ],
  };
}

test('1. Active college block prevents Study/Habit/Health mission assignment', () => {
  const cfg = makeBaseConfig();
  // Monday 2026-10-12 at 10:15 IST (inside 09:00-12:30 Morning Lectures)
  const now = makeUtcDateForIst('2026-10-12', '10:15');
  const availability = evaluateCollegeAvailability(cfg, now, 'u1');

  assert.equal(availability.isCollegeModeActive, true);
  assert.equal(availability.canAssignNewMission, false);
  assert.equal(availability.activeBlock?.kind, 'college_class');
  assert.equal(availability.activeBlock?.title, 'Morning Lectures');
});

test('2. Pre-college and post-college commute buffers prevent mission assignment', () => {
  const cfg = makeBaseConfig();
  // Commute before: 08:30-09:00 IST; Commute after: 16:30-17:00 IST
  const before = evaluateCollegeAvailability(
    cfg,
    makeUtcDateForIst('2026-10-12', '08:40'),
    'u1'
  );
  const after = evaluateCollegeAvailability(
    cfg,
    makeUtcDateForIst('2026-10-12', '16:45'),
    'u1'
  );

  assert.equal(before.isCollegeModeActive, true);
  assert.equal(before.canAssignNewMission, false);
  assert.equal(before.activeBlock?.kind, 'commute');

  assert.equal(after.isCollegeModeActive, true);
  assert.equal(after.canAssignNewMission, false);
  assert.equal(after.activeBlock?.kind, 'commute');
});

test('3. Focus Session cannot be started during college hours', () => {
  const cfg = makeBaseConfig();
  const availability = evaluateCollegeAvailability(
    cfg,
    makeUtcDateForIst('2026-10-12', '14:00'),
    'u1'
  );
  assert.equal(availability.canStartFocusSession, false);
});

test('4. Mission popups and non-essential reminders are suppressed during college hours', () => {
  const cfg = makeBaseConfig();
  const availability = evaluateCollegeAvailability(
    cfg,
    makeUtcDateForIst('2026-10-12', '11:00'),
    'u1'
  );
  assert.equal(availability.suppressMissionPopups, true);
  assert.equal(availability.suppressNonEssentialNotifications, true);
});

test('5. Existing pending tasks are preserved (not completed, skipped, or expired) during college', () => {
  const cfg = makeBaseConfig();
  const now = makeUtcDateForIst('2026-10-12', '10:30');
  const rotationState = createInitialRotationState('u1', '2026-10-12', now.toISOString());
  rotationState.nextOsIndex = 1; // Habit OS cursor
  const dataset = makeDataset('2026-10-12', now.toISOString());

  const resumed = resumeAfterCollegeBlock({
    uid: 'u1',
    collegeConfig: cfg,
    rotationState,
    dataset,
    now,
  });

  assert.equal(resumed.status, 'paused_for_college');
  assert.equal(resumed.tasksExpiredOrSkipped, false);
  assert.equal(resumed.cursorPreserved, true);
  assert.equal(rotationState.nextOsIndex, 1);
  assert.equal(dataset.studyTopics?.[0].theory, false);
});

test('6. Automatic resume after college ends selects next task, preserves cursor, and respects workload limit', () => {
  const cfg = makeBaseConfig();
  const now = makeUtcDateForIst('2026-10-12', '17:15');
  const rotationState = createInitialRotationState('u1', '2026-10-12', now.toISOString());
  rotationState.nextOsIndex = 1; // Expect Habit OS first
  const dataset = makeDataset('2026-10-12', now.toISOString());

  // At 17:15 IST (after 16:30 end + 30m commute)
  const resumed = resumeAfterCollegeBlock({
    uid: 'u1',
    collegeConfig: cfg,
    rotationState,
    dataset,
    dailyWorkloadLimit: 5,
    completedTodayCount: 2,
    now,
  });

  assert.equal(resumed.status, 'resumed_and_selected');
  assert.equal(resumed.rotationResult?.activeMission?.category, 'habits');

  // Respects daily workload limit
  const capped = resumeAfterCollegeBlock({
    uid: 'u1',
    collegeConfig: cfg,
    rotationState,
    dataset,
    dailyWorkloadLimit: 3,
    completedTodayCount: 3,
    now: makeUtcDateForIst('2026-10-12', '17:15'),
  });
  assert.equal(capped.status, 'workload_limit_reached');
  assert.equal(capped.rotationResult, null);
});

test('7. Cancelled class makes that slot available without modifying weekly schedule', () => {
  const cfg = makeBaseConfig();
  cfg.weekdaySchedules[1].commuteBeforeMinutes = 0;
  cfg.weekdaySchedules[1].blocks = [
    {
      id: 'morning-lectures',
      title: 'Morning Lectures',
      kind: 'college_class',
      startTime: '09:00',
      endTime: '12:00',
      allowMissions: false,
    },
    {
      id: 'afternoon-labs',
      title: 'Afternoon Labs',
      kind: 'college_class',
      startTime: '13:00',
      endTime: '16:00',
      allowMissions: false,
    },
  ];
  cfg.exceptions.push({
    id: 'exc_cancel',
    date: '2026-10-12',
    type: 'cancelled_class',
    targetBlockId: 'morning-lectures',
    updatedAt: '2026-10-12T01:00:00Z',
  });

  const mondayAvailability = evaluateCollegeAvailability(
    cfg,
    makeUtcDateForIst('2026-10-12', '10:00'),
    'u1'
  );
  assert.equal(mondayAvailability.canAssignNewMission, true);

  // Next Monday (2026-10-19) still has Morning Lectures!
  const nextMondayAvailability = evaluateCollegeAvailability(
    cfg,
    makeUtcDateForIst('2026-10-19', '10:00'),
    'u1'
  );
  assert.equal(nextMondayAvailability.canAssignNewMission, false);
});

test('8. College holiday frees the day while preserving recurring weekly schedule', () => {
  const cfg = makeBaseConfig();
  cfg.holidays.push({
    id: 'hol_1',
    date: '2026-10-12',
    reason: 'Founder Day',
    kind: 'holiday',
  });

  const holidayAvail = evaluateCollegeAvailability(
    cfg,
    makeUtcDateForIst('2026-10-12', '10:30'),
    'u1'
  );
  assert.equal(holidayAvail.canAssignNewMission, true);
  assert.equal(holidayAvail.isCollegeModeActive, false);

  // Recurring Monday next week remains active
  const nextMonday = evaluateCollegeAvailability(
    cfg,
    makeUtcDateForIst('2026-10-19', '10:30'),
    'u1'
  );
  assert.equal(nextMonday.canAssignNewMission, false);
});

test('9. Extra class blocks flexible missions during the extra class window', () => {
  const cfg = makeBaseConfig();
  // Saturday (2026-10-17) is normally off
  cfg.exceptions.push({
    id: 'exc_extra',
    date: '2026-10-17',
    type: 'extra_class',
    block: {
      id: 'sat_extra',
      title: 'Extra Remedial Workshop',
      kind: 'college_class',
      startTime: '11:00',
      endTime: '13:00',
      allowMissions: false,
    },
    updatedAt: '2026-10-16T10:00:00Z',
  });

  const duringExtra = evaluateCollegeAvailability(
    cfg,
    makeUtcDateForIst('2026-10-17', '11:30'),
    'u1'
  );
  assert.equal(duringExtra.canAssignNewMission, false);
  assert.equal(duringExtra.activeBlock?.title, 'Extra Remedial Workshop');
});

test('10. Exam schedule overrides normal timetable for that date only', () => {
  const cfg = makeBaseConfig();
  cfg.examDays.push({
    id: 'exam_1',
    date: '2026-10-12',
    title: 'Midterm Exam',
    blocks: [
      {
        id: 'midterm_slot',
        title: 'Algorithms Midterm',
        kind: 'college_class',
        startTime: '10:00',
        endTime: '12:00',
        allowMissions: false,
      },
    ],
  });

  // 14:30 IST is normally Afternoon Labs, but on exam day only 10-12 (+30m commute) is blocked
  const afternoonExamDay = evaluateCollegeAvailability(
    cfg,
    makeUtcDateForIst('2026-10-12', '14:30'),
    'u1'
  );
  assert.equal(afternoonExamDay.canAssignNewMission, true);

  // Next Monday 14:30 IST is back to normal Afternoon Labs
  const nextMonday = evaluateCollegeAvailability(
    cfg,
    makeUtcDateForIst('2026-10-19', '14:30'),
    'u1'
  );
  assert.equal(nextMonday.canAssignNewMission, false);
});

test('11. Lunch break and gaps between classes respect explicit configuration', () => {
  const cfg = makeBaseConfig();
  // Default lunch has allowMissions: false
  const defaultLunch = evaluateCollegeAvailability(
    cfg,
    makeUtcDateForIst('2026-10-12', '12:45'),
    'u1'
  );
  assert.equal(defaultLunch.canAssignNewMission, false);

  // Explicitly enable Class-Only Mode and missions during lunch
  cfg.campusMode = 'class_only';
  cfg.weekdaySchedules[1].blocks[1].allowMissions = true;
  const allowedLunch = evaluateCollegeAvailability(
    cfg,
    makeUtcDateForIst('2026-10-12', '12:45'),
    'u1'
  );
  assert.equal(allowedLunch.canAssignNewMission, true);
  assert.equal(allowedLunch.activeBlock?.kind, 'lunch_break');

  // Unconfigured gap between two classes (11:00-12:00) is NEVER assumed free
  cfg.weekdaySchedules[1].blocks = [
    {
      id: 'c1',
      title: 'Class 1',
      kind: 'college_class',
      startTime: '09:00',
      endTime: '11:00',
    },
    {
      id: 'c2',
      title: 'Class 2',
      kind: 'college_class',
      startTime: '12:00',
      endTime: '14:00',
    },
  ];
  const gapCheck = evaluateCollegeAvailability(
    cfg,
    makeUtcDateForIst('2026-10-12', '11:30'),
    'u1'
  );
  assert.equal(gapCheck.canAssignNewMission, false);
});

test('12. Insufficient time before next college class defers non-partial task and allows partial execution', () => {
  const cfg = makeBaseConfig();
  // At 08:15 IST, commute starts at 08:30 -> only 15m left
  const now = makeUtcDateForIst('2026-10-12', '08:15');

  const nonPartial = evaluateTaskAgainstCollegeSchedule(
    {
      id: 't_long',
      title: 'Solve 20 PYQs',
      estimatedMinutes: 45,
      schedulingMode: 'flexible',
      supportsPartialExecution: false,
    },
    cfg,
    now,
    'u1'
  );
  assert.equal(nonPartial.status, 'deferred_conflict');
  assert.equal(nonPartial.canStartNow, false);
  assert.equal(nonPartial.preservesPendingTask, true);

  const partial = evaluateTaskAgainstCollegeSchedule(
    {
      id: 't_partial',
      title: 'Read Chapter 4',
      estimatedMinutes: 45,
      schedulingMode: 'flexible',
      supportsPartialExecution: true,
    },
    cfg,
    now,
    'u1'
  );
  assert.equal(partial.status, 'partial_allowed');
  assert.equal(partial.canStartNow, true);
  assert.equal(partial.preservesPartialProgress, true);
});

test('13. Fixed-time task overlapping college hours flags conflict and requires user approval to reschedule', () => {
  const cfg = makeBaseConfig();
  const conflict = evaluateTaskAgainstCollegeSchedule(
    {
      id: 't_fixed',
      title: 'Mock Interview',
      estimatedMinutes: 60,
      schedulingMode: 'fixed_time',
      fixedStartMinute: 10 * 60,
      fixedEndMinute: 11 * 60,
    },
    cfg,
    makeUtcDateForIst('2026-10-12', '07:00'),
    'u1'
  );

  assert.equal(conflict.status, 'fixed_time_conflict');
  assert.equal(conflict.canStartNow, false);
  assert.equal(conflict.requiresUserApprovalToReschedule, true);
  assert.ok(conflict.suggestedRescheduleWindow !== null);
});

test('14. Deterministic block IDs and multi-device monotonic merge prevent duplicates', () => {
  const idA = buildCollegeBlockDeterministicId('u1', '2026-10-12', 'morning-lectures');
  const idB = buildCollegeBlockDeterministicId('u1', '2026-10-12', 'morning-lectures');
  assert.equal(idA, 'college:u1:2026-10-12:morning-lectures');
  assert.equal(idA, idB);

  const local = makeBaseConfig();
  local.version = 2;
  local.updatedAt = '2026-10-12T08:00:00Z';
  local.exceptions = [
    {
      id: 'ex_1',
      date: '2026-10-12',
      type: 'cancelled_class',
      targetBlockId: 'morning-lectures',
      updatedAt: '2026-10-12T08:00:00Z',
    },
  ];

  const remote = makeBaseConfig();
  remote.version = 3;
  remote.updatedAt = '2026-10-12T09:00:00Z';
  remote.holidays = [
    { id: 'h_1', date: '2026-10-20', reason: 'Festival', kind: 'holiday' },
  ];

  const merged = mergeCollegeScheduleConfigs(local, remote);
  assert.equal(merged.version, 3);
  assert.equal(merged.exceptions.length, 1);
  assert.equal(merged.holidays.length, 1);
});

test('15. Semester validity dates, timezone, and midnight boundaries work cleanly', () => {
  const cfg = makeBaseConfig();
  // Before semester start (2026-07-15) -> not a college day
  const beforeSem = resolveCollegeDaySchedule(
    cfg,
    makeUtcDateForIst('2026-07-15', '10:00'),
    'u1'
  );
  assert.equal(beforeSem.isWithinSemester, false);
  assert.equal(beforeSem.isCollegeDay, false);

  // Midnight boundary in IST: 2026-10-12 00:05 IST is 2026-10-11 18:35 UTC (still Sunday in UTC, Monday in IST!)
  const istMondayMidnight = new Date('2026-10-11T18:35:00Z');
  const resolved = resolveCollegeDaySchedule(cfg, istMondayMidnight, 'u1');
  assert.equal(resolved.dateStr, '2026-10-12');
  assert.equal(resolved.weekday, 1);
  assert.equal(resolved.isCollegeDay, true);
});
