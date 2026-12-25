import React from 'react';
import type { WorldPresentationAdapter } from '../../../../features/gamification/worlds/worldRegistry.ts';
import type { RankFallbackVariant } from './RankArtworkManifest.ts';

interface RankArtworkFallbackProps {
  world: WorldPresentationAdapter;
  rankLabel: string;
  variant: RankFallbackVariant;
  size: 'sm' | 'md' | 'lg';
}

const TIER_RINGS: Record<RankFallbackVariant, number> = {
  novice: 1,
  apprentice: 1,
  adept: 2,
  elite: 2,
  master: 3,
  apex: 3,
  sovereign: 4,
};

/**
 * Original procedural SVG/CSS rank emblem fallback.
 * Rendered when future rank artwork has not been added yet or fails to load.
 * Contains zero external image requests and zero copyrighted assets.
 */
export const RankArtworkFallback: React.FC<RankArtworkFallbackProps> = ({
  world,
  rankLabel,
  variant,
  size,
}) => {
  const rings = TIER_RINGS[variant] ?? 1;
  const isHighTier = variant === 'master' || variant === 'apex' || variant === 'sovereign';
  const fontSize =
    rankLabel.length > 6
      ? size === 'lg'
        ? 'text-[10px]'
        : 'text-[8px]'
      : rankLabel.length > 2
      ? size === 'lg'
        ? 'text-xs'
        : 'text-[10px]'
      : size === 'lg'
      ? 'text-2xl'
      : size === 'md'
      ? 'text-lg'
      : 'text-sm';

  return (
    <div
      className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-2xl select-none"
      style={{
        background: `radial-gradient(circle at 30% 25%, ${world.palette.primaryAccent}33, ${world.palette.voidBg} 72%)`,
      }}
      data-rank-fallback={variant}
    >
      {/* Procedural Geometric Emblem SVG */}
      <svg
        viewBox="0 0 100 100"
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        {/* Outer metallic octagon / diamond */}
        <polygon
          points="50,6 86,26 86,74 50,94 14,74 14,26"
          fill="none"
          stroke={world.palette.primaryAccent}
          strokeOpacity={isHighTier ? '0.65' : '0.38'}
          strokeWidth={isHighTier ? '2' : '1.4'}
        />
        {rings >= 2 && (
          <polygon
            points="50,16 78,32 78,68 50,84 22,68 22,32"
            fill="none"
            stroke={world.palette.secondaryAccent}
            strokeOpacity="0.42"
            strokeWidth="1"
          />
        )}
        {rings >= 3 && (
          <circle
            cx="50"
            cy="50"
            r="33"
            fill="none"
            stroke={world.palette.primaryAccent}
            strokeOpacity="0.3"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
        )}
        {rings >= 4 && (
          <path
            d="M50 4 L54 14 L50 18 L46 14 Z M50 96 L54 86 L50 82 L46 86 Z M4 50 L14 46 L18 50 L14 54 Z M96 50 L86 46 L82 50 L86 54 Z"
            fill={world.palette.primaryAccent}
            fillOpacity="0.72"
          />
        )}
      </svg>

      {/* Center Rank Code */}
      <span
        className={`relative z-10 px-1 text-center font-black leading-tight tracking-wider ${fontSize}`}
        style={{
          color: '#F8FAFC',
          textShadow: `0 0 14px ${world.palette.primaryAccent}aa`,
        }}
      >
        {rankLabel}
      </span>
    </div>
  );
};
