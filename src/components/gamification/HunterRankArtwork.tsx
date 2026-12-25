import React, { useEffect, useMemo, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { Lock } from 'lucide-react';
import type { GameThemeId } from '../../features/gamification/gameMode/gameModeStore.ts';
import {
  isSafeLocalArtworkPath,
  resolveHunterRankArtwork,
  type CanonicalRankId,
  type HunterRankArtworkEntry,
} from '../../features/gamification/hunterRankArtwork.ts';
import { resolveWorldPresentation } from '../../features/gamification/worlds/worldRegistry.ts';
import { RankArtworkFallback } from './passport/artwork/RankArtworkFallback.tsx';

export type HunterRankArtworkSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
export type HunterRankArtworkVariant = 'card' | 'badge' | 'emblem' | 'showcase';
export type HunterRankArtworkAnimation = 'none' | 'subtle' | 'float' | 'pulse';

export interface HunterRankArtworkProps {
  worldId?: GameThemeId | string | null;
  rankId?: CanonicalRankId | string | number | null;
  size?: HunterRankArtworkSize;
  variant?: HunterRankArtworkVariant;
  showGlow?: boolean;
  showBorder?: boolean;
  animation?: HunterRankArtworkAnimation;
  fallback?: React.ReactNode;
  locked?: boolean;
  isCurrent?: boolean;
  priority?: boolean;
  reducedMotion?: boolean;
  displayLabel?: string;
  className?: string;
}

/**
 * Module-level caches to prevent repeated network requests for missing/failed
 * rank images and to skip fade-in flicker for already-loaded emblems.
 */
const FAILED_ARTWORK_URLS = new Set<string>();
const LOADED_ARTWORK_URLS = new Set<string>();

export function clearHunterRankArtworkCache(): void {
  FAILED_ARTWORK_URLS.clear();
  LOADED_ARTWORK_URLS.clear();
}

export function markArtworkUrlFailed(url: string): void {
  FAILED_ARTWORK_URLS.add(url);
}

export function hasArtworkUrlFailed(url: string): boolean {
  return FAILED_ARTWORK_URLS.has(url);
}

/**
 * Builds the ordered list of safe local artwork URLs to attempt (WebP -> PNG),
 * excluding any URL already known to have failed in this session.
 */
export function resolveArtworkCandidateChain(
  entry: HunterRankArtworkEntry
): readonly string[] {
  if (!entry.assetAvailable) return [];

  const versionQuery = `?v=${entry.artworkVersion}`;
  const rawCandidates = [entry.imagePath, entry.fallbackImage];
  const valid: string[] = [];

  for (const path of rawCandidates) {
    if (!isSafeLocalArtworkPath(path)) continue;
    const versioned = `${path}${versionQuery}`;
    if (!FAILED_ARTWORK_URLS.has(versioned) && !valid.includes(versioned)) {
      valid.push(versioned);
    }
  }

  return valid;
}

const SIZE_CLASSES: Record<HunterRankArtworkSize, string> = {
  xs: 'h-10 w-10',
  sm: 'h-14 w-14',
  md: 'h-20 w-20 sm:h-24 sm:w-24',
  lg: 'h-24 w-24 sm:h-28 sm:w-28',
  xl: 'h-28 w-28 sm:h-36 sm:w-36',
};

const PIXEL_DIMENSIONS: Record<HunterRankArtworkSize, number> = {
  xs: 40,
  sm: 56,
  md: 96,
  lg: 112,
  xl: 144,
};

const FALLBACK_SIZE_MAP: Record<HunterRankArtworkSize, 'sm' | 'md' | 'lg'> = {
  xs: 'sm',
  sm: 'sm',
  md: 'md',
  lg: 'lg',
  xl: 'lg',
};

const VARIANT_RADIUS: Record<HunterRankArtworkVariant, string> = {
  card: 'rounded-2xl',
  badge: 'rounded-full',
  emblem: 'rounded-2xl',
  showcase: 'rounded-3xl',
};

const INNER_RADIUS: Record<HunterRankArtworkVariant, string> = {
  card: 'rounded-[14px]',
  badge: 'rounded-full',
  emblem: 'rounded-[14px]',
  showcase: 'rounded-[22px]',
};

/**
 * Reusable Multi-World Hunter Rank Artwork component.
 *
 * Guarantees:
 * - Zero broken image icons (WebP -> PNG -> premium world-styled placeholder).
 * - Fixed 1:1 aspect ratio and explicit dimensions (zero CLS).
 * - Lazy-loaded by default (eager only when `priority={true}`).
 * - Module-level failure cache avoids repeated 404 requests.
 * - Respects `prefers-reduced-motion` and explicit `reducedMotion` prop.
 * - Strictly local `/assets/` paths only (no external URLs).
 */
export const HunterRankArtwork: React.FC<HunterRankArtworkProps> = ({
  worldId,
  rankId,
  size = 'md',
  variant = 'emblem',
  showGlow = true,
  showBorder = true,
  animation = 'subtle',
  fallback,
  locked = false,
  isCurrent = false,
  priority = false,
  reducedMotion: reducedMotionProp,
  displayLabel,
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const effectiveReducedMotion = Boolean(reducedMotionProp || prefersReducedMotion);

  const entry = useMemo(
    () => resolveHunterRankArtwork(worldId, rankId),
    [worldId, rankId]
  );
  const world = useMemo(
    () => resolveWorldPresentation(entry.worldId),
    [entry.worldId]
  );

  const [attemptIndex, setAttemptIndex] = useState(0);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);

  const candidates = useMemo(
    () => resolveArtworkCandidateChain(entry),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entry.worldId, entry.rankId, entry.assetAvailable, attemptIndex]
  );

  useEffect(() => {
    setAttemptIndex(0);
    setLoadedSrc(null);
  }, [entry.worldId, entry.rankId]);

  const activeSrc = candidates[0] ?? null;
  const isAlreadyLoaded = Boolean(
    activeSrc && (loadedSrc === activeSrc || LOADED_ARTWORK_URLS.has(activeSrc))
  );
  const px = PIXEL_DIMENSIONS[size];
  const outerRadius = VARIANT_RADIUS[variant];
  const innerRadius = INNER_RADIUS[variant];

  const effectiveAnimation = effectiveReducedMotion || locked ? 'none' : animation;
  const animationClass =
    effectiveAnimation === 'pulse'
      ? 'animate-pulse'
      : effectiveAnimation === 'float'
      ? 'transition-transform duration-500 hover:-translate-y-1'
      : effectiveAnimation === 'subtle'
      ? 'transition-transform duration-300 hover:scale-[1.03]'
      : '';

  const borderBackground = !showBorder
    ? 'transparent'
    : locked
    ? 'linear-gradient(135deg, rgba(148,163,184,0.28), rgba(15,23,42,0.5))'
    : isCurrent
    ? `linear-gradient(135deg, ${world.palette.primaryAccent}, ${world.palette.goldAccent} 55%, ${world.palette.secondaryAccent})`
    : `linear-gradient(135deg, ${world.palette.primaryAccent}cc, ${world.palette.secondaryAccent}99 65%, rgba(255,255,255,0.18))`;

  const boxShadow =
    !showGlow || locked
      ? 'none'
      : isCurrent
      ? `0 0 28px ${world.palette.primaryAccent}4d, inset 0 1px 0 rgba(255,255,255,0.22)`
      : `0 0 18px ${world.palette.primaryAccent}2a, inset 0 1px 0 rgba(255,255,255,0.14)`;

  const handleImageError = () => {
    if (activeSrc) {
      FAILED_ARTWORK_URLS.add(activeSrc);
    }
    setAttemptIndex((prev) => prev + 1);
  };

  const handleImageLoad = () => {
    if (activeSrc) {
      LOADED_ARTWORK_URLS.add(activeSrc);
      setLoadedSrc(activeSrc);
    }
  };

  return (
    <div
      className={`relative shrink-0 aspect-square select-none ${SIZE_CLASSES[size]} ${outerRadius} ${
        showBorder ? 'p-[2px]' : ''
      } ${animationClass} ${className}`}
      style={{
        background: borderBackground,
        boxShadow,
      }}
      role="img"
      aria-label={entry.accessibilityLabel}
      data-hunter-rank-artwork="true"
      data-world-id={entry.worldId}
      data-rank-id={entry.rankId}
      data-rank-order={entry.rankOrder}
      data-visual-tier={entry.visualTier}
      data-artwork-state={activeSrc ? 'image' : 'fallback'}
      data-locked={locked ? 'true' : 'false'}
    >
      {/* Subtle corner accents for card/showcase/emblem variants */}
      {showBorder && variant !== 'badge' && !locked && (
        <>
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
        </>
      )}

      <div
        className={`relative h-full w-full overflow-hidden ${innerRadius}`}
        style={{ backgroundColor: world.palette.voidBg }}
      >
        {activeSrc ? (
          <>
            {/* Ambient placeholder behind image until decoded to prevent flash/CLS */}
            {!isAlreadyLoaded && (
              <div
                aria-hidden="true"
                className="absolute inset-0"
                style={{
                  background: `radial-gradient(circle at 30% 25%, ${world.palette.primaryAccent}28, ${world.palette.voidBg} 75%)`,
                }}
              />
            )}
            <img
              src={activeSrc}
              alt={entry.accessibilityLabel}
              width={px}
              height={px}
              loading={priority ? 'eager' : 'lazy'}
              decoding="async"
              onLoad={handleImageLoad}
              onError={handleImageError}
              className={`h-full w-full object-cover ${
                effectiveReducedMotion ? '' : 'transition-opacity duration-200'
              } ${isAlreadyLoaded ? 'opacity-100' : 'opacity-95'} ${
                locked ? 'grayscale opacity-45 contrast-75' : ''
              }`}
            />
          </>
        ) : fallback ? (
          <div className={`h-full w-full ${locked ? 'grayscale opacity-55' : ''}`}>
            {fallback}
          </div>
        ) : (
          <div className={`h-full w-full ${locked ? 'grayscale opacity-55' : ''}`}>
            <RankArtworkFallback
              world={world}
              rankLabel={displayLabel || entry.rankName}
              variant={entry.visualTier}
              size={FALLBACK_SIZE_MAP[size]}
            />
          </div>
        )}

        {/* Lock indicator for locked ranks in progression galleries */}
        {locked && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-end justify-end bg-slate-950/35 p-1.5"
          >
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-white/15 bg-slate-950/85 text-slate-300">
              <Lock className="h-2.5 w-2.5" />
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
