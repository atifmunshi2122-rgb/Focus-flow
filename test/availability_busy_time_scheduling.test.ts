import test from 'node:test';
import assert from 'node:assert/strict';

import {
  analyzeScheduleFeasibility,
  cancelRoutineOccurrenceForDate,
  collectBusyTimeNotificationCandidates,
  createDefaultPersonalRoutineConfig,
  detectTaskConflictsWithBusySchedule,
  editRoutineBlockOccurrence,
  evaluateUnifiedAvailability,
  getPersonalRoutineStorageKey,
  loadPersonalRoutineConfig,
  mergePersonalRoutineConfigs,
  pauseRoutineBlock,
  resolvePersonalRoutineForDate,
  resumeRoutineBlock,
  savePersonalRoutineConfig,
  type PersonalRoutineConfig,
  type RoutineBlockConfig,
} from '../src/features/dailyMissionEngine/engine/personalRoutineEngine.ts';
import { scheduleMissionsIntoTimeBlocks } from '../src/features/dailyMissionEngine/engine/missionScheduler.ts';
import { autoScheduleTasksIntoFreeSlots } from '../src/lib/calendarExport.ts';
import type { DailyMission } from '../src/features/dailyMissionEngine/types/mission.types.ts';
import type { Task, TimeBlock } from '../src/types/index.ts';

function buildStudentRoutine(): PersonalRoutineConfig {
  const base = createDefaultPersonalRoutineConfig('Asia/Kolkata');
  const college: RoutineBlockConfig = {
    id: 'blk_college',
    title: 'College',
    category: 'college',
    protectionType: 'hard_block',
    recurrence: 'weekdays',
    repeatType: 'weekdays',
    weekdays: [1, 2, 3, 4, 5, 6], // Mon–Sat
    startTime: '09:00',
    endTime: '16:00',
    enabled: true,
  };
  const coaching: RoutineBlockConfig = {
    id: 'blk_coaching',
    title: 'Coaching',
    category: 'tuition_coaching',
    protectionType: 'hard_block',
    recurrence: 'weekdays',
    repeatType: 'weekdays',
    weekdays: [1, 3, 5], // Mon, Wed, Fri
    startTime: '17:00',
    endTime: '19:00',
    enabled: true,
  };
  return {
    ...base,
    preferredStudyStartTime: '19:30',
    preferredStudyEndTime: '22:00',
    wakeTime: '07:00',
    sleepTime: '23:00',
    dailyWorkloadLimitMinutes: 180,
    transitionBufferMinutes: 10,
    minBreakBetweenDemandingMinutes: 10,
    blocks: [...base.blocks, college, coaching],
  };
}

function makeMission(overrides: Partial<DailyMission>): DailyMission {
  return {
    missionId: 'm_1',
    title: 'Study DBMS',
    category: 'study',
    source: 'study',
    status: 'todo',
    priorityRank: 0,
    dependencyStatus: 'ready',
    estimatedMinutes: 45,
    ...overrides,
  } as DailyMission;
}

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: 't_1',
    userId: 'u_1',
    title: 'Task',
    description: '',
    category: 'Study',
    priority: 'high',
    status: 'todo',
    estimatedPomodoros: 2,
    completedPomodoros: 0,
    dueDate: '2026-12-28',
    createdAt: '2026-12-27T00:00:00.000Z',
    updatedAt: '2026-12-27T00:00:00.000Z',
    ...overrides,
  };
}

// 1. College Mon–Sat 9:00 AM–4:00 PM
test('1. College blocks Monday–Saturday 09:00–16:00 and is free on Sunday', () => {
  const cfg = buildStudentRoutine();
  // 2026-12-28 is Monday; 2026-12-27 is Sunday
  const monday = resolvePersonalRoutineForDate(cfg, null, new Date('2026-12-28T06:00:00Z'), 'u1'); // 11:30 IST
  const sunday = resolvePersonalRoutineForDate(cfg, null, new Date('2026-12-27T06:00:00Z'), 'u1'); // 11:30 IST

  const monCollege = monday.intervals.find((i) => i.sourceBlockId === 'blk_college');
  const sunCollege = sunday.intervals.find((i) => i.sourceBlockId === 'blk_college');

  assert.ok(monCollege, 'College must be active on Monday');
  assert.equal(monCollege.startMinute, 9 * 60);
  assert.equal(monCollege.endMinute, 16 * 60);
  assert.equal(sunCollege, undefined, 'College must not be active on Sunday');
});

