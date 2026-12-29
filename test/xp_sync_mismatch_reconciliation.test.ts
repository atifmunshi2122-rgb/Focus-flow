import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMonotonicBaselineReconciliation,
  type BaselineSourceRecords,
} from '../server/gamificationBaselineService.ts';
import {
  computeVerifiedLegacyCoinCap,
  createDefaultRpgExtendedState,
  migrateServerLegacyHunterCoins,
} from '../server/unifiedRpgServerService.ts';
import {
  classifyReconcileError,
  executeCoalescedReconcile,
  validateReconcileResponse,
} from '../src/features/gamification/unified/reconcileClient.ts';
import { getUnifiedRpgViewModel } from '../src/features/gamification/unified/unifiedRpgViewModel.ts';
import {
  createDefaultUnifiedCharacterProgress,
  calculateUnifiedLevelProgress,
} from '../src/features/gamification/unified/unifiedRpgEngine.ts';
import { createDefaultCoinWallet } from '../src/features/gamification/unified/unifiedCoinWallet.ts';
import { createDefaultInventoryState } from '../src/features/gamification/unified/unifiedSystemsEngine.ts';
import { computeGamificationFromRealData } from '../src/features/gamification/realDataGamificationCore.ts';

function makeEmptyRecords(): BaselineSourceRecords {
  return {
    tasks: [],
    focusSessions: [],
    subjects: [],
    topics: [],
    studyPlanTasks: [],
    studyRevisions: [],
    studyGoals: [],
    habits: [],
    bills: [],
    savingsGoals: [],
    timezone: 'Asia/Kolkata',
  };
}

