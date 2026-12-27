import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  compactWalletLedgerWithOverflow,
  createDefaultCoinWallet,
  earnUniversalCoins,
} from '../src/features/gamification/unified/unifiedCoinWallet.ts';
import {
  APPROVED_ECONOMY_REWARD_TABLE,
  buildLegacyCoinMigrationPreview,
} from '../src/features/gamification/unified/economyEngine.ts';
import { findCanonicalItem, CANONICAL_RELIC_ITEMS } from '../src/features/gamification/unified/canonicalCatalog.ts';
import {
  loadUnifiedServerState,
  purchaseServerRelicItem,
  syncLegacyAwardIntoUnifiedState,
} from '../server/unifiedRpgServerService.ts';
import type { DatabaseSchema } from '../server/db.ts';

function makeDb(userId: string): DatabaseSchema {
  return {
    users: [{ id: userId, name: 'Test', email: 't@example.com' }],
    tasks: [
      {
        id: 't_dup_1',
        userId,
        title: 'Task One',
        status: 'completed',
        completedAt: '2026-12-27T08:00:00.000Z',
        createdAt: '2026-12-27T07:00:00.000Z',
        updatedAt: '2026-12-27T08:00:00.000Z',
      },
    ],
    focusSessions: [],
    gamificationProfiles: [],
  } as unknown as DatabaseSchema;
}

describe('Economy Audit P1 & P2 Remediation Suite', () => {
  it('P1-1: syncLegacyAwardIntoUnifiedState blocks duplicate Coin reward for same sourceKey across new eventIds', async () => {
    const uid = `econ_p1_dup_${Date.now()}`;
    const db = makeDb(uid);

    await syncLegacyAwardIntoUnifiedState(db, uid, {
      eventId: 'ev_first_1',
      source: 'task_completion',
      sourceId: 't_dup_1',
      authoritativeTotalXp: 10,
    });
    const afterFirst = await loadUnifiedServerState(db, uid);
    assert.equal(afterFirst.wallet.balance, 10);
    assert.equal(afterFirst.wallet.transactions.length, 1);
    assert.equal(afterFirst.wallet.transactions[0].sourceEventId, 'direct_coin:task:t_dup_1');

    // Same original source replayed with a brand-new eventId -> MUST NOT mint Coins again
    await syncLegacyAwardIntoUnifiedState(db, uid, {
      eventId: 'ev_replayed_2',
      source: 'task_completion',
      sourceId: 't_dup_1',
      authoritativeTotalXp: 10,
    });
    const afterReplay = await loadUnifiedServerState(db, uid);
    assert.equal(afterReplay.wallet.balance, 10);
    assert.equal(afterReplay.wallet.transactions.length, 1);
  });

  it('P1-2: compactWalletLedgerWithOverflow archives overflow txs & idempotency keys without silent drops', () => {
    let w = createDefaultCoinWallet('u_arch');
    for (let i = 1; i <= 5; i++) {
      w = earnUniversalCoins(w, {
        sourceEventId: `ev_${i}`,
        amount: 10,
        reason: 'task_completion',
        occurredAt: `2026-12-27T0${i}:00:00.000Z`,
      }).wallet;
    }
    assert.equal(w.transactions.length, 5);
    assert.equal(w.processedEventIds.length, 5);

    const compacted = compactWalletLedgerWithOverflow(w, 2);
    assert.equal(compacted.wallet.transactions.length, 2);
    assert.equal(compacted.wallet.processedEventIds.length, 2);
    assert.equal(compacted.overflowTransactions.length, 3);
    assert.equal(compacted.overflowEventIds.length, 3);
    assert.equal(compacted.wallet.archivedTransactionsCount, 3);
    assert.equal(compacted.wallet.balance, 50);
  });

  it('P1-3: unusable relics (focus_elixir, streak_shield) are marked unpurchasable & rejected with 0 spend', async () => {
    const uid = `econ_p1_unusable_${Date.now()}`;
    const db = makeDb(uid);
    const elixirDef = findCanonicalItem('focus_elixir', CANONICAL_RELIC_ITEMS);
    const shieldDef = findCanonicalItem('streak_shield', CANONICAL_RELIC_ITEMS);
    assert.equal(elixirDef?.purchasable, false);
    assert.equal(shieldDef?.purchasable, false);
    assert.ok(elixirDef?.unavailableReason);
    assert.ok(shieldDef?.unavailableReason);

    const elixirBuy = await purchaseServerRelicItem(db, uid, 'focus_elixir', 'req_e1');
    const shieldBuy = await purchaseServerRelicItem(db, uid, 'streak_shield', 'req_s1');
    assert.equal(elixirBuy.status, 'unavailable');
    assert.equal(shieldBuy.status, 'unavailable');
    assert.equal(elixirBuy.wallet.balance, 0);
    assert.equal(shieldBuy.wallet.totalSpent, 0);
  });

  it('P1-4: direct mission reward & quest period reward policies stay independent and non-repeatable', () => {
    let w = createDefaultCoinWallet('u_policy');
    const direct = earnUniversalCoins(w, {
      sourceEventId: 'direct_coin:task:t_42',
      amount: 10,
      reason: 'task_completion',
    });
    const quest = earnUniversalCoins(direct.wallet, {
      sourceEventId: 'quest_reward:daily_study_3:2026-12-27',
      amount: 30,
      reason: 'quest_reward',
    });
    const questReplay = earnUniversalCoins(quest.wallet, {
      sourceEventId: 'quest_reward:daily_study_3:2026-12-27',
      amount: 30,
      reason: 'quest_reward',
    });
    assert.equal(direct.status, 'earned');
    assert.equal(quest.status, 'earned');
    assert.equal(questReplay.status, 'duplicate');
    assert.equal(questReplay.wallet.balance, 40);
  });

  it('P2: approved reward table declares explicit 0 coins for unapproved categories & migration preview is transparent', () => {
    assert.equal(APPROVED_ECONOMY_REWARD_TABLE.task_completed.coins, 10);
    assert.equal(APPROVED_ECONOMY_REWARD_TABLE.habit_completed.coins, 0);
    assert.equal(APPROVED_ECONOMY_REWARD_TABLE.health_objective.coins, 0);
    assert.equal(APPROVED_ECONOMY_REWARD_TABLE.maintenance_objective.coins, 0);
    assert.equal(APPROVED_ECONOMY_REWARD_TABLE.boss_victory.coins, 0);
    assert.equal(APPROVED_ECONOMY_REWARD_TABLE.dungeon_clear.coins, 0);
    assert.equal(APPROVED_ECONOMY_REWARD_TABLE.rank_promotion.coins, 0);

    const preview = buildLegacyCoinMigrationPreview({
      oldBalance: 3200,
      verifiedCap: 2500,
      alreadyMigrated: false,
    });
    assert.equal(preview.oldBalance, 3200);
    assert.equal(preview.verifiedBalance, 2500);
    assert.equal(preview.unverifiedDifference, 700);
    assert.equal(preview.finalMigratedBalance, 2500);
    assert.equal(preview.requiresUserConfirmation, true);
    assert.ok(preview.blockedReason);

    const already = buildLegacyCoinMigrationPreview({
      oldBalance: 500,
      verifiedCap: 500,
      alreadyMigrated: true,
    });
    assert.equal(already.finalMigratedBalance, 0);
    assert.ok(already.blockedReason);
  });
});
