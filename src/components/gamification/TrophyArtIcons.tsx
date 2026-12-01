import React, { useId } from 'react';
import type { AchievementRarity } from '../../features/gamification/types.ts';

export type TrophyArtVariant =
  | 'apex_trophy'
  | 'crystal_trophy'
  | 'gold_trophy'
  | 'silver_trophy'
  | 'blue_star_hex'
  | 'emerald_shield'
  | 'purple_crown_hex'
  | 'gold_flame_medal'
  | 'blue_bolt_hex'
  | 'purple_diamond_medal';

export function resolveTrophyArtVariant(params: {
  id: string;
  category?: string;
  rarity?: AchievementRarity;
  rewardXP?: number;
}): TrophyArtVariant {
  const { id, category, rarity = 'common', rewardXP = 0 } = params;
  const lowerId = (id || '').toLowerCase();

  // Top-tier Apex & Legendary Trophies
  if (
    rarity === 'legendary' &&
    (rewardXP >= 750 ||
      lowerId.includes('apex') ||
      lowerId.includes('century') ||
      lowerId.includes('polymath') ||
      lowerId.includes('streak_60') ||
      lowerId.includes('streak_100') ||
      lowerId.startsWith('xp_25') ||
      lowerId.startsWith('xp_50'))
  ) {
    return 'apex_trophy';
  }
  if (rarity === 'legendary') {
    return 'crystal_trophy';
  }
  if (rarity === 'epic') {
    if (category === 'streaks') return 'gold_flame_medal';
    if (category === 'tasks') return 'emerald_shield';
    if (category === 'focus') return 'blue_bolt_hex';
    if (category === 'academics') return 'purple_diamond_medal';
    if (category === 'milestones' || lowerId.startsWith('xp_')) return 'gold_trophy';
    return 'gold_trophy';
  }
  if (rarity === 'rare') {
    if (category === 'milestones' || lowerId.startsWith('xp_')) return 'purple_crown_hex';
    if (category === 'focus') return 'blue_bolt_hex';
    if (category === 'streaks') return 'gold_flame_medal';
    if (category === 'tasks') return 'emerald_shield';
    if (category === 'academics') return 'purple_diamond_medal';
    return 'silver_trophy';
  }

  // Common & Category-matched Badges
  switch (category) {
    case 'tasks':
      return 'emerald_shield';
    case 'streaks':
      return 'gold_flame_medal';
    case 'focus':
      return 'blue_bolt_hex';
    case 'academics':
      return 'purple_diamond_medal';
    case 'milestones':
      return 'purple_crown_hex';
    case 'finance':
      return 'gold_trophy';
    case 'habits':
    default:
      return 'blue_star_hex';
  }
}

export function getTrophyGlowClass(variant: TrophyArtVariant, locked?: boolean): string {
  if (locked) return 'grayscale opacity-45 brightness-75';
  switch (variant) {
    case 'apex_trophy':
      return 'drop-shadow-[0_0_10px_rgba(251,191,36,0.65)]';
    case 'crystal_trophy':
      return 'drop-shadow-[0_0_10px_rgba(167,139,250,0.65)]';
    case 'gold_trophy':
    case 'gold_flame_medal':
      return 'drop-shadow-[0_0_9px_rgba(245,158,11,0.55)]';
    case 'silver_trophy':
      return 'drop-shadow-[0_0_8px_rgba(147,197,253,0.5)]';
    case 'emerald_shield':
      return 'drop-shadow-[0_0_9px_rgba(16,185,129,0.55)]';
    case 'purple_crown_hex':
    case 'purple_diamond_medal':
      return 'drop-shadow-[0_0_9px_rgba(168,85,247,0.55)]';
    case 'blue_bolt_hex':
    case 'blue_star_hex':
    default:
      return 'drop-shadow-[0_0_9px_rgba(59,130,246,0.55)]';
  }
}

interface TrophyArtIconProps {
  variant: TrophyArtVariant;
  className?: string;
  locked?: boolean;
}

