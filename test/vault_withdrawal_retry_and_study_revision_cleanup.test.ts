import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearPendingWithdrawAttempt,
  hasConfirmedWithdrawalRequest,
  isDefinitiveWithdrawalRejection,
  loadPendingWithdrawAttempt,
  savePendingWithdrawAttempt,
} from '../src/lib/vaultWithdrawalRetry.ts';
import { adaptStudyToMissions } from '../src/features/dailyMissionEngine/adapters/studyAdapter.ts';
import type { StudyRevision, StudyTopic } from '../src/types/study.ts';
import type { VaultWithdrawalRequest } from '../src/types/vault.ts';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

test('Couple Vault withdrawal retry: persists requestId across modal reopen after network timeout and clears only when confirmed or definitively rejected', () => {
  const storage = createMemoryStorage();
  const uid = 'user_partner_a';
  const vaultId = 'vault_123';

  savePendingWithdrawAttempt(
    uid,
    vaultId,
    {
      requestId: 'wdr_1700000000_abc123',
      amountInput: '500',
      reason: 'Flight deposit',
      updatedAt: '2027-01-01T10:00:00.000Z',
    },
    storage
  );

  // Ambiguous failures (network timeout, 504, 408, 429) must NOT clear the pending requestId
  assert.equal(isDefinitiveWithdrawalRejection(new Error('Network timeout')), false);
  assert.equal(isDefinitiveWithdrawalRejection({ status: 504 }), false);
  assert.equal(isDefinitiveWithdrawalRejection({ status: 408 }), false);
  assert.equal(isDefinitiveWithdrawalRejection({ status: 429 }), false);

  // Definitive client rejections (400, 403, 404, 409) can safely clear it
  assert.equal(isDefinitiveWithdrawalRejection({ status: 400 }), true);
  assert.equal(isDefinitiveWithdrawalRejection({ status: 403 }), true);
  assert.equal(isDefinitiveWithdrawalRejection({ status: 404 }), true);
  assert.equal(isDefinitiveWithdrawalRejection({ status: 409 }), true);

  // Reopening modal before server confirmation loads the same requestId
  const loaded = loadPendingWithdrawAttempt(uid, vaultId, storage);
  assert.equal(loaded?.requestId, 'wdr_1700000000_abc123');
  assert.equal(loaded?.amountInput, '500');
  assert.equal(loaded?.reason, 'Flight deposit');

  // Once summary confirms the server actually saved that requestId, we can safely clear it
  const serverReqs: VaultWithdrawalRequest[] = [
    {
      id: 'vwdr_hash',
      vaultId,
      amountPaise: 50000,
      currency: 'INR',
      requestedByUid: uid,
      requestedByName: 'Partner A',
      status: 'pending',
      createdAt: '2027-01-01T10:00:01.000Z',
      updatedAt: '2027-01-01T10:00:01.000Z',
      requestId: 'wdr_1700000000_abc123',
    },
  ];
  assert.equal(hasConfirmedWithdrawalRequest(serverReqs, loaded?.requestId), true);
  clearPendingWithdrawAttempt(uid, vaultId, storage);
  assert.equal(loadPendingWithdrawAttempt(uid, vaultId, storage), null);
});

test('Study mission adapter excludes scheduled revisions whose linked topic was deleted', () => {
  const activeTopic: StudyTopic = {
    id: 'topic_active',
    userId: 'user_1',
    subjectCode: 'PHY101',
    unit: 'Unit 1',
    topic: 'Kinematics',
    subtopic: 'Motion',
    priority: 'Medium',
    theory: false,
    practice: false,
    pyq: false,
    revisionCount: 1,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  };

  const deletedTopic: StudyTopic = {
    ...activeTopic,
    id: 'topic_deleted',
    topic: 'Deleted Topic',
    deletedAt: '2027-01-01T09:00:00.000Z',
  };

  const activeRevision: StudyRevision = {
    id: 'rev_active',
    userId: 'user_1',
    topicId: 'topic_active',
    topicTitle: 'Kinematics',
    subjectCode: 'PHY101',
    intervalDays: 3,
    repetition: 1,
    lastStudiedAt: '2026-12-29',
    nextRevisionAt: '2027-01-01',
    difficulty: 'medium',
    status: 'due',
    createdAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
  };

  const orphanedRevisionFromDeletedTopic: StudyRevision = {
    ...activeRevision,
    id: 'rev_orphaned_deleted',
    topicId: 'topic_deleted',
    topicTitle: 'Deleted Topic',
  };

  const orphanedRevisionFromMissingTopic: StudyRevision = {
    ...activeRevision,
    id: 'rev_orphaned_missing',
    topicId: 'topic_not_in_list',
    topicTitle: 'Removed Topic',
  };

  const missions = adaptStudyToMissions({
    userId: 'user_1',
    todayStr: '2027-01-01',
    timezone: 'UTC',
    studyTopics: [activeTopic, deletedTopic],
    studyRevisions: [activeRevision, orphanedRevisionFromDeletedTopic, orphanedRevisionFromMissingTopic],
    includeUnscheduledHighPriorityTopics: false,
  });

  assert.deepEqual(
    missions.filter((m) => m.sourceType === 'study_revision').map((m) => m.sourceId),
    ['rev_active']
  );
  assert.equal(missions.some((m) => m.sourceId === 'topic_deleted'), false);

  // Even when all topics were deleted (studyTopics === []), orphaned revisions must not surface
  const missionsWhenAllTopicsDeleted = adaptStudyToMissions({
    userId: 'user_1',
    todayStr: '2027-01-01',
    timezone: 'UTC',
    studyTopics: [],
    studyRevisions: [orphanedRevisionFromMissingTopic],
    includeUnscheduledHighPriorityTopics: false,
  });
  assert.deepEqual(missionsWhenAllTopicsDeleted, []);
});