test('1-2 & 8. Reproduces 13,943 vs 13,978 (35 XP) mismatch and reconciles idempotently without minting fake coins', () => {
  const uid = 'u_mismatch_35';
  const baseRecords = makeEmptyRecords();

  // Build verified Firestore topics & focus sessions so authoritative baseline > 0
  for (let i = 0; i < 50; i += 1) {
    baseRecords.topics.push({
      id: `top_${i}`,
      subjectCode: 'CS',
      subtopic: `Topic ${i}`,
      theory: true,
      practice: true,
      updatedAt: '2026-12-20T10:30:00.000Z',
    } as any);
  }
  const expected = computeGamificationFromRealData({
    userId: uid,
    ...baseRecords,
  });
  const studyRpgXp = Math.floor(expected.profile.totalXP);
  assert.ok(studyRpgXp >= 100, `Expected positive Study RPG XP, got ${studyRpgXp}`);
  const laggingServerXp = studyRpgXp - 35; // Exact 35 XP lag

  const lvl = calculateUnifiedLevelProgress(laggingServerXp);
  const char = createDefaultUnifiedCharacterProgress(uid, { unifiedRpgEnabled: true });
  char.overallXp = laggingServerXp;
  char.overallLevel = lvl.overallLevel;
  const wallet = createDefaultCoinWallet(uid);
  wallet.balance = 45;
  wallet.totalEarned = 45;
  const existingUnifiedState = {
    schemaVersion: 1 as const,
    ownerUid: uid,
    character: char,
    wallet,
    quests: {},
    inventory: createDefaultInventoryState(),
    rpgState: createDefaultRpgExtendedState(),
    updatedAt: '2026-12-28T09:20:00.000Z',
  };

  // Before reconciliation: ViewModel detects the 35 XP SYNC MISMATCH (never hides it)
  const vmBefore = getUnifiedRpgViewModel({
    uid,
    authoritativeStudyXp: studyRpgXp,
    authoritativeHydrated: true,
    serverSnapshot: {
      ownerUid: uid,
      overallXp: laggingServerXp,
      overallLevel: lvl.overallLevel,
      currentLevelXp: lvl.currentLevelXp,
      levelXpRequired: lvl.levelXpRequired,
      progressPercent: lvl.progressPercent,
      rankStageId: char.currentStageId,
      rankTierId: 'E',
      rankStageOrder: 3,
      skillPointsTotal: 5,
      skillPointsSpent: 0,
      skillPointsAvailable: 5,
      eligibleForNextTrial: false,
      isMaxRankStage: false,
      nextStageRequirements: null,
      branchStats: char.branchStats,
      wallet: {
        balance: 45,
        totalEarned: 45,
        totalSpent: 0,
        migratedLegacyCoins: 0,
        legacyCoinsMigrated: false,
        maxAllowedLegacyCoins: 0,
        ownedItemIds: [],
      },
      quests: {},
      inventory: existingUnifiedState.inventory,
      updatedAt: '2026-12-28T09:20:00.000Z',
    },
    serverSnapshotVerified: true,
  });
  assert.equal(vmBefore.xpSyncMismatch, true);
  assert.equal(vmBefore.studyRpgXp! - vmBefore.serverXp!, 35);

  // Run monotonic baseline reconciliation
  const rec = computeMonotonicBaselineReconciliation({
    userId: uid,
    records: baseRecords,
    existingUnifiedState,
    existingProfile: {
      ...expected.profile,
      totalXP: laggingServerXp,
    },
  });
  assert.equal(rec.reconciled, true);
  assert.equal(rec.xpDelta, 35);
  assert.equal(rec.currentOverallXp, studyRpgXp);
  // Wallet balance must NOT have fake coins minted
  assert.equal(rec.nextUnifiedState?.wallet.balance, 45);

  // Idempotency: second reconciliation is a no-op
  const rec2 = computeMonotonicBaselineReconciliation({
    userId: uid,
    records: baseRecords,
    existingUnifiedState: rec.nextUnifiedState,
    existingProfile: rec.nextProfile,
  });
  assert.equal(rec2.reconciled, false);
  assert.equal(rec2.xpDelta, 0);
  assert.equal(rec2.currentOverallXp, studyRpgXp);

  // After reconciliation: ViewModel shows 0 mismatch
  const afterLvl = calculateUnifiedLevelProgress(rec.currentOverallXp);
  const vmAfter = getUnifiedRpgViewModel({
    uid,
    authoritativeStudyXp: studyRpgXp,
    authoritativeHydrated: true,
    serverSnapshot: {
      ...vmBefore,
      ownerUid: uid,
      overallXp: rec.currentOverallXp,
      overallLevel: afterLvl.overallLevel,
      currentLevelXp: afterLvl.currentLevelXp,
      levelXpRequired: afterLvl.levelXpRequired,
      progressPercent: afterLvl.progressPercent,
      rankStageId: rec.nextUnifiedState!.character.currentStageId,
      rankTierId: 'E',
      rankStageOrder: 3,
      skillPointsTotal: rec.nextUnifiedState!.character.skillPointsTotal,
      skillPointsSpent: 0,
      skillPointsAvailable: rec.nextUnifiedState!.character.skillPointsTotal,
      eligibleForNextTrial: false,
      isMaxRankStage: false,
      nextStageRequirements: null,
      branchStats: rec.nextUnifiedState!.character.branchStats,
      wallet: {
        balance: 45,
        totalEarned: 45,
        totalSpent: 0,
        migratedLegacyCoins: 0,
        legacyCoinsMigrated: false,
        maxAllowedLegacyCoins: 0,
        ownedItemIds: [],
      },
      quests: {},
      inventory: existingUnifiedState.inventory,
      updatedAt: rec.nextUnifiedState!.updatedAt,
    },
    serverSnapshotVerified: true,
  });
  assert.equal(vmAfter.xpSyncMismatch, false);
  assert.equal(vmAfter.serverXp, vmAfter.studyRpgXp);
});