export const TrophyArtIcon: React.FC<TrophyArtIconProps> = ({
  variant,
  className = 'w-10 h-10',
  locked = false,
}) => {
  const uid = useId().replace(/:/g, '');
  const glow = getTrophyGlowClass(variant, locked);
  const cls = `${className} ${glow} shrink-0 select-none transition-transform duration-200`;

  switch (variant) {
    case 'gold_trophy':
      return (
        <svg viewBox="0 0 64 64" fill="none" className={cls} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-cup`} x1="16" y1="10" x2="48" y2="44" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="40%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#B45309" />
            </linearGradient>
            <linearGradient id={`${uid}-base`} x1="20" y1="46" x2="44" y2="58" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#334155" />
              <stop offset="100%" stopColor="#0F172A" />
            </linearGradient>
          </defs>
          {/* Laurel Wreath */}
          <path d="M17 44C10 38 9 28 13 21" stroke="#FBBF24" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
          <path d="M47 44C54 38 55 28 51 21" stroke="#FBBF24" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
          <ellipse cx="11" cy="30" rx="2.8" ry="1.4" transform="rotate(-35 11 30)" fill="#FDE047" />
          <ellipse cx="13" cy="37" rx="2.8" ry="1.4" transform="rotate(-15 13 37)" fill="#F59E0B" />
          <ellipse cx="53" cy="30" rx="2.8" ry="1.4" transform="rotate(35 53 30)" fill="#FDE047" />
          <ellipse cx="51" cy="37" rx="2.8" ry="1.4" transform="rotate(15 51 37)" fill="#F59E0B" />
          {/* Handles */}
          <path d="M21 15H15.5C13.5 15 12.5 17 13.5 19.5C14.8 22.8 18 25 21.5 25" stroke="#F59E0B" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M43 15H48.5C50.5 15 51.5 17 50.5 19.5C49.2 22.8 46 25 42.5 25" stroke="#F59E0B" strokeWidth="3.2" strokeLinecap="round" />
          {/* Cup Body */}
          <path d="M20 11H44V22C44 30.5 38.6 36.5 32 36.5C25.4 36.5 20 30.5 20 22V11Z" fill={`url(#${uid}-cup)`} stroke="#FEF08A" strokeWidth="1.2" />
          <rect x="18" y="9" width="28" height="3.5" rx="1.75" fill="#FEF08A" />
          {/* Stem */}
          <path d="M29 36.5H35L36.5 45H27.5L29 36.5Z" fill="#D97706" />
          {/* Base */}
          <path d="M21 46.5C21 45.4 21.9 44.5 23 44.5H41C42.1 44.5 43 45.4 43 46.5L45 54H19L21 46.5Z" fill={`url(#${uid}-base)`} stroke="#F59E0B" strokeWidth="1.2" />
          <rect x="27" y="47.5" width="10" height="4" rx="1" fill="#FBBF24" />
          <ellipse cx="32" cy="56.5" rx="15" ry="2.2" fill="#F59E0B" opacity="0.35" />
          {/* Center Star */}
          <path d="M32 16.5L33.9 20.5L38.3 21.1L35.1 24.2L35.9 28.5L32 26.4L28.1 28.5L28.9 24.2L25.7 21.1L30.1 20.5L32 16.5Z" fill="#FFFBEB" />
        </svg>
      );

    case 'silver_trophy':
      return (
        <svg viewBox="0 0 64 64" fill="none" className={cls} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-cup`} x1="16" y1="10" x2="48" y2="44" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#F8FAFC" />
              <stop offset="45%" stopColor="#94A3B8" />
              <stop offset="100%" stopColor="#475569" />
            </linearGradient>
            <linearGradient id={`${uid}-base`} x1="20" y1="46" x2="44" y2="58" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#1E293B" />
              <stop offset="100%" stopColor="#090E1A" />
            </linearGradient>
          </defs>
          <path d="M17 44C10 38 9 28 13 21" stroke="#93C5FD" strokeWidth="2" strokeLinecap="round" opacity="0.85" />
          <path d="M47 44C54 38 55 28 51 21" stroke="#93C5FD" strokeWidth="2" strokeLinecap="round" opacity="0.85" />
          <ellipse cx="11" cy="30" rx="2.6" ry="1.3" transform="rotate(-35 11 30)" fill="#DBEAFE" />
          <ellipse cx="53" cy="30" rx="2.6" ry="1.3" transform="rotate(35 53 30)" fill="#DBEAFE" />
          <path d="M21 15H15.5C13.5 15 12.5 17 13.5 19.5C14.8 22.8 18 25 21.5 25" stroke="#CBD5E1" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M43 15H48.5C50.5 15 51.5 17 50.5 19.5C49.2 22.8 46 25 42.5 25" stroke="#CBD5E1" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M20 11H44V22C44 30.5 38.6 36.5 32 36.5C25.4 36.5 20 30.5 20 22V11Z" fill={`url(#${uid}-cup)`} stroke="#E2E8F0" strokeWidth="1.2" />
          <rect x="18" y="9" width="28" height="3.5" rx="1.75" fill="#F1F5F9" />
          <path d="M29 36.5H35L36.5 45H27.5L29 36.5Z" fill="#64748B" />
          <path d="M21 46.5C21 45.4 21.9 44.5 23 44.5H41C42.1 44.5 43 45.4 43 46.5L45 54H19L21 46.5Z" fill={`url(#${uid}-base)`} stroke="#93C5FD" strokeWidth="1.2" />
          <rect x="27" y="47.5" width="10" height="4" rx="1" fill="#CBD5E1" />
          <ellipse cx="32" cy="56.5" rx="15" ry="2.2" fill="#60A5FA" opacity="0.35" />
          <path d="M32 16.5L33.9 20.5L38.3 21.1L35.1 24.2L35.9 28.5L32 26.4L28.1 28.5L28.9 24.2L25.7 21.1L30.1 20.5L32 16.5Z" fill="#FFFFFF" />
        </svg>
      );

    case 'crystal_trophy':
      return (
        <svg viewBox="0 0 64 64" fill="none" className={cls} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-crys`} x1="18" y1="9" x2="46" y2="39" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#E0F2FE" />
              <stop offset="38%" stopColor="#818CF8" />
              <stop offset="75%" stopColor="#9333EA" />
              <stop offset="100%" stopColor="#4C1D95" />
            </linearGradient>
          </defs>
          <path d="M16 44C9 38 9 28 13 21" stroke="#A855F7" strokeWidth="2.1" strokeLinecap="round" />
          <path d="M48 44C55 38 55 28 51 21" stroke="#A855F7" strokeWidth="2.1" strokeLinecap="round" />
          <ellipse cx="11" cy="31" rx="2.7" ry="1.4" transform="rotate(-35 11 31)" fill="#C084FC" />
          <ellipse cx="53" cy="31" rx="2.7" ry="1.4" transform="rotate(35 53 31)" fill="#C084FC" />
          <path d="M20 15H15C13 15 12 17.2 13.5 20C14.8 22.8 18 25 21 25" stroke="#A5B4FC" strokeWidth="3" strokeLinecap="round" />
          <path d="M44 15H49C51 15 52 17.2 50.5 20C49.2 22.8 46 25 43 25" stroke="#A5B4FC" strokeWidth="3" strokeLinecap="round" />
          {/* Faceted Crystal Cup */}
          <polygon points="19,10 45,10 43,25 36,36 28,36 21,25" fill={`url(#${uid}-crys)`} stroke="#E0E7FF" strokeWidth="1.2" />
          <polygon points="19,10 32,10 27,25 21,25" fill="#FFFFFF" opacity="0.22" />
          <polygon points="32,10 45,10 43,25 37,25" fill="#38BDF8" opacity="0.22" />
          <path d="M29 36H35L37 45H27L29 36Z" fill="#7C3AED" />
          <path d="M21 46.5C21 45.4 21.9 44.5 23 44.5H41C42.1 44.5 43 45.4 43 46.5L45 54H19L21 46.5Z" fill="#1E1B4B" stroke="#A855F7" strokeWidth="1.2" />
          <rect x="27" y="47.5" width="10" height="4" rx="1" fill="#C4B5FD" />
          <ellipse cx="32" cy="56.5" rx="15" ry="2.2" fill="#A855F7" opacity="0.4" />
          <path d="M32 16L34 20L38.3 20.6L35.1 23.7L35.9 28L32 25.9L28.1 28L28.9 23.7L25.7 20.6L30 20L32 16Z" fill="#F8FAFC" />
        </svg>
      );

    case 'apex_trophy':
      return (
        <svg viewBox="0 0 64 64" fill="none" className={cls} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-prism`} x1="18" y1="14" x2="46" y2="40" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FDE047" />
              <stop offset="32%" stopColor="#FB7185" />
              <stop offset="65%" stopColor="#A855F7" />
              <stop offset="100%" stopColor="#22D3EE" />
            </linearGradient>
          </defs>
          {/* Orbiting Gold Energy Ring */}
          <ellipse cx="32" cy="32" rx="25" ry="9" transform="rotate(-14 32 32)" stroke="#FDE047" strokeWidth="1.6" opacity="0.65" />
          {/* Royal Crown */}
          <path d="M24 12L26.5 6.5L32 9.5L37.5 6.5L40 12H24Z" fill="#FACC15" stroke="#FEF08A" strokeWidth="1" />
          <circle cx="32" cy="9.5" r="1.4" fill="#38BDF8" />
          {/* Handles */}
          <path d="M21 17H15.5C13.5 17 12.5 19 13.5 21.5C14.8 24.5 18 26.5 21.5 26.5" stroke="#FBBF24" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M43 17H48.5C50.5 17 51.5 19 50.5 21.5C49.2 24.5 46 26.5 42.5 26.5" stroke="#FBBF24" strokeWidth="3.2" strokeLinecap="round" />
          {/* Prismatic Cup */}
          <path d="M20 13.5H44V24C44 32 38.6 38 32 38C25.4 38 20 32 20 24V13.5Z" fill={`url(#${uid}-prism)`} stroke="#FEF08A" strokeWidth="1.3" />
          <path d="M29 38H35L36.5 46H27.5L29 38Z" fill="#F59E0B" />
          <path d="M21 47.5C21 46.4 21.9 45.5 23 45.5H41C42.1 45.5 43 46.4 43 47.5L45 55H19L21 47.5Z" fill="#0F172A" stroke="#FACC15" strokeWidth="1.4" />
          <path d="M28.5 52L30 48.5L32 50L34 48.5L35.5 52H28.5Z" fill="#FDE047" />
          <ellipse cx="32" cy="57.5" rx="16" ry="2.2" fill="#FBBF24" opacity="0.45" />
          <path d="M32 18.5L33.9 22.5L38.3 23.1L35.1 26.2L35.9 30.5L32 28.4L28.1 30.5L28.9 26.2L25.7 23.1L30.1 22.5L32 18.5Z" fill="#FEF08A" stroke="#FFFFFF" strokeWidth="0.8" />
        </svg>
      );

    case 'emerald_shield':
      return (
        <svg viewBox="0 0 64 64" fill="none" className={cls} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-em`} x1="14" y1="8" x2="50" y2="54" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#6EE7B7" />
              <stop offset="50%" stopColor="#10B981" />
              <stop offset="100%" stopColor="#047857" />
            </linearGradient>
          </defs>
          <path d="M14 47C8 41 7 31 11 24" stroke="#34D399" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
          <path d="M50 47C56 41 57 31 53 24" stroke="#34D399" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
          <path d="M32 8L50 15V31C50 43 42 52 32 56C22 52 14 43 14 31V15L32 8Z" fill={`url(#${uid}-em)`} stroke="#A7F3D0" strokeWidth="2" />
          <path d="M32 12L46 17.5V30.5C46 40 39.8 47.5 32 51C24.2 47.5 18 40 18 30.5V17.5L32 12Z" fill="#064E3B" opacity="0.32" />
          <path d="M23.5 31.5L29.5 37.5L41.5 25" stroke="#ECFDF5" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'gold_flame_medal':
      return (
        <svg viewBox="0 0 64 64" fill="none" className={cls} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-ring`} x1="14" y1="8" x2="50" y2="44" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="50%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#B45309" />
            </linearGradient>
            <linearGradient id={`${uid}-fl`} x1="32" y1="15" x2="32" y2="39" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="55%" stopColor="#F97316" />
              <stop offset="100%" stopColor="#DC2626" />
            </linearGradient>
          </defs>
          {/* Crimson Ribbons */}
          <path d="M23 41L18 57L26 53L30 57L31 44Z" fill="#E11D48" />
          <path d="M41 41L46 57L38 53L34 57L33 44Z" fill="#BE123C" />
          {/* Gold Medal */}
          <circle cx="32" cy="27" r="18.5" fill={`url(#${uid}-ring)`} stroke="#FEF08A" strokeWidth="1.8" />
          <circle cx="32" cy="27" r="14" fill="#451A03" opacity="0.65" />
          {/* Flame */}
          <path d="M32.5 15.5C32.5 15.5 39.5 21 39.5 28.2C39.5 33.1 36.2 36.8 32 36.8C27.8 36.8 24.5 33.4 24.5 28.8C24.5 25.5 26.5 22.8 28.2 21.5C28 23.6 29.2 24.8 30.2 24.8C29.7 21.2 31.2 17.5 32.5 15.5Z" fill={`url(#${uid}-fl)`} />
          <path d="M32 25.5C34 27.6 35 29.6 35 31.6C35 33.6 33.7 35 32 35C30.3 35 29 33.6 29 31.6C29 29.8 30.2 27.5 32 25.5Z" fill="#FEF9C3" />
        </svg>
      );

    case 'purple_crown_hex':
      return (
        <svg viewBox="0 0 64 64" fill="none" className={cls} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-phex`} x1="14" y1="8" x2="50" y2="48" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#D8B4FE" />
              <stop offset="50%" stopColor="#9333EA" />
              <stop offset="100%" stopColor="#581C87" />
            </linearGradient>
          </defs>
          <path d="M23 42L17 57L26 53L30 57L31 44Z" fill="#7E22CE" />
          <path d="M41 42L47 57L38 53L34 57L33 44Z" fill="#6B21A8" />
          <polygon points="32,7 49,17 49,37 32,47 15,37 15,17" fill={`url(#${uid}-phex)`} stroke="#E9D5FF" strokeWidth="2" strokeLinejoin="round" />
          <polygon points="32,11.5 45,19 45,35 32,42.5 19,35 19,19" fill="#3B0764" opacity="0.45" />
          <path d="M22 33L24 21L29 26.5L32 19.5L35 26.5L40 21L42 33H22Z" fill="#F3E8FF" stroke="#FFFFFF" strokeWidth="1" strokeLinejoin="round" />
        </svg>
      );

    case 'blue_bolt_hex':
      return (
        <svg viewBox="0 0 64 64" fill="none" className={cls} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-bhex`} x1="14" y1="8" x2="50" y2="48" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#7DD3FC" />
              <stop offset="50%" stopColor="#2563EB" />
              <stop offset="100%" stopColor="#1E3A8A" />
            </linearGradient>
          </defs>
          <path d="M23 42L17 57L26 53L30 57L31 44Z" fill="#1D4ED8" />
          <path d="M41 42L47 57L38 53L34 57L33 44Z" fill="#1E40AF" />
          <polygon points="32,7 49,17 49,37 32,47 15,37 15,17" fill={`url(#${uid}-bhex)`} stroke="#BAE6FD" strokeWidth="2" strokeLinejoin="round" />
          <polygon points="32,11.5 45,19 45,35 32,42.5 19,35 19,19" fill="#0C4A6E" opacity="0.45" />
          <path d="M35 15L23.5 29H31.5L29 39L40.5 25H32.5L35 15Z" fill="#E0F2FE" stroke="#FFFFFF" strokeWidth="1" strokeLinejoin="round" />
        </svg>
      );

    case 'purple_diamond_medal':
      return (
        <svg viewBox="0 0 64 64" fill="none" className={cls} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-dm`} x1="16" y1="8" x2="48" y2="46" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#C4B5FD" />
              <stop offset="50%" stopColor="#6366F1" />
              <stop offset="100%" stopColor="#4C1D95" />
            </linearGradient>
          </defs>
          <path d="M23 42L17 57L26 53L30 57L31 44Z" fill="#6D28D9" />
          <path d="M41 42L47 57L38 53L34 57L33 44Z" fill="#5B21B6" />
          <circle cx="32" cy="27" r="18.5" fill={`url(#${uid}-dm)`} stroke="#DDD6FE" strokeWidth="1.8" />
          <circle cx="32" cy="27" r="14" fill="#1E1B4B" opacity="0.55" />
          {/* Faceted Diamond */}
          <polygon points="25,19 39,19 43,25.5 32,37 21,25.5" fill="#A5B4FC" stroke="#FFFFFF" strokeWidth="1.2" strokeLinejoin="round" />
          <polygon points="25,19 32,25.5 21,25.5" fill="#FFFFFF" opacity="0.45" />
          <polygon points="32,25.5 39,19 43,25.5" fill="#E0E7FF" opacity="0.35" />
          <polygon points="21,25.5 32,25.5 32,37" fill="#818CF8" opacity="0.5" />
        </svg>
      );

    case 'blue_star_hex':
    default:
      return (
        <svg viewBox="0 0 64 64" fill="none" className={cls} aria-hidden="true">
          <defs>
            <linearGradient id={`${uid}-shex`} x1="14" y1="8" x2="50" y2="48" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#93C5FD" />
              <stop offset="50%" stopColor="#3B82F6" />
              <stop offset="100%" stopColor="#1D4ED8" />
            </linearGradient>
          </defs>
          <path d="M23 42L17 57L26 53L30 57L31 44Z" fill="#2563EB" />
          <path d="M41 42L47 57L38 53L34 57L33 44Z" fill="#1D4ED8" />
          <polygon points="32,7 49,17 49,37 32,47 15,37 15,17" fill={`url(#${uid}-shex)`} stroke="#DBEAFE" strokeWidth="2" strokeLinejoin="round" />
          <polygon points="32,11.5 45,19 45,35 32,42.5 19,35 19,19" fill="#1E3A8A" opacity="0.45" />
          <path d="M32 16.5L34.7 22.1L40.9 23L36.4 27.3L37.5 33.5L32 30.5L26.5 33.5L27.6 27.3L23.1 23L29.3 22.1L32 16.5Z" fill="#EFF6FF" stroke="#FFFFFF" strokeWidth="1" strokeLinejoin="round" />
        </svg>
      );
  }
};
