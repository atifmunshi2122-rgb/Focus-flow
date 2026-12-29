import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  EXPERIENCE_WORLD_ENABLED,
  EXPERIENCE_AVATAR_SHOWCASE,
  EXPERIENCE_AUDIO_AMBIENCE,
  loadExperienceFlags,
  saveExperienceFlags,
  buildExperienceStudySummary,
  buildExperienceAchievementSummary,
  buildExperienceAvatarSummary,
  buildExperienceFocusSummary,
  LIVING_WORLD_CATALOG,
  resolveLivingWorldRoom,
  createInitialInteractiveObjectState,
  mapAchievementToCollectible,
  rotateCollectibleState,
  zoomCollectibleState,
  activateCollectibleAction,
  buildAvatarCosmeticPresentation,
  createIdleOrchestratorState,
  startSceneSequence,
  stepSceneSequence,
  skipSceneSequence,
  cancelSceneSequence,
  failSceneSequence,
  SceneAssetStreamer,
  detectAssetStreamSupport,
  AdaptiveRenderingManager,
  resolveFocusEnvironmentAtmosphere,
  evaluateOptionalAmbienceGate,
  createVisualBenchmarkSnapshot,
  compareVisualBenchmarkSnapshots,
} from '../src/features/experience-world/index.ts';

test('1. Feature flags default strictly to false and isolate by UID', () => {
  assert.equal(EXPERIENCE_WORLD_ENABLED, false);
  assert.equal(EXPERIENCE_AVATAR_SHOWCASE, false);
  assert.equal(EXPERIENCE_AUDIO_AMBIENCE, false);

  const def = loadExperienceFlags('uid_a');
  assert.equal(def.worldEnabled, false);
  assert.equal(def.avatarShowcaseEnabled, false);
  assert.equal(def.audioAmbienceEnabled, false);

  saveExperienceFlags('uid_a', { worldEnabled: true });
  assert.equal(loadExperienceFlags('uid_a').worldEnabled, true);
  assert.equal(loadExperienceFlags('uid_b').worldEnabled, false);
});

test('2. Read-only adapters freeze summaries and experience-world has zero Firestore imports', () => {
  const study = buildExperienceStudySummary({
    completed: true,
    subjectName: 'Algorithms',
    durationMinutes: 45,
    rewardXp: 60,
  });
  assert.equal(Object.isFrozen(study), true);
  assert.equal(study.subjectName, 'Algorithms');

  const root = path.join(process.cwd(), 'src/features/experience-world');
  const stack = [root];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) {
        const src = fs.readFileSync(full, 'utf8');
        assert.equal(src.includes('firebase/firestore'), false, `${full} must not import Firestore`);
      }
    }
  }
});

test('3. Phase 19-21: World catalog routes, collectible inspection forwarding & avatar preview gating', () => {
  assert.equal(LIVING_WORLD_CATALOG.length, 5);
  assert.equal(resolveLivingWorldRoom('study_chamber').targetRouteTab, 'study');
  assert.equal(resolveLivingWorldRoom('achievement_gallery').targetRouteTab, 'passport');

  const ach = buildExperienceAchievementSummary({
    id: 'ach_1',
    title: 'First Focus',
    category: 'focus',
    rarity: 'rare',
    unlocked: true,
  });
  const col = mapAchievementToCollectible(ach);
  assert.equal(col.inspectLabel, 'View achievement');

  let objState = createInitialInteractiveObjectState();
  objState = rotateCollectibleState(objState, 0.5);
  objState = zoomCollectibleState(objState, 0.3);
  assert.equal(objState.rotationY, 0.5);
  assert.equal(objState.zoom, 1.3);

  let inspectedId: string | null = null;
  activateCollectibleAction(col.id, { onInspectAchievement: (id) => (inspectedId = id) });
  assert.equal(inspectedId, 'ach_1');

  const avatar = buildExperienceAvatarSummary({
    ownerUid: 'u1',
    overallLevel: 12,
    rankStageId: 'e_rank_plus',
    rankTitle: 'E-Rank Hunter (+)',
    unlockedCosmeticIds: ['cloak_basic'],
  });
  const ownedPres = buildAvatarCosmeticPresentation(avatar, 'cloak_basic');
  assert.equal(ownedPres.isPreviewOnly, false);
  const lockedPres = buildAvatarCosmeticPresentation(avatar, 'crown_sovereign');
  assert.equal(lockedPres.isPreviewOnly, true);
  assert.equal(lockedPres.previewBadgeText, 'Preview');
});