// 2. Coaching Mon/Wed/Fri 5:00 PM–7:00 PM
test('2. Coaching blocks Mon/Wed/Fri 17:00–19:00 and skips Tue/Thu/Sat', () => {
  const cfg = buildStudentRoutine();
  const mon = resolvePersonalRoutineForDate(cfg, null, new Date('2026-12-28T12:00:00Z'), 'u1'); // Mon
  const tue = resolvePersonalRoutineForDate(cfg, null, new Date('2026-12-29T12:00:00Z'), 'u1'); // Tue
  const wed = resolvePersonalRoutineForDate(cfg, null, new Date('2026-12-30T12:00:00Z'), 'u1'); // Wed
  const thu = resolvePersonalRoutineForDate(cfg, null, new Date('2026-12-31T12:00:00Z'), 'u1'); // Thu

  assert.ok(mon.intervals.some((i) => i.sourceBlockId === 'blk_coaching'));
  assert.equal(tue.intervals.some((i) => i.sourceBlockId === 'blk_coaching'), false);
  assert.ok(wed.intervals.some((i) => i.sourceBlockId === 'blk_coaching'));
  assert.equal(thu.intervals.some((i) => i.sourceBlockId === 'blk_coaching'), false);
});

// 3. Overlapping busy blocks detection (preserves both blocks)
test('3. Overlapping busy blocks are detected and both blocks preserved', () => {
  const cfg = buildStudentRoutine();
  const overlap: RoutineBlockConfig = {
    id: 'blk_lab',
    title: 'Extra Lab',
    category: 'college',
    protectionType: 'hard_block',
    recurrence: 'once',
    onceDate: '2026-12-28',
    startTime: '14:00',
    endTime: '17:30',
    enabled: true,
  };
  const withOverlap = { ...cfg, blocks: [...cfg.blocks, overlap] };
  const resolved = resolvePersonalRoutineForDate(withOverlap, null, new Date('2026-12-28T06:00:00Z'), 'u1');

  assert.ok(resolved.conflicts.length >= 2, 'Should detect overlaps with College and Coaching');
  assert.ok(resolved.intervals.some((i) => i.sourceBlockId === 'blk_college'));
  assert.ok(resolved.intervals.some((i) => i.sourceBlockId === 'blk_lab'));
  assert.ok(resolved.conflicts.every((c) => c.blocksPreserved === true));
});

// 4. Overnight sleep schedule 23:00–07:00 crossing midnight
test('4. Overnight sleep 23:00–07:00 splits across midnight and suppresses notifications', () => {
  const cfg = buildStudentRoutine();
  // 2026-12-28 02:30 IST = 2026-12-27 21:00 UTC
  const lateNight = evaluateUnifiedAvailability({
    routineConfig: cfg,
    now: new Date('2026-12-27T21:00:00Z'),
    uid: 'u1',
  });
  assert.equal(lateNight.isSleepActive, true);
  assert.equal(lateNight.canAssignNewMission, false);
  assert.equal(lateNight.suppressNonEssentialNotifications, true);
  assert.equal(lateNight.nextAvailableAtMinute, 7 * 60);

  // 2026-12-28 07:30 IST = 2026-12-28 02:00 UTC
  const morning = evaluateUnifiedAvailability({
    routineConfig: cfg,
    now: new Date('2026-12-28T02:00:00Z'),
    uid: 'u1',
  });
  assert.equal(morning.isSleepActive, false);
  assert.equal(morning.canAssignNewMission, true);
});

