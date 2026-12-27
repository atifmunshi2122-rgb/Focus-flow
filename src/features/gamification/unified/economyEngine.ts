/**
 * FocusFlow Unified Economy Engine (Logic-First, Single Authoritative Wallet)
 *
 * - Builds strictly on top of existing `UniversalCoinWalletState` and canonical
 *   `reward-config.ts` / `server/unifiedRpgServerService.ts` reward rates.
 * - ZERO second wallet. ZERO Gems/premium currency invented.
 * - Strict separation between XP, Virtual Coins, and Real Money (`Finance`).
 * - Pure reconciliation, inflation monitoring, reward preview, and compensating
 *   failed-delivery purchase recovery.
 */

import { UNIFIED_EXTRA_XP_REWARDS, XP_REWARDS } from '../reward-config.ts';
import {
  COSMETIC_SHOP_CATALOG,
  purchaseCosmeticItem,
  refundUniversalCoins,
  type CoinTransactionReason,
  type CosmeticShopItem,
  type UniversalCoinWalletState,
} from './unifiedCoinWallet.ts';

export type SupportedVirtualCurrency = 'xp' | 'coins';

export const SUPPORTED_VIRTUAL_CURRENCIES: readonly SupportedVirtualCurrency[] = ['xp', 'coins'];

const REAL_MONEY_FORBIDDEN_TOKENS = new Set([
  'inr',
  'usd',
  'eur',
  'gbp',
  'paise',
  'rupee',
  'rupees',
  'real_money',
  'fiat',
  'crypto',
]);

/**
 * Enforces strict separation between Virtual Economy and FocusFlow real Finance.
 */
export function assertVirtualCurrencyOnly(currency: string): SupportedVirtualCurrency {
  const normalized = (currency || '').trim().toLowerCase();
  if (REAL_MONEY_FORBIDDEN_TOKENS.has(normalized)) {
    throw new Error(
      `Currency "${currency}" belongs to real Finance and cannot interact with virtual Coins or XP.`
    );
  }
  if (normalized === 'xp' || normalized === 'coins') {
    return normalized;
  }
  throw new Error(`Unsupported virtual currency "${currency}". Only "xp" and "coins" exist.`);
}

/**
 * Exact canonical coin rewards mirroring `server/unifiedRpgServerService.ts` lines 918–938.
 * (No invented rates, no hidden random multipliers, no client-supplied reward amounts.)
 */
export const CANONICAL_COIN_ACTIVITY_REWARDS = {
  focus_session: 25,
  study_session: 25,
  study_topic_mastered: 20,
  study_goal_completed: 25,
  study_revision_completed: 10,
  task_completed: 10,
  habit_completed: 0, // Current server rule grants 5 XP, 0 Coins
} as const;

/**
 * Explicit approved reward table covering EVERY activity category in FocusFlow.
 * Activities pending economy approval explicitly declare `coins: 0` (never ambiguous).
 */
export const APPROVED_ECONOMY_REWARD_TABLE: Readonly<
  Record<
    | 'focus_session'
    | 'study_session'
    | 'study_topic_mastered'
    | 'study_goal_completed'
    | 'study_revision_completed'
    | 'task_completed'
    | 'habit_completed'
    | 'health_objective'
    | 'maintenance_objective'
    | 'boss_victory'
    | 'dungeon_clear'
    | 'rank_promotion',
    { coins: number; xpSource: string; policyId: string; status: 'active' | 'pending_approval' }
  >
> = {
  focus_session: { coins: 25, xpSource: 'XP_REWARDS.focus_session', policyId: 'direct_coin', status: 'active' },
  study_session: { coins: 25, xpSource: 'XP_REWARDS.focus_session', policyId: 'direct_coin', status: 'active' },
  study_topic_mastered: { coins: 20, xpSource: 'XP_REWARDS.topic_completion', policyId: 'direct_coin', status: 'active' },
  study_goal_completed: { coins: 25, xpSource: 'XP_REWARDS.daily_goal', policyId: 'direct_coin', status: 'active' },
  study_revision_completed: { coins: 10, xpSource: 'UNIFIED_EXTRA_XP_REWARDS.study_revision', policyId: 'direct_coin', status: 'active' },
  task_completed: { coins: 10, xpSource: 'XP_REWARDS.task_completion', policyId: 'direct_coin', status: 'active' },
  habit_completed: { coins: 0, xpSource: 'UNIFIED_EXTRA_XP_REWARDS.habit_completion', policyId: 'direct_xp_only', status: 'active' },
  health_objective: { coins: 0, xpSource: 'none', policyId: 'none', status: 'pending_approval' },
  maintenance_objective: { coins: 0, xpSource: 'none', policyId: 'none', status: 'pending_approval' },
  boss_victory: { coins: 0, xpSource: 'none', policyId: 'boss_reward', status: 'pending_approval' },
  dungeon_clear: { coins: 0, xpSource: 'none', policyId: 'dungeon_reward', status: 'pending_approval' },
  rank_promotion: { coins: 0, xpSource: 'none', policyId: 'rank_milestone', status: 'pending_approval' },
};

