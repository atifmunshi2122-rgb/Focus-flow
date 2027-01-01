import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSchema } from '../server/db.js';
import {
  dispatchAndTrackProgressionEvent,
  emitVerifiedProgressionEvent,
  getBlockedProgressionEvents,
  getPendingProgressionRetries,
  retryPendingProgressionEvents,
} from '../src/features/gamification/progressionDispatcher.ts';
import {
  buildStableProgressionEventId,
  type VerifiedProgressionEvent,
} from '../src/features/gamification/progressionEvents.ts';
import {
  loadUnifiedServerSnapshot,
  saveUnifiedServerSnapshot,
  type UnifiedServerHydrationSnapshot,
} from '../src/features/gamification/unified/unifiedRpgStore.ts';
import {
  activateServerDoubleXpBoost,
  loadUnifiedServerState,
  recordServerUnifiedEvent,
  syncLegacyAwardIntoUnifiedState,
} from '../server/unifiedRpgServerService.js';
import {
  awardAuthoritativeXP,
  getGamificationSnapshot,
} from '../server/gamificationService.ts';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function makeEmptyDb(userId: string): DatabaseSchema {
  return {
    users: [{ id: userId, name: 'Audit Tester', email: `${userId}@example.com`, createdAt: '2026-01-01T00:00:00.000Z' }],
    tasks: [],
    focusSessions: [],
    studyTopics: [],
    studyRevisions: [],
    studyGoals: [],
    studySessions: [],
    habits: [],
    bills: [],
    savingsGoals: [],
    transactions: [],
    envelopes: [],
    subscriptions: [],
    gamificationProfiles: [],
    xpTransactions: [],
    userSettings: [{ userId, timezone: 'UTC' }],
    unifiedRpgStates: {},
  } as unknown as DatabaseSchema;
}

function makeEpoch2Profile(uid: string, resetAtIso: string): UnifiedServerHydrationSnapshot {
  return {
    ownerUid: uid,
    progressionEpoch: 2,
    progressionResetAt: resetAtIso,
    progressionModelVersion: 'c2_policy_c_v1',
    overallXp: 0,
    overallLevel: 1,
    currentLevelXp: 0,
    levelXpRequired: 100,
    rankStageId: 'E_MINUS',
    rankTierId: 'E',
    rankStageOrder: 1,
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
      ownedItemIds: [],
    },
    quests: {},
    inventory: { ownedItemIds: [], equippedBySlot: {} },
    rpgState: {
      unlockedSkillIds: [],
      activeDungeon: { dungeonId: 'e_dungeon', tier: 'E', currentFloor: 0, maxClearedFloor: 0, clearedEventIds: [] },
      activeBoss: { bossId: 'boss_1', category: 'focus', name: 'Boss 1', maxHp: 100, currentHp: 100, phase: 'phase_1', defeated: false, appliedEventIds: [] },
      defeatedBossIds: [],
      legionSoldiers: [],
      relicInventory: {},
    },
    updatedAt: resetAtIso,
  };
}

