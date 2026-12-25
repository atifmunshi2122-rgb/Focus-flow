import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  GAME_THEME_SKINS,
  getThemeSkin,
  loadGameModeSettings,
  resolveThemeRank,
  saveGameModeSettings,
  type GameThemeId,
} from '../src/features/gamification/gameMode/gameModeStore.ts';
import { HUNTER_RANKS } from '../src/features/gamification/hunterSystemEngine.ts';
import {
  HUNTER_RANK_ARTWORK,
  WORLD_ARTWORK_FOLDERS,
  getHunterRankArtworkInventory,
  isSafeLocalArtworkPath,
  listWorldRankArtwork,
  resolveHunterRankArtwork,
  resolveWorldRankProgression,
} from '../src/features/gamification/hunterRankArtwork.ts';
import {
  RANK_ARTWORK_MANIFEST,
  listWorldRankArtworkEntries,
  resolveRankArtworkEntry,
} from '../src/components/gamification/passport/artwork/RankArtworkManifest.ts';
import {
  HunterRankArtwork,
  clearHunterRankArtworkCache,
  hasArtworkUrlFailed,
  markArtworkUrlFailed,
  resolveArtworkCandidateChain,
} from '../src/components/gamification/HunterRankArtwork.tsx';
import { HunterRankShowcase } from '../src/components/gamification/passport/HunterRankShowcase.tsx';
import { resolveWorldPresentation } from '../src/features/gamification/worlds/worldRegistry.ts';
import type { AchievementPassportSnapshot } from '../src/features/achievement-passport/types.ts';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');

const EXPECTED_WORLD_RANKS: Record<
  GameThemeId,
  Array<{ rank: string; title: string }>
> = {
  solo_leveling: [
    { rank: 'E', title: 'Awakened Apprentice' },
    { rank: 'D', title: 'Official Hunter' },
    { rank: 'C', title: 'Skilled Hunter' },
    { rank: 'B', title: 'Elite Hunter' },
    { rank: 'A', title: 'High-Level Hunter' },
    { rank: 'S', title: 'Nation-Level Power' },
    { rank: 'Monarch', title: 'Monarch of Shadows' },
  ],
  jujutsu_kaisen: [
    { rank: 'Grade 4', title: 'First-Year Sorcerer' },
    { rank: 'Grade 3', title: 'Field Sorcerer' },
    { rank: 'Semi-2', title: 'Vow Keeper' },
    { rank: 'Grade 2', title: 'Domain Tactician' },
    { rank: 'Semi-1', title: 'Cursed Technique Master' },
    { rank: 'Grade 1', title: 'Apex Sorcerer' },
    { rank: 'Special Grade', title: 'Honored One' },
  ],
  soulsborne: [
    { rank: 'Tarnished', title: 'Maidenless Wanderer' },
    { rank: 'Ashen One', title: 'Ember Seeker' },
    { rank: 'Kindled', title: 'Oathbound Knight' },
    { rank: 'Champion', title: 'Cinder Slayer' },
    { rank: 'Demigod', title: 'Shardbearer' },
    { rank: 'Lord of Cinder', title: 'Heir of Fire' },
    { rank: 'Elden Lord', title: 'Monarch of the Erdtree' },
  ],
  cyberpunk: [
    { rank: 'Script Kiddie', title: 'Street Deck Rookie' },
    { rank: 'Runner', title: 'Sub-Net Intruder' },
    { rank: 'Fixer', title: 'Contract Specialist' },
    { rank: 'Breacher', title: 'Blackwall Diver' },
    { rank: 'Cyberdeck Ace', title: 'Overclock Architect' },
    { rank: 'Legend', title: 'Afterlife Icon' },
    { rank: 'Netrunner Legend', title: 'Ghost in the Grid' },
  ],
  minimal_rpg: [
    { rank: 'Lv.1', title: 'Novice' },
    { rank: 'Lv.2', title: 'Apprentice' },
    { rank: 'Lv.3', title: 'Practitioner' },
    { rank: 'Lv.4', title: 'Specialist' },
    { rank: 'Lv.5', title: 'Expert' },
    { rank: 'Lv.6', title: 'Master' },
    { rank: 'Grandmaster', title: 'Focus Grandmaster' },
  ],
};

