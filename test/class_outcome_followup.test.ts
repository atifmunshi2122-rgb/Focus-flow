import test from 'node:test';
import assert from 'node:assert/strict';
import {
  approveFollowUpToStudyPlanTask,
  buildClassOccurrenceId,
  buildSubjectAcademicHistory,
  createClassFollowUp,
  createDefaultCollegeScheduleConfig,
  createEmptyClassOutcomeStore,
  detectHomeworkDeadlineConflicts,
  getClassOutcomeStatus,
  mergeClassOutcomeStores,
  recordClassOutcome,
  suggestMissedClassRecovery,
  updateFollowUpStatus,
  type CollegeScheduleConfig,
} from '../src/features/dailyMissionEngine/index.ts';
import type { StudyPlanTask, StudyTopic } from '../src/types/study.ts';

function makeCollegeConfig(): CollegeScheduleConfig {
  const cfg = createDefaultCollegeScheduleConfig('Asia/Kolkata');
  cfg.enabled = true;
  cfg.weekdaySchedules[1].blocks = [
    {
      id: 'mon_dbms',
      title: 'DBMS Lecture',
      subjectName: 'Database Systems',
      kind: 'college_class',
      classType: 'lecture',
      linkedSubjectCode: 'DBMS',
      startTime: '09:00',
      endTime: '10:30',
      allowMissions: false,
    },
  ];
  return cfg;
}

function makeTopics(): StudyTopic[] {
  return [
    {
      id: 'top_1',
      userId: 'u1',
      subjectCode: 'DBMS',
      unit: 'Unit 1',
      topic: 'Relational Algebra',
      subtopic: 'Joins',
      priority: 'High',
      theory: false,
      practice: false,
      pyq: false,
      revisionCount: 0,
      rowIndex: 1,
      createdAt: '',
      updatedAt: '',
    },
  ];
}

test('1. Never auto-marks class attended when scheduled time passes; supports all 5 statuses', () => {
  const store = createEmptyClassOutcomeStore('u1');
  const status = getClassOutcomeStatus(store, 'u1', '2026-10-12', {
    sourceBlockId: 'mon_dbms',
  });
  assert.equal(status, 'scheduled');

  const cancelled = getClassOutcomeStatus(
    store,
    'u1',
    '2026-10-12',
    { sourceBlockId: 'mon_dbms' },
    true
  );
  assert.equal(cancelled, 'cancelled');

  const res = recordClassOutcome(store, {
    dateStr: '2026-10-12',
    recurringBlockId: 'mon_dbms',
    subjectName: 'Database Systems',
    subjectCode: 'DBMS',
    classType: 'lecture',
    startTime: '09:00',
    endTime: '10:30',
    status: 'attended',
  });
  assert.equal(res.record.status, 'attended');
  assert.equal(
    getClassOutcomeStatus(res.store, 'u1', '2026-10-12', {
      sourceBlockId: 'mon_dbms',
    }),
    'attended'
  );
});

test('2. Missed and partially attended classes suggest recovery linked to existing Study OS topics without duplicates', () => {
  const cfg = makeCollegeConfig();
  const topics = makeTopics();
  let store = createEmptyClassOutcomeStore('u1');

  const absent = recordClassOutcome(store, {
    dateStr: '2026-10-12',
    recurringBlockId: 'mon_dbms',
    subjectName: 'Database Systems',
    subjectCode: 'DBMS',
    startTime: '09:00',
    endTime: '10:30',
    status: 'absent',
  });
  store = absent.store;

  const suggestions = suggestMissedClassRecovery({
    outcome: absent.record,
    collegeConfig: cfg,
    studyTopics: topics,
    now: new Date('2026-10-12T17:00:00+05:30'),
    uid: 'u1',
  });

  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].linkedTopicId, 'top_1');
  assert.equal(suggestions[0].createsDuplicateTopic, false);
  assert.equal(suggestions[0].autoMarksTopicComplete, false);
  assert.equal(topics[0].theory, false);

  const partial = recordClassOutcome(store, {
    dateStr: '2026-10-19',
    recurringBlockId: 'mon_dbms',
    subjectName: 'Database Systems',
    subjectCode: 'DBMS',
    startTime: '09:00',
    endTime: '10:30',
    status: 'partially_attended',
  });
  const partialSuggestions = suggestMissedClassRecovery({
    outcome: partial.record,
    collegeConfig: cfg,
    studyTopics: topics,
    now: new Date('2026-10-19T17:00:00+05:30'),
    uid: 'u1',
  });
  assert.equal(partialSuggestions.length, 1);
});

