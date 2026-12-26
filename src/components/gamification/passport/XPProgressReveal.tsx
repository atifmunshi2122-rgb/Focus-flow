import React, { useEffect, useState } from 'react';
import { animate, motion } from 'motion/react';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';
import { PASSPORT_EASE } from './passportMotion.ts';

interface XPProgressRevealProps {
  level?: number;
  overallXp?: number;
  xp?: number;
  xpToNextLevel?: number;
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  compact?: boolean;
}

/**
 * Animated Overall Level & XP gauge separating:
 * - Lifetime Overall XP (never confused with current-level XP)
 * - Current-level XP / XP required for next level
 */
export const XPProgressReveal: React.FC<XPProgressRevealProps> = ({
  level,
  overallXp,
  xp,
  xpToNextLevel,
  world,
  reducedMotion,
  compact = false,
}) => {
  const pct =
    xp !== undefined && xpToNextLevel && xpToNextLevel > 0
      ? Math.min(100, Math.round((xp / xpToNextLevel) * 100))
      : null;

  const remainingXp =
    xp !== undefined && xpToNextLevel && xpToNextLevel > 0
      ? Math.max(0, xpToNextLevel - xp)
      : null;

  const [displayXp, setDisplayXp] = useState<number>(xp ?? 0);

  useEffect(() => {
    if (xp === undefined) return;
    if (reducedMotion) {
      setDisplayXp(xp);
      return;
    }
    setDisplayXp(0);
    const controls = animate(0, xp, {
      duration: 0.9,
      delay: 0.12,
      ease: PASSPORT_EASE,
      onUpdate: (latest) => setDisplayXp(Math.round(latest)),
      onComplete: () => setDisplayXp(xp),
    });
    return () => controls.stop();
  }, [xp, reducedMotion]);

  if (level === undefined) return null;

  return (
    <div
      className={`rounded-2xl border backdrop-blur-md space-y-2.5 ${compact ? 'p-3.5' : 'p-4 sm:p-5'}`}
      style={{
        background: `linear-gradient(155deg, ${world.palette.surfaceElevated}, rgba(8, 12, 28, 0.78))`,
        borderColor: world.palette.borderSubtle,
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.09)',
      }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div className="space-y-0.5">
          <span className="block font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-slate-400">
            Overall Level
          </span>
          <span className="text-xl sm:text-2xl font-black tracking-tight text-white tabular-nums">
            Lv. {level}
          </span>
        </div>

        {overallXp !== undefined && (
          <div className="text-right space-y-0.5">
            <span className="block font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
              Lifetime Overall XP
            </span>
            <span
              className="font-mono text-base sm:text-lg font-extrabold tabular-nums"
              style={{ color: world.palette.primaryAccent }}
              data-testid="passport-lifetime-xp"
            >
              {overallXp.toLocaleString()} XP
            </span>
          </div>
        )}
      </div>

      {xp !== undefined && (
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-slate-300 tabular-nums">
          <span data-testid="passport-level-xp">
            Level XP: {displayXp.toLocaleString()}
            {xpToNextLevel ? ` / ${xpToNextLevel.toLocaleString()}` : ''}
            {pct !== null ? ` (${pct}%)` : ''}
          </span>
          {remainingXp !== null && (
            <span className="text-[11px] text-slate-400">
              {remainingXp.toLocaleString()} XP to Lv.{level + 1}
            </span>
          )}
        </div>
      )}

      {pct !== null && (
        <div
          className="relative h-2.5 w-full overflow-hidden rounded-full bg-white/10"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Current level experience progress"
        >
          <motion.div
            initial={reducedMotion ? false : { scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={
              reducedMotion ? { duration: 0.01 } : { duration: 0.85, delay: 0.12, ease: PASSPORT_EASE }
            }
            className="h-full origin-left rounded-full"
            style={{
              width: `${pct}%`,
              background: `linear-gradient(90deg, ${world.palette.primaryAccent}, ${world.palette.secondaryAccent})`,
              boxShadow: `0 0 14px ${world.palette.primaryAccent}80`,
            }}
          />
          {!reducedMotion && pct > 8 && (
            <motion.div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 w-10 bg-gradient-to-r from-transparent via-white/45 to-transparent"
              animate={{ x: ['-40px', '320px'] }}
              transition={{ duration: 2.8, repeat: Infinity, repeatDelay: 2.4, ease: 'easeInOut' }}
            />
          )}
        </div>
      )}
    </div>
  );
};
