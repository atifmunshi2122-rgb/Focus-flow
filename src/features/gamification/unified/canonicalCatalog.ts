/**
 * FocusFlow Unified RPG — Single Shared Canonical Item Catalog (Phase 3)
 *
 * Imported by BOTH Express server services and React UI so item IDs, prices,
 * allowed operations, and effects NEVER drift across frontend/backend boundaries.
 *
 * Invariants:
 * - Zero XP or Coin multipliers (`xpMultiplier: 0`) across all canonical server items.
 * - Legacy aliases are permitted ONLY when semantic effect is strictly identical.
 * - Legacy items with incompatible effects (e.g., 2x XP buffs) or unapproved mappings
 *   are recorded in `LEGACY_UNMAPPED_ITEMS` and NEVER silently converted or deleted.
 */

import { COSMETIC_SHOP_CATALOG } from './unifiedCoinWallet.ts';

export const CANONICAL_CATALOG_VERSION = 1;

export type CanonicalItemCategory = 'cosmetic' | 'consumable' | 'key' | 'material';
export type CanonicalItemOperation = 'buy' | 'use' | 'equip';

export interface CanonicalItemDefinition {
  id: string;
  displayName: string;
  description: string;
  category: CanonicalItemCategory;
  costCoins?: number;
  /** False when purchase is disabled until the item's active server effect ships. */
  purchasable?: boolean;
  unavailableReason?: string;
  allowedOperations: readonly CanonicalItemOperation[];
  effectKey: string;
  effectVersion: number;
  xpMultiplier: 0;
  /** Legacy aliases allowed ONLY when exact semantic effect matches. */
  legacyAliases: readonly string[];
}

export interface LegacyUnmappedItemNotice {
  legacyId: string;
  sourceCatalog: 'SHOP_CATALOG' | 'LOOT_CATALOG';
  reason: 'xp_multiplier_blocked' | 'legacy_local_only_pending_approval';
  note: string;
}

/**
 * Purchasable canonical Universal Coin Wallet relics (prices match existing server
 * `RELIC_EXCHANGE_CATALOG` verbatim — zero unapproved balance changes).
 */
export const CANONICAL_RELIC_ITEMS: readonly CanonicalItemDefinition[] = [
  {
    id: 'shadow_stone',
    displayName: 'Shadow Extraction Stone',
    description: 'Summoning material used in the Shadow Legion tab to extract an ally.',
    category: 'material',
    costCoins: 100,
    allowedOperations: ['buy'],
    effectKey: 'summon_legion_ally',
    effectVersion: 1,
    xpMultiplier: 0,
    legacyAliases: [],
  },
  {
    id: 'focus_elixir',
    displayName: 'Focus Elixir',
    description: 'Stored focus relic in your Universal Vault (server activation pending balance approval).',
    category: 'consumable',
    costCoins: 75,
    purchasable: false,
    unavailableReason: 'Purchase temporarily disabled until Focus Elixir server effect is active.',
    allowedOperations: ['buy'],
    effectKey: 'focus_elixir_reserved',
    effectVersion: 1,
    xpMultiplier: 0,
    legacyAliases: [],
  },
  {
    id: 'streak_shield',
    displayName: 'Streak Shield',
    description: 'Stored streak protection relic (server activation pending balance approval).',
    category: 'consumable',
    costCoins: 150,
    purchasable: false,
    unavailableReason: 'Purchase temporarily disabled until Streak Shield server effect is active.',
    allowedOperations: ['buy'],
    effectKey: 'streak_shield_reserved',
    effectVersion: 1,
    xpMultiplier: 0,
    legacyAliases: [],
  },
  {
    id: 'hidden_dungeon_key',
    displayName: 'Hidden Dungeon Key',
    description: 'Activates entry eligibility for your next Gate challenge.',
    category: 'key',
    costCoins: 120,
    allowedOperations: ['buy', 'use'],
    effectKey: 'activate_gate_key',
    effectVersion: 1,
    xpMultiplier: 0,
    legacyAliases: ['dungeon_key'],
  },
];

/**
 * Server-consumable items not listed for direct coin purchase in Relic Exchange.
 * Preserved so previously owned server inventory stays usable.
 */
export const CANONICAL_NON_SHOP_CONSUMABLES: readonly CanonicalItemDefinition[] = [
  {
    id: 'health_potion',
    displayName: 'Health Potion',
    description: 'Deals a +10 bonus strike against your active server Boss.',
    category: 'consumable',
    allowedOperations: ['use'],
    effectKey: 'boss_bonus_strike_10',
    effectVersion: 1,
    xpMultiplier: 0,
    legacyAliases: [],
  },
];