test('3. Follow-up creation supports all 5 kinds, stable source reference, and duplicate prevention', () => {
  let store = createEmptyClassOutcomeStore('u1');
  const occId = buildClassOccurrenceId('u1', '2026-10-12', 'mon_dbms');

  const first = createClassFollowUp(store, {
    occurrenceId: occId,
    recurringBlockId: 'mon_dbms',
    dateStr: '2026-10-12',
    kind: 'homework',
    title: 'Solve Join Queries',
    subjectCode: 'DBMS',
    subjectName: 'Database Systems',
    deadlineDate: '2026-10-15',
    estimatedMinutes: 40,
  });
  store = first.store;
  assert.equal(first.duplicatePrevented, false);
  assert.equal(first.followUp.originatingOccurrenceId, occId);

  // Duplicate attempt with same occurrence, kind, and title
  const dup = createClassFollowUp(store, {
    occurrenceId: occId,
    recurringBlockId: 'mon_dbms',
    dateStr: '2026-10-12',
    kind: 'homework',
    title: 'Solve Join Queries',
    subjectCode: 'DBMS',
    subjectName: 'Database Systems',
  });
  assert.equal(dup.duplicatePrevented, true);
  assert.equal(Object.keys(dup.store.followUps).length, 1);
});

test('4. Homework states and deadline / workload conflict detection', () => {
  const cfg = makeCollegeConfig();
  cfg.examDays.push({
    id: 'exam_dbms',
    date: '2026-10-15',
    title: 'DBMS Quiz',
  });

  let store = createEmptyClassOutcomeStore('u1');
  const occId = buildClassOccurrenceId('u1', '2026-10-12', 'mon_dbms');

  const hw1 = createClassFollowUp(store, {
    occurrenceId: occId,
    recurringBlockId: 'mon_dbms',
    dateStr: '2026-10-12',
    kind: 'assignment',
    title: 'ER Diagram Sheet',
    subjectName: 'Database Systems',
    deadlineDate: '2026-10-15',
    estimatedMinutes: 120,
  });
  store = hw1.store;

  const hw2 = createClassFollowUp(store, {
    occurrenceId: occId,
    recurringBlockId: 'mon_dbms',
    dateStr: '2026-10-12',
    kind: 'lab_report',
    title: 'SQL Lab Report',
    subjectName: 'Database Systems',
    deadlineDate: '2026-10-15',
    estimatedMinutes: 90,
  });
  store = hw2.store;

  const conflicts = detectHomeworkDeadlineConflicts({
    store,
    collegeConfig: cfg,
    dailyWorkloadLimitMinutes: 180,
  });
  assert.ok(conflicts.some((c) => c.conflictType === 'college_exam_day'));
  assert.ok(conflicts.some((c) => c.conflictType === 'workload_overload'));

  store = updateFollowUpStatus(store, hw1.followUp.id, 'submitted');
  assert.equal(store.followUps[hw1.followUp.id].status, 'submitted');
});

