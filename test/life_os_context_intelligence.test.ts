import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildMissionExplainability,
  compareShadowBoardWithSources,
  DEFAULT_DAY_PROFILES,
  evaluateEnergyAndRestProtection,
  evaluateExamMode,
  generateDailyMissionBoard,
  isActionAllowedByRollout,
  loadRolloutFlags,
  rollbackRolloutToSafeShadow,
  SAFE_SHADOW_DEFAULTS,
  saveRolloutFlags,
  sortMissionsForEnergyLevel,
} from '../src/features/dailyMissionEngine/index.ts';
import type { Task } from '../src/types/index.ts';
import type { StudyExam, StudyRevision, StudySubject, StudyTopic } from '../src/types/study.ts';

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

const SUBJECT_DBMS: StudySubject = {
  id: 'subj_dbms',
  userId: 'u_alpha',
  code: 'DBMS',
  name: 'Database Systems',
  tierId: 'core',
  totalSubtopics: 4,
  completedSubtopics: 1,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  deletedAt: null,
};

const TOPIC_NORM: StudyTopic = {
  id: 'top_norm',
  userId: 'u_alpha',
  subjectCode: 'DBMS',
  unit: 'Unit 2',
  topic: 'Normalization',
  subtopic: 'BCNF',
  priority: 'High',
  theory: true,
  practice: false,
  pyq: false,
  revisionCount: 1,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-20T00:00:00Z',
  deletedAt: null,
};

const REV_NORM: StudyRevision = {
  id: 'rev_norm',
  userId: 'u_alpha',
  subjectCode: 'DBMS',
  topicId: 'top_norm',
  topicTitle: 'BCNF Recall',
  lastStudiedAt: '2026-12-23',
  nextRevisionAt: '2026-12-26',
  intervalDays: 3,
  repetition: 1,
  difficulty: 'medium',
  status: 'overdue',
  createdAt: '2026-12-10T00:00:00Z',
  updatedAt: '2026-12-20T00:00:00Z',
  deletedAt: null,
};