/** Cosmetic-only items derived 1:1 from `COSMETIC_SHOP_CATALOG`. */
export const CANONICAL_COSMETIC_ITEMS: readonly CanonicalItemDefinition[] =
  COSMETIC_SHOP_CATALOG.map((item) => ({
    id: item.id,
    displayName: item.name,
    description: item.description,
    category: 'cosmetic' as const,
    costCoins: item.costCoins,
    allowedOperations: ['buy', 'equip'] as const,
    effectKey: `equip_${item.slot}`,
    effectVersion: 1,
    xpMultiplier: 0 as const,
    legacyAliases: [],
  }));

export const CANONICAL_ITEM_CATALOG: readonly CanonicalItemDefinition[] = [
  ...CANONICAL_COSMETIC_ITEMS,
  ...CANONICAL_RELIC_ITEMS,
  ...CANONICAL_NON_SHOP_CONSUMABLES,
];

/**
 * Vault display list for signed-in users (server-owned relics + usable consumables).
 */
export const CANONICAL_VAULT_ITEMS: readonly CanonicalItemDefinition[] = [
  ...CANONICAL_RELIC_ITEMS,
  ...CANONICAL_NON_SHOP_CONSUMABLES,
];

/**
 * Explicit registry of legacy Hunter local-only items that have NO silently-aliased
 * server equivalent. Kept intact for Guest/Offline mode and migration preview reporting.
 */
export const LEGACY_UNMAPPED_ITEMS: readonly LegacyUnmappedItemNotice[] = [
  {
    legacyId: 'streak_freeze_scroll',
    sourceCatalog: 'SHOP_CATALOG',
    reason: 'legacy_local_only_pending_approval',
    note: 'Preserved in local legacy inventory; not auto-aliased to streak_shield without effect approval.',
  },
  {
    legacyId: 'revision_elixir_2x',
    sourceCatalog: 'SHOP_CATALOG',
    reason: 'xp_multiplier_blocked',
    note: '2x XP multiplier conflicts with Unified RPG xpMultiplier: 0 invariant.',
  },
  {
    legacyId: 'sound_aura_pack',
    sourceCatalog: 'SHOP_CATALOG',
    reason: 'legacy_local_only_pending_approval',
    note: 'Preserved in local legacy inventory pending cosmetic catalog approval.',
  },
  {
    legacyId: 'recovery_potion',
    sourceCatalog: 'LOOT_CATALOG',
    reason: 'legacy_local_only_pending_approval',
    note: '+5m break effect is not equivalent to server health_potion (+10 Boss strike).',
  },
  {
    legacyId: 'mana_crystal',
    sourceCatalog: 'LOOT_CATALOG',
    reason: 'xp_multiplier_blocked',
    note: '2x EXP buff conflicts with Unified RPG xpMultiplier: 0 invariant.',
  },
  {
    legacyId: 'monarchs_dagger',
    sourceCatalog: 'LOOT_CATALOG',
    reason: 'xp_multiplier_blocked',
    note: '+50% task EXP buff conflicts with Unified RPG xpMultiplier: 0 invariant.',
  },
  {
    legacyId: 'stat_tome',
    sourceCatalog: 'LOOT_CATALOG',
    reason: 'legacy_local_only_pending_approval',
    note: 'Local stat point item pending server attribute/skill mapping approval.',
  },
];

export function findCanonicalItem(
  requestedId: string,
  catalog: readonly CanonicalItemDefinition[] = CANONICAL_ITEM_CATALOG
): CanonicalItemDefinition | undefined {
  const id = requestedId.trim().toLowerCase();
  if (!id) return undefined;
  return catalog.find((item) => item.id === id || item.legacyAliases.includes(id));
}

export function assertCatalogParity(
  clientIds: readonly string[],
  serverIds: readonly string[]
): { missingOnServer: string[]; missingOnClient: string[] } {
  const client = new Set(clientIds);
  const server = new Set(serverIds);
  return {
    missingOnServer: [...client].filter((id) => !server.has(id)).sort(),
    missingOnClient: [...server].filter((id) => !client.has(id)).sort(),
  };
}

/**
 * Generates a fresh unique operation ID per deliberate user action.
 * Never derive a permanent requestId solely from uid + name/item.
 */
export function createOperationRequestId(prefix: string): string {
  const safePrefix = prefix.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24) || 'op';
  const randomId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  return `${safePrefix}_${randomId}`;
}
