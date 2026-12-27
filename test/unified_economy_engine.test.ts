import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  COSMETIC_SHOP_CATALOG,
  createDefaultCoinWallet,
  earnUniversalCoins,
  migrateLegacyHunterCoins,
  purchaseCosmeticItem,
  refundUniversalCoins,
  spendUniversalCoins,
} from '../src/features/gamification/unified/unifiedCoinWallet.ts';
import {
  analyzeEconomyHealth,
  assertVirtualCurrencyOnly,
  CANONICAL_COIN_ACTIVITY_REWARDS,
  executeShopPurchaseWithCompensation,
  reconcileWalletLedger,
  resolveMissionRewardPreview,
  SUPPORTED_VIRTUAL_CURRENCIES,
} from '../src/features/gamification/unified/economyEngine.ts';
import { XP_REWARDS, UNIFIED_EXTRA_XP_REWARDS } from '../src/features/gamification/reward-config.ts';

describe('Unified Currency & Economy Engine — Mandatory Suite (1–21)', () => {
  it('1-2. Valid mission reward & duplicate mission reward prevention', () => {
    let w = createDefaultCoinWallet('u_econ');
    const first = earnUniversalCoins(w, {
      sourceEventId: 'coin_task_101',
      amount: CANONICAL_COIN_ACTIVITY_REWARDS.task_completed,
      reason: 'task_completion',
      note: 'Completed task 101',
      occurredAt: '2026-12-27T10:00:00.000Z',
    });
    assert.equal(first.status, 'earned');
    assert.equal(first.wallet.balance, 10);
    assert.equal(first.transaction?.balanceBefore, 0);
    assert.equal(first.transaction?.balanceAfter, 10);

    const dup = earnUniversalCoins(first.wallet, {
      sourceEventId: 'coin_task_101',
      amount: 10,
      reason: 'task_completion',
    });
    assert.equal(dup.status, 'duplicate');
    assert.equal(dup.wallet.balance, 10);
    assert.equal(dup.wallet.transactions.length, 1);
  });

  it('3. Duplicate quest reward prevention', () => {
    let w = createDefaultCoinWallet('u_econ');
    const q1 = earnUniversalCoins(w, {
      sourceEventId: 'quest_daily_2026-12-27',
      amount: 30,
      reason: 'quest_reward',
      occurredAt: '2026-12-27T11:00:00.000Z',
    });
    const q2 = earnUniversalCoins(q1.wallet, {
      sourceEventId: 'quest_daily_2026-12-27',
      amount: 30,
      reason: 'quest_reward',
    });
    assert.equal(q1.status, 'earned');
    assert.equal(q2.status, 'duplicate');
    assert.equal(q2.wallet.balance, 30);
  });

  it('4. Concurrent reward requests processed atomically grant at most 1 reward', async () => {
    // Models an atomic serialized wallet transaction lock mirroring Firestore runTransaction
    let state = createDefaultCoinWallet('u_econ');
    let chain = Promise.resolve();
    const atomicEarn = (eventId: string, amount: number) =>
      new Promise<'earned' | 'duplicate' | 'invalid'>((resolve) => {
        chain = chain.then(() => {
          const r = earnUniversalCoins(state, {
            sourceEventId: eventId,
            amount,
            reason: 'study_activity',
          });
          state = r.wallet;
          resolve(r.status);
        });
      });

    const [a, b] = await Promise.all([
      atomicEarn('coin_rev_42', 10),
      atomicEarn('coin_rev_42', 10),
    ]);
    assert.deepEqual([a, b].sort(), ['duplicate', 'earned']);
    assert.equal(state.balance, 10);
  });

  it('5-6. Wallet balance calculation & negative balance rejection', () => {
    let w = createDefaultCoinWallet('u_econ');
    w = earnUniversalCoins(w, { sourceEventId: 'e1', amount: 100, reason: 'focus_session' }).wallet;
    const tooMuch = spendUniversalCoins(w, {
      sourceEventId: 's1',
      amount: 150,
      reason: 'shop_purchase',
    });
    assert.equal(tooMuch.status, 'insufficient_funds');
    assert.equal(tooMuch.wallet.balance, 100);
    assert.equal(tooMuch.wallet.totalSpent, 0);

    const invalidNeg = spendUniversalCoins(w, {
      sourceEventId: 's_neg',
      amount: -20,
      reason: 'shop_purchase',
    });
    assert.equal(invalidNeg.status, 'invalid');
    assert.equal(invalidNeg.wallet.balance, 100);
  });

  it('7-11. Valid purchase, insufficient balance, duplicate purchase, concurrent purchase & ownership validation', async () => {
    const frame = COSMETIC_SHOP_CATALOG.find((i) => i.id === 'frame_monarch_mist')!; // 150c
    let w = createDefaultCoinWallet('u_econ');
    w = earnUniversalCoins(w, { sourceEventId: 'seed_1', amount: 100, reason: 'achievement_reward' }).wallet;

    // Insufficient balance
    assert.equal(purchaseCosmeticItem(w, frame.id, 'req_low').status, 'insufficient_funds');

    // Fund enough & execute concurrent purchase
    w = earnUniversalCoins(w, { sourceEventId: 'seed_2', amount: 200, reason: 'boss_victory' }).wallet;
    let chain = Promise.resolve();
    const atomicPurchase = (reqId: string) =>
      new Promise<string>((resolve) => {
        chain = chain.then(() => {
          const r = purchaseCosmeticItem(w, frame.id, reqId);
          w = r.wallet;
          resolve(r.status);
        });
      });

    const [p1, p2] = await Promise.all([atomicPurchase('req_same'), atomicPurchase('req_same')]);
    assert.deepEqual([p1, p2].sort(), ['already_owned', 'purchased']);
    assert.equal(w.balance, 150);
    assert.deepEqual(w.ownedItemIds, [frame.id]);

    // Duplicate ownership blocked with new request ID
    assert.equal(purchaseCosmeticItem(w, frame.id, 'req_new_id').status, 'already_owned');
  });

  it('12-14. Failed item delivery triggers compensating refund; original spend tx stays immutable', async () => {
    let w = createDefaultCoinWallet('u_econ');
    w = earnUniversalCoins(w, { sourceEventId: 'seed_ref', amount: 200, reason: 'dungeon_milestone' }).wallet;
    const origLength = w.transactions.length;

    const failed = await executeShopPurchaseWithCompensation({
      wallet: w,
      authenticatedUid: 'u_econ',
      itemId: 'frame_monarch_mist',
      purchaseRequestId: 'req_fail_deliver',
      deliverItem: async () => {
        throw new Error('Inventory write failed');
      },
      occurredAt: '2026-12-27T12:00:00.000Z',
    });

    assert.equal(failed.status, 'delivery_failed_refunded');
    assert.equal(failed.wallet.balance, 200);
    assert.equal(failed.wallet.totalRefunded, 150);
    assert.equal(failed.wallet.ownedItemIds.includes('frame_monarch_mist'), false);
    // Original spend tx preserved immutably + refund tx appended
    assert.equal(failed.wallet.transactions.length, origLength + 2);
    assert.equal(failed.wallet.transactions[0].type, 'refund');
    assert.equal(failed.wallet.transactions[1].type, 'spend');
    assert.equal(failed.wallet.transactions[0].relatedTxId, failed.wallet.transactions[1].txId);

    // Duplicate refund blocked cleanly
    const dupRef = refundUniversalCoins(failed.wallet, {
      refundEventId: 'failed_delivery_req_fail_deliver',
      originalTxId: failed.wallet.transactions[1].txId,
      amount: 150,
    });
    assert.equal(dupRef.status, 'duplicate');
    assert.equal(dupRef.wallet.balance, 200);
  });

  it('15-16. Ledger reconciliation & strict cross-user ownership isolation', async () => {
    let w = createDefaultCoinWallet('u_alpha');
    w = migrateLegacyHunterCoins(w, 50, '2026-12-27T08:00:00.000Z').wallet;
    w = earnUniversalCoins(w, { sourceEventId: 'e_a', amount: 20, reason: 'study_activity', occurredAt: '2026-12-27T09:00:00.000Z' }).wallet;
    w = spendUniversalCoins(w, { sourceEventId: 's_a', amount: 15, reason: 'shop_purchase', occurredAt: '2026-12-27T10:00:00.000Z' }).wallet;
    w = refundUniversalCoins(w, { refundEventId: 'r_a', originalTxId: w.transactions[0].txId, amount: 5, occurredAt: '2026-12-27T11:00:00.000Z' }).wallet;

    const recon = reconcileWalletLedger(w);
    assert.equal(recon.ok, true);
    assert.equal(recon.expectedBalance, 60); // 50 + 20 - 15 + 5
    assert.equal(recon.reportedBalance, 60);

    // Tampered balance fails reconciliation
    assert.equal(reconcileWalletLedger({ ...w, balance: 999 }).ok, false);

    // Cross-user purchase rejected
    const cross = await executeShopPurchaseWithCompensation({
      wallet: w,
      authenticatedUid: 'u_beta',
      itemId: 'frame_monarch_mist',
      purchaseRequestId: 'req_cross',
      deliverItem: async () => {},
    });
    assert.equal(cross.status, 'ownership_mismatch');

    const health = analyzeEconomyHealth(w, '2026-12-27');
    assert.equal(health.earnedToday, 70);
    assert.equal(health.totalSpent, 15);
    assert.equal(health.totalRefunded, 5);
  });

  it('17-19. XP/Coins separation, Finance separation, no Gems & read-only reward previews', () => {
    assert.deepEqual([...SUPPORTED_VIRTUAL_CURRENCIES], ['xp', 'coins']);
    for (const item of COSMETIC_SHOP_CATALOG) {
      assert.equal(item.xpMultiplier, 0);
    }

    assert.equal(assertVirtualCurrencyOnly('xp'), 'xp');
    assert.equal(assertVirtualCurrencyOnly('coins'), 'coins');
    assert.throws(() => assertVirtualCurrencyOnly('inr'), /real Finance/i);
    assert.throws(() => assertVirtualCurrencyOnly('paise'), /real Finance/i);
    assert.throws(() => assertVirtualCurrencyOnly('real_money'), /real Finance/i);
    assert.throws(() => assertVirtualCurrencyOnly('gems'), /Unsupported/i);

    const taskPreview = resolveMissionRewardPreview({ sourceType: 'task', status: 'pending' });
    assert.equal(taskPreview.xpPreview, XP_REWARDS.task_completion);
    assert.equal(taskPreview.coinPreview, CANONICAL_COIN_ACTIVITY_REWARDS.task_completed);
    assert.equal(taskPreview.isGuaranteed, false);

    const habitPreview = resolveMissionRewardPreview({ sourceType: 'habit', status: 'pending' });
    assert.equal(habitPreview.xpPreview, UNIFIED_EXTRA_XP_REWARDS.habit_completion);
    assert.equal(habitPreview.coinPreview, 0);

    const topicTheory = resolveMissionRewardPreview({ sourceType: 'study_topic', status: 'pending', stage: 'theory' });
    assert.equal(topicTheory.xpPreview, null);
    assert.equal(topicTheory.coinPreview, null);

    const topicPyq = resolveMissionRewardPreview({ sourceType: 'study_topic', status: 'pending', stage: 'pyq' });
    assert.equal(topicPyq.xpPreview, XP_REWARDS.topic_completion);
    assert.equal(topicPyq.coinPreview, CANONICAL_COIN_ACTIVITY_REWARDS.study_topic_mastered);

    // Completed items never preview pending rewards
    assert.equal(resolveMissionRewardPreview({ sourceType: 'task', status: 'completed' }).coinPreview, null);
  });
});