// 5. Asia/Kolkata timezone handling
test('5. Timezone Asia/Kolkata resolves exact IST date and minuteOfDay', () => {
  const cfg = buildStudentRoutine();
  // 2026-12-27T19:00:00Z = 2026-12-28 00:30 IST (Monday morning)
  const resolved = resolvePersonalRoutineForDate(cfg, null, new Date('2026-12-27T19:00:00Z'), 'u1');
  assert.equal(resolved.dateStr, '2026-12-28');
  assert.equal(resolved.weekday, 1); // Monday
  assert.equal(resolved.minuteOfDay, 30);
});

// 6. One-time holiday/cancelled exception frees up time without mutating recurring schedule
test('6. One-time cancellation frees Monday without changing next Monday', () => {
  const cfg = buildStudentRoutine();
  const updated = cancelRoutineOccurrenceForDate(cfg, {
    blockId: 'blk_college',
    dateStr: '2026-12-28',
    note: 'College Holiday',
  });
  const dec28 = resolvePersonalRoutineForDate(updated, null, new Date('2026-12-28T06:00:00Z'), 'u1');
  const jan04 = resolvePersonalRoutineForDate(updated, null, new Date('2027-01-04T06:00:00Z'), 'u1');

  assert.equal(dec28.intervals.some((i) => i.sourceBlockId === 'blk_college'), false);
  assert.equal(jan04.intervals.some((i) => i.sourceBlockId === 'blk_college'), true);
});

// 7. Editing recurring schedule: this_only, this_and_future, entire_series
test('7. Recurring edit scopes (this_only, this_and_future, entire_series) work accurately', () => {
  const cfg = buildStudentRoutine();

  // this_only
  const onlyOne = editRoutineBlockOccurrence(cfg, {
    blockId: 'blk_coaching',
    dateStr: '2026-12-28',
    scope: 'this_only',
    patch: { startTime: '18:00', endTime: '19:30' },
  });
  const dec28 = resolvePersonalRoutineForDate(onlyOne, null, new Date('2026-12-28T06:00:00Z'), 'u1');
  const dec30 = resolvePersonalRoutineForDate(onlyOne, null, new Date('2026-12-30T06:00:00Z'), 'u1');
  assert.equal(dec28.intervals.find((i) => i.sourceBlockId === 'blk_coaching')?.startMinute, 18 * 60);
  assert.equal(dec30.intervals.find((i) => i.sourceBlockId === 'blk_coaching')?.startMinute, 17 * 60);

  // this_and_future
  const fromFuture = editRoutineBlockOccurrence(cfg, {
    blockId: 'blk_coaching',
    dateStr: '2026-12-30',
    scope: 'this_and_future',
    patch: { startTime: '18:00', endTime: '20:00' },
  });
  const dec28f = resolvePersonalRoutineForDate(fromFuture, null, new Date('2026-12-28T06:00:00Z'), 'u1');
  const dec30f = resolvePersonalRoutineForDate(fromFuture, null, new Date('2026-12-30T06:00:00Z'), 'u1');
  assert.equal(dec28f.intervals.find((i) => i.title === 'Coaching')?.startMinute, 17 * 60);
  assert.equal(dec30f.intervals.find((i) => i.title === 'Coaching')?.startMinute, 18 * 60);

  // entire_series
  const whole = editRoutineBlockOccurrence(cfg, {
    blockId: 'blk_coaching',
    dateStr: '2026-12-30',
    scope: 'entire_series',
    patch: { startTime: '16:30', endTime: '18:00' },
  });
  const dec28w = resolvePersonalRoutineForDate(whole, null, new Date('2026-12-28T06:00:00Z'), 'u1');
  assert.equal(dec28w.intervals.find((i) => i.sourceBlockId === 'blk_coaching')?.startMinute, 16 * 60 + 30);
});