test('7. Stale/empty source baseline never decreases newer server XP (13,978 preserved)', () => {
  const uid = 'u_stale_preserve';
  const char = createDefaultUnifiedCharacterProgress(uid, { unifiedRpgEnabled: true });
  char.overallXp = 13_978;
  const existingUnifiedState = {
    schemaVersion: 1 as const,
    ownerUid: uid,
    character: char,
    wallet: createDefaultCoinWallet(uid),
    quests: {},
    inventory: createDefaultInventoryState(),
    rpgState: createDefaultRpgExtendedState(),
    updatedAt: '2026-12-28T10:00:00.000Z',
  };

  const rec = computeMonotonicBaselineReconciliation({
    userId: uid,
    records: makeEmptyRecords(),
    existingUnifiedState,
    existingProfile: {
      userId: uid,
      totalXP: 13_978,
      level: 10,
      currentStreak: 0,
      longestStreak: 0,
      weeklyXP: 0,
      dailyXP: 0,
      unlockedAchievements: [],
      updatedAt: '2026-12-28T10:00:00.000Z',
    } as any,
  });
  assert.equal(rec.reconciled, false);
  assert.equal(rec.currentOverallXp, 13_978);
});

test('11. Legacy coin cap uses hydrated branchStats on cold-start empty DB arrays', () => {
  const uid = 'u_cold_cap';
  const char = createDefaultUnifiedCharacterProgress(uid, { unifiedRpgEnabled: true });
  char.branchStats.academic.topicsMastered = 263;
  char.branchStats.combat.verifiedFocusSessions = 47;
  char.branchStats.combat.tasksCompleted = 5;

  const coldDb = {
    studyTopics: [],
    focusSessions: [],
    tasks: [],
  } as any;

  const cap = computeVerifiedLegacyCoinCap(coldDb, uid, {
    schemaVersion: 1,
    ownerUid: uid,
    character: char,
    wallet: createDefaultCoinWallet(uid),
    quests: {},
    inventory: createDefaultInventoryState(),
    rpgState: createDefaultRpgExtendedState(),
    updatedAt: '2026-12-28T10:00:00.000Z',
  });
  // 47*25 + 263*20 + 5*10 = 6485, capped at 2500 ceiling
  assert.equal(cap, 2500);
});

test('12. Reconcile error classification: 401 auth, 403 UID mismatch, 409 conflict, 503 unavailable, parse, network, 500', () => {
  const authErr = Object.assign(new Error('Authentication required'), { status: 401, code: 'AUTH_REQUIRED' });
  assert.equal(classifyReconcileError(authErr).category, 'auth_required');

  const uidErr = Object.assign(new Error('Account ownership mismatch'), { status: 403, code: 'OWNERSHIP_MISMATCH' });
  assert.equal(classifyReconcileError(uidErr).category, 'ownership_mismatch');

  const conflictErr = Object.assign(new Error('Aborted due to conflict'), { status: 409, code: 'RECONCILIATION_CONFLICT' });
  assert.equal(classifyReconcileError(conflictErr).category, 'conflict');

  const unavailErr = Object.assign(new Error('Server state unavailable'), { status: 503, code: 'SERVER_STATE_UNAVAILABLE' });
  assert.equal(classifyReconcileError(unavailErr).category, 'server_unavailable');

  const parseErr = Object.assign(new Error('Failed to parse'), { code: 'API_PARSE_ERROR', category: 'PARSE' });
  assert.equal(classifyReconcileError(parseErr).category, 'invalid_response');

  const netErr = Object.assign(new Error('Failed to fetch'), { category: 'NETWORK' });
  assert.equal(classifyReconcileError(netErr).category, 'network_failed');

  const srvErr = Object.assign(new Error('Internal error'), { status: 500 });
  assert.equal(classifyReconcileError(srvErr).category, 'temporary_server_error');
});

