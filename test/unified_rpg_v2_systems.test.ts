import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COSMETIC_SHOP_CATALOG,
  createDefaultCoinWallet,
  earnUniversalCoins,
  migrateLegacyHunterCoins,
  purchaseCosmeticItem,
  spendUniversalCoins,
} from '../src/features/gamification/unified/unifiedCoinWallet.ts';
import {
  completeOrSkipActiveAnimation,
  createEmptyAnimationQueue,
  dequeueNextAnimation,
  enqueueUnifiedAnimation,
  replayAnimationFromHistory,
  resolveAnimationPresentation,
} from '../src/features/gamification/unified/unifiedAnimationQueue.ts';
import {
  advanceDungeonFloorOnce,
  applyBossDamageOnce,
  evaluateAchievements,
  resolveBossPhase,
  UNIFIED_THEME_PRESENTATION,
  unlockSkillNode,
} from '../src/features/gamification/unified/unifiedSystemsEngine.ts';
import {
  createDefaultUnifiedCharacterProgress,
  getUnifiedTotalXpForLevel,
} from '../src/features/gamification/unified/unifiedRpgEngine.ts';

test('1. Universal Coin Wallet: preserves legacy coins, idempotent earn/spend, blocks negative balance', () => {
  let wallet = createDefaultCoinWallet('uid_coin_1');

  // Migrate legacy Hunter Coins once
  const mig1 = migrateLegacyHunterCoins(wallet, 250, '2026-12-26T00:00:00.000Z');
  assert.equal(mig1.applied, true);
  assert.equal(mig1.wallet.balance, 250);
  const mig2 = migrateLegacyHunterCoins(mig1.wallet, 250, '2026-12-26T00:01:00.000Z');
  assert.equal(mig2.applied, false);
  wallet = mig2.wallet;

  // Idempotent earn
  const earn1 = earnUniversalCoins(wallet, {
    sourceEventId: 'evt_q_1',
    amount: 100,
    reason: 'quest_reward',
  });
  assert.equal(earn1.status, 'earned');
  assert.equal(earn1.wallet.balance, 350);
  const earnDup = earnUniversalCoins(earn1.wallet, {
    sourceEventId: 'evt_q_1',
    amount: 100,
    reason: 'quest_reward',
  });
  assert.equal(earnDup.status, 'duplicate');
  wallet = earnDup.wallet;

  // Cannot spend more than balance
  const overSpend = spendUniversalCoins(wallet, {
    sourceEventId: 'evt_over',
    amount: 9999,
    reason: 'shop_purchase',
  });
  assert.equal(overSpend.status, 'insufficient_funds');
  assert.equal(overSpend.wallet.balance, 350);

  // Cosmetic shop purchase (zero XP multipliers enforced)
  assert.ok(COSMETIC_SHOP_CATALOG.every((item) => item.xpMultiplier === 0));
  const buy = purchaseCosmeticItem(wallet, 'frame_monarch_mist', 'req_buy_1');
  assert.equal(buy.status, 'purchased');
  assert.equal(buy.wallet.balance, 200);
  assert.ok(buy.wallet.ownedItemIds.includes('frame_monarch_mist'));

  const buyAgain = purchaseCosmeticItem(buy.wallet, 'frame_monarch_mist', 'req_buy_2');
  assert.equal(buyAgain.status, 'already_owned');
  assert.equal(buyAgain.wallet.balance, 200);
});

test('2. Focus-Safe Animation Queue: defers cinematics during focus, respects reduced motion, skip & replay', () => {
  let queue = createEmptyAnimationQueue();
  queue = enqueueUnifiedAnimation(queue, {
    id: 'anim_divine_1',
    category: 'divine_reward',
    rarity: 'divine',
    title: 'Focus Ascendant',
    createdAt: '2026-12-26T00:00:00.000Z',
  });

  // Duplicate animation ignored
  const dup = enqueueUnifiedAnimation(queue, {
    id: 'anim_divine_1',
    category: 'divine_reward',
    rarity: 'divine',
    title: 'Focus Ascendant',
    createdAt: '2026-12-26T00:00:00.000Z',
  });
  assert.equal(dup.pending.length, 1);

  const normalPrefs = {
    animationsEnabled: true,
    soundEnabled: true,
    reducedMotion: false,
    preferCompact: false,
  };

  // Deferred while Focus Session active
  const deferred = dequeueNextAnimation(queue, {
    isFocusSessionActive: true,
    prefs: normalPrefs,
  });
  assert.equal(deferred.deferredForFocus, true);
  assert.equal(deferred.played, null);

  // Reduced motion downgrades divine fullscreen -> toast
  assert.equal(
    resolveAnimationPresentation('divine', { ...normalPrefs, reducedMotion: true }),
    'toast'
  );

  // Plays when Focus Session ends, then skips to history and replays cleanly
  const played = dequeueNextAnimation(queue, {
    isFocusSessionActive: false,
    prefs: normalPrefs,
  });
  assert.equal(played.mode, 'fullscreen');
  assert.equal(played.played?.id, 'anim_divine_1');

  const skipped = completeOrSkipActiveAnimation(played.queue);
  assert.equal(skipped.active, null);
  assert.equal(skipped.history.length, 1);

  const replayed = replayAnimationFromHistory(skipped, 'anim_divine_1');
  assert.equal(replayed.pending.length, 1);
});

