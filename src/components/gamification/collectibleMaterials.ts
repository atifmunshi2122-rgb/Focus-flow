import type { AchievementRarity } from '../../features/gamification/types.ts';

export interface CollectibleMaterialSpec {
  materialName: string;
  cardSurfaceClass: string;
  iconFrameClass: string;
}

/**
 * Luxury Collectible Material System for existing achievements.
 * Maps canonical rarity tiers to physical-inspired glass & metallic surfaces
 * without modifying RPG calculations or unlock conditions.
 */
export const COLLECTIBLE_MATERIALS: Record<AchievementRarity, CollectibleMaterialSpec> = {
  common: {
    materialName: 'Brushed Platinum',
    cardSurfaceClass:
      'border-slate-300/20 bg-gradient-to-br from-[#131A2D] via-[#0B1020] to-[#080C18] shadow-[0_10px_28px_-14px_rgba(148,163,184,0.28),inset_0_1px_0_rgba(255,255,255,0.08)]',
    iconFrameClass:
      'bg-gradient-to-b from-slate-300/15 to-[#0B1020] border-slate-300/30',
  },
  rare: {
    materialName: 'Sapphire Glass',
    cardSurfaceClass:
      'border-[#3B82F6]/35 bg-gradient-to-br from-[#0F1B38] via-[#0B1022] to-[#070B18] shadow-[0_12px_32px_-12px_rgba(59,130,246,0.38),inset_0_1px_0_rgba(34,211,238,0.16)]',
    iconFrameClass:
      'bg-gradient-to-b from-[#3B82F6]/20 to-[#0B1020] border-[#22D3EE]/35',
  },
  epic: {
    materialName: 'Amethyst Crystal',
    cardSurfaceClass:
      'border-[#8B5CF6]/40 bg-gradient-to-br from-[#191236] via-[#0E1025] to-[#080B18] shadow-[0_14px_34px_-12px_rgba(139,92,246,0.45),inset_0_1px_0_rgba(196,181,253,0.18)]',
    iconFrameClass:
      'bg-gradient-to-b from-[#8B5CF6]/22 to-[#0B1020] border-[#C4B5FD]/40',
  },
  legendary: {
    materialName: 'Brushed Gold',
    cardSurfaceClass:
      'border-amber-400/45 bg-gradient-to-br from-[#241A0E] via-[#12101E] to-[#080B16] shadow-[0_16px_38px_-12px_rgba(245,158,11,0.42),inset_0_1px_0_rgba(253,230,138,0.22)]',
    iconFrameClass:
      'bg-gradient-to-b from-amber-500/20 to-[#0B1020] border-amber-400/45',
  },
};

export const IRIDESCENT_TITANIUM_ACCENT =
  'border-cyan-300/35 bg-gradient-to-br from-[#121B33] via-[#14102E] to-[#091522] shadow-[inset_0_1px_0_rgba(34,211,238,0.2)]';
