import {
  PBR_MATERIAL_PRESETS,
  type MaterialPresetId,
  type PbrMaterialSpec,
} from '../../visual-effects/materialPresets.ts';

export { PBR_MATERIAL_PRESETS, type MaterialPresetId, type PbrMaterialSpec };

export type ExtendedMaterialPresetId =
  | MaterialPresetId
  | 'gold'
  | 'silver'
  | 'black_chrome'
  | 'carbon_fiber'
  | 'crystal'
  | 'leather'
  | 'fabric'
  | 'marble'
  | 'emissive_energy';

export interface ExtendedPbrMaterialSpec extends Omit<PbrMaterialSpec, 'id'> {
  id: ExtendedMaterialPresetId;
  sheen?: number;
  sheenRoughness?: number;
  sheenColor?: string;
  iridescence?: number;
  iridescenceIOR?: number;
  anisotropy?: number;
}

export const EXTENDED_PBR_MATERIALS: Record<ExtendedMaterialPresetId, ExtendedPbrMaterialSpec> = {
  ...PBR_MATERIAL_PRESETS,
  gold: {
    id: 'gold',
    label: '24K Gold',
    color: '#f5c451',
    metalness: 0.98,
    roughness: 0.16,
    clearcoat: 0.25,
    clearcoatRoughness: 0.12,
    transmission: 0,
    ior: 1.5,
    thickness: 0,
    envMapIntensity: 1.55,
    emissiveIntensity: 0,
    opacity: 1,
    anisotropy: 0.2,
  },
  silver: {
    id: 'silver',
    label: 'Sterling Silver',
    color: '#e2e8f0',
    metalness: 0.97,
    roughness: 0.12,
    clearcoat: 0.3,
    clearcoatRoughness: 0.08,
    transmission: 0,
    ior: 1.5,
    thickness: 0,
    envMapIntensity: 1.5,
    emissiveIntensity: 0,
    opacity: 1,
  },
  black_chrome: {
    id: 'black_chrome',
    label: 'Black Chrome',
    color: '#181c26',
    metalness: 0.95,
    roughness: 0.14,
    clearcoat: 0.6,
    clearcoatRoughness: 0.08,
    transmission: 0,
    ior: 1.55,
    thickness: 0,
    envMapIntensity: 1.45,
    emissiveIntensity: 0,
    opacity: 1,
  },
  carbon_fiber: {
    id: 'carbon_fiber',
    label: 'Carbon Fiber',
    color: '#14171f',
    metalness: 0.38,
    roughness: 0.34,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
    transmission: 0,
    ior: 1.52,
    thickness: 0,
    envMapIntensity: 1.2,
    emissiveIntensity: 0,
    opacity: 1,
    anisotropy: 0.55,
  },
  crystal: {
    id: 'crystal',
    label: 'Optical Crystal',
    color: '#e0f2fe',
    metalness: 0.04,
    roughness: 0.04,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    transmission: 0.88,
    ior: 1.72,
    thickness: 0.65,
    envMapIntensity: 1.7,
    emissiveIntensity: 0,
    transparent: true,
    opacity: 0.92,
    iridescence: 0.35,
    iridescenceIOR: 1.35,
  },
  leather: {
    id: 'leather',
    label: 'Matte Leather',
    color: '#2b211b',
    metalness: 0.04,
    roughness: 0.72,
    clearcoat: 0.08,
    clearcoatRoughness: 0.6,
    transmission: 0,
    ior: 1.46,
    thickness: 0,
    envMapIntensity: 0.65,
    emissiveIntensity: 0,
    opacity: 1,
    sheen: 0.35,
    sheenRoughness: 0.65,
    sheenColor: '#4a3a30',
  },
  fabric: {
    id: 'fabric',
    label: 'Woven Fabric',
    color: '#334155',
    metalness: 0,
    roughness: 0.88,
    clearcoat: 0,
    clearcoatRoughness: 0,
    transmission: 0,
    ior: 1.42,
    thickness: 0,
    envMapIntensity: 0.5,
    emissiveIntensity: 0,
    opacity: 1,
    sheen: 0.75,
    sheenRoughness: 0.7,
    sheenColor: '#94a3b8',
  },
  marble: {
    id: 'marble',
    label: 'Polished Marble',
    color: '#e5e7eb',
    metalness: 0.05,
    roughness: 0.18,
    clearcoat: 0.82,
    clearcoatRoughness: 0.12,
    transmission: 0.08,
    ior: 1.54,
    thickness: 0.2,
    envMapIntensity: 1.25,
    emissiveIntensity: 0,
    opacity: 1,
  },
  emissive_energy: {
    id: 'emissive_energy',
    label: 'Emissive Energy',
    color: '#1e1b4b',
    metalness: 0.25,
    roughness: 0.2,
    clearcoat: 0.6,
    clearcoatRoughness: 0.15,
    transmission: 0.18,
    ior: 1.5,
    thickness: 0.25,
    envMapIntensity: 1.1,
    emissive: '#38bdf8',
    emissiveIntensity: 1.35,
    opacity: 1,
  },
};

export function resolveExtendedMaterialSpec(
  id: ExtendedMaterialPresetId,
  overrides?: Partial<ExtendedPbrMaterialSpec>
): ExtendedPbrMaterialSpec {
  const base = EXTENDED_PBR_MATERIALS[id] ?? EXTENDED_PBR_MATERIALS.polished_metal;
  return overrides ? { ...base, ...overrides } : base;
}
