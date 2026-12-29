import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  getQualityProfile,
  stepDownQualityProfile,
  VISUAL_QUALITY_PROFILES,
} from '../src/features/visual-effects/qualityProfiles.ts';
import {
  FALLBACK_CAPABILITIES,
  resolveVisualQualityProfile,
  type VisualCapabilities,
} from '../src/features/visual-effects/effectCapabilities.ts';
import {
  PBR_MATERIAL_PRESETS,
  resolveWorldMaterialPreset,
  type MaterialPresetId,
} from '../src/features/visual-effects/materialPresets.ts';
import {
  HDRI_ENVIRONMENT_PRESETS,
  type EnvironmentPresetId,
} from '../src/features/visual-effects/environmentPresets.ts';
import { resolveWorldVisualPreset } from '../src/features/visual-effects/scenePresets.ts';
import { AdaptiveFrameMonitor } from '../src/features/visual-effects/performanceController.ts';
import type { GameThemeId } from '../src/features/gamification/gameMode/gameModeStore.ts';

const ALL_GAME_THEMES: GameThemeId[] = [
  'solo_leveling',
  'jujutsu_kaisen',
  'soulsborne',
  'cyberpunk',
  'minimal_rpg',
];

const ALL_ENV_IDS: EnvironmentPresetId[] = [
  ...ALL_GAME_THEMES,
  'neutral_home',
  'study_studio',
  'ocean_horizon',
];

const ALL_MATERIAL_IDS: MaterialPresetId[] = [
  'polished_metal',
  'brushed_titanium',
  'obsidian',
  'dark_stone',
  'premium_glass',
  'ceramic',
  'fantasy_relic',
  'holographic_surface',
];

test('1. Quality profiles scale cleanly and step down deterministically', () => {
  assert.equal(VISUAL_QUALITY_PROFILES.ultra.shadowMapSize, 2048);
  assert.equal(VISUAL_QUALITY_PROFILES.ultra.ssrEnabled, true);
  assert.equal(VISUAL_QUALITY_PROFILES.ultra.oceanMode, 'spectral');

  assert.equal(VISUAL_QUALITY_PROFILES.high.ssrEnabled, false);
  assert.equal(VISUAL_QUALITY_PROFILES.high.oceanMode, 'gerstner');
  assert.equal(VISUAL_QUALITY_PROFILES.balanced.planarReflectionEnabled, false);
  assert.equal(VISUAL_QUALITY_PROFILES.low.allowWebGLScene, false);
  assert.equal(VISUAL_QUALITY_PROFILES.reduced_motion.particlesAnimated, false);

  assert.equal(stepDownQualityProfile('ultra'), 'high');
  assert.equal(stepDownQualityProfile('high'), 'balanced');
  assert.equal(stepDownQualityProfile('balanced'), 'low');
  assert.equal(stepDownQualityProfile('low'), 'low');
  assert.equal(stepDownQualityProfile('reduced_motion'), 'reduced_motion');
  assert.equal(getQualityProfile('balanced').id, 'balanced');
});

test('2. Capability detection handles no-WebGL, reduced-motion, mobile, and non-SSR GPUs safely', () => {
  const noGl = resolveVisualQualityProfile(FALLBACK_CAPABILITIES, 'auto');
  assert.equal(noGl.id, 'low');
  assert.equal(noGl.allowWebGLScene, false);

  const desktopCaps: VisualCapabilities = {
    webglAvailable: true,
    webgl2: true,
    floatTextures: true,
    maxTextureSize: 8192,
    viewportWidth: 1440,
    devicePixelRatio: 2,
    prefersReducedMotion: false,
    hardwareConcurrency: 8,
    isCompactViewport: false,
    ssrCapable: true,
    spectralOceanCapable: true,
    rendererHint: 'Apple M2',
  };

  assert.equal(resolveVisualQualityProfile(desktopCaps, 'auto').id, 'high');
  assert.equal(resolveVisualQualityProfile(desktopCaps, 'ultra').ssrEnabled, true);
  assert.equal(
    resolveVisualQualityProfile({ ...desktopCaps, ssrCapable: false }, 'ultra').ssrEnabled,
    false
  );
  assert.equal(
    resolveVisualQualityProfile(desktopCaps, 'ultra', true).id,
    'reduced_motion'
  );

  const mobileCaps: VisualCapabilities = {
    ...desktopCaps,
    viewportWidth: 390,
    isCompactViewport: true,
    hardwareConcurrency: 4,
    ssrCapable: false,
  };
  assert.equal(resolveVisualQualityProfile(mobileCaps, 'auto').id, 'low');
  assert.equal(
    resolveVisualQualityProfile({ ...mobileCaps, hardwareConcurrency: 8 }, 'auto').id,
    'balanced'
  );
});

