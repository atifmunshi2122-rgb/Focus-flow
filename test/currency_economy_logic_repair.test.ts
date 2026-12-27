import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  createServerDungeonRun,
  loadUnifiedServerState,
  purchaseServerRelicItem,
  recordServerUnifiedEvent,
  summonServerLegionAlly,
  syncLegacyAwardIntoUnifiedState,
  useServerUnifiedRelic,
} from '../server/unifiedRpgServerService.ts';
import { CANONICAL_RELIC_ITEMS } from '../src/features/gamification/unified/canonicalCatalog.ts';
import { SHOP_CATALOG } from '../src/features/gamification/hunterSystemEngine.ts';
import { reconcileWalletLedger } from '../src/features/gamification/unified/economyEngine.ts';
import type { DatabaseSchema } from '../server/db.ts';

function makeDb(userId: string): DatabaseSchema {
  return {
    users: [{ id: userId, name: 'Repair User', email: 'r@example.com' }],
    tasks: [
      {
        id: 't_cross_1',
        userId,
        title: 'Cross Pipeline Task',
        status: 'completed',
        completedAt: '2026-12-27T08:00:00.000Z',
        createdAt: '2026-12-27T07:00:00.000Z',
        updatedAt: '2026-12-27T08:00:00.000Z',
      },
      {
        id: 't_cross_2',
        userId,
        title: 'Cross Pipeline Task 2',
        status: 'completed',
        completedAt: '2026-12-27T08:00:00.000Z',
        createdAt: '2026-12-27T07:00:00.000Z',
        updatedAt: '2026-12-27T08:00:00.000Z',
      },
      {
        id: 't_cross_3',
        userId,
        title: 'Concurrent Task',
        status: 'completed',
        completedAt: '2026-12-27T08:00:00.000Z',
        createdAt: '2026-12-27T07:00:00.000Z',
        updatedAt: '2026-12-27T08:00:00.000Z',
      },
    ],
    focusSessions: [],
    studyRevisions: [
      {
        id: 'rev_occ_1',
        userId,
        topicId: 'top_1',
        subjectCode: 'DBMS',
        topicTitle: 'Normalization',
        lastStudiedAt: '2026-12-27',
        nextRevisionAt: '2026-12-28',
        intervalDays: 1,
        repetition: 1,
        difficulty: 'medium',
        status: 'scheduled',
        createdAt: '2026-12-20T00:00:00.000Z',
        updatedAt: '2026-12-27T08:00:00.000Z',
      },
    ],
    gamificationProfiles: [],
  } as unknown as DatabaseSchema;
}

