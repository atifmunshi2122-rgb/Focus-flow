import test from 'node:test';
import assert from 'node:assert/strict';
import {
  completeRotationOccurrenceAndAdvance,
  createInitialRotationState,
  doesCanonicalKeyExistInSources,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import {
  getServerRotationState,
  syncServerSequentialRotation,
} from '../server/dailyMissionRotationService.ts';
import {
  createDefaultSystemPopupState,
  queuePendingOfflineActivity,
  ensureCurrentPeriodQuests,
  saveSystemPopupState,
} from '../src/features/gamification/systemPopup/systemPopupStore.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';

function makeSources(): RotationSourceDataset {
  return {
    userId: 'u_audit',
    todayStr: '2026-10-12',
    timezone: 'Asia/Kolkata',
    nowIso: '2026-10-12T10:00:00Z',
    studySubjects: [
      { id: 's1', userId: 'u_audit', code: 'CS101', name: 'Algorithms', tierId: 't1', totalSubtopics: 1, completedSubtopics: 0, createdAt: '', updatedAt: '' },
    ],
    studyTopics: [
      {
        id: 't_real',
        userId: 'u_audit',
        subjectCode: 'CS101',
        unit: 'U1',
        topic: 'DP',
        subtopic: 'Memo',
        priority: 'High',
        theory: false,
        practice: false,
        pyq: false,
        revisionCount: 0,
        rowIndex: 1,
        createdAt: '',
        updatedAt: '',
      },
    ],
    habits: [
      { id: 'h_real', userId: 'u_audit', title: 'Read 10 pages', frequency: 'daily', completedDates: [] } as any,
    ],
    healthObjectives: [],
  };
}

test('1. /complete rejects unknown or nonexistent canonicalKey', () => {
  const sources = makeSources();
  const state = createInitialRotationState('u_audit', '2026-10-12');

  assert.equal(doesCanonicalKeyExistInSources('study:nonexistent_id:theory', sources), false);
  assert.equal(doesCanonicalKeyExistInSources('study:t_real:theory', sources), true);

  const res = completeRotationOccurrenceAndAdvance({
    currentState: state,
    canonicalKey: 'study:nonexistent_id:theory',
    sources,
    sourceConfirmedCompleted: false,
  });
  assert.equal(res.changed, false);
  assert.equal(res.state.completedOccurrences['study:nonexistent_id:theory'], undefined);
});

test('2. /sync strips unverified clientState.completedOccurrences tombstones', async () => {
  const sources = makeSources();
  const fakeClient = createInitialRotationState('u_audit', '2026-10-12');
  // Client tries to smuggle an incomplete occurrence and a nonexistent occurrence as completed
  fakeClient.completedOccurrences['study:t_real:topic_stage:theory'] = '2026-10-12T09:00:00Z';
  fakeClient.completedOccurrences['habit:fake_habit:2026-10-12'] = '2026-10-12T09:00:00Z';

  const synced = await syncServerSequentialRotation({
    userId: 'u_audit',
    todayStr: '2026-10-12',
    timezone: 'Asia/Kolkata',
    clientState: fakeClient,
    sourcesOverride: sources,
  });

  assert.equal(synced.result.state.completedOccurrences['study:t_real:topic_stage:theory'], undefined);
  assert.equal(synced.result.state.completedOccurrences['habit:fake_habit:2026-10-12'], undefined);
});

test('3. Health active mission reports client_local verificationSource', async () => {
  const sources: RotationSourceDataset = {
    userId: 'u_health_only',
    todayStr: '2026-10-12',
    timezone: 'Asia/Kolkata',
    nowIso: '2026-10-12T10:00:00Z',
    studySubjects: [],
    studyTopics: [],
    habits: [],
    healthObjectives: [
      {
        id: 'hlth_1',
        userId: 'u_health_only',
        kind: 'health',
        title: 'Mobility',
        schedule: 'daily',
        completedDates: [],
        createdAt: '',
        updatedAt: '',
      },
    ],
  };

  const synced = await syncServerSequentialRotation({
    userId: 'u_health_only',
    todayStr: '2026-10-12',
    timezone: 'Asia/Kolkata',
    sourcesOverride: sources,
  });
  assert.equal(synced.result.activeMission?.category, 'health');
  assert.equal(synced.verificationSource, 'client_local');
});

test('4. Durable Firebase user refuses volatile memory fallback in production when Admin creds missing', async () => {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await assert.rejects(
      () => getServerRotationState('firebase_uid_durable_123456', '2026-10-12'),
      /Firebase Admin credentials are required/
    );
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});

test('5. Rollover bounds popup queue and prunes expired quests beyond retention limit', () => {
  const base = createDefaultSystemPopupState('u_roll');
  base.lastDailyKey = '2026-10-11';
  base.queue = Array.from({ length: 25 }, (_, i) => ({
    id: `q_old_${i}`,
    dedupeKey: `dk_${i}`,
    kind: 'SYSTEM_ROLLOVER' as const,
    header: 'SYSTEM',
    title: `Old ${i}`,
    description: 'Old',
    important: true,
    createdAt: '2026-10-11T00:00:00Z',
  }));
  base.quests = Array.from({ length: 30 }, (_, i) => ({
    id: `exp_${i}`,
    title: `Expired ${i}`,
    description: 'Old quest',
    cadence: 'daily' as const,
    category: 'focus' as const,
    status: 'expired' as const,
    objectives: [],
    rewardXP: 10,
    periodKey: '2026-10-10',
    sourceKey: 'focus',
    progress: 0,
    target: 1,
    createdAt: '2026-10-10T00:00:00Z',
  }));

  const rolled = ensureCurrentPeriodQuests(
    base,
    '2026-10-12T08:00:00+05:30',
    'Asia/Kolkata'
  );
  assert.equal(rolled.rolledOver, true);
  assert.ok(rolled.state.queue.length <= 25);
  const expiredRemaining = rolled.state.quests.filter((q) => q.status === 'expired');
  assert.ok(expiredRemaining.length <= 20);
});

test('6. Offline XP pendingOfflineSources queues deterministically for replay', () => {
  const uid = 'u_offline_xp';
  saveSystemPopupState(createDefaultSystemPopupState(uid));
  const after = queuePendingOfflineActivity(uid, 'task_complete', 'task_99');
  assert.ok(after.pendingOfflineSources?.includes('task_complete:task_99'));
});
