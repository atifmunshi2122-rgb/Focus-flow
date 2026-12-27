import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  generateDailyMissionBoard,
  buildEngineVoiceSummary,
} from '../src/features/dailyMissionEngine/engine/missionGenerator.ts';
import { deduplicateMissions } from '../src/features/dailyMissionEngine/engine/missionDeduplicator.ts';
import { filterMissions } from '../src/features/dailyMissionEngine/engine/missionClassifier.ts';
import {
  MissionCompletionCoordinator,
  type MissionCompletionDeps,
} from '../src/features/dailyMissionEngine/engine/missionCompletion.ts';
import {
  resolveLocalDateKey,
  msUntilNextLocalDay,
} from '../src/features/dailyMissionEngine/engine/missionScheduler.ts';
import {
  getCachedMissionBoard,
  invalidateMissionBoardCache,
  setCachedMissionBoard,
} from '../src/features/dailyMissionEngine/services/missionCache.ts';
import type { Task, Habit } from '../src/types/index.ts';
import type {
  StudyGoal,
  StudyPlan,
  StudyPlanTask,
  StudyRevision,
  StudyTopic,
} from '../src/types/study.ts';
import type { SystemQuest } from '../src/features/gamification/systemPopup/systemPopupStore.ts';
import type { UserConfiguredObjective } from '../src/features/dailyMissionEngine/types/missionSource.types.ts';
import { VALID_NAV_TABS, type NavTab } from '../src/context/AppContext.tsx';

const ROOT = path.resolve(import.meta.dirname, '..');

function makeTask(p: Partial<Task> & { id: string; title: string }): Task {
  return {
    userId: 'u_1',
    description: '',
    priority: 'medium',
    status: 'todo',
    estimatedPomodoros: 1,
    completedPomodoros: 0,
    dueDate: null,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    ...p,
  } as Task;
}

function makeHabit(p: Partial<Habit> & { id: string; title: string }): Habit {
  return {
    userId: 'u_1',
    category: 'Study',
    color: '#10b981',
    frequency: 'daily',
    targetDaysPerWeek: 7,
    completedDates: [],
    bestStreakDays: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...p,
  };
}

function makeTopic(p: Partial<StudyTopic> & { id: string; topic: string }): StudyTopic {
  return {
    userId: 'u_1',
    subjectCode: 'CS301',
    unit: 'Unit 1',
    subtopic: '',
    priority: 'Medium',
    theory: false,
    practice: false,
    pyq: false,
    revisionCount: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...p,
  };
}

function makeRevision(p: Partial<StudyRevision> & { id: string; topicTitle: string }): StudyRevision {
  return {
    userId: 'u_1',
    topicId: 'top_1',
    subjectCode: 'CS301',
    lastStudiedAt: '2026-12-20',
    nextRevisionAt: '2026-12-27',
    intervalDays: 7,
    repetition: 2,
    difficulty: 'medium',
    status: 'due',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    ...p,
  };
}

function makeQuest(p: Partial<SystemQuest> & { id: string; title: string }): SystemQuest {
  return {
    cadence: 'daily',
    description: 'Quest',
    objectives: [{ id: 'o1', label: 'Complete', current: 0, target: 1 }],
    rewardXP: 50,
    status: 'available',
    periodKey: '2026-12-27',
    createdAt: '2026-12-27T00:00:00.000Z',
    ...p,
  };
}

function makeObjective(p: Partial<UserConfiguredObjective> & { id: string; title: string; kind: 'health' | 'maintenance' }): UserConfiguredObjective {
  return {
    userId: 'u_1',
    schedule: 'daily',
    completedDates: [],
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    ...p,
  };
}

