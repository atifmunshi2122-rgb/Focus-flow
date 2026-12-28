import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSubjectWiseSchedule,
  createDefaultCollegeScheduleConfig,
  evaluateCollegeAvailability,
  resolveAcademicWeekParity,
  resolveCollegeDaySchedule,
  selectClassAwareDailyMission,
  suggestAfterClassRevision,
  suggestBeforeClassPreparation,
  type CollegeScheduleConfig,
} from '../src/features/dailyMissionEngine/index.ts';
import { createInitialRotationState } from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import type { StudyTopic } from '../src/types/study.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';

function ist(dateStr: string, hhmm: string): Date {
  return new Date(`${dateStr}T${hhmm}:00+05:30`);
}

function makeTopics(): StudyTopic[] {
  return [
    {
      id: 'top_dbms_1',
      userId: 'u1',
      subjectCode: 'DBMS',
      unit: 'Unit 1',
      topic: 'ER Modeling',
      subtopic: 'Cardinality',
      priority: 'High',
      theory: false,
      practice: false,
      pyq: false,
      revisionCount: 0,
      rowIndex: 1,
      createdAt: '2026-08-01T00:00:00Z',
      updatedAt: '2026-08-01T00:00:00Z',
    },
    {
      id: 'top_dbms_2',
      userId: 'u1',
      subjectCode: 'DBMS',
      unit: 'Unit 2',
      topic: 'Normalization',
      subtopic: 'BCNF',
      priority: 'High',
      theory: true,
      practice: false,
      pyq: false,
      revisionCount: 1,
      rowIndex: 2,
      createdAt: '2026-08-01T00:00:00Z',
      updatedAt: '2026-08-01T00:00:00Z',
    },
    {
      id: 'top_os_1',
      userId: 'u1',
      subjectCode: 'OS',
      unit: 'Unit 1',
      topic: 'Process Scheduling',
      subtopic: 'CFS',
      priority: 'Medium',
      theory: true,
      practice: true,
      pyq: false,
      revisionCount: 0,
      rowIndex: 1,
      createdAt: '2026-08-01T00:00:00Z',
      updatedAt: '2026-08-01T00:00:00Z',
    },
  ];
}

function makeAcademicConfig(): CollegeScheduleConfig {
  const cfg = createDefaultCollegeScheduleConfig('Asia/Kolkata');
  cfg.enabled = true;
  cfg.collegeName = 'State Engineering College';
  cfg.weekCycleEnabled = true;
  cfg.weekCycleAnchorDate = '2026-10-12'; // Monday of Week A
  cfg.beforeClassPrepEnabled = true;
  cfg.beforeClassPrepMinutes = 20;
  cfg.afterClassRevisionEnabled = true;
  cfg.afterClassRevisionMinutes = 20;
  cfg.semesters = [
    { id: 'sem_fall', name: 'Fall 2026', startDate: '2026-08-01', endDate: '2026-12-20' },
    { id: 'sem_spring', name: 'Spring 2027', startDate: '2027-01-10', endDate: '2027-05-15' },
  ];

  // Monday: DBMS Lecture + OS Lab (Week A) / OS Tutorial (Week B)
  cfg.weekdaySchedules[1] = {
    enabled: true,
    startTime: '09:00',
    endTime: '15:00',
    commuteBeforeMinutes: 30,
    commuteAfterMinutes: 30,
    blocks: [
      {
        id: 'mon_dbms',
        title: 'Database Systems',
        subjectName: 'Database Systems',
        kind: 'college_class',
        classType: 'lecture',
        teacherName: 'Dr. Rao',
        room: 'LH-201',
        linkedSubjectCode: 'DBMS',
        weekParity: 'all',
        startTime: '09:00',
        endTime: '10:30',
        allowMissions: false,
      },
      {
        id: 'mon_os_lab_a',
        title: 'OS Practical Lab',
        subjectName: 'Operating Systems Lab',
        kind: 'college_class',
        classType: 'lab',
        teacherName: 'Prof. Sen',
        room: 'Lab-3',
        linkedSubjectCode: 'OS',
        weekParity: 'week_a',
        startTime: '13:00',
        endTime: '15:00',
        allowMissions: false,
      },
      {
        id: 'mon_os_tut_b',
        title: 'OS Seminar & Tutorial',
        subjectName: 'Operating Systems',
        kind: 'college_class',
        classType: 'seminar',
        teacherName: 'Prof. Sen',
        room: 'Sem-1',
        linkedSubjectCode: 'OS',
        weekParity: 'week_b',
        startTime: '13:00',
        endTime: '14:00',
        allowMissions: false,
      },
    ],
  };

  // Tuesday: Different weekday schedule
  cfg.weekdaySchedules[2] = {
    enabled: true,
    startTime: '11:00',
    endTime: '13:00',
    commuteBeforeMinutes: 20,
    commuteAfterMinutes: 20,
    blocks: [
      {
        id: 'tue_dbms_prac',
        title: 'DBMS Practical',
        subjectName: 'Database Systems',
        kind: 'college_class',
        classType: 'practical',
        linkedSubjectCode: 'DBMS',
        startTime: '11:00',
        endTime: '13:00',
        allowMissions: false,
      },
    ],
  };

  return cfg;
}