export interface LegacyCoinMigrationPreview {
  oldBalance: number;
  verifiedBalance: number;
  unverifiedDifference: number;
  finalMigratedBalance: number;
  requiresUserConfirmation: true;
  blockedReason: string | null;
}

/**
 * Transparent Legacy Hunter Coin migration preview (never alters old balance automatically).
 * Shows Old Balance -> Verified Balance -> Unverified Difference -> Final Migrated Balance.
 */
export function buildLegacyCoinMigrationPreview(params: {
  oldBalance: number;
  verifiedCap: number;
  alreadyMigrated: boolean;
}): LegacyCoinMigrationPreview {
  const oldBalance = Math.max(0, Math.floor(Number.isFinite(params.oldBalance) ? params.oldBalance : 0));
  const verifiedCap = Math.max(0, Math.floor(Number.isFinite(params.verifiedCap) ? params.verifiedCap : 0));

  if (params.alreadyMigrated) {
    return {
      oldBalance,
      verifiedBalance: 0,
      unverifiedDifference: oldBalance,
      finalMigratedBalance: 0,
      requiresUserConfirmation: true,
      blockedReason: 'Legacy Hunter Coins were already migrated once for this account.',
    };
  }

  const verifiedBalance = Math.min(oldBalance, verifiedCap);
  const unverifiedDifference = Math.max(0, oldBalance - verifiedBalance);
  return {
    oldBalance,
    verifiedBalance,
    unverifiedDifference,
    finalMigratedBalance: verifiedBalance,
    requiresUserConfirmation: true,
    blockedReason:
      oldBalance > verifiedCap
        ? `Requested ${oldBalance} exceeds verified cap (${verifiedCap}). Only ${verifiedBalance} verified coins are eligible.`
        : null,
  };
}

export interface EconomyConfig {
  /** Informational monitoring threshold (NEVER silently deducts legitimate earned rewards). */
  dailyCoinSoftMonitorCap: number;
  maxSingleEventCoins: number;
  gemsEnabled: false;
  realMoneyConversionEnabled: false;
}

export const DEFAULT_ECONOMY_CONFIG: Readonly<EconomyConfig> = {
  dailyCoinSoftMonitorCap: 500,
  maxSingleEventCoins: 200,
  gemsEnabled: false,
  realMoneyConversionEnabled: false,
};

export interface MissionRewardPreview {
  xpPreview: number | null;
  coinPreview: number | null;
  /** Preview is strictly informational — server revalidates on completion. */
  isGuaranteed: false;
  note: string;
}

/**
 * Pure read-only reward preview resolver for Daily Mission Engine items.
 * Never mutates wallet balance, never awards XP on generation/dismiss/postpone.
 */
