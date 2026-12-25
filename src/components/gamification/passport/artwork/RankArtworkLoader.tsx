import React, { useEffect, useState } from 'react';
import type { WorldPresentationAdapter } from '../../../../features/gamification/worlds/worldRegistry.ts';
import { isSafeLocalArtworkPath } from '../../../../features/gamification/hunterRankArtwork.ts';
import {
  hasArtworkUrlFailed,
  markArtworkUrlFailed,
} from '../../HunterRankArtwork.tsx';
import type { RankArtworkManifestEntry } from './RankArtworkManifest.ts';
import { RankArtworkFallback } from './RankArtworkFallback.tsx';

interface RankArtworkLoaderProps {
  entry: RankArtworkManifestEntry;
  world: WorldPresentationAdapter;
  displayLabel?: string;
  size: 'sm' | 'md' | 'lg';
}

const SIZE_PX: Record<'sm' | 'md' | 'lg', number> = {
  sm: 56,
  md: 96,
  lg: 112,
};

/**
 * Safe image loader for Passport rank artwork.
 * - Reserves fixed square dimensions (zero CLS).
 * - Never renders broken <img> icons.
 * - Attempts WebP then PNG when `entry.assetAvailable === true`, with session failure cache.
 * - Rejects any arbitrary external URL.
 */
export const RankArtworkLoader: React.FC<RankArtworkLoaderProps> = ({
  entry,
  world,
  displayLabel,
  size,
}) => {
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setAttempt(0);
  }, [entry.worldId, entry.rankId]);

  const candidates = entry.assetAvailable
    ? [entry.assetPath, entry.fallbackAssetPath]
        .filter((path) => isSafeLocalArtworkPath(path))
        .map((path) => `${path}?v=${entry.artworkVersion}`)
        .filter((url) => !hasArtworkUrlFailed(url))
    : [];

  const activeSrc = candidates[0] ?? null;

  if (!activeSrc) {
    return (
      <RankArtworkFallback
        world={world}
        rankLabel={displayLabel || entry.rankLabel}
        variant={entry.fallbackVariant}
        size={size}
      />
    );
  }

  return (
    <img
      src={activeSrc}
      alt={entry.altText}
      width={SIZE_PX[size]}
      height={SIZE_PX[size]}
      loading="lazy"
      decoding="async"
      onError={() => {
        markArtworkUrlFailed(activeSrc);
        setAttempt((n) => n + 1);
      }}
      data-attempt={attempt}
      className="h-full w-full rounded-[14px] object-cover"
    />
  );
};
