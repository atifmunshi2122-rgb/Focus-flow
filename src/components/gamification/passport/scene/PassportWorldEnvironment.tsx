import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { GameThemeId } from '../../../../features/gamification/gameMode/gameModeStore.ts';
import { resolveWorldMaterialPreset } from '../../../../features/visual-effects/materialPresets.ts';
import { resolveWorldVisualPreset } from '../../../../features/visual-effects/scenePresets.ts';
import type { VisualQualityProfile } from '../../../../features/visual-effects/qualityProfiles.ts';
import { HDRILightingRig } from '../../../scene-effects/HDRILightingRig.tsx';
import { ReflectionSurface } from '../../../scene-effects/ReflectionSurface.tsx';
import { VolumetricAtmosphere } from '../../../scene-effects/VolumetricAtmosphere.tsx';
import { ProceduralCityBackdrop } from '../../../scene-effects/ProceduralCityBackdrop.tsx';
import { OceanWaveSurface } from '../../../scene-effects/OceanWaveSurface.tsx';
import { RaymarchedVapour } from '../../../scene-effects/RaymarchedVapour.tsx';
import { GodRayController } from '../../../scene-effects/GodRayController.tsx';
import { AmbientParticleSystem } from '../../../scene-effects/AmbientParticleSystem.tsx';
import { ScenePostProcessing } from '../../../scene-effects/ScenePostProcessing.tsx';
import { SCENE_POSTPROCESSING_CONFIGS } from '../../../../features/rendering/postprocessing/postProcessingConfig.ts';

export type PassportBackdropMode = 'world' | 'city' | 'ocean';

export interface PassportWorldEnvironmentProps {
  worldId: GameThemeId;
  quality: VisualQualityProfile;
  backdropMode?: PassportBackdropMode;
  active?: boolean;
}

/**
 * Hunter World 3D scene mounted inside Achievement Passport's single lazy Canvas.
 * Combines PBR rank pedestal, local PMREM HDRI, soft contact shadows, planar reflection,
 * world particles, height volumetric atmosphere, raymarched vapour, God Rays,
 * optional procedural city / ocean horizon, and scoped 3D colour grading.
 *
 * Pure presentation layer — never reads or modifies XP, rank, coins, or Firestore.
 */