test('Audit A: new post-reset task & habit recover from stale epoch 1 snapshot, while queued pre-reset event is discarded', async () => {
  const storage = createMemoryStorage();
  const prevLocalStorage = (globalThis as { localStorage?: Storage }).localStorage;
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { localStorage: Storage }).localStorage = storage;
  (globalThis as unknown as { window: { localStorage: Storage; dispatchEvent: () => boolean } }).window = {
    localStorage: storage,
    dispatchEvent: () => true,
  };

  try {
    const uid = 'audit_a_user';
    const resetAt = '2026-12-30T10:00:00.000Z';
    const afterReset = '2026-12-30T10:05:00.000Z';
    const beforeReset = '2026-12-30T09:00:00.000Z';

    // Seed stale cached snapshot epoch = 1
    saveUnifiedServerSnapshot(uid, { ...makeEpoch2Profile(uid, resetAt), progressionEpoch: 1 });

    // 1) New post-reset TASK_COMPLETED
    const seenTaskEpochs: number[] = [];
    const taskReport = await emitVerifiedProgressionEvent({
      ownerUid: uid,
      eventType: 'TASK_COMPLETED',
      sourceModule: 'tasks',
      sourceRecordId: 'task_post_reset_1',
      occurredAt: afterReset,
      evidence: { verified: true },
      awardXPFn: async (req) => {
        seenTaskEpochs.push(req.progressionEpoch ?? 1);
        if ((req.progressionEpoch ?? 1) < 2) {
          saveUnifiedServerSnapshot(uid, makeEpoch2Profile(uid, resetAt));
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
            progress: { totalXP: 0, level: 1, currentLevelXP: 0, nextLevelXP: 100, progressPercent: 0 },
            unlockedAchievements: [],
            transactions: [],
          };
        }
        return {
          awarded: true,
          alreadyAwarded: false,
          xpAdded: 20,
          previousLevel: 1,
          newLevel: 1,
          leveledUp: false,
          profile: {
            userId: uid,
            totalXP: 20,
            dailyXP: 20,
            weeklyXP: 20,
            monthlyXP: 20,
            level: 1,
            currentStreak: 1,
            longestStreak: 1,
            unlockedAchievementIds: [],
          },
          progress: { totalXP: 20, level: 1, currentLevelXP: 20, nextLevelXP: 100, progressPercent: 20 },
          unlockedAchievements: [],
          transactions: [],
        };
      },
      refreshProfileFn: async () => makeEpoch2Profile(uid, resetAt),
    });

    assert.deepEqual(seenTaskEpochs, [1, 2]);
    assert.equal(taskReport.studyRpg.awarded, true);
    assert.equal(loadUnifiedServerSnapshot(uid)?.progressionEpoch, 2);

    // 2) Reset cache back to epoch 1 to test Unified-only HABIT_COMPLETED recovery
    saveUnifiedServerSnapshot(uid, { ...makeEpoch2Profile(uid, resetAt), progressionEpoch: 1 });
    const seenHabitEpochs: number[] = [];
    await emitVerifiedProgressionEvent({
      ownerUid: uid,
      eventType: 'HABIT_COMPLETED',
      sourceModule: 'habits',
      sourceRecordId: 'habit_post_reset_1',
      occurredAt: afterReset,
      evidence: { verified: true, dateStr: '2026-12-30' },
      unifiedEventFn: async (ev) => {
        seenHabitEpochs.push(ev.progressionEpoch ?? 1);
        if ((ev.progressionEpoch ?? 1) < 2) {
          saveUnifiedServerSnapshot(uid, makeEpoch2Profile(uid, resetAt));
          return {
            ok: false,
            statusCode: 409,
            retryable: false,
            data: {
              status: 'stale_epoch',
              progressionEpoch: 2,
              xpAwarded: 0,
              coinsAwarded: 0,
              profile: makeEpoch2Profile(uid, resetAt),
            },
          };
        }
        return {
          ok: true,
          statusCode: 200,
          retryable: false,
          data: {
            status: 'applied',
            progressionEpoch: 2,
            xpAwarded: 15,
            coinsAwarded: 5,
            profile: { ...makeEpoch2Profile(uid, resetAt), overallXp: 15 },
          },
        };
      },
      refreshProfileFn: async () => makeEpoch2Profile(uid, resetAt),
    });

    assert.deepEqual(seenHabitEpochs, [1, 2]);
    assert.equal(loadUnifiedServerSnapshot(uid)?.overallXp, 15);

    // 3) Pre-reset queued event MUST NOT be upgraded even when snapshot is epoch 2
    const preResetTask: VerifiedProgressionEvent = {
      eventId: buildStableProgressionEventId('TASK_COMPLETED', uid, 'task_pre_reset_old'),
      ownerUid: uid,
      eventType: 'TASK_COMPLETED',
      sourceModule: 'tasks',
      sourceRecordId: 'task_pre_reset_old',
      occurredAt: beforeReset,
      evidence: { verified: true },
      progressionEpoch: 1,
      schemaVersion: 1,
    };
    await dispatchAndTrackProgressionEvent(preResetTask, async () => null);
    assert.equal(getPendingProgressionRetries(uid).length, 1);

    const retryEpochs: number[] = [];
    await retryPendingProgressionEvents(uid, {
      awardXPFn: async (req) => {
        retryEpochs.push(req.progressionEpoch ?? 1);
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
            totalXP: 15,
            dailyXP: 0,
            weeklyXP: 0,
            monthlyXP: 0,
            level: 1,
            currentStreak: 0,
            longestStreak: 0,
            unlockedAchievementIds: [],
          },
          progress: { totalXP: 15, level: 1, currentLevelXP: 15, nextLevelXP: 100, progressPercent: 15 },
          unlockedAchievements: [],
          transactions: [],
        };
      },
    });
    assert.deepEqual(retryEpochs, [1], 'Pre-reset queued event must never be upgraded to epoch 2');
    assert.equal(getPendingProgressionRetries(uid).length, 0, 'Pre-reset queued event must be discarded');
  } finally {
    (globalThis as { localStorage?: Storage }).localStorage = prevLocalStorage;
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('Audit B: syncLegacyAwardIntoUnifiedState recovers missed Unified mirror idempotently without double-minting', async () => {
  const uid = 'audit_b_user';
  const db = makeEmptyDb(uid);
  db.tasks.push({
    id: 't_b_1',
    userId: uid,
    title: 'Atomic mirror test',
    status: 'completed',
    priority: 'medium',
    createdAt: '2026-12-30T08:00:00.000Z',
    updatedAt: '2026-12-30T09:00:00.000Z',
  } as unknown as DatabaseSchema['tasks'][number]);

  const awardRes = awardAuthoritativeXP(db, uid, {
    eventId: 'task_t_b_1',
    source: 'task_completion',
    sourceId: 't_b_1',
  });
  assert.equal(awardRes.awarded, true);
  assert.ok(awardRes.xpAdded > 0);

  // First recovery call (simulating retry after earlier mirror failure)
  await syncLegacyAwardIntoUnifiedState(db, uid, {
    eventId: 'task_t_b_1',
    source: 'task_completion',
    sourceId: 't_b_1',
    authoritativeTotalXp: awardRes.profile.totalXP,
  });

  const afterFirst = await loadUnifiedServerState(db, uid);
  assert.equal(afterFirst.character.overallXp, awardRes.profile.totalXP);
  const coinsAfterFirst = afterFirst.wallet.balance;
  assert.ok(coinsAfterFirst > 0);

  // Second call must be strictly idempotent (no double XP, no double coins)
  await syncLegacyAwardIntoUnifiedState(db, uid, {
    eventId: 'task_t_b_1',
    source: 'task_completion',
    sourceId: 't_b_1',
    authoritativeTotalXp: awardRes.profile.totalXP,
  });

  const afterSecond = await loadUnifiedServerState(db, uid);
  assert.equal(afterSecond.character.overallXp, awardRes.profile.totalXP);
  assert.equal(afterSecond.wallet.balance, coinsAfterFirst);
});

test('Audit C: 5th Unified retry failure and >50 queue overflow move events to durable blocked dead-letter store', async () => {
  const storage = createMemoryStorage();
  const prevLocalStorage = (globalThis as { localStorage?: Storage }).localStorage;
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { localStorage: Storage }).localStorage = storage;
  (globalThis as unknown as { window: { localStorage: Storage; dispatchEvent: () => boolean } }).window = {
    localStorage: storage,
    dispatchEvent: () => true,
  };

  try {
    const uid = 'audit_c_user';
    const failDeliver = async () => ({
      ok: false,
      statusCode: 503,
      retryable: true,
      error: 'Service unavailable',
      data: null,
    });

    await emitVerifiedProgressionEvent({
      ownerUid: uid,
      eventType: 'HABIT_COMPLETED',
      sourceModule: 'habits',
      sourceRecordId: 'habit_fail_5',
      occurredAt: '2026-12-30T11:00:00.000Z',
      evidence: { verified: true, dateStr: '2026-12-30' },
      unifiedEventFn: failDeliver,
    });

    for (let i = 0; i < 4; i++) {
      await retryPendingProgressionEvents(uid, { unifiedEventFn: failDeliver });
    }

    assert.equal(getPendingProgressionRetries(uid).length, 0);
    const blocked = getBlockedProgressionEvents(uid);
    assert.equal(blocked.length, 1);
    assert.equal(blocked[0]?.unifiedStatus, 'blocked');
    assert.equal(blocked[0]?.event.sourceRecordId, 'habit_fail_5');

    // Overflow >50 items must archive oldest into blocked dead-letter instead of dropping
    for (let i = 0; i < 55; i++) {
      await emitVerifiedProgressionEvent({
        ownerUid: uid,
        eventType: 'HABIT_COMPLETED',
        sourceModule: 'habits',
        sourceRecordId: `habit_overflow_${i}`,
        occurredAt: '2026-12-30T11:00:00.000Z',
        evidence: { verified: true, dateStr: '2026-12-30' },
        unifiedEventFn: failDeliver,
      });
    }
    assert.equal(getPendingProgressionRetries(uid).length, 50);
    assert.ok(
      getBlockedProgressionEvents(uid).length >= 6,
      'Overflow events beyond MAX_RETRY_QUEUE must move to dead-letter store'
    );
  } finally {
    (globalThis as { localStorage?: Storage }).localStorage = prevLocalStorage;
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('Audit F: progressionResetAt scopes achievement metrics to post-reset activity only', () => {
  const uid = 'audit_f_user';
  const db = makeEmptyDb(uid);
  const resetAt = '2026-12-30T10:00:00.000Z';

  // Reset profile with progressionResetAt
  db.gamificationProfiles.push({
    userId: uid,
    totalXP: 0,
    dailyXP: 0,
    weeklyXP: 0,
    monthlyXP: 0,
    level: 1,
    currentStreak: 0,
    longestStreak: 0,
    unlockedAchievementIds: [],
    achievementUnlockedAt: {},
    lastXPResetDate: '2026-12-30',
    lastWeeklyResetDate: '2026-12-28',
    lastMonthlyResetDate: '2026-12',
    progressionResetAt: resetAt,
  } as unknown as DatabaseSchema['gamificationProfiles'][number]);

  // 10 pre-reset completed tasks (would unlock task_10 without reset scoping)
  for (let i = 0; i < 10; i++) {
    db.tasks.push({
      id: `pre_${i}`,
      userId: uid,
      title: `Pre task ${i}`,
      status: 'completed',
      priority: 'low',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    } as unknown as DatabaseSchema['tasks'][number]);
  }

  // 1 post-reset completed task
  db.tasks.push({
    id: 'post_1',
    userId: uid,
    title: 'Post reset task 1',
    status: 'completed',
    priority: 'medium',
    createdAt: '2026-12-30T10:05:00.000Z',
    updatedAt: '2026-12-30T10:06:00.000Z',
  } as unknown as DatabaseSchema['tasks'][number]);

  const awardRes = awardAuthoritativeXP(db, uid, {
    eventId: 'task_post_1',
    source: 'task_completion',
    sourceId: 'post_1',
  });
  assert.equal(awardRes.awarded, true);

  const snapshot = getGamificationSnapshot(db, uid);
  const task10 = snapshot.achievements.find((a) => a.id === 'getting_started');
  const firstStep = snapshot.achievements.find((a) => a.id === 'first_step');
  assert.equal(task10?.unlocked, false, 'Pre-reset tasks must not unlock getting_started');
  assert.equal(task10?.progress, 1, 'Post-reset task progress must be 1, not 11 or 0');
  assert.equal(firstStep?.unlocked, true, 'Post-reset task 1 should unlock first_step');
});

test('Audit D: 50m Pomodoro + 25m Double XP awards 75 XP via recordServerUnifiedEvent & routes are wired', async () => {
  const uid = 'audit_d_user';
  const db = makeEmptyDb(uid);

  await activateServerDoubleXpBoost(db, uid, 'charge_1');
  // Simulate 25 remaining Double XP minutes before the 50m Pomodoro ends
  const state = await loadUnifiedServerState(db, uid);
  state.doubleXpBoost!.remainingActiveMinutes = 25;

  db.focusSessions.push({
    id: 'pomo_50_1',
    userId: uid,
    mode: 'work',
    completed: true,
    serverVerified: true,
    durationMinutes: 50,
    startedAt: '2026-12-30T10:00:00.000Z',
    endedAt: '2026-12-30T10:50:00.000Z',
  } as unknown as DatabaseSchema['focusSessions'][number]);

  const res = await recordServerUnifiedEvent(db, uid, {
    eventId: 'focus_pomo_50_1',
    sourceKey: 'focus:pomo_50_1',
    ownerUid: uid,
    type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
    sourceRecordId: 'pomo_50_1',
    occurredAt: '2026-12-30T10:50:00.000Z',
    verified: true,
    progressionEpoch: 1,
  });

  assert.equal(res.status, 'applied');
  assert.equal(res.xpAwarded, 75, '50m Pomodoro with 25m Double XP must award 75 XP');

  const routesSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'server/routes/gamification.routes.ts'),
    'utf8'
  );
  const apiSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/lib/api.ts'),
    'utf8'
  );
  for (const route of [
    '/gamification/double-xp/activate',
    '/gamification/health/workout',
    '/gamification/health/quest',
    '/gamification/habits/daily-pool',
    '/gamification/pomodoro/daily-bonus',
    '/gamification/weekly-dungeon',
  ]) {
    assert.ok(routesSrc.includes(route), `Route ${route} must be wired`);
    assert.ok(apiSrc.includes(route), `Client API must call ${route}`);
  }
});