// 8. Pause / resume schedule (including pausedUntilDate)
test('8. Pausing and resuming a busy block toggles active blocking accurately', () => {
  const cfg = buildStudentRoutine();
  const paused = pauseRoutineBlock(cfg, 'blk_coaching', '2026-12-29');
  const dec28 = resolvePersonalRoutineForDate(paused, null, new Date('2026-12-28T06:00:00Z'), 'u1');
  const dec30 = resolvePersonalRoutineForDate(paused, null, new Date('2026-12-30T06:00:00Z'), 'u1');
  assert.equal(dec28.intervals.some((i) => i.sourceBlockId === 'blk_coaching'), false);
  assert.equal(dec30.intervals.some((i) => i.sourceBlockId === 'blk_coaching'), true);

  const resumed = resumeRoutineBlock(pauseRoutineBlock(cfg, 'blk_coaching'), 'blk_coaching');
  const dec28Resumed = resolvePersonalRoutineForDate(resumed, null, new Date('2026-12-28T06:00:00Z'), 'u1');
  assert.equal(dec28Resumed.intervals.some((i) => i.sourceBlockId === 'blk_coaching'), true);
});

// 9. Delete busy block
test('9. Deleting a busy block removes it without affecting other schedules', () => {
  const cfg = buildStudentRoutine();
  const deleted: PersonalRoutineConfig = {
    ...cfg,
    blocks: cfg.blocks.filter((b) => b.id !== 'blk_coaching'),
  };
  const mon = resolvePersonalRoutineForDate(deleted, null, new Date('2026-12-28T06:00:00Z'), 'u1');
  assert.equal(mon.intervals.some((i) => i.sourceBlockId === 'blk_coaching'), false);
  assert.equal(mon.intervals.some((i) => i.sourceBlockId === 'blk_college'), true);
});

// 10. Multi-task prioritization + daily cap + break gap
test('10. Scheduler enforces daily cap and break gaps between missions', () => {
  const missions = [
    makeMission({ missionId: 'm1', title: 'DBMS', estimatedMinutes: 60, priorityRank: 0 }),
    makeMission({ missionId: 'm2', title: 'COA', estimatedMinutes: 60, priorityRank: 1 }),
    makeMission({ missionId: 'm3', title: 'OS', estimatedMinutes: 60, priorityRank: 2 }),
  ];
  const plan = scheduleMissionsIntoTimeBlocks({
    missions,
    dateStr: '2026-12-28',
    preferredStartMinute: 19 * 60 + 30,
    preferredEndMinute: 23 * 60,
    breakMinutes: 15,
    dailyMaxProductiveMinutes: 120,
  });

  assert.equal(plan.scheduledBlocks.length, 2, 'Cap of 120m should only schedule first 2 missions');
  assert.equal(plan.unscheduledQueue.length, 1);
  assert.equal(
    plan.scheduledBlocks[1].startMinute - plan.scheduledBlocks[0].endMinute,
    15,
    'Break gap of 15m must be respected'
  );
});

// 11. Study task redirected to 19:30–22:00 around College & Coaching
test('11. Study mission never overlaps College (09:00–16:00) or Coaching (17:00–19:00)', () => {
  const cfg = buildStudentRoutine();
  const resolved = resolvePersonalRoutineForDate(cfg, null, new Date('2026-12-28T06:00:00Z'), 'u1');
  const busy = resolved.intervals.filter((i) => !i.allowsMissionsNow);

  const plan = scheduleMissionsIntoTimeBlocks({
    missions: [makeMission({ missionId: 'm_study', title: 'DBMS Trees', estimatedMinutes: 60 })],
    busyIntervals: busy.map((b) => ({
      id: b.id,
      title: b.title,
      startMinute: b.startMinute,
      endMinute: b.endMinute,
    })),
    dateStr: '2026-12-28',
    preferredStartMinute: 19 * 60 + 30,
    preferredEndMinute: 22 * 60,
    breakMinutes: 10,
  });

  assert.equal(plan.scheduledBlocks.length, 1);
  assert.equal(plan.scheduledBlocks[0].startMinute, 19 * 60 + 30);
  assert.equal(plan.scheduledBlocks[0].endMinute, 20 * 60 + 30);
});

