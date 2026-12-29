import React from 'react';
import { ContactShadows } from '@react-three/drei';
import type { StudioEnvironmentId } from '../../features/avatar/avatar-catalog.ts';
import type { VisualQualityProfile } from '../../features/visual-effects/qualityProfiles.ts';
import type { EnvironmentPresetId } from '../../features/visual-effects/environmentPresets.ts';
import { resolveWorldVisualPreset } from '../../features/visual-effects/scenePresets.ts';
import { HDRILightingRig } from '../scene-effects/HDRILightingRig.tsx';
import { ReflectionSurface } from '../scene-effects/ReflectionSurface.tsx';
import { VolumetricAtmosphere } from '../scene-effects/VolumetricAtmosphere.tsx';
import { AmbientParticleSystem } from '../scene-effects/AmbientParticleSystem.tsx';
import { GodRayController } from '../scene-effects/GodRayController.tsx';
import { ProceduralCityBackdrop } from '../scene-effects/ProceduralCityBackdrop.tsx';
import { OceanWaveSurface } from '../scene-effects/OceanWaveSurface.tsx';
import { RaymarchedVapour } from '../scene-effects/RaymarchedVapour.tsx';
import { ScenePostProcessing } from '../scene-effects/ScenePostProcessing.tsx';
import { SCENE_POSTPROCESSING_CONFIGS } from '../../features/rendering/postprocessing/postProcessingConfig.ts';

export interface AvatarStudioEnvironmentProps {
  environmentId: StudioEnvironmentId;
  quality: VisualQualityProfile;
  animated?: boolean;
}

interface StudioSceneSpec {
  hdriId: EnvironmentPresetId;
  bgColor: string;
  keyColor: string;
  keyIntensity: number;
  keyPos: [number, number, number];
  fillColor: string;
  fillIntensity: number;
  fillPos: [number, number, number];
  rimColor: string;
  rimIntensity: number;
  rimPos: [number, number, number];
  floorColor: string;
  showCity: boolean;
  showOcean: boolean;
  showVapour: boolean;
  showGodRays: boolean;
}

const STUDIO_SCENE_SPECS: Record<StudioEnvironmentId, StudioSceneSpec> = {
  premium_studio: {
    hdriId: 'study_studio',
    bgColor: '#0b1120',
    keyColor: '#fff7ed',
    keyIntensity: 1.55,
    keyPos: [2.6, 4.2, 3.0],
    fillColor: '#dbeafe',
    fillIntensity: 0.65,
    fillPos: [-2.8, 2.1, 2.4],
    rimColor: '#818cf8',
    rimIntensity: 0.95,
    rimPos: [-2.0, 2.8, -2.6],
    floorColor: '#0f172a',
    showCity: false,
    showOcean: false,
    showVapour: false,
    showGodRays: false,
  },
  fantasy_studio: {
    hdriId: 'solo_leveling',
    bgColor: '#070a1a',
    keyColor: '#e0f2fe',
    keyIntensity: 1.45,
    keyPos: [2.4, 4.4, 2.8],
    fillColor: '#c4b5fd',
    fillIntensity: 0.58,
    fillPos: [-2.6, 2.0, 2.0],
    rimColor: '#a855f7',
    rimIntensity: 1.35,
    rimPos: [-1.8, 3.0, -2.8],
    floorColor: '#0b1026',
    showCity: false,
    showOcean: false,
    showVapour: true,
    showGodRays: true,
  },
  cyberpunk_studio: {
    hdriId: 'cyberpunk',
    bgColor: '#070816',
    keyColor: '#e0f2fe',
    keyIntensity: 1.4,
    keyPos: [2.8, 3.8, 2.8],
    fillColor: '#22d3ee',
    fillIntensity: 0.62,
    fillPos: [2.8, 1.8, -1.2],
    rimColor: '#ec4899',
    rimIntensity: 1.45,
    rimPos: [-2.6, 2.6, -2.4],
    floorColor: '#0b0e20',
    showCity: true,
    showOcean: false,
    showVapour: false,
    showGodRays: true,
  },
  warm_editorial: {
    hdriId: 'neutral_home',
    bgColor: '#161210',
    keyColor: '#ffedd5',
    keyIntensity: 1.65,
    keyPos: [2.2, 4.0, 3.2],
    fillColor: '#fef3c7',
    fillIntensity: 0.68,
    fillPos: [-2.6, 2.2, 2.4],
    rimColor: '#fbbf24',
    rimIntensity: 0.82,
    rimPos: [-1.6, 2.8, -2.6],
    floorColor: '#1c1714',
    showCity: false,
    showOcean: false,
    showVapour: false,
    showGodRays: false,
  },
  ocean_studio: {
    hdriId: 'ocean_horizon',
    bgColor: '#071c30',
    keyColor: '#fffbeb',
    keyIntensity: 1.6,
    keyPos: [2.8, 4.6, 2.6],
    fillColor: '#bae6fd',
    fillIntensity: 0.66,
    fillPos: [-2.6, 2.2, 2.4],
    rimColor: '#38bdf8',
    rimIntensity: 1.15,
    rimPos: [-2.0, 2.8, -2.8],
    floorColor: '#0a2540',
    showCity: false,
    showOcean: true,
    showVapour: false,
    showGodRays: true,
  },
};

