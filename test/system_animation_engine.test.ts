import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  advanceSystemAnimationQueue,
  clearSystemAnimationQueue,
  createSystemAnimationQueueState,
  enqueueSystemAnimation,
  getCinematicVideoForEvent,
  HEALTH_CINEMATIC_VIDEOS,
  resolveEffectiveAnimationIntensity,
  type SystemAnimationEventType,
} from '../src/lib/fitness/systemAnimationEngine.ts';
import {
  applyDailyRewardCaps,
  defaultHealthSystemState,
  markAwakeningCompleted,
} from '../src/lib/fitness/healthSystemEngine.ts';

test('SystemAnimationEngine: supports all 12 event types, deduplicates keys, and queues sensibly', () => {
  const allTypes: SystemAnimationEventType[] = [
    'AWAKENING',
    'DUNGEON_ENTRY',
    'SYSTEM_NOTIFICATION',
    'LEVEL_UP',
    'RANK_AWAKENING',
    'DAILY_QUEST',
    'BOSS_DEFEATED',
    'STAT_INCREASE',
    'SYSTEM_BOOT',
    'WORKOUT_COMPLETE',
    'PERSONAL_RECORD',
    'ACHIEVEMENT_UNLOCKED',
    'REST_COMPLETE',
  ];

  let queue = createSystemAnimationQueueState();
  for (const type of allTypes) {
    queue = enqueueSystemAnimation(
      queue,
      { type, dedupeKey: `k_${type}`, title: type },
      'full'
    );
  }

  // Active + bounded pending (max 6)
  assert.ok(queue.active);
  assert.equal(queue.active.type, 'AWAKENING');
  assert.equal(queue.pending.length, 6);

  // Duplicate dedupeKey is ignored
  const beforeDup = queue;
  const afterDup = enqueueSystemAnimation(
    queue,
    { type: 'BOSS_DEFEATED', dedupeKey: 'k_BOSS_DEFEATED', title: 'BOSS DEFEATED' },
    'full'
  );
  assert.equal(afterDup, beforeDup);

  // Advancing drains queue cleanly
  queue = advanceSystemAnimationQueue(queue);
  assert.ok(queue.active);
  assert.equal(queue.pending.length, 5);

  queue = clearSystemAnimationQueue(queue);
  assert.equal(queue.active, null);
  assert.equal(queue.pending.length, 0);
});

test('SystemAnimationEngine: respects Off and prefers-reduced-motion without altering business logic', () => {
  assert.equal(resolveEffectiveAnimationIntensity('full', true), 'reduced');
  assert.equal(resolveEffectiveAnimationIntensity('off', true), 'off');
  assert.equal(resolveEffectiveAnimationIntensity('off', false), 'off');
  assert.equal(resolveEffectiveAnimationIntensity(undefined, false), 'full');

  // When intensity is off, queue stays empty
  const emptyQueue = createSystemAnimationQueueState();
  const afterOff = enqueueSystemAnimation(
    emptyQueue,
    { type: 'LEVEL_UP', dedupeKey: 'lvl_2', title: 'LEVEL UP' },
    'off'
  );
  assert.equal(afterOff.active, null);
  assert.equal(afterOff.pending.length, 0);

  // Business logic (reward caps & awakening state) still works identically when animations are off
  const state = defaultHealthSystemState();
  state.profile.animationIntensity = 'off';
  assert.equal(state.profile.animationSoundEnabled, false);

  const rewarded = applyDailyRewardCaps(state, '2026-12-30', 30, 10);
  assert.equal(rewarded.xpGranted, 30);
  assert.equal(rewarded.coinsGranted, 10);

  const awakened = markAwakeningCompleted(rewarded.state, '2026-12-30T12:00:00.000Z');
  assert.equal(awakened.awakeningCompleted, true);
});

test('CinematicVideoAssets: all 5 MP4 clips and WebP posters exist on disk and map cleanly', () => {
  const mappedTypes: SystemAnimationEventType[] = [
    'AWAKENING',
    'DUNGEON_ENTRY',
    'BOSS_DEFEATED',
    'RANK_AWAKENING',
    'WORKOUT_COMPLETE',
  ];
  assert.equal(Object.keys(HEALTH_CINEMATIC_VIDEOS).length, 5);
  for (const t of mappedTypes) {
    const asset = getCinematicVideoForEvent(t);
    assert.ok(asset, `Missing video mapping for ${t}`);
    const videoPath = path.join(process.cwd(), 'public', asset.videoSrc);
    const posterPath = path.join(process.cwd(), 'public', asset.posterSrc);
    assert.equal(fs.existsSync(videoPath), true, `Missing MP4 file: ${videoPath}`);
    assert.equal(fs.existsSync(posterPath), true, `Missing WebP poster: ${posterPath}`);
    assert.ok(fs.statSync(videoPath).size > 100_000);
    assert.ok(fs.statSync(posterPath).size > 1_000);
  }
  assert.equal(getCinematicVideoForEvent('SYSTEM_BOOT'), null);
});
