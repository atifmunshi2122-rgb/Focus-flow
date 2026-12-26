/**
 * FocusFlow 3D Visual Engine — Shared PBR Material Presets
 *
 * Reusable physically based material configurations across Passport (Hunter World),
 * My Home (Living World), and Study Room (Study World).
 * Pure data — zero React or Three.js runtime allocations.
 */

import type { GameThemeId } from '../gamification/gameMode/gameModeStore.ts';
import { resolveWorldPresentation } from '../gamification/worlds/worldRegistry.ts';

export type MaterialPresetId =
  | 'polished_metal'
  | 'brushed_titanium'
  | 'obsidian'
  | 'dark_stone'
  | 'premium_glass'
  | 'ceramic'
  | 'fantasy_relic'
  | 'holographic_surface';

export interface PbrMaterialSpec {
  id: MaterialPresetId;
  label: string;
  color: string;
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  transmission: number;
  ior: number;
  thickness: number;
  envMapIntensity: number;
  emissive?: string;
  emissiveIntensity: number;
  transparent?: boolean;
  opacity: number;
}

export const PBR_MATERIAL_PRESETS: Record<MaterialPresetId, PbrMaterialSpec> = {
  polished_metal: {
    id: 'polished_metal',
    label: 'Polished Metal',
    color: '#cbd5e1',
    metalness: 0.96,
    roughness: 0.14,
    clearcoat: 0.35,
    clearcoatRoughness: 0.1,
    transmission: 0,
    ior: 1.5,
    thickness: 0,
    envMapIntensity: 1.45,
    emissiveIntensity: 0,
    opacity: 1,
  },
  brushed_titanium: {
    id: 'brushed_titanium',
    label: 'Brushed Titanium',
    color: '#64748b',
    metalness: 0.88,
    roughness: 0.36,
    clearcoat: 0.2,
    clearcoatRoughness: 0.35,
    transmission: 0,
    ior: 1.5,
    thickness: 0,
    envMapIntensity: 1.15,
    emissiveIntensity: 0,
    opacity: 1,
  },
  obsidian: {
    id: 'obsidian',
    label: 'Obsidian',
    color: '#0f1422',
    metalness: 0.32,
    roughness: 0.16,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
    transmission: 0,
    ior: 1.52,
    thickness: 0,
    envMapIntensity: 1.35,
    emissiveIntensity: 0,
    opacity: 1,
  },
  dark_stone: {
    id: 'dark_stone',
    label: 'Dark Stone',
    color: '#202430',
    metalness: 0.08,
    roughness: 0.84,
    clearcoat: 0,
    clearcoatRoughness: 0,
    transmission: 0,
    ior: 1.48,
    thickness: 0,
    envMapIntensity: 0.65,
    emissiveIntensity: 0,
    opacity: 1,
  },
  premium_glass: {
    id: 'premium_glass',
    label: 'Premium Glass',
    color: '#e0f2fe',
    metalness: 0.05,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transmission: 0.78,
    ior: 1.52,
    thickness: 0.35,
    envMapIntensity: 1.5,
    emissiveIntensity: 0,
    transparent: true,
    opacity: 0.55,
  },
  ceramic: {
    id: 'ceramic',
    label: 'Ceramic',
    color: '#f1f5f9',
    metalness: 0.02,
    roughness: 0.24,
    clearcoat: 0.7,
    clearcoatRoughness: 0.18,
    transmission: 0,
    ior: 1.5,
    thickness: 0,
    envMapIntensity: 0.9,
    emissiveIntensity: 0,
    opacity: 1,
  },
  fantasy_relic: {
    id: 'fantasy_relic',
    label: 'Fantasy Relic',
    color: '#f59e0b',
    metalness: 0.9,
    roughness: 0.22,
    clearcoat: 0.65,
    clearcoatRoughness: 0.14,
    transmission: 0,
    ior: 1.6,
    thickness: 0,
    envMapIntensity: 1.65,
    emissive: '#f59e0b',
    emissiveIntensity: 0.28,
    opacity: 1,
  },
  holographic_surface: {
    id: 'holographic_surface',
    label: 'Holographic Surface',
    color: '#38bdf8',
    metalness: 0.45,
    roughness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    transmission: 0.28,
    ior: 1.75,
    thickness: 0.2,
    envMapIntensity: 1.7,
    emissive: '#38bdf8',
    emissiveIntensity: 0.55,
    transparent: true,
    opacity: 0.86,
  },
};

/**
 * Returns a world-tinted PBR preset without mutating the base registry.
 */
export function resolveWorldMaterialPreset(
  presetId: MaterialPresetId,
  worldId?: GameThemeId
): PbrMaterialSpec {
  const base = PBR_MATERIAL_PRESETS[presetId];
  if (!worldId) return { ...base };
  const world = resolveWorldPresentation(worldId);

  if (presetId === 'holographic_surface') {
    return {
      ...base,
      color: world.palette.primaryAccent,
      emissive: world.palette.primaryAccent,
      emissiveIntensity: worldId === 'minimal_rpg' ? 0.35 : 0.62,
    };
  }
  if (presetId === 'fantasy_relic') {
    return {
      ...base,
      color: world.palette.goldAccent,
      emissive: worldId === 'soulsborne' ? world.palette.goldAccent : world.palette.secondaryAccent,
      emissiveIntensity: worldId === 'soulsborne' ? 0.42 : 0.26,
    };
  }
  if (presetId === 'obsidian') {
    return {
      ...base,
      color: world.palette.voidBg,
    };
  }
  return { ...base };
}
