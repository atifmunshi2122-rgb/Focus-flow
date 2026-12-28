import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Habit } from '../src/types/index.ts';
import type { StudySubject, StudyTopic } from '../src/types/study.ts';
import type { DailyMission } from '../src/features/dailyMissionEngine/types/mission.types.ts';
import type { UserConfiguredObjective } from '../src/features/dailyMissionEngine/types/missionSource.types.ts';
import {
  createBuiltInFinanceAdapter,
  createBuiltInHabitAdapter,
  createBuiltInHealthAdapter,
  createBuiltInMaintenanceAdapter,
  createBuiltInStudyAdapter,
  createDefaultOsAdapterRegistry,
  MISSION_ADAPTER_CONTRACT_VERSION,
  OsAdapterRegistry,
  validateOsAdapterContract,
  type AdapterContext,
  type MissionOsAdapter,
} from '../src/features/dailyMissionEngine/adapters/osAdapterRegistry.ts';

function makeCtx(overrides: Partial<AdapterContext> = {}): AdapterContext {
  const subj: StudySubject = {
    id: 'sub_CS101',
    userId: 'u_adp',
    code: 'CS101',
    name: 'CS101',
    tierId: 'tier1_sem3',
    totalSubtopics: 2,
    completedSubtopics: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const topic: StudyTopic = {
    id: 't_1',
    userId: 'u_adp',
    subjectCode: 'CS101',
    unit: 'Unit 1',
    topic: 'Trees',
    subtopic: 'AVL',
    priority: 'Medium',
    theory: false,
    practice: false,
    pyq: false,
    revisionCount: 0,
    rowIndex: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const habit: Habit = {
    id: 'h_1',
    userId: 'u_adp',
    title: 'Read 20m',
    category: 'learning',
    color: '#10b981',
    frequency: 'daily',
    targetDaysPerWeek: 7,
    completedDates: [],
    bestStreakDays: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const health: UserConfiguredObjective = {
    id: 'hl_1',
    userId: 'u_adp',
    kind: 'health',
    title: 'Walk',
    schedule: 'daily',
    estimatedMinutes: 20,
    completedDates: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };

  return {
    userId: 'u_adp',
    todayStr: '2026-12-28',
    timezone: 'Asia/Kolkata',
    nowIso: '2026-12-28T09:00:00.000Z',
    completedOccurrences: {},
    sources: {
      userId: 'u_adp',
      todayStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
      nowIso: '2026-12-28T09:00:00.000Z',
      studySubjects: [subj],
      studyTopics: [topic],
      studyPlanTasks: [],
      studyRevisions: [],
      habits: [habit],
      healthObjectives: [health],
    },
    ...overrides,
  };
}

describe('Extensible Multi-OS Mission Adapter Contract & Registry', () => {
  it('1. validates adapter contracts and rejects invalid or contradictory capability declarations', () => {
    const validStudy = createBuiltInStudyAdapter();
    assert.equal(validateOsAdapterContract(validStudy).valid, true);

    const invalid: MissionOsAdapter = {
      ...validStudy,
      adapterId: 'BAD ID!',
      contractVersion: 999,
      capabilities: {
        ...validStudy.capabilities,
        reportCompletion: true,
      },
      isAuthoritativelyCompleted: undefined,
    };
    const res = validateOsAdapterContract(invalid);
    assert.equal(res.valid, false);
    assert.equal(res.errors.length >= 3, true);
  });

  it('2. preserves module-specific selection policies & unsupported capabilities across built-in adapters', () => {
    const study = createBuiltInStudyAdapter();
    const habit = createBuiltInHabitAdapter();
    const health = createBuiltInHealthAdapter();
    const maint = createBuiltInMaintenanceAdapter();
    const finance = createBuiltInFinanceAdapter();

    assert.equal(study.selectionPolicy, 'ordered_learning_sequence');
    assert.equal(study.capabilities.reportPrerequisitesAndOrdering, true);

    assert.equal(habit.selectionPolicy, 'recurring_scheduled');
    assert.equal(habit.capabilities.reportPrerequisitesAndOrdering, false);

    assert.equal(health.selectionPolicy, 'source_scheduled_activity');
    assert.equal(maint.selectionPolicy, 'future_scheduled_maintenance');
    assert.equal(maint.capabilities.reportSourceVersion, false);

    assert.equal(finance.selectionPolicy, 'explicit_configured_only');
    assert.equal(finance.capabilities.reportScheduleRecurrence, false);

    // Finance OS only emits explicitly configured financial missions (never invents tasks)
    const emptyFin = finance.fetchEligibleCandidates(makeCtx());
    assert.equal(emptyFin.ok, true);
    assert.equal(emptyFin.candidates.length, 0);

    const explicitFinMission: DailyMission = {
      missionId: 'fin:bill_1',
      sourceType: 'maintenance_objective',
      sourceId: 'bill_1',
      sourceSubId: null,
      userId: 'u_adp',
      title: 'Review monthly budget',
      description: 'Configured finance task',
      category: 'maintenance',
      priority: 'P2',
      priorityRank: 2,
      importanceScore: 10,
      status: 'pending',
      isRecurring: false,
      scheduledDate: '2026-12-28',
      dueDate: '2026-12-28',
      isOverdue: false,
      isDueToday: true,
      isImportant: false,
      estimatedMinutes: 15,
      progress: { current: 0, target: 1, percent: 0 },
      completionAction: {
        kind: 'complete_user_objective',
        sourceId: 'bill_1',
        sourceSubId: null,
        canQuickComplete: true,
        label: 'Complete',
      },
      navigationTarget: { tab: 'daily_missions' },
      rewardReference: null,
      completedAt: null,
      createdAt: '2026-12-28T08:00:00.000Z',
      updatedAt: '2026-12-28T08:00:00.000Z',
    };
    const withFin = finance.fetchEligibleCandidates(
      makeCtx({ explicitFinanceMissions: [explicitFinMission] })
    );
    assert.equal(withFin.candidates.length, 1);
    assert.equal(finance.resolveSourceTaskId(withFin.candidates[0]), 'bill_1');
  });

  it('3. verifies stable task/occurrence identities, completion, recurrence, and schema compatibility', () => {
    const study = createBuiltInStudyAdapter();
    const habit = createBuiltInHabitAdapter();
    const ctx = makeCtx();

    const sRes = study.fetchEligibleCandidates(ctx);
    assert.equal(sRes.candidates.length, 1);
    assert.equal(study.resolveSourceTaskId(sRes.candidates[0]), 't_1');
    assert.equal(study.resolveOccurrenceId(sRes.candidates[0], ctx), 'topic_stage:theory');
    assert.equal(study.isAuthoritativelyCompleted?.(sRes.candidates[0], ctx), false);
    assert.equal(
      study.migrateCanonicalKey?.(sRes.candidates[0].identity.canonicalKey, 1),
      sRes.candidates[0].identity.canonicalKey
    );

    const hRes = habit.fetchEligibleCandidates(ctx);
    assert.equal(hRes.candidates.length, 1);
    assert.equal(habit.resolveSourceTaskId(hRes.candidates[0]), 'h_1');
    assert.equal(habit.resolveOccurrenceId(hRes.candidates[0], ctx), '2026-12-28');
    assert.equal(habit.getScheduleAndRecurrence?.(hRes.candidates[0], ctx).isRecurring, true);
  });

  it('4. supports dynamic registration & OS lifecycle without resetting other cursors or deleting history', () => {
    const reg = createDefaultOsAdapterRegistry();
    reg.advanceCursor('study');
    reg.advanceCursor('study');
    assert.equal(reg.getEntry('study')?.perModuleCursor, 2);

    // Dynamically add Finance OS without resetting Study cursor
    const addFin = reg.register(createBuiltInFinanceAdapter());
    assert.equal(addFin.valid, true);
    assert.equal(reg.getEntry('study')?.perModuleCursor, 2);

    // Disable, deprecate, and remove Habit OS while preserving its cursor & history
    reg.advanceCursor('habit');
    assert.equal(reg.setLifecycleState('habit', 'disabled'), true);
    assert.equal(reg.setLifecycleState('habit', 'deprecated', { deprecationNotice: 'v2 pending' }), true);
    assert.equal(reg.setLifecycleState('habit', 'removed'), true);

    const habitEntry = reg.getEntry('habit');
    assert.equal(habitEntry?.perModuleCursor, 1);
    assert.equal(habitEntry?.historyPreserved, true);
    assert.equal(habitEntry?.lifecycleState, 'removed');

    const report = reg.collectCandidatesIsolated(makeCtx());
    assert.equal(report.byAdapter.habit.status, 'skipped_lifecycle');
    assert.equal(report.byAdapter.study.status, 'ok');
  });

  it('5. isolates module fetch failures, distinguishes empty queues from failures, and prevents duplicates', () => {
    const reg = new OsAdapterRegistry();
    reg.register(createBuiltInStudyAdapter());
    reg.register({
      adapterId: 'broken_os',
      displayName: 'Broken OS',
      contractVersion: MISSION_ADAPTER_CONTRACT_VERSION,
      supportedSchemaVersions: [1],
      selectionPolicy: 'custom',
      capabilities: {
        fetchEligible: true,
        resolveTaskIdentity: true,
        resolveOccurrenceIdentity: true,
        reportCompletion: false,
        reportScheduleRecurrence: false,
        reportPrerequisitesAndOrdering: false,
        supportedActions: ['start'],
        reportSourceVersion: false,
      },
      fetchEligibleCandidates: () => {
        throw new Error('Network timeout reading external OS');
      },
      resolveSourceTaskId: (c) => c.identity.sourceRecordId,
      resolveOccurrenceId: (c) => c.identity.occurrenceKey,
    });
    // Also test duplicate filtering inside an adapter
    const studyDup = createBuiltInStudyAdapter();
    reg.register({
      ...studyDup,
      adapterId: 'dup_os',
      fetchEligibleCandidates: (ctx) => {
        const base = studyDup.fetchEligibleCandidates(ctx);
        return {
          ...base,
          candidates: [...base.candidates, ...base.candidates],
        };
      },
    });
    reg.register(createBuiltInFinanceAdapter()); // empty queue (ok: true, 0 items)

    const report = reg.collectCandidatesIsolated(makeCtx());
    assert.equal(report.byAdapter.broken_os.status, 'fetch_failed');
    assert.match(report.byAdapter.broken_os.error ?? '', /Network timeout/);
    assert.equal(report.byAdapter.finance.status, 'empty');
    assert.equal(report.byAdapter.study.status, 'ok');
    assert.equal(report.byAdapter.dup_os.candidates.length, 1);
    assert.equal(report.duplicateKeysFiltered, 1);
    assert.deepEqual(report.failedAdapterIds, ['broken_os']);
  });
});
