export type FocusFlowSceneId =
  | 'hunter_portal'
  | 'achievement_passport'
  | 'avatar_showcase'
  | 'study_room'
  | 'reward_cinematics';

export interface ScenePostProcessingConfig {
  sceneId: FocusFlowSceneId;
  bloomEnabled: boolean;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  vignetteStrength: number;
  chromaticAberration: number;
  filmGrain: number;
  allowSsr: boolean;
}

export const SCENE_POSTPROCESSING_CONFIGS: Record<FocusFlowSceneId, ScenePostProcessingConfig> = {
  hunter_portal: {
    sceneId: 'hunter_portal',
    bloomEnabled: true,
    bloomStrength: 0.42,
    bloomRadius: 0.55,
    bloomThreshold: 0.82,
    vignetteStrength: 0.22,
    chromaticAberration: 0.0012,
    filmGrain: 0.015,
    allowSsr: false,
  },
  achievement_passport: {
    sceneId: 'achievement_passport',
    bloomEnabled: true,
    bloomStrength: 0.28,
    bloomRadius: 0.45,
    bloomThreshold: 0.86,
    vignetteStrength: 0.16,
    chromaticAberration: 0,
    filmGrain: 0,
    allowSsr: true,
  },
  avatar_showcase: {
    sceneId: 'avatar_showcase',
    bloomEnabled: true,
    bloomStrength: 0.22,
    bloomRadius: 0.4,
    bloomThreshold: 0.88,
    vignetteStrength: 0.14,
    chromaticAberration: 0,
    filmGrain: 0,
    allowSsr: false,
  },
  study_room: {
    sceneId: 'study_room',
    bloomEnabled: true,
    bloomStrength: 0.2,
    bloomRadius: 0.5,
    bloomThreshold: 0.88,
    vignetteStrength: 0.12,
    chromaticAberration: 0,
    filmGrain: 0.01,
    allowSsr: false,
  },
  reward_cinematics: {
    sceneId: 'reward_cinematics',
    bloomEnabled: true,
    bloomStrength: 0.52,
    bloomRadius: 0.6,
    bloomThreshold: 0.78,
    vignetteStrength: 0.25,
    chromaticAberration: 0.0015,
    filmGrain: 0.02,
    allowSsr: false,
  },
};
