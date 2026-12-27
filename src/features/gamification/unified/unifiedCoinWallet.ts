/**
 * FocusFlow Unified RPG — Universal Coin Wallet & Cosmetic Shop (v0.2)
 *
 * - Single Coin Wallet shared across all Themes (preserves existing Hunter Combat Coins).
 * - Traceable, idempotent earn/spend ledger (`txId` + `sourceEventId`).
 * - Coins can NEVER go negative and can NEVER purchase XP, Levels, or Rank promotions.
 * - Equipment/shop items are cosmetic & collection-only (zero XP multipliers).
 * - Reserves `'penalty_redemption'` reason type for a FUTURE separately-authorized module;
 *   NO penalty logic, debt, or automatic deduction exists here.
 */

export type CoinTransactionType = 'earn' | 'spend' | 'migration' | 'refund';

export type CoinTransactionReason =
  | 'study_activity'
  | 'focus_session'
  | 'task_completion'
  | 'habit_completion'
  | 'quest_reward'
  | 'achievement_reward'
  | 'boss_victory'
  | 'dungeon_milestone'
  | 'rank_promotion'
  | 'mission_reward'
  | 'habit_reward'
  | 'study_reward'
  | 'milestone_reward'
  | 'shop_purchase'
  | 'item_refund'
  | 'hunter_coin_migration'
  | 'penalty_redemption'; // reserved for future-only module (inactive)

export interface CoinTransaction {
  txId: string;
  sourceEventId: string;
  type: CoinTransactionType;
  reason: CoinTransactionReason;
  amount: number; // positive integer
  /** Optional snapshot before this tx (populated on all new transactions; backward-compatible). */
  balanceBefore?: number;
  balanceAfter: number;
  /** Optional reference to original txId when type === 'refund'. */
  relatedTxId?: string;
  note?: string;
  occurredAt: string; // ISO-8601
}

export interface UniversalCoinWalletState {
  ownerUid: string;
  balance: number;
  totalEarned: number;
  totalSpent: number;
  /** Cumulative compensating refunds (keeps balance === totalEarned - totalSpent + totalRefunded). */
  totalRefunded?: number;
  /** Cumulative transactions permanently archived outside the inline 500-entry window. */
  archivedTransactionsCount?: number;
  migratedLegacyCoins: number;
  /** Lifetime flag so a genuine >0 legacy coin migration happens at most once even after 500+ txs. */
  legacyCoinsMigrated?: boolean;
  processedEventIds: string[];
  transactions: CoinTransaction[];
  ownedItemIds: string[];
  schemaVersion: 1;
}

export type CosmeticSlot = 'skin' | 'frame' | 'nameplate' | 'aura' | 'decoration' | 'relic';
export type CosmeticRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic' | 'divine';

export interface CosmeticShopItem {
  id: string;
  name: string;
  slot: CosmeticSlot;
  rarity: CosmeticRarity;
  costCoins: number;
  description: string;
  /** Enforced invariant: cosmetic-only shop items never multiply XP. */
  xpMultiplier: 0;
}

export const COSMETIC_SHOP_CATALOG: readonly CosmeticShopItem[] = [
  {
    id: 'frame_monarch_mist',
    name: 'Shadow Mist Frame',
    slot: 'frame',
    rarity: 'rare',
    costCoins: 150,
    description: 'Deep indigo holographic profile frame.',
    xpMultiplier: 0,
  },
  {
    id: 'aura_cyan_pulse',
    name: 'Cyber Pulse Aura',
    slot: 'aura',
    rarity: 'epic',
    costCoins: 300,
    description: 'Ambient cyan energy ring for your character card.',
    xpMultiplier: 0,
  },
  {
    id: 'nameplate_ember_grace',
    name: 'Ember Grace Nameplate',
    slot: 'nameplate',
    rarity: 'rare',
    costCoins: 180,
    description: 'Warm gilded nameplate inspired by ancient sanctuaries.',
    xpMultiplier: 0,
  },
  {
    id: 'skin_astral_scholar',
    name: 'Astral Scholar Attire',
    slot: 'skin',
    rarity: 'legendary',
    costCoins: 600,
    description: 'Ceremonial starlight cloak for the Achievement Hall.',
    xpMultiplier: 0,
  },
  {
    id: 'relic_hourglass_sigil',
    name: 'Chrono Sigil Relic',
    slot: 'relic',
    rarity: 'mythic',
    costCoins: 1000,
    description: 'Collectible display relic honoring long-term focus.',
    xpMultiplier: 0,
  },
];

export const MAX_WALLET_TX_HISTORY = 500;

/**
 * Separates inline wallet history (kept compact below Firestore's 1 MiB limit)
 * from overflow transactions & idempotency keys that MUST be archived permanently
 * into append-only ledger/idempotency subcollections before inline trimming.
 */
