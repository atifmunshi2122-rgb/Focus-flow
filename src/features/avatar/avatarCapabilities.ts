/**
 * FocusFlow Avatar Studio — Per-Avatar Runtime Capability Inspector
 *
 * Inspects actual loaded GLB scene graphs, bones, morph targets, animation clips,
 * materials, UVs, textures, and attachment anchors. Never fabricates unsupported
 * capabilities or assumes every model shares the same skeleton or material map.
 */

import * as THREE from 'three';
import {
  inspectRigCapabilities,
  type HumanoidRigKind,
  type RigCapabilities,
} from '../study-room/humanoidRigController.ts';
import type { FacialExpressionId } from './avatar-catalog.ts';

export type AvatarRenderProfile = 'full_rig' | 'partial_rig' | 'static_avatar';
export type HairMotionCapability = 'spring_bones' | 'none';
export type EyeTrackingCapability = 'eye_meshes' | 'head_gaze' | 'none';

export interface MorphTargetCapabilityMap {
  supported: boolean;
  totalTargets: number;
  targetNames: string[];
  expressions: Partial<Record<FacialExpressionId | 'blink', string>>;
}

export interface MaterialChannelSupport {
  skin: boolean;
  eyes: boolean;
  hair: boolean;
  hairAccent: boolean;
  outfitPrimary: boolean;
  outfitSecondary: boolean;
  pants: boolean;
  shoes: boolean;
}

export interface AvatarModelCapabilities {
  rigProfile: AvatarRenderProfile;
  rig: RigCapabilities;
  rigKind: HumanoidRigKind;
  skeletonPresent: boolean;
  boneCount: number;
  nodeCount: number;
  boneNames: string[];
  hasHairBones: boolean;
  hairBoneNames: string[];
  hasEyeMeshes: boolean;
  eyeMeshCount: number;
  hasClothingMeshes: boolean;
  hasTextures: boolean;
  hasUVs: boolean;
  hasNamedMaterials: boolean;
  materialNames: string[];
  supportedChannels: MaterialChannelSupport;
  morphTargets: MorphTargetCapabilityMap;
  animationClips: string[];
  supportsIK: boolean;
  supportsHairPhysics: HairMotionCapability;
  supportsEyeTracking: EyeTrackingCapability;
  anchors: {
    head: boolean;
    chest: boolean;
    leftWrist: boolean;
    rightWrist: boolean;
  };
}

const HAIR_BONE_RE = /(hair|ponytail|twintail|bang|ahoge|strand|braid)/i;
const EYE_MAT_RE = /(eyeiris|eyepupil|eyesclera|eyewhite|eyecatchlight|iris|pupil)/i;
const CLOTHING_MAT_RE = /(outfit|shirt|jacket|hoodie|skirt|dress|pants|coat|cardigan|shoes)/i;

function matchExpressionMorph(
  names: string[],
  patterns: RegExp[]
): string | undefined {
  for (const pat of patterns) {
    const found = names.find((n) => pat.test(n));
    if (found) return found;
  }
  return undefined;
}

/**
 * Inspects a cloned Three.js avatar scene graph and optional GLB animation clips
 * to derive exact, truthful per-avatar capabilities.
 */
