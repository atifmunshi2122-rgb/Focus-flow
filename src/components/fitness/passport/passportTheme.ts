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
    accent: '#34d399',
    accentSoft: 'rgba(52, 211, 153, 0.12)',
    accentMuted: '#6ee7b7',
    borderTint: 'rgba(52, 211, 153, 0.28)',
    sealShape: 'circle',
    order: 1,
  },
  running: {
    id: 'running',
    label: 'Running',
    shortLabel: 'Running',
    tagline: 'Cadence, pace discipline & track milestones',
    codePrefix: 'RUN',
    accent: '#f97316',
    accentSoft: 'rgba(249, 115, 22, 0.12)',
    accentMuted: '#fdba74',
    borderTint: 'rgba(249, 115, 22, 0.28)',
    sealShape: 'shield',
    order: 2,
  },
  cycling: {
    id: 'cycling',
    label: 'Cycling',
    shortLabel: 'Cycling',
    tagline: 'Open roads, cadence & alpine elevation',
    codePrefix: 'CYC',
    accent: '#38bdf8',
    accentSoft: 'rgba(56, 189, 248, 0.12)',
    accentMuted: '#7dd3fc',
    borderTint: 'rgba(56, 189, 248, 0.28)',
    sealShape: 'octagon',
    order: 3,
  },
  sports: {
    id: 'sports',
    label: 'Court & Field Sports',
    shortLabel: 'Sports',
    tagline: 'Match play, rallies & competitive spirit',
    codePrefix: 'SPT',
    accent: '#818cf8',
    accentSoft: 'rgba(129, 140, 248, 0.12)',
    accentMuted: '#c7d2fe',
    borderTint: 'rgba(129, 140, 248, 0.28)',
    sealShape: 'shield',
    order: 4,
  },
  water_sports: {
    id: 'water_sports',
    label: 'Water Sports',
    shortLabel: 'Aquatics',
    tagline: 'Lap rhythm, breath control & hydrodynamic flow',
    codePrefix: 'AQA',
    accent: '#22d3ee',
    accentSoft: 'rgba(34, 211, 238, 0.12)',
    accentMuted: '#a5f3fc',
    borderTint: 'rgba(34, 211, 238, 0.28)',
    sealShape: 'circle',
    order: 5,
  },
  movement: {
    id: 'movement',
    label: 'Mobility & Movement',
    shortLabel: 'Mobility',
    tagline: 'Joint longevity, balance & restorative flow',
    codePrefix: 'MOB',
    accent: '#c084fc',
    accentSoft: 'rgba(192, 132, 252, 0.12)',
    accentMuted: '#e9d5ff',
    borderTint: 'rgba(192, 132, 252, 0.28)',
    sealShape: 'circle',
    order: 6,
  },
  home_workout: {
    id: 'home_workout',
    label: 'Home Workout',
    shortLabel: 'Strength',
    tagline: 'Forged bodyweight mastery & custom programming',
    codePrefix: 'STR',
    accent: '#f59e0b',
    accentSoft: 'rgba(245, 158, 11, 0.12)',
    accentMuted: '#fde68a',
    borderTint: 'rgba(245, 158, 11, 0.28)',
    sealShape: 'hex',
    order: 7,
  },
  multi_activity: {
    id: 'multi_activity',
    label: 'Multi-Activity Mastery',
    shortLabel: 'Multi-Sport',
    tagline: 'Cross-disciplinary range & athletic versatility',
    codePrefix: 'MLT',
    accent: '#eab308',
    accentSoft: 'rgba(234, 179, 8, 0.14)',
    accentMuted: '#fef08a',
    borderTint: 'rgba(234, 179, 8, 0.34)',
    sealShape: 'octagon',
    order: 8,
  },
  special_edition: {
    id: 'special_edition',
    label: 'Special Edition',
    shortLabel: 'Special',
    tagline: 'Limited collector insignia & founding honours',
    codePrefix: 'SPC',
    accent: '#fb7185',
    accentSoft: 'rgba(251, 113, 133, 0.14)',
    accentMuted: '#fecdd3',
    borderTint: 'rgba(251, 113, 133, 0.36)',
    sealShape: 'scallop',
    order: 9,
  },
};

