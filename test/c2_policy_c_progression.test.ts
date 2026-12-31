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

import {
  applyPolicyCXpAward,
  applyUnifiedActivityOnce,
  buildC2LevelProgress,
  computeBigIntProgressPercent,
  createDefaultUnifiedCharacterProgress,
  formatXpDisplay,
  getC2TotalXpForLevelBigInt,
  getC2XpForLevelGap,
  getC2XpForLevelGapBigInt,
  MAX_SAFE_BIGINT,
  parseSafeBigInt,
} from '../src/features/gamification/unified/unifiedRpgEngine.ts';
import { C2_POLICY_C_MODEL_VERSION } from '../src/features/gamification/unified/unifiedRpgTypes.ts';
import {
  cacheMemoryUnifiedState,
  clearMemoryUnifiedStatesForTests,
  loadUnifiedServerState,
  recordServerUnifiedEvent,
  recordServerXpLedgerEvent,
} from '../server/unifiedRpgServerService.ts';
import { computeMonotonicBaselineReconciliation } from '../server/gamificationBaselineService.ts';
import { buildUserAchievements } from '../server/gamificationService.ts';
import type { DatabaseSchema } from '../server/db.ts';

function makeInMemoryDb(initialDoc: Record<string, unknown>): DatabaseSchema {
  let doc: Record<string, unknown> | null = initialDoc;
  return {
    users: [],
    gamificationProfiles: [],
    focusSessions: [],
    tasks: [{ id: 't_c2_1', userId: 'u_c2', title: 'C2 Task', status: 'completed' }],
    studyTopics: [],
    studySessions: [],
    habits: [],
    userSettings: [],
    getGamificationState: async () => doc,
    saveGamificationState: async (_uid: string, patch: Record<string, unknown>) => {
      doc = { ...(doc || {}), ...patch };
    },
  } as unknown as DatabaseSchema;
}

test('A. C2 checkpoints & Policy C worked 300 XP example + multi-level rewards', () => {
  // Approved C2 checkpoints
  assert.equal(getC2XpForLevelGap(1), 100);
  assert.equal(getC2XpForLevelGap(10), 239);
  assert.equal(getC2XpForLevelGap(25), 492);
  assert.equal(getC2XpForLevelGap(100), 2193);
  assert.equal(getC2XpForLevelGap(200), 5810);
  assert.equal(getC2XpForLevelGap(335), 13790);

  // Exact worked 300 XP example: Lv 1, 95 XP + 300 XP -> Lv 4, 53/145 XP, Lifetime +300, 0 lost
  const ex = applyPolicyCXpAward(
    { overallXp: 95, overallLevel: 1, currentLevelXp: 95 },
    300
  );
  assert.equal(ex.status, 'applied');
  assert.equal(ex.overallLevel, 4);
  assert.equal(ex.currentLevelXp, 53);
  assert.equal(ex.levelXpRequired, 145);
  assert.equal(ex.remainingXp, 92);
  assert.equal(ex.overallXp, 395);
  assert.equal(ex.levelsGained, 3);
  assert.equal(ex.consumedXp + ex.leftoverAddedXp, 300n);

  // Threshold edge cases
  const exact = applyPolicyCXpAward({ overallXp: 0, overallLevel: 1, currentLevelXp: 0 }, 100);
  assert.equal(exact.overallLevel, 2);
  assert.equal(exact.currentLevelXp, 1);
  assert.equal(exact.levelXpRequired, 115);
  assert.equal(exact.remainingXp, 114);
  assert.equal(exact.overallXp, 100);

  const below = applyPolicyCXpAward({ overallXp: 0, overallLevel: 1, currentLevelXp: 0 }, 99);
  assert.equal(below.overallLevel, 1);
  assert.equal(below.currentLevelXp, 99);
  assert.equal(below.overallXp, 99);

  const above = applyPolicyCXpAward({ overallXp: 0, overallLevel: 1, currentLevelXp: 0 }, 101);
  assert.equal(above.overallLevel, 2);
  assert.equal(above.currentLevelXp, 2);
  assert.equal(above.overallXp, 101);

  // Multi-level rewards: 100, 150, 200, 300, 500, 1000, 5000
  const expectedFromZero: Array<[number, number, number]> = [
    [100, 2, 1],
    [150, 2, 51],
    [200, 2, 101],
    [300, 3, 87],
    [500, 5, 14],
    [1000, 7, 180],
    [5000, 21, 40],
  ];
  for (const [award, expLvl, expCur] of expectedFromZero) {
    const r = applyPolicyCXpAward({ overallXp: 0, overallLevel: 1, currentLevelXp: 0 }, award);
    assert.equal(r.status, 'applied');
    assert.equal(r.overallLevel, expLvl, `award=${award}`);
    assert.equal(r.currentLevelXp, expCur, `award=${award}`);
    assert.equal(r.overallXp, award);
    assert.equal(r.consumedXp + r.leftoverAddedXp, BigInt(award));
  }

  // Invalid / malicious inputs rejected safely
  assert.equal(applyPolicyCXpAward({ overallXp: 0, overallLevel: 1, currentLevelXp: 0 }, -10).status, 'invalid');
  assert.equal(applyPolicyCXpAward({ overallXp: 0, overallLevel: 1, currentLevelXp: 0 }, NaN).status, 'invalid');
  assert.equal(applyPolicyCXpAward({ overallXp: 0, overallLevel: 1, currentLevelXp: 0 }, 1.5).status, 'invalid');
  assert.equal(
    applyPolicyCXpAward({ overallXp: 0, overallLevel: 1, currentLevelXp: 0 }, '999999999999999999999999').status,
    'invalid'
  );
});

