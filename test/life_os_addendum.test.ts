import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  appendAuditEntryBounded,
  applyMissionUserOverrides,
  buildDailyLifecycleSnapshot,
  buildMissionTemplateRecord,
  buildSmartCarryForwardPlan,
  clearFailedCompletion,
  createMissionAuditEntry,
  generateDailyMissionBoard,
  loadFailedCompletions,
  loadMissionAuditLog,
  loadMissionTemplates,
  loadMissionUserOverrides,
  loadStaleBoardSnapshot,
  missionCompletionCoordinator,
  normalizeGoogleCalendarEventsForDate,
  recordFailedCompletion,
  recordMissionAuditEvent,
  resolveDailyCyclePhase,
  saveMissionTemplates,
  saveMissionUserOverride,
  saveStaleBoardSnapshot,
  STARTER_MISSION_TEMPLATES,
  validateMissionTemplateInput,
} from '../src/features/dailyMissionEngine/index.ts';
import { adaptHealthObjectivesToMissions } from '../src/features/dailyMissionEngine/adapters/healthAdapter.ts';
import { adaptMaintenanceObjectivesToMissions } from '../src/features/dailyMissionEngine/adapters/maintenanceAdapter.ts';
import type { Task, TimeBlock, FocusSession, Habit } from '../src/types/index.ts';
import type { GoogleCalendarEntry } from '../src/types/calendar.ts';
import type { UserConfiguredObjective } from '../src/features/dailyMissionEngine/types/missionSource.types.ts';

function makeLocalStorageMock() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
}

