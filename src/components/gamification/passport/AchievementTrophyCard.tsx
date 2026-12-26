import React from 'react';
import { motion } from 'motion/react';
import type { PassportRarity, PublicAchievement } from '../../../features/achievement-passport/types.ts';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';
import { PASSPORT_EASE } from './passportMotion.ts';

interface AchievementTrophyCardProps {
  achievement: PublicAchievement;
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  index?: number;
  compact?: boolean;
}

const RARITY_THEME: Record<
  PassportRarity,
  { badge: string; border: string; glow: string; metalStart: string; metalEnd: string }
> = {
  common: {
    badge: 'text-slate-200 border-slate-400/35 bg-slate-500/15',
    border: 'rgba(148, 163, 184, 0.25)',
    glow: 'from-slate-400/10 to-transparent',
    metalStart: '#CBD5E1',
    metalEnd: '#64748B',
  },
  uncommon: {
    badge: 'text-emerald-200 border-emerald-400/40 bg-emerald-500/15',
    border: 'rgba(52, 211, 153, 0.34)',
    glow: 'from-emerald-400/16 to-transparent',
    metalStart: '#6EE7B7',
    metalEnd: '#059669',
  },
  rare: {
    badge: 'text-sky-200 border-sky-400/45 bg-sky-500/15',
    border: 'rgba(56, 189, 248, 0.42)',
    glow: 'from-sky-400/20 to-transparent',
    metalStart: '#7DD3FC',
    metalEnd: '#0284C7',
  },
  epic: {
    badge: 'text-violet-200 border-violet-400/50 bg-violet-500/20',
    border: 'rgba(167, 139, 250, 0.48)',
    glow: 'from-violet-400/24 to-transparent',
    metalStart: '#DDD6FE',
    metalEnd: '#7C3AED',
  },
  legendary: {
    badge: 'text-amber-200 border-amber-400/55 bg-amber-500/20',
    border: 'rgba(251, 191, 36, 0.56)',
    glow: 'from-amber-400/28 to-transparent',
    metalStart: '#FEF08A',
    metalEnd: '#D97706',
  },
  mythic: {
    badge: 'text-rose-200 border-rose-400/60 bg-rose-500/20',
    border: 'rgba(244, 63, 94, 0.6)',
    glow: 'from-rose-400/30 to-transparent',
    metalStart: '#FECDD3',
    metalEnd: '#E11D48',
  },
  divine: {
    badge: 'text-cyan-100 border-cyan-300/70 bg-cyan-400/20',
    border: 'rgba(103, 232, 249, 0.72)',
    glow: 'from-cyan-300/35 to-transparent',
    metalStart: '#E0F2FE',
    metalEnd: '#06B6D4',
  },
};

const OriginalTrophyEmblem: React.FC<{ rarity: PassportRarity; uidKey: string }> = ({
  rarity,
  uidKey,
}) => {
  const theme = RARITY_THEME[rarity] ?? RARITY_THEME.common;
  const gradId = `trophy-${uidKey.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className="h-9 w-9 shrink-0">
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={theme.metalStart} />
          <stop offset="100%" stopColor={theme.metalEnd} />
        </linearGradient>
      </defs>
      <polygon
        points="24,3 42,13 42,35 24,45 6,35 6,13"
        fill="rgba(6, 10, 24, 0.85)"
        stroke={`url(#${gradId})`}
        strokeWidth="2.2"
      />
      <path
        d="M17 17h14v5c0 4.2-3.1 7.6-7 7.6S17 26.2 17 22v-5zm-3.5 1.8H17v3.6c-2.2-.3-3.5-1.5-3.5-3.6zm21 0H31v3.6c2.2-.3 3.5-1.5 3.5-3.6zM21.5 31h5v3h-5v-3zm-3 3.5h11v2h-11v-2z"
        fill={`url(#${gradId})`}
      />
    </svg>
  );
};

/**
 * Trophy plaque card with original rarity crest, configured rarity styling,
 * staggered reveal, and truthful unlock month ("Date not recorded" when absent).
 */
export const AchievementTrophyCard: React.FC<AchievementTrophyCardProps> = ({
  achievement,
  world,
  reducedMotion,
  index = 0,
  compact = false,
}) => {
  const rarityStyle = RARITY_THEME[achievement.rarity] ?? RARITY_THEME.common;

  return (
    <motion.article
      initial={reducedMotion ? false : { opacity: 0, y: 14, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={
        reducedMotion
          ? { duration: 0.01 }
          : { duration: 0.36, delay: Math.min(index * 0.055, 0.42), ease: PASSPORT_EASE }
      }
      whileHover={reducedMotion ? undefined : { y: -2 }}
      className={`relative overflow-hidden rounded-2xl border bg-gradient-to-br ${rarityStyle.glow} backdrop-blur-xl ${
        compact ? 'p-3' : 'p-4'
      }`}
      style={{
        backgroundColor: world.palette.surfaceGlass,
        borderColor: rarityStyle.border,
        boxShadow: '0 10px 28px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
      }}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          {!compact && <OriginalTrophyEmblem rarity={achievement.rarity} uidKey={achievement.id} />}
          <div className="min-w-0">
            <span
              className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest ${rarityStyle.badge}`}
            >
              {achievement.rarity}
            </span>
            <h3
              className={`mt-1.5 font-bold text-white leading-snug ${
                compact ? 'text-xs' : 'text-sm sm:text-base'
              }`}
            >
              {achievement.title}
            </h3>
          </div>
        </div>
        <span className="shrink-0 font-mono text-[10px] text-slate-400 pt-0.5">
          {achievement.unlockedAtMonth || 'Date not recorded'}
        </span>
      </div>

      {!compact && achievement.description && (
        <p className="mt-2.5 text-xs sm:text-sm leading-relaxed text-slate-300">
          {achievement.description}
        </p>
      )}
    </motion.article>
  );
};