test('B. BigInt thresholds (152,194/152,195 cumulative & 208,064/208,065 cubic) & extreme serialization', () => {
  // Cumulative XP boundary
  const cum152194 = getC2TotalXpForLevelBigInt(152194);
  const cum152195 = getC2TotalXpForLevelBigInt(152195);
  assert.equal(cum152194, 9007188769445380n);
  assert.equal(cum152194 <= MAX_SAFE_BIGINT, true);
  assert.equal(cum152195, 9007425072026137n);
  assert.equal(cum152195 > MAX_SAFE_BIGINT, true);

  // Cubic intermediate boundary
  const n208064 = 208063n;
  const n208065 = 208064n;
  assert.equal(n208064 * n208064 * n208064 <= MAX_SAFE_BIGINT, true);
  assert.equal(n208065 * n208065 * n208065 > MAX_SAFE_BIGINT, true);
  assert.equal(getC2XpForLevelGapBigInt(208065), 602889572231n);

  // Extreme levels: 5000, 10000, 100000, 1000000, 10000000
  assert.equal(getC2XpForLevelGapBigInt(5000), 9791752n);
  assert.equal(getC2XpForLevelGapBigInt(10000), 72351197n);
  assert.equal(getC2XpForLevelGapBigInt(100000), 67221711215n);
  assert.equal(getC2XpForLevelGapBigInt(1000000), 66722037111395n);
  assert.equal(getC2XpForLevelGapBigInt(10000000), 66672202371113195n);

  // Unsafe Number rejected by parseSafeBigInt, decimal string accepted
  assert.equal(parseSafeBigInt(9007199254740992), null);
  assert.equal(parseSafeBigInt('9007425072026137'), 9007425072026137n);
  assert.equal(formatXpDisplay('9007425072026137'), '9,007,425,072,026,137');

  // Policy C at extreme level > MAX_SAFE_INTEGER populates decimal-string fields cleanly & JSON-serializes
  const extreme = applyPolicyCXpAward(
    { overallXp: '9007188769293188', overallLevel: 152194, currentLevelXp: 1 },
    300000000000
  );
  assert.equal(extreme.status, 'applied');
  assert.ok(extreme.overallXpStr);
  assert.equal(BigInt(extreme.overallXpStr!) > MAX_SAFE_BIGINT, true);
  assert.doesNotThrow(() => JSON.stringify(extreme.overallXpStr));
  assert.equal(computeBigIntProgressPercent(50n, 100n), 50);

  const built = buildC2LevelProgress({
    overallXp: extreme.overallXp,
    overallLevel: extreme.overallLevel,
    currentLevelXp: extreme.currentLevelXp,
    overallXpStr: extreme.overallXpStr,
  });
  assert.equal(built.overallXpStr, extreme.overallXpStr);
});