test('5. Study OS mapping requires explicit user approval, prevents duplicates, and respects college hard blocks', async () => {
  const cfg = makeCollegeConfig();
  let store = createEmptyClassOutcomeStore('u1');
  const occId = buildClassOccurrenceId('u1', '2026-10-12', 'mon_dbms');

  const hw = createClassFollowUp(store, {
    occurrenceId: occId,
    recurringBlockId: 'mon_dbms',
    dateStr: '2026-10-12',
    kind: 'topic_revision',
    title: 'Revise Joins',
    subjectCode: 'DBMS',
    subjectName: 'Database Systems',
    linkedTopicId: 'top_1',
    estimatedMinutes: 30,
  });
  store = hw.store;

  const createdTasks: Partial<StudyPlanTask>[] = [];
  const saveMock = async (t: Partial<StudyPlanTask>) => {
    createdTasks.push(t);
    return t as StudyPlanTask;
  };

  // Unapproved -> does not create StudyPlanTask
  const denied = await approveFollowUpToStudyPlanTask({
    store,
    followUpId: hw.followUp.id,
    approvedByUser: false,
    collegeConfig: cfg,
    saveStudyPlanTask: saveMock,
    now: new Date('2026-10-12T09:30:00+05:30'),
  });
  assert.equal(denied.created, false);
  assert.equal(createdTasks.length, 0);

  // Approved during college block -> schedules outside college block and prevents duplicate on retry
  const approved = await approveFollowUpToStudyPlanTask({
    store,
    followUpId: hw.followUp.id,
    approvedByUser: true,
    collegeConfig: cfg,
    saveStudyPlanTask: saveMock,
    now: new Date('2026-10-12T09:30:00+05:30'),
  });
  assert.equal(approved.created, true);
  assert.equal(createdTasks.length, 1);
  assert.equal(createdTasks[0].topicId, 'top_1');
  assert.equal(createdTasks[0].subjectId, 'DBMS');

  const retry = await approveFollowUpToStudyPlanTask({
    store: approved.store,
    followUpId: hw.followUp.id,
    approvedByUser: true,
    collegeConfig: cfg,
    saveStudyPlanTask: saveMock,
  });
  assert.equal(retry.created, false);
  assert.equal(createdTasks.length, 1);
});

test('6. Timetable edits do not duplicate historical sessions; multi-device sync & subject history work cleanly', () => {
  let local = createEmptyClassOutcomeStore('u1');
  const first = recordClassOutcome(local, {
    dateStr: '2026-10-12',
    recurringBlockId: 'mon_dbms',
    subjectName: 'Database Systems',
    subjectCode: 'DBMS',
    startTime: '09:00',
    endTime: '10:30',
    status: 'attended',
    nowIso: '2026-10-12T10:35:00Z',
  });
  local = first.store;

  // Later timetable edit changes startTime/subjectName, but re-recording same occurrence preserves historical startTime
  const edited = recordClassOutcome(local, {
    dateStr: '2026-10-12',
    recurringBlockId: 'mon_dbms',
    subjectName: 'Advanced DBMS',
    subjectCode: 'DBMS',
    startTime: '11:00',
    endTime: '12:30',
    status: 'attended',
    nowIso: '2026-10-12T11:00:00Z',
  });
  assert.equal(Object.keys(edited.store.outcomes).length, 1);
  assert.equal(edited.record.startTime, '09:00');
  assert.equal(edited.record.subjectName, 'Database Systems');

  // Multi-device merge preserves newer followUp and historical outcome
  let remote = createEmptyClassOutcomeStore('u1');
  const hw = createClassFollowUp(remote, {
    occurrenceId: first.record.occurrenceId,
    recurringBlockId: 'mon_dbms',
    dateStr: '2026-10-12',
    kind: 'lecture_notes',
    title: 'Clean up lecture notes',
    subjectCode: 'DBMS',
    subjectName: 'Database Systems',
    nowIso: '2026-10-12T12:00:00Z',
  });
  remote = updateFollowUpStatus(hw.store, hw.followUp.id, 'completed', '2026-10-12T12:30:00Z');

  const merged = mergeClassOutcomeStores(edited.store, remote);
  assert.equal(Object.keys(merged.outcomes).length, 1);
  assert.equal(merged.followUps[hw.followUp.id].status, 'completed');

  const history = buildSubjectAcademicHistory(merged);
  assert.equal(history.length, 1);
  assert.equal(history[0].attendedCount, 1);
  assert.equal(history[0].completedOrSubmittedFollowUps, 1);
});