/**
 * Shared 12-Technology Avatar Studio Presentation Environment.
 * Reuses HDRILightingRig, ReflectionSurface, VolumetricAtmosphere, AmbientParticleSystem,
 * GodRayController, ProceduralCityBackdrop, OceanWaveSurface, RaymarchedVapour, and
 * ScenePostProcessing — while keeping the character mesh clean and properly lit.
 */
export const AvatarStudioEnvironment: React.FC<AvatarStudioEnvironmentProps> = ({
  environmentId,
  quality,
  animated = true,
}) => {
  const spec = STUDIO_SCENE_SPECS[environmentId] || STUDIO_SCENE_SPECS.premium_studio;
  const visualPreset = resolveWorldVisualPreset(spec.hdriId);
  const isAnim = animated && quality.particlesAnimated;

  return (
    <group name={`avatar_studio_env_${environmentId}`}>
      <color attach="background" args={[spec.bgColor]} />

      {/* Local Procedural PMREM HDRI (0 KB network) */}
      <HDRILightingRig
        presetId={spec.hdriId}
        quality={quality}
        mountLights={false}
        intensityMultiplier={0.82}
      />

      {/* Calibrated 3-Point Character Studio Lighting (preserves true skin/hair/cloth colors) */}
      <ambientLight intensity={0.42} color="#f8fafc" />
      <hemisphereLight args={['#e2e8f0', '#0f172a', 0.62]} />

      {/* Key Light */}
      <directionalLight
        position={spec.keyPos}
        intensity={spec.keyIntensity}
        color={spec.keyColor}
        castShadow={quality.shadowMapSize > 0}
        shadow-mapSize-width={Math.max(512, quality.shadowMapSize || 512)}
        shadow-mapSize-height={Math.max(512, quality.shadowMapSize || 512)}
        shadow-radius={Math.max(1, quality.shadowRadius)}
        shadow-bias={-0.0004}
        shadow-normalBias={0.025}
      />
      {/* Fill Light */}
      <directionalLight
        position={spec.fillPos}
        intensity={spec.fillIntensity}
        color={spec.fillColor}
      />
      {/* Rim / Back Edge Light */}
      <directionalLight
        position={spec.rimPos}
        intensity={spec.rimIntensity}
        color={spec.rimColor}
      />

      {/* Pedestal Reflective Floor + Soft Contact Shadows (AO grounding) */}
      <ReflectionSurface
        quality={quality}
        shape="circle"
        radius={2.15}
        size={[4.3, 4.3]}
        position={[0, -0.89, 0]}
        color={spec.floorColor}
        metalness={0.42}
        roughness={0.34}
        mirror={0.42}
        mixStrength={1.05}
      />
      <ContactShadows
        position={[0, -0.88, 0]}
        opacity={0.52}
        scale={3.8}
        blur={2.1}
        far={2.2}
        resolution={quality.contactShadowResolution}
        frames={1}
        color="#020617"
      />

      {/* Optional Scene Backdrops (never applied onto the avatar mesh) */}
      {spec.showCity && quality.id !== 'low' && (
        <ProceduralCityBackdrop
          preset="cyberpunk"
          maxBuildings={Math.min(56, quality.cityMaxBuildings)}
          position={[0, -1.6, -11.5]}
          spreadX={22}
          depthZ={8}
          baseScale={0.75}
          animatedLights={isAnim}
          nightMode
        />
      )}

      {spec.showOcean && quality.oceanMode !== 'off' && (
        <OceanWaveSurface
          mode={quality.oceanMode}
          segments={quality.oceanSegments}
          size={[28, 28]}
          position={[0, -1.05, -9.5]}
          animated={isAnim}
        />
      )}

      {spec.showVapour && quality.raymarchMode !== 'off' && (
        <RaymarchedVapour
          mode={quality.raymarchMode}
          color={visualPreset.atmosphere.vapourColor}
          density={0.42}
          steps={quality.raymarchSteps}
          size={[4.8, 2.2, 2.6]}
          position={[0, 0.45, -2.6]}
          animated={isAnim}
        />
      )}

      {quality.volumetricAtmosphereEnabled &&
        (environmentId === 'fantasy_studio' || environmentId === 'cyberpunk_studio') && (
          <VolumetricAtmosphere
            color={visualPreset.atmosphere.fogColor}
            secondaryColor={visualPreset.atmosphere.vapourColor}
            density={0.22}
            height={0.35}
            radius={5.5}
            position={[0, -0.78, -1.2]}
            animated={isAnim}
          />
        )}

      {spec.showGodRays && quality.godRaysEnabled && (
        <GodRayController
          color={visualPreset.atmosphere.godRayColor}
          intensity={visualPreset.atmosphere.godRayIntensity * 0.72}
          position={[0, 2.8, -2.4]}
          length={5.2}
          samples={quality.godRaySamples}
          animated={isAnim}
        />
      )}

      {quality.particleMultiplier > 0 && environmentId !== 'warm_editorial' && (
        <AmbientParticleSystem
          style={visualPreset.particles.style}
          color={visualPreset.particles.color}
          secondaryColor={visualPreset.particles.secondaryColor}
          count={Math.round(44 * quality.particleMultiplier)}
          size={0.045}
          opacity={0.62}
          speed={visualPreset.particles.speed * 0.75}
          spread={[5.5, 3.2, 4.2]}
          position={[0, 0.5, -1.4]}
          animated={isAnim}
        />
      )}

      {/* Scoped 3D Colour Grading & optional Ultra SSR (never touches HTML UI) */}
      <ScenePostProcessing
        quality={quality}
        exposure={visualPreset.grading.exposure}
        contrast={visualPreset.grading.contrast}
        saturation={visualPreset.grading.saturation}
        temperature={visualPreset.grading.temperature}
        tintHex={visualPreset.grading.tintHex}
        tintStrength={visualPreset.grading.tintStrength * 0.65}
        allowSsr={environmentId === 'cyberpunk_studio'}
        bloomEnabled={SCENE_POSTPROCESSING_CONFIGS.avatar_showcase.bloomEnabled}
        bloomStrength={SCENE_POSTPROCESSING_CONFIGS.avatar_showcase.bloomStrength}
        bloomRadius={SCENE_POSTPROCESSING_CONFIGS.avatar_showcase.bloomRadius}
        bloomThreshold={SCENE_POSTPROCESSING_CONFIGS.avatar_showcase.bloomThreshold}
        vignetteStrength={SCENE_POSTPROCESSING_CONFIGS.avatar_showcase.vignetteStrength}
      />
    </group>
  );
};
