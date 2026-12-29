import type { VisualQualityId } from '../../visual-effects/qualityProfiles.ts';

export type VolumetricTechnique = 'raymarched_glsl' | 'fresnel_shaft_approximation' | 'none';

export interface VolumetricRenderConfig {
  /** True raymarched 3D density vapour (`RaymarchedVapour`) */
  raymarchedVapourEnabled: boolean;
  raymarchTechnique: VolumetricTechnique;
  /** Lightweight Fresnel-attenuated GLSL light shafts (`GodRayController` approximation) */
  lightShaftsEnabled: boolean;
  lightShaftTechnique: VolumetricTechnique;
  lightShaftSamples: number;
  particleCount: number;
}

export function resolveVolumetricConfig(
  tier: VisualQualityId,
  reducedMotion: boolean
): VolumetricRenderConfig {
  if (reducedMotion || tier === 'low' || tier === 'reduced_motion') {
    return {
      raymarchedVapourEnabled: false,
      raymarchTechnique: 'none',
      lightShaftsEnabled: false,
      lightShaftTechnique: 'none',
      lightShaftSamples: 0,
      particleCount: 16,
    };
  }
  if (tier === 'balanced') {
    return {
      raymarchedVapourEnabled: false,
      raymarchTechnique: 'none',
      lightShaftsEnabled: true,
      lightShaftTechnique: 'fresnel_shaft_approximation',
      lightShaftSamples: 1,
      particleCount: 36,
    };
  }
  return {
    raymarchedVapourEnabled: true,
    raymarchTechnique: 'raymarched_glsl',
    lightShaftsEnabled: true,
    lightShaftTechnique: 'fresnel_shaft_approximation',
    lightShaftSamples: 2,
    particleCount: 72,
  };
}
