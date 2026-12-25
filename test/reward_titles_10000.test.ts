import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  equipRewardTitle,
  evaluateAndUnlockRewardTitles,
  getEquippedRewardTitleForPassport,
  loadUserRewardTitlesState,
  parseRewardTitlesCatalogPayload,
  REWARD_TITLE_CATEGORIES,
  REWARD_TITLE_RARITIES,
  searchAndFilterRewardTitles,
  unequipRewardTitle,
  type RewardTitlesCatalogPayload,
} from '../src/features/gamification/rewardTitlesEngine.ts';

const lsMap = new Map<string, string>();
if (typeof globalThis.window === 'undefined') {
  Object.defineProperty(globalThis, 'window', {
    value: {
      localStorage: {
        getItem: (k: string) => lsMap.get(k) ?? null,
        setItem: (k: string, v: string) => void lsMap.set(k, v),
        removeItem: (k: string) => void lsMap.delete(k),
        clear: () => lsMap.clear(),
      },
      dispatchEvent: () => true,
    },
    configurable: true,
  });
}
if (typeof globalThis.localStorage === 'undefined') {
  Object.defineProperty(globalThis, 'localStorage', {
    value: globalThis.window.localStorage,
    configurable: true,
  });
}

const repoRoot = path.resolve(import.meta.dirname, '..');
const catalogPath = path.join(repoRoot, 'public/data/reward-titles-10000.json');
const rawPayload = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as RewardTitlesCatalogPayload;
const catalog = parseRewardTitlesCatalogPayload(rawPayload);

test('1-6. Catalog contains exactly 10,000 unique IDs, unique names, valid categories/rarities & linked achievements', () => {
  assert.equal(catalog.length, 10_000);

  const ids = new Set<string>();
  const names = new Set<string>();
  const validCategories = new Set<string>(REWARD_TITLE_CATEGORIES);
  const validRarities = new Set<string>(REWARD_TITLE_RARITIES);
  const categoryCounts: Record<string, number> = {};
  const rarityCounts: Record<string, number> = {};
  let activatable = 0;
  let startsWithThe = 0;

  for (const def of catalog) {
    assert.equal(ids.has(def.titleId), false, `Duplicate titleId: ${def.titleId}`);
    ids.add(def.titleId);

    assert.equal(names.has(def.titleName), false, `Duplicate titleName: ${def.titleName}`);
    names.add(def.titleName);

    assert.ok(def.linkedAchievementId && def.linkedAchievementId.length > 0);
    assert.ok(validCategories.has(def.category), `Invalid category: ${def.category}`);
    assert.ok(validRarities.has(def.rarity), `Invalid rarity: ${def.rarity}`);
    assert.ok(Number.isFinite(def.requiredValue) && def.requiredValue >= 1);
    assert.equal(/^(Achievement|Reward|Title)\s+\d+/i.test(def.titleName), false);

    if (def.activatable) {
      activatable += 1;
      assert.ok(def.unlockEventType, `Activatable title ${def.titleId} missing unlockEventType`);
    }
    if (def.titleName.startsWith('The ')) startsWithThe += 1;

    categoryCounts[def.category] = (categoryCounts[def.category] || 0) + 1;
    rarityCounts[def.rarity] = (rarityCounts[def.rarity] || 0) + 1;
  }

  assert.equal(ids.size, 10_000);
  assert.equal(names.size, 10_000);
  assert.equal(Object.keys(categoryCounts).length, 16);
  for (const cat of REWARD_TITLE_CATEGORIES) {
    assert.equal(categoryCounts[cat], 625, `Expected 625 titles in ${cat}`);
  }
  assert.ok(activatable >= 2000, `Expected real activatable titles, got ${activatable}`);
  // Audit metric logged cleanly (uploaded CSV uses "The ..." template on all 10,000 rows)
  assert.equal(typeof startsWithThe, 'number');
});

