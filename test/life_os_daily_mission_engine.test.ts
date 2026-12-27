import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  generateDailyMissionBoard,
  balanceDailyWorkload,
  resolveMissionDependencies,
  scheduleMissionsIntoTimeBlocks,
  buildMissedMissionRecoveryPlan,
  buildWeeklyPerformanceReport,
  collectLifeOSNotificationCandidates,
  filterMissions,
  type DailyMission,
} from '../src/features/lifeOS/dailyMissionEngine/index.ts';
import type { Habit, Task, TimeBlock } from '../src/types/index.ts';
import type { UserConfiguredObjective } from '../src/features/dailyMissionEngine/types/missionSource.types.ts';

function makeTask(p: Partial<Task> & { id: string; title: string }): Task {
  return {
    userId: 'u_life',
    description: '',
    priority: 'medium',
    status: 'todo',
    estimatedPomodoros: 2,
    completedPomodoros: 0,
    dueDate: '2026-12-27',
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    ...p,
  } as Task;
}

function makeBlock(p: Partial<TimeBlock> & { id: string; title: string; startMinute: number; endMinute: number }): TimeBlock {
  return {
    userId: 'u_life',
    date: '2026-12-27',
    category: 'Study',
    completed: false,
    createdAt: '2026-12-27T00:00:00.000Z',
    updatedAt: '2026-12-27T00:00:00.000Z',
    ...p,
  };
}

