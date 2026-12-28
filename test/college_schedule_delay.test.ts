import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addUnexpectedExtraClass,
  applyClassDelayOrEarlyFinish,
  createDefaultCollegeScheduleConfig,
  createDefaultPersonalRoutineConfig,
  evaluateCollegeAvailability,
  mergeCollegeScheduleConfigs,
  recalculateAvailabilityAfterClassAdjustment,
  resolveCollegeDaySchedule,
  type CollegeScheduleConfig,
} from '../src/features/dailyMissionEngine/index.ts';
import { createInitialRotationState } from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';

function ist(dateStr: string, hhmm: string): Date {
  return new Date(`${dateStr}T${hhmm}:00+05:30`);
}

function makeBaseConfig(): CollegeScheduleConfig {
  const cfg = createDefaultCollegeScheduleConfig('Asia/Kolkata');
  cfg.enabled = true;
  cfg.weekdaySchedules[1] = {
    enabled: true,
    startTime: '09:00',
    endTime: '15:00',
    commuteBeforeMinutes: 30,
    commuteAfterMinutes: 30,
    blocks: [
      {
        id: 'mon_algo',
        title: 'Algorithms',
        kind: 'college_class',
        startTime: '09:00',
        endTime: '10:30',
        allowMissions: false,
      },
      {
        id: 'mon_os',
        title: 'Operating Systems',
        kind: 'college_class',
        startTime: '13:30',
        endTime: '15:00',
        allowMissions: false,
      },
    ],
  };
  return cfg;
}

test('1. Class extension (15/30/45/60m & custom end time) preserves original time and weekly timetable', () => {
  const base = makeBaseConfig();

  // Extend OS (13:30-15:00) by 45 minutes -> 15:45 (+ 30m commute = 16:15!)
  const extended = applyClassDelayOrEarlyFinish(base, {
    dateStr: '2026-10-12',
    targetBlockId: 'mon_os',
    mode: 'extend',
    extendByMinutes: 45,
    reason: 'Lab viva ran late',
    now: ist('2026-10-12', '14:55'),
  });

  const day = resolveCollegeDaySchedule(extended, ist('2026-10-12', '15:20'), 'u1');
  const osBlk = day.allBlocks.find((b) => b.sourceBlockId === 'mon_os');
  assert.ok(osBlk);
  assert.equal(osBlk.originalEndMinute, 15 * 60);
  assert.equal(osBlk.endMinute, 15 * 60 + 45);
  assert.equal(osBlk.adjustmentType, 'extended_class');
  assert.equal(osBlk.adjustmentReason, 'Lab viva ran late');

  // Commute after shifted to 15:45–16:15
  const commuteAfter = day.allBlocks.find((b) => b.sourceBlockId === 'commute_after');
  assert.ok(commuteAfter);
  assert.equal(commuteAfter.startMinute, 15 * 60 + 45);
  assert.equal(commuteAfter.endMinute, 16 * 60 + 15);

  // Custom revised end time (60m extension -> 16:00)
  const customEnd = applyClassDelayOrEarlyFinish(base, {
    dateStr: '2026-10-12',
    targetBlockId: 'mon_os',
    mode: 'custom_end',
    revisedEndTime: '16:00',
    now: ist('2026-10-12', '14:55'),
  });
  assert.equal(
    evaluateCollegeAvailability(customEnd, ist('2026-10-12', '15:50'), 'u1').canAssignNewMission,
    false
  );

  // Recurring weekly timetable next Monday (2026-10-19) is completely untouched!
  const nextMonday = evaluateCollegeAvailability(
    extended,
    ist('2026-10-19', '15:35'),
    'u1'
  );
  assert.equal(nextMonday.canAssignNewMission, true);
});

test('2. Finishing class early frees remaining time & shifts post-college commute buffer', () => {
  const base = makeBaseConfig();
  const early = applyClassDelayOrEarlyFinish(base, {
    dateStr: '2026-10-12',
    targetBlockId: 'mon_os',
    mode: 'finish_early',
    revisedEndTime: '14:00',
    reason: 'Professor wrapped up early',
    now: ist('2026-10-12', '14:00'),
  });

  // Commute shifts to 14:00-14:30, so at 14:35 IST user is available!
  const avail = evaluateCollegeAvailability(early, ist('2026-10-12', '14:35'), 'u1');
  assert.equal(avail.canAssignNewMission, true);

  const day = resolveCollegeDaySchedule(early, ist('2026-10-12', '14:35'), 'u1');
  const osBlk = day.allBlocks.find((b) => b.sourceBlockId === 'mon_os');
  assert.equal(osBlk?.originalEndMinute, 15 * 60);
  assert.equal(osBlk?.endMinute, 14 * 60);
  assert.equal(osBlk?.adjustmentType, 'finished_early');
});

