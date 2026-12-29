import React, { useMemo } from 'react';
import type { RoomCustomization } from '../../../features/study-room/customization-types.ts';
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
import { ProceduralCityBackdrop } from '../../scene-effects/ProceduralCityBackdrop.tsx';
import { GodRayController } from '../../scene-effects/GodRayController.tsx';
import { VolumetricAtmosphere } from '../../scene-effects/VolumetricAtmosphere.tsx';
import { AmbientParticleSystem } from '../../scene-effects/AmbientParticleSystem.tsx';
import { ScenePostProcessing } from '../../scene-effects/ScenePostProcessing.tsx';
import { SCENE_POSTPROCESSING_CONFIGS } from '../../../features/rendering/postprocessing/postProcessingConfig.ts';

export interface StudyWorldEnvironmentProps {
  customization: RoomCustomization;
  qualitySelection?: VisualQualitySelection;
  reducedMotion?: boolean;
}

/**
 * Study World 3D environment enhancer mounted inside SquadWebGLRoom's EXISTING `<Canvas>`.
 * Designed for calm, prolonged focus sessions — zero distracting flashes or heavy effects.
 * Reuses RoomLightingController's single shadow-casting light (`mountLights={false}`).
 */
export const StudyWorldEnvironment: React.FC<StudyWorldEnvironmentProps> = ({
  customization,
  qualitySelection = 'auto',
  reducedMotion = false,
}) => {
  const caps = useMemo(() => probeVisualCapabilities(), []);
  const quality = useMemo(
    () => resolveVisualQualityProfile(caps, qualitySelection, reducedMotion),
    [caps, qualitySelection, reducedMotion]
  );

  const preset = useMemo(() => resolveWorldVisualPreset('study_studio'), []);
  const isNight =
    customization.lighting === 'night' ||
    customization.theme === 'midnight' ||
    customization.theme === 'neon';
  const isSunset = customization.lighting === 'sunset';
  const animate = quality.particlesAnimated;

  const cityPreset: CityPresetId =
    customization.theme === 'neon'
      ? 'cyberpunk'
      : customization.theme === 'academia'
        ? 'fantasy'
        : customization.theme === 'minimal'
          ? 'modern'
          : 'anime_modern';

  const rayColor = isNight ? '#818cf8' : isSunset ? '#fdba74' : '#fef3c7';
  const rayIntensity = isNight ? 0.1 : isSunset ? 0.22 : 0.18;

  return (
    <group name="study_world_environment">
      {/* Local procedural Studio HDRI (zero extra shadow light) */}
      <HDRILightingRig
        presetId="study_studio"
        quality={quality}
        mountLights={false}
        intensityMultiplier={isNight ? 0.65 : 1.0}
      />

      {/* Calm Distant Skyline framing the cutaway Study Room horizon */}
      {quality.cityMaxBuildings > 0 && (
        <ProceduralCityBackdrop
          preset={cityPreset}
          seed={5521}
          maxBuildings={Math.round(quality.cityMaxBuildings * 0.6)}
          position={[0, -0.5, -10.8]}
          spreadX={26}
          depthZ={8}
          baseScale={0.95}
          animatedLights={false}
          nightMode={isNight}
        />
      )}

      {/* Gentle Morning / Sunset Sunlight Shafts near the back window */}
      {quality.godRaysEnabled && customization.ambientEffects && (
        <GodRayController
          color={rayColor}
          intensity={rayIntensity}
          position={[0, 3.1, -3.55]}
          rotation={[-0.55, 0, 0]}
          length={5.4}
          topRadius={0.85}
          bottomRadius={2.4}
          samples={Math.min(2, quality.godRaySamples)}
          animated={animate}
        />
      )}

      {/* Lightweight Horizon Atmospheric Depth */}
      {quality.volumetricAtmosphereEnabled && (
        <VolumetricAtmosphere
          color={isNight ? '#1e1b4b' : isSunset ? '#431407' : '#1e3a8a'}
          secondaryColor="#94a3b8"
          density={0.12}
          height={0.5}
          radius={11}
          position={[0, 0.2, -9.5]}
          animated={animate}
        />
      )}

      {/* Calm slow-drifting study dust motes */}
      {customization.ambientEffects && quality.particleMultiplier > 0 && (
        <AmbientParticleSystem
          style="calm_dust"
          color={isNight ? '#c7d2fe' : '#fef3c7'}
          secondaryColor="#e0e7ff"
          count={Math.round(24 * quality.particleMultiplier)}
          size={0.036}
          opacity={0.28}
          speed={0.14}
          spread={[10, 3.2, 6.5]}
          position={[0, 1.9, 0]}
          animated={animate}
        />
      )}

      {/* Calm Scoped 3D Colour Grading */}
      <ScenePostProcessing
        quality={quality}
        exposure={preset.grading.exposure}
        contrast={preset.grading.contrast}
        saturation={preset.grading.saturation}
        temperature={isSunset ? 0.09 : isNight ? -0.05 : preset.grading.temperature}
        tintHex={preset.grading.tintHex}
        tintStrength={preset.grading.tintStrength}
        allowSsr={false}
        bloomEnabled={SCENE_POSTPROCESSING_CONFIGS.study_room.bloomEnabled}
        bloomStrength={SCENE_POSTPROCESSING_CONFIGS.study_room.bloomStrength}
        bloomRadius={SCENE_POSTPROCESSING_CONFIGS.study_room.bloomRadius}
        bloomThreshold={SCENE_POSTPROCESSING_CONFIGS.study_room.bloomThreshold}
        vignetteStrength={SCENE_POSTPROCESSING_CONFIGS.study_room.vignetteStrength}
      />
    </group>
  );
};