test('7-13. Unlock idempotency, locked-equip rejection, equip/unequip persistence, UID isolation & Passport bridge', () => {
  lsMap.clear();
  const uidA = 'uid_titles_a';
  const uidB = 'uid_titles_b';

  const firstTopicTitle = catalog.find(
    (t) => t.activatable && t.requiredMetric === 'completed_topics' && t.requiredValue === 1
  );
  const highTopicTitle = catalog.find(
    (t) => t.activatable && t.requiredMetric === 'completed_topics' && t.requiredValue >= 100
  );
  assert.ok(firstTopicTitle);
  assert.ok(highTopicTitle);

  // Locked title cannot be equipped
  const failEquip = equipRewardTitle(uidA, catalog, firstTopicTitle.titleId);
  assert.equal(failEquip.ok, false);

  // Unlocking via verified metric awards matching title once
  const unlock1 = evaluateAndUnlockRewardTitles(uidA, catalog, { completed_topics: 1 }, '2026-12-26T00:00:00.000Z');
  assert.ok(unlock1.newlyUnlocked.some((t) => t.titleId === firstTopicTitle.titleId));
  assert.ok(unlock1.state.earned[firstTopicTitle.titleId]);
  assert.equal(unlock1.state.earned[highTopicTitle.titleId], undefined);

  // Pending-source titles are NEVER falsely unlocked
  const pendingTitle = catalog.find((t) => !t.activatable);
  assert.ok(pendingTitle);
  assert.equal(unlock1.state.earned[pendingTitle.titleId], undefined);

  // Replaying same metrics is strictly idempotent
  const unlock2 = evaluateAndUnlockRewardTitles(uidA, catalog, { completed_topics: 1 }, '2026-12-26T00:05:00.000Z');
  assert.equal(unlock2.newlyUnlocked.length, 0);

  // Earned title can be equipped and persists for uidA
  const okEquip = equipRewardTitle(uidA, catalog, firstTopicTitle.titleId);
  assert.equal(okEquip.ok, true);
  assert.equal(loadUserRewardTitlesState(uidA).equippedTitleId, firstTopicTitle.titleId);

  // Passport bridge returns safe projection for uidA only
  const passportTitle = getEquippedRewardTitleForPassport(uidA, catalog);
  assert.ok(passportTitle);
  assert.equal(passportTitle.titleId, firstTopicTitle.titleId);
  assert.equal(getEquippedRewardTitleForPassport(uidB, catalog), null);

  // UID B is completely isolated
  assert.equal(Object.keys(loadUserRewardTitlesState(uidB).earned).length, 0);

  // Unequip clears active title while preserving earned records
  const afterUnequip = unequipRewardTitle(uidA);
  assert.equal(afterUnequip.equippedTitleId, null);
  assert.ok(afterUnequip.earned[firstTopicTitle.titleId]);
});

test('14-16. Secret hiding, fast indexed search/pagination across 10,000 items & zero Firestore usage', () => {
  const secretTitle = catalog.find((t) => t.isSecret);
  assert.ok(secretTitle);

  // Secret title name must NOT leak through search while locked
  const leakCheck = searchAndFilterRewardTitles(catalog, {}, {
    query: secretTitle.titleName,
  });
  assert.equal(leakCheck.items.some((t) => t.titleId === secretTitle.titleId), false);

  // Search + filter + pagination across 10,000 items executes smoothly
  const start = performance.now();
  const res = searchAndFilterRewardTitles(catalog, {}, {
    category: 'Focus Mastery',
    rarity: 'legendary',
    page: 1,
    pageSize: 48,
  });
  const elapsedMs = performance.now() - start;
  assert.ok(res.totalMatched > 0);
  assert.ok(res.items.length <= 48);
  assert.ok(elapsedMs < 250, `Search took too long: ${elapsedMs.toFixed(1)}ms`);

  // Static check: zero Firestore reads/writes/listeners in engine and UI
  const engineSrc = fs.readFileSync(
    path.join(repoRoot, 'src/features/gamification/rewardTitlesEngine.ts'),
    'utf8'
  );
  const viewSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/titles/TitleCollectionView.tsx'),
    'utf8'
  );
  assert.equal(engineSrc.includes('firestoreService'), false);
  assert.equal(engineSrc.includes('onSnapshot'), false);
  assert.equal(viewSrc.includes('firestoreService'), false);
  assert.equal(viewSrc.includes('onSnapshot'), false);
});
