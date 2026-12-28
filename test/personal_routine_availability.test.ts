import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultCollegeScheduleConfig,
  createDefaultPersonalRoutineConfig,
  evaluateUnifiedAvailability,
  resolvePersonalRoutineForDate,
  selectMissionWithUnifiedAvailability,
  type PersonalRoutineConfig,
} from '../src/features/dailyMissionEngine/index.ts';
import { createInitialRotationState } from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';

function ist(dateStr: string, hhmm: string): Date {
  return new Date(`${dateStr}T${hhmm}:00+05:30`);
}

function makeRoutineConfig(): PersonalRoutineConfig {
  const cfg = createDefaultPersonalRoutineConfig('Asia/Kolkata');
  cfg.blocks.push(
    {
      id: 'tuition_mon_wed',
      title: 'Math Tuition',
      category: 'tuition_coaching',
      protectionType: 'hard_block',
      recurrence: 'weekdays',
      weekdays: [1, 3],
      startTime: '17:30',
      endTime: '19:00',
      enabled: true,
    },
    {
      id: 'family_dinner',
      title: 'Family Time & Dinner',
      category: 'family_time',
      protectionType: 'protected_flexible',
      recurrence: 'daily',
      startTime: '20:00',
      endTime: '21:30',
      enabled: true,
    },
    {
      id: 'morning_exercise',
      title: 'Morning Exercise',
      category: 'exercise',
      protectionType: 'hard_block',
      recurrence: 'daily',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      startTime: '07:00',
      endTime: '07:45',
      enabled: true,
    }
  );
  return cfg;
}

test('1. Sleep crossing midnight protects both 23:30 and 02:30, suppresses notifications, and avoids forced catch-up after waking', () => {
  const cfg = makeRoutineConfig();

  const lateNight = evaluateUnifiedAvailability({
    routineConfig: cfg,
    now: ist('2026-10-12', '23:30'),
    uid: 'u1',
  });
  assert.equal(lateNight.isSleepActive, true);
  assert.equal(lateNight.canAssignNewMission, false);
  assert.equal(lateNight.canStartFocusSession, false);
  assert.equal(lateNight.suppressNonEssentialNotifications, true);

  const earlyMorning = evaluateUnifiedAvailability({
    routineConfig: cfg,
    now: ist('2026-10-13', '02:30'),
    uid: 'u1',
  });
  assert.equal(earlyMorning.isSleepActive, true);
  assert.equal(earlyMorning.suppressNonEssentialNotifications, true);
  // Next available after sleep (07:00) + exercise (07:00-07:45) = 07:45!
  assert.equal(earlyMorning.nextAvailableAtLabel, '07:45');

  // After waking at 08:00: daily workload cap respected, no forced catch-up
  const rotationState = createInitialRotationState('u1', '2026-10-13');
  const dataset: RotationSourceDataset = {
    userId: 'u1',
    todayStr: '2026-10-13',
    timezone: 'Asia/Kolkata',
    nowIso: ist('2026-10-13', '08:00').toISOString(),
    habits: [
      { id: 'h1', userId: 'u1', title: 'Read 10 pages', frequency: 'daily', completedDates: [] } as any,
    ],
  };
  const wakeRes = selectMissionWithUnifiedAvailability({
    uid: 'u1',
    routineConfig: cfg,
    rotationState,
    dataset,
    completedMinutesToday: cfg.dailyWorkloadLimitMinutes,
    now: ist('2026-10-13', '08:00'),
  });
  assert.equal(wakeRes.status, 'workload_limit_reached');
  assert.equal(wakeRes.forcedCatchUpAfterWaking, false);
});

test('2. Weekday-specific recurring routines & start/end date bounds', () => {
  const cfg = makeRoutineConfig();
  // Monday (2026-10-12): Math Tuition 17:30-19:00 is active
  const mon = evaluateUnifiedAvailability({
    routineConfig: cfg,
    now: ist('2026-10-12', '18:00'),
    uid: 'u1',
  });
  assert.equal(mon.isHardBlocked, true);
  assert.equal(mon.activeBlock?.title, 'Math Tuition');

  // Tuesday (2026-10-13): Math Tuition is NOT scheduled
  const tue = evaluateUnifiedAvailability({
    routineConfig: cfg,
    now: ist('2026-10-13', '18:00'),
    uid: 'u1',
  });
  assert.equal(tue.canAssignNewMission, true);

  // Exercise outside October (2026-11-01): inactive
  const nov = evaluateUnifiedAvailability({
    routineConfig: cfg,
    now: ist('2026-11-01', '07:15'),
    uid: 'u1',
  });
  assert.equal(nov.canAssignNewMission, true);
});