test('1. Class overlap / contradiction never assumes user is free', () => {
  const cfg = makeAcademicConfig();
  cfg.weekdaySchedules[1].blocks.push({
    id: 'mon_overlap',
    title: 'Overlapping Seminar',
    kind: 'college_class',
    classType: 'seminar',
    startTime: '09:30',
    endTime: '11:00',
    allowMissions: false,
  });

  const day = resolveCollegeDaySchedule(cfg, ist('2026-10-12', '10:00'), 'u1');
  const avail = evaluateCollegeAvailability(cfg, ist('2026-10-12', '10:00'), 'u1');
  assert.equal(day.hasContradiction, true);
  assert.equal(avail.canAssignNewMission, false);
});

test('2. Different weekday schedules & subject-wise summary include teacher, room, and classType', () => {
  const cfg = makeAcademicConfig();
  const subjects = buildSubjectWiseSchedule(cfg);
  const dbms = subjects.find((s) => s.linkedSubjectCode === 'DBMS');
  assert.ok(dbms);
  assert.equal(dbms.sessions.length, 2); // Mon lecture + Tue practical
  assert.equal(dbms.teacherName, 'Dr. Rao');
  assert.equal(dbms.room, 'LH-201');
});

test('3. Alternating Week A / Week B schedule switches properly and supports manual override', () => {
  const cfg = makeAcademicConfig();
  // 2026-10-12 is Week A -> OS Lab 13:00-15:00
  const weekADay = resolveCollegeDaySchedule(cfg, ist('2026-10-12', '14:30'), 'u1');
  assert.equal(weekADay.weekParity, 'week_a');
  assert.ok(weekADay.allBlocks.some((b) => b.sourceBlockId === 'mon_os_lab_a'));
  assert.ok(!weekADay.allBlocks.some((b) => b.sourceBlockId === 'mon_os_tut_b'));

  // 2026-10-19 is Week B -> OS Seminar 13:00-14:00 (so 14:40 IST is after commute!)
  const weekBDay = resolveCollegeDaySchedule(cfg, ist('2026-10-19', '14:40'), 'u1');
  assert.equal(weekBDay.weekParity, 'week_b');
  assert.ok(weekBDay.allBlocks.some((b) => b.sourceBlockId === 'mon_os_tut_b'));
  assert.ok(!weekBDay.allBlocks.some((b) => b.sourceBlockId === 'mon_os_lab_a'));

  // Manual override
  cfg.manualWeekOverride = 'week_b';
  assert.equal(resolveAcademicWeekParity(cfg, '2026-10-12'), 'week_b');
});

test('4. Multiple semesters & semester validity dates', () => {
  const cfg = makeAcademicConfig();
  const inFall = resolveCollegeDaySchedule(cfg, ist('2026-10-12', '10:00'), 'u1');
  assert.equal(inFall.isWithinSemester, true);
  assert.equal(inFall.activeSemesterName, 'Fall 2026');

  // Between Fall 2026 and Spring 2027 (e.g., 2026-12-28 Monday)
  const betweenSem = resolveCollegeDaySchedule(cfg, ist('2026-12-28', '10:00'), 'u1');
  assert.equal(betweenSem.isWithinSemester, false);
  assert.equal(betweenSem.isCollegeDay, false);

  const inSpring = resolveCollegeDaySchedule(cfg, ist('2027-01-11', '10:00'), 'u1');
  assert.equal(inSpring.isWithinSemester, true);
  assert.equal(inSpring.activeSemesterName, 'Spring 2027');
});

test('5. Cancelled class & override expiry dates do not overwrite recurring timetable', () => {
  const cfg = makeAcademicConfig();
  cfg.exceptions.push({
    id: 'exc_1',
    date: '2026-10-12',
    expiresAtDate: '2026-10-12',
    type: 'cancelled_class',
    targetBlockId: 'mon_dbms',
    updatedAt: '2026-10-12T01:00:00Z',
  });

  const cancelledAvail = evaluateCollegeAvailability(cfg, ist('2026-10-12', '09:30'), 'u1');
  assert.equal(cancelledAvail.canAssignNewMission, true);

  // Next Week A Monday (2026-10-26): recurring DBMS class is still intact
  const nextWeekAvail = evaluateCollegeAvailability(cfg, ist('2026-10-26', '09:30'), 'u1');
  assert.equal(nextWeekAvail.canAssignNewMission, false);
});