function makeTask(overrides: Partial<Task> & { id: string; title: string }): Task {
  return {
    userId: 'u_alpha',
    description: '',
    status: 'todo',
    priority: 'medium',
    dueDate: '2026-12-27',
    completedAt: null,
    estimatedPomodoros: 1,
    completedPomodoros: 0,
    createdAt: '2026-12-20T08:00:00.000Z',
    updatedAt: '2026-12-20T08:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
}

describe('FocusFlow Life OS — Final Advanced Addendum Acceptance Suite', () => {
  it('1. Daily Lifecycle Engine: morning, midday & evening phases respect local timezone and real FocusSessions', () => {
    // 2026-12-27T04:00:00Z = 09:30 IST (morning), 08:30Z = 14:00 IST (midday), 14:30Z = 20:00 IST (evening)
    assert.equal(resolveDailyCyclePhase(new Date('2026-12-27T04:00:00Z'), 'Asia/Kolkata').phase, 'morning');
    assert.equal(resolveDailyCyclePhase(new Date('2026-12-27T08:30:00Z'), 'Asia/Kolkata').phase, 'midday');
    assert.equal(resolveDailyCyclePhase(new Date('2026-12-27T14:30:00Z'), 'Asia/Kolkata').phase, 'evening');

    const healthObj: UserConfiguredObjective = {
      id: 'h_walk',
      userId: 'u_alpha',
      kind: 'health',
      title: 'Evening Walk',
      schedule: 'daily',
      estimatedMinutes: 30,
      targetProgress: 30,
      progressUnit: 'min',
      progressByDate: { '2026-12-27': 15 },
      completedDates: [],
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-27T00:00:00Z',
    };

    const sessions: FocusSession[] = [
      {
        id: 'fs_1',
        userId: 'u_alpha',
        taskId: 't_1',
        mode: 'work',
        durationMinutes: 45,
        durationSeconds: 2700,
        actualDurationSeconds: 2700,
        completed: true,
        startedAt: '2026-12-27T05:00:00.000Z',
        endedAt: '2026-12-27T05:45:00.000Z',
      },
      {
        id: 'fs_break',
        userId: 'u_alpha',
        taskId: null,
        mode: 'short_break',
        durationMinutes: 10,
        durationSeconds: 600,
        completed: true,
        startedAt: '2026-12-27T05:45:00.000Z',
        endedAt: '2026-12-27T05:55:00.000Z',
      },
    ];

    const board = generateDailyMissionBoard(
      {
        userId: 'u_alpha',
        todayStr: '2026-12-27',
        timezone: 'Asia/Kolkata',
        nowIso: '2026-12-27T14:30:00.000Z',
        tasks: [
          makeTask({ id: 't_overdue', title: 'Lab Report', dueDate: '2026-12-25', priority: 'high' }),
          makeTask({ id: 't_done', title: 'Done Reading', status: 'completed', completedAt: '2026-12-27T06:00:00.000Z' }),
        ],
        healthObjectives: [healthObj],
      },
      {
        focusSessions: sessions,
        previousMorningOverdueIds: [],
        preferences: { dailyCapacityMinutes: 180, notificationsEnabled: false },
      }
    );

    assert.equal(board.lifecycle.currentPhase, 'evening');
    assert.equal(board.lifecycle.morning.totalEligible, 3);
    assert.equal(board.lifecycle.morning.notificationsAllowed, false);
    assert.equal(board.lifecycle.midday.completedCount, 1);
    assert.equal(board.lifecycle.midday.partiallyCompletedCount, 1);
    assert.equal(board.lifecycle.midday.newlyOverdueCount, 1);
    assert.equal(board.lifecycle.midday.originalDeadlinesPreserved, true);
    assert.equal(board.lifecycle.evening.actualFocusMinutes, 45);
    assert.equal(board.lifecycle.evening.focusSessionsCount, 1);
    assert.equal(board.lifecycle.evening.incompleteCount, 2);

    // Ensure original deadline was never silently modified
    assert.equal(
      board.missions.find((m) => m.sourceId === 't_overdue')?.dueDate,
      '2026-12-25'
    );
  });

  it('2. Calendar interoperability: read-only events block slots, dedupe managed blocks & remain distinct from tasks', () => {
    const existingBlocks: TimeBlock[] = [
      {
        id: 'tb_1',
        userId: 'u_alpha',
        title: 'Algorithms Block',
        date: '2026-12-27',
        startMinute: 9 * 60,
        endMinute: 10 * 60,
        taskId: 't_alg',
        revisionId: null,
        category: 'study',
        completed: false,
        notes: '',
        deletedAt: null,
        createdAt: '',
        updatedAt: '',
      },
    ];

    const gcalEvents: GoogleCalendarEntry[] = [
      {
        id: 'ev_ext',
        summary: 'Doctor Appointment',
        start: { dateTime: '2026-12-27T02:30:00.000Z' }, // 08:00 IST
        end: { dateTime: '2026-12-27T03:30:00.000Z' },   // 09:00 IST
        managePolicy: 'external_readonly',
        sourceType: 'external',
      },
      {
        id: 'ev_dup_managed',
        summary: 'Algorithms Block',
        start: { dateTime: '2026-12-27T03:30:00.000Z' },
        end: { dateTime: '2026-12-27T04:30:00.000Z' },
        managePolicy: 'focusflow_managed',
        sourceType: 'timeblock',
        sourceId: 'tb_1',
      },
      {
        id: 'ev_cancelled',
        summary: 'Cancelled Meeting',
        status: 'cancelled',
        start: { dateTime: '2026-12-27T05:00:00.000Z' },
        end: { dateTime: '2026-12-27T06:00:00.000Z' },
        managePolicy: 'external_readonly',
      },
    ];

    const normalized = normalizeGoogleCalendarEventsForDate({
      events: gcalEvents,
      existingTimeBlocks: existingBlocks,
      dateStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
    });

    assert.equal(normalized.length, 1);
    assert.equal(normalized[0].id, 'gcal:ev_ext');
    assert.equal(normalized[0].startMinute, 8 * 60);
    assert.equal(normalized[0].endMinute, 9 * 60);

    const board = generateDailyMissionBoard(
      {
        userId: 'u_alpha',
        todayStr: '2026-12-27',
        timezone: 'Asia/Kolkata',
        nowIso: '2026-12-27T02:00:00.000Z',
        tasks: [makeTask({ id: 't_plan', title: 'Write Essay', estimatedPomodoros: 2 })],
      },
      {
        existingTimeBlocks: existingBlocks,
        googleCalendarEvents: gcalEvents,
        googleCalendarConnected: true,
        preferences: { preferredStudyStartHour: 8, preferredStudyEndHour: 14, breakMinutes: 10 },
      }
    );

    assert.equal(board.calendarStatus.readOnly, true);
    assert.equal(board.calendarStatus.eventsCount, 1);
    // Task must NOT overlap 08:00-09:00 calendar or 09:00-10:00 TimeBlock
    const slot = board.schedulePlan.scheduledBlocks.find((s) => s.title === 'Write Essay');
    assert.ok(slot);
    assert.ok(slot.startMinute >= 10 * 60);
    // External calendar event must never turn into a task mission
    assert.equal(board.missions.some((m) => m.title.includes('Doctor Appointment')), false);
  });

  it('3. Partial completion tracking preserves progress without falsely marking complete', () => {
    const workout: UserConfiguredObjective = {
      id: 'h_workout',
      userId: 'u_alpha',
      kind: 'health',
      title: 'Workout',
      schedule: 'daily',
      targetProgress: 30,
      progressUnit: 'min',
      progressByDate: { '2026-12-27': 15 },
      completedDates: [],
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-27T00:00:00Z',
    };
    const [m] = adaptHealthObjectivesToMissions({
      objectives: [workout],
      userId: 'u_alpha',
      todayStr: '2026-12-27',
    });
    assert.equal(m.status, 'in_progress');
    assert.equal(m.isPartiallyCompleted, true);
    assert.equal(m.progress.current, 15);
    assert.equal(m.progress.target, 30);
    assert.equal(m.progress.percent, 50);
    assert.equal(m.progress.unit, 'min');

    const maint: UserConfiguredObjective = {
      id: 'm_read',
      userId: 'u_alpha',
      kind: 'maintenance',
      title: 'Clear Inbox',
      schedule: 'daily',
      targetProgress: 20,
      progressUnit: 'emails',
      progressByDate: { '2026-12-27': 12 },
      completedDates: [],
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-27T00:00:00Z',
    };
    const [mm] = adaptMaintenanceObjectivesToMissions({
      objectives: [maint],
      userId: 'u_alpha',
      todayStr: '2026-12-27',
    });
    assert.equal(mm.status, 'in_progress');
    assert.equal(mm.progress.percent, 60);
  });

  it('4. User Control Center overrides pin, priority, duration, skip & hide without mutating source', () => {
    const taskA = makeTask({ id: 't_a', title: 'Alpha Task', priority: 'low', dueDate: '2026-12-27' });
    const taskB = makeTask({ id: 't_b', title: 'Beta Overdue', priority: 'high', dueDate: '2026-12-25' });
    const taskC = makeTask({ id: 't_c', title: 'Gamma Hidden', priority: 'medium', dueDate: '2026-12-27' });

    const base = generateDailyMissionBoard({
      userId: 'u_alpha',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      nowIso: '2026-12-27T09:00:00Z',
      tasks: [taskA, taskB, taskC],
    });

    const mA = base.missions.find((m) => m.sourceId === 't_a')!;
    const mC = base.missions.find((m) => m.sourceId === 't_c')!;

    const { activeMissions, suppressedMissions } = applyMissionUserOverrides({
      missions: base.missions,
      todayStr: '2026-12-27',
      overrides: {
        [mA.missionId]: {
          missionId: mA.missionId,
          pinned: true,
          displayPriority: 'P0',
          estimatedMinutesOverride: 55,
          updatedAt: '2026-12-27T09:05:00Z',
        },
        [mC.missionId]: {
          missionId: mC.missionId,
          hiddenDate: '2026-12-27',
          updatedAt: '2026-12-27T09:05:00Z',
        },
      },
    });

    assert.equal(activeMissions[0].sourceId, 't_a');
    assert.equal(activeMissions[0].isPinned, true);
    assert.equal(activeMissions[0].priority, 'P0');
    assert.equal(activeMissions[0].estimatedMinutes, 55);
    assert.equal(suppressedMissions.length, 1);
    assert.equal(suppressedMissions[0].sourceId, 't_c');

    // Original source records untouched
    assert.equal(taskA.priority, 'low');
    assert.equal(taskA.estimatedPomodoros, 1);
    assert.equal(taskC.deletedAt, null);
  });

  it('5. Reusable mission templates validate cleanly and never create duplicate tasks', () => {
    assert.ok(STARTER_MISSION_TEMPLATES.length >= 6);
    assert.equal(validateMissionTemplateInput({ title: '  ', schedule: 'daily' }).ok, false);
    assert.equal(validateMissionTemplateInput({ title: 'Study', estimatedMinutes: 999, schedule: 'daily' }).ok, false);

    const tpl = buildMissionTemplateRecord('u_alpha', STARTER_MISSION_TEMPLATES[0], '2026-12-27T08:00:00Z');
    assert.equal(tpl.userId, 'u_alpha');
    assert.ok(tpl.id.startsWith('tpl_'));
    assert.ok(tpl.objectiveStructure.length >= 2);
  });

  it('6. Smart Carry-Forward keeps original sourceIds & deadlines, honors recurrence & capacity, 0 auto-completions', () => {
    const habit: Habit = {
      id: 'hb_1',
      userId: 'u_alpha',
      title: 'Read 10 Pages',
      category: 'learning',
      color: '#F59E0B',
      frequency: 'daily',
      targetDaysPerWeek: 7,
      completedDates: [],
      bestStreakDays: 10,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
      deletedAt: null,
    };

    const board = generateDailyMissionBoard({
      userId: 'u_alpha',
      todayStr: '2026-12-27',
      timezone: 'Asia/Kolkata',
      nowIso: '2026-12-27T15:00:00Z',
      tasks: [
        makeTask({ id: 't_1', title: 'Big Task 1', dueDate: '2026-12-26', estimatedPomodoros: 4 }),
        makeTask({ id: 't_2', title: 'Big Task 2', dueDate: '2026-12-27', estimatedPomodoros: 4 }),
      ],
      habits: [habit],
    });

    const plan = buildSmartCarryForwardPlan({
      missions: board.missions,
      fromDate: '2026-12-27',
      tomorrowCapacityMinutes: 120,
      tomorrowExistingMinutes: 20,
    });

    assert.equal(plan.autoCompletedCount, 0);
    assert.equal(plan.duplicateTasksCreated, 0);
    const habitItem = plan.items.find((i) => i.sourceType === 'habit');
    assert.equal(habitItem?.suggestedAction, 'keep_overdue_recurring');
    const t1 = plan.items.find((i) => i.sourceId === 't_1');
    const t2 = plan.items.find((i) => i.sourceId === 't_2');
    assert.equal(t1?.originalDueDate, '2026-12-26');
    assert.equal(t1?.suggestedAction, 'reschedule_tomorrow');
    assert.equal(t2?.suggestedAction, 'defer_to_open_day');
  });

  it('7. Mission history audit trail deduplicates noisy generation logs & enforces bounded size', () => {
    const g1 = createMissionAuditEntry({
      userId: 'u_alpha',
      eventType: 'mission_generated',
      dateStr: '2026-12-27',
      note: 'Generated 5 mission(s)',
    });
    const g2 = createMissionAuditEntry({
      userId: 'u_alpha',
      eventType: 'mission_generated',
      dateStr: '2026-12-27',
      note: 'Generated 5 mission(s)',
    });
    let log = appendAuditEntryBounded([], g1, 12);
    log = appendAuditEntryBounded(log, g2, 12);
    assert.equal(log.length, 1);

    for (let i = 0; i < 20; i++) {
      log = appendAuditEntryBounded(
        log,
        createMissionAuditEntry({
          userId: 'u_alpha',
          eventType: 'mission_completed',
          dateStr: '2026-12-27',
          note: `Done ${i}`,
        }),
        12
      );
    }
    assert.equal(log.length, 12);
  });

  it('8. UID isolation across overrides, templates, audit log, stale offline snapshot & failed action retries', async () => {
    const origWindow = (globalThis as { window?: unknown }).window;
    const ls = makeLocalStorageMock();
    (globalThis as { window?: unknown }).window = { localStorage: ls };

    try {
      saveMissionUserOverride('u_alpha', 'task:1:x', { pinned: true });
      saveMissionTemplates('u_alpha', [
        buildMissionTemplateRecord('u_alpha', STARTER_MISSION_TEMPLATES[0]),
      ]);
      recordMissionAuditEvent({
        userId: 'u_alpha',
        eventType: 'mission_started',
        dateStr: '2026-12-27',
        note: 'Started private task',
      });
      recordFailedCompletion('u_alpha', {
        missionId: 'task:1:x',
        sourceType: 'task',
        sourceId: '1',
        title: 'Private',
        category: 'tasks',
        error: 'Network timeout',
        failedAt: '2026-12-27T10:00:00Z',
      });
      const alphaBoard = generateDailyMissionBoard({
        userId: 'u_alpha',
        todayStr: '2026-12-27',
        timezone: 'Asia/Kolkata',
        nowIso: '2026-12-27T10:00:00Z',
        tasks: [makeTask({ id: '1', title: 'Alpha Only' })],
      });
      saveStaleBoardSnapshot('u_alpha', '2026-12-27', alphaBoard);

      // Zero leakage to u_beta
      assert.deepEqual(loadMissionUserOverrides('u_beta'), {});
      assert.equal(loadMissionTemplates('u_beta').length, 0);
      assert.equal(loadMissionAuditLog('u_beta').length, 0);
      assert.equal(loadFailedCompletions('u_beta').length, 0);
      assert.equal(loadStaleBoardSnapshot('u_beta', '2026-12-27'), null);

      // u_alpha retains its own data and clears failed completion on retry success
      assert.equal(loadMissionUserOverrides('u_alpha')['task:1:x'].pinned, true);
      assert.equal(loadFailedCompletions('u_alpha').length, 1);
      clearFailedCompletion('u_alpha', 'task:1:x');
      assert.equal(loadFailedCompletions('u_alpha').length, 0);

      // Coordinator prevents duplicate XP/writes across concurrent clicks & allows retry after failure
      missionCompletionCoordinator.resetForTests();
      const target = alphaBoard.missions[0];
      let calls = 0;
      const failOnceDeps = {
        completeTask: async () => {
          calls += 1;
          if (calls === 1) throw new Error('Offline');
        },
        completeStudyTopicStage: async () => {},
        recordStudyRecall: async () => {},
        completeStudyPlanTask: async () => {},
        advanceStudyGoal: async () => {},
        acceptHunterQuest: async () => {},
        toggleHabitForDate: async () => {},
        completeUserObjective: async () => {},
      };
      const first = await missionCompletionCoordinator.execute(target, failOnceDeps);
      assert.equal(first.status, 'failed');
      const retry = await missionCompletionCoordinator.execute(target, failOnceDeps);
      assert.equal(retry.status, 'completed');
      const dup = await missionCompletionCoordinator.execute(target, failOnceDeps);
      assert.equal(dup.status, 'duplicate');
      assert.equal(calls, 2);
    } finally {
      (globalThis as { window?: unknown }).window = origWindow;
    }
  });

  it('9. Security, read-only Calendar & accessibility hygiene across addendum files', () => {
    const root = process.cwd();
    const serviceSrc = fs.readFileSync(
      path.join(root, 'src/features/dailyMissionEngine/services/missionService.ts'),
      'utf8'
    );
    const interopSrc = fs.readFileSync(
      path.join(root, 'src/features/dailyMissionEngine/engine/calendarInterop.ts'),
      'utf8'
    );
    const detailsSrc = fs.readFileSync(
      path.join(root, 'src/features/dailyMissionEngine/components/MissionDetails.tsx'),
      'utf8'
    );
    const boardSrc = fs.readFileSync(
      path.join(root, 'src/features/dailyMissionEngine/components/DailyMissionBoard.tsx'),
      'utf8'
    );

    // Strictly read-only Google Calendar usage (never syncTasks / disconnect / connect)
    assert.equal(serviceSrc.includes('googleCalendarClient.syncTasks'), false);
    assert.equal(serviceSrc.includes('googleCalendarClient.disconnect'), false);
    assert.equal(interopSrc.includes('googleCalendarClient'), false);

    // Accessible dialog focus trap & ARIA hygiene
    assert.ok(detailsSrc.includes('aria-modal="true"'));
    assert.ok(detailsSrc.includes('aria-labelledby="mission-details-title"'));
    assert.ok(detailsSrc.includes("e.key === 'Tab'"));
    assert.ok(detailsSrc.includes("e.key === 'Escape'"));
    assert.ok(detailsSrc.includes('previousFocusRef'));
    assert.ok(boardSrc.includes('overflow-x-hidden'));
    assert.ok(boardSrc.includes('aria-expanded'));
  });
});