test('C. Server version-gated C2 vs legacy progression & duplicate/epoch safety', async () => {
  clearMemoryUnifiedStatesForTests();
  const prevFlag = process.env.XP_LEDGER_V2;
  process.env.XP_LEDGER_V2 = 'true';

  try {
    // 1. User marked with c2_policy_c_v1 uses C2 + Policy C
    const c2Char = {
      ...createDefaultUnifiedCharacterProgress('u_c2'),
      progressionModelVersion: C2_POLICY_C_MODEL_VERSION,
      overallXp: 95,
      overallLevel: 1,
      currentLevelXp: 95,
    };
    const unifiedDoc = {
      ownerUid: 'u_c2',
      progressionEpoch: 2,
      character: c2Char,
      wallet: {
        ownerUid: 'u_c2',
        balance: 0,
        totalEarned: 0,
        totalSpent: 0,
        migratedLegacyCoins: 0,
        legacyCoinsMigrated: false,
        processedEventIds: [],
        transactions: [],
        ownedItemIds: [],
        schemaVersion: 1 as const,
      },
      quests: {},
      inventory: {
        ownerUid: 'u_c2',
        ownedItemIds: [],
        equippedBySlot: {},
        schemaVersion: 1 as const,
      },
      rpgState: {
        unlockedSkillIds: [],
        activeAllies: [],
        bossBattles: [],
        dungeonRuns: [],
        relicInventory: {},
        schemaVersion: 1 as const,
      },
      xpLedger: { recentEntries: [], processedEventIds: ['progression_reset:v2:u_c2'], totalEntriesCount: 1 },
      updatedAt: '2026-12-31T00:00:00.000Z',
      schemaVersion: 1 as const,
    };
    cacheMemoryUnifiedState('u_c2', unifiedDoc as any);
    const dbC2 = makeInMemoryDb({ unifiedState: unifiedDoc });

    const res = await recordServerXpLedgerEvent(dbC2, 'u_c2', {
      eventId: 'c2_award_300',
      source: 'pomodoro',
      baseXp: 300,
      progressionEpoch: 2,
    });
    assert.equal(res.status, 'applied');
    assert.equal(res.overallLevel, 4);
    assert.equal(res.overallXp, 395);

    const loaded = await loadUnifiedServerState(dbC2, 'u_c2');
    assert.equal(loaded.character.currentLevelXp, 53);
    assert.equal(loaded.character.progressionModelVersion, C2_POLICY_C_MODEL_VERSION);

    // Duplicate event grants 0 XP and 0 level-ups
    const dup = await recordServerXpLedgerEvent(dbC2, 'u_c2', {
      eventId: 'c2_award_300',
      source: 'pomodoro',
      baseXp: 300,
      progressionEpoch: 2,
    });
    assert.equal(dup.status, 'duplicate');
    assert.equal(dup.xpAwarded, 0);
    assert.equal(dup.overallLevel, 4);

    // 2. Unreset legacy user (no progressionModelVersion) retains legacy behavior
    const legacyChar = {
      ...createDefaultUnifiedCharacterProgress('u_legacy'),
      overallXp: 0,
      overallLevel: 1,
    };
    const applyLegacy = applyUnifiedActivityOnce(legacyChar, {
      eventId: 'leg_1',
      sourceKey: 'task:t1',
      ownerUid: 'u_legacy',
      type: 'TASK_COMPLETED',
      sourceRecordId: 't1',
      occurredAt: '2026-12-31T00:00:00.000Z',
      verified: true,
    });
    assert.equal(applyLegacy.status, 'applied');
    assert.equal(applyLegacy.state.progressionModelVersion, undefined);
    assert.equal(applyLegacy.state.currentLevelXp, undefined);

    // 3. Verified recordServerUnifiedEvent on C2 user
    const unifiedRes = await recordServerUnifiedEvent(dbC2, 'u_c2', {
      eventId: 'u_c2_task_1',
      sourceKey: 'task:t_c2_1',
      ownerUid: 'u_c2',
      type: 'TASK_COMPLETED',
      sourceRecordId: 't_c2_1',
      occurredAt: '2026-12-31T00:00:00.000Z',
      verified: true,
      progressionEpoch: 2,
    });
    assert.equal(unifiedRes.status, 'applied');
    assert.equal(unifiedRes.profile.progressionModelVersion, C2_POLICY_C_MODEL_VERSION);
    assert.equal(unifiedRes.profile.currentLevelXp, 53 + unifiedRes.xpAwarded);
    assert.equal(unifiedRes.profile.levelXpRequired, 145);
    assert.equal(unifiedRes.profile.remainingXp, 145 - (53 + unifiedRes.xpAwarded));
  } finally {
    if (prevFlag === undefined) delete process.env.XP_LEDGER_V2;
    else process.env.XP_LEDGER_V2 = prevFlag;
  }
});