test('1-5. All 5 worlds exist with exactly 7 ranks in exact engine order and thresholds', () => {
  const worldIds = Object.keys(EXPECTED_WORLD_RANKS) as GameThemeId[];
  assert.equal(GAME_THEME_SKINS.length, 5);
  assert.equal(HUNTER_RANK_ARTWORK.length, 35);

  const expectedThresholds = [0, 10, 50, 150, 300, 500, 1000];
  const expectedEngineCodes = ['E', 'D', 'C', 'B', 'A', 'S', 'Monarch'];

  for (const worldId of worldIds) {
    const entries = listWorldRankArtwork(worldId);
    assert.equal(entries.length, 7, `${worldId} must have exactly 7 ranks`);

    entries.forEach((entry, idx) => {
      const expected = EXPECTED_WORLD_RANKS[worldId][idx];
      assert.equal(entry.rankId, `tier_${idx}`);
      assert.equal(entry.rankOrder, idx + 1);
      assert.equal(entry.engineRankCode, expectedEngineCodes[idx]);
      assert.equal(entry.rankName, expected.rank);
      assert.equal(entry.rankTitle, expected.title);
      assert.equal(entry.minPomodoros, expectedThresholds[idx]);
      assert.equal(
        entry.imagePath,
        `/assets/hunter-ranks/${WORLD_ARTWORK_FOLDERS[worldId]}/rank-0${idx + 1}.webp`
      );
      assert.equal(
        entry.fallbackImage,
        `/assets/hunter-ranks/${WORLD_ARTWORK_FOLDERS[worldId]}/rank-0${idx + 1}.png`
      );
      assert.ok(entry.accessibilityLabel.includes(expected.rank));
      assert.ok(entry.accessibilityLabel.includes(expected.title));
    });
  }
});

test('6. Artwork resolver maps canonical rankId, rank-0X slug, order, engine code, and world name', () => {
  const byTier = resolveHunterRankArtwork('jujutsu_kaisen', 'tier_3');
  const bySlug = resolveHunterRankArtwork('jujutsu_kaisen', 'rank-04');
  const byOrder = resolveHunterRankArtwork('jujutsu_kaisen', 4);
  const byEngineCode = resolveHunterRankArtwork('jujutsu_kaisen', 'B');
  const byWorldName = resolveHunterRankArtwork('jujutsu_kaisen', 'Grade 2');

  assert.equal(byTier.rankName, 'Grade 2');
  assert.equal(bySlug.rankId, 'tier_3');
  assert.equal(byOrder.rankId, 'tier_3');
  assert.equal(byEngineCode.rankId, 'tier_3');
  assert.equal(byWorldName.rankId, 'tier_3');
  assert.equal(byWorldName.imagePath, '/assets/hunter-ranks/jujutsu-inspired/rank-04.webp');
});