describe('Currency & Hunter Economy Logic Repair — 12 Mandatory Tests', () => {
  it('1. Legacy mirror first, Unified event second (different eventIds) grants 1x Coins/XP/Quests', async () => {
    const uid = `rep_1_${Date.now()}`;
    const db = makeDb(uid);

    await syncLegacyAwardIntoUnifiedState(db, uid, {
      eventId: 'leg_ev_1',
      source: 'task_completion',
      sourceId: 't_cross_1',
      authoritativeTotalXp: 10,
    });
    const unifiedRes = await recordServerUnifiedEvent(db, uid, {
      eventId: 'uni_ev_1',
      sourceKey: 'task:t_cross_1',
      ownerUid: uid,
      type: 'TASK_COMPLETED',
      sourceRecordId: 't_cross_1',
      occurredAt: '2026-12-27T08:01:00.000Z',
      verified: true,
    });

    assert.equal(unifiedRes.status, 'duplicate');
    assert.equal(unifiedRes.coinsAwarded, 0);
    assert.equal(unifiedRes.xpAwarded, 0);
    const st = await loadUnifiedServerState(db, uid);
    assert.equal(st.wallet.balance, 10);
    assert.equal(st.wallet.transactions.length, 1);
  });

  it('2. Unified event first, Legacy mirror second (different eventIds) grants 1x Coins/XP/Quests', async () => {
    const uid = `rep_2_${Date.now()}`;
    const db = makeDb(uid);
    // Clear baseline tasks before unified runs so unified applies cleanly as first event
    const savedTasks = db.tasks;
    db.tasks = [];
    await loadUnifiedServerState(db, uid);
    db.tasks = savedTasks;

    const unifiedRes = await recordServerUnifiedEvent(db, uid, {
      eventId: 'uni_ev_2',
      sourceKey: 'task:t_cross_2',
      ownerUid: uid,
      type: 'TASK_COMPLETED',
      sourceRecordId: 't_cross_2',
      occurredAt: '2026-12-27T08:00:00.000Z',
      verified: true,
    });
    assert.equal(unifiedRes.status, 'applied');
    assert.equal(unifiedRes.coinsAwarded, 10);

    await syncLegacyAwardIntoUnifiedState(db, uid, {
      eventId: 'leg_ev_2',
      source: 'task_completion',
      sourceId: 't_cross_2',
      authoritativeTotalXp: 10,
    });
    const st = await loadUnifiedServerState(db, uid);
    assert.equal(st.wallet.balance, 10);
    assert.equal(st.wallet.transactions.length, 1);
  });

  it('3. Concurrent duplicate reward requests across pipelines award at most 1x Coins', async () => {
    const uid = `rep_3_${Date.now()}`;
    const db = makeDb(uid);
    const savedTasks = db.tasks;
    db.tasks = [];
    await loadUnifiedServerState(db, uid);
    db.tasks = savedTasks;

    await Promise.all([
      recordServerUnifiedEvent(db, uid, {
        eventId: 'conc_uni_1',
        sourceKey: 'task:t_cross_3',
        ownerUid: uid,
        type: 'TASK_COMPLETED',
        sourceRecordId: 't_cross_3',
        occurredAt: '2026-12-27T08:00:00.000Z',
        verified: true,
      }),
      syncLegacyAwardIntoUnifiedState(db, uid, {
        eventId: 'conc_leg_1',
        source: 'task_completion',
        sourceId: 't_cross_3',
        authoritativeTotalXp: 10,
      }),
    ]);

    const st = await loadUnifiedServerState(db, uid);
    assert.equal(st.wallet.balance, 10);
    assert.equal(st.wallet.transactions.length, 1);
  });

  it('4-5. Repeated revision occurrences (rep 1, 2, 3) reward once each & ignore client-spoofed repetition', async () => {
    const uid = `rep_rev_${Date.now()}`;
    const db = makeDb(uid);
    const rev = (db as unknown as { studyRevisions: Array<{ repetition: number; updatedAt: string }> }).studyRevisions[0];

    // Occurrence 1
    const r1 = await recordServerUnifiedEvent(db, uid, {
      eventId: 'rev_ev_1',
      sourceKey: 'revision:rev_occ_1:99', // client tries spoofing 99 — server ignores it!
      ownerUid: uid,
      type: 'STUDY_REVISION_COMPLETED',
      sourceRecordId: 'rev_occ_1',
      occurredAt: '2026-12-27T08:00:00.000Z',
      verified: true,
    });
    assert.equal(r1.status, 'applied');
    assert.equal(r1.coinsAwarded, 10);

    // Duplicate retry of Occurrence 1 with a new eventId & spoofed key -> BLOCKED
    const r1Dup = await recordServerUnifiedEvent(db, uid, {
      eventId: 'rev_ev_1_retry',
      sourceKey: 'revision:rev_occ_1:2',
      ownerUid: uid,
      type: 'STUDY_REVISION_COMPLETED',
      sourceRecordId: 'rev_occ_1',
      occurredAt: '2026-12-27T08:02:00.000Z',
      verified: true,
    });
    assert.equal(r1Dup.status, 'duplicate');
    assert.equal(r1Dup.coinsAwarded, 0);

    // Occurrence 2 (real DB advance)
    rev.repetition = 2;
    rev.updatedAt = '2026-12-28T08:00:00.000Z';
    const r2 = await recordServerUnifiedEvent(db, uid, {
      eventId: 'rev_ev_2',
      sourceKey: 'revision:rev_occ_1:2',
      ownerUid: uid,
      type: 'STUDY_REVISION_COMPLETED',
      sourceRecordId: 'rev_occ_1',
      occurredAt: '2026-12-28T08:00:00.000Z',
      verified: true,
    });
    assert.equal(r2.status, 'applied');
    assert.equal(r2.coinsAwarded, 10);

    // Occurrence 3 (real DB advance) + retry
    rev.repetition = 3;
    rev.updatedAt = '2026-12-31T08:00:00.000Z';
    const r3 = await recordServerUnifiedEvent(db, uid, {
      eventId: 'rev_ev_3',
      sourceKey: 'revision:rev_occ_1:3',
      ownerUid: uid,
      type: 'STUDY_REVISION_COMPLETED',
      sourceRecordId: 'rev_occ_1',
      occurredAt: '2026-12-31T08:00:00.000Z',
      verified: true,
    });
    const r3Dup = await recordServerUnifiedEvent(db, uid, {
      eventId: 'rev_ev_3_retry',
      sourceKey: 'revision:rev_occ_1:3',
      ownerUid: uid,
      type: 'STUDY_REVISION_COMPLETED',
      sourceRecordId: 'rev_occ_1',
      occurredAt: '2026-12-31T08:01:00.000Z',
      verified: true,
    });
    assert.equal(r3.status, 'applied');
    assert.equal(r3Dup.status, 'duplicate');

    const st = await loadUnifiedServerState(db, uid);
    assert.equal(st.wallet.balance, 30);
    assert.equal(st.wallet.transactions.length, 3);
  });

  it('6-7. Hidden Dungeon Key purchase -> S-Rank Gate deducts atomically -> duplicate retry safe -> standalone use blocked', async () => {
    const uid = `rep_key_${Date.now()}`;
    const db = makeDb(uid);
    const st = await loadUnifiedServerState(db, uid);
    st.wallet.balance = 120;
    st.wallet.totalEarned = 120;

    const buy = await purchaseServerRelicItem(db, uid, 'hidden_dungeon_key', 'req_k_buy_1');
    assert.equal(buy.status, 'purchased');
    assert.equal(buy.rpgState.relicInventory.hidden_dungeon_key, 1);

    // Standalone use-relic MUST NOT destroy the key without creating a Gate
    const badUse = await useServerUnifiedRelic(db, uid, {
      relicId: 'hidden_dungeon_key',
      requestId: 'req_k_bad_use',
    });
    assert.equal(badUse.status, 'invalid');
    assert.equal(badUse.rpgState.relicInventory.hidden_dungeon_key, 1);

    // S-Rank Gate creation consumes key atomically
    const gate = await createServerDungeonRun(db, uid, {
      title: 'Red Gate Final',
      grade: 's_rank',
      requestId: 'req_gate_s1',
    });
    assert.equal(gate.status, 'created');
    assert.equal(gate.run?.consumedKey, true);
    assert.equal(gate.rpgState.relicInventory.hidden_dungeon_key, 0);

    // Duplicate retry returns duplicate with 0 extra keys deducted
    const gateDup = await createServerDungeonRun(db, uid, {
      title: 'Red Gate Final',
      grade: 's_rank',
      requestId: 'req_gate_s1',
    });
    assert.equal(gateDup.status, 'duplicate');
    assert.equal(gateDup.rpgState.relicInventory.hidden_dungeon_key, 0);
  });

  it('8. Mandatory requestId enforced for relic use, dungeon create & legion summon', async () => {
    const uid = `rep_req_${Date.now()}`;
    const db = makeDb(uid);
    const st = await loadUnifiedServerState(db, uid);
    st.rpgState.relicInventory.health_potion = 1;
    st.rpgState.relicInventory.shadow_stone = 1;

    const noRelicReq = await useServerUnifiedRelic(db, uid, { relicId: 'health_potion' });
    assert.equal(noRelicReq.status, 'invalid');
    assert.equal(noRelicReq.rpgState.relicInventory.health_potion, 1);

    const noGateReq = await createServerDungeonRun(db, uid, { title: 'Test', grade: 'normal' });
    assert.equal(noGateReq.status, 'invalid');

    const noSummonReq = await summonServerLegionAlly(db, uid, {
      name: 'Igris',
      origin: 'Test',
      bonusStat: 'STR',
    });
    assert.equal(noSummonReq.status, 'invalid');
    assert.equal(noSummonReq.rpgState.relicInventory.shadow_stone, 1);
  });

  it('9-10. Health Potion rejected against defeated Boss; concurrent consumption deducts at most 1', async () => {
    const uid = `rep_pot_${Date.now()}`;
    const db = makeDb(uid);
    const st = await loadUnifiedServerState(db, uid);
    st.rpgState.relicInventory.health_potion = 2;
    const origHp = st.rpgState.activeBoss.currentHp;

    // Concurrent same-request consumption hits boss once & deducts 1 potion
    const [p1, p2] = await Promise.all([
      useServerUnifiedRelic(db, uid, { relicId: 'health_potion', requestId: 'pot_conc_1' }),
      useServerUnifiedRelic(db, uid, { relicId: 'health_potion', requestId: 'pot_conc_1' }),
    ]);
    assert.deepEqual([p1.status, p2.status].sort(), ['duplicate', 'used']);
    const afterUse = await loadUnifiedServerState(db, uid);
    assert.equal(afterUse.rpgState.relicInventory.health_potion, 1);
    assert.equal(afterUse.rpgState.activeBoss.currentHp, Math.max(0, origHp - 10));

    // Mark boss defeated -> potion rejected without losing inventory
    afterUse.rpgState.activeBoss.defeated = true;
    afterUse.rpgState.activeBoss.currentHp = 0;
    const onDefeated = await useServerUnifiedRelic(db, uid, {
      relicId: 'health_potion',
      requestId: 'pot_dead_boss',
    });
    assert.equal(onDefeated.status, 'invalid');
    assert.equal(onDefeated.rpgState.relicInventory.health_potion, 1);
  });

  it('11-12. Shadow Stone guest/auth price parity & full wallet ledger reconciliation', async () => {
    const canonicalPrice = CANONICAL_RELIC_ITEMS.find((i) => i.id === 'shadow_stone')?.costCoins;
    assert.equal(SHOP_CATALOG.shadow_stone.priceCoins, canonicalPrice);
    assert.equal(canonicalPrice, 100);

    const uid = `rep_rec_${Date.now()}`;
    const db = makeDb(uid);
    const st = await loadUnifiedServerState(db, uid);
    st.wallet.balance = 100;
    st.wallet.totalEarned = 100;

    const buy = await purchaseServerRelicItem(db, uid, 'shadow_stone', 'req_stone_parity');
    assert.equal(buy.status, 'purchased');
    assert.equal(buy.wallet.balance, 0);
    assert.equal(buy.wallet.transactions[0].balanceBefore, 100);
    assert.equal(buy.wallet.transactions[0].balanceAfter, 0);
    assert.equal(reconcileWalletLedger(buy.wallet).ok, true);
  });
});