test('D. Post-reset reconciliation & achievement lock: historical records cannot re-credit 14,264 XP or unlock pre-reset achievements', () => {
  const rec = computeMonotonicBaselineReconciliation({
    userId: 'u_reset_guard',
    records: {
      tasks: [{ id: 't_old', userId: 'u_reset_guard', title: 'Old Task', status: 'completed' }],
      focusSessions: [],
      subjects: [],
      topics: [],
      studyPlanTasks: [],
      studyRevisions: [],
      studyGoals: [],
      habits: [],
      bills: [],
      savingsGoals: [],
    } as any,
    existingUnifiedState: {
      ownerUid: 'u_reset_guard',
      progressionEpoch: 2,
      character: {
        ...createDefaultUnifiedCharacterProgress('u_reset_guard'),
        progressionModelVersion: C2_POLICY_C_MODEL_VERSION,
        overallXp: 0,
        overallLevel: 1,
        currentLevelXp: 0,
      },
      wallet: {} as any,
      quests: {},
      inventory: {} as any,
      rpgState: {} as any,
      xpLedger: {
        recentEntries: [],
        processedEventIds: ['progression_reset:v2_global_fresh_start:u_reset_guard'],
        totalEntriesCount: 1,
      },
      updatedAt: '2026-12-31T07:32:57.000Z',
      schemaVersion: 1,
    },
    existingProfile: {
      userId: 'u_reset_guard',
      totalXP: 0,
      dailyXP: 0,
      weeklyXP: 0,
      monthlyXP: 0,
      level: 1,
      currentStreak: 0,
      longestStreak: 0,
      unlockedAchievementIds: [],
    },
  });
  assert.equal(rec.reconciled, false, 'Must never re-credit pre-reset baseline XP');
  assert.equal(rec.xpDelta, 0);
  assert.equal(rec.currentOverallXp, 0);

  const achs = buildUserAchievements(
    makeInMemoryDb({}) as any,
    'u_reset_guard',
    {
      userId: 'u_reset_guard',
      totalXP: 0,
      dailyXP: 0,
      weeklyXP: 0,
      monthlyXP: 0,
      level: 1,
      currentStreak: 0,
      longestStreak: 0,
      unlockedAchievementIds: [],
      progressionResetAt: '2026-12-31T07:32:57.000Z',
    } as any,
    'Asia/Kolkata'
  );
  assert.equal(achs.some((a) => a.unlocked), false, 'All achievements must stay locked after reset');
});
