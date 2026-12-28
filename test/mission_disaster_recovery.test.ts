import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { StudySubject, StudyTopic } from '../src/types/study.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';
import {
  createInitialRotationState,
  resolveSequentialRotation,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import {
  applyExplicitSafeIntegrityRepairs,
  CompletionOutboxCoordinator,
  computeServerAuthoritativeOccurrenceDate,
  createMissionBackupBundle,
  migrateMissionAccountData,
  recalculateFutureOccurrencesAfterScheduleEdit,
  resolveServerAuthoritativeConflict,
  restoreMissionBackupBundle,
  runReadOnlyIntegrityAudit,
  SourceDeletionTombstoneRegistry,
} from '../src/features/dailyMissionEngine/engine/missionDisasterRecovery.ts';

function makeSources(overrides: Partial<RotationSourceDataset> = {}): RotationSourceDataset {
  const subj: StudySubject = {
    id: 'sub_CS101',
    userId: 'u_dr',
    code: 'CS101',
    name: 'CS101',
    tierId: 'tier1_sem3',
    totalSubtopics: 2,
    completedSubtopics: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const t1: StudyTopic = {
    id: 't_dr1',
    userId: 'u_dr',
    subjectCode: 'CS101',
    unit: 'Unit 1',
    topic: 'Backups',
    subtopic: 'Snapshots',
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
    userId: 'u_dr',
    todayStr: '2026-12-28',
    timezone: 'Asia/Kolkata',
    nowIso: '2026-12-28T09:00:00.000Z',
    studySubjects: [subj],
    studyTopics: [t1],
    studyPlanTasks: [],
    studyRevisions: [],
    habits: [],
    healthObjectives: [],
    ...overrides,
  };
}

describe('Mission Engine Data Integrity & Disaster Recovery', () => {
  it('1. prevents deleted task resurrection via deletion tombstones', () => {
    const tombstones = new SourceDeletionTombstoneRegistry();
    tombstones.recordDeletion({
      sourceOs: 'study',
      sourceRecordId: 't_del',
      reason: 'deleted',
      deletedAtIso: '2026-12-28T08:00:00.000Z',
      deletedRevision: 10,
    });

    const staleOfflineSync = [
      { id: 't_del', title: 'Deleted Task' },
      { id: 't_dr1', title: 'Live Task' },
    ];
    const filtered = tombstones.filterResurrectedRecords('study', staleOfflineSync);
    assert.deepEqual(
      filtered.map((x) => x.id),
      ['t_dr1']
    );
  });

  it('2. preserves historical occurrence IDs across schedule edits and recalculates only future occurrences', () => {
    const res = recalculateFutureOccurrencesAfterScheduleEdit({
      sourceOs: 'habit',
      sourceRecordId: 'h_1',
      completedOccurrences: {
        'habit:h_1:2026-12-26': '2026-12-26T10:00:00.000Z',
        'habit:h_1:2026-12-27': '2026-12-27T10:00:00.000Z',
      },
      futureCandidateDates: ['2026-12-27', '2026-12-28', '2026-12-30'],
      todayStr: '2026-12-28',
    });
    assert.equal(res.preservedCompletedKeys.length, 2);
    assert.deepEqual(res.nextEligibleDates, ['2026-12-28', '2026-12-30']);
  });

  it('3. recovers partial completion/reward outbox failures idempotently without duplicate rewards', () => {
    const outbox = new CompletionOutboxCoordinator();
    const sources = makeSources();
    const init = resolveSequentialRotation({
      currentState: createInitialRotationState('u_dr', '2026-12-28'),
      sources,
    });
    const dispatchedRewards: string[] = [];

    // Simulate XP succeeding while Coins fails transiently
    const partial = outbox.executeCompletionWithOutbox({
      currentState: init.state,
      canonicalKey: init.state.activePointer!.canonicalKey,
      sources,
      requestId: 'req_outbox_1',
      dispatchReward: (entry) => {
        if (entry.rewardKind === 'coins') {
          return { ok: false, error: 'Wallet timeout' };
        }
        dispatchedRewards.push(entry.outboxId);
        return { ok: true };
      },
    });
    assert.equal(partial.dispatchedCount, 1);
    assert.equal(partial.pendingRecoveryCount, 1);

    // Recover failed outbox entries -> only Coins retries; XP is NOT duplicated
    const recovered = outbox.recoverFailedOutboxEntries({
      nowIso: '2026-12-28T09:05:00.000Z',
      dispatchReward: (entry) => {
        dispatchedRewards.push(entry.outboxId);
        return { ok: true };
      },
    });
    assert.equal(recovered.recoveredCount, 1);
    assert.equal(recovered.remainingFailedCount, 0);
    assert.equal(dispatchedRewards.length, 2);

    // Replaying recovery does nothing (idempotent)
    const replay = outbox.recoverFailedOutboxEntries({
      nowIso: '2026-12-28T09:06:00.000Z',
      dispatchReward: (entry) => {
        dispatchedRewards.push(entry.outboxId);
        return { ok: true };
      },
    });
    assert.equal(replay.recoveredCount, 0);
    assert.equal(dispatchedRewards.length, 2);
  });

  it('4. resolves cross-device conflicts and enforces server-authoritative clock & schedule timezone', () => {
    const serverState = {
      ...createInitialRotationState('u_dr', '2026-12-28'),
      version: 5,
      nextOsIndex: 2,
      completedOccurrences: { 'study:t_dr1:topic_stage:theory': '2026-12-28T08:00:00.000Z' },
    };
    const staleClient = {
      ...createInitialRotationState('u_dr', '2026-12-28'),
      version: 2,
      nextOsIndex: 0,
      completedOccurrences: { 'habit:h_1:2026-12-28': '2026-12-28T08:30:00.000Z' },
    };

    const conflict = resolveServerAuthoritativeConflict({
      serverState,
      incomingClientState: staleClient,
    });
    assert.equal(conflict.accepted, false);
    assert.equal(conflict.state.nextOsIndex, 2); // Server cursor preserved
    // Valid completion from client still preserved
    assert.ok(conflict.state.completedOccurrences['habit:h_1:2026-12-28']);

    // Server clock + configured schedule timezone (e.g. UTC 2026-12-28T20:00Z is 2026-12-29 in Asia/Kolkata)
    const serverDate = new Date('2026-12-28T20:00:00.000Z');
    const istDay = computeServerAuthoritativeOccurrenceDate({
      serverNowDate: serverDate,
      scheduleTimezone: 'Asia/Kolkata',
    });
    const nyDay = computeServerAuthoritativeOccurrenceDate({
      serverNowDate: serverDate,
      scheduleTimezone: 'America/New_York',
    });
    assert.equal(istDay, '2026-12-29');
    assert.equal(nyDay, '2026-12-28');
  });

  it('5. supports backup, restore (clearing orphan active pointers), and account migration without replay', () => {
    const sources = makeSources();
    const resolved = resolveSequentialRotation({
      currentState: createInitialRotationState('u_dr', '2026-12-28'),
      sources,
    });
    const bundle = createMissionBackupBundle({
      state: {
        ...resolved.state,
        completedOccurrences: { 'habit:h_old:2026-12-27': '2026-12-27T10:00:00.000Z' },
      },
      sources,
    });

    // Restore when active source task was removed -> clears orphan pointer without replaying rewards
    const restored = restoreMissionBackupBundle({
      bundle,
      targetUserId: 'u_dr',
      liveSources: makeSources({ studyTopics: [] }),
    });
    assert.equal(restored.ok, true);
    assert.equal(restored.clearedOrphanActivePointer, true);
    assert.equal(restored.state.activePointer, null);
    assert.equal(restored.replayedOldAssignments, 0);
    assert.equal(restored.duplicatedRewards, 0);

    // Account migration remaps userId and preserves completions
    const migrated = migrateMissionAccountData({
      bundle,
      fromUserId: 'u_dr',
      toUserId: 'u_dr_new',
      targetSources: makeSources({ userId: 'u_dr_new' }),
    });
    assert.equal(migrated.ok, true);
    assert.equal(migrated.migratedState.userId, 'u_dr_new');
    assert.equal(migrated.preservedCompletions, 1);
  });

  it('6. runs read-only integrity audit without side effects and applies only explicitly approved safe repairs', () => {
    const sources = makeSources();
    const resolved = resolveSequentialRotation({
      currentState: createInitialRotationState('u_dr', '2026-12-28'),
      sources,
    });

    const brokenState = {
      ...resolved.state,
      nextOsIndex: 99,
    };
    const tombstones = new SourceDeletionTombstoneRegistry();
    tombstones.recordDeletion({
      sourceOs: 'study',
      sourceRecordId: 't_dr1',
      deletedAtIso: '2026-12-28T09:10:00.000Z',
      deletedRevision: 5,
    });

    const snapshotBefore = JSON.stringify(brokenState);
    const audit = runReadOnlyIntegrityAudit({
      state: brokenState,
      sources: makeSources({ studyTopics: [] }),
      tombstones,
    });
    assert.equal(audit.readOnly, true);
    assert.equal(audit.mutatedState, false);
    assert.equal(JSON.stringify(brokenState), snapshotBefore);
    assert.equal(audit.healthy, false);
    assert.equal(
      audit.findings.some((f) => f.code === 'cursor_inconsistency'),
      true
    );
    assert.equal(
      audit.findings.some((f) => f.code === 'stale_deletion_ref'),
      true
    );

    const repaired = applyExplicitSafeIntegrityRepairs({
      state: brokenState,
      sources: makeSources({ studyTopics: [] }),
      audit,
      approvedRepairCodes: ['cursor_inconsistency', 'stale_deletion_ref'],
    });
    assert.equal(repaired.state.nextOsIndex, 1);
    assert.equal(repaired.state.activePointer, null);
    assert.equal(repaired.repairedCodes.includes('cursor_inconsistency'), true);
  });
});
