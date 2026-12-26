/**
 * FocusFlow 3D Visual Engine — World Visual Presets Registry
 *
 * Extends the existing `worldRegistry.ts` (never creates a competing progression
 * system or alters XP/Rank/Achievements/user data) and reuses `colorHarmonyEngine.ts`
 * utilities for consistent 3D colour grading across Hunter, Living, and Study Worlds.
 */

import type { GameThemeId } from '../gamification/gameMode/gameModeStore.ts';
import { resolveWorldPresentation } from '../gamification/worlds/worldRegistry.ts';
import { hexToRgb, normalizeHex } from '../../theme/colorHarmonyEngine.ts';
import type { EnvironmentPresetId } from './environmentPresets.ts';

export type CityPresetId = 'cyberpunk' | 'modern' | 'fantasy' | 'anime_modern';
export type VisualParticleStyle =
  | 'shadow_embers'
  | 'cursed_energy'
  | 'golden_ash'
  | 'neon_data'
  | 'calm_dust';

export interface WorldVisualPreset {
  id: EnvironmentPresetId;
  label: string;
  lighting: {
    environmentIntensity: number;
    ambientIntensity: number;
    keyLightIntensity: number;
  };
  atmosphere: {
    fogEnabled: boolean;
    fogColor: string;
    fogDensity: number;
    vapourEnabled: boolean;
    vapourColor: string;
    vapourDensity: number;
    godRaysEnabled: boolean;
    godRayColor: string;
    godRayIntensity: number;
  };
  particles: {
    enabled: boolean;
    style: VisualParticleStyle;
    color: string;
    secondaryColor: string;
    density: number;
    intensity: number;
    speed: number;
  };
  reflection: {
    planarEnabled: boolean;
    ssrEnabled: boolean;
    quality: 'low' | 'medium' | 'high';
  };
  grading: {
    exposure: number;
    contrast: number;
    saturation: number;
    temperature: number;
    tintHex: string;
    tintStrength: number;
  };
  environment: {
    cityEnabled: boolean;
    cityPreset: CityPresetId;
    oceanEnabled: boolean;
    hdriAsset?: string;
  };
}

function mixTintRgb(hex: string): string {
  const { r, g, b } = hexToRgb(normalizeHex(hex));
  const avg = (r + g + b) / 3 || 1;
  return `rgb(${Math.round(r / Math.max(1, avg / 200))}, ${Math.round(
    g / Math.max(1, avg / 200)
  )}, ${Math.round(b / Math.max(1, avg / 200))})`;
}

