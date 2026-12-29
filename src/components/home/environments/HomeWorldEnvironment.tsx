import React, { useMemo } from 'react';
import type { RoomLighting } from '../../../features/study-room/customization-types.ts';
import {
  probeVisualCapabilities,
  resolveVisualQualityProfile,
} from '../../../features/visual-effects/effectCapabilities.ts';
import {
  resolveWorldVisualPreset,
  type CityPresetId,
} from '../../../features/visual-effects/scenePresets.ts';
import type { VisualQualitySelection } from '../../../features/visual-effects/qualityProfiles.ts';
import { HDRILightingRig } from '../../scene-effects/HDRILightingRig.tsx';
import { VolumetricAtmosphere } from '../../scene-effects/VolumetricAtmosphere.tsx';
import { ProceduralCityBackdrop } from '../../scene-effects/ProceduralCityBackdrop.tsx';
import { OceanWaveSurface } from '../../scene-effects/OceanWaveSurface.tsx';
import { GodRayController } from '../../scene-effects/GodRayController.tsx';
import { AmbientParticleSystem } from '../../scene-effects/AmbientParticleSystem.tsx';
import { ReflectionSurface } from '../../scene-effects/ReflectionSurface.tsx';
import { ScenePostProcessing } from '../../scene-effects/ScenePostProcessing.tsx';
import { SCENE_POSTPROCESSING_CONFIGS } from '../../../features/rendering/postprocessing/postProcessingConfig.ts';

export type HomeBackdropMode = 'city' | 'ocean' | 'off';

export interface HomeWorldEnvironmentProps {
  lightingMode: RoomLighting;
  isSleeping?: boolean;
  backdropMode?: HomeBackdropMode;
  cityPreset?: CityPresetId;
  qualitySelection?: VisualQualitySelection;
  reducedMotion?: boolean;
}

/**
 * Living World 3D environment enhancer mounted inside MyHomeView's EXISTING `<Canvas>`.
 * Reuses RoomLightingController's single shadow-casting directional light (`mountLights={false}`).
 * Never alters apartment layouts, furniture coordinates, walk targets, pets, or interactions.
 */
