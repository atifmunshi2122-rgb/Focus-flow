import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Habit } from '../src/types/index.ts';
import type { StudyPlanTask, StudySubject, StudyTopic } from '../src/types/study.ts';
import type { UserConfiguredObjective } from '../src/features/dailyMissionEngine/types/missionSource.types.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';
import { generateDailyMissionBoard } from '../src/features/dailyMissionEngine/engine/missionGenerator.ts';
import {
  completeRotationOccurrenceAndAdvance,
  createInitialRotationState,
  resolveSequentialRotation,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import {
  buildLegacyMissionMigrationPreview,
  compareLegacyVsSequentialSelector,
  DEFAULT_SEQUENTIAL_SELECTOR_FLAG,
  resolveEffectiveSelectorMode,
  runSequentialRegressionChecks,
  runSequentialShadowEvaluation,
  simulateSequentialSelections,
  triggerEmergencyKillSwitch,
} from '../src/features/dailyMissionEngine/engine/sequentialRolloutAndSimulation.ts';
import {
  engageSequentialKillSwitch,
  loadSequentialSelectorFlag,
  saveSequentialSelectorFlag,
} from '../src/features/dailyMissionEngine/services/sequentialRotationStore.ts';

function makeSubject(code = 'CS101'): StudySubject {
  return {
    id: `sub_${code}`,
    userId: 'u_sim',
    code,
    name: code,
    tierId: 'tier1_sem3',
    totalSubtopics: 5,
    completedSubtopics: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

function makeTopic(
  p: Partial<StudyTopic> & { id: string; topic: string; orderIndex?: number }
): StudyTopic {
  return {
    userId: 'u_sim',
    subjectCode: 'CS101',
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
  } as StudyTopic;
}

function makePlanTask(
  p: Partial<StudyPlanTask> & { id: string; title: string; scheduledDate: string }
): StudyPlanTask {
  return {
    userId: 'u_sim',
    planId: 'plan_1',
    subjectId: null,
    topicId: null,
    description: '',
    startTime: '09:00',
    endTime: '10:00',
    estimatedMinutes: 30,
    actualMinutes: 0,
    priority: 'medium',
    status: 'pending',
    completedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: null,
    ...p,
  };
}

function makeHabit(
  p: Partial<Habit> & { id: string; title: string; orderIndex?: number }
): Habit {
  return {
    userId: 'u_sim',
    category: 'Focus',
    color: '#F59E0B',
    frequency: 'daily',
    targetDaysPerWeek: 7,
    completedDates: [],
    bestStreakDays: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...p,
  } as Habit;
}

function makeHealth(
  p: Partial<UserConfiguredObjective> & { id: string; title: string; orderIndex?: number }
): UserConfiguredObjective {
  return {
    userId: 'u_sim',
    kind: 'health',
    schedule: 'daily',
    completedDates: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...p,
  } as UserConfiguredObjective;
}

function makeSources(overrides: Partial<RotationSourceDataset> = {}): RotationSourceDataset {
  return {
    userId: 'u_sim',
    todayStr: '2026-12-28',
    timezone: 'Asia/Kolkata',
    nowIso: '2026-12-28T08:00:00.000Z',
    studySubjects: [makeSubject()],
    studyTopics: [],
    studyPlanTasks: [],
    studyRevisions: [],
    habits: [],
    healthObjectives: [],
    ...overrides,
  };
}

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const mock = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: mock,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => true,
  };
  return store;
}

describe('Mission Engine Simulation, Shadow Rollout & Safe Migration', () => {
  beforeEach(() => {
    installMockLocalStorage();
  });

  it('1. runs non-mutating simulation up to 20 selections with exclusion explanations', () => {
    const state = {
      ...createInitialRotationState('u_sim', '2026-12-28', '2026-12-28T08:00:00.000Z'),
      completedOccurrences: {
        'habit:h_done:2026-12-28': '2026-12-28T07:00:00.000Z',
      },
      userOverrides: {
        manualOrderBySource: {},
        manualPriorityBySource: {},
        skippedOccurrences: { 'health:l_skip:2026-12-28': '2026-12-28T07:30:00.000Z' },
        snoozedOccurrences: {},
        pausedOccurrences: {},
        cancelledOccurrences: {},
        rescheduledOccurrences: {},
      },
    };
    const versionBefore = state.version;

    const sources = makeSources({
      studyTopics: [
        makeTopic({ id: 't1', topic: 'Study 1', orderIndex: 1, theory: true, practice: true, pyq: false }),
        makeTopic({ id: 't2', topic: 'Study 2', orderIndex: 2, theory: true, practice: true, pyq: false }),
        makeTopic({ id: 't_blocked', topic: 'Study Blocked', orderIndex: 3 }),
      ],
      habits: [
        makeHabit({ id: 'h1', title: 'Habit 1', orderIndex: 1 }),
        makeHabit({ id: 'h_done', title: 'Habit Done', orderIndex: 2 }),
      ],
      healthObjectives: [
        makeHealth({ id: 'l1', title: 'Health 1', orderIndex: 1 }),
        makeHealth({ id: 'l_skip', title: 'Health Skipped', orderIndex: 2 }),
      ],
      prerequisiteSourceKeys: {
        'study:t_blocked': ['study:t2'],
      },
    });

    const sim = simulateSequentialSelections({
      currentState: state,
      sources,
      maxSelections: 20,
    });

    assert.equal(sim.mutationsApplied, 0);
    assert.equal(sim.rewardsAwarded, 0);
    assert.equal(sim.sourceWritesExecuted, 0);
    assert.equal(state.version, versionBefore);
    assert.equal(state.activePointer, null);
    assert.ok(sim.selections.length >= 4);
    assert.equal(sim.selections[0].os, 'study');
    assert.equal(sim.selections[1].os, 'habit');
    assert.equal(sim.selections[2].os, 'health');
    assert.ok(sim.excluded.completed.some((e) => e.sourceTaskId === 'h_done'));
    assert.ok(sim.excluded.skipped.some((e) => e.sourceTaskId === 'l_skip'));
    assert.ok(sim.excluded.blocked.some((e) => e.sourceTaskId === 't_blocked'));
  });

  it('2. compares legacy vs sequential selector and surfaces structural audit findings', () => {
    const sources = makeSources({
      studyTopics: [
        makeTopic({ id: 't1', topic: 'Topic 1', priority: 'Low', orderIndex: 1 }),
        makeTopic({ id: 't2', topic: 'Topic 2', priority: 'High', orderIndex: 2 }),
      ],
      habits: [makeHabit({ id: 'h1', title: 'Daily Habit' })],
      healthObjectives: [makeHealth({ id: 'l1', title: 'Daily Health' })],
    });
    const legacyBoard = generateDailyMissionBoard({
      userId: 'u_sim',
      todayStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
      nowIso: '2026-12-28T08:00:00.000Z',
      studySubjects: sources.studySubjects,
      studyTopics: sources.studyTopics,
      habits: sources.habits,
      healthObjectives: sources.healthObjectives,
    });

    const report = compareLegacyVsSequentialSelector({
      legacyBoard,
      currentState: null,
      sources,
    });

    assert.equal(report.sequential.duplicateTaskOccurrences, 0);
    assert.equal(report.sequential.completedTaskReselections, 0);
    assert.equal(report.sequential.sequenceViolations, 0);
    assert.equal(report.sequential.starvationDetected, false);
    assert.ok(report.auditFindings.length >= 1);
  });

  it('3. runs Shadow Mode strictly read-only without mutating active mission, wallet, or sources', () => {
    const initial = createInitialRotationState('u_sim', '2026-12-28');
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'Shadow Study' })],
      habits: [makeHabit({ id: 'h1', title: 'Shadow Habit' })],
    });

    const shadow = runSequentialShadowEvaluation({
      currentState: initial,
      sources,
      activeLegacyMissionId: 'task:legacy_1',
    });

    assert.equal(shadow.predictedOs, 'study');
    assert.equal(shadow.predictedSourceId, 't1');
    assert.equal(shadow.activeLegacyMissionId, 'task:legacy_1');
    assert.equal(shadow.alteredActiveMission, false);
    assert.equal(shadow.rewardsGenerated, 0);
    assert.equal(shadow.walletMutated, false);
    assert.equal(shadow.sourceMutated, false);
    assert.equal(initial.activePointer, null);
    assert.equal(initial.version, 0);
  });

  it('4. detects regressions (cursor corruption, history loss, cyclic selection)', () => {
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'T1' })],
      habits: [makeHabit({ id: 'h1', title: 'H1' })],
    });
    const beforeState = {
      ...createInitialRotationState('u_sim', '2026-12-28'),
      completedOccurrences: { 'habit:h_old:2026-12-27': '2026-12-27T12:00:00.000Z' },
    };
    const validAfter = resolveSequentialRotation({ currentState: beforeState, sources }).state;
    const validReport = runSequentialRegressionChecks({
      beforeState,
      afterState: validAfter,
      sources,
    });
    assert.equal(validReport.passed, true);

    // Corrupted state: lost completion history + out-of-range cursor
    const brokenAfter = {
      ...validAfter,
      nextOsIndex: 99,
      completedOccurrences: {},
    };
    const brokenReport = runSequentialRegressionChecks({
      beforeState,
      afterState: brokenAfter,
      sources,
    });
    assert.equal(brokenReport.passed, false);
    assert.ok(brokenReport.violations.some((v) => v.includes('Invalid nextOsIndex')));
    assert.ok(brokenReport.violations.some((v) => v.includes('Existing completion history lost')));
  });

  it('5. builds safe legacy migration preview without auto-completing uncertain records', () => {
    const legacyBoard = generateDailyMissionBoard({
      userId: 'u_sim',
      todayStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
      nowIso: '2026-12-28T08:00:00.000Z',
      studyPlanTasks: [
        makePlanTask({
          id: 'pt_done',
          title: 'Confirmed Done',
          scheduledDate: '2026-12-28',
          status: 'completed',
          completedAt: '2026-12-28T07:00:00.000Z',
        }),
      ],
      habits: [makeHabit({ id: 'h1', title: 'Habit 1' })],
    });

    const uncertainMission = {
      ...legacyBoard.missions[0],
      missionId: 'uncertain_1',
      status: 'completed' as const,
      completedAt: null, // Ambiguous: completed without timestamp!
    };

    const preview = buildLegacyMissionMigrationPreview({
      legacyMissions: [...legacyBoard.missions, uncertainMission],
      todayStr: '2026-12-28',
    });

    assert.equal(preview.uncertainAutoCompleted, 0);
    assert.equal(preview.preservedUserBalancesIntact, true);
    assert.equal(preview.preservedCompletionCount, 1);
    assert.ok(preview.ambiguous.some((a) => a.legacyMissionId === 'uncertain_1'));
    assert.ok(preview.mapped.some((m) => m.canonicalKey === 'study:pt_done:plan_task:2026-12-28'));
  });

  it('6. enforces feature flag cohorts, prevents concurrent ownership, and rolls back safely on kill switch', () => {
    // Default is safe shadow mode
    const def = resolveEffectiveSelectorMode({
      flag: DEFAULT_SEQUENTIAL_SELECTOR_FLAG,
      userId: 'u_sim',
    });
    assert.equal(def.effectiveMode, 'shadow');
    assert.equal(def.activeOwner, 'legacy');
    assert.equal(def.isShadowOnly, true);

    // Cohort allowlist keeps non-enrolled users in shadow mode
    const limitedFlag = saveSequentialSelectorFlag('u_sim', {
      mode: 'active',
      killSwitch: false,
      enabledUserIds: ['u_beta_1'],
    });
    const nonCohort = resolveEffectiveSelectorMode({ flag: limitedFlag, userId: 'u_sim' });
    assert.equal(nonCohort.activeOwner, 'legacy');
    assert.equal(nonCohort.isShadowOnly, true);

    const betaCohort = resolveEffectiveSelectorMode({ flag: limitedFlag, userId: 'u_beta_1' });
    assert.equal(betaCohort.activeOwner, 'sequential');
    assert.equal(betaCohort.isShadowOnly, false);

    // Emergency kill switch immediately falls back to legacy without erasing rotation history
    const sources = makeSources({
      studyTopics: [makeTopic({ id: 't1', topic: 'T1', theory: true, practice: true, pyq: false })],
    });
    const seqState = completeRotationOccurrenceAndAdvance({
      currentState: resolveSequentialRotation({ currentState: null, sources }).state,
      canonicalKey: 'study:t1:topic_stage:pyq',
      sources,
      sourceConfirmedCompleted: true,
    }).state;

    const killed = engageSequentialKillSwitch('u_sim');
    assert.equal(killed.killSwitch, true);
    assert.equal(loadSequentialSelectorFlag('u_sim').mode, 'legacy_fallback');
    const afterKill = resolveEffectiveSelectorMode({ flag: killed, userId: 'u_sim' });
    assert.equal(afterKill.activeOwner, 'legacy');
    assert.equal(afterKill.killSwitchEngaged, true);
    // Rotation history remains intact
    assert.ok(seqState.completedOccurrences['study:t1:topic_stage:pyq']);

    const directKill = triggerEmergencyKillSwitch(limitedFlag);
    assert.equal(directKill.mode, 'legacy_fallback');
    assert.equal(directKill.killSwitch, true);
  });
});
