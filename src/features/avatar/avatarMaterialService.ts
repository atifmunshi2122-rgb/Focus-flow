/**
 * FocusFlow Ultra Avatar Material Engine
 *
 * Upgrades cloned GLB materials per user instance using Three.js 0.187.0
 * MeshPhysicalMaterial (with MeshStandardMaterial fallback on low quality):
 * - Skin: physically-based subsurface scattering approximation (sheen + warm tint, metalness = 0, protected color)
 * - Eyes: corneal clearcoat + IOR 1.38 + subtle natural iris depth + separately selectable fantasy eye styles
 * - Hair: directional anisotropic highlights (anisotropy + sheen + clearcoat, never metalness-faked)
 * - Cloth: fabric-specific roughness, sheen, and clearcoat profiles (cotton/silk/techwear/leather/royal)
 *
 * Never mutates globally cached GLB materials; always disposes prior cloned materials.
 */

import * as THREE from 'three';
import type {
  EyeCosmeticStyle,
  FabricMaterialPreset,
  HairMaterialFinish,
  SkinSubsurfacePreset,
  UserAvatarCustomization,
} from './avatar-catalog.ts';
import type { VisualQualityId } from '../visual-effects/qualityProfiles.ts';

export type AvatarMaterialProfileId =
  | 'studio_anime_boy'
  | 'studio_anime_girl'
  | 'classic_male_unnamed'
  | 'classic_female_unnamed'
  | 'legacy_rigged';

type MaterialRole =
  | 'skin'
  | 'blush'
  | 'eye_sclera'
  | 'eye_iris'
  | 'eye_iris_inner'
  | 'eye_pupil'
  | 'eye_catchlight'
  | 'eye_lash'
  | 'hair_main'
  | 'hair_accent'
  | 'outfit_primary'
  | 'outfit_secondary'
  | 'pants'
  | 'shoes'
  | 'unknown';

interface ModelMaterialMapping {
  byName: Record<string, MaterialRole>;
  /** Exact unique-material encounter-order map for unnamed classic GLBs */
  unnamedOrder?: readonly MaterialRole[];
}

const STUDIO_ANIME_BOY_NAMES: Record<string, MaterialRole> = {
  Skin: 'skin',
  skin: 'skin',
  CheekBlush: 'blush',
  blush: 'blush',
  lips: 'blush',
  mouth: 'blush',
  EyeSclera: 'eye_sclera',
  EyeWhite: 'eye_sclera',
  eye_white: 'eye_sclera',
  EyeIris: 'eye_iris',
  EyeIrisInner: 'eye_iris_inner',
  EyePupil: 'eye_pupil',
  Pupil: 'eye_pupil',
  EyeCatchlight: 'eye_catchlight',
  EyeLash: 'eye_lash',
  HairMain: 'hair_main',
  HairAccent: 'hair_accent',
  HairHighlight: 'hair_accent',
  OutfitPrimary: 'outfit_primary',
  OutfitSecondary: 'outfit_secondary',
  Pants: 'pants',
  Shoes: 'shoes',
};

const MODEL_MATERIAL_MAPPINGS: Record<AvatarMaterialProfileId, ModelMaterialMapping> = {
  studio_anime_boy: {
    byName: STUDIO_ANIME_BOY_NAMES,
  },
  studio_anime_girl: {
    byName: STUDIO_ANIME_BOY_NAMES,
  },
  classic_male_unnamed: {
    byName: STUDIO_ANIME_BOY_NAMES,
    // Verified against public/models/atif-anime.glb material table [0..12]
    unnamedOrder: [
      'skin',
      'eye_lash',
      'eye_sclera',
      'eye_iris',
      'eye_pupil',
      'eye_catchlight',
      'hair_main',
      'blush',
      'hair_accent',
      'outfit_primary',
      'outfit_secondary',
      'pants',
      'shoes',
    ],
  },
  classic_female_unnamed: {
    byName: STUDIO_ANIME_BOY_NAMES,
    // Verified against public/models/puja-anime.glb material table [0..12]
    unnamedOrder: [
      'skin',
      'eye_lash',
      'eye_sclera',
      'eye_iris',
      'eye_pupil',
      'eye_catchlight',
      'hair_main',
      'blush',
      'hair_accent',
      'outfit_secondary',
      'outfit_primary',
      'outfit_secondary',
      'shoes',
    ],
  },
  legacy_rigged: {
    byName: STUDIO_ANIME_BOY_NAMES,
  },
};

