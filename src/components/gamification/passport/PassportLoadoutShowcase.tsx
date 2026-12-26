import React from 'react';
import { motion } from 'motion/react';
import { Palette, Sparkles } from 'lucide-react';
import type { AchievementPassportSnapshot } from '../../../features/achievement-passport/types.ts';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';
import { PASSPORT_EASE } from './passportMotion.ts';

interface PassportLoadoutShowcaseProps {
  snapshot: AchievementPassportSnapshot;
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  compact?: boolean;
}

/**
 * Pure presentation showcase for real server-synced Unified Skills & owned Cosmetics.
 * Omits cleanly when neither array is present in the published snapshot.
 */
export const PassportLoadoutShowcase: React.FC<PassportLoadoutShowcaseProps> = ({
  snapshot,
  world,
  reducedMotion,
  compact = false,
}) => {
  const skills = snapshot.unlockedSkills;
  const cosmetics = snapshot.ownedCosmetics;
  const hasSkills = Array.isArray(skills) && skills.length > 0;
  const hasCosmetics = Array.isArray(cosmetics) && cosmetics.length > 0;

  if (!hasSkills && !hasCosmetics) return null;

  return (
    <motion.section
      initial={reducedMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reducedMotion ? { duration: 0.01 } : { duration: 0.4, ease: PASSPORT_EASE }}
      aria-label="Skill and Cosmetic Showcase"
      className={`rounded-3xl border border-white/12 bg-slate-900/55 backdrop-blur-xl ${
        compact ? 'p-4 space-y-3' : 'p-6 sm:p-7 space-y-5'
      }`}
    >
      <div>
        <p
          className="font-mono text-[10px] font-bold uppercase tracking-[0.22em]"
          style={{ color: world.palette.primaryAccent }}
        >
          LOADOUT VAULT
        </p>
        <h2 className="mt-0.5 flex items-center gap-2 text-lg font-bold tracking-tight text-white">
          <Sparkles className="h-5 w-5" style={{ color: world.palette.primaryAccent }} />
          Skills &amp; Cosmetics
        </h2>
      </div>

      <div className={`grid gap-4 ${hasSkills && hasCosmetics && !compact ? 'lg:grid-cols-2' : 'grid-cols-1'}`}>
        {hasSkills && (
          <div className="space-y-2.5">
            <h3 className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
              Unlocked Skills ({skills!.length})
            </h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {skills!.map((sk) => (
                <div
                  key={sk.id}
                  className="rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-xs space-y-0.5"
                >
                  <div className="font-bold text-white truncate">{sk.name}</div>
                  <div className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                    {sk.branch} · {sk.rarity}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {hasCosmetics && (
          <div className="space-y-2.5">
            <h3 className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
              <Palette className="h-3.5 w-3.5" style={{ color: world.palette.secondaryAccent }} />
              Owned Cosmetics ({cosmetics!.length})
            </h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {cosmetics!.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-white truncate">{c.name}</div>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                      {c.slot}
                    </div>
                  </div>
                  {c.equipped && (
                    <span className="shrink-0 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[9px] font-bold uppercase text-emerald-200">
                      Equipped
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </motion.section>
  );
};
