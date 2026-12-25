import React from 'react';
import type { WorldPresentationAdapter } from '../../../../features/gamification/worlds/worldRegistry.ts';
import type { RankArtworkManifestEntry } from './RankArtworkManifest.ts';
import { RankArtworkLoader } from './RankArtworkLoader.tsx';

interface RankArtworkFrameProps {
  entry: RankArtworkManifestEntry;
  world: WorldPresentationAdapter;
  displayLabel?: string;
  size?: 'sm' | 'md' | 'lg';
  reducedMotion?: boolean;
  subtle?: boolean;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-14 w-14',
  md: 'h-20 w-20 sm:h-24 sm:w-24',
  lg: 'h-24 w-24 sm:h-28 sm:w-28',
};

/**
 * Cinematic holographic frame for Rank Artwork (or original SVG/CSS fallback).
 * Reserves explicit 1:1 dimensions so loading future artwork causes zero layout shift.
 */
export const RankArtworkFrame: React.FC<RankArtworkFrameProps> = ({
  entry,
  world,
  displayLabel,
  size = 'md',
  reducedMotion = false,
  subtle = false,
}) => {
  return (
    <div
      className={`relative shrink-0 aspect-square ${SIZE_CLASSES[size]} rounded-2xl p-[2px] ${
        reducedMotion ? '' : 'transition-transform duration-300'
      }`}
      style={{
        background: subtle
          ? `linear-gradient(135deg, ${world.palette.borderActive}, transparent 75%)`
          : `linear-gradient(135deg, ${world.palette.primaryAccent}, ${world.palette.secondaryAccent} 60%, rgba(255,255,255,0.22))`,
        boxShadow: subtle
          ? 'none'
          : `0 0 28px ${world.palette.primaryAccent}33, inset 0 1px 0 rgba(255,255,255,0.2)`,
      }}
      role="img"
      aria-label={entry.altText}
      data-rank-world={entry.worldId}
      data-rank-id={entry.rankId}
    >
      {/* Corner frame ticks */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -left-0.5 -top-0.5 h-2.5 w-2.5 rounded-tl border-l-2 border-t-2"
        style={{ borderColor: world.palette.primaryAccent }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-br border-b-2 border-r-2"
        style={{ borderColor: world.palette.secondaryAccent }}
      />

      <div className="h-full w-full overflow-hidden rounded-[14px] bg-slate-950/90">
        <RankArtworkLoader
          entry={entry}
          world={world}
          displayLabel={displayLabel}
          size={size}
        />
      </div>
    </div>
  );
};