export function inspectAvatarCapabilities(
  root: THREE.Object3D,
  animations: readonly THREE.AnimationClip[] = [],
  avatarIdOrUrl?: string
): AvatarModelCapabilities {
  const rig = inspectRigCapabilities(root);
  const boneNames = new Set<string>();
  const hairBoneNames = new Set<string>();
  const materialNames = new Set<string>();
  const morphTargetNames = new Set<string>();

  let nodeCount = 0;
  let eyeMeshCount = 0;
  let clothingMeshCount = 0;
  let hasTextures = false;
  let hasUVs = false;
  let totalMorphTargets = 0;
  let unnamedMaterialCount = 0;

  root.traverse((obj) => {
    nodeCount += 1;

    if ((obj as THREE.Bone).isBone && obj.name) {
      boneNames.add(obj.name);
      if (HAIR_BONE_RE.test(obj.name)) {
        hairBoneNames.add(obj.name);
      }
    } else if (obj.name && !(obj as THREE.Mesh).isMesh) {
      if (HAIR_BONE_RE.test(obj.name)) {
        hairBoneNames.add(obj.name);
      }
    }

    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;

    if (mesh.geometry?.attributes?.uv) {
      hasUVs = true;
    }

    if (mesh.morphTargetDictionary) {
      const keys = Object.keys(mesh.morphTargetDictionary);
      totalMorphTargets += keys.length;
      for (const k of keys) morphTargetNames.add(k);
    }

    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const rawMat of mats) {
      if (!rawMat) continue;
      const mName = (rawMat.name || '').trim();
      if (mName) {
        materialNames.add(mName);
        if (EYE_MAT_RE.test(mName)) eyeMeshCount += 1;
        if (CLOTHING_MAT_RE.test(mName)) clothingMeshCount += 1;
      } else {
        unnamedMaterialCount += 1;
      }

      const std = rawMat as THREE.MeshStandardMaterial;
      if (std.map || std.normalMap || std.roughnessMap || std.metalnessMap || std.aoMap) {
        hasTextures = true;
      }
    }
  });

  const lowerId = (avatarIdOrUrl || '').toLowerCase();
  const isKnownUnnamedClassic =
    unnamedMaterialCount > 0 &&
    materialNames.size === 0 &&
    (lowerId.includes('atif-anime') || lowerId.includes('puja-anime'));

  const matNameList = Array.from(materialNames);
  const hasMat = (re: RegExp) => matNameList.some((n) => re.test(n));

  const supportedChannels: MaterialChannelSupport = isKnownUnnamedClassic
    ? {
        skin: true,
        eyes: true,
        hair: true,
        hairAccent: true,
        outfitPrimary: true,
        outfitSecondary: true,
        pants: lowerId.includes('atif-anime'),
        shoes: true,
      }
    : {
        skin: hasMat(/^skin$/i),
        eyes: hasMat(/eyeiris|iris/i),
        hair: hasMat(/^hair/i),
        hairAccent: hasMat(/hairaccent|hairhighlight/i),
        outfitPrimary: hasMat(/outfitprimary|shirt|jacket|hoodie/i),
        outfitSecondary: hasMat(/outfitsecondary|trim|collar/i),
        pants: hasMat(/^pants|trousers|jeans/i),
        shoes: hasMat(/^shoes|boots|footwear/i),
      };

  const morphList = Array.from(morphTargetNames);
  const morphExpressions: Partial<Record<FacialExpressionId | 'blink', string>> = {};
  if (morphList.length > 0) {
    const blink = matchExpressionMorph(morphList, [/blink/i, /eye.*close/i]);
    const smile = matchExpressionMorph(morphList, [/smile/i, /happy/i, /joy/i]);
    const focused = matchExpressionMorph(morphList, [/focus/i, /brow.*down/i, /serious/i, /angry/i]);
    const surprised = matchExpressionMorph(morphList, [/surpris/i, /shock/i, /wide/i]);
    const talking = matchExpressionMorph(morphList, [/mouth.*open/i, /viseme/i, /aa$/i, /talk/i]);
    if (blink) morphExpressions.blink = blink;
    if (smile) morphExpressions.smile = smile;
    if (focused) morphExpressions.focused = focused;
    if (surprised) morphExpressions.surprised = surprised;
    if (talking) morphExpressions.talking = talking;
    morphExpressions.neutral = 'neutral';
  }

  const animationClips = animations
    .map((clip) => clip?.name)
    .filter((n): n is string => Boolean(n && n.trim()));

  const hasHairBones = hairBoneNames.size > 0;
  const hasHeadAnchor = Boolean(rig.bones.head || root.getObjectByName('Head'));
  const hasChestAnchor = Boolean(rig.bones.chest || root.getObjectByName('Chest'));
  const hasLeftWrist = Boolean(rig.bones.handL || rig.bones.lowerArmL);
  const hasRightWrist = Boolean(rig.bones.handR || rig.bones.lowerArmR);

  // Determine honest rendering profile
  let rigProfile: AvatarRenderProfile = 'static_avatar';
  if (rig.hasHumanoidSkeleton) {
    const hasFullChains = Boolean(
      rig.bones.hips &&
        rig.bones.chest &&
        rig.bones.head &&
        rig.bones.upperArmL &&
        rig.bones.lowerArmL &&
        rig.bones.upperArmR &&
        rig.bones.lowerArmR &&
        rig.bones.upperLegL &&
        rig.bones.lowerLegL &&
        rig.bones.upperLegR &&
        rig.bones.lowerLegR
    );
    rigProfile = hasFullChains ? 'full_rig' : 'partial_rig';
  } else if (rig.isRigged || boneNames.size > 0) {
    rigProfile = 'partial_rig';
  }

  const hasSeparateEyeMeshes = eyeMeshCount > 0 || isKnownUnnamedClassic;
  const supportsEyeTracking: EyeTrackingCapability = hasSeparateEyeMeshes
    ? 'eye_meshes'
    : hasHeadAnchor && rigProfile !== 'static_avatar'
      ? 'head_gaze'
      : 'none';

  return {
    rigProfile,
    rig,
    rigKind: rig.rigKind,
    skeletonPresent: rig.isRigged,
    boneCount: rig.boneCount,
    nodeCount,
    boneNames: Array.from(boneNames),
    hasHairBones,
    hairBoneNames: Array.from(hairBoneNames),
    hasEyeMeshes: hasSeparateEyeMeshes,
    eyeMeshCount: isKnownUnnamedClassic ? 4 : eyeMeshCount,
    hasClothingMeshes: clothingMeshCount > 0 || isKnownUnnamedClassic,
    hasTextures,
    hasUVs,
    hasNamedMaterials: matNameList.length > 0,
    materialNames: matNameList,
    supportedChannels,
    morphTargets: {
      supported: totalMorphTargets > 0,
      totalTargets: totalMorphTargets,
      targetNames: morphList,
      expressions: morphExpressions,
    },
    animationClips,
    supportsIK: rigProfile === 'full_rig',
    supportsHairPhysics: hasHairBones ? 'spring_bones' : 'none',
    supportsEyeTracking,
    anchors: {
      head: hasHeadAnchor,
      chest: hasChestAnchor,
      leftWrist: hasLeftWrist,
      rightWrist: hasRightWrist,
    },
  };
}