describe('FocusFlow Life OS — Context-Aware Daily Mission Intelligence Suite', () => {
  it('1. Exam Mode prioritizes real configured exams, tracks stages/revisions & deactivates after exam date', () => {
    const upcomingExam: StudyExam = {
      id: 'ex_midsem',
      userId: 'u_alpha',
      title: 'DBMS Midsem',
      examType: 'midterm',
      subjectIds: ['subj_dbms'],
      examDate: '2027-01-01', // 5 days from 2026-12-27
      startTime: '10:00',
      durationMinutes: 120,
      totalMarks: 50,
      obtainedMarks: null,
      syllabusTopicIds: ['top_norm'],
      preparationStatus: 'preparing',
      resultStatus: 'pending',
      notes: '',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-20T00:00:00Z',
      deletedAt: null,
    };

    const report = evaluateExamMode({
      exams: [upcomingExam],
      subjects: [SUBJECT_DBMS],
      topics: [TOPIC_NORM],
      revisions: [REV_NORM],
      todayStr: '2026-12-27',
      windowDays: 14,
    });
    assert.equal(report.active, true);
    assert.equal(report.nextExam?.daysRemaining, 5);
    assert.equal(report.nextExam?.incompleteTheoryCount, 0);
    assert.equal(report.nextExam?.incompletePracticeCount, 1);
    assert.equal(report.nextExam?.incompletePyqCount, 1);
    assert.equal(report.nextExam?.overdueRevisionsCount, 1);
    assert.equal(report.nextExam?.estimatedRemainingMinutes, 25 + 25 + 15);
    assert.equal(report.nextExam?.suggestedDailyMinutes, 13);

    // Past exam date automatically returns to normal scheduling
    const pastReport = evaluateExamMode({
      exams: [{ ...upcomingExam, examDate: '2026-12-20' }],
      subjects: [SUBJECT_DBMS],
      topics: [TOPIC_NORM],
      revisions: [REV_NORM],
      todayStr: '2026-12-27',
    });
    assert.equal(pastReport.active, false);
    assert.equal(pastReport.nextExam, null);

    // No fabricated exams when empty
    const emptyReport = evaluateExamMode({ exams: [], todayStr: '2026-12-27' });
    assert.equal(emptyReport.active, false);
    assert.equal(emptyReport.exams.length, 0);
  });

  it('2. Day Profiles adjust capacity, categories & breaks without mutating task deadlines', () => {
    const tDue = makeTask({ id: 't_due', title: 'Submit Report', dueDate: '2026-12-27' });

    const busyBoard = generateDailyMissionBoard(
      {
        userId: 'u_alpha',
        todayStr: '2026-12-27',
        timezone: 'Asia/Kolkata',
        nowIso: '2026-12-27T08:00:00Z',
        tasks: [tDue],
        maintenanceObjectives: [
          {
            id: 'mnt_1',
            userId: 'u_alpha',
            kind: 'maintenance',
            title: 'Tidy Desk',
            schedule: 'daily',
            completedDates: [],
            createdAt: '2026-12-01T00:00:00Z',
            updatedAt: '2026-12-01T00:00:00Z',
          },
        ],
      },
      { contextPrefs: { activeDayProfile: 'busy_day' } }
    );

    assert.equal(busyBoard.dayProfile.id, 'busy_day');
    assert.equal(busyBoard.missions.some((m) => m.title === 'Submit Report'), true);
    assert.equal(busyBoard.missions.some((m) => m.title === 'Tidy Desk'), false);
    assert.equal(tDue.dueDate, '2026-12-27'); // untouched!
  });

  it('3. Energy-aware planning scales capacity & reorders short tasks first without altering goals or medical inference', () => {
    const { energy: lowEnergy } = evaluateEnergyAndRestProtection({
      baseCapacityMinutes: 200,
      profile: DEFAULT_DAY_PROFILES.college_day,
      energyLevel: 'low',
      sleepStartHour: 23,
      sleepEndHour: 7,
      totalEstimatedMinutes: 180,
    });
    assert.equal(lowEnergy.energyLevel, 'low');
    assert.equal(lowEnergy.effectiveCapacityMinutes, 130);
    assert.equal(lowEnergy.goalsUnchanged, true);
    assert.equal(lowEnergy.medicalInferenceMade, false);

    const board = generateDailyMissionBoard(
      {
        userId: 'u_alpha',
        todayStr: '2026-12-27',
        timezone: 'Asia/Kolkata',
        nowIso: '2026-12-27T08:00:00Z',
        tasks: [
          makeTask({ id: 't_long', title: 'Long Task', estimatedPomodoros: 3 }),
          makeTask({ id: 't_short', title: 'Quick Task', estimatedPomodoros: 1 }),
        ],
      },
      { contextPrefs: { energyLevel: 'low' } }
    );
    const reordered = sortMissionsForEnergyLevel(board.missions, 'low');
    assert.equal(reordered[0].sourceId, 't_short');
  });

  it('4. Rest-Day protection reserves buffer, respects sleep window & excludes optional items from recovery penalties', () => {
    const { rest } = evaluateEnergyAndRestProtection({
      baseCapacityMinutes: 100,
      profile: DEFAULT_DAY_PROFILES.rest_day,
      energyLevel: 'normal',
      sleepStartHour: 22,
      sleepEndHour: 8,
      workloadBufferPercent: 30,
      totalEstimatedMinutes: 120,
    });
    assert.equal(rest.isRestDay, true);
    assert.equal(rest.bufferMinutesReserved, 30);
    assert.equal(rest.bufferedCapacityMinutes, 70);
    assert.ok(rest.clampedWindowStartHour >= 8);
    assert.ok(rest.clampedWindowEndHour <= 22);
    assert.ok(rest.overworkWarning?.includes('Rest Day'));

    const restBoard = generateDailyMissionBoard(
      {
        userId: 'u_alpha',
        todayStr: '2026-12-27',
        timezone: 'Asia/Kolkata',
        nowIso: '2026-12-27T10:00:00Z',
        tasks: [makeTask({ id: 't_opt', title: 'Future Opt', dueDate: '2026-12-27' })],
        healthObjectives: [
          {
            id: 'h_opt',
            userId: 'u_alpha',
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
    const stretch = restBoard.missions.find((m) => m.title === 'Stretch');
    assert.equal(stretch?.isRestDayProtected, true);
    assert.equal(restBoard.carryForwardPlan.items.some((i) => i.title === 'Stretch'), false);
    assert.equal(stretch?.explainability?.primaryReasonCode, 'rest_day_optional');
  });

  it('5. Mission Explainability populates deterministic reasons on every generated mission', () => {
    const board = generateDailyMissionBoard(
      {
        userId: 'u_alpha',
        todayStr: '2026-12-27',
        timezone: 'Asia/Kolkata',
        nowIso: '2026-12-27T09:00:00Z',
        tasks: [
          makeTask({ id: 't_ov', title: 'Missed Assignment', dueDate: '2026-12-25', priority: 'high' }),
          makeTask({ id: 't_td', title: 'Read Chapter 4', dueDate: '2026-12-27' }),
        ],
        studyTopics: [TOPIC_NORM],
        studyRevisions: [REV_NORM],
        studySubjects: [SUBJECT_DBMS],
        studyExams: [
          {
            id: 'ex_1',
            userId: 'u_alpha',
            title: 'DBMS Quiz',
            examType: 'quiz',
            subjectIds: ['subj_dbms'],
            examDate: '2026-12-30',
            startTime: null,
            durationMinutes: 60,
            totalMarks: 20,
            obtainedMarks: null,
            syllabusTopicIds: ['top_norm'],
            preparationStatus: 'preparing',
            resultStatus: 'pending',
            notes: '',
            createdAt: '2026-12-01T00:00:00Z',
            updatedAt: '2026-12-01T00:00:00Z',
            deletedAt: null,
          },
        ],
      },
      { contextPrefs: { examWindowDays: 10 } }
    );

    for (const m of board.missions) {
      assert.ok(m.explainability, `Missing explainability on ${m.title}`);
      assert.ok(m.explainability!.primaryReasonLabel.length > 0);
      assert.ok(m.explainability!.priorityFormula.length > 0);
    }

    const ov = board.missions.find((m) => m.sourceId === 't_ov')!;
    assert.equal(ov.explainability?.primaryReasonCode, 'overdue');
    const pinnedExplain = buildMissionExplainability({ ...ov, isPinned: true });
    assert.equal(pinnedExplain.primaryReasonCode, 'user_pinned');
  });

  it('6. Safe Rollout & Shadow Mode block writes/XP by default, detect parity & support immediate rollback', () => {
    const origWindow = (globalThis as { window?: unknown }).window;
    const ls = makeLocalStorageMock();
    (globalThis as { window?: unknown }).window = { localStorage: ls };

    try {
      const defaults = loadRolloutFlags('u_alpha');
      assert.deepEqual(
        {
          shadowMode: defaults.shadowMode,
          missionBoardEnabled: defaults.missionBoardEnabled,
          completionBridgeEnabled: defaults.completionBridgeEnabled,
          schedulingAutomationEnabled: defaults.schedulingAutomationEnabled,
        },
        {
          shadowMode: SAFE_SHADOW_DEFAULTS.shadowMode,
          missionBoardEnabled: false,
          completionBridgeEnabled: false,
          schedulingAutomationEnabled: false,
        }
      );

      assert.equal(isActionAllowedByRollout(defaults, 'complete_source').allowed, false);
      assert.equal(isActionAllowedByRollout(defaults, 'award_xp').allowed, false);
      assert.equal(isActionAllowedByRollout(defaults, 'reschedule_source').allowed, false);

      // Granular opt-in enables ONLY completion bridge, not scheduling
      const partial = saveRolloutFlags('u_alpha', {
        shadowMode: false,
        missionBoardEnabled: true,
        completionBridgeEnabled: true,
      });
      assert.equal(isActionAllowedByRollout(partial, 'complete_source').allowed, true);
      assert.equal(isActionAllowedByRollout(partial, 'reschedule_source').allowed, false);

      // Immediate rollback returns strictly to read-only shadow preview
      const rolledBack = rollbackRolloutToSafeShadow('u_alpha');
      assert.equal(rolledBack.shadowMode, true);
      assert.equal(rolledBack.completionBridgeEnabled, false);
      assert.equal(isActionAllowedByRollout(rolledBack, 'complete_source').allowed, false);

      // Parity diagnostics verify alignment, zero duplicates, zero writes & zero XP side effects
      const tasks = [makeTask({ id: 't_1', title: 'Exam Sheet', dueDate: '2026-12-27' })];
      const board = generateDailyMissionBoard({
        userId: 'u_alpha',
        todayStr: '2026-12-27',
        timezone: 'Asia/Kolkata',
        nowIso: '2026-12-27T09:00:00Z',
        tasks,
        studyRevisions: [REV_NORM],
      });
      const diag = compareShadowBoardWithSources({
        missions: board.missions,
        tasks,
        studyRevisions: [REV_NORM],
        dateStr: '2026-12-27',
        nowIso: '2026-12-27T09:00:00Z',
      });
      assert.equal(diag.status, 'aligned');
      assert.equal(diag.duplicateSourceKeys.length, 0);
      assert.equal(diag.missingSourceTaskIds.length, 0);
      assert.equal(diag.xpSideEffectsDetected, 0);
      assert.equal(diag.sourceWritesExecuted, 0);
    } finally {
      (globalThis as { window?: unknown }).window = origWindow;
    }
  });
});