test('3. College + Tuition overlap conflict detection preserves all blocks without silent deletion', () => {
  const routineCfg = makeRoutineConfig();
  const collegeCfg = createDefaultCollegeScheduleConfig('Asia/Kolkata');
  collegeCfg.enabled = true;
  // College evening lab overlaps Math Tuition (17:30-19:00)
  collegeCfg.weekdaySchedules[1].blocks = [
    {
      id: 'eve_lab',
      title: 'Evening Lab',
      kind: 'college_class',
      startTime: '17:00',
      endTime: '18:30',
      allowMissions: false,
    },
  ];

  const resolved = resolvePersonalRoutineForDate(
    routineCfg,
    collegeCfg,
    ist('2026-10-12', '12:00'),
    'u1'
  );
  assert.ok(resolved.conflicts.length >= 1);
  assert.equal(resolved.conflicts[0].requiresUserResolution, true);
  assert.equal(resolved.conflicts[0].blocksPreserved, true);
  // Both blocks remain present
  assert.ok(resolved.intervals.some((i) => i.sourceBlockId === 'tuition_mon_wed'));
  assert.ok(resolved.intervals.some((i) => i.sourceBlockId === 'eve_lab'));
});

test('4. One-day overrides & protected flexible blocks do not overwrite recurring routines', () => {
  const cfg = makeRoutineConfig();
  // Family Time (20:00-21:30) is protected_flexible -> blocked by default
  const blockedFlex = evaluateUnifiedAvailability({
    routineConfig: cfg,
    now: ist('2026-10-12', '20:30'),
    uid: 'u1',
  });
  assert.equal(blockedFlex.isProtectedFlexibleActive, true);
  assert.equal(blockedFlex.canAssignNewMission, false);

  // Add one-day exception allowing flexible block on 2026-10-12 only
  cfg.exceptions.push({
    id: 'ex_allow_flex',
    date: '2026-10-12',
    type: 'allow_flexible_block',
    targetBlockId: 'family_dinner',
    updatedAt: '2026-10-12T10:00:00Z',
  });
  const allowedToday = evaluateUnifiedAvailability({
    routineConfig: cfg,
    now: ist('2026-10-12', '20:30'),
    uid: 'u1',
  });
  assert.equal(allowedToday.canAssignNewMission, true);

  // Tomorrow (2026-10-13) recurring protection is still intact!
  const blockedTomorrow = evaluateUnifiedAvailability({
    routineConfig: cfg,
    now: ist('2026-10-13', '20:30'),
    uid: 'u1',
  });
  assert.equal(blockedTomorrow.canAssignNewMission, false);
});

test('5. Timezone changes, next available window, workload vs available time, and cursor preservation', () => {
  const cfg = makeRoutineConfig();
  cfg.timezone = 'UTC';

  const rotationState = createInitialRotationState('u1', '2026-10-12');
  rotationState.nextOsIndex = 1; // Habit OS cursor

  const dataset: RotationSourceDataset = {
    userId: 'u1',
    todayStr: '2026-10-12',
    timezone: 'UTC',
    nowIso: '2026-10-12T18:00:00Z',
    habits: [
      { id: 'h1', userId: 'u1', title: 'Read 10 pages', frequency: 'daily', completedDates: [] } as any,
    ],
  };

  // At 18:00 UTC -> Math Tuition (17:30-19:00 UTC) blocks assignment; cursor preserved
  const blocked = selectMissionWithUnifiedAvailability({
    uid: 'u1',
    routineConfig: cfg,
    rotationState,
    dataset,
    pendingWorkloadMinutes: 120,
    now: new Date('2026-10-12T18:00:00Z'),
  });
  assert.equal(blocked.status, 'blocked_hard_block');
  assert.equal(blocked.cursorPreserved, true);
  assert.equal(blocked.pendingTasksPreserved, true);
  assert.equal(rotationState.nextOsIndex, 1);
  assert.equal(blocked.availability.nextAvailableAtLabel, '19:00');
  assert.ok(blocked.availability.totalAvailableMinutes > 0);
  assert.equal(blocked.availability.workloadFitsAvailableTime, true);

  // At 19:15 UTC (45m before 20:00 Family Time): 30m task + 10m buffer = 40m -> fits and selects!
  const selected = selectMissionWithUnifiedAvailability({
    uid: 'u1',
    routineConfig: cfg,
    rotationState,
    dataset: { ...dataset, nowIso: '2026-10-12T19:15:00Z' },
    taskEstimatedMinutes: 30,
    now: new Date('2026-10-12T19:15:00Z'),
  });
  assert.equal(selected.status, 'selected');
  assert.equal(selected.rotationResult?.activeMission?.category, 'habits');
});
