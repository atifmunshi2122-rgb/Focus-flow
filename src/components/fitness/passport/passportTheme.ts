import type { StampCategory, StampRarity } from '../../../types/fitnessPassport.ts';

export type StampSealShape = 'circle' | 'shield' | 'octagon' | 'hex' | 'scallop';

export interface CategoryVisualTheme {
  id: StampCategory;
  label: string;
  shortLabel: string;
  tagline: string;
  codePrefix: string;
  accent: string;
  accentSoft: string;
  accentMuted: string;
  borderTint: string;
  sealShape: StampSealShape;
  order: number;
}

export interface RarityVisualTheme {
  id: StampRarity;
  label: string;
  metalName: string;
  ringPrimary: string;
  ringSecondary: string;
  ringHighlight: string;
  wellTop: string;
  wellBottom: string;
  artPrimary: string;
  artSecondary: string;
  artAccent: string;
  glowRgba: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
  ornamentLevel: 1 | 2 | 3 | 4 | 5 | 6;
}

export const CATEGORY_ORDER: StampCategory[] = [
  'walking',
  'running',
  'cycling',
  'sports',
  'water_sports',
  'movement',
  'home_workout',
  'multi_activity',
  'special_edition',
];

export const CATEGORY_VISUAL_SYSTEM: Record<StampCategory, CategoryVisualTheme> = {
  walking: {
    id: 'walking',
    label: 'Walking',
    shortLabel: 'Walking',
    tagline: 'Measured strides, scenic trails & daily endurance',
    codePrefix: 'WLK',
    accent: '#4ecba0',
    accentSoft: 'rgba(78, 203, 160, 0.12)',
    accentMuted: '#8de2c3',
    borderTint: 'rgba(78, 203, 160, 0.28)',
    sealShape: 'circle',
    order: 1,
  },
  running: {
    id: 'running',
    label: 'Running',
    shortLabel: 'Running',
    tagline: 'Cadence, pace discipline & track milestones',
    codePrefix: 'RUN',
    accent: '#e88b4f',
    accentSoft: 'rgba(232, 139, 79, 0.12)',
    accentMuted: '#f5b990',
    borderTint: 'rgba(232, 139, 79, 0.30)',
    sealShape: 'shield',
    order: 2,
  },
  cycling: {
    id: 'cycling',
    label: 'Cycling',
    shortLabel: 'Cycling',
    tagline: 'Open roads, cadence & alpine elevation',
    codePrefix: 'CYC',
    accent: '#59b2e8',
    accentSoft: 'rgba(89, 178, 232, 0.12)',
    accentMuted: '#99d2f4',
    borderTint: 'rgba(89, 178, 232, 0.28)',
    sealShape: 'octagon',
    order: 3,
  },
  sports: {
    id: 'sports',
    label: 'Court & Field Sports',
    shortLabel: 'Sports',
    tagline: 'Match play, rallies & competitive spirit',
    codePrefix: 'SPT',
    accent: '#8f98f2',
    accentSoft: 'rgba(143, 152, 242, 0.12)',
    accentMuted: '#c5caf9',
    borderTint: 'rgba(143, 152, 242, 0.28)',
    sealShape: 'shield',
    order: 4,
  },
  water_sports: {
    id: 'water_sports',
    label: 'Water Sports',
    shortLabel: 'Aquatics',
    tagline: 'Lap rhythm, breath control & hydrodynamic flow',
    codePrefix: 'AQA',
    accent: '#3dc9dd',
    accentSoft: 'rgba(61, 201, 221, 0.12)',
    accentMuted: '#9be4ef',
    borderTint: 'rgba(61, 201, 221, 0.28)',
    sealShape: 'circle',
    order: 5,
  },
  movement: {
    id: 'movement',
    label: 'Mobility & Movement',
    shortLabel: 'Mobility',
    tagline: 'Joint longevity, balance & restorative flow',
    codePrefix: 'MOB',
    accent: '#be95ec',
    accentSoft: 'rgba(190, 149, 236, 0.12)',
    accentMuted: '#dfc8f7',
    borderTint: 'rgba(190, 149, 236, 0.28)',
    sealShape: 'circle',
    order: 6,
  },
  home_workout: {
    id: 'home_workout',
    label: 'Home Workout',
    shortLabel: 'Strength',
    tagline: 'Forged bodyweight mastery & custom programming',
    codePrefix: 'STR',
    accent: '#dfb04f',
    accentSoft: 'rgba(223, 176, 79, 0.12)',
    accentMuted: '#f1d392',
    borderTint: 'rgba(223, 176, 79, 0.30)',
    sealShape: 'hex',
    order: 7,
  },
  multi_activity: {
    id: 'multi_activity',
    label: 'Multi-Activity Mastery',
    shortLabel: 'Multi-Sport',
    tagline: 'Cross-disciplinary range & athletic versatility',
    codePrefix: 'MLT',
    accent: '#e2bd56',
    accentSoft: 'rgba(226, 189, 86, 0.14)',
    accentMuted: '#f6e19c',
    borderTint: 'rgba(226, 189, 86, 0.34)',
    sealShape: 'octagon',
    order: 8,
  },
  special_edition: {
    id: 'special_edition',
    label: 'Special Edition',
    shortLabel: 'Special',
    tagline: 'Limited collector insignia & founding honours',
    codePrefix: 'SPC',
    accent: '#e29086',
    accentSoft: 'rgba(226, 144, 134, 0.14)',
    accentMuted: '#f3c1ba',
    borderTint: 'rgba(226, 144, 134, 0.38)',
    sealShape: 'scallop',
    order: 9,
  },
};

