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

import {
  getUnifiedRpgViewModel,
  loadCachedAuthoritativeStudyXp,
  saveCachedAuthoritativeStudyXp,
} from '../src/features/gamification/unified/unifiedRpgViewModel.ts';
import { createDefaultHunterState } from '../src/features/gamification/hunterSystemEngine.ts';
import {
  resolveUnifiedStageArtwork,
  UNIFIED_THEME_PRESENTATION,
} from '../src/features/gamification/unified/unifiedSystemsEngine.ts';
import { UNIFIED_RANK_STAGES } from '../src/features/gamification/unified/unifiedRpgEngine.ts';

test('1. Single shared view model returns identical XP, Level, Rank & Coins across all 5 themes', () => {
  lsMap.clear();
  const uid = 'uid_cutover_1';
  const hunter = {
    ...createDefaultHunterState(uid, '2026-12-26'),
    coins: 275,
    exp: 4_000, // MUST NOT be added to Overall XP
    totalPomodoros: 12,
    totalVerifiedFocusMinutes: 300,
    academic: {
      ...createDefaultHunterState(uid, '2026-12-26').academic!,
      academicXp: 900, // MUST NOT be added to Overall XP
      completedTopicsCount: 8,
    },
  };

  saveCachedAuthoritativeStudyXp(uid, 14_103);

  const worldIds = Object.keys(UNIFIED_THEME_PRESENTATION);
  assert.equal(worldIds.length, 5);

  const results = worldIds.map((worldId) =>
    getUnifiedRpgViewModel({
      uid,
      worldId,
      authoritativeStudyXp: 14_103,
      authoritativeHydrated: true,
      hunterState: hunter,
    })
  );

  for (const vm of results) {
    assert.equal(vm.isLoading, false);
    assert.equal(vm.overallXp, 14_103, 'MUST use authoritative baseline and NOT sum Hunter XP');
    assert.equal(vm.overallLevel, 30);
    assert.equal(vm.coins, 275);
    assert.equal(vm.rankStageId, results[0].rankStageId);
    assert.equal(vm.academic.topicsMastered, 8);
    assert.equal(vm.combat.verifiedFocusSessions, 0, 'Unverified legacy totalPomodoros must NOT be blindly trusted');
    assert.equal(vm.skillPointsTotal, 15);
  }
});

test('2. Hydration guard prevents Level 1 / 0 XP flash, blocks stale local lower write, allows server correction', () => {
  lsMap.clear();
  const uid = 'uid_hydrate_1';

  // Before any authoritative or cached XP exists, isLoading is TRUE (skeleton shown)
  const loadingVm = getUnifiedRpgViewModel({
    uid,
    authoritativeStudyXp: null,
    authoritativeHydrated: false,
  });
  assert.equal(loadingVm.isLoading, true);

  // Saving higher authoritative XP cannot be overwritten by an unverified lower local write
  saveCachedAuthoritativeStudyXp(uid, 14_103);
  saveCachedAuthoritativeStudyXp(uid, 500);
  assert.equal(loadCachedAuthoritativeStudyXp(uid), 14_103);

  // Authoritative server correction CAN legitimately lower a stale cache
  saveCachedAuthoritativeStudyXp(uid, 12_000, { allowLowerServerCorrection: true });
  assert.equal(loadCachedAuthoritativeStudyXp(uid), 12_000);
  saveCachedAuthoritativeStudyXp(uid, 14_103, { allowLowerServerCorrection: true });
  assert.equal(loadCachedAuthoritativeStudyXp(uid), 14_103);

  // Switching tabs before live fetch resolves still displays cached 14,103 XP (no Lv 1 / 0 XP flash)
  const tabSwitchVm = getUnifiedRpgViewModel({
    uid,
    authoritativeStudyXp: null,
    authoritativeHydrated: false,
  });
  assert.equal(tabSwitchVm.isLoading, false);
  assert.equal(tabSwitchVm.overallXp, 14_103);
  assert.equal(tabSwitchVm.overallLevel, 30);

  // Different UID never leaks previous user's cached XP
  const otherUidVm = getUnifiedRpgViewModel({
    uid: 'uid_someone_else',
    authoritativeStudyXp: null,
    authoritativeHydrated: false,
  });
  assert.equal(otherUidVm.isLoading, true);
  assert.equal(otherUidVm.overallXp, 0);
});

test('3. Live UI integration: Hub, Hunter & SystemQuestsSection all consume canonical Unified view', () => {
  const hubSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/GamificationHubView.tsx'),
    'utf8'
  );
  const hunterSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/HunterSystemView.tsx'),
    'utf8'
  );
  const questsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/SystemQuestsSection.tsx'),
    'utf8'
  );

  assert.ok(hubSrc.includes('<UnifiedRpgOverviewPanel'));
  assert.ok(hubSrc.includes('Academic Branch ·'));
  assert.ok(!hubSrc.includes('Hunter Acad. Lv.'));
  assert.ok(hunterSrc.includes('<UnifiedRpgOverviewPanel'));
  assert.ok(hunterSrc.includes('api\n      .getUnifiedRpgProfile()') || hunterSrc.includes('getUnifiedRpgProfile()'));
  assert.ok(hunterSrc.includes('level={unifiedVm.overallLevel}'));
  assert.ok(hunterSrc.includes('xp={unifiedVm.currentLevelXp}'));
  assert.ok(hunterSrc.includes('rankCurrent={unifiedRankCurrent}'));
  assert.ok(hunterSrc.includes('coins={unifiedVm.coins}'));
  // Game Mode OFF must still render UnifiedRpgOverviewPanel in BOTH branches
  const overviewCount = hunterSrc.split('<UnifiedRpgOverviewPanel').length - 1;
  assert.ok(overviewCount >= 3, 'Expected UnifiedRpgOverviewPanel in Game Mode OFF (academic & default) and ON');
  // Old 7-rank Pomodoro gallery replaced by canonical 21-stage Unified Rank gallery
  assert.ok(hunterSrc.includes('data-unified-rank-gallery="21-stage"'));
  assert.ok(!hunterSrc.includes('/7 Unlocked · {hunter.totalPomodoros} Verified Pomodoros'));
  assert.ok(questsSrc.includes('getUnifiedRpgViewModel('));
  assert.ok(!questsSrc.includes('Syncing with Server'));
  assert.ok(questsSrc.includes('Loading canonical progression'));
});

test('4. All 21 canonical stages map explicitly to tier_0..tier_6 artwork across all 5 worlds', () => {
  const worlds = Object.keys(UNIFIED_THEME_PRESENTATION);
  assert.equal(worlds.length, 5);
  assert.equal(UNIFIED_RANK_STAGES.length, 21);

  for (const worldId of worlds) {
    for (const stage of UNIFIED_RANK_STAGES) {
      const art = resolveUnifiedStageArtwork(worldId, stage.id);
      const expectedTierIdx = Math.floor((stage.stageOrder - 1) / 3);
      assert.equal(art.artworkRankId, `tier_${expectedTierIdx}`);
      assert.equal(art.tierOrder, expectedTierIdx + 1);
      assert.ok(art.displayLabel.trim().length > 0);
    }
  }
});
