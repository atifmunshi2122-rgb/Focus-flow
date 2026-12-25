import React, { useEffect, useState } from 'react';
import { animate, motion } from 'motion/react';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';
import { PASSPORT_EASE } from './passportMotion.ts';

interface XPProgressRevealProps {
  level?: number;
  xp?: number;
  xpToNextLevel?: number;
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  compact?: boolean;
}

/**
 * Animated XP bar & level gauge that fills smoothly to the real verified value
 * and illuminates with a restrained holographic sheen.
 */
export const XPProgressReveal: React.FC<XPProgressRevealProps> = ({
  level,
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

  const [displayXp, setDisplayXp] = useState<number>(xp ?? 0);

  useEffect(() => {
    if (xp === undefined) return;
    if (reducedMotion) {
      setDisplayXp(xp);
      return;
    }
    setDisplayXp(0);
    const controls = animate(0, xp, {
      duration: 0.95,
      delay: 0.15,
      ease: PASSPORT_EASE,
      onUpdate: (latest) => setDisplayXp(Math.round(latest)),
      onComplete: () => setDisplayXp(xp),
    });
    return () => controls.stop();
  }, [xp, reducedMotion]);

  if (level === undefined) return null;

  return (
    <div
      className={`rounded-2xl border backdrop-blur-md ${compact ? 'p-3.5' : 'p-4 sm:p-5 min-w-[230px]'}`}
      style={{
        background: `linear-gradient(155deg, ${world.palette.surfaceElevated}, rgba(8, 12, 28, 0.72))`,
        borderColor: world.palette.borderSubtle,
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08)',
      }}
    >
      <div className="flex items-baseline justify-between gap-4">
        <span className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-slate-400">
          Combat Level
        </span>
        <span className="text-xl sm:text-2xl font-black tracking-tight text-white tabular-nums">
          Lv. {level}
        </span>
      </div>

      {xp !== undefined && (
        <p className="mt-1 font-mono text-xs text-slate-300 tabular-nums">
          {displayXp.toLocaleString()} XP
          {xpToNextLevel ? ` / ${xpToNextLevel.toLocaleString()} XP` : ''}
          {pct !== null ? ` (${pct}%)` : ''}
        </p>
      )}

      {pct !== null && (
        <div
          className="relative mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-white/10"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Level experience progress"
        >
          <motion.div
            initial={reducedMotion ? false : { scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={
              reducedMotion ? { duration: 0.01 } : { duration: 0.9, delay: 0.15, ease: PASSPORT_EASE }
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
              animate={{ x: ['-40px', '280px'] }}
              transition={{ duration: 2.8, repeat: Infinity, repeatDelay: 2.4, ease: 'easeInOut' }}
            />
          )}
        </div>
      )}
    </div>
  );
};