export const PassportWorldEnvironment: React.FC<PassportWorldEnvironmentProps> = ({
  worldId,
  quality,
  backdropMode = 'world',
  active = true,
}) => {
  const ringRef = useRef<THREE.Mesh>(null);
  const outerRingRef = useRef<THREE.Mesh>(null);
  const crystalRef = useRef<THREE.Mesh>(null);

  const envId = backdropMode === 'ocean' ? 'ocean_horizon' : worldId;
  const preset = useMemo(() => resolveWorldVisualPreset(envId), [envId]);
  const obsidianMat = useMemo(() => resolveWorldMaterialPreset('obsidian', worldId), [worldId]);
  const holoMat = useMemo(() => resolveWorldMaterialPreset('holographic_surface', worldId), [worldId]);
  const relicMat = useMemo(() => resolveWorldMaterialPreset('fantasy_relic', worldId), [worldId]);
  const titaniumMat = useMemo(() => resolveWorldMaterialPreset('brushed_titanium', worldId), [worldId]);
  const glassMat = useMemo(() => resolveWorldMaterialPreset('premium_glass', worldId), [worldId]);

  const animate = active && quality.particlesAnimated;
  const showCity =
    quality.cityMaxBuildings > 0 &&
    (backdropMode === 'city' || (backdropMode === 'world' && preset.environment.cityEnabled));
  const showOcean =
    quality.oceanMode !== 'off' &&
    (backdropMode === 'ocean' || preset.environment.oceanEnabled);

  useFrame(({ clock }, delta) => {
    if (!animate) return;
    const t = clock.getElapsedTime();
    const dt = Math.min(0.05, delta);
    if (ringRef.current) {
      ringRef.current.rotation.z += dt * 0.25;
      ringRef.current.rotation.x = Math.PI / 2 + Math.sin(t * 0.5) * 0.08;
    }
    if (outerRingRef.current) {
      outerRingRef.current.rotation.z -= dt * 0.14;
    }
    if (crystalRef.current) {
      crystalRef.current.rotation.y += dt * 0.48;
      crystalRef.current.position.y = 1.25 + Math.sin(t * 1.15) * 0.1;
    }
  });

  const particleCount = Math.round(95 * preset.particles.density * quality.particleMultiplier);

  return (
    <>
      <color attach="background" args={[preset.atmosphere.fogColor]} />
      <fog attach="fog" args={[preset.atmosphere.fogColor, 9, 28]} />

      <HDRILightingRig
        presetId={envId}
        quality={quality}
        mountLights
        contactShadows
        contactShadowY={-0.78}
        contactShadowScale={7.5}
      />

      {/* Reflective Hunter Pedestal Floor (planar reflection on high/ultra, glossy PBR fallback on balanced) */}
      <ReflectionSurface
        quality={quality}
        shape="circle"
        radius={4.6}
        size={[9.2, 9.2]}
        position={[0, -0.8, 0]}
        color={obsidianMat.color}
        metalness={0.58}
        roughness={0.24}
        mirror={0.48}
        mixStrength={1.45}
      />

      {/* Stepped PBR Rank Plinth (Obsidian + Brushed Titanium Bevel + Relic Trim) */}
      <group position={[0, -0.62, -0.6]} name="passport_rank_pedestal">
        <mesh receiveShadow castShadow position={[0, 0, 0]}>
          <cylinderGeometry args={[1.55, 1.85, 0.36, 32]} />
          <meshPhysicalMaterial
            color={obsidianMat.color}
            metalness={obsidianMat.metalness}
            roughness={obsidianMat.roughness}
            clearcoat={obsidianMat.clearcoat}
            clearcoatRoughness={obsidianMat.clearcoatRoughness}
            envMapIntensity={obsidianMat.envMapIntensity}
          />
        </mesh>

        <mesh position={[0, 0.19, 0]}>
          <cylinderGeometry args={[1.38, 1.48, 0.05, 32]} />
          <meshPhysicalMaterial
            color={titaniumMat.color}
            metalness={titaniumMat.metalness}
            roughness={titaniumMat.roughness}
            clearcoat={titaniumMat.clearcoat}
            envMapIntensity={titaniumMat.envMapIntensity}
          />
        </mesh>

        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.22, 0]}>
          <torusGeometry args={[1.32, 0.025, 16, 64]} />
          <meshPhysicalMaterial
            color={relicMat.color}
            metalness={relicMat.metalness}
            roughness={relicMat.roughness}
            emissive={relicMat.emissive}
            emissiveIntensity={relicMat.emissiveIntensity}
            envMapIntensity={relicMat.envMapIntensity}
          />
        </mesh>

        {/* Floating Holographic Portal Rings */}
        <mesh ref={ringRef} position={[0, 1.28, -0.15]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[1.45, 0.032, 16, 64]} />
          <meshPhysicalMaterial
            color={holoMat.color}
            metalness={holoMat.metalness}
            roughness={holoMat.roughness}
            clearcoat={holoMat.clearcoat}
            emissive={holoMat.emissive}
            emissiveIntensity={holoMat.emissiveIntensity}
            transparent
            opacity={holoMat.opacity}
          />
        </mesh>

        <mesh ref={outerRingRef} position={[0, 1.28, -0.35]}>
          <torusGeometry args={[1.88, 0.018, 12, 64]} />
          <meshPhysicalMaterial
            color={preset.particles.secondaryColor}
            emissive={preset.particles.secondaryColor}
            emissiveIntensity={0.45}
            metalness={0.65}
            roughness={0.22}
            transparent
            opacity={0.72}
          />
        </mesh>

        {/* Center Relic Core (Premium Glass + Fantasy Relic Diamond) */}
        <mesh ref={crystalRef} position={[0, 1.25, 0]} castShadow>
          <octahedronGeometry args={[0.56, 0]} />
          <meshPhysicalMaterial
            color={glassMat.color}
            metalness={0.12}
            roughness={0.08}
            clearcoat={1}
            transmission={quality.id === 'ultra' || quality.id === 'high' ? 0.68 : 0}
            thickness={0.45}
            ior={1.52}
            emissive={holoMat.emissive}
            emissiveIntensity={0.38}
            transparent
            opacity={0.84}
            envMapIntensity={1.6}
          />
        </mesh>
      </group>

      {/* Volumetric Height Atmosphere */}
      {quality.volumetricAtmosphereEnabled && preset.atmosphere.fogEnabled && (
        <VolumetricAtmosphere
          color={preset.atmosphere.fogColor}
          secondaryColor={preset.atmosphere.vapourColor}
          density={0.26}
          height={0.32}
          radius={6.5}
          position={[0, -0.68, -0.6]}
          animated={animate}
        />
      )}

      {/* Isolated Bounded-Volume Raymarched Vapour */}
      {preset.atmosphere.vapourEnabled && quality.raymarchMode !== 'off' && (
        <RaymarchedVapour
          mode={quality.raymarchMode}
          color={preset.atmosphere.vapourColor}
          density={preset.atmosphere.vapourDensity}
          steps={quality.raymarchSteps}
          size={[6.4, 2.8, 3.2]}
          position={[0, 0.9, -2.1]}
          animated={animate}
        />
      )}

      {/* Portal God Rays behind Rank Crest */}
      {preset.atmosphere.godRaysEnabled && quality.godRaysEnabled && (
        <GodRayController
          color={preset.atmosphere.godRayColor}
          intensity={preset.atmosphere.godRayIntensity}
          position={[0, 3.5, -2.2]}
          rotation={[0.2, 0, 0]}
          length={6.5}
          topRadius={0.42}
          bottomRadius={2.9}
          samples={quality.godRaySamples}
          animated={animate}
        />
      )}

      {/* World-Specific Particle System */}
      {preset.particles.enabled && particleCount > 0 && (
        <AmbientParticleSystem
          style={preset.particles.style}
          color={preset.particles.color}
          secondaryColor={preset.particles.secondaryColor}
          count={particleCount}
          size={0.075}
          opacity={preset.particles.intensity}
          speed={preset.particles.speed}
          spread={[9.5, 4.8, 6.5]}
          position={[0, 0.9, -0.8]}
          animated={animate}
        />
      )}

      {/* World-Specific Distant 3D Architecture Silhouettes */}
      {backdropMode === 'world' && worldId === 'solo_leveling' && (
        <group position={[0, -0.8, -5.8]} name="solo_leveling_castle">
          {[
            [-3.8, 1.8, -1.2, 0.55, 3.6],
            [-2.6, 2.4, -2.0, 0.72, 4.8],
            [2.6, 2.3, -1.9, 0.68, 4.6],
            [3.9, 1.6, -1.1, 0.52, 3.2],
            [-1.3, 1.25, -2.9, 0.45, 2.5],
            [1.3, 1.25, -2.9, 0.45, 2.5],
          ].map(([x, y, z, w, h], idx) => (
            <group key={idx} position={[x, y, z]}>
              <mesh castShadow={false} receiveShadow={false}>
                <boxGeometry args={[w, h, w]} />
                <meshPhysicalMaterial
                  color="#0a1228"
                  metalness={0.55}
                  roughness={0.42}
                  clearcoat={0.35}
                />
              </mesh>
              <mesh position={[0, h / 2 + 0.35, 0]}>
                <coneGeometry args={[w * 0.72, 0.75, 4]} />
                <meshPhysicalMaterial
                  color="#0c1a38"
                  emissive="#38bdf8"
                  emissiveIntensity={idx === 1 || idx === 2 ? 0.25 : 0.1}
                  metalness={0.7}
                  roughness={0.3}
                />
              </mesh>
            </group>
          ))}
        </group>
      )}

      {backdropMode === 'world' && worldId === 'jujutsu_kaisen' && (
        <group position={[0, -0.8, -4.8]} name="jjk_domain_shrine">
          <mesh position={[-1.9, 1.65, 0]}>
            <cylinderGeometry args={[0.14, 0.18, 3.3, 12]} />
            <meshPhysicalMaterial color="#1f0a33" emissive="#a855f7" emissiveIntensity={0.22} metalness={0.4} roughness={0.35} />
          </mesh>
          <mesh position={[1.9, 1.65, 0]}>
            <cylinderGeometry args={[0.14, 0.18, 3.3, 12]} />
            <meshPhysicalMaterial color="#1f0a33" emissive="#a855f7" emissiveIntensity={0.22} metalness={0.4} roughness={0.35} />
          </mesh>
          <mesh position={[0, 3.15, 0]}>
            <boxGeometry args={[4.8, 0.22, 0.32]} />
            <meshPhysicalMaterial color="#2a0d38" emissive="#f43f5e" emissiveIntensity={0.32} metalness={0.6} roughness={0.28} />
          </mesh>
          <mesh position={[0, 2.55, 0]}>
            <boxGeometry args={[4.1, 0.14, 0.2]} />
            <meshPhysicalMaterial color="#220b30" emissive="#a855f7" emissiveIntensity={0.28} metalness={0.5} roughness={0.3} />
          </mesh>
          <mesh position={[0, 1.9, -0.8]} rotation={[0.18, 0, Math.PI / 4]}>
            <torusGeometry args={[2.9, 0.024, 12, 64]} />
            <meshStandardMaterial color="#f43f5e" emissive="#f43f5e" emissiveIntensity={0.7} />
          </mesh>
        </group>
      )}

      {backdropMode === 'world' && worldId === 'soulsborne' && (
        <group position={[0, -0.8, -5.2]} name="soulsborne_gothic_arches">
          {[-3.4, -1.8, 1.8, 3.4].map((x, idx) => (
            <group key={idx} position={[x, 1.5, idx === 0 || idx === 3 ? -0.4 : -1.2]}>
              <mesh>
                <boxGeometry args={[0.42, 3.2, 0.42]} />
                <meshPhysicalMaterial color="#292018" metalness={0.18} roughness={0.78} />
              </mesh>
              <mesh position={[0, 1.75, 0]}>
                <boxGeometry args={[0.58, 0.24, 0.58]} />
                <meshPhysicalMaterial color="#3b2c1e" emissive="#f59e0b" emissiveIntensity={0.18} metalness={0.3} roughness={0.6} />
              </mesh>
            </group>
          ))}
          <mesh position={[0, 2.2, -1.2]}>
            <torusGeometry args={[2.0, 0.14, 12, 36, Math.PI]} />
            <meshPhysicalMaterial color="#2d2217" emissive="#f59e0b" emissiveIntensity={0.14} metalness={0.22} roughness={0.72} />
          </mesh>
          {/* Warm Golden Grace Spire */}
          <mesh position={[0, 1.5, -1.0]}>
            <cylinderGeometry args={[0.04, 0.12, 3.2, 16]} />
            <meshStandardMaterial color="#fde68a" emissive="#f59e0b" emissiveIntensity={1.2} transparent opacity={0.55} />
          </mesh>
        </group>
      )}

      {backdropMode === 'world' && worldId === 'minimal_rpg' && (
        <group position={[0, 1.1, -3.4]} name="minimal_observatory_rings">
          <mesh rotation={[Math.PI * 0.35, 0.25, 0]}>
            <torusGeometry args={[2.6, 0.018, 12, 72]} />
            <meshStandardMaterial color="#6ee7b7" emissive="#10b981" emissiveIntensity={0.28} metalness={0.9} roughness={0.2} />
          </mesh>
          <mesh rotation={[-Math.PI * 0.28, -0.35, 0]}>
            <torusGeometry args={[3.15, 0.014, 12, 72]} />
            <meshStandardMaterial color="#99f6e4" emissive="#14b8a6" emissiveIntensity={0.22} metalness={0.85} roughness={0.25} />
          </mesh>
        </group>
      )}

      {/* Optional Procedural City Skyline (Cyberpunk default or explicit City mode) */}
      {showCity && (
        <ProceduralCityBackdrop
          preset={preset.environment.cityPreset}
          seed={worldId.length * 419}
          maxBuildings={Math.min(64, quality.cityMaxBuildings)}
          position={[0, -2.1, -9.8]}
          spreadX={22}
          depthZ={8}
          baseScale={0.85}
          animatedLights={animate}
          nightMode
        />
      )}

      {/* Optional Ocean Wave Spectrum Horizon */}
      {showOcean && (
        <OceanWaveSurface
          mode={quality.oceanMode === 'off' ? 'simple' : quality.oceanMode}
          segments={quality.oceanSegments}
          size={[30, 26]}
          position={[0, -1.05, -10.5]}
          deepColor="#041c32"
          shallowColor="#0e7490"
          skyColor="#38bdf8"
          waveAmplitude={0.95}
          animated={animate}
        />
      )}

      {/* Scoped 3D Colour Grading + Optional SSR on Ultra */}
      <ScenePostProcessing
        quality={quality}
        exposure={preset.grading.exposure}
        contrast={preset.grading.contrast}
        saturation={preset.grading.saturation}
        temperature={preset.grading.temperature}
        tintHex={preset.grading.tintHex}
        tintStrength={preset.grading.tintStrength}
        allowSsr={preset.reflection.ssrEnabled}
        bloomEnabled={SCENE_POSTPROCESSING_CONFIGS.achievement_passport.bloomEnabled}
        bloomStrength={SCENE_POSTPROCESSING_CONFIGS.achievement_passport.bloomStrength}
        bloomRadius={SCENE_POSTPROCESSING_CONFIGS.achievement_passport.bloomRadius}
        bloomThreshold={SCENE_POSTPROCESSING_CONFIGS.achievement_passport.bloomThreshold}
        vignetteStrength={SCENE_POSTPROCESSING_CONFIGS.achievement_passport.vignetteStrength}
      />
    </>
  );
};