test('7. Disk artwork inventory matches registry (28 present WebP files, 7 missing in minimal-rpg)', () => {
  const inventory = getHunterRankArtworkInventory();
  assert.equal(inventory.totalSlots, 35);
  assert.equal(inventory.availableCount, 28);
  assert.equal(inventory.missingCount, 7);
  assert.equal(inventory.byWorld.minimal_rpg.available, 0);
  assert.equal(inventory.byWorld.minimal_rpg.missing, 7);

  for (const entry of HUNTER_RANK_ARTWORK) {
    const diskPath = path.join(PUBLIC_DIR, entry.imagePath.replace(/^\//, ''));
    const existsOnDisk = fs.existsSync(diskPath);
    assert.equal(
      existsOnDisk,
      entry.assetAvailable,
      `Disk presence mismatch for ${entry.imagePath}`
    );
  }
});

test('8-9. Missing artwork, failed URLs, invalid world/rank, and unsafe paths fall back safely', () => {
  clearHunterRankArtworkCache();

  // Missing world (minimal_rpg) returns empty candidate chain -> immediate styled placeholder
  const minimalEntry = resolveHunterRankArtwork('minimal_rpg', 'tier_0');
  assert.equal(minimalEntry.assetAvailable, false);
  assert.deepEqual(resolveArtworkCandidateChain(minimalEntry), []);

  // Available entry tries WebP first, then PNG; failed URLs are cached and skipped
  const soloEntry = resolveHunterRankArtwork('solo_leveling', 'tier_0');
  const initialChain = resolveArtworkCandidateChain(soloEntry);
  assert.equal(initialChain.length, 2);
  assert.ok(initialChain[0].includes('rank-01.webp'));
  assert.ok(initialChain[1].includes('rank-01.png'));

  markArtworkUrlFailed(initialChain[0]);
  assert.equal(hasArtworkUrlFailed(initialChain[0]), true);
  const afterWebpFail = resolveArtworkCandidateChain(soloEntry);
  assert.equal(afterWebpFail.length, 1);
  assert.ok(afterWebpFail[0].includes('rank-01.png'));

  markArtworkUrlFailed(initialChain[1]);
  assert.deepEqual(resolveArtworkCandidateChain(soloEntry), []);
  clearHunterRankArtworkCache();

  // Invalid world or rank never throws
  const invalidWorld = resolveHunterRankArtwork('nonexistent_world', 'tier_999');
  assert.equal(invalidWorld.worldId, 'solo_leveling');
  assert.equal(invalidWorld.rankId, 'tier_0');

  // External URLs and traversal paths are rejected
  assert.equal(isSafeLocalArtworkPath(['https:', '//remote.host/rank.webp'].join('')), false);
  assert.equal(isSafeLocalArtworkPath('//remote.host/rank.webp'), false);
  assert.equal(isSafeLocalArtworkPath('/assets/hunter-ranks/../../secret.png'), false);
  assert.equal(isSafeLocalArtworkPath('/assets/hunter-ranks/cyberpunk/rank-01.webp'), true);
});

test('10-11. Switching worlds preserves progression and existing rank engine math is unchanged', () => {
  const prevLocalStorage = globalThis.localStorage;
  const memStore = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => void memStore.set(k, v),
      removeItem: (k: string) => void memStore.delete(k),
    },
    configurable: true,
  });

  try {
    const uid = 'test_world_switch_user';
    saveGameModeSettings(uid, {
      gameModeEnabled: true,
      hasCompletedSetup: true,
      activeTheme: 'solo_leveling',
      immersionLevel: 'full',
      trackXpWhileOff: false,
      academicTrackingEnabled: false,
      soundEnabled: false,
      updatedAt: new Date().toISOString(),
    });

    // Switch across all 5 worlds with 180 verified pomodoros (tier_3 = B / Grade 2 / Champion / Breacher / Lv.4)
    const pomodoros = 180;
    const soloRanks = getThemeSkin('solo_leveling').ranks;
    assert.equal(HUNTER_RANKS.length, 7);
    assert.equal(resolveThemeRank(pomodoros, soloRanks).current.rank, 'B');

    const worlds: GameThemeId[] = [
      'solo_leveling',
      'jujutsu_kaisen',
      'soulsborne',
      'cyberpunk',
      'minimal_rpg',
    ];

    for (const w of worlds) {
      const currentSettings = loadGameModeSettings(uid);
      saveGameModeSettings(uid, { ...currentSettings, activeTheme: w });
      assert.equal(loadGameModeSettings(uid).activeTheme, w);

      const prog = resolveWorldRankProgression(w, pomodoros);
      const engineDirect = resolveThemeRank(pomodoros, getThemeSkin(w).ranks);

      assert.equal(prog.current.rankName, engineDirect.current.rank);
      assert.equal(prog.current.rankOrder, 4);
      assert.equal(prog.unlockedCount, 4);
      assert.equal(prog.progressPct, engineDirect.progressPct);
      assert.equal(prog.items.filter((i) => i.status === 'unlocked').length, 3);
      assert.equal(prog.items.filter((i) => i.status === 'current').length, 1);
      assert.equal(prog.items.filter((i) => i.status === 'locked').length, 3);
    }
  } finally {
    Object.defineProperty(globalThis, 'localStorage', {
      value: prevLocalStorage,
      configurable: true,
    });
  }
});

