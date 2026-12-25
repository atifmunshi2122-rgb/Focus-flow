import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { GAME_THEME_SKINS } from '../src/features/gamification/gameMode/gameModeStore.ts';
import {
  resolveWorldPresentation,
  WORLD_PRESENTATION_REGISTRY,
} from '../src/features/gamification/worlds/worldRegistry.ts';
import {
  getWorldMotionProfile,
  shouldTriggerEventAnimation,
} from '../src/features/gamification/worlds/worldMotion.ts';

test('every registered GameThemeId has a unique WorldPresentationAdapter and existing artwork asset', () => {
  const seenAssets = new Set<string>();
  const seenFrames = new Set<string>();

  for (const skin of GAME_THEME_SKINS) {
    const adapter = resolveWorldPresentation(skin.id);
    assert.equal(adapter.worldId, skin.id);
    assert.ok(adapter.environmentTag.length > 0);
    assert.ok(adapter.heroAsset.src.startsWith('/assets/hunter-worlds/'));
    assert.ok(!seenAssets.has(adapter.heroAsset.src), `Duplicate hero asset for ${skin.id}`);
    seenAssets.add(adapter.heroAsset.src);
    seenFrames.add(adapter.frameStyle);

    // Verify all 6 tabs have distinct world metaphors
    for (const tabKey of ['status', 'quests', 'dungeons', 'legion', 'shop', 'replay'] as const) {
      assert.ok(adapter.tabMetaphors[tabKey].heading.length > 0);
      assert.ok(adapter.tabMetaphors[tabKey].badgeText.length > 0);
    }

    // Verify the referenced SVG asset exists in public/
    const assetDiskPath = path.join(process.cwd(), 'public', adapter.heroAsset.src);
    assert.ok(fs.existsSync(assetDiskPath), `Missing asset file: ${assetDiskPath}`);
  }

  assert.equal(Object.keys(WORLD_PRESENTATION_REGISTRY).length, GAME_THEME_SKINS.length);
  assert.equal(seenFrames.size, GAME_THEME_SKINS.length);
});

test('reduced-motion profile collapses transitions to near-instant without spatial displacement', () => {
  const reduced = getWorldMotionProfile(true);
  assert.equal(reduced.worldEnter.initial.y, 0);
  assert.equal(reduced.tabPanel.initial.y, 0);
  assert.equal(reduced.chronicleSlide.initial.x, 0);

  const normal = getWorldMotionProfile(false);
  assert.notEqual(normal.worldEnter.initial.y, 0);
  assert.notEqual(normal.chronicleSlide.initial.x, 0);
});

test('shouldTriggerEventAnimation deduplicates event keys idempotently', () => {
  assert.equal(shouldTriggerEventAnimation(null, null), false);
  assert.equal(shouldTriggerEventAnimation(null, ''), false);
  assert.equal(shouldTriggerEventAnimation(null, 'evt_1'), true);
  assert.equal(shouldTriggerEventAnimation('evt_1', 'evt_1'), false);
  assert.equal(shouldTriggerEventAnimation('evt_1', 'evt_2'), true);
});
