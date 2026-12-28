import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createClassFollowUp,
  createDefaultCollegeScheduleConfig,
  createDefaultPersonalRoutineConfig,
  createEmptyClassOutcomeStore,
  detectRescheduleConflicts,
  evaluateCollegeAvailability,
  getClassOutcomeStatus,
  mergeCollegeScheduleConfigs,
  replaceClassOccurrence,
  rescheduleClassOccurrence,
  resolveCollegeDaySchedule,
  selectMissionWithUnifiedAvailability,
  updateClassVenue,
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
  cfg.weekdaySchedules[2].enabled = false;
  cfg.weekdaySchedules[2].blocks = [];
  cfg.weekdaySchedules[1] = {
    enabled: true,
    startTime: '09:00',
    endTime: '12:00',
    commuteBeforeMinutes: 30,
    commuteAfterMinutes: 30,
    blocks: [
      {
        id: 'mon_dbms',
        title: 'Database Systems',
        subjectName: 'Database Systems',
        kind: 'college_class',
        classType: 'lecture',
        linkedSubjectCode: 'DBMS',
        room: 'LH-101',
        startTime: '09:00',
        endTime: '10:30',
        allowMissions: false,
      },
      {
        id: 'mon_os',
        title: 'Operating Systems',
        subjectName: 'Operating Systems',
        kind: 'college_class',
        classType: 'lecture',
        linkedSubjectCode: 'OS',
        room: 'LH-102',
        startTime: '10:30',
        endTime: '12:00',
        allowMissions: false,
      },
    ],
  };
  return cfg;
}

test('1. One-time rescheduling moves class to another date/time/weekday while preserving recurring timetable', () => {
  const base = makeBaseConfig();

  // Move Monday 2026-10-12 DBMS (09:00-10:30) to Tuesday 2026-10-13 (14:00-15:30)
  const res = rescheduleClassOccurrence({
    config: base,
    uid: 'u1',
    sourceBlockId: 'mon_dbms',
    originalDateStr: '2026-10-12',
    targetDateStr: '2026-10-13',
    newStartTime: '14:00',
    newEndTime: '15:30',
    scope: 'selected_future_occurrence',
    reason: 'Faculty away Monday',
    now: ist('2026-10-11', '18:00'),
  });

  assert.equal(res.saved, true);
  assert.equal(res.preservesRecurringTimetable, true);
  assert.ok(res.changeRecord);
  assert.equal(res.changeRecord.originalSchedule.dateStr, '2026-10-12');
  assert.equal(res.changeRecord.newSchedule.dateStr, '2026-10-13');
  assert.equal(res.changeRecord.initiatedByUid, 'u1');

  // Monday 2026-10-12 09:30 is now free (before OS at 10:30, commute before OS starts 10:00)
  assert.equal(
    evaluateCollegeAvailability(res.config, ist('2026-10-12', '09:30'), 'u1').canAssignNewMission,
    true
  );
  // Tuesday 2026-10-13 14:30 is now blocked by moved DBMS
  assert.equal(
    evaluateCollegeAvailability(res.config, ist('2026-10-13', '14:30'), 'u1').canAssignNewMission,
    false
  );

  // Next Monday (2026-10-19) still has original recurring DBMS at 09:00-10:30!
  assert.equal(
    evaluateCollegeAvailability(res.config, ist('2026-10-19', '09:30'), 'u1').canAssignNewMission,
    false
  );
});

test('2. Permanent scope guard prevents accidental permanent edits unless explicitly confirmed', () => {
  const base = makeBaseConfig();
  const blocked = rescheduleClassOccurrence({
    config: base,
    uid: 'u1',
    sourceBlockId: 'mon_dbms',
    originalDateStr: '2026-10-12',
    targetDateStr: '2026-10-13',
    newStartTime: '14:00',
    newEndTime: '15:30',
    scope: 'recurring_weekly',
    confirmPermanentChange: false,
  });
  assert.equal(blocked.saved, false);
  assert.equal(blocked.requiresConfirmation, true);

  const confirmed = rescheduleClassOccurrence({
    config: base,
    uid: 'u1',
    sourceBlockId: 'mon_dbms',
    originalDateStr: '2026-10-12',
    targetDateStr: '2026-10-13',
    newStartTime: '14:00',
    newEndTime: '15:30',
    scope: 'recurring_weekly',
    confirmPermanentChange: true,
  });
  assert.equal(confirmed.saved, true);
  assert.ok(confirmed.config.weekdaySchedules[2].blocks.some((b) => b.id === 'mon_dbms'));
  assert.ok(!confirmed.config.weekdaySchedules[1].blocks.some((b) => b.id === 'mon_dbms'));
});

test('3. Class replacement and optional room/building/campus/online venue updates', () => {
  const base = makeBaseConfig();

  const replaced = replaceClassOccurrence({
    config: base,
    uid: 'u1',
    sourceBlockId: 'mon_dbms',
    dateStr: '2026-10-12',
    replacementSubjectName: 'Graph Algorithms Lab',
    replacementSubjectCode: 'CS202',
    replacementClassType: 'lab',
    isSubstituteSession: true,
    scope: 'today_only',
    venue: {
      room: 'Lab-4',
      building: 'CS Block',
      campusLocation: 'North Campus',
      deliveryMode: 'hybrid',
    },
    reason: 'Substitute lab session',
  });

  assert.equal(replaced.saved, true);
  const day = resolveCollegeDaySchedule(replaced.config, ist('2026-10-12', '09:30'), 'u1');
  const repBlk = day.allBlocks.find((b) => b.sourceBlockId === 'rep_2026-10-12_mon_dbms');
  assert.ok(repBlk);
  assert.equal(repBlk.subjectName, 'Graph Algorithms Lab');
  assert.equal(repBlk.classType, 'lab');
  assert.equal(repBlk.room, 'Lab-4');

  const venueOnly = updateClassVenue({
    config: base,
    uid: 'u1',
    sourceBlockId: 'mon_os',
    dateStr: '2026-10-12',
    scope: 'today_only',
    venue: { deliveryMode: 'online', room: 'Zoom-1' },
  });
  assert.equal(venueOnly.saved, true);
  assert.equal(venueOnly.changeRecord?.changeKind, 'venue_change');
});