test('6. Exam overrides replace normal timetable for that date only', () => {
  const cfg = makeAcademicConfig();
  cfg.examDays.push({
    id: 'ex_mid',
    date: '2026-10-12',
    title: 'Mid-Sem Exam',
    blocks: [
      {
        id: 'ex_slot',
        title: 'DBMS Exam',
        kind: 'college_class',
        startTime: '14:00',
        endTime: '16:00',
        allowMissions: false,
      },
    ],
  });

  // 09:30 IST is free on exam day (exam is 14:00-16:00)
  assert.equal(evaluateCollegeAvailability(cfg, ist('2026-10-12', '09:30'), 'u1').canAssignNewMission, true);
  // 14:30 IST is blocked by exam
  assert.equal(evaluateCollegeAvailability(cfg, ist('2026-10-12', '14:30'), 'u1').canAssignNewMission, false);
});

test('7. Before-class preparation respects Study OS sequence, free windows, and creates zero duplicates', () => {
  const cfg = makeAcademicConfig();
  const topics = makeTopics();

  // At 07:45 IST, commute starts at 08:30 -> 45m available, enough for 20m prep
  const prep = suggestBeforeClassPreparation({
    config: cfg,
    studyTopics: topics,
    now: ist('2026-10-12', '07:45'),
    uid: 'u1',
  });

  assert.ok(prep);
  assert.equal(prep.subjectCode, 'DBMS');
  assert.equal(prep.topicId, 'top_dbms_1'); // Earliest incomplete topic in rowIndex order
  assert.equal(prep.createsDuplicateTask, false);
  assert.equal(prep.preservesStudySequence, true);

  // At 08:20 IST, only 10m before commute (08:30) -> insufficient for 20m prep -> null
  const tooTight = suggestBeforeClassPreparation({
    config: cfg,
    studyTopics: topics,
    now: ist('2026-10-12', '08:20'),
    uid: 'u1',
  });
  assert.equal(tooTight, null);
});

test('8. After-class revision NEVER assumes attendance and only suggests for confirmed attended classes', () => {
  const cfg = makeAcademicConfig();
  const topics = makeTopics();

  // At 16:00 IST (after college + commute), no class attendance confirmed -> empty
  const unconfirmed = suggestAfterClassRevision({
    config: cfg,
    studyTopics: topics,
    now: ist('2026-10-12', '16:00'),
    uid: 'u1',
  });
  assert.equal(unconfirmed.length, 0);

  // Confirm attendance for mon_dbms -> suggests optional revision outside busy blocks
  const confirmed = suggestAfterClassRevision({
    config: cfg,
    studyTopics: topics,
    attendedBlockIds: ['mon_dbms'],
    now: ist('2026-10-12', '16:00'),
    uid: 'u1',
  });
  assert.equal(confirmed.length, 1);
  assert.equal(confirmed[0].subjectCode, 'DBMS');
  assert.equal(confirmed[0].optional, true);
  assert.equal(confirmed[0].requiresExplicitAttendance, true);
  assert.equal(confirmed[0].createsDuplicateTask, false);
});

test('9. Timezone changes & 6-step Daily Mission Integration preserve rotation cursor and Study sequence', () => {
  const cfg = makeAcademicConfig();
  cfg.timezone = 'UTC';
  const now = new Date('2026-10-12T09:30:00Z'); // Inside 09:00-10:30 UTC in UTC mode

  const rotationState = createInitialRotationState('u1', '2026-10-12', now.toISOString());
  rotationState.nextOsIndex = 0; // Study OS

  const dataset: RotationSourceDataset = {
    userId: 'u1',
    todayStr: '2026-10-12',
    timezone: 'UTC',
    nowIso: now.toISOString(),
    studySubjects: [
      { id: 's1', userId: 'u1', code: 'DBMS', name: 'Database Systems', tierId: 't1', totalSubtopics: 2, completedSubtopics: 0, createdAt: '', updatedAt: '' },
    ],
    studyTopics: makeTopics(),
    habits: [],
    healthObjectives: [],
  };

  // During college in UTC -> blocked, cursor preserved, attendance NOT counted as mission
  const blocked = selectClassAwareDailyMission({
    uid: 'u1',
    collegeConfig: cfg,
    rotationState,
    dataset,
    now,
  });
  assert.equal(blocked.status, 'blocked_college_active');
  assert.equal(blocked.cursorPreserved, true);
  assert.equal(blocked.attendanceCountedAsMission, false);
  assert.equal(rotationState.nextOsIndex, 0);

  // After college in UTC (16:00 UTC) -> selects first Study topic in strict sequence
  const afterTime = new Date('2026-10-12T16:00:00Z');
  const selected = selectClassAwareDailyMission({
    uid: 'u1',
    collegeConfig: cfg,
    rotationState,
    dataset: { ...dataset, nowIso: afterTime.toISOString() },
    attendedBlockIds: ['mon_dbms'],
    now: afterTime,
  });
  assert.equal(selected.status, 'selected');
  assert.equal(selected.studySequenceRespected, true);
  assert.equal(selected.rotationResult?.activeMission?.sourceId, 'top_dbms_1');
  assert.equal(selected.afterClassRevisions.length, 1);
});