test('3. Unexpected extra class blocks window, adjusts commute, and does not persist to next week', () => {
  const base = makeBaseConfig();
  const withExtra = addUnexpectedExtraClass(base, {
    dateStr: '2026-10-12',
    title: 'Guest Seminar',
    startTime: '16:00',
    endTime: '17:00',
    reason: 'Mandatory departmental talk',
    now: ist('2026-10-12', '12:00'),
  });

  // At 16:30 IST -> blocked by extra class; commute_after shifts to 17:00-17:30
  const duringExtra = evaluateCollegeAvailability(
    withExtra,
    ist('2026-10-12', '16:30'),
    'u1'
  );
  assert.equal(duringExtra.canAssignNewMission, false);
  assert.equal(duringExtra.nextAvailableAtLabel, '17:30');

  // Next week (2026-10-19) has no extra class
  const nextWeek = evaluateCollegeAvailability(
    withExtra,
    ist('2026-10-19', '16:30'),
    'u1'
  );
  assert.equal(nextWeek.canAssignNewMission, true);
});

test('4. Dynamic recalculation detects overlap with fixed-time personal events without silently moving them', () => {
  const college = makeBaseConfig();
  const extended = applyClassDelayOrEarlyFinish(college, {
    dateStr: '2026-10-12',
    targetBlockId: 'mon_os',
    mode: 'extend',
    extendByMinutes: 60, // 15:00 -> 16:00 (+30m commute -> 16:30)
    now: ist('2026-10-12', '14:50'),
  });

  const routine = createDefaultPersonalRoutineConfig('Asia/Kolkata');
  routine.blocks.push({
    id: 'fixed_tuition',
    title: 'Fixed Tuition',
    category: 'tuition_coaching',
    protectionType: 'hard_block',
    recurrence: 'daily',
    startTime: '16:00',
    endTime: '17:00',
    enabled: true,
  });

  const rotationState = createInitialRotationState('u1', '2026-10-12');
  rotationState.nextOsIndex = 1; // Habit OS cursor

  const dataset: RotationSourceDataset = {
    userId: 'u1',
    todayStr: '2026-10-12',
    timezone: 'Asia/Kolkata',
    nowIso: ist('2026-10-12', '15:45').toISOString(),
    habits: [
      { id: 'h1', userId: 'u1', title: 'Stretch', frequency: 'daily', completedDates: [] } as any,
    ],
  };

  const recalc = recalculateAvailabilityAfterClassAdjustment({
    uid: 'u1',
    collegeConfig: extended,
    routineConfig: routine,
    rotationState,
    dataset,
    now: ist('2026-10-12', '15:45'),
  });

  // Overlap between extended college commute (16:00-16:30) and Fixed Tuition (16:00-17:00) is detected
  assert.ok(recalc.availability.conflicts.length >= 1);
  assert.equal(recalc.fixedEventsPreserved, true);
  assert.equal(routine.blocks.find((b) => b.id === 'fixed_tuition')?.startTime, '16:00');
  // Mission queue & cursor preserved; Focus Session never auto-starts
  assert.equal(recalc.cursorPreserved, true);
  assert.equal(rotationState.nextOsIndex, 1);
  assert.equal(recalc.autoStartFocusSession, false);
});

test('5. Multi-device synchronization merges delayed class adjustments monotonically and resumes after delay', () => {
  const base = makeBaseConfig();
  const deviceA = applyClassDelayOrEarlyFinish(base, {
    dateStr: '2026-10-12',
    targetBlockId: 'mon_os',
    mode: 'extend',
    extendByMinutes: 30,
    now: ist('2026-10-12', '14:50'),
  });
  const deviceB = { ...base, version: base.version };

  const synced = mergeCollegeScheduleConfigs(deviceB, deviceA);
  // Delayed OS ends at 15:30 + 30m commute = 16:00
  assert.equal(
    evaluateCollegeAvailability(synced, ist('2026-10-12', '15:45'), 'u1').canAssignNewMission,
    false
  );

  // At 16:05 IST -> delay + commute ended -> resumes cleanly from preserved cursor without auto-starting Focus
  const rotationState = createInitialRotationState('u1', '2026-10-12');
  rotationState.nextOsIndex = 1;
  const routine = createDefaultPersonalRoutineConfig('Asia/Kolkata');
  const dataset: RotationSourceDataset = {
    userId: 'u1',
    todayStr: '2026-10-12',
    timezone: 'Asia/Kolkata',
    nowIso: ist('2026-10-12', '16:05').toISOString(),
    habits: [
      { id: 'h1', userId: 'u1', title: 'Stretch', frequency: 'daily', completedDates: [] } as any,
    ],
  };

  const resumed = recalculateAvailabilityAfterClassAdjustment({
    uid: 'u1',
    collegeConfig: synced,
    routineConfig: routine,
    rotationState,
    dataset,
    now: ist('2026-10-12', '16:05'),
  });
  assert.equal(resumed.status, 'selected');
  assert.equal(resumed.rotationResult?.activeMission?.category, 'habits');
  assert.equal(resumed.autoStartFocusSession, false);
});
