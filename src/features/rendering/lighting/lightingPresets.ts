import {
  HDRI_ENVIRONMENT_PRESETS,
  resolveEnvironmentPreset,
  type EnvironmentPresetId,
  type HdriEnvironmentPreset,
} from '../../visual-effects/environmentPresets.ts';
import type { VisualQualityId } from '../../visual-effects/qualityProfiles.ts';

export {
  HDRI_ENVIRONMENT_PRESETS,
  resolveEnvironmentPreset,
  type EnvironmentPresetId,
  type HdriEnvironmentPreset,
};

export interface SceneLightingConfig {
  shadowMapSize: 512 | 1024 | 2048;
  contactShadowsEnabled: boolean;
  rimLightIntensity: number;
  keyLightIntensity: number;
  envIntensity: number;
}

export function resolveLightingForQuality(tier: VisualQualityId): SceneLightingConfig {
  switch (tier) {
    case 'ultra':
    case 'high':
      return {
        shadowMapSize: 2048,
        contactShadowsEnabled: true,
        rimLightIntensity: 1.35,
        keyLightIntensity: 1.6,
        envIntensity: 1.15,
      };
    case 'balanced':
      return {
        shadowMapSize: 1024,
        contactShadowsEnabled: true,
        rimLightIntensity: 1.0,
        keyLightIntensity: 1.3,
        envIntensity: 0.95,
      };
    default:
      return {
        shadowMapSize: 512,
        contactShadowsEnabled: false,
        rimLightIntensity: 0.65,
        keyLightIntensity: 1.05,
        envIntensity: 0.75,
      };
  }
}
