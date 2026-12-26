/**
 * FocusFlow 3D Visual Engine — Quality & Performance Profiles
 *
 * Pure presentation configuration shared across Hunter World (Passport),
 * Living World (My Home), and Study World (Study Room).
 */

export type VisualQualityId = 'ultra' | 'high' | 'balanced' | 'low' | 'reduced_motion';
export type VisualQualitySelection = 'auto' | VisualQualityId;

export interface VisualQualityProfile {
  id: VisualQualityId;
  label: string;
  dpr: [number, number];
  allowWebGLScene: boolean;
  shadowMapSize: 0 | 512 | 1024 | 2048;
  shadowRadius: number;
  useContactShadows: boolean;
  contactShadowResolution: 128 | 256 | 512;
  hdriResolution: 0 | 64 | 128 | 256;
  planarReflectionEnabled: boolean;
  planarReflectionResolution: 128 | 256 | 512;
  planarReflectionBlur: number;
  volumetricAtmosphereEnabled: boolean;
  particleMultiplier: number;
  particlesAnimated: boolean;
  colorGradingEnabled: boolean;
  postProcessingEnabled: boolean;
  ssrEnabled: boolean;
  cityMaxBuildings: number;
  oceanMode: 'off' | 'simple' | 'gerstner' | 'spectral';
  oceanSegments: 24 | 48 | 72 | 96;
  raymarchMode: 'off' | 'layered' | 'volume';
  raymarchSteps: 0 | 6 | 10 | 16;
  godRaysEnabled: boolean;
  godRaySamples: 0 | 1 | 2 | 3;
}

export const VISUAL_QUALITY_PROFILES: Record<VisualQualityId, VisualQualityProfile> = {
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    dpr: [1, 2],
    allowWebGLScene: true,
    shadowMapSize: 2048,
    shadowRadius: 4,
    useContactShadows: true,
    contactShadowResolution: 512,
    hdriResolution: 256,
    planarReflectionEnabled: true,
    planarReflectionResolution: 512,
    planarReflectionBlur: 240,
    volumetricAtmosphereEnabled: true,
    particleMultiplier: 1.0,
    particlesAnimated: true,
    colorGradingEnabled: true,
    postProcessingEnabled: true,
    ssrEnabled: true,
    cityMaxBuildings: 96,
    oceanMode: 'spectral',
    oceanSegments: 96,
    raymarchMode: 'volume',
    raymarchSteps: 16,
    godRaysEnabled: true,
    godRaySamples: 3,
  },
  high: {
    id: 'high',
    label: 'High',
    dpr: [1, 1.5],
    allowWebGLScene: true,
    shadowMapSize: 1024,
    shadowRadius: 3,
    useContactShadows: true,
    contactShadowResolution: 256,
    hdriResolution: 128,
    planarReflectionEnabled: true,
    planarReflectionResolution: 256,
    planarReflectionBlur: 180,
    volumetricAtmosphereEnabled: true,
    particleMultiplier: 0.72,
    particlesAnimated: true,
    colorGradingEnabled: true,
    postProcessingEnabled: true,
    ssrEnabled: false,
    cityMaxBuildings: 64,
    oceanMode: 'gerstner',
    oceanSegments: 72,
    raymarchMode: 'volume',
    raymarchSteps: 10,
    godRaysEnabled: true,
    godRaySamples: 2,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    dpr: [1, 1.25],
    allowWebGLScene: true,
    shadowMapSize: 512,
    shadowRadius: 2,
    useContactShadows: false,
    contactShadowResolution: 128,
    hdriResolution: 64,
    planarReflectionEnabled: false,
    planarReflectionResolution: 128,
    planarReflectionBlur: 100,
    volumetricAtmosphereEnabled: true,
    particleMultiplier: 0.45,
    particlesAnimated: true,
    colorGradingEnabled: false,
    postProcessingEnabled: false,
    ssrEnabled: false,
    cityMaxBuildings: 40,
    oceanMode: 'simple',
    oceanSegments: 48,
    raymarchMode: 'layered',
    raymarchSteps: 6,
    godRaysEnabled: true,
    godRaySamples: 1,
  },
  low: {
    id: 'low',
    label: 'Low',
    dpr: [1, 1],
    allowWebGLScene: false,
    shadowMapSize: 0,
    shadowRadius: 0,
    useContactShadows: false,
    contactShadowResolution: 128,
    hdriResolution: 0,
    planarReflectionEnabled: false,
    planarReflectionResolution: 128,
    planarReflectionBlur: 0,
    volumetricAtmosphereEnabled: false,
    particleMultiplier: 0.25,
    particlesAnimated: false,
    colorGradingEnabled: false,
    postProcessingEnabled: false,
    ssrEnabled: false,
    cityMaxBuildings: 20,
    oceanMode: 'off',
    oceanSegments: 24,
    raymarchMode: 'off',
    raymarchSteps: 0,
    godRaysEnabled: false,
    godRaySamples: 0,
  },
  reduced_motion: {
    id: 'reduced_motion',
    label: 'Reduced Motion',
    dpr: [1, 1.25],
    allowWebGLScene: true,
    shadowMapSize: 512,
    shadowRadius: 2,
    useContactShadows: true,
    contactShadowResolution: 256,
    hdriResolution: 64,
    planarReflectionEnabled: false,
    planarReflectionResolution: 128,
    planarReflectionBlur: 100,
    volumetricAtmosphereEnabled: false,
    particleMultiplier: 0.25,
    particlesAnimated: false,
    colorGradingEnabled: false,
    postProcessingEnabled: false,
    ssrEnabled: false,
    cityMaxBuildings: 36,
    oceanMode: 'simple',
    oceanSegments: 24,
    raymarchMode: 'layered',
    raymarchSteps: 0,
    godRaysEnabled: false,
    godRaySamples: 0,
  },
};

export function getQualityProfile(id: VisualQualityId): VisualQualityProfile {
  return VISUAL_QUALITY_PROFILES[id] ?? VISUAL_QUALITY_PROFILES.balanced;
}

const QUALITY_DOWNSHIFT_ORDER: VisualQualityId[] = ['ultra', 'high', 'balanced', 'low'];

export function stepDownQualityProfile(current: VisualQualityId): VisualQualityId {
  if (current === 'reduced_motion') return 'reduced_motion';
  const idx = QUALITY_DOWNSHIFT_ORDER.indexOf(current);
  if (idx < 0 || idx >= QUALITY_DOWNSHIFT_ORDER.length - 1) return 'low';
  return QUALITY_DOWNSHIFT_ORDER[idx + 1];
}