test('3. All 8 PBR material presets exist and world-tinting never mutates base registry', () => {
  for (const id of ALL_MATERIAL_IDS) {
    const base = PBR_MATERIAL_PRESETS[id];
    assert.ok(base, `Missing PBR preset ${id}`);
    assert.ok(base.roughness >= 0 && base.roughness <= 1);
    assert.ok(base.metalness >= 0 && base.metalness <= 1);
  }
  const origColor = PBR_MATERIAL_PRESETS.holographic_surface.color;
  const jjkHolo = resolveWorldMaterialPreset('holographic_surface', 'jujutsu_kaisen');
  assert.notEqual(jjkHolo.color, origColor);
  assert.equal(PBR_MATERIAL_PRESETS.holographic_surface.color, origColor);
  assert.equal(PBR_MATERIAL_PRESETS.premium_glass.transmission > 0, true);
});

test('4. All 8 local procedural HDRI lighting presets are self-contained with zero external URLs', () => {
  for (const id of ALL_ENV_IDS) {
    const preset = HDRI_ENVIRONMENT_PRESETS[id];
    assert.ok(preset, `Missing HDRI preset ${id}`);
    assert.ok(preset.lightformers.length >= 3);
    assert.ok(preset.environmentIntensity > 0);
    assert.ok(!preset.optionalHdriFile || !preset.optionalHdriFile.includes('http'));
  }
});

test('5. World visual presets cover all 5 Hunter worlds + Living, Study, and Ocean without progression drift', () => {
  for (const id of ALL_ENV_IDS) {
    const p = resolveWorldVisualPreset(id);
    assert.equal(p.id, id);
    assert.ok(p.grading.exposure > 0.5 && p.grading.exposure < 1.5);
    assert.ok(p.grading.contrast > 0.5 && p.grading.contrast < 1.5);
    assert.ok(p.grading.saturation > 0.5 && p.grading.saturation < 1.5);
    assert.equal('overallXp' in p, false);
    assert.equal('rankStageId' in p, false);
  }
  assert.equal(resolveWorldVisualPreset('cyberpunk').environment.cityEnabled, true);
  assert.equal(resolveWorldVisualPreset('ocean_horizon').environment.oceanEnabled, true);
});

test('6. AdaptiveFrameMonitor recommends downshift only after sustained slow frames', () => {
  const monitor = new AdaptiveFrameMonitor(10, 30);
  for (let i = 0; i < 9; i++) {
    assert.equal(monitor.record(0.05).shouldDownshift, false);
  }
  assert.equal(monitor.record(0.05).shouldDownshift, true);
  monitor.reset();
  for (let i = 0; i < 12; i++) {
    assert.equal(monitor.record(0.016).shouldDownshift, false);
  }
});