// 12. Habit / health scheduling strictly avoids busy blocks
test('12. Habit and health tasks avoid busy blocks when auto-scheduled', () => {
  const cfg = buildStudentRoutine();
  const resolved = resolvePersonalRoutineForDate(cfg, null, new Date('2026-12-28T06:00:00Z'), 'u1');
  const busy = resolved.intervals.filter((i) => !i.allowsMissionsNow);

  const slots = autoScheduleTasksIntoFreeSlots({
    date: '2026-12-28',
    tasks: [
      makeTask({ id: 't_habit', title: 'Evening Walk', category: 'Health', estimatedPomodoros: 1 }),
    ],
    existingBlocks: [],
    busyIntervals: busy.map((b) => ({
      id: b.id,
      title: b.title,
      startMinute: b.startMinute,
      endMinute: b.endMinute,
    })),
    workStartMinute: 9 * 60,
    workEndMinute: 22 * 60,
    bufferMinutes: 10,
  });

  assert.equal(slots.length, 1);
  const slot = slots[0];
  for (const b of busy) {
    const overlaps = slot.startMinute < b.endMinute && b.startMinute < slot.endMinute;
    assert.equal(overlaps, false, `Habit must not overlap busy block ${b.title}`);
  }
});

// 13. Completed task preservation & never regenerating completed tasks
test('13. Completed tasks are skipped by auto-scheduler and mission scheduler', () => {
  const plan = scheduleMissionsIntoTimeBlocks({
    missions: [makeMission({ missionId: 'm_done', title: 'Done Task', status: 'completed' })],
    dateStr: '2026-12-28',
    preferredStartMinute: 19 * 60 + 30,
    preferredEndMinute: 22 * 60,
  });
  assert.equal(plan.scheduledBlocks.length, 0);

  const slots = autoScheduleTasksIntoFreeSlots({
    date: '2026-12-28',
    tasks: [makeTask({ id: 't_done', title: 'Already Done', status: 'completed' })],
    existingBlocks: [],
  });
  assert.equal(slots.length, 0);
});

// 14. Existing manual task conflict warning (preserves task, recommends free slot)
test('14. Conflict detection flags manual task overlapping College and suggests free slot', () => {
  const cfg = buildStudentRoutine();
  const blocks: TimeBlock[] = [
    {
      id: 'tb_manual',
      userId: 'u1',
      title: 'Manual Math Study',
      date: '2026-12-28',
      startMinute: 10 * 60,
      endMinute: 11 * 60,
      category: 'study',
      completed: false,
      notes: 'User placed manually',
      createdAt: '2026-12-27T00:00:00Z',
      updatedAt: '2026-12-27T00:00:00Z',
    },
  ];

  const conflicts = detectTaskConflictsWithBusySchedule({
    dateStr: '2026-12-28',
    timeBlocks: blocks,
    routineConfig: cfg,
    uid: 'u1',
  });

  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].isManual, true);
  assert.equal(conflicts[0].requiresUserApproval, true);
  assert.equal(conflicts[0].preservesCompletionHistory, true);
  assert.ok(conflicts[0].recommendedSlot, 'Should recommend a free slot');
  assert.ok(conflicts[0].recommendedSlot.startMinute >= 19 * 60 + 30);
});

// 15. Offline multi-device merge
test('15. mergePersonalRoutineConfigs keeps newer version without dropping quick busy overrides', () => {
  const local = {
    ...buildStudentRoutine(),
    version: 2,
    updatedAt: '2026-12-28T05:00:00.000Z',
    quickBusyOverrides: [
      {
        id: 'qb_local',
        startedAtIso: '2026-12-28T04:00:00.000Z',
        expiresAtIso: '2026-12-28T05:00:00.000Z',
        preset: '1h' as const,
        updatedAt: '2026-12-28T04:00:00.000Z',
        version: 1,
      },
    ],
  };
  const incoming = {
    ...buildStudentRoutine(),
    version: 3,
    updatedAt: '2026-12-28T06:00:00.000Z',
    quickBusyOverrides: [
      {
        id: 'qb_remote',
        startedAtIso: '2026-12-28T05:30:00.000Z',
        expiresAtIso: '2026-12-28T06:30:00.000Z',
        preset: '1h' as const,
        updatedAt: '2026-12-28T05:30:00.000Z',
        version: 1,
      },
    ],
  };
  const merged = mergePersonalRoutineConfigs(local, incoming);
  assert.equal(merged.version, 3);
  assert.equal(merged.quickBusyOverrides?.length, 2);
});