export function inferMaterialProfile(avatarIdOrUrl?: string): AvatarMaterialProfileId {
  const key = (avatarIdOrUrl || '').toLowerCase();
  if (key.includes('anime-boy-01') || key.includes('anime-boy-02')) {
    return 'studio_anime_boy';
  }
  if (key.includes('anime-girl-01') || key.includes('anime-girl-02')) {
    return 'studio_anime_girl';
  }
  if (key.includes('atif-anime')) {
    return 'classic_male_unnamed';
  }
  if (key.includes('puja-anime')) {
    return 'classic_female_unnamed';
  }
  return 'legacy_rigged';
}

function getHairPbrPreset(
  preset?: HairMaterialFinish,
  highlightIntensity = 0.7
): {
  roughness: number;
  anisotropy: number;
  sheen: number;
  sheenRoughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  envMapIntensity: number;
} {
  const hi = Math.max(0, Math.min(1, highlightIntensity));
  if (preset === 'glossy') {
    return {
      roughness: 0.25,
      anisotropy: 0.55 + hi * 0.35,
      sheen: 0.35 + hi * 0.25,
      sheenRoughness: 0.28,
      clearcoat: 0.3 + hi * 0.3,
      clearcoatRoughness: 0.16,
      envMapIntensity: 1.25,
    };
  }
  if (preset === 'matte') {
    return {
      roughness: 0.78,
      anisotropy: 0.12 + hi * 0.12,
      sheen: 0.14 + hi * 0.1,
      sheenRoughness: 0.8,
      clearcoat: 0,
      clearcoatRoughness: 0.6,
      envMapIntensity: 0.72,
    };
  }
  // 'silky' default — directional anime strand sheen without metalness
  return {
    roughness: 0.38,
    anisotropy: 0.45 + hi * 0.3,
    sheen: 0.32 + hi * 0.22,
    sheenRoughness: 0.42,
    clearcoat: 0.15 + hi * 0.18,
    clearcoatRoughness: 0.28,
    envMapIntensity: 1.08,
  };
}

function getSkinSssParams(preset: SkinSubsurfacePreset = 'natural'): {
  roughness: number;
  sheen: number;
  sheenRoughness: number;
  sheenColor: string;
  clearcoat: number;
  clearcoatRoughness: number;
  specularIntensity: number;
  envMapIntensity: number;
} {
  if (preset === 'off') {
    return {
      roughness: 0.62,
      sheen: 0,
      sheenRoughness: 0.8,
      sheenColor: '#f5cbb0',
      clearcoat: 0,
      clearcoatRoughness: 0.7,
      specularIntensity: 0.2,
      envMapIntensity: 0.78,
    };
  }
  if (preset === 'warm') {
    return {
      roughness: 0.54,
      sheen: 0.34,
      sheenRoughness: 0.68,
      sheenColor: '#fca58a',
      clearcoat: 0.05,
      clearcoatRoughness: 0.55,
      specularIntensity: 0.3,
      envMapIntensity: 0.86,
    };
  }
  if (preset === 'porcelain') {
    return {
      roughness: 0.5,
      sheen: 0.26,
      sheenRoughness: 0.64,
      sheenColor: '#fbcfe8',
      clearcoat: 0.07,
      clearcoatRoughness: 0.48,
      specularIntensity: 0.34,
      envMapIntensity: 0.9,
    };
  }
  // 'natural' default
  return {
    roughness: 0.56,
    sheen: 0.28,
    sheenRoughness: 0.72,
    sheenColor: '#f7b8a1',
    clearcoat: 0.04,
    clearcoatRoughness: 0.58,
    specularIntensity: 0.28,
    envMapIntensity: 0.84,
  };
}