describe('FocusFlow Life OS — Intelligent Daily Mission Engine Suite', () => {
  const todayStr = '2026-12-27';
  const tz = 'Asia/Kolkata';

  it('1. Three primary sectors + P0-P7 ordering + priority boost never lets maintenance beat overdue/today deadlines', () => {
    const maint: UserConfiguredObjective = {
      id: 'm_desk',
      userId: 'u_life',
      kind: 'maintenance',
      title: 'Clean Desk',
      schedule: 'daily',
      estimatedMinutes: 20,
      completedDates: [],
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    };
    const board = generateDailyMissionBoard(
      {
        userId: 'u_life',
        todayStr,
        timezone: tz,
        nowIso: '2026-12-27T08:00:00.000Z',
        tasks: [
          makeTask({ id: 't_over', title: 'Overdue Assignment', dueDate: '2026-12-25', priority: 'high' }),
          makeTask({ id: 't_today', title: 'Due Today Task', dueDate: todayStr, priority: 'medium' }),
        ],
        maintenanceObjectives: [maint],
      },
      {
        preferences: {
          categoryPriorityBoost: {
            tasks: 0,
            study: 0,
            hunter: 0,
            habits: 0,
            health: 0,
            maintenance: -1, // even if user attempts to boost maintenance
          },
        },
      }
    );

    assert.equal(board.sectorProgress.length, 3);
    assert.deepEqual(
      board.sectorProgress.map((s) => s.sector),
      ['tasks', 'study', 'life_os']
    );
    assert.equal(board.missions[0].sourceId, 't_over');
    assert.equal(board.missions[0].priority, 'P0');
    assert.equal(board.missions[1].sourceId, 't_today');
    assert.equal(board.missions[1].priority, 'P1');
    const desk = board.missions.find((m) => m.sourceId === 'm_desk')!;
    assert.equal(desk.priority, 'P7');
    assert.equal(desk.sector, 'life_os');
  });

  it('2. Workload balancer preserves critical items and defers optional missions transparently without deleting them', () => {
    const baseBoard = generateDailyMissionBoard({
      userId: 'u_life',
      todayStr,
      timezone: tz,
      nowIso: '2026-12-27T08:00:00.000Z',
      tasks: [
        makeTask({ id: 't1', title: 'Overdue Critical', dueDate: '2026-12-25', priority: 'high', estimatedPomodoros: 2 }), // 50m
        makeTask({ id: 't2', title: 'General Task A', dueDate: null, priority: 'low', estimatedPomodoros: 4 }), // 100m
      ],
      maintenanceObjectives: [
        {
          id: 'm1',
          userId: 'u_life',
          kind: 'maintenance',
          title: 'Organize Files',
          schedule: 'daily',
          estimatedMinutes: 60,
          completedDates: [],
          createdAt: '2026-12-20T00:00:00.000Z',
          updatedAt: '2026-12-20T00:00:00.000Z',
        },
      ],
    });

    const balanced = balanceDailyWorkload({
      sortedMissions: baseBoard.missions,
      todayStr,
      capacityMinutes: 120,
      existingCalendarMinutes: 40, // 80m available
      dailyWorkloadLimit: 10,
    });

    assert.equal(balanced.availableFocusMinutes, 80);
    assert.equal(balanced.isOverloaded, true);
    assert.ok(balanced.committedMissions.some((m) => m.sourceId === 't1'));
    assert.ok(balanced.deferredMissions.some((d) => d.mission.sourceId === 'm1'));
    assert.ok(balanced.deferredMissions[0].reason.length > 0);
    // Original mission due date untouched
    assert.equal(baseBoard.missions.find((m) => m.sourceId === 't1')!.dueDate, '2026-12-25');
  });

  it('3. Dependency resolver enforces explicit Study OS prerequisites & custom deps without self-cycles', () => {
    const base: DailyMission[] = [
      {
        missionId: 'study_topic:top1:theory',
        sourceType: 'study_topic',
        sourceId: 'top1',
        sourceSubId: 'theory',
        userId: 'u_life',
        title: 'Trees Theory',
        description: '',
        category: 'study',
        priority: 'P2',
        priorityRank: 2,
        importanceScore: 15,
        status: 'pending',
        scheduledDate: todayStr,
        dueDate: todayStr,
        isOverdue: false,
        isDueToday: true,
        isImportant: true,
        estimatedMinutes: 30,
        progress: { current: 0, target: 3, percent: 0 },
        completionAction: { kind: 'complete_study_topic_stage', sourceId: 'top1', stage: 'theory', canQuickComplete: true, label: 'Complete Theory' },
        navigationTarget: { tab: 'study' },
        rewardReference: null,
        completedAt: null,
        createdAt: '',
        updatedAt: '',
      },
      {
        missionId: 'study_topic:top1:practice',
        sourceType: 'study_topic',
        sourceId: 'top1',
        sourceSubId: 'practice',
        userId: 'u_life',
        title: 'Trees Practice',
        description: '',
        category: 'study',
        priority: 'P2',
        priorityRank: 2,
        importanceScore: 15,
        status: 'pending',
        scheduledDate: todayStr,
        dueDate: todayStr,
        isOverdue: false,
        isDueToday: true,
        isImportant: true,
        estimatedMinutes: 30,
        progress: { current: 0, target: 3, percent: 0 },
        completionAction: { kind: 'complete_study_topic_stage', sourceId: 'top1', stage: 'practice', canQuickComplete: true, label: 'Complete Practice' },
        navigationTarget: { tab: 'study' },
        rewardReference: null,
        completedAt: null,
        createdAt: '',
        updatedAt: '',
      },
    ];

    const resolved = resolveMissionDependencies(base, {
      'study_topic:top1:theory': ['study_topic:top1:theory'], // self-cycle ignored
    });
    assert.equal(resolved[0].dependencyStatus, 'available');
    assert.equal(resolved[0].completionAction.canQuickComplete, true);
    assert.equal(resolved[1].dependencyStatus, 'locked');
    assert.equal(resolved[1].completionAction.canQuickComplete, false);
    assert.ok(resolved[1].blockedByIds?.includes('study_topic:top1:theory'));
  });

  it('4. Smart time-block scheduler avoids overlaps with existing TimeBlocks and queues unplaceable items', () => {
    const board = generateDailyMissionBoard({
      userId: 'u_life',
      todayStr,
      timezone: tz,
      nowIso: '2026-12-27T08:00:00.000Z',
      tasks: [
        makeTask({ id: 'a', title: 'Block A', estimatedPomodoros: 2 }), // 50m
        makeTask({ id: 'b', title: 'Block B', estimatedPomodoros: 2 }), // 50m
      ],
    });

    const plan = scheduleMissionsIntoTimeBlocks({
      missions: board.missions,
      existingBlocks: [
        makeBlock({ id: 'cal1', title: 'Lecture', startMinute: 9 * 60, endMinute: 10 * 60 }),
      ],
      dateStr: todayStr,
      preferredStartHour: 9,
      preferredEndHour: 11,
      breakMinutes: 10,
    });

    // Only 60m free (10:00–11:00) -> 1 mission fits at 10:00–10:50, 1 stays in unscheduledQueue
    assert.equal(plan.scheduledBlocks.length, 1);
    assert.equal(plan.scheduledBlocks[0].startMinute, 10 * 60);
    assert.equal(plan.scheduledBlocks[0].endMinute, 10 * 60 + 50);
    assert.equal(plan.unscheduledQueue.length, 1);
    assert.ok(plan.conflicts.length >= 1);
  });

  it('5. Missed-mission recovery honors recurring rules and tomorrow capacity without duplicating tasks', () => {
    const board = generateDailyMissionBoard({
      userId: 'u_life',
      todayStr,
      timezone: tz,
      nowIso: '2026-12-27T08:00:00.000Z',
      tasks: [
        makeTask({ id: 'ov_normal', title: 'Overdue One-off', dueDate: '2026-12-25', estimatedPomodoros: 1 }), // 25m
        makeTask({ id: 'ov_rec', title: 'Overdue Daily', dueDate: '2026-12-25', recurrence: 'daily' }),
      ],
    });

    const planRoomy = buildMissedMissionRecoveryPlan({
      missions: board.missions,
      todayStr,
      capacityMinutes: 120,
      tomorrowScheduledMinutes: 20,
    });
    assert.equal(planRoomy.find((r) => r.sourceId === 'ov_normal')!.suggestedAction, 'reschedule_tomorrow');
    assert.equal(planRoomy.find((r) => r.sourceId === 'ov_rec')!.suggestedAction, 'leave_overdue');

    const planBusy = buildMissedMissionRecoveryPlan({
      missions: board.missions,
      todayStr,
      capacityMinutes: 60,
      tomorrowScheduledMinutes: 55,
    });
    assert.equal(planBusy.find((r) => r.sourceId === 'ov_normal')!.suggestedAction, 'postpone_two_days');
  });

  it('6-7. Weekly Performance Report uses real data only + notifications honor consent & cap', () => {
    const habits: Habit[] = [
      {
        id: 'h1',
        userId: 'u_life',
        title: 'Read',
        category: 'Growth',
        color: '#10b981',
        frequency: 'daily',
        targetDaysPerWeek: 7,
        completedDates: ['2026-12-26', '2026-12-27'],
        bestStreakDays: 4,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-27T00:00:00.000Z',
      },
    ];
    const report = buildWeeklyPerformanceReport({
      userId: 'u_life',
      todayStr,
      timezone: tz,
      tasks: [
        makeTask({
          id: 'done_ontime',
          title: 'Done On Time',
          status: 'completed',
          dueDate: '2026-12-27',
          completedAt: '2026-12-26T10:00:00.000Z',
        }),
      ],
      habits,
      confirmedTotalXp: 1450,
      rankStageId: 'E_PLUS',
    });

    assert.equal(report.tasks.completedInWindow, 1);
    assert.equal(report.tasks.onTimeRate, 100);
    assert.equal(report.lifeOS.habitCheckInsInWindow, 2);
    assert.equal(report.lifeOS.bestStreakDays, 4);
    assert.equal(report.hunter.confirmedTotalXp, 1450);
    assert.equal(report.dailyTrend.length, 7);

    // Consent-gated notifications
    const board = generateDailyMissionBoard({
      userId: 'u_life',
      todayStr,
      timezone: tz,
      nowIso: '2026-12-27T08:00:00.000Z',
      tasks: [
        makeTask({ id: 'n1', title: 'Over 1', dueDate: '2026-12-25', priority: 'high' }),
        makeTask({ id: 'n2', title: 'Over 2', dueDate: '2026-12-25', priority: 'high' }),
        makeTask({ id: 'n3', title: 'Over 3', dueDate: '2026-12-25', priority: 'high' }),
        makeTask({ id: 'n4', title: 'Over 4', dueDate: '2026-12-25', priority: 'high' }),
      ],
    });
    assert.equal(
      collectLifeOSNotificationCandidates({
        uid: 'u_life',
        todayStr,
        missions: board.missions,
        notificationsEnabled: false,
      }).length,
      0
    );
    assert.equal(
      collectLifeOSNotificationCandidates({
        uid: 'u_life',
        todayStr,
        missions: board.missions,
        notificationsEnabled: true,
      }).length,
      3
    );

    // Today filter works accurately
    assert.equal(filterMissions(board.missions, { mode: 'overdue', todayStr }).length, 4);
  });
});