// 16. Duplicate prevention
test('16. autoScheduleTasksIntoFreeSlots never schedules a task already linked to a TimeBlock', () => {
  const task = makeTask({ id: 't_dup', title: 'Read Chapter 4' });
  const existing: TimeBlock[] = [
    {
      id: 'tb_1',
      userId: 'u1',
      taskId: 't_dup',
      title: 'Read Chapter 4',
      date: '2026-12-28',
      startMinute: 19 * 60 + 30,
      endMinute: 20 * 60 + 20,
      category: 'study',
      completed: false,
      createdAt: '2026-12-27T00:00:00Z',
      updatedAt: '2026-12-27T00:00:00Z',
    },
  ];
  const slots = autoScheduleTasksIntoFreeSlots({
    date: '2026-12-28',
    tasks: [task],
    existingBlocks: existing,
    workStartMinute: 19 * 60 + 30,
    workEndMinute: 22 * 60,
  });
  assert.equal(slots.length, 0);
});

// 17. UID isolation
test('17. Storage keys and saved configs are strictly isolated by authenticated UID', () => {
  const mem = new Map<string, string>();
  const origLS = (globalThis as any).localStorage;
  (globalThis as any).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => mem.set(k, v),
    removeItem: (k: string) => mem.delete(k),
    clear: () => mem.clear(),
  };

  try {
    assert.notEqual(getPersonalRoutineStorageKey('uid_a'), getPersonalRoutineStorageKey('uid_b'));
    const cfgA = { ...buildStudentRoutine(), dailyWorkloadLimitMinutes: 90 };
    const cfgB = { ...buildStudentRoutine(), dailyWorkloadLimitMinutes: 300 };
    savePersonalRoutineConfig('uid_a', cfgA);
    savePersonalRoutineConfig('uid_b', cfgB);

    assert.equal(loadPersonalRoutineConfig('uid_a').dailyWorkloadLimitMinutes, 90);
    assert.equal(loadPersonalRoutineConfig('uid_b').dailyWorkloadLimitMinutes, 300);
  } finally {
    (globalThis as any).localStorage = origLS;
  }
});

// 18. Feasibility report + duplicate-safe notification candidates
test('18. Impossible schedule reports shortfall truthfully and notifications deduplicate', () => {
  const report = analyzeScheduleFeasibility({
    requiredMinutes: 300,
    availableMinutes: 150,
    dailyCapMinutes: 180,
  });
  assert.equal(report.feasible, false);
  assert.equal(report.shortfallMinutes, 150);
  assert.ok(report.suggestions.length >= 3);

  const cfg = buildStudentRoutine();
  const seen = new Set<string>();
  const first = collectBusyTimeNotificationCandidates({
    dateStr: '2026-12-28',
    minuteOfDay: 8 * 60 + 50, // 10m before College (09:00)
    routineConfig: cfg,
    notificationsEnabled: true,
    leadMinutes: 15,
    seenDedupeKeys: seen,
    uid: 'u1',
  });
  assert.equal(first.length, 1);
  assert.equal(first[0].kind, 'upcoming_busy');
  seen.add(first[0].dedupeKey);

  const second = collectBusyTimeNotificationCandidates({
    dateStr: '2026-12-28',
    minuteOfDay: 8 * 60 + 52,
    routineConfig: cfg,
    notificationsEnabled: true,
    leadMinutes: 15,
    seenDedupeKeys: seen,
    uid: 'u1',
  });
  assert.equal(second.length, 0, 'Duplicate notification must be suppressed');

  const disabled = collectBusyTimeNotificationCandidates({
    dateStr: '2026-12-28',
    minuteOfDay: 8 * 60 + 50,
    routineConfig: cfg,
    notificationsEnabled: false,
    uid: 'u1',
  });
  assert.equal(disabled.length, 0, 'Respects notification consent off');
});