test('3. Achievements, Boss 4-phase, Dungeon floors, Skill Tree & 5 Theme presentations', () => {
  const state = {
    ...createDefaultUnifiedCharacterProgress('uid_sys_1'),
    overallXp: getUnifiedTotalXpForLevel(10),
    overallLevel: 10,
    skillPointsTotal: 5,
    branchStats: {
      academic: { topicsMastered: 26, revisionsCompleted: 0, goalsCompleted: 0, studySessionsCompleted: 0 },
      combat: { verifiedFocusSessions: 6, verifiedFocusMinutes: 150, tasksCompleted: 0, habitsCompleted: 0, streakMilestones: 0 },
    },
  };

  // Permanent & idempotent multi-stage achievements
  const ach1 = evaluateAchievements(state);
  assert.ok(ach1.newlyUnlocked.some((a) => a.achievementId === 'ach_knowledge_seeker' && a.stage === 2));
  assert.ok(ach1.newlyUnlocked.some((a) => a.achievementId === 'ach_ascendant_path' && a.stage === 1));
  const ach2 = evaluateAchievements(state, ach1.unlockedKeys);
  assert.equal(ach2.newlyUnlocked.length, 0);

  // Boss 4-phase damage & duplicate protection
  let boss = {
    bossId: 'boss_supreme_e',
    category: 'supreme' as const,
    name: 'Shadow Warden',
    maxHp: 100,
    currentHp: 100,
    phase: resolveBossPhase(100, 100),
    defeated: false,
    appliedEventIds: [] as string[],
  };
  assert.equal(boss.phase, 'awakening');
  const dmg1 = applyBossDamageOnce(boss, 'evt_b1', 40);
  assert.equal(dmg1.boss.phase, 'defense_break');
  const dmgDup = applyBossDamageOnce(dmg1.boss, 'evt_b1', 40);
  assert.equal(dmgDup.status, 'duplicate');
  const dmg2 = applyBossDamageOnce(dmg1.boss, 'evt_b2', 60);
  assert.equal(dmg2.status, 'defeated');
  assert.equal(dmg2.boss.phase, 'final_awakening');

  // Dungeon persistent floor advancement
  const d1 = advanceDungeonFloorOnce(
    { dungeonId: 'd_inf', tier: 'infinite', currentFloor: 1, maxClearedFloor: 0, clearedEventIds: [] },
    'evt_fl_1'
  );
  assert.equal(d1.dungeon.currentFloor, 2);
  assert.equal(d1.dungeon.maxClearedFloor, 1);
  const dDup = advanceDungeonFloorOnce(d1.dungeon, 'evt_fl_1');
  assert.equal(dDup.status, 'duplicate');

  // Skill tree dependencies & Skill Point spend
  const missingDep = unlockSkillNode(state, [], 'skill_acad_synthesis');
  assert.equal(missingDep.status, 'missing_dependency');
  const ok1 = unlockSkillNode(state, [], 'skill_acad_recall');
  assert.equal(ok1.status, 'unlocked');
  assert.equal(ok1.state.skillPointsSpent, 1);
  const ok2 = unlockSkillNode(ok1.state, ok1.unlockedSkillIds, 'skill_acad_synthesis');
  assert.equal(ok2.status, 'unlocked');
  assert.equal(ok2.state.skillPointsSpent, 3);

  // All 5 theme worlds present with original-inspired labels
  assert.equal(Object.keys(UNIFIED_THEME_PRESENTATION).length, 5);
  for (const world of Object.values(UNIFIED_THEME_PRESENTATION)) {
    assert.equal(world.usesOriginalInspiredLabels, true);
    assert.ok(world.questBoardLabel.length > 0);
  }
});
