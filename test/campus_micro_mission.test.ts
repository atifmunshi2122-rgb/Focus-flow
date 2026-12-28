import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultCollegeScheduleConfig,
  evaluateCampusFreePeriodWindow,
  evaluateCollegeAvailability,
  resumeNormalSchedulingAfterCollege,
  selectCampusMicroMission,
  type CollegeScheduleConfig,
} from '../src/features/dailyMissionEngine/index.ts';
import { createInitialRotationState } from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import type { StudyRevision, StudyTopic } from '../src/types/study.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';

function ist(dateStr: string, hhmm: string): Date {
  return new Date(`${dateStr}T${hhmm}:00+05:30`);
}

function makeCampusConfig(): CollegeScheduleConfig {
  const cfg = createDefaultCollegeScheduleConfig('Asia/Kolkata');
  cfg.enabled = true;
  cfg.campusMicroMissionConfig = {
    enabled: true,
    maxDurationMinutes: 15,
    minTimeBeforeNextClassMinutes: 15,
    walkingBufferMinutes: 5,
    prepBufferMinutes: 5,
  };
  cfg.weekdaySchedules[1] = {
    enabled: true,
    startTime: '09:00',
    endTime: '16:00',
    commuteBeforeMinutes: 30,
    commuteAfterMinutes: 30,
    blocks: [
      {
        id: 'c1',
        title: 'Algorithms',
        kind: 'college_class',
        startTime: '09:00',
        endTime: '10:30',
        allowMissions: false,
      },
      {
        id: 'free_1',
        title: 'Library Free Period',
        kind: 'free_period',
        startTime: '10:30',
        endTime: '11:30',
        allowMissions: true,
      },
      {
        id: 'lunch_1',
        title: 'Lunch Break',
        kind: 'lunch_break',
        startTime: '12:30',
        endTime: '13:30',
        allowMissions: false, // Protected by default!
      },
      {
        id: 'c2',
        title: 'Operating Systems',
        kind: 'college_class',
        startTime: '13:30',
        endTime: '16:00',
        allowMissions: false,
      },
    ],
  };
  return cfg;
}

function makeRevisions(): StudyRevision[] {
  return [
    {
      id: 'rev_1',
      userId: 'u1',
      subjectCode: 'CS101',
      topicId: 'top_1',
      topicTitle: 'Graph Traversal Notes',
      lastStudiedAt: '2026-10-10T10:00:00Z',
      nextRevisionAt: '2026-10-12T08:00:00Z',
      intervalDays: 2,
      difficulty: 'medium',
      repetition: 1,
      status: 'due',
      createdAt: '',
      updatedAt: '',
    },
  ];
}

