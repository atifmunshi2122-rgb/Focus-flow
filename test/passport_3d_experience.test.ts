import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  resolveTrophyForm,
  TROPHY_RARITY_MATERIALS,
} from '../src/components/gamification/passport/scene/PassportTrophyGeometry.tsx';
import { UNIFIED_RANK_STAGES } from '../src/features/gamification/unified/unifiedRpgEngine.ts';
import type { PassportRarity } from '../src/features/achievement-passport/types.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

test('1. All 7 PassportRarity values resolve to valid PBR trophy materials', () => {
  const rarities: PassportRarity[] = [
    'common',
    'uncommon',
    'rare',
    'epic',
    'legendary',
    'mythic',
    'divine',
  ];
  for (const r of rarities) {
    const mat = TROPHY_RARITY_MATERIALS[r];
    assert.ok(mat, `Missing PBR trophy material for ${r}`);
    assert.ok(mat.metalness >= 0 && mat.metalness <= 1);
    assert.ok(mat.roughness >= 0 && mat.roughness <= 1);
    assert.ok(mat.clearcoat >= 0 && mat.clearcoat <= 1);
    assert.ok(mat.emissiveIntensity >= 0);
  }
});

test('2. Trophy geometry resolver maps every achievement category deterministically', () => {
  assert.equal(resolveTrophyForm('academic'), 'insignia');
  assert.equal(resolveTrophyForm('focus'), 'crystal');
  assert.equal(resolveTrophyForm('hunter'), 'relic');
  assert.equal(resolveTrophyForm('consistency'), 'coin');
  assert.equal(resolveTrophyForm('quest'), 'medal');
  assert.equal(resolveTrophyForm('milestone'), 'crystal');
  assert.equal(resolveTrophyForm(undefined), 'crystal');
});

test('3. Canonical 21-stage rank progression remains intact', () => {
  assert.equal(UNIFIED_RANK_STAGES.length, 21);
  assert.equal(UNIFIED_RANK_STAGES[0].stageOrder, 1);
  assert.equal(UNIFIED_RANK_STAGES[20].stageOrder, 21);
});

test('4. 3D Passport scene modules are Firestore-free, AppContext-free, and dispose custom geometries', () => {
  const sceneFiles = [
    'src/components/gamification/passport/scene/Passport3DStage.tsx',
    'src/components/gamification/passport/scene/Passport3DCameraController.tsx',
    'src/components/gamification/passport/scene/Passport3DQualityController.tsx',
    'src/components/gamification/passport/scene/PassportTrophyGeometry.tsx',
    'src/components/gamification/passport/scene/PassportRankChamber.tsx',
    'src/components/gamification/passport/scene/PassportTrophyChamber.tsx',
    'src/components/gamification/passport/scene/PassportMilestoneScene.tsx',
    'src/components/gamification/passport/scene/PassportWorldEnvironment.tsx',
    'src/components/gamification/passport/scene/PassportHeroScene.tsx',
  ];

  for (const rel of sceneFiles) {
    const src = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
    assert.equal(src.includes('firestoreService'), false, `${rel} must not import firestoreService`);
    assert.equal(src.includes('onSnapshot'), false, `${rel} must not attach Firestore listeners`);
    assert.equal(src.includes('AppContext'), false, `${rel} must not import AppContext`);
  }

  for (const disposableRel of [
    'src/components/gamification/passport/scene/PassportTrophyGeometry.tsx',
    'src/components/gamification/passport/scene/PassportRankChamber.tsx',
    'src/components/gamification/passport/scene/PassportMilestoneScene.tsx',
  ]) {
    const src = fs.readFileSync(path.join(REPO_ROOT, disposableRel), 'utf8');
    assert.ok(src.includes('.dispose()'), `${disposableRel} must dispose custom Three.js geometries`);
  }
});

test('5. PassportWorldEnvironment includes distinct 3D architecture for all 5 worlds', () => {
  const src = fs.readFileSync(
    path.join(REPO_ROOT, 'src/components/gamification/passport/scene/PassportWorldEnvironment.tsx'),
    'utf8'
  );
  assert.ok(src.includes('solo_leveling_castle'));
  assert.ok(src.includes('jjk_domain_shrine'));
  assert.ok(src.includes('soulsborne_gothic_arches'));
  assert.ok(src.includes('minimal_observatory_rings'));
  assert.ok(src.includes('ProceduralCityBackdrop'));
});

test('6. Passport views lazy-load 3D chambers inside Suspense and preserve QR pixel integrity', () => {
  const rankSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'src/components/gamification/passport/HunterRankShowcase.tsx'),
    'utf8'
  );
  assert.ok(rankSrc.includes('LazyPassportRankChamber'));
  assert.ok(rankSrc.includes('<Suspense'));

  const gallerySrc = fs.readFileSync(
    path.join(REPO_ROOT, 'src/components/gamification/passport/PassportAchievementGallery.tsx'),
    'utf8'
  );
  assert.ok(gallerySrc.includes('LazyPassportTrophyChamber'));
  assert.ok(gallerySrc.includes('toggleFeaturedPin'));

  const milestoneSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'src/components/gamification/passport/PassportMilestoneChronicle.tsx'),
    'utf8'
  );
  assert.ok(milestoneSrc.includes('LazyPassportMilestoneScene'));

  const publicSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'src/components/gamification/PublicAchievementPassportView.tsx'),
    'utf8'
  );
  assert.ok(publicSrc.includes('LazyPassportHeroScene'));

  const qrSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'src/components/gamification/passport/QRHologramFrame.tsx'),
    'utf8'
  );
  assert.ok(qrSrc.includes("imageRendering: 'pixelated'"));
});
