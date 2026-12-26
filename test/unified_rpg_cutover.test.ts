import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const lsMap = new Map<string, string>();
if (typeof globalThis.localStorage === 'undefined') {
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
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
    configurable: true,
  });
}

import type { DatabaseSchema } from '../server/db.ts';
import {
  COSMETIC_SHOP_CATALOG,
  buildUnifiedProfileResponse,
  claimServerUnifiedQuest,
  clearMemoryUnifiedStatesForTests,
  equipServerCosmeticItem,
  loadUnifiedServerState,
  migrateServerLegacyHunterCoins,
  purchaseServerCosmeticItem,
  recordServerUnifiedEvent,
  syncLegacyAwardIntoUnifiedState,
} from '../server/unifiedRpgServerService.ts';
import { getUnifiedRpgViewModel } from '../src/features/gamification/unified/unifiedRpgViewModel.ts';
import { createDefaultHunterState } from '../src/features/gamification/hunterSystemEngine.ts';

function createEmptyDb(): DatabaseSchema {
  return {
    users: [],
    gamificationProfiles: [],
    xpLedger: [],
    studyTopics: [],
    focusSessions: [],
    tasks: [],
  } as unknown as DatabaseSchema;
}

test('1. Server recordServerUnifiedEvent enforces idempotency, branch stats, coins & nextStageRequirements', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = createEmptyDb();
  const uid = 'guest_cutover_srv_1';

  const topicEvent = {
    eventId: 'evt_topic_1',
    sourceKey: 'topic:t1',
    ownerUid: uid,
    type: 'STUDY_TOPIC_MASTERED' as const,
    sourceRecordId: 't1',
    occurredAt: '2026-12-26T10:00:00.000Z',
    verified: true,
  };

  const first = await recordServerUnifiedEvent(db, uid, topicEvent);
  assert.equal(first.status, 'applied');
  assert.ok(first.xpAwarded > 0);
  assert.equal(first.coinsAwarded, 20);
  assert.equal(first.profile.branchStats.academic.topicsMastered, 1);
  assert.equal(first.profile.wallet.balance, 20);
  assert.ok(first.profile.nextStageRequirements !== null);
  assert.equal(first.profile.nextStageRequirements?.academicCurrent, 1);

  // Duplicate eventId is strictly ignored
  const dup = await recordServerUnifiedEvent(db, uid, topicEvent);
  assert.equal(dup.status, 'duplicate');
  assert.equal(dup.xpAwarded, 0);
  assert.equal(dup.coinsAwarded, 0);
  assert.equal(dup.profile.wallet.balance, 20);

  // Unverified event is rejected
  const unverified = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_unverified_1',
    sourceKey: 'focus:manual_1',
    ownerUid: uid,
    type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
    sourceRecordId: 'manual_1',
    occurredAt: '2026-12-26T10:05:00.000Z',
    verified: false,
  });
  assert.equal(unverified.status, 'ineligible');
  assert.equal(unverified.xpAwarded, 0);
  assert.equal(unverified.coinsAwarded, 0);
});

test('2. syncLegacyAwardIntoUnifiedState keeps XP monotonically aligned and updates branch stats', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = createEmptyDb();
  const uid = 'guest_cutover_sync_1';

  await syncLegacyAwardIntoUnifiedState(db, uid, {
    eventId: 'legacy_focus_1',
    source: 'focus_session',
    sourceId: 'fs_1',
    authoritativeTotalXp: 14_103,
  });

  const state = await loadUnifiedServerState(db, uid);
  const profile = buildUnifiedProfileResponse(state);
  assert.equal(profile.overallXp, 14_103);
  assert.equal(profile.overallLevel, 10);
  assert.equal(profile.branchStats.combat.verifiedFocusSessions, 1);
  assert.equal(profile.wallet.balance, 15);
  assert.equal(profile.quests['q_daily_focus_1']?.progress, 1);
});

test('3. Universal Coin Wallet: idempotent legacy migration, atomic cosmetic purchase & equip', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = createEmptyDb();
  const uid = 'guest_cutover_wallet_1';

  const mig1 = await migrateServerLegacyHunterCoins(db, uid, 200);
  assert.equal(mig1.applied, true);
  assert.equal(mig1.wallet.balance, 200);
  assert.equal(mig1.wallet.legacyCoinsMigrated, true);

  // Second migration attempt is strictly idempotent
  const mig2 = await migrateServerLegacyHunterCoins(db, uid, 200);
  assert.equal(mig2.applied, false);
  assert.equal(mig2.wallet.balance, 200);

  // Pick cheapest cosmetic item from catalog
  const cheapest = [...COSMETIC_SHOP_CATALOG].sort((a, b) => a.costCoins - b.costCoins)[0];
  assert.ok(cheapest);
  assert.ok(cheapest.costCoins <= 200, 'Test assumes cheapest cosmetic <= 200 coins');

  const buy1 = await purchaseServerCosmeticItem(db, uid, cheapest.id, 'req_buy_1');
  assert.equal(buy1.status, 'purchased');
  assert.equal(buy1.wallet.balance, 200 - cheapest.costCoins);
  assert.ok(buy1.inventory.ownedItemIds.includes(cheapest.id));

  // Duplicate item purchase blocked
  const buy2 = await purchaseServerCosmeticItem(db, uid, cheapest.id, 'req_buy_2');
  assert.equal(buy2.status, 'already_owned');
  assert.equal(buy2.wallet.balance, 200 - cheapest.costCoins);

  // Equip owned item succeeds, unowned fails
  const eqOk = await equipServerCosmeticItem(db, uid, cheapest.slot, cheapest.id);
  assert.equal(eqOk.status, 'equipped');
  assert.equal(eqOk.inventory.equippedBySlot[cheapest.slot], cheapest.id);

  const eqFail = await equipServerCosmeticItem(db, uid, 'frame', 'nonexistent_cosmetic_id');
  assert.equal(eqFail.status, 'not_owned');

  // Insufficient funds check on a fresh zero-balance user
  const poorUid = 'guest_cutover_poor_1';
  const poorBuy = await purchaseServerCosmeticItem(db, poorUid, cheapest.id, 'req_poor_1');
  assert.equal(poorBuy.status, 'insufficient_funds');
});