export function resolveMissionRewardPreview(params: {
  sourceType:
    | 'task'
    | 'study_topic'
    | 'study_revision'
    | 'study_plan'
    | 'study_plan_task'
    | 'study_goal'
    | 'hunter_quest'
    | 'habit'
    | 'health_objective'
    | 'maintenance_objective';
  status: 'pending' | 'in_progress' | 'completed' | 'overdue';
  stage?: 'theory' | 'practice' | 'pyq';
  questRewardXP?: number | null;
}): MissionRewardPreview {
  if (params.status === 'completed') {
    return {
      xpPreview: null,
      coinPreview: null,
      isGuaranteed: false,
      note: 'Completed — reward eligibility governed by verified source event.',
    };
  }

  switch (params.sourceType) {
    case 'task':
      return {
        xpPreview: XP_REWARDS.task_completion,
        coinPreview: CANONICAL_COIN_ACTIVITY_REWARDS.task_completed,
        isGuaranteed: false,
        note: 'Verified on Task OS completion (preview only).',
      };
    case 'study_topic':
      return {
        xpPreview: params.stage === 'pyq' ? XP_REWARDS.topic_completion : null,
        coinPreview:
          params.stage === 'pyq' ? CANONICAL_COIN_ACTIVITY_REWARDS.study_topic_mastered : null,
        isGuaranteed: false,
        note:
          params.stage === 'pyq'
            ? 'Topic mastery reward triggers only once all 3 stages are complete.'
            : 'Complete Theory, Practice & PYQ for topic mastery reward.',
      };
    case 'study_revision':
      return {
        xpPreview: UNIFIED_EXTRA_XP_REWARDS.study_revision,
        coinPreview: CANONICAL_COIN_ACTIVITY_REWARDS.study_revision_completed,
        isGuaranteed: false,
        note: 'Verified upon spaced-repetition recall log.',
      };
    case 'study_goal':
      return {
        xpPreview: null,
        coinPreview: CANONICAL_COIN_ACTIVITY_REWARDS.study_goal_completed,
        isGuaranteed: false,
        note: 'Awarded only when goal target is genuinely reached.',
      };
    case 'habit':
      return {
        xpPreview: UNIFIED_EXTRA_XP_REWARDS.habit_completion,
        coinPreview: CANONICAL_COIN_ACTIVITY_REWARDS.habit_completed,
        isGuaranteed: false,
        note: 'Verified upon scheduled Habit check-in.',
      };
    case 'hunter_quest':
      return {
        xpPreview:
          typeof params.questRewardXP === 'number' && params.questRewardXP > 0
            ? params.questRewardXP
            : null,
        coinPreview: null,
        isGuaranteed: false,
        note: 'Claimable once real quest requirements are satisfied.',
      };
    default:
      return {
        xpPreview: null,
        coinPreview: null,
        isGuaranteed: false,
        note: 'No automatic virtual currency reward configured for this source.',
      };
  }
}

export interface WalletReconciliationReport {
  ok: boolean;
  ownerUid: string;
  reportedBalance: number;
  expectedBalance: number;
  totalEarned: number;
  totalSpent: number;
  totalRefunded: number;
  duplicateTxIds: string[];
  duplicateEventIds: string[];
  invalidTransitions: string[];
  negativeBalanceDetected: boolean;
}

/**
 * Pure audit & reconciliation check over `UniversalCoinWalletState`.
 * Verifies balance invariant `balance === totalEarned - totalSpent + totalRefunded`,
 * non-negative balance, duplicate tx/event prevention, and per-tx math integrity.
 */
export function reconcileWalletLedger(wallet: UniversalCoinWalletState): WalletReconciliationReport {
  const totalRefunded = wallet.totalRefunded ?? 0;
  const expectedBalance = wallet.totalEarned - wallet.totalSpent + totalRefunded;
  const negativeBalanceDetected = wallet.balance < 0;

  const seenTx = new Set<string>();
  const duplicateTxIds: string[] = [];
  const seenEvent = new Set<string>();
  const duplicateEventIds: string[] = [];
  const invalidTransitions: string[] = [];

  for (const tx of wallet.transactions) {
    if (seenTx.has(tx.txId)) duplicateTxIds.push(tx.txId);
    seenTx.add(tx.txId);

    if (seenEvent.has(tx.sourceEventId)) duplicateEventIds.push(tx.sourceEventId);
    seenEvent.add(tx.sourceEventId);

    if (typeof tx.balanceBefore === 'number') {
      const expectedAfter =
        tx.type === 'spend' ? tx.balanceBefore - tx.amount : tx.balanceBefore + tx.amount;
      if (expectedAfter !== tx.balanceAfter || tx.balanceAfter < 0) {
        invalidTransitions.push(tx.txId);
      }
    }
  }

  const ok =
    !negativeBalanceDetected &&
    wallet.balance === expectedBalance &&
    duplicateTxIds.length === 0 &&
    duplicateEventIds.length === 0 &&
    invalidTransitions.length === 0;

  return {
    ok,
    ownerUid: wallet.ownerUid,
    reportedBalance: wallet.balance,
    expectedBalance,
    totalEarned: wallet.totalEarned,
    totalSpent: wallet.totalSpent,
    totalRefunded,
    duplicateTxIds,
    duplicateEventIds,
    invalidTransitions,
    negativeBalanceDetected,
  };
}

export interface EconomyHealthSnapshot {
  totalEarned: number;
  totalSpent: number;
  totalRefunded: number;
  currentBalance: number;
  earnedToday: number;
  averageDailyEarnings: number;
  spendRatioPercent: number;
  bySource: Partial<Record<CoinTransactionReason, number>>;
  softCapExceededToday: boolean;
  warnings: string[];
}

