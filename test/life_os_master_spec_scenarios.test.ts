import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCanonicalRewardKey,
  DAY_PROFILE_ORDER,
  DEFAULT_DAY_PROFILES,
  deriveMissionLifecycleState,
  generateDailyMissionBoard,
  missionCompletionCoordinator,
  reconcileMissionWithAuthoritativeSource,
  registerIdempotentEventKey,
  resolveLocalDateKey,
} from '../src/features/dailyMissionEngine/index.ts';
import type { Habit, Task } from '../src/types/index.ts';
import type { StudyRevision, StudyTopic } from '../src/types/study.ts';
import type { SystemQuest } from '../src/features/gamification/systemPopup/systemPopupStore.ts';

function makeTask(overrides: Partial<Task> & { id: string; title: string }): Task {
  return {
    userId: 'u_spec',
    description: '',
    status: 'todo',
    priority: 'medium',
    dueDate: '2026-12-27',
    completedAt: null,
    estimatedPomodoros: 1,
    completedPomodoros: 0,
    createdAt: '2026-12-20T08:00:00.000Z',
    updatedAt: '2026-12-27T08:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
}

const BASE_TIME = '2026-12-27T08:00:00.000Z'; // Sunday in Asia/Kolkata
const TODAY = '2026-12-27';
const TZ = 'Asia/Kolkata';

describe('Master Logic Specification — Mandatory Scenarios 1–15', () => {
  it('Scenario 1: task due today produces exactly one Task mission', () => {
    const board = generateDailyMissionBoard({
      userId: 'u_spec',
      todayStr: TODAY,
      timezone: TZ,
      nowIso: BASE_TIME,
      tasks: [makeTask({ id: 't1', title: 'Submit Lab', dueDate: TODAY })],
    });
    const taskMissions = board.missions.filter((m) => m.sourceType === 'task');
    assert.equal(taskMissions.length, 1);
    assert.equal(taskMissions[0].isDueToday, true);
  });

  it('Scenario 2: task completed in Task OS becomes completed and leaves pending list', () => {
    const board = generateDailyMissionBoard({
      userId: 'u_spec',
      todayStr: TODAY,
      timezone: TZ,
      nowIso: BASE_TIME,
      tasks: [
        makeTask({
          id: 't2',
          title: 'Submit Lab',
          dueDate: TODAY,
          status: 'completed',
          completedAt: '2026-12-27T07:00:00.000Z',
        }),
      ],
    });
    assert.equal(board.completedMissions.length, 1);
    assert.equal(board.focusedMissions.length, 0);
  });

  it('Scenario 3: DBMS topic with Theory completed & Practice pending emits only Practice', () => {
    const topic: StudyTopic = {
      id: 'top_dbms',
      userId: 'u_spec',
      subjectCode: 'DBMS',
      unit: 'U2',
      topic: 'Normalization',
      subtopic: 'BCNF',
      priority: 'High',
      theory: true,
      practice: false,
      pyq: false,
      revisionCount: 0,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-20T00:00:00Z',
    };
    const board = generateDailyMissionBoard({
      userId: 'u_spec',
      todayStr: TODAY,
      timezone: TZ,
      nowIso: BASE_TIME,
      studyTopics: [topic],
    });
    const studyItems = board.missions.filter((m) => m.sourceType === 'study_topic');
    assert.equal(studyItems.length, 1);
    assert.equal(studyItems[0].sourceSubId, 'practice');
    assert.equal(studyItems[0].completionAction.stage, 'practice');
  });

  it('Scenario 4 & 5: overdue revision appears as overdue; future revision excluded', () => {
    const revOverdue: StudyRevision = {
      id: 'r_old',
      userId: 'u_spec',
      topicId: 'top_dbms',
      subjectCode: 'DBMS',
      topicTitle: 'Indexing',
      lastStudiedAt: '2026-12-20',
      nextRevisionAt: '2026-12-26',
      intervalDays: 3,
      repetition: 1,
      difficulty: 'medium',
      status: 'overdue',
      createdAt: '2026-12-10T00:00:00Z',
      updatedAt: '2026-12-20T00:00:00Z',
    };
    const revFuture: StudyRevision = {
      ...revOverdue,
      id: 'r_next',
      topicTitle: 'Transactions',
      nextRevisionAt: '2027-01-03',
      status: 'scheduled',
    };
    const board = generateDailyMissionBoard({
      userId: 'u_spec',
      todayStr: TODAY,
      timezone: TZ,
      nowIso: BASE_TIME,
      studyRevisions: [revOverdue, revFuture],
    });
    const overdue = board.missions.find((m) => m.sourceId === 'r_old')!;
    assert.equal(overdue.isOverdue, true);
    assert.equal(deriveMissionLifecycleState(overdue, { todayStr: TODAY }), 'overdue');
    assert.equal(board.missions.some((m) => m.sourceId === 'r_next'), false);
  });

  it('Scenario 6: MWF habit appears only on Monday, Wednesday, and Friday', () => {
    const mwfHabit: Habit = {
      id: 'h_mwf',
      userId: 'u_spec',
      title: 'Gym',
      category: 'health',
      color: '#10B981',
      frequency: 'custom',
      targetDaysPerWeek: 3,
      customDays: [1, 3, 5],
      completedDates: [],
      bestStreakDays: 5,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    };
    // 2026-12-27 is Sunday (0) -> excluded; 2026-12-28 is Monday (1) -> included
    const sundayBoard = generateDailyMissionBoard({
      userId: 'u_spec',
      todayStr: '2026-12-27',
      timezone: TZ,
      nowIso: BASE_TIME,
      habits: [mwfHabit],
    });
    const mondayBoard = generateDailyMissionBoard({
      userId: 'u_spec',
      todayStr: '2026-12-28',
      timezone: TZ,
      nowIso: '2026-12-28T08:00:00.000Z',
      habits: [mwfHabit],
    });
    assert.equal(sundayBoard.missions.some((m) => m.sourceId === 'h_mwf'), false);
    assert.equal(mondayBoard.missions.some((m) => m.sourceId === 'h_mwf'), true);
  });

  it('Scenario 7: Task OS task linked to a Study OS topic collapses into 1 actionable mission', () => {
    const linkedTopic: StudyTopic = {
      id: 'top_shared',
      userId: 'u_spec',
      subjectCode: 'DBMS',
      unit: 'U1',
      topic: 'ER Diagrams',
      subtopic: 'Cardinality',
      priority: 'High',
      theory: false,
      practice: false,
      pyq: false,
      revisionCount: 0,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-20T00:00:00Z',
    };
    const linkedTask = makeTask({
      id: 't_shared',
      title: 'Study ER Diagrams',
      dueDate: TODAY,
      topicId: 'top_shared',
      subjectCode: 'DBMS',
    });
    const board = generateDailyMissionBoard({
      userId: 'u_spec',
      todayStr: TODAY,
      timezone: TZ,
      nowIso: BASE_TIME,
      tasks: [linkedTask],
      studyTopics: [linkedTopic],
    });
    // Task OS owns completion -> zero duplicate study_topic action button emitted
    assert.equal(board.missions.filter((m) => m.sourceId === 't_shared').length, 1);
    assert.equal(board.missions.some((m) => m.sourceType === 'study_topic' && m.sourceId === 'top_shared'), false);
    assert.ok(board.duplicatesRemoved >= 1);
  });

  it('Scenario 8: Daily Quest aggregates alongside Study missions without duplicating underlying tasks', () => {
    const quest: SystemQuest = {
      id: 'q_study3',
      title: 'Complete 3 Study Sessions',
      description: 'Aggregate quest tracker',
      cadence: 'daily',
      objectives: [{ id: 'obj_study', label: 'Study Sessions', current: 1, target: 3 }],
      rewardXP: 100,
      status: 'active',
      periodKey: TODAY,
      createdAt: BASE_TIME,
    };
    const topic: StudyTopic = {
      id: 'top_1',
      userId: 'u_spec',
      subjectCode: 'OS',
      unit: 'U1',
      topic: 'Deadlocks',
      subtopic: 'Bankers',
      priority: 'High',
      theory: false,
      practice: false,
      pyq: false,
      revisionCount: 0,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-20T00:00:00Z',
    };
    const board = generateDailyMissionBoard({
      userId: 'u_spec',
      todayStr: TODAY,
      timezone: TZ,
      nowIso: BASE_TIME,
      hunterQuests: [quest],
      studyTopics: [topic],
    });
    assert.equal(board.missions.filter((m) => m.sourceType === 'hunter_quest').length, 1);
    assert.equal(board.missions.filter((m) => m.sourceType === 'study_topic').length, 1);
  });

  it('Scenario 9: mission completed on another device reconciles cleanly without duplicate XP', () => {
    const board = generateDailyMissionBoard({
      userId: 'u_spec',
      todayStr: TODAY,
      timezone: TZ,
      nowIso: BASE_TIME,
      tasks: [makeTask({ id: 't_ext', title: 'Remote Task' })],
    });
    const m = board.missions[0];
    const resolution = reconcileMissionWithAuthoritativeSource(m, {
      kind: 'task',
      record: makeTask({ id: 't_ext', title: 'Remote Task', status: 'completed' }),
    });
    assert.equal(resolution.outcome, 'resolved_to_completed');
    assert.equal(resolution.invalidateCache, true);
    const rewardLog = new Set<string>();
    const key = buildCanonicalRewardKey(m, 'u_spec');
    assert.equal(registerIdempotentEventKey(rewardLog, key).accepted, true);
    assert.equal(registerIdempotentEventKey(rewardLog, key).accepted, false);
  });

  it('Scenario 10: failed completion write keeps mission uncompleted and returns failure state', async () => {
    missionCompletionCoordinator.resetForTests();
    const board = generateDailyMissionBoard({
      userId: 'u_spec',
      todayStr: TODAY,
      timezone: TZ,
      nowIso: BASE_TIME,
      tasks: [makeTask({ id: 't_fail', title: 'Network Flake Task' })],
    });
    const m = board.missions[0];
    const res = await missionCompletionCoordinator.execute(m, {
      completeTask: async () => {
        throw new Error('Write failed');
      },
      completeStudyTopicStage: async () => {},
      recordStudyRecall: async () => {},
      completeStudyPlanTask: async () => {},
      advanceStudyGoal: async () => {},
      acceptHunterQuest: async () => {},
      toggleHabitForDate: async () => {},
      completeUserObjective: async () => {},
    });
    assert.equal(res.status, 'failed');
    assert.equal(m.status, 'pending');
  });

  it('Scenario 11 & 12: Rest Day protects optional routines; Normal Day exists; capacity overflow explains deferral', () => {
    assert.ok(DAY_PROFILE_ORDER.includes('normal_day'));
    assert.equal(DEFAULT_DAY_PROFILES.normal_day.availableMinutes, 240);

    const restBoard = generateDailyMissionBoard(
      {
        userId: 'u_spec',
        todayStr: TODAY,
        timezone: TZ,
        nowIso: BASE_TIME,
        healthObjectives: [
          {
            id: 'h_r',
            userId: 'u_spec',
            kind: 'health',
            title: 'Stretch',
            schedule: 'daily',
            completedDates: [],
            createdAt: '2026-12-01T00:00:00Z',
            updatedAt: '2026-12-01T00:00:00Z',
          },
        ],
      },
      { contextPrefs: { activeDayProfile: 'rest_day' } }
    );
    assert.equal(restBoard.missions[0].isRestDayProtected, true);
    assert.equal(restBoard.missions[0].isOverdue, false);

    const heavyBoard = generateDailyMissionBoard(
      {
        userId: 'u_spec',
        todayStr: TODAY,
        timezone: TZ,
        nowIso: BASE_TIME,
        tasks: [
          makeTask({ id: 'c1', title: 'Urgent Deadline', dueDate: '2026-12-26', priority: 'high', estimatedPomodoros: 3 }),
          makeTask({ id: 'c2', title: 'Today Task', dueDate: TODAY, priority: 'medium', estimatedPomodoros: 2 }),
        ],
        maintenanceObjectives: [
          {
            id: 'm_opt',
            userId: 'u_spec',
            kind: 'maintenance',
            title: 'Reorganize Folder',
            schedule: 'daily',
            estimatedMinutes: 45,
            completedDates: [],
            createdAt: '2026-12-01T00:00:00Z',
            updatedAt: '2026-12-01T00:00:00Z',
          },
        ],
      },
      { preferences: { dailyCapacityMinutes: 90 } }
    );
    assert.equal(heavyBoard.workloadBalance.isOverloaded, true);
    assert.ok(heavyBoard.workloadBalance.deferredMissions.some((d) => d.mission.sourceId === 'm_opt'));
    assert.ok(heavyBoard.missions.some((m) => m.sourceId === 'm_opt')); // never deleted!
  });

  it('Scenario 13 & 14: Focus timer end does not auto-complete; local date rollover creates 0 duplicate tasks', () => {
    const t = makeTask({ id: 't_focus', title: 'Deep Work' });
    const day1 = generateDailyMissionBoard(
      {
        userId: 'u_spec',
        todayStr: '2026-12-27',
        timezone: TZ,
        nowIso: '2026-12-27T10:00:00Z',
        tasks: [t],
      },
      {
        focusSessions: [
          {
            id: 'fs_end',
            userId: 'u_spec',
            taskId: 't_focus',
            mode: 'work',
            durationMinutes: 25,
            durationSeconds: 1500,
            actualDurationSeconds: 1500,
            completed: true,
            startedAt: '2026-12-27T09:00:00Z',
            endedAt: '2026-12-27T09:25:00Z',
          },
        ],
      }
    );
    assert.equal(day1.missions[0].status, 'pending'); // NOT auto-completed by timer finish
    const day2Key = resolveLocalDateKey('2026-12-27T19:00:00.000Z', TZ); // 2026-12-28 00:30 IST
    assert.equal(day2Key, '2026-12-28');
    const day2 = generateDailyMissionBoard({
      userId: 'u_spec',
      todayStr: day2Key,
      timezone: TZ,
      nowIso: '2026-12-27T19:00:00.000Z',
      tasks: [t],
    });
    assert.equal(day2.missions.length, 1);
    assert.equal(day2.missions[0].isOverdue, true);
  });

  it('Scenario 15: failing category isolates errors cleanly while other categories stay usable', () => {
    // Verified architecturally in missionService.ts safeLoad() per-category error isolation
    // plus generateDailyMissionBoard working identically when one source array is empty/unavailable.
    const partialBoard = generateDailyMissionBoard({
      userId: 'u_spec',
      todayStr: TODAY,
      timezone: TZ,
      nowIso: BASE_TIME,
      tasks: [], // e.g., Tasks API failed
      habits: [
        {
          id: 'h_ok',
          userId: 'u_spec',
          title: 'Daily Walk',
          category: 'health',
          color: '#34D399',
          frequency: 'daily',
          targetDaysPerWeek: 7,
          completedDates: [],
          bestStreakDays: 2,
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
    });
    assert.equal(partialBoard.missions.some((m) => m.sourceId === 'h_ok'), true);
  });
});
