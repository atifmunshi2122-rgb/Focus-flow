import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { StudySubject, StudyTopic } from '../src/types/study.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';
import {
  createInitialRotationState,
  resolveSequentialRotation,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import {
  applyMissionPolicyUpdate,
  buildMissionConfigurationSnapshot,
  CURRENT_MISSION_POLICY_VERSION,
  IsolatedUserPolicyStore,
  migrateOrRollbackPolicy,
  MISSION_POLICY_REGISTRY,
  replayHistoricalMissionDecision,
  validateMissionPolicyConfiguration,
} from '../src/features/dailyMissionEngine/engine/missionPolicyVersioning.ts';

function makeSources(overrides: Partial<RotationSourceDataset> = {}): RotationSourceDataset {
  const subj: StudySubject = {
    id: 'sub_CS101',
    userId: 'u_pol',
    code: 'CS101',
    name: 'CS101',
    tierId: 'tier1_sem3',
    totalSubtopics: 2,
    completedSubtopics: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const topic: StudyTopic = {
    id: 't_pol1',
    userId: 'u_pol',
    subjectCode: 'CS101',
    unit: 'Unit 1',
    topic: 'Dynamic Programming',
    subtopic: 'Memoization',
    priority: 'Medium',
    theory: false,
    practice: false,
    pyq: false,
    revisionCount: 0,
    rowIndex: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  return {
    userId: 'u_pol',
    todayStr: '2026-12-28',
    timezone: 'Asia/Kolkata',
    nowIso: '2026-12-28T09:00:00.000Z',
    studySubjects: [subj],
    studyTopics: [topic],
    studyPlanTasks: [],
    studyRevisions: [],
    habits: [],
    healthObjectives: [],
    capacityPolicy: { maxDailyMissions: 5, maxDailyMinutes: 120 },
    ...overrides,
  };
}

describe('Mission Policy Versioning & Configuration Integrity', () => {
  it('1. preserves historical policy versions and builds privacy-safe configuration snapshots', () => {
    assert.ok(MISSION_POLICY_REGISTRY['1.0.0']);
    assert.ok(MISSION_POLICY_REGISTRY['1.1.0']);
    assert.ok(MISSION_POLICY_REGISTRY[CURRENT_MISSION_POLICY_VERSION]);
    assert.equal(MISSION_POLICY_REGISTRY['1.0.0'].supportsGoalPrioritization, false);
    assert.equal(MISSION_POLICY_REGISTRY['2.0.0'].supportsGoalPrioritization, true);

    const state = createInitialRotationState('u_pol', '2026-12-28');
    const sources = makeSources();
    const snap = buildMissionConfigurationSnapshot({ state, sources });
    assert.equal(snap.policyVersion, CURRENT_MISSION_POLICY_VERSION);
    assert.equal(snap.ownerUserId, 'u_pol');
    assert.equal(snap.workloadLimits?.maxDailyMinutes, 120);
    assert.equal(snap.recurrenceContext.timezone, 'Asia/Kolkata');
    // Snapshot never embeds task titles or personal descriptions
    assert.equal(JSON.stringify(snap).includes('Dynamic Programming'), false);
  });

  it('2. validates configurations and rejects invalid versions, adapters, limits, cycles, and timezones', () => {
    const ok = validateMissionPolicyConfiguration({
      policyVersion: '2.0.0',
      osOrder: ['study', 'habit', 'health'],
      nextOsIndex: 0,
      capacityPolicy: { maxDailyMissions: 4, maxDailyMinutes: 60 },
      timezone: 'Asia/Kolkata',
      todayStr: '2026-12-28',
    });
    assert.equal(ok.valid, true);

    const invalid = validateMissionPolicyConfiguration({
      policyVersion: '9.9.9',
      osOrder: ['study', 'study'],
      nextOsIndex: 5,
      registeredAdapterIds: ['study'],
      osParticipation: {
        study: { enabled: true, pausedUntilDate: null, perOsSequenceCursor: 0 },
        habit: { enabled: true, pausedUntilDate: null, perOsSequenceCursor: 0 },
        health: { enabled: false, pausedUntilDate: null, perOsSequenceCursor: 0 },
      },
      capacityPolicy: { maxDailyMissions: 0, maxDailyMinutes: 2 },
      timezone: 'Invalid/Zone',
      todayStr: '28-12-2026',
      conflictingManualPriorities: [{ sourceKey: 'study:t1', priorities: ['high', 'low'] }],
      prerequisiteSourceKeys: { 'study:a': ['study:b'], 'study:b': ['study:a'] },
    });
    assert.equal(invalid.valid, false);
    assert.equal(invalid.errors.length >= 7, true);
  });

  it('3. applies policy updates safely: preserves active mission & recalculates pending queue when idle', () => {
    const sources = makeSources();
    const resolved = resolveSequentialRotation({
      currentState: createInitialRotationState('u_pol', '2026-12-28'),
      sources,
    });
    assert.ok(resolved.state.activePointer);

    // With active mission -> defers recalculation to next boundary, preserves active mission
    const withActive = applyMissionPolicyUpdate({
      state: resolved.state,
      sources,
      targetPolicyVersion: '2.0.0',
    });
    assert.equal(withActive.applied, true);
    assert.equal(withActive.activeMissionPreserved, true);
    assert.equal(withActive.recalculationTiming, 'deferred_to_next_boundary');

    // Without active mission -> recalculates pending queue immediately
    const idleState = createInitialRotationState('u_pol', '2026-12-28');
    const withoutActive = applyMissionPolicyUpdate({
      state: idleState,
      sources,
      targetPolicyVersion: '2.0.0',
    });
    assert.equal(withoutActive.applied, true);
    assert.equal(withoutActive.activeMissionPreserved, false);
    assert.equal(withoutActive.recalculationTiming, 'pending_queue_recalculated');
  });

  it('4. supports controlled policy migration and rollback without duplicating assignments or reversing rewards', () => {
    const state = {
      ...createInitialRotationState('u_pol', '2026-12-28'),
      completedOccurrences: { 'study:t_pol1:topic_stage:theory': '2026-12-28T08:00:00.000Z' },
      nextOsIndex: 1,
    };

    const upgraded = migrateOrRollbackPolicy({
      state,
      fromVersion: '1.0.0',
      toVersion: '2.0.0',
      nowIso: '2026-12-28T09:30:00.000Z',
    });
    assert.equal(upgraded.ok, true);
    assert.equal(upgraded.mode, 'upgrade');
    assert.equal(upgraded.preservedCompletedCount, 1);
    assert.equal(upgraded.replayedOldMissionsCount, 0);
    assert.equal(upgraded.rewardReversalsCount, 0);
    assert.equal(upgraded.state.nextOsIndex, 1);

    const rolledBack = migrateOrRollbackPolicy({
      state: upgraded.state,
      fromVersion: '2.0.0',
      toVersion: '1.1.0',
      nowIso: '2026-12-28T09:35:00.000Z',
    });
    assert.equal(rolledBack.ok, true);
    assert.equal(rolledBack.mode, 'rollback');
    assert.equal(rolledBack.preservedCompletedCount, 1);
    assert.equal(rolledBack.rewardReversalsCount, 0);
  });

  it('5. replays historical decisions strictly read-only and isolates configurations per user', () => {
    const sources = makeSources();
    const stateBefore = createInitialRotationState('u_pol', '2026-12-28');
    const snapshot = buildMissionConfigurationSnapshot({
      policyVersion: '1.1.0',
      state: stateBefore,
      sources,
    });
    const resolved = resolveSequentialRotation({ currentState: stateBefore, sources });
    const audit = resolved.state.selectionAuditLog![0];

    const replay = replayHistoricalMissionDecision({
      record: {
        assignmentCanonicalKey: resolved.state.activePointer!.canonicalKey,
        sourceTaskId: audit.sourceTaskId,
        occurrenceKey: audit.occurrenceKey,
        policyVersion: '1.1.0',
        configurationSnapshot: snapshot,
        cursorBefore: audit.cursorBefore,
        cursorAfter: audit.cursorAfter,
        sourceVersionsUsed: audit.sourceVersionsUsed ?? { study: 1, habit: 0, health: 0 },
        eligibleCandidates: audit.eligibleCandidates ?? [],
        excludedCandidates: audit.excludedCandidates,
        finalDecision: audit.finalDecision ?? 'study:t_pol1',
      },
      stateBefore,
      sources,
    });
    assert.equal(replay.readOnly, true);
    assert.equal(replay.mutatedState, false);
    assert.equal(replay.triggeredRewards, false);
    assert.equal(replay.policyVersion, '1.1.0');
    assert.equal(replay.finalDecision, 'study:t_pol1');
    assert.equal(replay.replayedPreviewDecision, 'study:t_pol1');

    // Cross-user configuration isolation
    const store = new IsolatedUserPolicyStore();
    assert.equal(store.saveSnapshot('u_pol', snapshot).ok, true);
    assert.equal(store.saveSnapshot('u_attacker', snapshot).ok, false);
    assert.equal(store.getSnapshot('u_attacker', 'u_pol').ok, false);
    assert.equal(store.getSnapshot('u_pol', 'u_pol').ok, true);
  });
});
