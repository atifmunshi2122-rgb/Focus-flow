import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildDailyLifeOrchestratorPlan } from '../src/features/dailyMissionEngine/engine/dailyLifeOrchestrator.ts';
import { evaluateDeterministicNotifications } from '../src/lib/notificationsEngine.ts';
import {
  previewFullWorkspaceRestoreDryRun,
  type FullWorkspaceBackupPayload,
} from '../src/lib/fullWorkspaceBackup.ts';

describe('Daily Life Orchestrator, Notifications & Backup Dry-Run', () => {
  it('builds a deterministic, non-overlapping daily plan across Tasks, Study, Habits, Calendar, Opportunity, and Finance', () => {
    const plan = buildDailyLifeOrchestratorPlan({
      userId: 'usr_1',
      todayStr: '2026-12-29',
      timezone: 'Asia/Kolkata',
      busyWindows: [{ startMinute: 480, endMinute: 540, title: 'College Lecture' }], // 08:00-09:00
      timeBlocks: [
        {
          id: 'tb_1',
          userId: 'usr_1',
          date: '2026-12-29',
          title: 'Deep Work Block',
          startMinute: 540,
          endMinute: 600,
          category: 'study',
          completed: false,
          createdAt: '2026-12-29T00:00:00.000Z',
          updatedAt: '2026-12-29T00:00:00.000Z',
        },
      ],
      tasks: [
        {
          id: 't_done',
          userId: 'usr_1',
          title: 'Already Completed Task',
          description: '',
          estimatedPomodoros: 1,
          completedPomodoros: 1,
          priority: 'high',
          status: 'completed',
          dueDate: '2026-12-29',
          createdAt: '2026-12-29T00:00:00.000Z',
          updatedAt: '2026-12-29T00:00:00.000Z',
        },
        {
          id: 't_1',
          userId: 'usr_1',
          title: 'Finish OS Lab Report',
          description: '',
          estimatedPomodoros: 2,
          completedPomodoros: 0,
          priority: 'high',
          status: 'todo',
          dueDate: '2026-12-28',
          createdAt: '2026-12-28T00:00:00.000Z',
          updatedAt: '2026-12-28T00:00:00.000Z',
        },
        {
          id: 't_1', // duplicate ID must be deduplicated
          userId: 'usr_1',
          title: 'Finish OS Lab Report',
          description: '',
          estimatedPomodoros: 2,
          completedPomodoros: 0,
          priority: 'high',
          status: 'todo',
          dueDate: '2026-12-28',
          createdAt: '2026-12-28T00:00:00.000Z',
          updatedAt: '2026-12-28T00:00:00.000Z',
        },
      ],
      studyRevisions: [
        {
          id: 'rev_1',
          userId: 'usr_1',
          topicId: 'top_1',
          subjectCode: 'CS301',
          topicTitle: 'Dynamic Programming',
          nextRevisionAt: '2026-12-29',
          status: 'due',
          intervalDays: 3,
          createdAt: '2026-12-29T00:00:00.000Z',
          updatedAt: '2026-12-29T00:00:00.000Z',
        } as never,
      ],
      habits: [
        {
          id: 'hab_1',
          userId: 'usr_1',
          title: 'Morning Walk',
          frequency: 'daily',
          targetCount: 1,
          currentStreak: 4,
          longestStreak: 10,
          completedDates: [],
          createdAt: '2026-12-20T00:00:00.000Z',
          updatedAt: '2026-12-28T00:00:00.000Z',
        } as never,
      ],
      opportunities: [
        {
          id: 'opp_1',
          userId: 'usr_1',
          title: 'Google STEP Internship',
          category: 'career',
          subcategory: 'Internship',
          organization: 'Google',
          description: 'Apply online',
          mode: 'online',
          cost: 'free',
          applicationDeadline: '2026-12-30',
          status: 'saved',
          verificationStatus: 'official_source',
          tags: [],
          createdAt: '2026-12-20T00:00:00.000Z',
          updatedAt: '2026-12-28T00:00:00.000Z',
        } as never,
      ],
      bills: [
        {
          id: 'bill_1',
          userId: 'usr_1',
          name: 'Internet Fiber',
          amountPaise: 99900,
          dueDate: '2026-12-29',
          status: 'UNPAID',
          category: 'Utilities',
          recurring: true,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-28T00:00:00.000Z',
        } as never,
      ],
    });

    assert.ok(!plan.items.some((i) => i.sourceId === 't_done'), 'Completed task must not be scheduled');
    assert.equal(
      plan.items.filter((i) => i.sourceId === 't_1').length,
      1,
      'Duplicate task must be deduplicated'
    );
    assert.ok(plan.items.some((i) => i.sourceModule === 'study' && i.sourceId === 'rev_1'));
    assert.ok(plan.items.some((i) => i.sourceModule === 'opportunity' && i.sourceId === 'opp_1'));
    assert.ok(plan.items.some((i) => i.sourceModule === 'finance' && i.sourceId === 'bill_1'));

    // Verify no suggested slot overlaps the 08:00-09:00 busy window (480-540) or 09:00-10:00 fixed block
    const flexSlots = plan.items
      .filter((i) => i.sourceModule !== 'calendar' && i.suggestedSlot)
      .map((i) => i.suggestedSlot!);
    for (const slot of flexSlots) {
      assert.ok(slot.startMinute >= 600, `Expected slot ${slot.label} to start after 10:00 busy blocks`);
    }
  });

  it('marks unscheduled items cleanly when day window is full without deleting them', () => {
    const plan = buildDailyLifeOrchestratorPlan({
      userId: 'usr_1',
      todayStr: '2026-12-29',
      timezone: 'Asia/Kolkata',
      dayStartMinute: 480,
      dayEndMinute: 510,
      busyWindows: [{ startMinute: 480, endMinute: 510 }],
      tasks: [
        {
          id: 't_fit',
          userId: 'usr_1',
          title: 'Cannot Fit Today',
          description: '',
          estimatedPomodoros: 1,
          completedPomodoros: 0,
          priority: 'high',
          status: 'todo',
          dueDate: '2026-12-29',
          createdAt: '2026-12-29T00:00:00.000Z',
          updatedAt: '2026-12-29T00:00:00.000Z',
        },
      ],
    });

    assert.equal(plan.items.length, 1);
    assert.equal(plan.items[0].suggestedSlot, null);
    assert.equal(plan.unscheduledCount, 1);
    assert.ok(plan.items[0].unscheduledReason);
  });

  it('evaluates Study, Opportunity, and Recovery notifications and respects Quiet Hours', () => {
    const nowDay = new Date('2026-12-29T09:00:00Z'); // 14:30 IST
    const all = evaluateDeterministicNotifications({
      settings: { timezone: 'Asia/Kolkata' } as never,
      tasks: [],
      bills: [
        {
          id: 'b1',
          name: 'Rent',
          amountPaise: 100000,
          dueDate: '2026-12-28',
          status: 'OVERDUE',
        } as never,
      ],
      dashboard: null,
      financeSummary: null,
      studyRevisions: [
        {
          id: 'r1',
          topicTitle: 'Graphs',
          nextRevisionAt: '2026-12-29',
          status: 'due',
        } as never,
      ],
      opportunities: [
        {
          id: 'o1',
          title: 'Hackathon',
          applicationDeadline: '2026-12-30',
          status: 'saved',
        } as never,
      ],
      backupWarning: 'Last backup is 14 days old.',
      now: nowDay,
    });

    assert.ok(all.some((n) => n.category === 'study'));
    assert.ok(all.some((n) => n.category === 'opportunity'));
    assert.ok(all.some((n) => n.category === 'recovery'));

    // During Quiet Hours (14:00 - 15:00 IST = 840..900), non-danger notifications are suppressed
    const quiet = evaluateDeterministicNotifications({
      settings: { timezone: 'Asia/Kolkata' } as never,
      tasks: [],
      bills: [
        {
          id: 'b1',
          name: 'Rent',
          amountPaise: 100000,
          dueDate: '2026-12-28',
          status: 'OVERDUE',
        } as never,
      ],
      dashboard: null,
      financeSummary: null,
      studyRevisions: [
        {
          id: 'r1',
          topicTitle: 'Graphs',
          nextRevisionAt: '2026-12-29',
          status: 'due',
        } as never,
      ],
      quietHours: { startMinute: 840, endMinute: 900 },
      now: nowDay,
    });

    assert.ok(quiet.some((n) => n.severity === 'danger'), 'Critical overdue bill stays visible');
    assert.ok(!quiet.some((n) => n.severity === 'info'), 'Non-critical info suppressed in quiet hours');
  });

  it('performs non-destructive backup restore dry-run and flags tampered checksums', () => {
    const tampered: FullWorkspaceBackupPayload = {
      schema: 'focusflow_full_backup_v2',
      exportedAt: '2026-12-29T00:00:00.000Z',
      manifest: {
        schemaVersion: 2,
        exportedAt: '2026-12-29T00:00:00.000Z',
        ownerUid: 'usr_1',
        categories: ['tasks'],
        recordCounts: { tasks: 1 },
        checksum: 'deadbeef',
        completenessStatus: 'complete',
        unavailableCategories: [],
        memoryBackupPolicy: 'excluded_use_encrypted_memory_backup',
      },
      localStorageSnapshot: {},
      workspaceData: {
        tasks: [{ id: 't1', title: 'Test Task' }],
        incomes: [],
        expenses: [],
        bills: [],
        envelopes: [],
        subscriptions: [],
        habits: [],
        timeBlocks: [],
        studySubjects: [],
        studyTopics: [],
        studyExams: [],
      },
    };

    const report = previewFullWorkspaceRestoreDryRun(tampered, 'usr_1', { tasks: [] });
    assert.equal(report.valid, false);
    assert.equal(report.checksumValid, false);
    assert.equal(report.diff.totalAdded, 1);
  });
});
