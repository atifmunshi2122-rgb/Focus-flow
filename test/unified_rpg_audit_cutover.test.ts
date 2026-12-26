import test from 'node:test';
import assert from 'node:assert/strict';

import {
  calculateUnifiedLevelProgress,
  getUnifiedTotalXpForLevel,
  UNIFIED_RANK_STAGES,
} from '../src/features/gamification/unified/unifiedRpgEngine.ts';
import {
  advanceUnifiedQuestOnce,
  claimUnifiedQuestRewardOnce,
  CORE_UNIFIED_QUESTS,
  createDefaultInventoryState,
  equipInventoryItem,
  getUnifiedStageDisplayLabel,
  UNIFIED_THEME_PRESENTATION,
  unequipInventorySlot,
} from '../src/features/gamification/unified/unifiedSystemsEngine.ts';
import {
  createDefaultCoinWallet,
  earnUniversalCoins,
  migrateLegacyHunterCoins,
} from '../src/features/gamification/unified/unifiedCoinWallet.ts';
import { buildUnifiedMigrationPreview } from '../src/features/gamification/unified/unifiedMigrationPreview.ts';
import { mapVerifiedEventToUnifiedEvent } from '../src/features/gamification/unified/unifiedRpgStore.ts';
import { buildPublicPassportProjection } from '../src/features/achievement-passport/publicProjection.ts';
import { DEFAULT_PASSPORT_VISIBILITY } from '../src/features/achievement-passport/types.ts';

test('1. Binary-search calculateUnifiedLevelProgress matches exact boundaries up to Level 1000', () => {
  for (const lv of [1, 2, 5, 10, 11, 50, 100, 200, 335, 500, 1000]) {
    const startXp = getUnifiedTotalXpForLevel(lv);
    const info = calculateUnifiedLevelProgress(startXp);
    assert.equal(info.overallLevel, lv, `Exact start XP for Lv ${lv}`);
    assert.equal(info.currentLevelXp, 0);

    if (lv > 1) {
      const prevInfo = calculateUnifiedLevelProgress(startXp - 1);
      assert.equal(prevInfo.overallLevel, lv - 1, `1 XP below Lv ${lv} must be Lv ${lv - 1}`);
    }
  }
});

test('2. All 21 substages have distinct non-empty theme labels across all 5 worlds (105/105)', () => {
  const worlds = Object.keys(UNIFIED_THEME_PRESENTATION);
  assert.equal(worlds.length, 5);

  for (const worldId of worlds) {
    const labels = new Set<string>();
    for (const stage of UNIFIED_RANK_STAGES) {
      const label = getUnifiedStageDisplayLabel(worldId, stage.id);
      assert.ok(label.trim().length > 0, `Missing label for ${worldId}:${stage.id}`);
      labels.add(label);
    }
    assert.equal(
      labels.size,
      21,
      `World ${worldId} must produce 21 distinct stage labels, got ${labels.size}`
    );
  }
});

test('3. Unified Quest Engine: verified vs self-reported personal separation & idempotent claims', () => {
  const focusQuest = CORE_UNIFIED_QUESTS.find((q) => q.id === 'q_daily_focus_1')!;
  const personalQuest = CORE_UNIFIED_QUESTS.find((q) => q.id === 'q_personal_journal')!;

  const p1 = advanceUnifiedQuestOnce(focusQuest, undefined, 'evt_f1', 1);
  assert.equal(p1.status, 'updated');
  const dup = advanceUnifiedQuestOnce(focusQuest, p1.entry, 'evt_f1', 1);
  assert.equal(dup.status, 'duplicate');
  const p2 = advanceUnifiedQuestOnce(focusQuest, p1.entry, 'evt_f2', 1);
  assert.equal(p2.status, 'completed');

  const claim1 = claimUnifiedQuestRewardOnce(focusQuest, p2.entry, 'claim_1');
  assert.equal(claim1.status, 'claimed');
  assert.equal(claim1.coinsAwarded, 30);
  const claimDup = claimUnifiedQuestRewardOnce(focusQuest, claim1.entry, 'claim_2');
  assert.equal(claimDup.status, 'already_claimed');
  assert.equal(claimDup.coinsAwarded, 0);

  // Self-reported personal quest MUST NOT mint verified XP or Coins
  const selfDone = advanceUnifiedQuestOnce(personalQuest, undefined, 'evt_self_1', 1);
  const selfClaim = claimUnifiedQuestRewardOnce(personalQuest, selfDone.entry, 'claim_self_1');
  assert.equal(selfClaim.status, 'self_reported_no_verified_reward');
  assert.equal(selfClaim.xpAwarded, 0);
  assert.equal(selfClaim.coinsAwarded, 0);
});