test('7. Architecture hygiene: zero Firestore, zero global CSS filters, proper disposal & Canvas reuse', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const componentFiles = [
    'src/components/scene-effects/HDRILightingRig.tsx',
    'src/components/scene-effects/ReflectionSurface.tsx',
    'src/components/scene-effects/VolumetricAtmosphere.tsx',
    'src/components/scene-effects/ProceduralCityBackdrop.tsx',
    'src/components/scene-effects/OceanWaveSurface.tsx',
    'src/components/scene-effects/RaymarchedVapour.tsx',
    'src/components/scene-effects/GodRayController.tsx',
    'src/components/scene-effects/AmbientParticleSystem.tsx',
    'src/components/scene-effects/ScenePostProcessing.tsx',
    'src/components/gamification/passport/scene/PassportWorldEnvironment.tsx',
    'src/components/gamification/passport/scene/PassportHeroScene.tsx',
    'src/components/home/environments/HomeWorldEnvironment.tsx',
    'src/components/study-room/environments/StudyWorldEnvironment.tsx',
  ];

  for (const rel of componentFiles) {
    const src = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.equal(src.includes('firestoreService'), false, `${rel} must not use firestoreService`);
    assert.equal(src.includes('onSnapshot'), false, `${rel} must not use onSnapshot`);
    assert.equal(src.includes('AppContext'), false, `${rel} must not import AppContext`);
    assert.equal(src.includes('document.body.style.filter'), false, `${rel} must not apply global CSS filter`);
  }

  for (const disposeRel of [
    'src/components/scene-effects/VolumetricAtmosphere.tsx',
    'src/components/scene-effects/ProceduralCityBackdrop.tsx',
    'src/components/scene-effects/OceanWaveSurface.tsx',
    'src/components/scene-effects/RaymarchedVapour.tsx',
    'src/components/scene-effects/GodRayController.tsx',
    'src/components/scene-effects/AmbientParticleSystem.tsx',
    'src/components/scene-effects/ScenePostProcessing.tsx',
  ]) {
    const src = fs.readFileSync(path.join(repoRoot, disposeRel), 'utf8');
    assert.ok(src.includes('.dispose()'), `${disposeRel} must dispose GPU resources on unmount`);
  }

  // Confirm MyHomeView & SquadWebGLRoom each still have exactly ONE <Canvas
  const myHomeSrc = fs.readFileSync(path.join(repoRoot, 'src/components/home/MyHomeView.tsx'), 'utf8');
  const studyRoomSrc = fs.readFileSync(path.join(repoRoot, 'src/components/study/SquadWebGLRoom.tsx'), 'utf8');
  assert.equal((myHomeSrc.match(/<Canvas\b/g) || []).length, 1);
  assert.equal((studyRoomSrc.match(/<Canvas\b/g) || []).length, 1);
  assert.ok(myHomeSrc.includes('<HomeWorldEnvironment'));
  assert.ok(studyRoomSrc.includes('<StudyWorldEnvironment'));
});

test('8. Modular rendering architecture: extended PBR materials, volumetric labeling, scene presets, and WebGL fallback', async () => {
  const {
    EXTENDED_PBR_MATERIALS,
    resolveExtendedMaterialSpec,
    resolveVolumetricConfig,
    buildSceneRenderPreset,
    detectRendererBackend,
    SCENE_POSTPROCESSING_CONFIGS,
  } = await import('../src/features/rendering/index.ts');

  for (const id of ['gold', 'silver', 'black_chrome', 'carbon_fiber', 'crystal', 'leather', 'fabric', 'marble', 'emissive_energy'] as const) {
    assert.ok(EXTENDED_PBR_MATERIALS[id]);
    const spec = resolveExtendedMaterialSpec(id);
    assert.equal(spec.id, id);
  }
  assert.ok(EXTENDED_PBR_MATERIALS.crystal.transmission > 0.5);
  assert.ok((EXTENDED_PBR_MATERIALS.fabric.sheen ?? 0) > 0.5);

  const ultraVol = resolveVolumetricConfig('ultra', false);
  assert.equal(ultraVol.raymarchTechnique, 'raymarched_glsl');
  assert.equal(ultraVol.lightShaftTechnique, 'fresnel_shaft_approximation');
  const lowVol = resolveVolumetricConfig('low', false);
  assert.equal(lowVol.raymarchedVapourEnabled, false);
  assert.equal(lowVol.lightShaftsEnabled, false);

  const passportPreset = buildSceneRenderPreset('achievement_passport', 'ultra', false);
  assert.equal(passportPreset.lighting.shadowMapSize, 2048);
  assert.equal(passportPreset.postprocessing.allowSsr, true);
  assert.equal(SCENE_POSTPROCESSING_CONFIGS.study_room.allowSsr, false);

  const backend = detectRendererBackend();
  assert.equal(backend.activeBackend === 'webgl2' || backend.activeBackend === 'webgl1' || backend.activeBackend === 'none', true);
});