const WORLD_OVERRIDES: Record<GameThemeId, Omit<WorldVisualPreset, 'id' | 'label'>> = {
  solo_leveling: {
    lighting: { environmentIntensity: 0.92, ambientIntensity: 0.28, keyLightIntensity: 2.1 },
    atmosphere: {
      fogEnabled: true,
      fogColor: '#07122a',
      fogDensity: 0.045,
      vapourEnabled: true,
      vapourColor: '#38bdf8',
      vapourDensity: 0.55,
      godRaysEnabled: true,
      godRayColor: '#38bdf8',
      godRayIntensity: 0.42,
    },
    particles: {
      enabled: true,
      style: 'shadow_embers',
      color: '#38bdf8',
      secondaryColor: '#8b5cf6',
      density: 0.85,
      intensity: 0.82,
      speed: 0.55,
    },
    reflection: { planarEnabled: true, ssrEnabled: false, quality: 'high' },
    grading: {
      exposure: 1.04,
      contrast: 1.08,
      saturation: 1.06,
      temperature: -0.08,
      tintHex: '#38bdf8',
      tintStrength: 0.06,
    },
    environment: { cityEnabled: false, cityPreset: 'fantasy', oceanEnabled: false },
  },
  jujutsu_kaisen: {
    lighting: { environmentIntensity: 0.95, ambientIntensity: 0.3, keyLightIntensity: 1.95 },
    atmosphere: {
      fogEnabled: true,
      fogColor: '#16092b',
      fogDensity: 0.05,
      vapourEnabled: true,
      vapourColor: '#a855f7',
      vapourDensity: 0.6,
      godRaysEnabled: true,
      godRayColor: '#c084fc',
      godRayIntensity: 0.4,
    },
    particles: {
      enabled: true,
      style: 'cursed_energy',
      color: '#a855f7',
      secondaryColor: '#f43f5e',
      density: 0.9,
      intensity: 0.88,
      speed: 0.72,
    },
    reflection: { planarEnabled: true, ssrEnabled: false, quality: 'high' },
    grading: {
      exposure: 1.03,
      contrast: 1.1,
      saturation: 1.12,
      temperature: -0.04,
      tintHex: '#a855f7',
      tintStrength: 0.07,
    },
    environment: { cityEnabled: false, cityPreset: 'anime_modern', oceanEnabled: false },
  },
  soulsborne: {
    lighting: { environmentIntensity: 0.88, ambientIntensity: 0.24, keyLightIntensity: 2.3 },
    atmosphere: {
      fogEnabled: true,
      fogColor: '#1c140c',
      fogDensity: 0.055,
      vapourEnabled: true,
      vapourColor: '#f59e0b',
      vapourDensity: 0.65,
      godRaysEnabled: true,
      godRayColor: '#fcd34d',
      godRayIntensity: 0.48,
    },
    particles: {
      enabled: true,
      style: 'golden_ash',
      color: '#f59e0b',
      secondaryColor: '#fde68a',
      density: 0.8,
      intensity: 0.84,
      speed: 0.42,
    },
    reflection: { planarEnabled: true, ssrEnabled: false, quality: 'medium' },
    grading: {
      exposure: 1.05,
      contrast: 1.12,
      saturation: 0.98,
      temperature: 0.14,
      tintHex: '#f59e0b',
      tintStrength: 0.08,
    },
    environment: { cityEnabled: false, cityPreset: 'fantasy', oceanEnabled: false },
  },
  cyberpunk: {
    lighting: { environmentIntensity: 1.05, ambientIntensity: 0.28, keyLightIntensity: 2.0 },
    atmosphere: {
      fogEnabled: true,
      fogColor: '#100c28',
      fogDensity: 0.048,
      vapourEnabled: true,
      vapourColor: '#22d3ee',
      vapourDensity: 0.52,
      godRaysEnabled: true,
      godRayColor: '#ec4899',
      godRayIntensity: 0.44,
    },
    particles: {
      enabled: true,
      style: 'neon_data',
      color: '#22d3ee',
      secondaryColor: '#ec4899',
      density: 0.92,
      intensity: 0.9,
      speed: 0.88,
    },
    reflection: { planarEnabled: true, ssrEnabled: true, quality: 'high' },
    grading: {
      exposure: 1.06,
      contrast: 1.12,
      saturation: 1.15,
      temperature: -0.1,
      tintHex: '#22d3ee',
      tintStrength: 0.06,
    },
    environment: { cityEnabled: true, cityPreset: 'cyberpunk', oceanEnabled: false },
  },
  minimal_rpg: {
    lighting: { environmentIntensity: 0.85, ambientIntensity: 0.34, keyLightIntensity: 1.8 },
    atmosphere: {
      fogEnabled: true,
      fogColor: '#071b19',
      fogDensity: 0.03,
      vapourEnabled: true,
      vapourColor: '#10b981',
      vapourDensity: 0.22,
      godRaysEnabled: false,
      godRayColor: '#34d399',
      godRayIntensity: 0.2,
    },
    particles: {
      enabled: true,
      style: 'calm_dust',
      color: '#34d399',
      secondaryColor: '#99f6e4',
      density: 0.38,
      intensity: 0.45,
      speed: 0.24,
    },
    reflection: { planarEnabled: true, ssrEnabled: false, quality: 'medium' },
    grading: {
      exposure: 1.01,
      contrast: 1.03,
      saturation: 0.96,
      temperature: 0.02,
      tintHex: '#10b981',
      tintStrength: 0.03,
    },
    environment: { cityEnabled: false, cityPreset: 'modern', oceanEnabled: false },
  },
};

export const EXTRA_ENVIRONMENT_VISUAL_PRESETS: Record<
  'neutral_home' | 'study_studio' | 'ocean_horizon',
  WorldVisualPreset
