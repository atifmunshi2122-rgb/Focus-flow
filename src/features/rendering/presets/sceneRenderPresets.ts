import { resolveLightingForQuality, type SceneLightingConfig } from '../lighting/lightingPresets.ts';
import {
  SCENE_POSTPROCESSING_CONFIGS,
  type FocusFlowSceneId,
  type ScenePostProcessingConfig,
} from '../postprocessing/postProcessingConfig.ts';
import {
  getQualityProfile,
  type VisualQualityId,
  type VisualQualityProfile,
} from '../quality/renderingQuality.ts';
import { resolveVolumetricConfig, type VolumetricRenderConfig } from '../volumetrics/volumetricConfig.ts';

export interface UnifiedSceneRenderPreset {
  sceneId: FocusFlowSceneId;
  quality: VisualQualityProfile;
  lighting: SceneLightingConfig;
  volumetrics: VolumetricRenderConfig;
  postprocessing: ScenePostProcessingConfig;
}

export function buildSceneRenderPreset(
  sceneId: FocusFlowSceneId,
  tier: VisualQualityId,
  reducedMotion = false
): UnifiedSceneRenderPreset {
  const effectiveTier: VisualQualityId = reducedMotion ? 'reduced_motion' : tier;
  return {
    sceneId,
    quality: getQualityProfile(effectiveTier),
    lighting: resolveLightingForQuality(effectiveTier),
    volumetrics: resolveVolumetricConfig(effectiveTier, reducedMotion),
    postprocessing: SCENE_POSTPROCESSING_CONFIGS[sceneId],
  };
}