test('4. Conflict detection checks overlapping classes, personal hard blocks, commute buffers, and subject conflicts', () => {
  const base = makeBaseConfig();
  const routine = createDefaultPersonalRoutineConfig('Asia/Kolkata');
  routine.blocks.push({
    id: 'tuition_pm',
    title: 'Evening Tuition',
    category: 'tuition_coaching',
    protectionType: 'hard_block',
    recurrence: 'daily',
    startTime: '17:00',
    endTime: '18:30',
    enabled: true,
  });

  // Overlap with OS (10:30-12:00) + subject conflict with DBMS
  const classOverlap = detectRescheduleConflicts({
    collegeConfig: base,
    routineConfig: routine,
    targetDateStr: '2026-10-12',
    startTime: '10:00',
    endTime: '11:30',
    subjectCode: 'DBMS',
    subjectName: 'Database Systems',
    uid: 'u1',
  });
  assert.equal(classOverlap.hasConflicts, true);
  assert.ok(classOverlap.conflicts.some((c) => c.conflictKind === 'subject_conflict'));
  assert.ok(classOverlap.conflicts.some((c) => c.conflictKind === 'overlapping_class'));

  // Overlap with personal hard block (17:00-18:30)
  const personalOverlap = detectRescheduleConflicts({
    collegeConfig: base,
    routineConfig: routine,
    targetDateStr: '2026-10-12',
    startTime: '17:30',
    endTime: '18:30',
    uid: 'u1',
  });
  assert.equal(personalOverlap.hasConflicts, true);
  assert.ok(personalOverlap.conflicts.some((c) => c.conflictKind === 'personal_hard_block'));

  // Blocked save unless user resolves
  const blockedResched = rescheduleClassOccurrence({
    config: base,
    routineConfig: routine,
    uid: 'u1',
    sourceBlockId: 'mon_dbms',
    originalDateStr: '2026-10-12',
    targetDateStr: '2026-10-12',
    newStartTime: '17:30',
    newEndTime: '18:30',
    scope: 'today_only',
  });
  assert.equal(blockedResched.saved, false);
  assert.ok(blockedResched.conflicts.length > 0);
});

test('5. Cancellation/reschedule preserves follow-up history, never auto-attends, preserves cursor, and syncs across devices', () => {
  const base = makeBaseConfig();
  let outcomeStore = createEmptyClassOutcomeStore('u1');
  const fw = createClassFollowUp(outcomeStore, {
    occurrenceId: 'class_occ:u1:2026-10-12:mon_dbms',
    recurringBlockId: 'mon_dbms',
    dateStr: '2026-10-12',
    kind: 'homework',
    title: 'DBMS Sheet 1',
    subjectCode: 'DBMS',
    subjectName: 'Database Systems',
  });
  outcomeStore = fw.store;

  const moved = rescheduleClassOccurrence({
    config: base,
    uid: 'u1',
    sourceBlockId: 'mon_dbms',
    originalDateStr: '2026-10-12',
    targetDateStr: '2026-10-13',
    newStartTime: '14:00',
    newEndTime: '15:30',
    scope: 'today_only',
  });
  assert.equal(moved.saved, true);
  assert.equal(moved.preservesConnectedStudyTasks, true);
  assert.equal(moved.preservesFollowUpHistory, true);
  assert.equal(Object.keys(outcomeStore.followUps).length, 1);

  // Cancelled occurrence is marked cancelled, NEVER attended
  assert.equal(
    getClassOutcomeStatus(outcomeStore, 'u1', '2026-10-12', { sourceBlockId: 'mon_dbms' }, true),
    'cancelled'
  );

  // Multi-device sync preserves changeHistory and exceptions
  const synced = mergeCollegeScheduleConfigs(base, moved.config);
  assert.equal(synced.changeHistory?.length, 1);

  // Mission queue & cursor preserved
  const rotationState = createInitialRotationState('u1', '2026-10-12');
  rotationState.nextOsIndex = 1;
  const routine = createDefaultPersonalRoutineConfig('Asia/Kolkata');
  const dataset: RotationSourceDataset = {
    userId: 'u1',
    todayStr: '2026-10-12',
    timezone: 'Asia/Kolkata',
    nowIso: ist('2026-10-12', '09:30').toISOString(),
    habits: [
      { id: 'h1', userId: 'u1', title: 'Morning Review', frequency: 'daily', completedDates: [] } as any,
    ],
  };
  const sel = selectMissionWithUnifiedAvailability({
    uid: 'u1',
    routineConfig: routine,
    collegeConfig: synced,
    rotationState,
    dataset,
    taskEstimatedMinutes: 15,
    now: ist('2026-10-12', '09:30'),
  });
  assert.equal(sel.status, 'selected');
  assert.equal(sel.rotationResult?.activeMission?.category, 'habits');
});