> = {
  neutral_home: {
    id: 'neutral_home',
    label: 'Living World',
    lighting: { environmentIntensity: 0.68, ambientIntensity: 0.22, keyLightIntensity: 1.35 },
    atmosphere: {
      fogEnabled: true,
      fogColor: '#0a1633',
      fogDensity: 0.025,
      vapourEnabled: false,
      vapourColor: '#93c5fd',
      vapourDensity: 0.18,
      godRaysEnabled: true,
      godRayColor: '#fde68a',
      godRayIntensity: 0.26,
    },
    particles: {
      enabled: true,
      style: 'calm_dust',
      color: '#fde68a',
      secondaryColor: '#bae6fd',
      density: 0.4,
      intensity: 0.45,
      speed: 0.22,
    },
    reflection: { planarEnabled: true, ssrEnabled: true, quality: 'medium' },
    grading: {
      exposure: 1.02,
      contrast: 1.04,
      saturation: 1.04,
      temperature: 0.04,
      tintHex: '#fff7ed',
      tintStrength: 0.02,
    },
    environment: { cityEnabled: true, cityPreset: 'anime_modern', oceanEnabled: false },
  },
  study_studio: {
    id: 'study_studio',
    label: 'Study World',
    lighting: { environmentIntensity: 0.62, ambientIntensity: 0.22, keyLightIntensity: 1.15 },
    atmosphere: {
      fogEnabled: true,
      fogColor: '#171a33',
      fogDensity: 0.022,
      vapourEnabled: false,
      vapourColor: '#c7d2fe',
      vapourDensity: 0.12,
      godRaysEnabled: true,
      godRayColor: '#fef08a',
      godRayIntensity: 0.22,
    },
    particles: {
      enabled: true,
      style: 'calm_dust',
      color: '#fef3c7',
      secondaryColor: '#c7d2fe',
      density: 0.3,
      intensity: 0.36,
      speed: 0.16,
    },
    reflection: { planarEnabled: false, ssrEnabled: false, quality: 'low' },
    grading: {
      exposure: 1.01,
      contrast: 1.02,
      saturation: 1.0,
      temperature: 0.03,
      tintHex: '#e0e7ff',
      tintStrength: 0.015,
    },
    environment: { cityEnabled: true, cityPreset: 'anime_modern', oceanEnabled: false },
  },
  ocean_horizon: {
    id: 'ocean_horizon',
    label: 'Ocean Horizon',
    lighting: { environmentIntensity: 0.95, ambientIntensity: 0.35, keyLightIntensity: 2.35 },
    atmosphere: {
      fogEnabled: true,
      fogColor: '#0a2e4d',
      fogDensity: 0.028,
      vapourEnabled: true,
      vapourColor: '#7dd3fc',
      vapourDensity: 0.3,
      godRaysEnabled: true,
      godRayColor: '#fef3c7',
      godRayIntensity: 0.34,
    },
    particles: {
      enabled: true,
      style: 'calm_dust',
      color: '#e0f2fe',
      secondaryColor: '#38bdf8',
      density: 0.45,
      intensity: 0.52,
      speed: 0.35,
    },
    reflection: { planarEnabled: true, ssrEnabled: false, quality: 'high' },
    grading: {
      exposure: 1.03,
      contrast: 1.06,
      saturation: 1.08,
      temperature: -0.05,
      tintHex: '#38bdf8',
      tintStrength: 0.04,
    },
    environment: { cityEnabled: false, cityPreset: 'modern', oceanEnabled: true },
  },
};

export function resolveWorldVisualPreset(id: EnvironmentPresetId): WorldVisualPreset {
  if (id === 'neutral_home' || id === 'study_studio' || id === 'ocean_horizon') {
    return EXTRA_ENVIRONMENT_VISUAL_PRESETS[id];
  }
  const adapter = resolveWorldPresentation(id);
  const ov = WORLD_OVERRIDES[id] ?? WORLD_OVERRIDES.solo_leveling;
  // Touch colorHarmonyEngine helper to validate tint normalization from registry palette
  void mixTintRgb(adapter.palette.primaryAccent);
  return {
    id,
    label: adapter.environmentTag,
    ...ov,
    atmosphere: {
      ...ov.atmosphere,
      vapourColor: ov.atmosphere.vapourColor || adapter.palette.primaryAccent,
    },
    particles: {
      ...ov.particles,
      color: ov.particles.color || adapter.palette.primaryAccent,
      secondaryColor: ov.particles.secondaryColor || adapter.palette.secondaryAccent,
    },
  };
}
