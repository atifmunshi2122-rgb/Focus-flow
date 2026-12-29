import React, { useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PublicAchievement } from '../../../../features/achievement-passport/types.ts';
import type { GameThemeId } from '../../../../features/gamification/gameMode/gameModeStore.ts';
import { resolveWorldVisualPreset } from '../../../../features/visual-effects/scenePresets.ts';
import { resolveWorldMaterialPreset } from '../../../../features/visual-effects/materialPresets.ts';
import type { VisualQualityProfile } from '../../../../features/visual-effects/qualityProfiles.ts';
import { HDRILightingRig } from '../../../scene-effects/HDRILightingRig.tsx';
import { ReflectionSurface } from '../../../scene-effects/ReflectionSurface.tsx';
import { AmbientParticleSystem } from '../../../scene-effects/AmbientParticleSystem.tsx';
import { ScenePostProcessing } from '../../../scene-effects/ScenePostProcessing.tsx';
import { SCENE_POSTPROCESSING_CONFIGS } from '../../../../features/rendering/postprocessing/postProcessingConfig.ts';
import { usePbrTextureSet } from '../../../../features/rendering/materials/pbrTextureLoader.ts';
import { Passport3DStage } from './Passport3DStage.tsx';
import {
  Passport3DCameraController,
  type PassportCameraTarget,
} from './Passport3DCameraController.tsx';
import {
  ProceduralTrophyMesh,
  resolveTrophyForm,
  TROPHY_RARITY_MATERIALS,
} from './PassportTrophyGeometry.tsx';

export interface PassportTrophyChamberProps {
  worldId: GameThemeId;
  achievements: PublicAchievement[];
  selectedId?: string | null;
  onSelect: (achievement: PublicAchievement) => void;
  reducedMotion: boolean;
  featuredMode?: boolean;
  fallback?: React.ReactNode;
}

const TrophyPedestalItem: React.FC<{
  achievement: PublicAchievement;
  position: [number, number, number];
  selected: boolean;
  hovered: boolean;
  onHover: (id: string | null) => void;
  onSelect: (ach: PublicAchievement) => void;
  obsidianColor: string;
  animate: boolean;
  allowTransmission: boolean;
  featuredMode: boolean;
}> = ({
  achievement,
  position,
  selected,
  hovered,
  onHover,
  onSelect,
  obsidianColor,
  animate,
  allowTransmission,
  featuredMode,
}) => {
  const floatRef = useRef<THREE.Group>(null);
  const spec = TROPHY_RARITY_MATERIALS[achievement.rarity] ?? TROPHY_RARITY_MATERIALS.common;
  const form = useMemo(() => resolveTrophyForm(achievement.category), [achievement.category]);
  const marbleTex = usePbrTextureSet('marble', [1, 1]);
  const phase = useMemo(
    () => (achievement.id.charCodeAt(0) + achievement.id.length * 13) * 0.27,
    [achievement.id]
  );

  useFrame(({ clock }, delta) => {
    if (!animate || !floatRef.current) return;
    const t = clock.getElapsedTime();
    const dt = Math.min(0.05, delta);
    const lift = selected ? 0.22 : hovered ? 0.14 : 0;
    floatRef.current.position.y = 0.62 + lift + Math.sin(t * 1.45 + phase) * 0.065;
    if (selected || hovered || featuredMode) {
      floatRef.current.rotation.y += dt * (selected ? 0.95 : 0.45);
    } else {
      floatRef.current.rotation.y += dt * 0.18;
    }
  });

  const scale = featuredMode ? 1.18 : selected ? 1.15 : hovered ? 1.08 : 1;

  return (
    <group
      position={position}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHover(achievement.id);
        if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        onHover(null);
        if (typeof document !== 'undefined') document.body.style.cursor = 'auto';
      }}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(achievement);
      }}
    >
      {/* Metallic Display Pedestal */}
      <mesh receiveShadow castShadow position={[0, -0.05, 0]}>
        <cylinderGeometry args={[0.42, 0.5, 0.52, 24]} />
        <meshPhysicalMaterial
          color={obsidianColor}
          normalMap={marbleTex?.normalMap ?? null}
          roughnessMap={marbleTex?.roughnessMap ?? null}
          aoMap={marbleTex?.aoMap ?? null}
          metalness={0.52}
          roughness={0.28}
          clearcoat={0.75}
        />
      </mesh>

      {/* Rarity Trim Ring */}
      <mesh position={[0, 0.22, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.4, 0.022, 12, 36]} />
        <meshStandardMaterial
          color={spec.ringColor}
          emissive={spec.auraColor}
          emissiveIntensity={selected ? 1.15 : hovered ? 0.85 : 0.48}
          metalness={0.88}
          roughness={0.18}
        />
      </mesh>

      {/* Floating Collectible Object */}
      <group ref={floatRef} position={[0, 0.62, 0]} scale={scale}>
        <ProceduralTrophyMesh
          form={form}
          rarity={achievement.rarity}
          selected={selected}
          hovered={hovered}
          allowTransmission={allowTransmission}
        />
      </group>

      {/* Selection Spotlight */}
      {(selected || featuredMode) && (
        <pointLight
          position={[0, 1.55, 0.35]}
          intensity={selected ? 2.4 : 1.1}
          distance={4.2}
          decay={2}
          color={spec.auraColor}
        />
      )}
    </group>
  );
};