export const RARITY_VISUAL_SYSTEM: Record<StampRarity, RarityVisualTheme> = {
  common: {
    id: 'common',
    label: 'Common',
    metalName: 'Brushed Pewter',
    ringPrimary: '#94a3b8',
    ringSecondary: '#475569',
    ringHighlight: '#e2e8f0',
    wellTop: '#161f2e',
    wellBottom: '#0b111b',
    artPrimary: '#e2e8f0',
    artSecondary: '#94a3b8',
    artAccent: '#cbd5e1',
    glowRgba: 'rgba(148, 163, 184, 0.22)',
    badgeBg: 'rgba(148, 163, 184, 0.12)',
    badgeBorder: 'rgba(148, 163, 184, 0.30)',
    badgeText: '#cbd5e1',
    ornamentLevel: 1,
  },
  uncommon: {
    id: 'uncommon',
    label: 'Uncommon',
    metalName: 'Satin Verdigris',
    ringPrimary: '#34d399',
    ringSecondary: '#065f46',
    ringHighlight: '#a7f3d0',
    wellTop: '#0d221c',
    wellBottom: '#071310',
    artPrimary: '#d1fae5',
    artSecondary: '#34d399',
    artAccent: '#6ee7b7',
    glowRgba: 'rgba(52, 211, 153, 0.24)',
    badgeBg: 'rgba(16, 185, 129, 0.12)',
    badgeBorder: 'rgba(52, 211, 153, 0.34)',
    badgeText: '#6ee7b7',
    ornamentLevel: 2,
  },
  rare: {
    id: 'rare',
    label: 'Rare',
    metalName: 'Burnished Sapphire',
    ringPrimary: '#38bdf8',
    ringSecondary: '#0c4a6e',
    ringHighlight: '#bae6fd',
    wellTop: '#0d1f33',
    wellBottom: '#07101c',
    artPrimary: '#e0f2fe',
    artSecondary: '#38bdf8',
    artAccent: '#7dd3fc',
    glowRgba: 'rgba(56, 189, 248, 0.28)',
    badgeBg: 'rgba(14, 165, 233, 0.12)',
    badgeBorder: 'rgba(56, 189, 248, 0.36)',
    badgeText: '#7dd3fc',
    ornamentLevel: 3,
  },
  epic: {
    id: 'epic',
    label: 'Epic',
    metalName: 'Imperial Amethyst',
    ringPrimary: '#c084fc',
    ringSecondary: '#4c1d95',
    ringHighlight: '#f3e8ff',
    wellTop: '#1e1233',
    wellBottom: '#0e081a',
    artPrimary: '#f3e8ff',
    artSecondary: '#c084fc',
    artAccent: '#e9d5ff',
    glowRgba: 'rgba(168, 85, 247, 0.32)',
    badgeBg: 'rgba(168, 85, 247, 0.14)',
    badgeBorder: 'rgba(192, 132, 252, 0.40)',
    badgeText: '#d8b4fe',
    ornamentLevel: 4,
  },
  legendary: {
    id: 'legendary',
    label: 'Legendary',
    metalName: 'Sovereign Bullion',
    ringPrimary: '#f59e0b',
    ringSecondary: '#78350f',
    ringHighlight: '#fef3c7',
    wellTop: '#241a08',
    wellBottom: '#100b03',
    artPrimary: '#fef3c7',
    artSecondary: '#f59e0b',
    artAccent: '#fcd34d',
    glowRgba: 'rgba(245, 158, 11, 0.36)',
    badgeBg: 'rgba(245, 158, 11, 0.15)',
    badgeBorder: 'rgba(251, 191, 36, 0.45)',
    badgeText: '#fde68a',
    ornamentLevel: 5,
  },
  special_edition: {
    id: 'special_edition',
    label: 'Special Edition',
    metalName: 'Rose-Gold Seal',
    ringPrimary: '#fb7185',
    ringSecondary: '#881337',
    ringHighlight: '#ffe4e6',
    wellTop: '#281018',
    wellBottom: '#12060a',
    artPrimary: '#ffe4e6',
    artSecondary: '#fb7185',
    artAccent: '#fda4af',
    glowRgba: 'rgba(251, 113, 133, 0.38)',
    badgeBg: 'rgba(244, 63, 94, 0.15)',
    badgeBorder: 'rgba(251, 113, 133, 0.45)',
    badgeText: '#fecdd3',
    ornamentLevel: 6,
  },
};

export const LOCKED_VISUAL_PALETTE = {
  ringPrimary: '#475569',
  ringSecondary: '#1e293b',
  ringHighlight: '#64748b',
  wellTop: '#111622',
  wellBottom: '#080b12',
  artPrimary: '#64748b',
  artSecondary: '#475569',
  artAccent: '#334155',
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
