import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTimetableImport,
  buildStableImportedBlockId,
  compareImportWithExistingSchedule,
} from '../src/features/dailyMissionEngine/engine/timetableImporterEngine.ts';
import { evaluateDeterministicNotifications } from '../src/lib/notificationsEngine.ts';
import { PushNotificationService } from '../server/integrations/pushNotificationService.ts';
import type { CollegeScheduleConfig } from '../src/features/dailyMissionEngine/engine/collegeScheduleEngine.ts';

test('P1 Fix 4: Scheduled push notifications fetch study_revisions & study_exams and trigger Study OS reminders', async () => {
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const examDate = new Date(now.getTime() + 2 * 86_400_000).toISOString().slice(0, 10);

  // Direct engine check
  const direct = evaluateDeterministicNotifications({
    settings: {
      pushNotifications: {
        enabled: true,
        studyReminders: true,
      },
    } as any,
    tasks: [],
    bills: [],
    dashboard: { todayFocusMinutes: 0, completedPomodoroSessions: 0, focusStreakDays: 0, todayExpensesPaise: 0, monthlyIncomePaise: 0, monthlyExpensesPaise: 0, fixedExpensesPaise: 0, variableExpensesPaise: 0, remainingBalancePaise: 0, paidBillsCount: 0, unpaidBillsCount: 0, totalPaidAmountPaise: 0, totalUnpaidAmountPaise: 0, upcomingPayments: [], recentTransactions: [] },
    financeSummary: { filter: 'month', startDate: `${todayStr.slice(0, 7)}-01`, endDate: todayStr, totalIncomePaise: 0, totalExpensePaise: 0, fixedExpensesPaise: 0, variableExpensesPaise: 0, remainingBalancePaise: 0, totalPaidAmountPaise: 0, totalUnpaidAmountPaise: 0, paidBillsCount: 0, unpaidBillsCount: 0, categoryBreakdown: [], monthlyTrend: [] },
    studyRevisions: [
      { id: 'rev_1', subjectCode: 'CS101', topicTitle: 'B-Trees', status: 'learning', nextRevisionAt: todayStr } as any,
    ],
    studyExams: [
      { id: 'ex_1', subjectCode: 'CS101', title: 'Midterm', examDate } as any,
    ],
    now,
  });
  assert.ok(direct.some((n) => n.category === 'study'), 'Expected deterministic study notification for due revision / upcoming exam');

  // Verify PushNotificationService queries study_revisions & study_exams collections
  const queriedCollections: string[] = [];
  const sentMessages: any[] = [];
  const mockFirestore = {
    collection: (colName: string) => ({
      get: async () => ({ docs: colName === 'users' ? [{ id: 'u_push_study' }] : [] }),
      doc: (_docId: string) => ({
        collection: (subCol: string) => {
          queriedCollections.push(`${colName}/${subCol}`);
          if (subCol === 'fcm_installations') {
            return { get: async () => ({ docs: [{ data: () => ({ installationId: 'inst_1', token: 'tok_1', enabled: true }) }] }) };
          }
          if (subCol === 'study_revisions') {
            return { get: async () => ({ docs: [{ data: () => ({ id: 'rev_1', subjectCode: 'CS101', topicTitle: 'B-Trees', status: 'learning', nextRevisionAt: todayStr }) }] }) };
          }
          if (subCol === 'study_exams') {
            return { get: async () => ({ docs: [{ data: () => ({ id: 'ex_1', subjectCode: 'CS101', title: 'Midterm', examDate }) }] }) };
          }
          if (subCol === 'settings') {
            return {
              doc: (id: string) => ({
                get: async () =>
                  id === 'default'
                    ? { exists: true, data: () => ({ timezone: 'UTC', pushNotifications: { enabled: true, studyReminders: true } }) }
                    : { exists: false },
              }),
            };
          }
          if (subCol === 'notification_delivery_ledger') {
            return {
              doc: () => ({
                get: async () => ({ exists: false }),
                create: async () => {},
                set: async () => {},
              }),
            };
          }
          return { get: async () => ({ docs: [] }) };
        },
        get: async () => ({ exists: false }),
      }),
    }),
  };

  const svc = new PushNotificationService(mockFirestore as any);
  svc.setMessagingForTesting({
    sendEachForMulticast: async (msg: any) => {
      sentMessages.push(msg);
      return { successCount: 1, failureCount: 0, responses: [{ success: true }] };
    },
  });
  await svc.processScheduledNotifications();
  assert.ok(queriedCollections.includes('users/study_revisions'));
  assert.ok(queriedCollections.includes('users/study_exams'));
  assert.ok(sentMessages.length >= 1, 'Expected scheduled push to send Study OS reminder');
});

test('P1 Fix 5: Timetable Importer preserves distinct Week A & Week B classes and detects weekParity/classType diffs', () => {
  const idA = buildStableImportedBlockId(1, 'DBMS', '09:00', 'week_a');
  const idB = buildStableImportedBlockId(1, 'DBMS', '09:00', 'week_b');
  assert.notEqual(idA, idB, 'Week A and Week B blocks must have distinct stable IDs');

  const emptyDay = (wd: any) => ({ weekday: wd, enabled: true, blocks: [] });
  const baseConfig: CollegeScheduleConfig = {
    enabled: true,
    activeWeekdays: [1],
    semesterStartDate: '2027-01-01',
    weekdaySchedules: {
      0: emptyDay(0),
      1: emptyDay(1),
      2: emptyDay(2),
      3: emptyDay(3),
      4: emptyDay(4),
      5: emptyDay(5),
      6: emptyDay(6),
    },
    exceptions: [],
    completedClassAttendedIds: {},
  } as any;

  const entries = [
    {
      id: 'row_a',
      weekday: 1 as const,
      subjectName: 'DBMS',
      startTime: '09:00',
      endTime: '10:00',
      room: 'Room 101',
      classType: 'lecture' as const,
      weekParity: 'week_a' as const,
      uncertain: false,
      suggestedSubjectMatches: [],
      uncertainFields: [],
      validationIssues: [],
      rawLine: 'Week A DBMS 09:00-10:00 Room 101',
    },
    {
      id: 'row_b',
      weekday: 1 as const,
      subjectName: 'DBMS',
      startTime: '09:00',
      endTime: '10:00',
      room: 'Room 202',
      classType: 'lab' as const,
      weekParity: 'week_b' as const,
      uncertain: false,
      suggestedSubjectMatches: [],
      uncertainFields: [],
      validationIssues: [],
      rawLine: 'Week B DBMS 09:00-10:00 Room 202',
    },
  ];

  const applied = applyTimetableImport({
    existingConfig: baseConfig,
    preview: { entries, rawText: '', warnings: [], sourceType: 'text', diff: compareImportWithExistingSchedule(entries, baseConfig) } as any,
    mode: 'merge',
    confirmedByUser: true,
  });
  assert.equal(applied.applied, true);
  assert.equal(applied.config.weekdaySchedules[1].blocks.length, 2, 'Both Week A and Week B blocks must survive');

  // Changing classType on Week B must be detected as changed in diff, not unchanged
  const modifiedEntries = [
    entries[0],
    { ...entries[1], classType: 'tutorial' as const },
  ];
  const diffAfterEdit = compareImportWithExistingSchedule(modifiedEntries, applied.config);
  assert.equal(diffAfterEdit.unchangedCount, 1);
  assert.equal(diffAfterEdit.changed.length, 1);
});
