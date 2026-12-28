/**
 * FocusFlow & Finance — Multi-User Avatar Catalog & Security Validation
 *
 * Shared, extensible 3D anime model library. Never hardcodes specific user names;
 * every user selects from approved catalog entries and customizes appearance safely.
 */

export type HairMaterialFinish = 'silky' | 'matte' | 'glossy';
export type SkinSubsurfacePreset = 'natural' | 'warm' | 'porcelain' | 'off';
export type EyeCosmeticStyle = 'natural' | 'luminous' | 'cyber' | 'arcane';
export type EyeGazeMode = 'camera' | 'study' | 'idle' | 'off';
export type FabricMaterialPreset = 'cotton' | 'silk' | 'techwear' | 'leather' | 'royal';
export type AccessoryFinishPreset = 'standard' | 'clearcoat' | 'iridescent' | 'metallic';
export type EmblemDecalId = 'none' | 'focus_crest' | 'monarch_sigil' | 'cyber_node' | 'scholar_star';
export type CharacterAuraPreset =
  | 'none'
  | 'minimal'
  | 'shadow'
  | 'arcane'
  | 'frost'
  | 'flame'
  | 'nature'
  | 'celestial'
  | 'cybernetic';
export type StudioEnvironmentId =
  | 'premium_studio'
  | 'fantasy_studio'
  | 'cyberpunk_studio'
  | 'warm_editorial'
  | 'ocean_studio';
export type FacialExpressionId = 'neutral' | 'smile' | 'focused' | 'surprised' | 'talking';

export interface UserAvatarCustomization {
  hairstyle?: string;
  hairColor?: string;
  hairMaterial?: HairMaterialFinish;
  hairHighlightIntensity?: number;
  skinSubsurface?: SkinSubsurfacePreset;
  eyeColor?: string;
  irisColor?: string;
  eyeStyle?: EyeCosmeticStyle;
  eyeGazeMode?: EyeGazeMode;
  outfit?: string;
  outfitColor?: string;
  outfitPrimary?: string;
  outfitSecondary?: string;
  pantsColor?: string;
  shoesColor?: string;
  fabricPreset?: FabricMaterialPreset;
  accessories?: string[];
  accessoryFinish?: AccessoryFinishPreset;
  emblemDecal?: EmblemDecalId;
  auraPreset?: CharacterAuraPreset;
  studioEnvironment?: StudioEnvironmentId;
  expression?: FacialExpressionId;
}

export interface UserAvatarConfig {
  avatarId: string;
  modelUrl: string;
  customization: UserAvatarCustomization;
  updatedAt: number;
}

export interface AvatarCatalogEntry {
  id: string;
  displayName: string;
  style: 'male' | 'female';
  modelUrl: string;
  previewLabel: string;
  modelFormat: 'glb';
  rigType: 'humanoid_21_bones' | 'static_unrigged' | 'humanoid_seated_v1';
  isRigged: boolean;
  hasHumanoidSkeleton: boolean;
  animationSupport: 'none' | 'whole_model_only' | 'procedural_skeletal' | 'embedded_clips';
  supportedPoses: readonly ('standing' | 'seated')[];
  rigStatus: 'unrigged_static' | 'rigged_21_bones_procedural' | 'rigged_full_clips';
  animationCompatibility: readonly string[];
  license: string;
  available: boolean;
  supportedCustomization: {
    hairColors: readonly string[];
    hairMaterials?: readonly HairMaterialFinish[];
    eyeColors: readonly string[];
    outfitColors: readonly string[];
    outfitSecondaryColors?: readonly string[];
    pantsColors?: readonly string[];
    shoesColors?: readonly string[];
    accessories: readonly string[];
  };
  defaults: {
    skinTone: string;
    hairColor: string;
    hairHighlight: string;
    hairMaterial?: HairMaterialFinish;
    eyeColor: string;
    outfitColor: string;
    outfitSecondary: string;
    pantsColor?: string;
    shoesColor?: string;
  };
}

