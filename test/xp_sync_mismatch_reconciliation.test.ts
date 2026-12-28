import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMonotonicBaselineReconciliation,
  type BaselineSourceRecords,
} from '../server/gamificationBaselineService.ts';
import {
  computeVerifiedLegacyCoinCap,
  createDefaultRpgExtendedState,
} from '../server/unifiedRpgServerService.ts';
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