export function compactWalletLedgerWithOverflow(
  wallet: UniversalCoinWalletState,
  maxInline: number = MAX_WALLET_TX_HISTORY
): {
  wallet: UniversalCoinWalletState;
  overflowTransactions: CoinTransaction[];
  overflowEventIds: string[];
} {
  const safeMax = Math.max(1, Math.floor(maxInline));
  const inlineTx = wallet.transactions.slice(0, safeMax);
  const overflowTransactions = wallet.transactions.slice(safeMax);
  const inlineEvents = wallet.processedEventIds.slice(0, safeMax);
  const overflowEventIds = wallet.processedEventIds.slice(safeMax);

  if (overflowTransactions.length === 0 && overflowEventIds.length === 0) {
    return { wallet, overflowTransactions: [], overflowEventIds: [] };
  }

  return {
    wallet: {
      ...wallet,
      archivedTransactionsCount:
        (wallet.archivedTransactionsCount ?? 0) + overflowTransactions.length,
      transactions: inlineTx,
      processedEventIds: inlineEvents,
    },
    overflowTransactions,
    overflowEventIds,
  };
}

export function createDefaultCoinWallet(ownerUid: string): UniversalCoinWalletState {
  return {
    ownerUid: ownerUid.trim() || 'usr_guest',
    balance: 0,
    totalEarned: 0,
    totalSpent: 0,
    totalRefunded: 0,
    migratedLegacyCoins: 0,
    legacyCoinsMigrated: false,
    processedEventIds: [],
    transactions: [],
    ownedItemIds: [],
    schemaVersion: 1,
  };
}

/**
 * Idempotently preserves existing Hunter Combat Coins into the Universal Coin Wallet.
 * A zero initial balance does NOT lock out a later genuine one-time migration; once a
 * positive legacy balance is migrated, `legacyCoinsMigrated` permanently blocks repeats
 * even after `processedEventIds` rolls over.
 */
export function migrateLegacyHunterCoins(
  wallet: UniversalCoinWalletState,
  legacyCoins: number,
  occurredAt = new Date().toISOString()
): { applied: boolean; wallet: UniversalCoinWalletState } {
  const safeCoins = Math.max(0, Math.floor(Number.isFinite(legacyCoins) ? legacyCoins : 0));
  const eventId = `migration_legacy_hunter_coins_${wallet.ownerUid}`;
  if (
    wallet.legacyCoinsMigrated ||
    wallet.processedEventIds.includes(eventId) ||
    safeCoins === 0
  ) {
    return { applied: false, wallet };
  }

  const balanceBefore = wallet.balance;
  const nextBalance = balanceBefore + safeCoins;
  const tx: CoinTransaction = {
    txId: `tx_${eventId}`,
    sourceEventId: eventId,
    type: 'migration',
    reason: 'hunter_coin_migration',
    amount: safeCoins,
    balanceBefore,
    balanceAfter: nextBalance,
    note: 'Preserved legacy Hunter Combat Coin balance',
    occurredAt,
  };

  return {
    applied: true,
    wallet: {
      ...wallet,
      balance: nextBalance,
      totalEarned: wallet.totalEarned + safeCoins,
      migratedLegacyCoins: safeCoins,
      legacyCoinsMigrated: true,
      processedEventIds: [eventId, ...wallet.processedEventIds],
      transactions: [tx, ...wallet.transactions],
    },
  };
}

export function earnUniversalCoins(
  wallet: UniversalCoinWalletState,
  params: {
    sourceEventId: string;
    amount: number;
    reason: Exclude<CoinTransactionReason, 'shop_purchase' | 'penalty_redemption'>;
    note?: string;
    occurredAt?: string;
  }
): {
  status: 'earned' | 'duplicate' | 'invalid';
  wallet: UniversalCoinWalletState;
  transaction?: CoinTransaction;
} {
  const eventId = params.sourceEventId.trim();
  const safeAmount = Math.floor(Number.isFinite(params.amount) ? params.amount : 0);
  if (!eventId || safeAmount <= 0) {
    return { status: 'invalid', wallet };
  }
  if (wallet.processedEventIds.includes(eventId)) {
    return { status: 'duplicate', wallet };
  }

  const balanceBefore = wallet.balance;
  const nextBalance = balanceBefore + safeAmount;
  const tx: CoinTransaction = {
    txId: `tx_earn_${eventId}`,
    sourceEventId: eventId,
    type: 'earn',
    reason: params.reason,
    amount: safeAmount,
    balanceBefore,
    balanceAfter: nextBalance,
    note: params.note,
    occurredAt: params.occurredAt || new Date().toISOString(),
  };

  return {
    status: 'earned',
    transaction: tx,
    wallet: {
      ...wallet,
      balance: nextBalance,
      totalEarned: wallet.totalEarned + safeAmount,
      processedEventIds: [eventId, ...wallet.processedEventIds],
      transactions: [tx, ...wallet.transactions],
    },
  };
}

