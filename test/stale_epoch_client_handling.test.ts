import './test_bootstrap.ts';
import assert from 'node:assert/strict';
import test from 'node:test';

const lsMap = new Map<string, string>();
if (typeof globalThis.window === 'undefined') {
  Object.defineProperty(globalThis, 'window', {
    value: {
      localStorage: {
        getItem: (k: string) => lsMap.get(k) ?? null,
        setItem: (k: string, v: string) => {
          lsMap.set(k, String(v));
        },
        removeItem: (k: string) => {
          lsMap.delete(k);
        },
        clear: () => {
          lsMap.clear();
        },
      },
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
      matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
      location: { pathname: '/', search: '', hash: '', href: 'http://localhost:3000/' },
      history: { replaceState: () => {}, pushState: () => {} },
    },
    configurable: true,
  });
}
if (typeof globalThis.localStorage === 'undefined') {
  Object.defineProperty(globalThis, 'localStorage', {
    value: globalThis.window.localStorage,
    configurable: true,
  });
}

import { api } from '../src/lib/api.ts';
import {
  getPendingProgressionRetries,
  dispatchAndTrackProgressionEvent,
  retryPendingProgressionEvents,
} from '../src/features/gamification/progressionDispatcher.ts';
import {
  mapProgressionEventToStudyRpgAward,
  processStudyRpgProgressionEvent,
} from '../src/features/gamification/studyRpgConsumer.ts';
import {
  mapVerifiedEventToUnifiedEvent,
  saveUnifiedServerSnapshot,
  type UnifiedServerHydrationSnapshot,
} from '../src/features/gamification/unified/unifiedRpgStore.ts';
import {
  loadSystemPopupState,
  queuePendingOfflineActivity,
} from '../src/features/gamification/systemPopup/systemPopupStore.ts';
import type { VerifiedProgressionEvent } from '../src/features/gamification/progressionEvents.ts';

function makeSnapshot(uid: string, epoch: number, xp: number): UnifiedServerHydrationSnapshot {
  return {
    ownerUid: uid,
    progressionEpoch: epoch,
    overallXp: xp,
    overallLevel: xp === 0 ? 1 : 10,
    currentLevelXp: 0,
    levelXpRequired: 100,
    progressPercent: 0,
    rankStageId: xp === 0 ? 'E_MINUS' : 'D_MINUS',
    rankTierId: xp === 0 ? 'E' : 'D',
    rankStageOrder: xp === 0 ? 1 : 4,
    skillPointsTotal: 0,
    skillPointsSpent: 0,
    skillPointsAvailable: 0,
    eligibleForNextTrial: false,
    isMaxRankStage: false,
    nextStageRequirements: null,
    branchStats: {
      academic: { topicsMastered: 0, revisionsCompleted: 0, goalsCompleted: 0, studySessionsCompleted: 0 },
      combat: { verifiedFocusSessions: 0, verifiedFocusMinutes: 0, tasksCompleted: 0, habitsCompleted: 0, streakMilestones: 0 },
    },
    wallet: {
      balance: 0,
      totalEarned: 0,
      totalSpent: 0,
      migratedLegacyCoins: 0,
      legacyCoinsMigrated: false,
      maxAllowedLegacyCoins: 0,
      ownedItemIds: [],
    },
    quests: {},
    inventory: { ownedItemIds: [], equippedCosmeticIds: [] } as unknown as UnifiedServerHydrationSnapshot['inventory'],
    rpgState: {} as unknown as UnifiedServerHydrationSnapshot['rpgState'],
    updatedAt: '2026-12-31T00:00:00.000Z',
  };
}

test('1. Old queued events are NEVER silently assigned current post-reset progressionEpoch', () => {
  const uid = 'auth_epoch_no_upgrade';
  saveUnifiedServerSnapshot(uid, makeSnapshot(uid, 2, 0));

  const legacyQueuedEvent: VerifiedProgressionEvent = {
    schemaVersion: 1,
    eventId: 'task:legacy_1',
    eventType: 'TASK_COMPLETED',
    sourceModule: 'tasks',
    sourceRecordId: 'legacy_1',
    ownerUid: uid,
    occurredAt: '2026-12-30T10:00:00.000Z',
    evidence: { verified: true, title: 'Legacy Task' },
    // Notice progressionEpoch is missing (queued before epoch tracking or at epoch 1)
  };

  const awardReq = mapProgressionEventToStudyRpgAward(legacyQueuedEvent);
  assert.equal(awardReq?.progressionEpoch, 1, 'Legacy queued event must NOT be upgraded to snapshot epoch 2');

  const unifiedEv = mapVerifiedEventToUnifiedEvent(legacyQueuedEvent);
  assert.equal(unifiedEv?.progressionEpoch, undefined, 'Legacy queued unified event must NOT be upgraded to snapshot epoch 2');
});

