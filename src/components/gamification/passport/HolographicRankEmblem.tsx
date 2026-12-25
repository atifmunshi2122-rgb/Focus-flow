import React from 'react';
import { motion } from 'motion/react';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';

interface HolographicRankEmblemProps {
  rankCode?: string;
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  size?: 'sm' | 'md' | 'lg';
  animatedEntrance?: boolean;
}

function resolveRankMetalPalette(rankCode: string | undefined, world: WorldPresentationAdapter) {
  const code = (rankCode || 'E').toUpperCase();
  if (code.includes('MONARCH') || code.includes('LORD') || code.includes('LEGEND') || code.includes('SAGE') || code === 'S') {
    return {
      rim: world.palette.goldAccent,
      core: world.palette.primaryAccent,
      glow: `${world.palette.goldAccent}66`,
      tierLabel: code,
    };
  }
  if (code === 'A' || code === 'B' || code.includes('SPECIAL') || code.includes('ELITE')) {
    return {
      rim: world.palette.secondaryAccent,
      core: world.palette.primaryAccent,
      glow: `${world.palette.secondaryAccent}55`,
      tierLabel: code,
    };
  }
  return {
    rim: world.palette.primaryAccent,
    core: world.palette.secondaryAccent,
    glow: `${world.palette.primaryAccent}4d`,
    tierLabel: code,
  };
}

const SIZE_MAP = {
  sm: { box: 'h-14 w-14', text: 'text-sm', ring: 56 },
  md: { box: 'h-20 w-20', text: 'text-xl', ring: 80 },
  lg: { box: 'h-24 w-24 sm:h-28 sm:w-28', text: 'text-2xl sm:text-3xl', ring: 112 },
};

/**
 * Original geometric metallic Hunter Rank Crest with orbital energy rings.
 * Adapts to actual configured rank code & active world colors.
 */
export const HolographicRankEmblem: React.FC<HolographicRankEmblemProps> = ({
  rankCode = 'E',
  world,
  reducedMotion,
  size = 'lg',
  animatedEntrance = false,
}) => {
  const metal = resolveRankMetalPalette(rankCode, world);
  const dim = SIZE_MAP[size];
  const displayRank =
    metal.tierLabel.length > 7 ? `${metal.tierLabel.slice(0, 6)}` : metal.tierLabel;

  return (
    <motion.div
      initial={
        animatedEntrance && !reducedMotion ? { opacity: 0, scale: 0.72, rotate: -12 } : false
      }
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      transition={
        reducedMotion
          ? { duration: 0.01 }
          : { duration: 0.55, ease: [0.22, 1, 0.36, 1] }
      }
      className={`relative grid place-items-center shrink-0 select-none ${dim.box}`}
      style={{
        filter: `drop-shadow(0 0 18px ${metal.glow})`,
      }}
    >
      {/* Outer Orbital Ring */}
      <motion.svg
        viewBox="0 0 100 100"
        aria-hidden="true"
        className="absolute inset-0 h-full w-full"
        animate={reducedMotion ? undefined : { rotate: 360 }}
        transition={
          reducedMotion ? undefined : { duration: 22, repeat: Infinity, ease: 'linear' }
        }
      >
        <circle
          cx="50"
          cy="50"
          r="46"
          fill="none"
          stroke={metal.rim}
          strokeWidth="1.2"
          strokeDasharray="16 7 4 7"
          strokeOpacity="0.72"
        />
        <circle
          cx="50"
          cy="50"
          r="40"
          fill="none"
          stroke={metal.core}
          strokeWidth="0.9"
          strokeDasharray="4 8"
          strokeOpacity="0.55"
        />
      </motion.svg>

      {/* Beveled Original Crest Shield SVG */}
      <svg viewBox="0 0 100 100" aria-hidden="true" className="relative z-10 h-[78%] w-[78%]">
        <defs>
          <linearGradient id={`crest-grad-${world.worldId}-${size}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={metal.rim} stopOpacity="0.95" />
            <stop offset="50%" stopColor="#F8FAFC" stopOpacity="0.88" />
            <stop offset="100%" stopColor={metal.core} stopOpacity="0.92" />
          </linearGradient>
          <linearGradient id={`crest-fill-${world.worldId}-${size}`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={world.palette.voidBg} stopOpacity="0.96" />
            <stop offset="100%" stopColor={metal.core} stopOpacity="0.26" />
          </linearGradient>
        </defs>
        <polygon
          points="50,6 88,24 88,64 50,94 12,64 12,24"
          fill={`url(#crest-fill-${world.worldId}-${size})`}
          stroke={`url(#crest-grad-${world.worldId}-${size})`}
          strokeWidth="2.8"
        />
        <polygon
          points="50,15 80,29 80,60 50,85 20,60 20,29"
          fill="none"
          stroke={metal.rim}
          strokeOpacity="0.38"
          strokeWidth="1.1"
        />
      </svg>

      {/* Center Rank Glyphs */}
      <div className="relative z-20 flex flex-col items-center justify-center leading-none">
        <span
          className={`font-black tracking-tight text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)] ${dim.text}`}
        >
          {displayRank}
        </span>
        {size !== 'sm' && (
          <span
            className="mt-0.5 font-mono text-[8px] font-bold uppercase tracking-[0.22em]"
            style={{ color: metal.rim }}
          >
            RANK
          </span>
        )}
      </div>
    </motion.div>
  );
};