export const RARITY_VISUAL_SYSTEM: Record<StampRarity, RarityVisualTheme> = {
  common: {
    id: 'common',
    label: 'Common',
    metalName: 'Brushed Platinum',
    ringPrimary: '#9ba8b8',
    ringSecondary: '#475261',
    ringHighlight: '#eef2f6',
    wellTop: '#1a2230',
    wellBottom: '#0b1018',
    artPrimary: '#e6ecf2',
    artSecondary: '#8e9cad',
    artAccent: '#c6d1de',
    glowRgba: 'rgba(155, 168, 184, 0.22)',
    badgeBg: 'rgba(155, 168, 184, 0.12)',
    badgeBorder: 'rgba(155, 168, 184, 0.32)',
    badgeText: '#d6dee8',
    ornamentLevel: 1,
  },
  uncommon: {
    id: 'uncommon',
    label: 'Uncommon',
    metalName: 'Rich Verdigris',
    ringPrimary: '#45b58d',
    ringSecondary: '#144d3b',
    ringHighlight: '#b9eed8',
    wellTop: '#0d261f',
    wellBottom: '#061410',
    artPrimary: '#d8f6ea',
    artSecondary: '#45b58d',
    artAccent: '#82d7b7',
    glowRgba: 'rgba(69, 181, 141, 0.24)',
    badgeBg: 'rgba(30, 148, 108, 0.13)',
    badgeBorder: 'rgba(69, 181, 141, 0.36)',
    badgeText: '#8de2c3',
    ornamentLevel: 2,
  },
  rare: {
    id: 'rare',
    label: 'Rare',
    metalName: 'Burnished Sapphire',
    ringPrimary: '#4c9de0',
    ringSecondary: '#133b66',
    ringHighlight: '#cce7ff',
    wellTop: '#0c2038',
    wellBottom: '#06101f',
    artPrimary: '#e2f1ff',
    artSecondary: '#5aa6e6',
    artAccent: '#99cdf8',
    glowRgba: 'rgba(76, 157, 224, 0.26)',
    badgeBg: 'rgba(35, 125, 200, 0.13)',
    badgeBorder: 'rgba(76, 157, 224, 0.38)',
    badgeText: '#9fd2fb',
    ornamentLevel: 3,
  },
  epic: {
    id: 'epic',
    label: 'Epic',
    metalName: 'Imperial Amethyst',
    ringPrimary: '#a974db',
    ringSecondary: '#3b1d61',
    ringHighlight: '#efe2ff',
    wellTop: '#1f1234',
    wellBottom: '#0d0719',
    artPrimary: '#f3e9ff',
    artSecondary: '#b282e0',
    artAccent: '#d9bff4',
    glowRgba: 'rgba(169, 116, 219, 0.28)',
    badgeBg: 'rgba(147, 83, 211, 0.14)',
    badgeBorder: 'rgba(169, 116, 219, 0.42)',
    badgeText: '#dfc8f7',
    ornamentLevel: 4,
  },
  legendary: {
    id: 'legendary',
    label: 'Legendary',
    metalName: 'Sovereign Bullion',
    ringPrimary: '#d9a742',
    ringSecondary: '#69440c',
    ringHighlight: '#fff1c9',
    wellTop: '#291c09',
    wellBottom: '#100a03',
    artPrimary: '#fff2cc',
    artSecondary: '#d9a742',
    artAccent: '#f2cd79',
    glowRgba: 'rgba(217, 167, 66, 0.30)',
    badgeBg: 'rgba(217, 167, 66, 0.15)',
    badgeBorder: 'rgba(232, 189, 98, 0.46)',
    badgeText: '#f7dfa0',
    ornamentLevel: 5,
  },
  special_edition: {
    id: 'special_edition',
    label: 'Special Edition',
    metalName: 'Rose-Gold Collector Seal',
    ringPrimary: '#d89084',
    ringSecondary: '#63292d',
    ringHighlight: '#ffe8e2',
    wellTop: '#291217',
    wellBottom: '#110609',
    artPrimary: '#ffece7',
    artSecondary: '#d89084',
    artAccent: '#f0bcb1',
    glowRgba: 'rgba(216, 144, 132, 0.32)',
    badgeBg: 'rgba(205, 118, 110, 0.15)',
    badgeBorder: 'rgba(224, 152, 140, 0.48)',
    badgeText: '#f5cdc6',
    ornamentLevel: 6,
  },
};

export const LOCKED_VISUAL_PALETTE = {
  ringPrimary: '#525f72',
  ringSecondary: '#1f2633',
  ringHighlight: '#7c8ba1',
  wellTop: '#161c28',
  wellBottom: '#0a0e16',
  artPrimary: '#8e9cb0',
  artSecondary: '#596679',
  artAccent: '#465264',
};

/**
 * Purely cosmetic display title derived from unlocked stamp count.
 * Does NOT affect any game, rank, or passport unlock logic.
 */
export function getPassportCollectorTier(unlockedCount: number): {
  title: string;
  editionLabel: string;
} {
  if (unlockedCount >= 20) {
    return { title: 'Grand Ambassador', editionLabel: 'PLATINUM FOLIO' };
  }
  if (unlockedCount >= 12) {
    return { title: 'Senior Voyager', editionLabel: 'GOLD FOLIO' };
  }
  if (unlockedCount >= 6) {
    return { title: 'Field Explorer', editionLabel: 'SILVER FOLIO' };
  }
  if (unlockedCount >= 1) {
    return { title: 'Active Bearer', editionLabel: 'STANDARD FOLIO' };
  }
  return { title: 'New Initiate', editionLabel: 'UNSTAMPED FOLIO' };
}

export function formatPassportDate(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '—';
  const d = new Date(isoOrDate.length === 10 ? `${isoOrDate}T00:00:00` : isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate.slice(0, 10);
  return d.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