test('2. api.awardXP() handles HTTP 409 stale_epoch without re-queueing, while network error stays retryable', async () => {
  const origFetch = globalThis.fetch;
  try {
    // 409 stale_epoch -> returns staleEpoch: true, removes from pendingOfflineSources
    queuePendingOfflineActivity(null, 'focus_session', 'sess_409');
    assert.ok(loadSystemPopupState(null).pendingOfflineSources?.includes('focus_session:sess_409'));

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          awarded: false,
          status: 'stale_epoch',
          reason: 'stale_or_missing_progression_epoch',
          progressionEpoch: 2,
          xpAdded: 0,
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const res409 = await api.awardXP({
      eventId: 'focus_sess_409',
      source: 'focus_session',
      sourceId: 'sess_409',
      progressionEpoch: 1,
    });
    assert.ok(res409);
    assert.equal(res409.staleEpoch, true);
    assert.equal(res409.status, 'stale_epoch');
    assert.equal(res409.awarded, false);
    assert.equal(
      loadSystemPopupState(null).pendingOfflineSources?.includes('focus_session:sess_409'),
      false,
      '409 stale_epoch must permanently remove item from pendingOfflineSources'
    );

    // Network failure -> returns null and queues item in pendingOfflineSources for retry
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;

    const resNet = await api.awardXP({
      eventId: 'focus_sess_net',
      source: 'focus_session',
      sourceId: 'sess_net',
      progressionEpoch: 2,
    });
    assert.equal(resNet, null);
    assert.equal(
      loadSystemPopupState(null).pendingOfflineSources?.includes('focus_session:sess_net'),
      true,
      'Network failure must remain retryable in pendingOfflineSources'
    );
    assert.equal(
      loadSystemPopupState(null).pendingOfflineSourceEpochs?.['focus_session:sess_net'],
      2
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('3. dispatchAndTrackProgressionEvent & retryPendingProgressionEvents handle stale_epoch consistently across legacy and unified paths', async () => {
  const uid = 'auth_dispatcher_stale_epoch';
  saveUnifiedServerSnapshot(uid, makeSnapshot(uid, 2, 0));

  const preResetTask: VerifiedProgressionEvent = {
    schemaVersion: 1,
    eventId: 'task_pre_reset_epoch1',
    eventType: 'TASK_COMPLETED',
    sourceModule: 'tasks',
    sourceRecordId: 'task_pre_1',
    ownerUid: uid,
    occurredAt: '2026-12-30T11:00:00.000Z',
    evidence: { verified: true, title: 'Old Task' },
    progressionEpoch: 1,
  };

  // First simulate transient network failure so it enters ff_progression_retry_queue_v1_<uid>
  await dispatchAndTrackProgressionEvent(preResetTask, async () => null);
  assert.equal(getPendingProgressionRetries(uid).length, 1);

  // Now simulate reconnect after reset where /gamification/award returns stale_epoch:
  // retryPendingProgressionEvents must permanently remove it and NOT fall back to unifiedEventFn.
  let unifiedFallbackCalled = false;
  const retryRes = await retryPendingProgressionEvents(uid, {
    awardXPFn: async (req) => {
      assert.equal(req.progressionEpoch, 1, 'Retry must preserve original epoch 1');
      return {
        awarded: false,
        alreadyAwarded: false,
        staleEpoch: true,
        status: 'stale_epoch',
        progressionEpoch: 2,
        xpAdded: 0,
        previousLevel: 1,
        newLevel: 1,
        leveledUp: false,
        profile: {
          userId: uid,
          totalXP: 0,
          dailyXP: 0,
          weeklyXP: 0,
          monthlyXP: 0,
          level: 1,
          currentStreak: 0,
          longestStreak: 0,
          unlockedAchievementIds: [],
        },
        progress: {
          totalXP: 0,
          level: 1,
          currentLevelXP: 0,
          nextLevelXP: 100,
          progressPercent: 0,
        },
        unlockedAchievements: [],
        transactions: [],
      };
    },
    unifiedEventFn: async () => {
      unifiedFallbackCalled = true;
      return { ok: false, statusCode: 409, retryable: false, data: null };
    },
  });

  assert.equal(retryRes.resolved, 1);
  assert.equal(retryRes.remaining, 0, 'Stale-epoch item must be removed from retry queue');
  assert.equal(unifiedFallbackCalled, false, 'Must not fall back to unifiedEventFn after stale_epoch');

  // Also verify processStudyRpgProgressionEvent directly does not mark stale_epoch as awarded
  const directRes = await processStudyRpgProgressionEvent(preResetTask, async () => ({
    awarded: false,
    alreadyAwarded: false,
    staleEpoch: true,
    status: 'stale_epoch',
    xpAdded: 0,
    previousLevel: 1,
    newLevel: 1,
    leveledUp: false,
    profile: {
      userId: uid,
      totalXP: 0,
      dailyXP: 0,
      weeklyXP: 0,
      monthlyXP: 0,
      level: 1,
      currentStreak: 0,
      longestStreak: 0,
      unlockedAchievementIds: [],
    },
    progress: { totalXP: 0, level: 1, currentLevelXP: 0, nextLevelXP: 100, progressPercent: 0 },
    unlockedAchievements: [],
    transactions: [],
  }));
  assert.equal(directRes.ok, true);
  assert.equal(directRes.awarded, false);
  assert.equal(directRes.reason, 'stale_epoch');
});
