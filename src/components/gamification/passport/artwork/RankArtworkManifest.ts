/**
 * Achievement Passport — Rank Artwork Manifest Adapter
 *
 * Bridges the Passport artwork components directly to the unified
 * `HUNTER_RANK_ARTWORK` registry in `src/features/gamification/hunterRankArtwork.ts`
 * so Hunter System and Achievement Passport share a single source of truth.
 */

import type { GameThemeId } from '../../../../features/gamification/gameMode/gameModeStore.ts';
import {
  HUNTER_RANK_ARTWORK,
  HUNTER_RANK_ARTWORK_VERSION,
  listWorldRankArtwork,
  resolveHunterRankArtwork,
  type CanonicalRankId,
  type RankVisualTier,
} from '../../../../features/gamification/hunterRankArtwork.ts';

export type { CanonicalRankId };
export type RankFallbackVariant = RankVisualTier;

export interface RankArtworkManifestEntry {
  worldId: GameThemeId;
  rankId: CanonicalRankId;
  rankLabel: string;
  rankTitle: string;
  rankOrder: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  minPomodoros: number;
  assetPath: string;
  fallbackAssetPath: string;
  altText: string;
  aspectRatio: '1/1';
  artworkVersion: number;
  assetAvailable: boolean;
  fallbackVariant: RankFallbackVariant;
}

export const RANK_ARTWORK_VERSION = HUNTER_RANK_ARTWORK_VERSION;

export const RANK_ARTWORK_MANIFEST: readonly RankArtworkManifestEntry[] =
  HUNTER_RANK_ARTWORK.map((entry) => ({
    worldId: entry.worldId,
    rankId: entry.rankId,
    rankLabel: entry.rankName,
    rankTitle: entry.rankTitle,
    rankOrder: entry.rankOrder,
    minPomodoros: entry.minPomodoros,
    assetPath: entry.imagePath,
    fallbackAssetPath: entry.fallbackImage,
    altText: entry.accessibilityLabel,
    aspectRatio: entry.aspectRatio,
    artworkVersion: entry.artworkVersion,
    assetAvailable: entry.assetAvailable,
    fallbackVariant: entry.visualTier,
  }));

/**
 * Resolves the canonical rank artwork entry for a given world and either a
 * stable `rankId` (`tier_0`..`tier_6`) or display `rankCode` (`E`, `Grade 2`, etc.).
 */
export function resolveRankArtworkEntry(
  worldId: GameThemeId,
  rankIdOrCode?: string | null
): RankArtworkManifestEntry {
  const resolved = resolveHunterRankArtwork(worldId, rankIdOrCode);
  return (
    RANK_ARTWORK_MANIFEST.find(
      (e) => e.worldId === resolved.worldId && e.rankId === resolved.rankId
    ) ?? RANK_ARTWORK_MANIFEST[0]
  );
}

export function resolveCanonicalRankId(
  worldId: GameThemeId,
  rankCode?: string | null
): CanonicalRankId {
  return resolveHunterRankArtwork(worldId, rankCode).rankId;
}

export function listWorldRankArtworkEntries(
  worldId: GameThemeId
): readonly RankArtworkManifestEntry[] {
  const ids = new Set(listWorldRankArtwork(worldId).map((e) => `${e.worldId}:${e.rankId}`));
  return RANK_ARTWORK_MANIFEST.filter((e) => ids.has(`${e.worldId}:${e.rankId}`));
}
