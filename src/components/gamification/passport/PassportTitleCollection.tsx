import React from 'react';
import { motion } from 'motion/react';
import { Crown, Sparkles } from 'lucide-react';
import type {
  AchievementPassportSnapshot,
  PassportRarity,
} from '../../../features/achievement-passport/types.ts';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';
import { PASSPORT_EASE } from './passportMotion.ts';

interface PassportTitleCollectionProps {
  snapshot: AchievementPassportSnapshot;
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  compact?: boolean;
}

const RARITY_STYLES: Record<PassportRarity, string> = {
  common: 'border-slate-400/30 bg-slate-500/10 text-slate-200',
  uncommon: 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200',
  rare: 'border-sky-400/40 bg-sky-500/12 text-sky-200',
  epic: 'border-violet-400/45 bg-violet-500/15 text-violet-200',
  legendary: 'border-amber-400/50 bg-amber-500/15 text-amber-200',
  mythic: 'border-rose-400/55 bg-rose-500/15 text-rose-200',
  divine: 'border-cyan-300/65 bg-cyan-400/15 text-cyan-100',
};

/**
 * Pure presentation component for earned Hunter Titles (strictly separated from Achievements).
 */
export const PassportTitleCollection: React.FC<PassportTitleCollectionProps> = ({
  snapshot,
  world,
  reducedMotion,
  compact = false,
}) => {
  const titles = snapshot.titles;
  if (!Array.isArray(titles)) return null;

  return (
    <motion.section
      initial={reducedMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reducedMotion ? { duration: 0.01 } : { duration: 0.4, ease: PASSPORT_EASE }}
      aria-label="Title Collection"
      className={`rounded-3xl border border-white/12 bg-slate-900/55 backdrop-blur-xl ${
        compact ? 'p-4 space-y-3' : 'p-6 sm:p-7 space-y-5'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p
            className="font-mono text-[10px] font-bold uppercase tracking-[0.22em]"
            style={{ color: world.palette.secondaryAccent }}
          >
            HONORIFIC REGISTRY
          </p>
          <h2 className="mt-0.5 flex items-center gap-2 text-lg font-bold tracking-tight text-white">
            <Crown className="h-5 w-5" style={{ color: world.palette.goldAccent }} />
            Title Collection ({titles.length})
          </h2>
        </div>
        {snapshot.equippedTitle && (
          <span
            className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-white"
            style={{
              borderColor: world.palette.borderActive,
              backgroundColor: `${world.palette.primaryAccent}20`,
            }}
          >
            <Sparkles className="h-3 w-3" style={{ color: world.palette.primaryAccent }} />
            Equipped: {snapshot.equippedTitle}
          </span>
        )}
      </div>

      {titles.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/12 bg-black/20 p-5 text-center text-xs text-slate-400">
          No unlocked Hunter titles published yet.
        </div>
      ) : (
        <div className={`grid gap-2.5 ${compact ? 'grid-cols-1' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
          {titles.map((t) => {
            const styleClass = RARITY_STYLES[t.rarity] ?? RARITY_STYLES.common;
            return (
              <motion.div
                key={t.id}
                whileHover={reducedMotion ? undefined : { y: -4, rotateX: 3 }}
                transition={{ duration: 0.25, ease: PASSPORT_EASE }}
                className={`relative overflow-hidden rounded-2xl border p-4 space-y-1.5 backdrop-blur-xl ${
                  t.equipped ? 'ring-1 ring-amber-300/60 sm:col-span-2 lg:col-span-1' : ''
                }`}
                style={{
                  borderColor: t.equipped ? world.palette.goldAccent : 'rgba(255,255,255,0.12)',
                  background: t.equipped
                    ? `linear-gradient(145deg, ${world.palette.primaryAccent}22, rgba(6,10,24,0.78) 55%, ${world.palette.goldAccent}18)`
                    : 'linear-gradient(145deg, rgba(15,23,42,0.72), rgba(6,10,24,0.62))',
                  boxShadow: t.equipped
                    ? `0 14px 34px rgba(0,0,0,0.48), 0 0 24px ${world.palette.goldAccent}22, inset 0 1px 0 rgba(255,255,255,0.16)`
                    : '0 8px 22px rgba(0,0,0,0.32), inset 0 1px 0 rgba(255,255,255,0.08)',
                  transformStyle: 'preserve-3d',
                }}
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] opacity-75"
                  style={{
                    background: t.equipped
                      ? `linear-gradient(90deg, transparent, ${world.palette.goldAccent}, ${world.palette.primaryAccent}, transparent)`
                      : `linear-gradient(90deg, transparent, ${world.palette.secondaryAccent}99, transparent)`,
                  }}
                />
                <div className="flex items-center justify-between gap-2">
                  <span className={`inline-block rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest ${styleClass}`}>
                    {t.rarity}
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {t.equipped ? 'EQUIPPED' : t.unlockedAtMonth || 'Date not recorded'}
                  </span>
                </div>
                <div className="text-sm font-bold text-white truncate">{t.label}</div>
                {t.requirement && (
                  <p className="text-[11px] text-slate-400 line-clamp-2">{t.requirement}</p>
                )}
              </motion.div>
            );
          })}
        </div>
      )}
    </motion.section>
  );
};