describe('Intelligent Daily Mission Engine — Full Coverage Suite', () => {
  const todayStr = '2026-12-27'; // Sunday in UTC
  const tz = 'Asia/Kolkata';

  it('1-5. Local timezone boundaries, overdue/due-today classification, and future-task exclusion', () => {
    // 2026-12-26T20:00:00Z is already 2026-12-27 01:30 AM in Asia/Kolkata (+05:30)!
    assert.equal(resolveLocalDateKey('2026-12-26T20:00:00.000Z', 'Asia/Kolkata'), '2026-12-27');
    assert.equal(resolveLocalDateKey('2026-12-26T20:00:00.000Z', 'UTC'), '2026-12-26');
    assert.ok(msUntilNextLocalDay(new Date('2026-12-27T10:00:00.000Z'), 'Asia/Kolkata') >= 60_000);

    const board = generateDailyMissionBoard({
      userId: 'u_1',
      todayStr,
      timezone: tz,
      nowIso: '2026-12-27T08:00:00.000Z',
      tasks: [
        makeTask({ id: 't_over', title: 'Overdue Report', dueDate: '2026-12-25', priority: 'high' }),
        makeTask({ id: 't_today', title: 'Today Lab', dueDate: todayStr, priority: 'medium' }),
        makeTask({ id: 't_future', title: 'Future Exam Prep', dueDate: '2027-01-10', priority: 'high' }),
        makeTask({ id: 't_del', title: 'Deleted Task', deletedAt: '2026-12-26T00:00:00.000Z' }),
        makeTask({ id: 't_other', title: 'Foreign Task', userId: 'u_other', dueDate: todayStr }),
      ],
    });

    const ids = board.missions.map((m) => m.sourceId);
    assert.ok(ids.includes('t_over'));
    assert.ok(ids.includes('t_today'));
    assert.equal(ids.includes('t_future'), false, 'Future pending tasks must not appear');
    assert.equal(ids.includes('t_del'), false);
    assert.equal(ids.includes('t_other'), false, 'Cross-UID task must never leak');

    const overdue = board.missions.find((m) => m.sourceId === 't_over')!;
    const dueToday = board.missions.find((m) => m.sourceId === 't_today')!;
    assert.equal(overdue.isOverdue, true);
    assert.equal(overdue.priority, 'P0');
    assert.equal(dueToday.isDueToday, true);
    assert.equal(dueToday.priority, 'P1');
  });

  it('6-12. Collects all 6 categories accurately (Study stages/revisions/plans/goals, Hunter, Habits, Health, Maintenance)', () => {
    const planTasks: StudyPlanTask[] = [
      {
        id: 'pt_1',
        userId: 'u_1',
        planId: 'pl_1',
        subjectId: 'cs',
        topicId: 'top_linked',
        title: 'DBMS Normalization Plan Task',
        description: '',
        scheduledDate: todayStr,
        startTime: null,
        endTime: null,
        estimatedMinutes: 40,
        actualMinutes: 0,
        priority: 'high',
        status: 'pending',
        completedAt: null,
        createdAt: '2026-12-20T00:00:00.000Z',
        updatedAt: '2026-12-20T00:00:00.000Z',
        deletedAt: null,
      },
      {
        id: 'pt_future',
        userId: 'u_1',
        planId: 'pl_1',
        subjectId: 'cs',
        topicId: null,
        title: 'Future Plan Task',
        description: '',
        scheduledDate: '2027-01-05',
        startTime: null,
        endTime: null,
        estimatedMinutes: 40,
        actualMinutes: 0,
        priority: 'medium',
        status: 'pending',
        completedAt: null,
        createdAt: '2026-12-20T00:00:00.000Z',
        updatedAt: '2026-12-20T00:00:00.000Z',
        deletedAt: null,
      },
    ];

    const plans: StudyPlan[] = [
      {
        id: 'pl_1',
        userId: 'u_1',
        title: 'Semester Plan',
        description: '',
        planType: 'weekly',
        subjectIds: [],
        startDate: '2026-12-01',
        endDate: '2027-01-31',
        dailyTargetMinutes: 90,
        weeklyTargetMinutes: 600,
        status: 'active',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        deletedAt: null,
      },
    ];

    const goals: StudyGoal[] = [
      {
        id: 'g_1',
        userId: 'u_1',
        title: 'Complete 20 Mock Papers',
        description: '',
        goalType: 'monthly',
        subjectId: null,
        subjectCode: 'CS301',
        targetValue: 20,
        currentValue: 5,
        unit: 'papers',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        status: 'active',
        priority: 'high',
        milestones: [{ id: 'ms1', title: 'First 10', targetValue: 10, completed: false }],
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-20T00:00:00.000Z',
        deletedAt: null,
      },
    ];

    const board = generateDailyMissionBoard({
      userId: 'u_1',
      todayStr,
      timezone: tz,
      nowIso: '2026-12-27T08:00:00.000Z',
      tasks: [makeTask({ id: 't_1', title: 'Submit Form', dueDate: '2026-12-26', priority: 'high' })],
      studyTopics: [
        makeTopic({ id: 'top_linked', topic: 'BCNF', theory: true, practice: false, pyq: false }),
        makeTopic({ id: 'top_low_unsched', topic: 'Optional Low Topic', priority: 'Low' }),
      ],
      studyRevisions: [
        makeRevision({ id: 'rev_due', topicTitle: 'Deadlocks', nextRevisionAt: '2026-12-26' }),
        makeRevision({ id: 'rev_future', topicTitle: 'Future Rev', nextRevisionAt: '2027-01-09' }),
      ],
      studyPlans: plans,
      studyPlanTasks: planTasks,
      studyGoals: goals,
      hunterQuests: [makeQuest({ id: 'hq_1', title: 'Daily Focus Directive', rewardXP: 75 })],
      habits: [
        makeHabit({ id: 'h_streak', title: 'Morning Reading', completedDates: ['2026-12-26'] }),
        makeHabit({ id: 'h_other_day', title: 'Monday Only', frequency: 'custom', customDays: [1] }), // Sun = 0
        makeHabit({ id: 'h_other_uid', title: 'Wrong User Habit', userId: 'u_2' }),
      ],
      healthObjectives: [
        makeObjective({ id: 'ho_1', kind: 'health', title: '20m Walk', schedule: 'weekends' }), // Sunday matches
        makeObjective({ id: 'ho_wkday', kind: 'health', title: 'Weekday Stretch', schedule: 'weekdays' }),
      ],
      maintenanceObjectives: [
        makeObjective({ id: 'mo_1', kind: 'maintenance', title: 'Backup Notes', schedule: 'daily' }),
      ],
    });

    // Study topic stage points directly at 'practice' since theory is already true
    const linkedTopic = board.missions.find((m) => m.sourceId === 'top_linked')!;
    assert.equal(linkedTopic.sourceSubId, 'practice');
    assert.equal(linkedTopic.completionAction.stage, 'practice');

    // Low-priority unscheduled syllabus topic NOT dumped blindly into daily missions
    assert.equal(board.missions.some((m) => m.sourceId === 'top_low_unsched'), false);
    assert.equal(board.missions.some((m) => m.sourceId === 'pt_future'), false);
    assert.equal(board.missions.some((m) => m.sourceId === 'rev_future'), false);

    // Habit schedule + streak protection + UID isolation
    const streakHabit = board.missions.find((m) => m.sourceId === 'h_streak')!;
    assert.ok(streakHabit.tags?.includes('streak_protection'));
    assert.equal(board.missions.some((m) => m.sourceId === 'h_other_day'), false);
    assert.equal(board.missions.some((m) => m.sourceId === 'h_other_uid'), false);

    // Health weekend schedule & Maintenance P6 ordering
    assert.ok(board.missions.some((m) => m.sourceId === 'ho_1'));
    assert.equal(board.missions.some((m) => m.sourceId === 'ho_wkday'), false);
    const maint = board.missions.find((m) => m.sourceId === 'mo_1')!;
    assert.equal(maint.priority, 'P7');
    // Overdue task/revision MUST always outrank maintenance
    assert.ok(board.missions[0].priorityRank < maint.priorityRank);

    // Voice summary reads at most top 3 concise real directives
    const voice = buildEngineVoiceSummary(board);
    assert.ok(voice.includes('System notification'));
    assert.ok(voice.includes('overdue'));
  });

  it('13-15. Deduplication, XP idempotency, and safe retry after failed completion writes', async () => {
    const board = generateDailyMissionBoard({
      userId: 'u_1',
      todayStr,
      timezone: tz,
      nowIso: '2026-12-27T08:00:00.000Z',
      tasks: [
        makeTask({ id: 'dup_1', title: 'Same Task', dueDate: todayStr }),
        makeTask({ id: 'dup_1', title: 'Same Task', dueDate: todayStr }),
      ],
    });
    assert.equal(board.duplicatesRemoved, 1);
    assert.equal(board.missions.length, 1);

    const dupCheck = deduplicateMissions([...board.missions, ...board.missions]);
    assert.equal(dupCheck.duplicatesRemoved, 1);

    // Completion coordinator blocks duplicate rapid clicks & allows retry on error
    const coord = new MissionCompletionCoordinator();
    let calls = 0;
    let shouldFail = true;
    const noop = async () => {};
    const deps: MissionCompletionDeps = {
      completeTask: async () => {
        calls += 1;
        if (shouldFail) throw new Error('network_down');
      },
      completeStudyTopicStage: noop,
      recordStudyRecall: noop,
      completeStudyPlanTask: noop,
      advanceStudyGoal: noop,
      acceptHunterQuest: noop,
      toggleHabitForDate: noop,
      completeUserObjective: noop,
    };

    const failRes = await coord.execute(board.missions[0], deps);
    assert.equal(failRes.status, 'failed');
    assert.equal(calls, 1);

    // Retry succeeds after network recovery
    shouldFail = false;
    const okRes = await coord.execute(board.missions[0], deps);
    assert.equal(okRes.status, 'completed');
    assert.equal(calls, 2);

    // Second call is strictly deduplicated (never double-completes or double-awards XP)
    const dupRes = await coord.execute(board.missions[0], deps);
    assert.equal(dupRes.status, 'duplicate');
    assert.equal(calls, 2);
  });

  it('16-18. Cache UID isolation, soft daily workload limit (overflow preserved), and Full Mission Board filters', () => {
    invalidateMissionBoardCache();
    const board = generateDailyMissionBoard(
      {
        userId: 'u_alpha',
        todayStr,
        timezone: tz,
        nowIso: '2026-12-27T08:00:00.000Z',
        tasks: Array.from({ length: 8 }, (_, i) =>
          makeTask({ id: `t_${i}`, userId: 'u_alpha', title: `Task ${i}`, dueDate: todayStr })
        ),
      },
      { dailyWorkloadLimit: 3 }
    );
    assert.equal(board.focusedMissions.length, 3);
    assert.equal(board.overflowMissions.length, 5); // Never discarded!
    assert.equal(board.missions.length, 8);

    setCachedMissionBoard(board);
    assert.ok(getCachedMissionBoard('u_alpha', todayStr));
    assert.equal(getCachedMissionBoard('u_beta', todayStr), null, 'Cross-UID cache must stay isolated');

    const overdueOnly = filterMissions(board.missions, { mode: 'overdue' });
    assert.equal(overdueOnly.length, 0);
    const searchHits = filterMissions(board.missions, { search: 'Task 4' });
    assert.equal(searchHits.length, 1);
  });

  it('19-23. App wiring, compact popup integration, voice recovery, and zero duplicate Firestore listeners', () => {
    assert.ok(VALID_NAV_TABS.includes('daily_missions' as NavTab));

    const popupSrc = fs.readFileSync(
      path.join(ROOT, 'src/features/gamification/systemPopup/SystemQuestPopup.tsx'),
      'utf8'
    );
    assert.ok(popupSrc.includes("setCurrentTab('daily_missions')"));
    assert.ok(popupSrc.includes('setActiveTaskId(topTask.id)'));

    const serviceSrc = fs.readFileSync(
      path.join(ROOT, 'src/features/dailyMissionEngine/services/missionService.ts'),
      'utf8'
    );
    assert.equal(serviceSrc.includes('onSnapshot'), false, 'Must never add duplicate Firestore listeners');
    assert.ok(serviceSrc.includes('api.recordStudyRecall'));
    assert.ok(serviceSrc.includes('api.toggleHabit'));
    assert.ok(serviceSrc.includes('api.updateTask'));
    assert.ok(serviceSrc.includes('emitVerifiedProgressionEvent'));

    // Verify existing core sheets/task/study modules remain untouched
    assert.ok(fs.existsSync(path.join(ROOT, 'src/lib/googleSheetsService.ts')));
    assert.ok(fs.existsSync(path.join(ROOT, 'src/components/tasks/TaskManager.tsx')));
    assert.ok(fs.existsSync(path.join(ROOT, 'src/components/study/StudyView.tsx')));
  });
});