function getFabricParams(preset: FabricMaterialPreset = 'cotton'): {
  roughness: number;
  metalness: number;
  sheen: number;
  sheenRoughness: number;
  sheenColor?: string;
  clearcoat: number;
  clearcoatRoughness: number;
  anisotropy: number;
  envMapIntensity: number;
} {
  switch (preset) {
    case 'silk':
      return {
        roughness: 0.38,
        metalness: 0,
        sheen: 0.75,
        sheenRoughness: 0.32,
        clearcoat: 0.14,
        clearcoatRoughness: 0.34,
        anisotropy: 0.35,
        envMapIntensity: 1.05,
      };
    case 'techwear':
      return {
        roughness: 0.48,
        metalness: 0.08,
        sheen: 0.22,
        sheenRoughness: 0.52,
        clearcoat: 0.26,
        clearcoatRoughness: 0.32,
        anisotropy: 0.15,
        envMapIntensity: 0.98,
      };
    case 'leather':
      return {
        roughness: 0.42,
        metalness: 0.04,
        sheen: 0.12,
        sheenRoughness: 0.6,
        clearcoat: 0.34,
        clearcoatRoughness: 0.28,
        anisotropy: 0,
        envMapIntensity: 1.02,
      };
    case 'royal':
      return {
        roughness: 0.52,
        metalness: 0.06,
        sheen: 0.68,
        sheenRoughness: 0.42,
        sheenColor: '#fde68a',
        clearcoat: 0.08,
        clearcoatRoughness: 0.45,
        anisotropy: 0.2,
        envMapIntensity: 0.96,
      };
    case 'cotton':
    default:
      return {
        roughness: 0.76,
        metalness: 0,
        sheen: 0.35,
        sheenRoughness: 0.82,
        clearcoat: 0,
        clearcoatRoughness: 0.7,
        anisotropy: 0,
        envMapIntensity: 0.74,
      };
  }
}

function getEyeCosmeticParams(style: EyeCosmeticStyle = 'natural'): {
  emissiveIntensity: number;
  iridescence: number;
  iridescenceIOR: number;
  clearcoat: number;
} {
  switch (style) {
    case 'luminous':
      return { emissiveIntensity: 0.36, iridescence: 0.18, iridescenceIOR: 1.35, clearcoat: 1.0 };
    case 'cyber':
      return { emissiveIntensity: 0.52, iridescence: 0.45, iridescenceIOR: 1.5, clearcoat: 1.0 };
    case 'arcane':
      return { emissiveIntensity: 0.46, iridescence: 0.65, iridescenceIOR: 1.42, clearcoat: 1.0 };
    case 'natural':
    default:
      // Low controlled emissive so normal eyes never glow unnaturally
      return { emissiveIntensity: 0.08, iridescence: 0, iridescenceIOR: 1.33, clearcoat: 1.0 };
  }
}

function upgradeToPhysicalMaterial(
  rawMat: THREE.MeshStandardMaterial,
  usePhysical: boolean
): THREE.MeshStandardMaterial {
  if (!usePhysical) {
    return rawMat.clone();
  }
  const phys = new THREE.MeshPhysicalMaterial({
    name: rawMat.name,
    color: rawMat.color ? rawMat.color.clone() : new THREE.Color('#ffffff'),
    roughness: rawMat.roughness ?? 0.6,
    metalness: rawMat.metalness ?? 0,
    map: rawMat.map ?? null,
    normalMap: rawMat.normalMap ?? null,
    roughnessMap: rawMat.roughnessMap ?? null,
    metalnessMap: rawMat.metalnessMap ?? null,
    aoMap: rawMat.aoMap ?? null,
    emissive: rawMat.emissive ? rawMat.emissive.clone() : new THREE.Color('#000000'),
    emissiveMap: rawMat.emissiveMap ?? null,
    emissiveIntensity: rawMat.emissiveIntensity ?? 1,
    transparent: rawMat.transparent,
    opacity: rawMat.opacity,
    side: rawMat.side,
    vertexColors: rawMat.vertexColors,
  });
  return phys;
}

export interface AvatarMaterialApplyOptions {
  qualityId?: VisualQualityId;
}

/**
 * Applies user-wise material customization to a cloned Three.js scene without mutating
 * cached GLB materials globally. Caches original materials for clean Reset and disposes
 * previously cloned materials to prevent GPU memory leaks.
 */