export const AVATAR_CATALOG: AvatarCatalogEntry[] = [
  {
    id: 'anime-boy-01',
    displayName: 'Kaito — Varsity Scholar',
    style: 'male',
    modelUrl: '/models/avatars/anime-boy-01.glb',
    previewLabel: 'Spiky Navy · Varsity',
    modelFormat: 'glb',
    rigType: 'humanoid_seated_v1',
    isRigged: true,
    hasHumanoidSkeleton: true,
    animationSupport: 'embedded_clips',
    supportedPoses: ['standing', 'seated'],
    rigStatus: 'rigged_full_clips',
    animationCompatibility: ['idle', 'studying', 'typing', 'reading', 'writing', 'walking'],
    license: 'MIT (FocusFlow Original Rig)',
    available: true,
    supportedCustomization: {
      hairColors: ['#1e2438', '#27272a', '#4a2c2a', '#4338ca', '#9f1239'],
      hairMaterials: ['silky', 'matte', 'glossy'],
      eyeColors: ['#4f46e5', '#0284c7', '#10b981', '#d97706', '#8b5cf6'],
      outfitColors: ['#312e81', '#0f766e', '#334155', '#7f1d1d', '#6d28d9'],
      outfitSecondaryColors: ['#e2e8f0', '#cbd5e1', '#fef3c7', '#bfdbfe', '#1e293b'],
      pantsColors: ['#1e293b', '#111827', '#334155', '#3f3f46', '#1e1b4b'],
      shoesColors: ['#0f172a', '#334155', '#7c2d12', '#f8fafc', '#1e3a8a'],
      accessories: ['glasses', 'headphones', 'watch', 'beanie', 'halo'],
    },
    defaults: {
      skinTone: '#fce0c8',
      hairColor: '#1e2438',
      hairHighlight: '#3b4a78',
      hairMaterial: 'silky',
      eyeColor: '#4f46e5',
      outfitColor: '#312e81',
      outfitSecondary: '#e2e8f0',
      pantsColor: '#1e293b',
      shoesColor: '#0f172a',
    },
  },
  {
    id: 'anime-boy-02',
    displayName: 'Ren — Minimalist Coder',
    style: 'male',
    modelUrl: '/models/avatars/anime-boy-02.glb',
    previewLabel: 'Swept Charcoal · Teal',
    modelFormat: 'glb',
    rigType: 'humanoid_seated_v1',
    isRigged: true,
    hasHumanoidSkeleton: true,
    animationSupport: 'embedded_clips',
    supportedPoses: ['standing', 'seated'],
    rigStatus: 'rigged_full_clips',
    animationCompatibility: ['idle', 'studying', 'typing', 'reading', 'writing', 'walking'],
    license: 'MIT (FocusFlow Original Rig)',
    available: true,
    supportedCustomization: {
      hairColors: ['#27272a', '#1e293b', '#78350f', '#0f766e', '#6d28d9'],
      hairMaterials: ['silky', 'matte', 'glossy'],
      eyeColors: ['#0284c7', '#4f46e5', '#059669', '#e11d48', '#f59e0b'],
      outfitColors: ['#0f766e', '#1e293b', '#4338ca', '#b45309', '#475569'],
      outfitSecondaryColors: ['#f1f5f9', '#cbd5e1', '#99f6e4', '#fde68a', '#1e293b'],
      pantsColors: ['#18181b', '#1e293b', '#334155', '#27272a', '#134e4a'],
      shoesColors: ['#111827', '#334155', '#f8fafc', '#0f766e', '#78350f'],
      accessories: ['glasses', 'headphones', 'watch', 'beanie', 'halo'],
    },
    defaults: {
      skinTone: '#f7d5b9',
      hairColor: '#27272a',
      hairHighlight: '#52525b',
      hairMaterial: 'silky',
      eyeColor: '#0284c7',
      outfitColor: '#0f766e',
      outfitSecondary: '#f1f5f9',
      pantsColor: '#18181b',
      shoesColor: '#111827',
    },
  },
  {
    id: 'anime-girl-01',
    displayName: 'Sora — Ponytail Researcher',
    style: 'female',
    modelUrl: '/models/avatars/anime-girl-01.glb',
    previewLabel: 'Ponytail · Lavender',
    modelFormat: 'glb',
    rigType: 'humanoid_seated_v1',
    isRigged: true,
    hasHumanoidSkeleton: true,
    animationSupport: 'embedded_clips',
    supportedPoses: ['standing', 'seated'],
    rigStatus: 'rigged_full_clips',
    animationCompatibility: ['idle', 'studying', 'typing', 'reading', 'writing', 'walking'],
    license: 'MIT (FocusFlow Original Rig)',
    available: true,
    supportedCustomization: {
      hairColors: ['#3b2436', '#1e2438', '#78350f', '#be185d', '#6d28d9'],
      hairMaterials: ['silky', 'matte', 'glossy'],
      eyeColors: ['#8b5cf6', '#ec4899', '#0ea5e9', '#10b981', '#f59e0b'],
      outfitColors: ['#c4b5fd', '#fbcfe8', '#a5f3fc', '#fde68a', '#312e81'],
      outfitSecondaryColors: ['#f8fafc', '#e2e8f0', '#fce7f3', '#e0e7ff', '#1e1b4b'],
      shoesColors: ['#1e1b4b', '#312e81', '#831843', '#f8fafc', '#1e293b'],
      accessories: ['glasses', 'headphones', 'watch', 'ribbon', 'cat_ears', 'halo'],
    },
    defaults: {
      skinTone: '#fde4d0',
      hairColor: '#3b2436',
      hairHighlight: '#6b3e62',
      hairMaterial: 'silky',
      eyeColor: '#8b5cf6',
      outfitColor: '#c4b5fd',
      outfitSecondary: '#f8fafc',
      shoesColor: '#1e1b4b',
    },
  },
  {
    id: 'anime-girl-02',
    displayName: 'Hana — Twin-Tail Strategist',
    style: 'female',
    modelUrl: '/models/avatars/anime-girl-02.glb',
    previewLabel: 'Twin-Tails · Sakura',
    modelFormat: 'glb',
    rigType: 'humanoid_seated_v1',
    isRigged: true,
    hasHumanoidSkeleton: true,
    animationSupport: 'embedded_clips',
    supportedPoses: ['standing', 'seated'],
    rigStatus: 'rigged_full_clips',
    animationCompatibility: ['idle', 'studying', 'typing', 'reading', 'writing', 'walking'],
    license: 'MIT (FocusFlow Original Rig)',
    available: true,
    supportedCustomization: {
      hairColors: ['#4a2c2a', '#27272a', '#f472b6', '#4f46e5', '#92400e'],
      hairMaterials: ['silky', 'matte', 'glossy'],
      eyeColors: ['#db2777', '#8b5cf6', '#0284c7', '#10b981', '#d97706'],
      outfitColors: ['#fda4af', '#c4b5fd', '#93c5fd', '#86efac', '#1e293b'],
      outfitSecondaryColors: ['#fff1f2', '#f8fafc', '#ede9fe', '#fef3c7', '#1e293b'],
      shoesColors: ['#4c0519', '#1e1b4b', '#1e293b', '#f8fafc', '#78350f'],
      accessories: ['glasses', 'headphones', 'watch', 'ribbon', 'cat_ears', 'halo'],
    },
    defaults: {
      skinTone: '#fce1cb',
      hairColor: '#4a2c2a',
      hairHighlight: '#7c4a46',
      hairMaterial: 'silky',
      eyeColor: '#db2777',
      outfitColor: '#fda4af',
      outfitSecondary: '#fff1f2',
      shoesColor: '#4c0519',
    },
  },
  {
    id: 'atif-anime',
    displayName: 'Arjun — Classic Anime Scholar',
    style: 'male',
    modelUrl: '/models/atif-anime.glb',
    previewLabel: 'Classic Rig · Midnight Jacket',
    modelFormat: 'glb',
    rigType: 'humanoid_seated_v1',
    isRigged: true,
    hasHumanoidSkeleton: true,
    animationSupport: 'embedded_clips',
    supportedPoses: ['standing', 'seated'],
    rigStatus: 'rigged_full_clips',
    animationCompatibility: ['idle', 'studying', 'typing', 'reading', 'writing', 'walking'],
    license: 'FocusFlow Custom GLB',
    available: true,
    supportedCustomization: {
      hairColors: ['#111827', '#1e293b', '#3f3f46', '#4338ca', '#0f766e'],
      hairMaterials: ['silky', 'matte', 'glossy'],
      eyeColors: ['#38bdf8', '#4f46e5', '#10b981', '#f59e0b', '#e11d48'],
      outfitColors: ['#1e3a8a', '#0f172a', '#0f766e', '#4338ca', '#7f1d1d'],
      outfitSecondaryColors: ['#f8fafc', '#cbd5e1', '#e0f2fe', '#fef3c7', '#1e293b'],
      pantsColors: ['#0f172a', '#1e293b', '#27272a', '#334155', '#1e1b4b'],
      shoesColors: ['#090d16', '#1e293b', '#475569', '#f8fafc', '#78350f'],
      accessories: ['glasses', 'headphones', 'watch', 'beanie', 'halo'],
    },
    defaults: {
      skinTone: '#f5cbb0',
      hairColor: '#111827',
      hairHighlight: '#334155',
      hairMaterial: 'silky',
      eyeColor: '#38bdf8',
      outfitColor: '#1e3a8a',
      outfitSecondary: '#f8fafc',
      pantsColor: '#0f172a',
      shoesColor: '#090d16',
    },
  },
  {
    id: 'puja-anime',
    displayName: 'Ananya — Studio Anime Scholar',
    style: 'female',
    modelUrl: '/models/puja-anime.glb',
    previewLabel: 'Classic Rig · Pastel Cardigan',
    modelFormat: 'glb',
    rigType: 'humanoid_seated_v1',
    isRigged: true,
    hasHumanoidSkeleton: true,
    animationSupport: 'embedded_clips',
    supportedPoses: ['standing', 'seated'],
    rigStatus: 'rigged_full_clips',
    animationCompatibility: ['idle', 'studying', 'typing', 'reading', 'writing', 'walking'],
    license: 'FocusFlow Custom GLB',
    available: true,
    supportedCustomization: {
      hairColors: ['#2c1614', '#1e2438', '#6d28d9', '#9f1239', '#4a2c2a'],
      hairMaterials: ['silky', 'matte', 'glossy'],
      eyeColors: ['#8b5cf6', '#db2777', '#0ea5e9', '#10b981', '#f59e0b'],
      outfitColors: ['#a78bfa', '#f472b6', '#38bdf8', '#34d399', '#312e81'],
      outfitSecondaryColors: ['#fff1f2', '#f8fafc', '#ede9fe', '#e0f2fe', '#1e293b'],
      shoesColors: ['#2e1065', '#4c0519', '#1e293b', '#f8fafc', '#78350f'],
      accessories: ['glasses', 'headphones', 'watch', 'ribbon', 'cat_ears', 'halo'],
    },
    defaults: {
      skinTone: '#fce0c8',
      hairColor: '#2c1614',
      hairHighlight: '#5c3029',
      hairMaterial: 'silky',
      eyeColor: '#8b5cf6',
      outfitColor: '#a78bfa',
      outfitSecondary: '#fff1f2',
      shoesColor: '#2e1065',
    },
  },
];