test('9. Poly Haven CC0 1K PBR texture maps exist locally and loader uses zero external URLs', async () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  for (const setId of ['interior_tiles', 'walnut_wood', 'brushed_metal', 'marble']) {
    for (const file of ['diffuse.jpg', 'normal.jpg', 'roughness.jpg', 'ao.jpg']) {
      const full = path.join(repoRoot, 'public', 'textures', 'pbr', setId, file);
      assert.ok(fs.existsSync(full), `Missing local PBR texture: ${full}`);
      assert.ok(fs.statSync(full).size > 10_000, `Empty/corrupt PBR texture: ${full}`);
    }
  }
  const loaderSrc = fs.readFileSync(
    path.join(repoRoot, 'src/features/rendering/materials/pbrTextureLoader.ts'),
    'utf8'
  );
  assert.equal(loaderSrc.includes('https://'), false, 'pbrTextureLoader must not fetch external URLs');
  const { loadPbrTextureSet } = await import('../src/features/rendering/index.ts');
  assert.equal(typeof loadPbrTextureSet, 'function');
});

test('10. Phases 12-18: Shaders, GPU particles, cinematic camera, dynamic sky, physics, procedural worlds & LOD', async () => {
  const {
    createHologramShaderMaterial,
    updateShaderTimeAndDissolve,
    createParticleFieldBuffers,
    stepParticleFieldBuffers,
    resolveParticleBudget,
    evaluateRewardCinematic,
    computeDynamicSkyState,
    resolveNonOverlappingPlacement,
    stepSpringRotation,
    computeWindSwayAngle,
    generateProceduralWorldLayout,
    selectLodLevel,
    estimateTextureMemoryBytes,
  } = await import('../src/features/rendering/index.ts');

  // Phase 12: Shader compilation & uniform updates + disposal
  const holoMat = createHologramShaderMaterial('golden_sovereign', { dissolveProgress: 0.2, opacity: 0.85 });
  assert.ok(holoMat);
  updateShaderTimeAndDissolve(holoMat, 2.5, 0.5);
  assert.equal(holoMat.uniforms.uTime.value, 2.5);
  assert.equal(holoMat.uniforms.uDissolveProgress.value, 0.5);
  holoMat.dispose();

  // Phase 13: Particle budgets & deterministic stepping
  assert.equal(resolveParticleBudget(200, 'low'), 32);
  const pBuf = createParticleFieldBuffers(16, 'orbital', 2.0, 99);
  assert.equal(pBuf.count, 16);
  stepParticleFieldBuffers(pBuf, 'orbital', 1.0, 0.016, 2.0);
  assert.ok(Number.isFinite(pBuf.positions[0]));

  // Phase 14: Reward cinematic sequence & reducedMotion/skip
  const mid = evaluateRewardCinematic({ kind: 'rank_evolution', elapsedMs: 2000, reducedMotion: false });
  assert.equal(mid.phase, 'reward_reveal');
  assert.equal(mid.particleBurstActive, true);
  const skipped = evaluateRewardCinematic({ kind: 'rank_evolution', elapsedMs: 100, reducedMotion: false, skipped: true });
  assert.equal(skipped.phase, 'settled');
  assert.equal(skipped.progress, 1);

  // Phase 15: Dynamic sky & wet surface roughness
  const rainNight = computeDynamicSkyState(22, 'rain', 1.0);
  assert.equal(rainNight.phase, 'night');
  assert.ok(rainNight.wetSurfaceRoughnessMultiplier < 0.5);

  // Phase 16: Collision-aware placement, spring & wind
  const placed = resolveNonOverlappingPlacement(
    { x: 0, z: 0, radius: 0.4 },
    [{ id: 't1', x: 0, z: 0, radius: 0.4 }],
    { minX: -2, maxX: 2, minZ: -2, maxZ: 2 }
  );
  assert.equal(placed.collided, true);
  assert.ok(Math.hypot(placed.x, placed.z) >= 0.8);
  assert.equal(computeWindSwayAngle(1.0, 0.5, 0, true), 0);
  assert.ok(Number.isFinite(stepSpringRotation(0, 1, 0, 0.016).angle));

  // Phase 17: Deterministic seeded procedural world
  const w1 = generateProceduralWorldLayout('hunter_portal', 12345, 'balanced');
  const w2 = generateProceduralWorldLayout('hunter_portal', 12345, 'balanced');
  assert.deepEqual(w1, w2);
  assert.equal(w1.props.length, 10);

  // Phase 18: LOD & texture memory estimation
  assert.equal(selectLodLevel(2, 'ultra'), 0);
  assert.equal(selectLodLevel(10, 'low'), 2);
  assert.ok(estimateTextureMemoryBytes(1024, 1024, 4, true) > 4_000_000);
});
