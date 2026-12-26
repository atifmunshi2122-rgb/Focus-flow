import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import type { DatabaseSchema } from '../server/db.ts';
import {
  clearMemoryUnifiedStatesForTests,
  loadUnifiedServerState,
  summonServerLegionAlly,
} from '../server/unifiedRpgServerService.ts';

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

test('Phase 4.1: Legion rejects SEN/invalid stat, retries idempotently, and permits same-name new deliberate summon', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = makeEmptyDb();
  const uid = 'guest_p4_legion';

  const st = await loadUnifiedServerState(db, uid);
  st.rpgState.relicInventory.shadow_stone = 2;

  // Rejects unsupported SEN stat (matches canonical 5-stat HunterStatKey)
  const badSen = await summonServerLegionAlly(db, uid, {
    name: 'Igris',
    origin: 'Deep Focus',
    bonusStat: 'SEN',
    requestId: 'req_sen_bad',
  });
  assert.equal(badSen.status, 'invalid');
  assert.equal(badSen.rpgState.relicInventory.shadow_stone, 2);

  // First deliberate summon consumes 1 stone
  const first = await summonServerLegionAlly(db, uid, {
    name: 'Igris',
    origin: 'Deep Focus',
    bonusStat: 'INT',
    requestId: 'req_igris_intent_1',
  });
  assert.equal(first.status, 'summoned');
  assert.equal(first.rpgState.relicInventory.shadow_stone, 1);
  assert.equal(first.rpgState.legionSoldiers.length, 1);

  // Network retry with SAME requestId returns duplicate without deducting stone
  const retry = await summonServerLegionAlly(db, uid, {
    name: 'Igris',
    origin: 'Deep Focus',
    bonusStat: 'INT',
    requestId: 'req_igris_intent_1',
  });
  assert.equal(retry.status, 'duplicate');
  assert.equal(retry.rpgState.relicInventory.shadow_stone, 1);
  assert.equal(retry.rpgState.legionSoldiers.length, 1);

  // Second DELIBERATE summon with SAME name & stat using a FRESH requestId succeeds
  const second = await summonServerLegionAlly(db, uid, {
    name: 'Igris',
    origin: 'Exam Week',
    bonusStat: 'INT',
    requestId: 'req_igris_intent_2',
  });
  assert.equal(second.status, 'summoned');
  assert.equal(second.rpgState.relicInventory.shadow_stone, 0);
  assert.equal(second.rpgState.legionSoldiers.length, 2);

  // Third summon with 0 stones blocked
  const empty = await summonServerLegionAlly(db, uid, {
    name: 'Tank',
    origin: 'Streak',
    bonusStat: 'STR',
    requestId: 'req_tank_no_stone',
  });
  assert.equal(empty.status, 'insufficient_stones');
});

test('Phase 4.2: HunterSystemView Legion UI renders server roster, server stone count & updates unifiedServerSnap', () => {
  const code = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/HunterSystemView.tsx'),
    'utf8'
  );
  assert.match(code, /summonUnifiedLegionAllyWithResult/);
  assert.match(code, /pendingSummonReqRef/);
  assert.match(code, /unifiedServerSnap\?\.rpgState\?\.legionSoldiers/);
  assert.match(code, /unifiedServerSnap\?\.rpgState\?\.relicInventory\?\.shadow_stone/);
  assert.match(code, /createOperationRequestId\('sum'\)/);
  assert.doesNotMatch(code, /sum_\$\{uid\}_\$\{name\.trim\(\)/);
});
