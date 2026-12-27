import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import type { DatabaseSchema } from '../server/db.ts';
import {
  RELIC_EXCHANGE_CATALOG,
  clearMemoryUnifiedStatesForTests,
  loadUnifiedServerState,
  purchaseServerRelicItem,
  recordServerUnifiedEvent,
  useServerUnifiedRelic,
} from '../server/unifiedRpgServerService.ts';
import {
  CANONICAL_COSMETIC_ITEMS,
  CANONICAL_ITEM_CATALOG,
  CANONICAL_RELIC_ITEMS,
  CANONICAL_VAULT_ITEMS,
  LEGACY_UNMAPPED_ITEMS,
  assertCatalogParity,
  createOperationRequestId,
  findCanonicalItem,
} from '../src/features/gamification/unified/canonicalCatalog.ts';
import { COSMETIC_SHOP_CATALOG } from '../src/features/gamification/unified/unifiedCoinWallet.ts';

function makeEmptyDb(): DatabaseSchema {
  return {
    users: [],
    userSettings: [],
    gamificationProfiles: [],
    xpTransactions: [],
    xpLedger: [],
    studyTopics: [],
    studyRevisions: [],
    studyGoals: [],
    focusSessions: [],
    tasks: [],
    bills: [],
    savingsGoals: [],
    habits: [],
  } as unknown as DatabaseSchema;
}

test('Phase 3.1: canonical catalog parity holds across server & client with xpMultiplier === 0', () => {
  const relicParity = assertCatalogParity(
    CANONICAL_RELIC_ITEMS.map((i) => i.id),
    RELIC_EXCHANGE_CATALOG.map((i) => i.id)
  );
  assert.deepEqual(relicParity.missingOnServer, []);
  assert.deepEqual(relicParity.missingOnClient, []);

  const cosmeticParity = assertCatalogParity(
    CANONICAL_COSMETIC_ITEMS.map((i) => i.id),
    COSMETIC_SHOP_CATALOG.map((i) => i.id)
  );
  assert.deepEqual(cosmeticParity.missingOnServer, []);
  assert.deepEqual(cosmeticParity.missingOnClient, []);

  for (const item of CANONICAL_ITEM_CATALOG) {
    assert.equal(item.xpMultiplier, 0, `${item.id} must have xpMultiplier === 0`);
  }

  // Exact price match between server relic catalog and canonical catalog
  for (const sItem of RELIC_EXCHANGE_CATALOG) {
    const cItem = findCanonicalItem(sItem.id);
    assert.ok(cItem, `Missing canonical item for ${sItem.id}`);
    assert.equal(cItem.costCoins, sItem.costCoins);
  }

  // All XP-multiplier legacy items are explicitly classified, never auto-aliased
  const blockedIds = LEGACY_UNMAPPED_ITEMS.filter((i) => i.reason === 'xp_multiplier_blocked').map(
    (i) => i.legacyId
  );
  assert.ok(blockedIds.includes('revision_elixir_2x'));
  assert.ok(blockedIds.includes('mana_crystal'));
  assert.ok(blockedIds.includes('monarchs_dagger'));
  for (const unmapped of LEGACY_UNMAPPED_ITEMS) {
    assert.equal(
      findCanonicalItem(unmapped.legacyId),
      undefined,
      `${unmapped.legacyId} must NOT be silently auto-aliased`
    );
  }
});