export function analyzeEconomyHealth(
  wallet: UniversalCoinWalletState,
  todayStr: string,
  config: EconomyConfig = DEFAULT_ECONOMY_CONFIG
): EconomyHealthSnapshot {
  const bySource: Partial<Record<CoinTransactionReason, number>> = {};
  const earnDays = new Set<string>();
  let earnedToday = 0;

  for (const tx of wallet.transactions) {
    if (tx.type === 'earn' || tx.type === 'migration') {
      const day = (tx.occurredAt || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(day)) earnDays.add(day);
      if (day === todayStr) earnedToday += tx.amount;
      bySource[tx.reason] = (bySource[tx.reason] ?? 0) + tx.amount;
    }
  }

  const averageDailyEarnings =
    earnDays.size > 0 ? Math.round(wallet.totalEarned / earnDays.size) : 0;
  const spendRatioPercent =
    wallet.totalEarned > 0 ? Math.round((wallet.totalSpent / wallet.totalEarned) * 100) : 0;
  const softCapExceededToday = earnedToday > config.dailyCoinSoftMonitorCap;
  const warnings: string[] = [];
  if (softCapExceededToday) {
    warnings.push(
      `Earned ${earnedToday} coins today (above ${config.dailyCoinSoftMonitorCap} monitoring threshold). Review ledger for unexpected repeats.`
    );
  }
  if (wallet.balance < 0) {
    warnings.push('Negative balance invariant violation detected.');
  }

  return {
    totalEarned: wallet.totalEarned,
    totalSpent: wallet.totalSpent,
    totalRefunded: wallet.totalRefunded ?? 0,
    currentBalance: wallet.balance,
    earnedToday,
    averageDailyEarnings,
    spendRatioPercent,
    bySource,
    softCapExceededToday,
    warnings,
  };
}

/**
 * Atomic, owner-verified cosmetic shop purchase with compensating refund on failed delivery.
 * - Never trusts client-provided prices (looks up canonical `COSMETIC_SHOP_CATALOG`).
 * - Rejects cross-user mutations, duplicates, already-owned items, and insufficient funds.
 * - Automatically appends an immutable compensating refund tx if item delivery throws.
 */
export async function executeShopPurchaseWithCompensation(params: {
  wallet: UniversalCoinWalletState;
  authenticatedUid: string;
  itemId: string;
  purchaseRequestId: string;
  deliverItem: (item: CosmeticShopItem) => Promise<void>;
  occurredAt?: string;
}): Promise<{
  status:
    | 'purchased'
    | 'already_owned'
    | 'not_found'
    | 'duplicate'
    | 'insufficient_funds'
    | 'ownership_mismatch'
    | 'delivery_failed_refunded'
    | 'invalid';
  wallet: UniversalCoinWalletState;
  item?: CosmeticShopItem;
  error?: string;
}> {
  const { wallet, authenticatedUid, itemId, purchaseRequestId, deliverItem } = params;
  const occurredAt = params.occurredAt || new Date().toISOString();

  if (!authenticatedUid.trim() || wallet.ownerUid !== authenticatedUid.trim()) {
    return { status: 'ownership_mismatch', wallet };
  }

  const item = COSMETIC_SHOP_CATALOG.find((i) => i.id === itemId);
  if (!item) return { status: 'not_found', wallet };

  const purchase = purchaseCosmeticItem(wallet, item.id, purchaseRequestId, occurredAt);
  if (purchase.status !== 'purchased') {
    return { status: purchase.status, wallet: purchase.wallet, item: purchase.item };
  }

  const spendTx = purchase.wallet.transactions[0];
  try {
    await deliverItem(item);
    return { status: 'purchased', wallet: purchase.wallet, item };
  } catch (err) {
    // Compensating refund — never mutate/delete the original spend tx
    const refund = refundUniversalCoins(
      {
        ...purchase.wallet,
        ownedItemIds: purchase.wallet.ownedItemIds.filter((id) => id !== item.id),
      },
      {
        refundEventId: `failed_delivery_${purchaseRequestId}`,
        originalTxId: spendTx.txId,
        amount: item.costCoins,
        note: `Auto-refund: failed delivery for ${item.name}`,
        occurredAt,
      }
    );
    return {
      status: 'delivery_failed_refunded',
      wallet: refund.wallet,
      item,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