function makeTopics(): StudyTopic[] {
  return [
    {
      id: 'top_1',
      userId: 'u1',
      subjectCode: 'CS101',
      unit: 'Unit 1',
      topic: 'BFS & DFS',
      subtopic: 'Complexity',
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

test('1. Full Campus Mode (default) blocks entire campus window including free periods and lunch', () => {
  const cfg = makeCampusConfig();
  assert.equal(cfg.campusMode, 'full_campus');

  const rotationState = createInitialRotationState('u1', '2026-10-12');
  const res = selectCampusMicroMission({
    config: cfg,
    rotationState,
    studyRevisions: makeRevisions(),
    now: ist('2026-10-12', '10:45'), // Inside Library Free Period
    uid: 'u1',
  });

  assert.equal(res.status, 'blocked_full_campus');
  assert.equal(res.selectedMicroMission, null);
  assert.equal(res.availability.canAssignNewMission, false);
});

test('2. Class-Only Mode blocks classes/commutes while allowing explicitly permitted free periods', () => {
  const cfg = makeCampusConfig();
  cfg.campusMode = 'class_only';

  // During Algorithms class -> blocked
  const inClass = evaluateCollegeAvailability(cfg, ist('2026-10-12', '09:30'), 'u1');
  assert.equal(inClass.canAssignNewMission, false);

  // During Library Free Period (10:45, 45m left, next class 13:30) -> allowed!
  const rotationState = createInitialRotationState('u1', '2026-10-12');
  const inFree = selectCampusMicroMission({
    config: cfg,
    rotationState,
    studyRevisions: makeRevisions(),
    studyTopics: makeTopics(),
    now: ist('2026-10-12', '10:45'),
    uid: 'u1',
  });

  assert.equal(inFree.status, 'micro_mission_selected');
  assert.equal(inFree.selectedMicroMission?.kind, 'study_revision');
  assert.equal(inFree.selectedMicroMission?.sourceId, 'rev_1');
  assert.equal(inFree.createsDuplicateTask, false);
});

test('3. Lunch protection & unconfigured gap protection', () => {
  const cfg = makeCampusConfig();
  cfg.campusMode = 'class_only';
  const rotationState = createInitialRotationState('u1', '2026-10-12');

  // Unconfigured gap 11:30-12:30 -> NEVER assumed free
  const inGap = selectCampusMicroMission({
    config: cfg,
    rotationState,
    studyRevisions: makeRevisions(),
    now: ist('2026-10-12', '11:45'),
    uid: 'u1',
  });
  assert.equal(inGap.status, 'blocked_college_active');

  // Lunch Break 12:30-13:30 with allowMissions: false -> protected
  const inLunch = selectCampusMicroMission({
    config: cfg,
    rotationState,
    studyRevisions: makeRevisions(),
    now: ist('2026-10-12', '12:45'),
    uid: 'u1',
  });
  assert.equal(inLunch.status, 'blocked_college_active');
});

test('4. Minimum duration, transition buffers, and class-approaching cutoff', () => {
  const cfg = makeCampusConfig();
  cfg.campusMode = 'class_only';
  // Put Operating Systems right after free_1 at 11:30
  cfg.weekdaySchedules[1].blocks[3].startTime = '11:30';
  const rotationState = createInitialRotationState('u1', '2026-10-12');

  // At 11:18 IST, only 12m before 11:30 class (< 15m minTimeBeforeNextClassMinutes) -> stop suggestions!
  const approaching = selectCampusMicroMission({
    config: cfg,
    rotationState,
    studyRevisions: makeRevisions(),
    now: ist('2026-10-12', '11:18'),
    uid: 'u1',
  });
  assert.equal(approaching.status, 'class_approaching');
  assert.equal(approaching.selectedMicroMission, null);

  // At 11:05 IST, 25m left - 10m buffer (5 walk + 5 prep) = 15m safe.
  // A 20m task must NOT fit; no suitable micro-task -> preserves free period without forcing!
  const tooLong = selectCampusMicroMission({
    config: cfg,
    rotationState,
    customMicroCandidates: [
      {
        sourceModule: 'study',
        sourceId: 'long_1',
        title: 'Long Problem Set',
        kind: 'study_notes_review',
        estimatedMinutes: 20,
      },
    ],
    now: ist('2026-10-12', '11:05'),
    uid: 'u1',
  });
  assert.equal(tooLong.status, 'no_suitable_micro_task');
  assert.equal(tooLong.selectedMicroMission, null);
});

test('5. Unfinished micro-tasks, queue cursor preservation, one-tap pause, and return to normal scheduling', () => {
  const cfg = makeCampusConfig();
  cfg.campusMode = 'class_only';
  const rotationState = createInitialRotationState('u1', '2026-10-12');
  rotationState.nextOsIndex = 1; // Habit OS cursor

  const micro = selectCampusMicroMission({
    config: cfg,
    rotationState,
    customMicroCandidates: [
      {
        sourceModule: 'study',
        sourceId: 'micro_1',
        title: 'Review Flashcards',
        kind: 'study_revision',
        estimatedMinutes: 10,
        partialProgressPct: 40,
      },
    ],
    now: ist('2026-10-12', '10:45'),
    uid: 'u1',
  });
  assert.equal(micro.status, 'micro_mission_selected');
  assert.equal(micro.selectedMicroMission?.partialProgressPct, 40);
  assert.equal(micro.cursorPreserved, true);
  assert.equal(micro.marksTaskCompleteOnExpiry, false);
  // Original global rotation cursor is untouched!
  assert.equal(rotationState.nextOsIndex, 1);

  // One-tap pause for College Mode frees normal scheduling immediately
  cfg.collegeModePaused = true;
  const pausedAvail = evaluateCollegeAvailability(cfg, ist('2026-10-12', '09:30'), 'u1');
  assert.equal(pausedAvail.isCollegeModePaused, true);
  assert.equal(pausedAvail.canAssignNewMission, true);

  // Unpause & resume normal scheduling after college period ends (17:00 IST)
  cfg.collegeModePaused = false;
  const dataset: RotationSourceDataset = {
    userId: 'u1',
    todayStr: '2026-10-12',
    timezone: 'Asia/Kolkata',
    nowIso: ist('2026-10-12', '17:00').toISOString(),
    studyTopics: makeTopics(),
    habits: [
      { id: 'hab_1', userId: 'u1', name: 'Evening Walk', frequency: 'daily', completedDates: [] } as any,
    ],
    healthObjectives: [],
  };

  const resumed = resumeNormalSchedulingAfterCollege({
    uid: 'u1',
    config: cfg,
    rotationState,
    dataset,
    now: ist('2026-10-12', '17:00'),
  });
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.rotationResult?.activeMission?.category, 'habits');
});