export function applyAvatarMaterialCustomization(
  clonedScene: THREE.Object3D,
  profileId: AvatarMaterialProfileId,
  customization?: UserAvatarCustomization | null,
  options?: AvatarMaterialApplyOptions
): void {
  const mapping = MODEL_MATERIAL_MAPPINGS[profileId] || MODEL_MATERIAL_MAPPINGS.legacy_rigged;
  const usePhysical = options?.qualityId !== 'low';

  const hairPbr = getHairPbrPreset(
    customization?.hairMaterial,
    customization?.hairHighlightIntensity ?? 0.7
  );
  const skinSss = getSkinSssParams(customization?.skinSubsurface ?? 'natural');
  const fabricPbr = getFabricParams(customization?.fabricPreset ?? 'cotton');
  const eyeStyleParams = getEyeCosmeticParams(customization?.eyeStyle ?? 'natural');

  const irisHex = customization?.irisColor || customization?.eyeColor;
  const outfitPrimaryHex = customization?.outfitPrimary || customization?.outfitColor;

  // Track unique original unnamed materials in deterministic traversal order for classic GLBs
  const unnamedIndexByRef = new Map<THREE.Material, number>();
  let unnamedCursor = 0;

  clonedScene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;

    mesh.castShadow = true;
    mesh.receiveShadow = true;

    // Preserve pristine original materials on first pass
    if (!mesh.userData.__ffOriginalMaterials) {
      mesh.userData.__ffOriginalMaterials = Array.isArray(mesh.material)
        ? [...mesh.material]
        : [mesh.material];
    }

    // Dispose any previously generated cloned materials before creating new ones
    if (Array.isArray(mesh.userData.__ffClonedMaterials)) {
      for (const oldMat of mesh.userData.__ffClonedMaterials as THREE.Material[]) {
        oldMat?.dispose?.();
      }
      mesh.userData.__ffClonedMaterials = null;
    }

    const origList = mesh.userData.__ffOriginalMaterials as THREE.Material[];
    const nextCloned: THREE.Material[] = [];

    const nextMaterials = origList.map((rawMat) => {
      const stdOrig = rawMat as THREE.MeshStandardMaterial;
      if (!stdOrig || typeof stdOrig.clone !== 'function') return rawMat;

      const mName = (stdOrig.name || '').trim();
      let role: MaterialRole = (mName && mapping.byName[mName]) || 'unknown';
      if (role === 'unknown' && !mName && mapping.unnamedOrder) {
        let idx = unnamedIndexByRef.get(rawMat);
        if (idx === undefined) {
          idx = unnamedCursor++;
          unnamedIndexByRef.set(rawMat, idx);
        }
        role = mapping.unnamedOrder[idx] ?? 'unknown';
      }

      const clonedMat = upgradeToPhysicalMaterial(stdOrig, usePhysical);
      const phys = usePhysical ? (clonedMat as THREE.MeshPhysicalMaterial) : null;
      nextCloned.push(clonedMat);

      // Record semantic role on userData for capability/eye-tracking inspection
      mesh.userData.__ffMaterialRole = role;

      switch (role) {
        case 'skin': {
          // Protected: NEVER recolor skin when applying hair/outfit/eye customization
          clonedMat.roughness = skinSss.roughness;
          clonedMat.metalness = 0;
          clonedMat.envMapIntensity = skinSss.envMapIntensity;
          if (phys) {
            phys.sheen = skinSss.sheen;
            phys.sheenRoughness = skinSss.sheenRoughness;
            phys.sheenColor = new THREE.Color(skinSss.sheenColor);
            phys.clearcoat = skinSss.clearcoat;
            phys.clearcoatRoughness = skinSss.clearcoatRoughness;
            phys.specularIntensity = skinSss.specularIntensity;
          }
          break;
        }
        case 'blush': {
          clonedMat.roughness = 0.52;
          clonedMat.metalness = 0;
          if (phys) {
            phys.sheen = 0.2;
            phys.sheenRoughness = 0.7;
          }
          break;
        }
        case 'eye_sclera': {
          // Protected sclera white with corneal gloss
          clonedMat.roughness = 0.1;
          clonedMat.metalness = 0;
          clonedMat.envMapIntensity = 1.15;
          if (phys) {
            phys.clearcoat = 0.9;
            phys.clearcoatRoughness = 0.06;
            phys.ior = 1.38;
          }
          break;
        }
        case 'eye_pupil': {
          // Protected pupil depth
          clonedMat.roughness = 0.16;
          clonedMat.metalness = 0;
          if (phys) {
            phys.clearcoat = 0.85;
            phys.clearcoatRoughness = 0.05;
          }
          break;
        }
        case 'eye_catchlight': {
          clonedMat.roughness = 0.05;
          clonedMat.metalness = 0;
          clonedMat.emissive.set('#ffffff');
          clonedMat.emissiveIntensity = 0.32;
          break;
        }
        case 'eye_lash': {
          clonedMat.roughness = 0.42;
          clonedMat.metalness = 0;
          break;
        }
        case 'eye_iris':
        case 'eye_iris_inner': {
          const isInner = role === 'eye_iris_inner';
          clonedMat.roughness = isInner ? 0.1 : 0.13;
          clonedMat.metalness = 0.02;
          clonedMat.envMapIntensity = 1.35;
          if (irisHex) {
            clonedMat.color.set(irisHex);
            if (isInner) {
              clonedMat.color.offsetHSL(0, 0.06, 0.14);
            }
            clonedMat.emissive.set(irisHex);
            clonedMat.emissiveIntensity =
              eyeStyleParams.emissiveIntensity * (isInner ? 1.35 : 1);
          }
          if (phys) {
            phys.clearcoat = eyeStyleParams.clearcoat;
            phys.clearcoatRoughness = 0.04;
            phys.ior = 1.4;
            phys.specularIntensity = 0.95;
            phys.iridescence = eyeStyleParams.iridescence;
            phys.iridescenceIOR = eyeStyleParams.iridescenceIOR;
          }
          break;
        }
        case 'hair_main':
        case 'hair_accent': {
          const isAccent = role === 'hair_accent';
          clonedMat.roughness = isAccent
            ? Math.max(0.18, hairPbr.roughness - 0.06)
            : hairPbr.roughness;
          // Never use metalness as a substitute for realistic hair shading
          clonedMat.metalness = 0;
          clonedMat.envMapIntensity = isAccent
            ? hairPbr.envMapIntensity + 0.1
            : hairPbr.envMapIntensity;
          if (customization?.hairColor) {
            clonedMat.color.set(customization.hairColor);
            if (isAccent) {
              clonedMat.color.offsetHSL(0, 0.04, 0.12);
            }
          }
          if (phys) {
            phys.anisotropy = hairPbr.anisotropy;
            phys.anisotropyRotation = Math.PI / 2;
            phys.sheen = hairPbr.sheen;
            phys.sheenRoughness = hairPbr.sheenRoughness;
            phys.sheenColor = clonedMat.color.clone().offsetHSL(0, 0.05, 0.25);
            phys.clearcoat = hairPbr.clearcoat;
            phys.clearcoatRoughness = hairPbr.clearcoatRoughness;
          }
          break;
        }
        case 'outfit_primary': {
          clonedMat.roughness = fabricPbr.roughness;
          clonedMat.metalness = fabricPbr.metalness;
          clonedMat.envMapIntensity = fabricPbr.envMapIntensity;
          if (outfitPrimaryHex) {
            clonedMat.color.set(outfitPrimaryHex);
          }
          if (phys) {
            phys.sheen = fabricPbr.sheen;
            phys.sheenRoughness = fabricPbr.sheenRoughness;
            if (fabricPbr.sheenColor) {
              phys.sheenColor = new THREE.Color(fabricPbr.sheenColor);
            } else {
              phys.sheenColor = clonedMat.color.clone().offsetHSL(0, 0, 0.16);
            }
            phys.clearcoat = fabricPbr.clearcoat;
            phys.clearcoatRoughness = fabricPbr.clearcoatRoughness;
            phys.anisotropy = fabricPbr.anisotropy;
          }
          break;
        }
        case 'outfit_secondary': {
          clonedMat.roughness = Math.min(0.85, fabricPbr.roughness + 0.04);
          clonedMat.metalness = fabricPbr.metalness * 0.5;
          clonedMat.envMapIntensity = fabricPbr.envMapIntensity;
          if (customization?.outfitSecondary) {
            clonedMat.color.set(customization.outfitSecondary);
          }
          if (phys) {
            phys.sheen = fabricPbr.sheen * 0.85;
            phys.sheenRoughness = fabricPbr.sheenRoughness;
          }
          break;
        }
        case 'pants': {
          clonedMat.roughness = Math.min(0.88, fabricPbr.roughness + 0.06);
          clonedMat.metalness = 0;
          if (customization?.pantsColor) {
            clonedMat.color.set(customization.pantsColor);
          }
          if (phys) {
            phys.sheen = Math.min(0.4, fabricPbr.sheen);
            phys.sheenRoughness = 0.82;
          }
          break;
        }
        case 'shoes': {
          clonedMat.roughness = 0.44;
          clonedMat.metalness = 0.08;
          clonedMat.envMapIntensity = 0.95;
          if (customization?.shoesColor) {
            clonedMat.color.set(customization.shoesColor);
          }
          if (phys) {
            phys.clearcoat = 0.28;
            phys.clearcoatRoughness = 0.26;
          }
          break;
        }
        default:
          break;
      }

      return clonedMat;
    });

    mesh.userData.__ffClonedMaterials = nextCloned;
    mesh.material = Array.isArray(mesh.material) ? nextMaterials : nextMaterials[0];
  });
}

export function disposeClonedAvatarMaterials(clonedScene: THREE.Object3D): void {
  clonedScene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (Array.isArray(mesh.userData.__ffClonedMaterials)) {
      for (const mat of mesh.userData.__ffClonedMaterials as THREE.Material[]) {
        mat?.dispose?.();
      }
      mesh.userData.__ffClonedMaterials = null;
    }
  });
}