export const HomeWorldEnvironment: React.FC<HomeWorldEnvironmentProps> = ({
  lightingMode,
  isSleeping = false,
  backdropMode = 'city',
  cityPreset = 'anime_modern',
  qualitySelection = 'auto',
  reducedMotion = false,
}) => {
  const caps = useMemo(() => probeVisualCapabilities(), []);
  const quality = useMemo(
    () => resolveVisualQualityProfile(caps, qualitySelection, reducedMotion),
    [caps, qualitySelection, reducedMotion]
  );

  const envId = backdropMode === 'ocean' ? 'ocean_horizon' : 'neutral_home';
  const preset = useMemo(() => resolveWorldVisualPreset(envId), [envId]);
  const isNight = lightingMode === 'night' || isSleeping;
  const isSunset = lightingMode === 'sunset';
  const animate = quality.particlesAnimated;

  const rayColor = isNight ? '#818cf8' : isSunset ? '#fb923c' : '#fef3c7';
  const rayIntensity = isNight ? 0.14 : isSunset ? 0.28 : 0.24;

  const envIntensityMult = isNight ? 0.55 : isSunset ? 0.85 : 1.0;

  return (
    <group name="home_world_environment">
      {/* Local procedural PMREM HDRI (zero extra shadow light — reuses RoomLightingController) */}
      <HDRILightingRig
        presetId={envId}
        quality={quality}
        mountLights={false}
        intensityMultiplier={envIntensityMult}
      />

      {/* Subtle controlled planar floor sheen overlay on high/ultra (oak planks remain crisp underneath) */}
      {quality.planarReflectionEnabled && (
        <ReflectionSurface
          quality={quality}
          position={[-0.2, 0.008, 0.2]}
          size={[6.6, 5.4]}
          color="#b57c4b"
          metalness={0.28}
          roughness={0.32}
          mirror={0.26}
          mixStrength={0.55}
          opacity={0.14}
        />
      )}

      {/* Exterior Procedural City Skyline framing the left window & back diorama horizon */}
      {backdropMode === 'city' && quality.cityMaxBuildings > 0 && (
        <>
          <ProceduralCityBackdrop
            preset={cityPreset}
            seed={7041}
            maxBuildings={Math.round(quality.cityMaxBuildings * 0.65)}
            position={[-13.2, -2.0, -0.5]}
            rotation={[0, Math.PI / 2, 0]}
            spreadX={26}
            depthZ={9}
            baseScale={0.92}
            animatedLights={animate}
            nightMode={isNight}
          />
          <ProceduralCityBackdrop
            preset={cityPreset}
            seed={8089}
            maxBuildings={Math.round(quality.cityMaxBuildings * 0.55)}
            position={[0.5, -2.2, -13.5]}
            spreadX={28}
            depthZ={8}
            baseScale={0.88}
            animatedLights={animate}
            nightMode={isNight}
          />
        </>
      )}

      {/* Optional Ocean Wave Spectrum horizon */}
      {backdropMode === 'ocean' && quality.oceanMode !== 'off' && (
        <OceanWaveSurface
          mode={quality.oceanMode}
          segments={quality.oceanSegments}
          size={[44, 44]}
          position={[-2, -1.65, -2]}
          deepColor={isNight ? '#020c1b' : '#042a4a'}
          shallowColor={isNight ? '#0c4a6e' : '#0e7490'}
          skyColor={isNight ? '#38bdf8' : isSunset ? '#fb923c' : '#7dd3fc'}
          waveAmplitude={0.85}
          animated={animate}
        />
      )}

      {/* Window Sunlight / Moonlight God Rays angling through the left wall window (-5.12, 1.95, -0.35) */}
      {quality.godRaysEnabled && (
        <GodRayController
          color={rayColor}
          intensity={rayIntensity}
          position={[-4.55, 2.35, -0.35]}
          rotation={[0, 0, Math.PI * 0.34]}
          length={5.4}
          topRadius={0.62}
          bottomRadius={1.95}
          samples={Math.min(2, quality.godRaySamples)}
          animated={animate}
        />
      )}

      {/* Height-attenuated exterior horizon haze */}
      {quality.volumetricAtmosphereEnabled && (
        <VolumetricAtmosphere
          color={isNight ? '#0f172a' : isSunset ? '#7c2d12' : '#1e3a8a'}
          secondaryColor={backdropMode === 'ocean' ? '#38bdf8' : '#818cf8'}
          density={isNight ? 0.2 : 0.14}
          height={0.6}
          radius={14}
          position={[-6, -1.1, -6]}
          animated={animate}
        />
      )}

      {/* Subtle atmospheric dust motes complementing RoomWeatherEffects */}
      {quality.particleMultiplier > 0 && !isSleeping && (
        <AmbientParticleSystem
          style="calm_dust"
          color={isNight ? '#93c5fd' : '#fde68a'}
          secondaryColor="#e0f2fe"
          count={Math.round(32 * quality.particleMultiplier)}
          size={0.042}
          opacity={0.34}
          speed={0.22}
          spread={[8.5, 3.2, 7.2]}
          position={[0, 1.8, 0]}
          animated={animate}
        />
      )}

      {/* Scoped 3D Colour Grading + Optional SSR on Ultra */}
      <ScenePostProcessing
        quality={quality}
        exposure={isNight ? 0.96 : preset.grading.exposure}
        contrast={preset.grading.contrast}
        saturation={preset.grading.saturation}
        temperature={isSunset ? 0.12 : isNight ? -0.08 : preset.grading.temperature}
        tintHex={isSunset ? '#fb923c' : preset.grading.tintHex}
        tintStrength={isSunset ? 0.04 : preset.grading.tintStrength}
        allowSsr={preset.reflection.ssrEnabled}
        bloomEnabled={SCENE_POSTPROCESSING_CONFIGS.study_room.bloomEnabled}
        bloomStrength={SCENE_POSTPROCESSING_CONFIGS.study_room.bloomStrength}
        bloomRadius={SCENE_POSTPROCESSING_CONFIGS.study_room.bloomRadius}
        bloomThreshold={SCENE_POSTPROCESSING_CONFIGS.study_room.bloomThreshold}
        vignetteStrength={SCENE_POSTPROCESSING_CONFIGS.study_room.vignetteStrength}
      />
    </group>
  );
};