export const DEFAULT_AVATAR_ID = 'anime-boy-01';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ALLOWED_ACCESSORIES = new Set(['glasses', 'headphones', 'ribbon', 'watch', 'cat_ears', 'beanie', 'halo']);
const ALLOWED_HAIR_MATERIALS = new Set<HairMaterialFinish>(['silky', 'matte', 'glossy']);
const ALLOWED_SKIN_SUBSURFACE = new Set<SkinSubsurfacePreset>(['natural', 'warm', 'porcelain', 'off']);
const ALLOWED_EYE_STYLES = new Set<EyeCosmeticStyle>(['natural', 'luminous', 'cyber', 'arcane']);
const ALLOWED_EYE_GAZE = new Set<EyeGazeMode>(['camera', 'study', 'idle', 'off']);
const ALLOWED_FABRIC_PRESETS = new Set<FabricMaterialPreset>(['cotton', 'silk', 'techwear', 'leather', 'royal']);
const ALLOWED_ACCESSORY_FINISHES = new Set<AccessoryFinishPreset>(['standard', 'clearcoat', 'iridescent', 'metallic']);
const ALLOWED_EMBLEM_DECALS = new Set<EmblemDecalId>(['none', 'focus_crest', 'monarch_sigil', 'cyber_node', 'scholar_star']);
const ALLOWED_AURA_PRESETS = new Set<CharacterAuraPreset>([
  'none',
  'minimal',
  'shadow',
  'arcane',
  'frost',
  'flame',
  'nature',
  'celestial',
  'cybernetic',
]);
const ALLOWED_STUDIO_ENVS = new Set<StudioEnvironmentId>([
  'premium_studio',
  'fantasy_studio',
  'cyberpunk_studio',
  'warm_editorial',
  'ocean_studio',
]);
const ALLOWED_EXPRESSIONS = new Set<FacialExpressionId>(['neutral', 'smile', 'focused', 'surprised', 'talking']);

