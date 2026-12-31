import './test_bootstrap.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GUEST_PROGRESSION_RESET_VERSION,
  isGuestOrLocalProgressionUid,
  runGuestProgressionResetForAllLocalKeys,
  runGuestProgressionResetMigration,
} from '../src/features/gamification/guestProgressionReset.ts';
import { loadHunterState } from '../src/features/gamification/hunterSystemEngine.ts';
import { loadUnifiedCharacterProgress } from '../src/features/gamification/unified/unifiedRpgStore.ts';
import { getPendingProgressionRetries } from '../src/features/gamification/progressionDispatcher.ts';

function setupMockLocalStorage(): Map<string, string> {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    get length() {
      return store.size;
    },
    key(idx: number) {
      return Array.from(store.keys())[idx] ?? null;
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, val: string) {
      store.set(key, String(val));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
  return store;
}

test('Guest Progression Reset: preserves Guest XP=0 invariant, skips unnecessary writes at baseline, clears stale caches/queues, and preserves economy & unrelated data', () => {
  const prevStorage = (globalThis as any).localStorage;
  const store = setupMockLocalStorage();
  try {
    // 1. Fresh Guest Mode already at 0 XP -> no unnecessary progression writes
    const freshRes = runGuestProgressionResetMigration('usr_guest');
    assert.equal(freshRes.applied, false);
    assert.equal(freshRes.alreadyAtBaseline, true);
    assert.deepEqual(freshRes.modifiedKeys, []);
    assert.equal(loadUnifiedCharacterProgress('usr_guest').overallXp, 0);
    assert.equal(loadHunterState('usr_guest').xp, 0);

    // 2. Guest with stale cached/local progression & retry/outbox entries
    const guestUid = 'gst_demo_user_001';
    store.set(
      `ff_unified_rpg_v1_${guestUid}`,
      JSON.stringify({
        schemaVersion: 1,
        ownerUid: guestUid,
        unifiedRpgEnabled: false,
        overallXp: 14_500,
        overallLevel: 28,
        currentStageId: 'D_PLUS',
        processedEventIds: ['pomodoro:old_1'],
      })
    );
    store.set(`ff_unified_auth_xp_cache_v1_${guestUid}`, '14500');
    store.set(
      `ff_hunter_system_v1_${guestUid}`,
      JSON.stringify({
        uid: guestUid,
        level: 28,
        xp: 14_500,
        coins: 850,
        totalPomodoros: 40,
        shopInventory: { health_potion: 3, streak_freeze: 1 },
        loot: { mana_crystal: 5, shadow_stone: 2 },
        academic: { academicXp: 900, academicLevel: 6 },
      })
    );
    store.set(`ff_guest_v2_${guestUid}_tasks`, JSON.stringify([{ id: 't1', title: 'Keep Me' }]));
    store.set(`ff_guest_v2_${guestUid}_expenses`, JSON.stringify([{ id: 'e1', amountPaise: 5000 }]));
    store.set(
      `ff_progression_retry_queue_v1_${guestUid}`,
      JSON.stringify([
        {
          attempts: 1,
          event: {
            eventId: 'pomodoro:stale_retry_1',
            eventType: 'pomodoro_completed',
            sourceModule: 'pomodoro',
            userId: guestUid,
            occurredAt: '2026-12-30T00:00:00.000Z',
            xpDelta: 50,
          },
        },
      ])
    );
    store.set(
      `ff_firestore_outbox_v1_${guestUid}`,
      JSON.stringify([
        { id: 'op_xp_1', collection: 'gamification', op: 'set' },
        { id: 'op_task_1', collection: 'tasks', op: 'set' },
      ])
    );

    const firebaseUid = 'ulExgQM9Y5gMaOrjLfGk0FdzARm1';
    store.set(`ff_unified_rpg_v1_${firebaseUid}`, JSON.stringify({ schemaVersion: 1, ownerUid: firebaseUid, overallXp: 9999 }));

    assert.equal(isGuestOrLocalProgressionUid(guestUid), true);
    assert.equal(isGuestOrLocalProgressionUid(firebaseUid), false);

    const results = runGuestProgressionResetForAllLocalKeys();
    const guestRes = results.find((r) => r.uid === guestUid);
    assert.ok(guestRes);
    assert.equal(guestRes.applied, true);
    assert.equal(guestRes.clearedRetryQueueCount, 1);
    assert.equal(guestRes.filteredOutboxCount, 1);

    const unifiedAfter = loadUnifiedCharacterProgress(guestUid);
    assert.equal(unifiedAfter.overallXp, 0);
    assert.equal(unifiedAfter.overallLevel, 1);
    assert.equal(unifiedAfter.currentStageId, 'E_MINUS');

    const hunterAfter = loadHunterState(guestUid) as any;
    assert.equal(hunterAfter.xp, 0);
    assert.equal(hunterAfter.level, 1);
    assert.equal(hunterAfter.coins, 850);
    assert.equal(hunterAfter.shopInventory.health_potion, 3);
    assert.equal(hunterAfter.shopInventory.streak_freeze, 1);
    assert.equal(hunterAfter.loot.mana_crystal, 5);
    assert.equal(hunterAfter.loot.shadow_stone, 2);
    assert.equal(hunterAfter.academic.academicXp, 0);
    assert.equal(hunterAfter.academic.academicLevel, 1);

    // Unrelated local data & non-progression outbox preserved
    assert.equal(JSON.parse(store.get(`ff_guest_v2_${guestUid}_tasks`)!)[0].title, 'Keep Me');
    assert.equal(JSON.parse(store.get(`ff_guest_v2_${guestUid}_expenses`)!)[0].amountPaise, 5000);
    assert.deepEqual(getPendingProgressionRetries(guestUid), []);
    const remainingOutbox = JSON.parse(store.get(`ff_firestore_outbox_v1_${guestUid}`)!);
    assert.equal(remainingOutbox.length, 1);
    assert.equal(remainingOutbox[0].id, 'op_task_1');
    assert.equal(store.get(`ff_unified_auth_xp_cache_v1_${guestUid}`), '0');

    // Signed-in Firebase user local cache untouched
    assert.equal(JSON.parse(store.get(`ff_unified_rpg_v1_${firebaseUid}`)!).overallXp, 9999);
    const nonGuestRes = runGuestProgressionResetMigration(firebaseUid);
    assert.equal(nonGuestRes.skippedNonGuest, true);
    assert.equal(nonGuestRes.applied, false);

    // Idempotent on second run
    const secondRun = runGuestProgressionResetMigration(guestUid, {
      migrationVersion: GUEST_PROGRESSION_RESET_VERSION,
    });
    assert.equal(secondRun.alreadyMigrated, true);
    assert.equal(secondRun.applied, false);
    assert.deepEqual(secondRun.modifiedKeys, []);
  } finally {
    if (prevStorage === undefined) delete (globalThis as any).localStorage;
    else (globalThis as any).localStorage = prevStorage;
  }
});