test('4. Inventory & Equipment state machine equips only owned items & unequips cleanly', () => {
  let inv = createDefaultInventoryState(['frame_monarch_mist']);
  const denied = equipInventoryItem(inv, 'aura', 'aura_cyan_pulse');
  assert.equal(denied.status, 'not_owned');

  const equipped = equipInventoryItem(inv, 'frame', 'frame_monarch_mist');
  assert.equal(equipped.status, 'equipped');
  assert.equal(equipped.inventory.equippedBySlot.frame, 'frame_monarch_mist');

  inv = unequipInventorySlot(equipped.inventory, 'frame');
  assert.equal(inv.equippedBySlot.frame, undefined);
});

test('5. Legacy Coin migration: 0 initial coins does NOT block later import; >0 blocks permanently past 500+ txs', () => {
  let wallet = createDefaultCoinWallet('uid_coin_mig');
  const zeroMig = migrateLegacyHunterCoins(wallet, 0);
  assert.equal(zeroMig.applied, false);
  assert.equal(zeroMig.wallet.legacyCoinsMigrated, false);

  const realMig = migrateLegacyHunterCoins(zeroMig.wallet, 175);
  assert.equal(realMig.applied, true);
  assert.equal(realMig.wallet.balance, 175);
  assert.equal(realMig.wallet.legacyCoinsMigrated, true);

  wallet = realMig.wallet;
  for (let i = 0; i < 520; i++) {
    wallet = earnUniversalCoins(wallet, {
      sourceEventId: `evt_roll_${i}`,
      amount: 1,
      reason: 'focus_session',
    }).wallet;
  }
  const balanceAfterRoll = wallet.balance;
  const repeatMig = migrateLegacyHunterCoins(wallet, 175);
  assert.equal(repeatMig.applied, false);
  assert.equal(repeatMig.wallet.balance, balanceAfterRoll);
});

test('6. Passport projection preserves Mythic & Divine rarity and does NOT downgrade to common', () => {
  const snap = buildPublicPassportProjection(
    {
      displayName: 'Atif',
      themeId: 'solo_leveling',
      achievements: [
        { id: 'a1', title: 'Mythic Trial', rarity: 'mythic', unlocked: true },
        { id: 'a2', title: 'Divine Focus', rarity: 'divine', unlocked: true },
      ],
    },
    DEFAULT_PASSPORT_VISIBILITY
  );
  assert.equal(snap.achievements?.find((a) => a.id === 'a1')?.rarity, 'mythic');
  assert.equal(snap.achievements?.find((a) => a.id === 'a2')?.rarity, 'divine');
});

test('7. HABIT_COMPLETED event maps deterministically & migration preview preserves full metadata', () => {
  const mapped = mapVerifiedEventToUnifiedEvent({
    eventId: 'habit_completed_uid1_h1_2026-12-26',
    ownerUid: 'uid1',
    eventType: 'HABIT_COMPLETED',
    sourceModule: 'habits',
    sourceRecordId: 'h1',
    occurredAt: '2026-12-26T08:00:00.000Z',
    evidence: { title: 'Morning Reading', verified: true },
    schemaVersion: 1,
  });
  assert.equal(mapped?.type, 'HABIT_COMPLETED');
  assert.equal(mapped?.sourceKey, 'habit:h1:2026-12-26');

  const preview = buildUnifiedMigrationPreview({
    ownerUid: 'uid1',
    studyRpg: {
      totalXp: 14_103,
      level: 10,
      completedTopicIds: ['t1'],
      completedGoalIds: ['g1'],
      completedTaskIds: ['k1'],
      completedFocusSessionIds: ['f1'],
      revisionCount: 3,
      studySessionIds: ['ss1', 'ss2'],
      habitCompletionIds: ['h1:2026-12-26'],
      streakMilestoneDays: [7, 14],
      unlockedAchievementIds: ['ach1', 'ach2'],
      unlockedTitleIds: ['title1'],
      equippedTitleId: 'title1',
      archivedTopicIds: ['t_arch'],
      undatedTopicIds: ['t_undated'],
    },
    hunterCombat: {
      exp: 0,
      level: 1,
      coins: 50,
      totalPomodoros: 0,
      verifiedFocusMinutes: 0,
      completedFocusSessionIds: [],
    },
    hunterAcademic: {
      academicXp: 0,
      academicLevel: 1,
      completedTopicIds: [],
      completedGoalIds: [],
      revisionsCompleted: 0,
      studySessionsCompleted: 0,
    },
  });

  assert.equal(preview.writePerformed, false);
  assert.equal(preview.preservedLegacyCoins, 50);
  assert.equal(preview.preservedAchievementCount, 2);
  assert.equal(preview.preservedTitleCount, 1);
  assert.equal(preview.equippedTitleId, 'title1');
  assert.equal(preview.archivedTopicCount, 1);
  assert.equal(preview.undatedTopicCount, 1);
  assert.equal(preview.proposedBranchStats.academic.studySessionsCompleted, 2);
  assert.equal(preview.proposedBranchStats.combat.habitsCompleted, 1);
  assert.equal(preview.proposedBranchStats.combat.streakMilestones, 2);
});