test('12-13. Passport manifest is unified with hunterRankArtwork and renders read-only 7-rank showcase', () => {
  assert.equal(RANK_ARTWORK_MANIFEST.length, 35);
  for (const entry of HUNTER_RANK_ARTWORK) {
    const passportEntry = resolveRankArtworkEntry(entry.worldId, entry.rankId);
    assert.equal(passportEntry.assetPath, entry.imagePath);
    assert.equal(passportEntry.assetAvailable, entry.assetAvailable);
    assert.equal(passportEntry.rankLabel, entry.rankName);
  }
  assert.equal(listWorldRankArtworkEntries('cyberpunk').length, 7);

  // SSR render of HunterRankArtwork: available world renders <img>, minimal_rpg renders SVG fallback
  const soloHtml = renderToStaticMarkup(
    React.createElement(HunterRankArtwork, {
      worldId: 'solo_leveling',
      rankId: 'tier_4',
      size: 'md',
      reducedMotion: true,
    })
  );
  assert.ok(soloHtml.includes('data-artwork-state="image"'));
  assert.ok(soloHtml.includes('/assets/hunter-ranks/solo-leveling/rank-05.webp'));
  assert.ok(soloHtml.includes('aspect-square'));

  const minimalHtml = renderToStaticMarkup(
    React.createElement(HunterRankArtwork, {
      worldId: 'minimal_rpg',
      rankId: 'tier_2',
      size: 'md',
      reducedMotion: true,
    })
  );
  assert.ok(minimalHtml.includes('data-artwork-state="fallback"'));
  assert.ok(minimalHtml.includes('data-rank-fallback="adept"'));
  assert.ok(!minimalHtml.includes('<img'));

  // SSR render of Public Passport HunterRankShowcase: strictly read-only, 7 ranks, mobile grid, no private leaks
  const publicSnapshot: AchievementPassportSnapshot = {
    schemaVersion: 1,
    publishedAt: '2026-12-25T00:00:00.000Z',
    metricTrust: 'owner-published',
    displayName: 'Atif',
    themeId: 'soulsborne',
    rankId: 'tier_3',
    rankCode: 'Champion',
    rankTitle: 'Cinder Slayer',
    level: 14,
    currentRankBasePomodoros: 150,
    rankProgressPomodoros: 210,
    nextRankId: 'tier_4',
    nextRankCode: 'Demigod',
    nextRankTitle: 'Shardbearer',
    nextRankRequirementPomodoros: 300,
    rankHistory: [],
  };

  const showcaseHtml = renderToStaticMarkup(
    React.createElement(HunterRankShowcase, {
      snapshot: publicSnapshot,
      world: resolveWorldPresentation('soulsborne'),
      reducedMotion: true,
    })
  );
  assert.ok(showcaseHtml.includes('data-passport-rank-gallery="soulsborne"'));
  assert.ok(showcaseHtml.includes('grid-cols-2 sm:grid-cols-4 lg:grid-cols-7'));
  assert.ok(showcaseHtml.includes('Tarnished'));
  assert.ok(showcaseHtml.includes('Elden Lord'));
  assert.ok(showcaseHtml.includes('data-passport-rank-status="current"'));
  assert.ok(showcaseHtml.includes('data-passport-rank-status="locked"'));
  assert.ok(!showcaseHtml.includes('<button'));
  assert.ok(!showcaseHtml.includes('<input'));
  assert.ok(!showcaseHtml.includes('email'));
});