test('4. Phase 22: Scene orchestrator handles step, skip, cancel, error & reducedMotion cleanly', () => {
  const idle = createIdleOrchestratorState();
  assert.equal(idle.status, 'idle');

  const rmDone = startSceneSequence('level_up', true);
  assert.equal(rmDone.status, 'completed');
  assert.equal(rmDone.cinematic?.progress, 1);

  let running = startSceneSequence('rank_evolution', false);
  running = stepSceneSequence(running, 1000, false);
  assert.equal(running.status, 'running');

  const skipped = skipSceneSequence(running);
  assert.equal(skipped.status, 'skipped');
  assert.equal(skipped.cinematic?.skipped, true);

  const cancelled = cancelSceneSequence(running);
  assert.equal(cancelled.status, 'cancelled');

  const failed = failSceneSequence(running, 'WebGL shader error');
  assert.equal(failed.status, 'error');
});

test('5. Phase 23-24: Asset streamer lifecycle & AdaptiveRenderingManager downshift + manual override', async () => {
  const support = detectAssetStreamSupport(true);
  assert.equal(support.glbSupported, true);

  const streamer = new SceneAssetStreamer();
  let disposedCount = 0;
  await streamer.loadRoomAssets('study_chamber', async () => [
    {
      assetId: 'desk_1',
      roomId: 'study_chamber',
      kind: 'procedural_placeholder',
      estimatedBytes: 1024,
      dispose: () => {
        disposedCount += 1;
      },
    },
  ]);
  assert.equal(streamer.getActiveCount(), 1);
  assert.equal(streamer.getTotalEstimatedBytes(), 1024);
  assert.equal(streamer.releaseRoomAssets('study_chamber'), 1);
  assert.equal(disposedCount, 1);
  assert.equal(streamer.getActiveCount(), 0);

  const mgr = new AdaptiveRenderingManager('ultra');
  let downshifted = false;
  for (let i = 0; i < 35; i++) {
    const snap = mgr.recordFrame(0.05, { drawCalls: 12, triangles: 4000 });
    if (snap.downshifted) downshifted = true;
  }
  assert.equal(downshifted, true);
  assert.equal(mgr.getSnapshot().activeTier, 'high');

  mgr.setManualOverride('low');
  assert.equal(mgr.getSnapshot().activeTier, 'low');
});

test('6. Phase 25-28: Focus atmosphere, optional audio gating & visual benchmark comparison', () => {
  const focusSum = buildExperienceFocusSummary({ timerActive: true, mode: 'focus', remainingSeconds: 1200 });
  const atmo = resolveFocusEnvironmentAtmosphere(focusSum);
  assert.equal(atmo.label, 'deep_focus');
  assert.equal(resolveFocusEnvironmentAtmosphere(focusSum, { staticThemeOnly: true }).label, 'static');

  const offAudio = evaluateOptionalAmbienceGate({
    soundMuted: false,
    reducedMotion: false,
    userGestureActivated: true,
    requestedSoundscape: 'soft_rain',
  });
  assert.equal(offAudio.enabled, false);
  assert.equal(offAudio.blockedReason, 'feature_flag_off');

  const noGesture = evaluateOptionalAmbienceGate({
    flagEnabled: true,
    soundMuted: false,
    reducedMotion: false,
    userGestureActivated: false,
    requestedSoundscape: 'soft_rain',
  });
  assert.equal(noGesture.blockedReason, 'user_gesture_required');

  const okAudio = evaluateOptionalAmbienceGate({
    flagEnabled: true,
    soundMuted: false,
    reducedMotion: false,
    userGestureActivated: true,
    requestedSoundscape: 'soft_rain',
  });
  assert.equal(okAudio.enabled, true);

  const b1 = createVisualBenchmarkSnapshot({
    roomId: 'study_chamber',
    qualityPreset: 'balanced',
    seed: 1337,
    initialRouteJsKb: 810.8,
    deferred3dJsKb: 1175.1,
    fps: 60,
    frameTimeMs: 16.6,
  });
  const b2 = createVisualBenchmarkSnapshot({
    roomId: 'study_chamber',
    qualityPreset: 'balanced',
    seed: 1337,
    initialRouteJsKb: 810.8,
    deferred3dJsKb: 1175.1,
    fps: 42,
    frameTimeMs: 26.0,
  });
  const cmp = compareVisualBenchmarkSnapshots(b1, b2);
  assert.equal(cmp.regressionDetected, true);
});