test('13. Response validation rejects unexpected shapes & wrong UID, and coalesces concurrent clicks', async () => {
  assert.throws(() => validateReconcileResponse(null, 'uid_a'), /Unexpected empty/);
  assert.throws(() => validateReconcileResponse({ ok: true }, 'uid_a'), /Unexpected reconciliation payload/);
  assert.throws(
    () =>
      validateReconcileResponse(
        {
          reconciled: true,
          xpDelta: 35,
          previousOverallXp: 13943,
          currentOverallXp: 13978,
          authoritativeBaselineXp: 13978,
          profile: { ownerUid: 'uid_other' },
        },
        'uid_a'
      ),
    /does not match authenticated user/
  );

  // Concurrent clicks share one in-flight request; retry after temporary failure succeeds
  const inFlight = new Map<string, Promise<any>>();
  const failingFetcher = async () => {
    throw Object.assign(new Error('Unavailable'), { status: 503 });
  };
  await assert.rejects(() => executeCoalescedReconcile(inFlight, 'uid_a', failingFetcher), /Unavailable/);
  assert.equal(inFlight.size, 0);

  let okCalls = 0;
  const slowOkFetcher = async () => {
    okCalls += 1;
    await new Promise((r) => setTimeout(r, 10));
    return {
      reconciled: true,
      xpDelta: 35,
      previousOverallXp: 13943,
      currentOverallXp: 13978,
      authoritativeBaselineXp: 13978,
      profile: { ownerUid: 'uid_a' },
    };
  };
  const [r1, r2] = await Promise.all([
    executeCoalescedReconcile(inFlight, 'uid_a', slowOkFetcher),
    executeCoalescedReconcile(inFlight, 'uid_a', slowOkFetcher),
  ]);
  assert.equal(okCalls, 1);
  assert.equal(r1.currentOverallXp, 13978);
  assert.equal(r2.currentOverallXp, 13978);
  assert.equal(inFlight.size, 0);
});

test('14. Account switching isolates in-flight reconciliation by UID', async () => {
  const inFlight = new Map<string, Promise<any>>();
  const [a, b] = await Promise.all([
    executeCoalescedReconcile(inFlight, 'uid_1', async () => ({
      reconciled: false,
      xpDelta: 0,
      previousOverallXp: 100,
      currentOverallXp: 100,
      authoritativeBaselineXp: 100,
      profile: { ownerUid: 'uid_1' },
    })),
    executeCoalescedReconcile(inFlight, 'uid_2', async () => ({
      reconciled: true,
      xpDelta: 35,
      previousOverallXp: 13943,
      currentOverallXp: 13978,
      authoritativeBaselineXp: 13978,
      profile: { ownerUid: 'uid_2' },
    })),
  ]);
  assert.equal(a.profile?.ownerUid, 'uid_1');
  assert.equal(b.profile?.ownerUid, 'uid_2');
});

test('15. Legacy coin import count=0 does not mark migrated or destroy unverified local coins', async () => {
  const uid = 'u_legacy_zero';
  const db = {
    studyTopics: [],
    focusSessions: [],
    tasks: [],
    gamificationProfiles: [],
    unifiedRpgStates: {},
  } as any;
  const res = await migrateServerLegacyHunterCoins(db, uid, 0);
  assert.equal(res.applied, false);
  assert.equal(res.wallet.legacyCoinsMigrated, false);
  assert.equal(res.wallet.balance, 0);
});

test('16. Guest/demo UID consistency: usr_atif_default, guest_*, and default_user are non-durable and guest-gated', async () => {
  const { isDurableFirebaseUserId } = await import('../server/gamificationFirestoreStore.ts');
  const { isGuestOrEmptyUid } = await import(
    '../src/features/gamification/systemPopup/popupEligibility.ts'
  );

  for (const id of ['usr_atif_default', 'default_user', 'usr_guest', 'guest_abc', 'gst_123', '']) {
    assert.equal(isDurableFirebaseUserId(id), false, `${id} must NOT be durable`);
    assert.equal(isGuestOrEmptyUid(id), true, `${id} must be treated as guest`);
  }
  assert.equal(isDurableFirebaseUserId('firebase_uid_real_123'), true);
  assert.equal(isGuestOrEmptyUid('firebase_uid_real_123'), false);
});