export function spendUniversalCoins(
  wallet: UniversalCoinWalletState,
  params: {
    sourceEventId: string;
    amount: number;
    reason: 'shop_purchase';
    note?: string;
    occurredAt?: string;
  }
): {
  status: 'spent' | 'duplicate' | 'insufficient_funds' | 'invalid';
  wallet: UniversalCoinWalletState;
  transaction?: CoinTransaction;
} {
  const eventId = params.sourceEventId.trim();
  const safeAmount = Math.floor(Number.isFinite(params.amount) ? params.amount : 0);
  if (!eventId || safeAmount <= 0) {
    return { status: 'invalid', wallet };
  }
  if (wallet.processedEventIds.includes(eventId)) {
    return { status: 'duplicate', wallet };
  }
  if (wallet.balance < safeAmount) {
    return { status: 'insufficient_funds', wallet };
  }

  const balanceBefore = wallet.balance;
  const nextBalance = balanceBefore - safeAmount;
  const tx: CoinTransaction = {
    txId: `tx_spend_${eventId}`,
    sourceEventId: eventId,
    type: 'spend',
    reason: params.reason,
    amount: safeAmount,
    balanceBefore,
    balanceAfter: nextBalance,
    note: params.note,
    occurredAt: params.occurredAt || new Date().toISOString(),
  };

  return {
    status: 'spent',
    transaction: tx,
    wallet: {
      ...wallet,
      balance: nextBalance,
      totalSpent: wallet.totalSpent + safeAmount,
      processedEventIds: [eventId, ...wallet.processedEventIds],
      transactions: [tx, ...wallet.transactions],
    },
  };
}

export function purchaseCosmeticItem(
  wallet: UniversalCoinWalletState,
  itemId: string,
  purchaseRequestId: string,
  occurredAt = new Date().toISOString()
): {
  status: 'purchased' | 'already_owned' | 'not_found' | 'duplicate' | 'insufficient_funds' | 'invalid';
  wallet: UniversalCoinWalletState;
  item?: CosmeticShopItem;
} {
  const item = COSMETIC_SHOP_CATALOG.find((i) => i.id === itemId);
  if (!item) return { status: 'not_found', wallet };
  if (wallet.ownedItemIds.includes(item.id)) return { status: 'already_owned', wallet, item };

  const spend = spendUniversalCoins(wallet, {
    sourceEventId: purchaseRequestId,
    amount: item.costCoins,
    reason: 'shop_purchase',
    note: `Purchased cosmetic: ${item.name}`,
    occurredAt,
  });

  if (spend.status !== 'spent') {
    return { status: spend.status, wallet: spend.wallet, item };
  }

  return {
    status: 'purchased',
    item,
    wallet: {
      ...spend.wallet,
      ownedItemIds: [...spend.wallet.ownedItemIds, item.id],
    },
  };
}

/**
 * Immutable compensating refund transaction.
 * - Never edits or deletes the original historical spend transaction.
 * - Strictly idempotent via `refundEventId`.
 * - Restores `balance` and increments `totalRefunded` so ledger identity
 *   `balance === totalEarned - totalSpent + totalRefunded` remains intact.
 */
export function refundUniversalCoins(
  wallet: UniversalCoinWalletState,
  params: {
    refundEventId: string;
    originalTxId: string;
    amount: number;
    note?: string;
    occurredAt?: string;
  }
): {
  status: 'refunded' | 'duplicate' | 'invalid';
  wallet: UniversalCoinWalletState;
  transaction?: CoinTransaction;
} {
  const eventId = params.refundEventId.trim();
  const safeAmount = Math.floor(Number.isFinite(params.amount) ? params.amount : 0);
  if (!eventId || !params.originalTxId.trim() || safeAmount <= 0) {
    return { status: 'invalid', wallet };
  }
  if (wallet.processedEventIds.includes(eventId)) {
    return { status: 'duplicate', wallet };
  }

  const balanceBefore = wallet.balance;
  const nextBalance = balanceBefore + safeAmount;
  const tx: CoinTransaction = {
    txId: `tx_refund_${eventId}`,
    sourceEventId: eventId,
    type: 'refund',
    reason: 'item_refund',
    amount: safeAmount,
    balanceBefore,
    balanceAfter: nextBalance,
    relatedTxId: params.originalTxId,
    note: params.note || `Compensating refund for ${params.originalTxId}`,
    occurredAt: params.occurredAt || new Date().toISOString(),
  };

  return {
    status: 'refunded',
    transaction: tx,
    wallet: {
      ...wallet,
      balance: nextBalance,
      totalRefunded: (wallet.totalRefunded ?? 0) + safeAmount,
      processedEventIds: [eventId, ...wallet.processedEventIds],
      transactions: [tx, ...wallet.transactions],
    },
  };
}