test('Phase 3.2: shadow_stone destructive consume is blocked & hidden_dungeon_key buy -> use round-trip works idempotently', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = makeEmptyDb();
  const uid = 'guest_p3_wallet';

  // Seed coins via 5 real verified tasks (50 Coins) + 5 verified topics (100 Coins) = 150 Coins
  // (We need >= 220 Coins to buy shadow_stone 100 + hidden_dungeon_key 120)
  for (let i = 1; i <= 9; i++) {
    const tid = `top_p3_${i}`;
    (db.studyTopics as unknown as Array<Record<string, unknown>>).push({
      id: tid,
      userId: uid,
      subjectId: 's1',
      topic: `T${i}`,
      subtopic: `S${i}`,
      theory: true,
      practice: true,
      status: 'mastered',
      revisionCount: 0,
      deletedAt: null,
    });
  }
  const dbInit = makeEmptyDb();
  await loadUnifiedServerState(dbInit, uid);
  for (let i = 1; i <= 9; i++) {
    await recordServerUnifiedEvent(db, uid, {
      eventId: `evt_p3_t_${i}`,
      sourceKey: `topic:top_p3_${i}`,
      ownerUid: uid,
      type: 'STUDY_TOPIC_MASTERED',
      sourceRecordId: `top_p3_${i}`,
      occurredAt: '2026-12-26T10:00:00.000Z',
      verified: false,
    });
  }
  // 9 * 20 = 180 Coins? Seed 3 more tasks for 210 + 1 more topic = 230 Coins
  for (let i = 10; i <= 11; i++) {
    const tid = `top_p3_${i}`;
    (db.studyTopics as unknown as Array<Record<string, unknown>>).push({
      id: tid,
      userId: uid,
      subjectId: 's1',
      topic: `T${i}`,
      subtopic: `S${i}`,
      theory: true,
      practice: true,
      status: 'mastered',
      revisionCount: 0,
      deletedAt: null,
    });
    await recordServerUnifiedEvent(db, uid, {
      eventId: `evt_p3_t_${i}`,
      sourceKey: `topic:top_p3_${i}`,
      ownerUid: uid,
      type: 'STUDY_TOPIC_MASTERED',
      sourceRecordId: tid,
      occurredAt: '2026-12-26T10:00:00.000Z',
      verified: false,
    });
  }

  // Buy shadow_stone (100) + duplicate retry deducts ONCE
  const buyStone1 = await purchaseServerRelicItem(db, uid, 'shadow_stone', 'req_stone_1');
  assert.equal(buyStone1.status, 'purchased');
  assert.equal(buyStone1.wallet.balance, 120);
  assert.equal(buyStone1.rpgState.relicInventory.shadow_stone, 1);

  const buyStoneDup = await purchaseServerRelicItem(db, uid, 'shadow_stone', 'req_stone_1');
  assert.equal(buyStoneDup.status, 'duplicate');
  assert.equal(buyStoneDup.wallet.balance, 120);

  // Guardrail (P0-04): consuming shadow_stone MUST be rejected without losing the stone
  const burnStone = await useServerUnifiedRelic(db, uid, {
    relicId: 'shadow_stone',
    requestId: 'req_burn_stone',
  });
  assert.equal(burnStone.status, 'invalid');
  assert.equal(burnStone.rpgState.relicInventory.shadow_stone, 1);

  // Buy hidden_dungeon_key (120) -> balance 0 -> use succeeds once -> duplicate returns duplicate
  const buyKey = await purchaseServerRelicItem(db, uid, 'hidden_dungeon_key', 'req_key_1');
  assert.equal(buyKey.status, 'purchased');
  assert.equal(buyKey.wallet.balance, 0);
  assert.equal(buyKey.rpgState.relicInventory.hidden_dungeon_key, 1);

  // Unusable relics (activation pending approval) MUST be rejected without deducting coins
  const buyElixir = await purchaseServerRelicItem(db, uid, 'focus_elixir', 'req_elixir_blocked');
  assert.equal(buyElixir.status, 'unavailable');
  assert.equal(buyElixir.wallet.balance, 0);

  const buyNoFunds = await purchaseServerRelicItem(db, uid, 'shadow_stone', 'req_no_funds');
  assert.equal(buyNoFunds.status, 'insufficient_funds');
  assert.equal(buyNoFunds.wallet.balance, 0);

  const useKey = await useServerUnifiedRelic(db, uid, {
    relicId: 'hidden_dungeon_key',
    requestId: 'req_use_key_1',
  });
  assert.equal(useKey.status, 'used');
  assert.equal(useKey.rpgState.relicInventory.hidden_dungeon_key, 0);

  const useKeyDup = await useServerUnifiedRelic(db, uid, {
    relicId: 'hidden_dungeon_key',
    requestId: 'req_use_key_1',
  });
  assert.equal(useKeyDup.status, 'duplicate');

  // Legacy dungeon_key alias works safely if inventory holds dungeon_key
  const st = await loadUnifiedServerState(db, uid);
  st.rpgState.relicInventory.dungeon_key = 1;
  const useAlias = await useServerUnifiedRelic(db, uid, {
    relicId: 'dungeon_key',
    requestId: 'req_use_alias_1',
  });
  assert.equal(useAlias.status, 'used');
  assert.equal(useAlias.rpgState.relicInventory.dungeon_key, 0);
});

test('Phase 3.3: unique operation request IDs & HunterSystemView uses canonical catalogs for signed-in users', () => {
  const r1 = createOperationRequestId('buy_shadow_stone');
  const r2 = createOperationRequestId('buy_shadow_stone');
  assert.notEqual(r1, r2);

  assert.ok(CANONICAL_VAULT_ITEMS.some((i) => i.id === 'health_potion'));
  assert.ok(CANONICAL_VAULT_ITEMS.some((i) => i.id === 'hidden_dungeon_key'));

  const hunterCode = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/HunterSystemView.tsx'),
    'utf8'
  );
  assert.match(hunterCode, /CANONICAL_RELIC_ITEMS/);
  assert.match(hunterCode, /CANONICAL_VAULT_ITEMS/);
  assert.match(hunterCode, /purchaseUnifiedRelicWithResult/);
  assert.match(hunterCode, /useUnifiedRelicWithResult/);
  assert.match(hunterCode, /Local \/ Offline/);
});