test('4. Unified Quest Center: verified quest awards coins only (0 XP double-mint) and blocks re-claim', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = createEmptyDb();
  const uid = 'guest_cutover_quest_1';

  // Claiming before completion is not_ready
  const early = await claimServerUnifiedQuest(db, uid, 'q_daily_focus_1', 'claim_early');
  assert.equal(early.status, 'not_ready');
  assert.equal(early.coinsAwarded, 0);
  assert.equal(early.xpAwarded, 0);

  // Record 2 verified focus sessions to complete q_daily_focus_1 (target: 2)
  await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_focus_q1',
    sourceKey: 'focus:q1',
    ownerUid: uid,
    type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
    sourceRecordId: 'q1',
    occurredAt: '2026-12-26T11:00:00.000Z',
    verified: true,
    metadata: { durationMinutes: 25 },
  });
  await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_focus_q2',
    sourceKey: 'focus:q2',
    ownerUid: uid,
    type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
    sourceRecordId: 'q2',
    occurredAt: '2026-12-26T11:30:00.000Z',
    verified: true,
    metadata: { durationMinutes: 25 },
  });

  const beforeState = await loadUnifiedServerState(db, uid);
  const xpBeforeClaim = beforeState.character.overallXp;
  const coinsBeforeClaim = beforeState.wallet.balance;

  const claim1 = await claimServerUnifiedQuest(db, uid, 'q_daily_focus_1', 'claim_1');
  assert.equal(claim1.status, 'claimed');
  assert.ok(claim1.coinsAwarded > 0);
  assert.equal(claim1.xpAwarded, 0, 'Quest claim must NOT double-mint XP');
  assert.equal(claim1.wallet.balance, coinsBeforeClaim + claim1.coinsAwarded);

  const afterState = await loadUnifiedServerState(db, uid);
  assert.equal(afterState.character.overallXp, xpBeforeClaim, 'Overall XP unchanged on quest claim');

  // Re-claiming is blocked
  const claim2 = await claimServerUnifiedQuest(db, uid, 'q_daily_focus_1', 'claim_2');
  assert.equal(claim2.status, 'already_claimed');
  assert.equal(claim2.coinsAwarded, 0);
});

test('5. Canonical ViewModel builds UnifiedNextStageInfo & prefers server wallet balance', async () => {
  lsMap.clear();
  clearMemoryUnifiedStatesForTests();
  const db = createEmptyDb();
  const uid = 'guest_cutover_vm_1';

  await migrateServerLegacyHunterCoins(db, uid, 333);
  await syncLegacyAwardIntoUnifiedState(db, uid, {
    eventId: 'vm_sync_1',
    source: 'topic_completion',
    sourceId: 'topic_vm_1',
    authoritativeTotalXp: 14_103,
  });
  const serverState = await loadUnifiedServerState(db, uid);
  const serverSnap = buildUnifiedProfileResponse(serverState);

  const hunter = {
    ...createDefaultHunterState(uid, '2026-12-26'),
    coins: 50, // Stale local coins should be overridden by serverSnap wallet (333 + 20 = 353)
  };

  const vm = getUnifiedRpgViewModel({
    uid,
    worldId: 'solo_leveling',
    authoritativeStudyXp: serverSnap.overallXp,
    authoritativeHydrated: true,
    hunterState: hunter,
    serverSnapshot: serverSnap,
  });

  assert.equal(vm.overallXp, 14_103);
  assert.equal(vm.overallLevel, 10);
  assert.equal(vm.coins, 353, 'Should prefer authoritative server wallet balance');
  assert.ok(vm.nextStage !== null);
  assert.ok(vm.nextStage.shortBadgeText.length > 0);
  assert.ok(vm.nextStage.requirementSummary.length > 0);
  assert.ok(!vm.nextStage.shortBadgeText.toLowerCase().includes('pomodoro'));
});

test('6. UI cutover guardrails: zero legacy minPomodoros in Hero & zero Separate XP Pool label', () => {
  const heroSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/worlds/WorldHeroBanner.tsx'),
    'utf8'
  );
  const academicPanelSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/HunterAcademicProgressPanel.tsx'),
    'utf8'
  );
  const hubSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/GamificationHubView.tsx'),
    'utf8'
  );

  assert.ok(!heroSrc.includes('minPomodoros'), 'WorldHeroBanner must not depend on legacy minPomodoros');
  assert.ok(heroSrc.includes('unifiedNextStage'), 'WorldHeroBanner must consume canonical unifiedNextStage');
  assert.ok(!academicPanelSrc.includes('Separate XP Pool'), 'Legacy Separate XP Pool label must be retired');
  assert.ok(academicPanelSrc.includes('Historical Archive'), 'Legacy AXP panel must be labeled Historical Archive');
  assert.ok(hubSrc.includes('unifiedRankLabel={unifiedVm.rankLabel}'), 'Hub must pass canonical Unified rank to RankEvolutionSection');
});