const TrophyChamberContent: React.FC<{
  worldId: GameThemeId;
  items: PublicAchievement[];
  selectedId: string | null;
  onSelect: (ach: PublicAchievement) => void;
  quality: VisualQualityProfile;
  visible: boolean;
  resetSeq: number;
  featuredMode: boolean;
}> = ({
  worldId,
  items,
  selectedId,
  onSelect,
  quality,
  visible,
  resetSeq,
  featuredMode,
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const preset = useMemo(() => resolveWorldVisualPreset(worldId), [worldId]);
  const obsidianMat = useMemo(() => resolveWorldMaterialPreset('obsidian', worldId), [worldId]);
  const animate = visible && quality.particlesAnimated;

  const positions = useMemo<Array<[number, number, number]>>(() => {
    const count = items.length;
    if (count === 0) return [];
    if (count === 1) return [[0, -0.35, 0]];
    const radius = featuredMode ? 2.45 : Math.min(4.6, 2.2 + count * 0.28);
    const arcSpan = featuredMode
      ? Math.min(Math.PI * 0.72, (count - 1) * 0.42)
      : Math.min(Math.PI * 1.15, (count - 1) * 0.34);

    return items.map((_, i) => {
      const t = i / (count - 1);
      const angle = -arcSpan / 2 + t * arcSpan;
      const x = Math.sin(angle) * radius;
      const z = Math.cos(angle) * radius * 0.55 - radius * 0.45;
      const y = featuredMode ? -0.35 + (i === Math.floor(count / 2) ? 0.16 : 0) : -0.35;
      return [x, y, z];
    });
  }, [items, featuredMode]);

  const cameraTarget: PassportCameraTarget = useMemo(() => {
    if (selectedId) {
      const idx = items.findIndex((a) => a.id === selectedId);
      if (idx >= 0 && positions[idx]) {
        const [x, y, z] = positions[idx];
        return {
          position: [x * 0.9, y + 1.15, z + 2.6],
          lookAt: [x, y + 0.55, z],
        };
      }
    }
    return {
      position: [0, featuredMode ? 1.35 : 1.75, featuredMode ? 4.8 : 6.1],
      lookAt: [0, 0.28, -0.2],
    };
  }, [selectedId, items, positions, featuredMode]);

  const particleCount = Math.round(48 * preset.particles.density * quality.particleMultiplier);
  const allowTransmission = quality.id === 'ultra' || quality.id === 'high';

  return (
    <>
      <color attach="background" args={[preset.atmosphere.fogColor]} />
      <fog attach="fog" args={[preset.atmosphere.fogColor, 8, 22]} />

      <HDRILightingRig
        presetId={worldId}
        quality={quality}
        mountLights
        contactShadows
        contactShadowY={-0.66}
        contactShadowScale={11}
      />

      <ReflectionSurface
        quality={quality}
        shape="circle"
        radius={5.5}
        size={[11, 11]}
        position={[0, -0.68, -0.2]}
        color={obsidianMat.color}
        metalness={0.58}
        roughness={0.22}
        mirror={0.46}
        mixStrength={1.35}
      />

      {items.map((ach, i) => (
        <TrophyPedestalItem
          key={ach.id}
          achievement={ach}
          position={positions[i] ?? [0, -0.35, 0]}
          selected={selectedId === ach.id}
          hovered={hoveredId === ach.id}
          onHover={setHoveredId}
          onSelect={onSelect}
          obsidianColor={obsidianMat.color}
          animate={animate}
          allowTransmission={allowTransmission}
          featuredMode={featuredMode}
        />
      ))}

      {preset.particles.enabled && particleCount > 0 && (
        <AmbientParticleSystem
          style={preset.particles.style}
          color={preset.particles.color}
          secondaryColor={preset.particles.secondaryColor}
          count={particleCount}
          size={0.055}
          opacity={preset.particles.intensity * 0.65}
          speed={preset.particles.speed * 0.6}
          spread={[9, 3.4, 4.5]}
          position={[0, 0.85, -0.3]}
          animated={animate}
        />
      )}

      <Passport3DCameraController
        target={cameraTarget}
        enableOrbit
        enableZoom
        minDistance={2.2}
        maxDistance={10.5}
        reducedMotion={!quality.particlesAnimated}
        resetSeq={resetSeq}
      />

      <ScenePostProcessing
        quality={quality}
        exposure={preset.grading.exposure}
        contrast={preset.grading.contrast}
        saturation={preset.grading.saturation}
        temperature={preset.grading.temperature}
        tintHex={preset.grading.tintHex}
        tintStrength={preset.grading.tintStrength}
        allowSsr={false}
        bloomEnabled={SCENE_POSTPROCESSING_CONFIGS.achievement_passport.bloomEnabled}
        bloomStrength={SCENE_POSTPROCESSING_CONFIGS.achievement_passport.bloomStrength}
        bloomRadius={SCENE_POSTPROCESSING_CONFIGS.achievement_passport.bloomRadius}
        bloomThreshold={SCENE_POSTPROCESSING_CONFIGS.achievement_passport.bloomThreshold}
        vignetteStrength={SCENE_POSTPROCESSING_CONFIGS.achievement_passport.vignetteStrength}
      />
    </>
  );
};

/**
 * Single shared-Canvas 3D Collectible Achievement Trophy Chamber.
 * Caps visible 3D pedestals cleanly (max 10 per chamber view) so GPU memory
 * stays fast and responsive even with large unlocked achievement collections.
 */
export const PassportTrophyChamber: React.FC<PassportTrophyChamberProps> = ({
  worldId,
  achievements,
  selectedId = null,
  onSelect,
  reducedMotion,
  featuredMode = false,
  fallback = null,
}) => {
  const maxVisible = featuredMode ? 5 : 10;
  const visibleItems = useMemo(
    () => achievements.slice(0, maxVisible),
    [achievements, maxVisible]
  );

  if (visibleItems.length === 0) return null;

  return (
    <Passport3DStage
      testId={featuredMode ? 'passport-3d-featured-trophies' : 'passport-3d-trophy-chamber'}
      reducedMotion={reducedMotion}
      cameraPosition={[0, featuredMode ? 1.35 : 1.75, featuredMode ? 4.8 : 6.1]}
      fov={40}
      heightClassName={featuredMode ? 'h-[250px] sm:h-[300px]' : 'h-[260px] sm:h-[320px]'}
      ariaLabel={
        featuredMode
          ? '3D Featured Achievement Pedestal Showcase'
          : '3D Collectible Achievement Trophy Chamber'
      }
      fallback={fallback}
      extraControls={
        <span className="font-mono text-[10px] text-slate-300 px-1">
          {visibleItems.length} in 3D · Click trophy to inspect
        </span>
      }
    >
      {({ quality, visible, resetSeq }) => (
        <TrophyChamberContent
          worldId={worldId}
          items={visibleItems}
          selectedId={selectedId}
          onSelect={onSelect}
          quality={quality}
          visible={visible}
          resetSeq={resetSeq}
          featuredMode={featuredMode}
        />
      )}
    </Passport3DStage>
  );
};

export default PassportTrophyChamber;