export function getAvatarCatalogEntry(avatarId?: string | null): AvatarCatalogEntry {
  return (
    AVATAR_CATALOG.find((e) => e.id === avatarId && e.available) ||
    AVATAR_CATALOG[0]
  );
}

/**
 * Validates and sanitizes an incoming avatar configuration against the approved catalog.
 * NEVER trusts arbitrary client-provided modelUrl values.
 * 100% backwards-compatible with legacy UserAvatarConfig records.
 */
export function validateAndSanitizeAvatarConfig(raw: unknown): UserAvatarConfig {
  const fallbackEntry = getAvatarCatalogEntry(DEFAULT_AVATAR_ID);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      avatarId: fallbackEntry.id,
      modelUrl: fallbackEntry.modelUrl,
      customization: {
        hairColor: fallbackEntry.defaults.hairColor,
        eyeColor: fallbackEntry.defaults.eyeColor,
        outfitColor: fallbackEntry.defaults.outfitColor,
        accessories: [],
      },
      updatedAt: Date.now(),
    };
  }

  const obj = raw as Record<string, unknown>;
  const entry = getAvatarCatalogEntry(typeof obj.avatarId === 'string' ? obj.avatarId : null);
  const cust =
    obj.customization && typeof obj.customization === 'object' && !Array.isArray(obj.customization)
      ? (obj.customization as Record<string, unknown>)
      : {};

  const safeColor = (val: unknown, fallback: string) =>
    typeof val === 'string' && HEX_COLOR_RE.test(val.trim()) ? val.trim() : fallback;

  const accessories = Array.isArray(cust.accessories)
    ? Array.from(
        new Set(
          cust.accessories
            .filter((a): a is string => typeof a === 'string' && ALLOWED_ACCESSORIES.has(a))
            .filter((a) => entry.supportedCustomization.accessories.includes(a))
        )
      ).slice(0, 4)
    : [];

  const safeOptionalColor = (val: unknown, fallback?: string) =>
    typeof val === 'string' && HEX_COLOR_RE.test(val.trim()) ? val.trim() : fallback;

  const hairMat: HairMaterialFinish =
    typeof cust.hairMaterial === 'string' && ALLOWED_HAIR_MATERIALS.has(cust.hairMaterial as HairMaterialFinish)
      ? (cust.hairMaterial as HairMaterialFinish)
      : entry.defaults.hairMaterial || 'silky';

  const primaryHex = safeColor(cust.outfitPrimary ?? cust.outfitColor, entry.defaults.outfitColor);
  const eyeHex = safeColor(cust.irisColor ?? cust.eyeColor, entry.defaults.eyeColor);

  const safeEnum = <T extends string>(val: unknown, allowed: ReadonlySet<T>): T | undefined =>
    typeof val === 'string' && allowed.has(val as T) ? (val as T) : undefined;

  const hairHighlightIntensity =
    typeof cust.hairHighlightIntensity === 'number' && Number.isFinite(cust.hairHighlightIntensity)
      ? Math.max(0, Math.min(1, Number(cust.hairHighlightIntensity.toFixed(2))))
      : undefined;

  const customization: UserAvatarCustomization = {
    hairstyle: typeof cust.hairstyle === 'string' ? cust.hairstyle.slice(0, 32) : undefined,
    hairColor: safeColor(cust.hairColor, entry.defaults.hairColor),
    hairMaterial: hairMat,
    eyeColor: eyeHex,
    irisColor: eyeHex,
    outfit: typeof cust.outfit === 'string' ? cust.outfit.slice(0, 32) : undefined,
    outfitColor: primaryHex,
    outfitPrimary: primaryHex,
    outfitSecondary: safeOptionalColor(cust.outfitSecondary, entry.defaults.outfitSecondary),
    pantsColor: safeOptionalColor(cust.pantsColor, entry.defaults.pantsColor),
    shoesColor: safeOptionalColor(cust.shoesColor, entry.defaults.shoesColor),
    accessories,
  };

  // Preserve optional ultra-studio extensions only when explicitly provided & valid
  if (hairHighlightIntensity !== undefined) customization.hairHighlightIntensity = hairHighlightIntensity;
  const skinSub = safeEnum(cust.skinSubsurface, ALLOWED_SKIN_SUBSURFACE);
  if (skinSub) customization.skinSubsurface = skinSub;
  const eyeStyle = safeEnum(cust.eyeStyle, ALLOWED_EYE_STYLES);
  if (eyeStyle) customization.eyeStyle = eyeStyle;
  const eyeGaze = safeEnum(cust.eyeGazeMode, ALLOWED_EYE_GAZE);
  if (eyeGaze) customization.eyeGazeMode = eyeGaze;
  const fabric = safeEnum(cust.fabricPreset, ALLOWED_FABRIC_PRESETS);
  if (fabric) customization.fabricPreset = fabric;
  const accFinish = safeEnum(cust.accessoryFinish, ALLOWED_ACCESSORY_FINISHES);
  if (accFinish) customization.accessoryFinish = accFinish;
  const emblem = safeEnum(cust.emblemDecal, ALLOWED_EMBLEM_DECALS);
  if (emblem) customization.emblemDecal = emblem;
  const aura = safeEnum(cust.auraPreset, ALLOWED_AURA_PRESETS);
  if (aura) customization.auraPreset = aura;
  const studioEnv = safeEnum(cust.studioEnvironment, ALLOWED_STUDIO_ENVS);
  if (studioEnv) customization.studioEnvironment = studioEnv;
  const expression = safeEnum(cust.expression, ALLOWED_EXPRESSIONS);
  if (expression) customization.expression = expression;

  return {
    avatarId: entry.id,
    modelUrl: entry.modelUrl, // Authoritative catalog URL only
    customization,
    updatedAt: typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : Date.now(),
  };
}
