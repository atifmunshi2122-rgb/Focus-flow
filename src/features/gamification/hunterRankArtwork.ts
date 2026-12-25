/**
 * FocusFlow — Multi-World Hunter Rank Artwork Registry
 *
 * Single source of truth for all 35 rank artwork slots (5 worlds × 7 ranks).
 * Derives rank names, titles, ordering, and Pomodoro thresholds directly from
 * `GAME_THEME_SKINS` in `gameModeStore.ts` so no parallel rank engine exists.
 */

import {
  GAME_THEME_SKINS,
  getThemeSkin,
  resolveThemeRank,
  type GameThemeId,
} from './gameMode/gameModeStore.ts';
import type { HunterRankCode } from './hunterSystemEngine.ts';

export type CanonicalRankId =
  | 'tier_0'
  | 'tier_1'
  | 'tier_2'
  | 'tier_3'
  | 'tier_4'
  | 'tier_5'
  | 'tier_6';

export type RankVisualTier =
  | 'novice'
  | 'apprentice'
  | 'adept'
  | 'elite'
  | 'master'
  | 'apex'
  | 'sovereign';

export type HunterRankWorldFolder =
  | 'solo-leveling'
  | 'jujutsu-inspired'
  | 'soulsborne-inspired'
  | 'cyberpunk'
  | 'minimal-rpg';

export interface HunterRankArtworkEntry {
  worldId: GameThemeId;
  worldName: string;
  worldFolder: HunterRankWorldFolder;
  rankId: CanonicalRankId;
  engineRankCode: HunterRankCode;
  rankName: string;
  rankTitle: string;
  rankOrder: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  minPomodoros: number;
  imagePath: string;
  fallbackImage: string;
  visualTier: RankVisualTier;
  accessibilityLabel: string;
  aspectRatio: '1/1';
  artworkVersion: number;
  /** True only when the corresponding file exists on disk under public/assets/hunter-ranks/ */
  assetAvailable: boolean;
}

export type RankProgressionStatus = 'unlocked' | 'current' | 'locked';

export interface WorldRankProgressionItem {
  entry: HunterRankArtworkEntry;
  status: RankProgressionStatus;
  pomodorosRemaining: number;
}

export interface WorldRankProgressionSnapshot {
  worldId: GameThemeId;
  current: HunterRankArtworkEntry;
  next: HunterRankArtworkEntry | null;
  progressPct: number;
  pomodorosToNext: number;
  unlockedCount: number;
  items: readonly WorldRankProgressionItem[];
}

export const HUNTER_RANK_ARTWORK_VERSION = 2;

export const WORLD_ARTWORK_FOLDERS: Readonly<Record<GameThemeId, HunterRankWorldFolder>> = {
  solo_leveling: 'solo-leveling',
  jujutsu_kaisen: 'jujutsu-inspired',
  soulsborne: 'soulsborne-inspired',
  cyberpunk: 'cyberpunk',
  minimal_rpg: 'minimal-rpg',
};

const ENGINE_RANK_CODES_BY_INDEX: readonly HunterRankCode[] = [
  'E',
  'D',
  'C',
  'B',
  'A',
  'S',
  'Monarch',
];

const VISUAL_TIER_BY_INDEX: readonly RankVisualTier[] = [
  'novice',
  'apprentice',
  'adept',
  'elite',
  'master',
  'apex',
  'sovereign',
];

/**
 * Worlds whose 7 WebP rank assets (`rank-01.webp` .. `rank-07.webp`) are present
 * on disk in `public/assets/hunter-ranks/<worldFolder>/`.
 * Flip `minimal_rpg` to `true` once its 7 rank images are added.
 */
export const WORLD_ARTWORK_AVAILABILITY: Readonly<Record<GameThemeId, boolean>> = {
  solo_leveling: true,
  jujutsu_kaisen: true,
  soulsborne: true,
  cyberpunk: true,
  minimal_rpg: false,
};

export function isValidHunterWorldId(value: unknown): value is GameThemeId {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(WORLD_ARTWORK_FOLDERS, value)
  );
}

export function isSafeLocalArtworkPath(src: string | null | undefined): boolean {
  if (!src || typeof src !== 'string') return false;
  const trimmed = src.trim();
  if (!trimmed.startsWith('/assets/')) return false;
  if (trimmed.includes('..') || trimmed.includes('://') || trimmed.startsWith('//')) {
    return false;
  }
  return /\.(webp|png|svg)(\?.*)?$/i.test(trimmed);
}

export const HUNTER_RANK_ARTWORK: readonly HunterRankArtworkEntry[] =
  GAME_THEME_SKINS.flatMap((skin) => {
    const worldFolder = WORLD_ARTWORK_FOLDERS[skin.id];
    const assetAvailable = WORLD_ARTWORK_AVAILABILITY[skin.id];

    return skin.ranks.map((tier, idx) => {
      const rankId = `tier_${idx}` as CanonicalRankId;
      const rankOrder = (idx + 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
      const padded = String(rankOrder).padStart(2, '0');
      const engineRankCode = ENGINE_RANK_CODES_BY_INDEX[idx] ?? 'E';
      const visualTier = VISUAL_TIER_BY_INDEX[idx] ?? 'novice';

      return {
        worldId: skin.id,
        worldName: skin.name,
        worldFolder,
        rankId,
        engineRankCode,
        rankName: tier.rank,
        rankTitle: tier.title,
        rankOrder,
        minPomodoros: tier.minPomodoros,
        imagePath: `/assets/hunter-ranks/${worldFolder}/rank-${padded}.webp`,
        fallbackImage: `/assets/hunter-ranks/${worldFolder}/rank-${padded}.png`,
        visualTier,
        accessibilityLabel: `${skin.name} — Rank ${rankOrder} of 7: ${tier.rank} (${tier.title})`,
        aspectRatio: '1/1' as const,
        artworkVersion: HUNTER_RANK_ARTWORK_VERSION,
        assetAvailable,
      };
    });
  });

/**
 * Returns all 7 rank artwork entries for a world in ascending progression order (1..7).
 * Falls back safely to `solo_leveling` if an unknown world ID is provided.
 */
export function listWorldRankArtwork(
  worldId?: string | null
): readonly HunterRankArtworkEntry[] {
  const safeWorld: GameThemeId = isValidHunterWorldId(worldId)
    ? worldId
    : 'solo_leveling';
  return HUNTER_RANK_ARTWORK.filter((entry) => entry.worldId === safeWorld);
}

/**
 * Resolves a single rank artwork entry by world + any supported rank identifier:
 * - Canonical ID (`tier_0` .. `tier_6`)
 * - Filename slug (`rank-01` .. `rank-07`)
 * - 1-based rank order (`1` .. `7`)
 * - World-specific rank name (`Grade 2`, `Ashen One`, `Breacher`, `Lv.4`, etc.)
 * - Core engine rank code (`E`, `D`, `C`, `B`, `A`, `S`, `Monarch`)
 *
 * Never throws; falls back safely to rank 1 of the resolved world (or `solo_leveling`).
 */
export function resolveHunterRankArtwork(
  worldId?: string | null,
  rankIdentifier?: string | number | null
): HunterRankArtworkEntry {
  const pool = listWorldRankArtwork(worldId);

  if (typeof rankIdentifier === 'number' && Number.isFinite(rankIdentifier)) {
    const byOrder = pool.find((entry) => entry.rankOrder === Math.trunc(rankIdentifier));
    if (byOrder) return byOrder;
  }

  if (typeof rankIdentifier === 'string' && rankIdentifier.trim().length > 0) {
    const normalized = rankIdentifier.trim().toLowerCase();

    const byRankId = pool.find((entry) => entry.rankId === normalized);
    if (byRankId) return byRankId;

    const byRankName = pool.find(
      (entry) => entry.rankName.trim().toLowerCase() === normalized
    );
    if (byRankName) return byRankName;

    const byEngineCode = pool.find(
      (entry) => entry.engineRankCode.trim().toLowerCase() === normalized
    );
    if (byEngineCode) return byEngineCode;

    const byRankTitle = pool.find(
      (entry) => entry.rankTitle.trim().toLowerCase() === normalized
    );
    if (byRankTitle) return byRankTitle;

    const slugMatch = /^rank-0?([1-7])$/.exec(normalized);
    if (slugMatch) {
      const order = Number(slugMatch[1]);
      const bySlug = pool.find((entry) => entry.rankOrder === order);
      if (bySlug) return bySlug;
    }
  }

  return pool[0];
}

/**
 * Computes the 7-rank progression state for a world using the existing
 * `resolveThemeRank` engine function (zero duplicated rank math).
 */
export function resolveWorldRankProgression(
  worldId: GameThemeId | string | null | undefined,
  totalPomodoros: number
): WorldRankProgressionSnapshot {
  const safeWorld: GameThemeId = isValidHunterWorldId(worldId)
    ? worldId
    : 'solo_leveling';
  const safePomodoros = Number.isFinite(totalPomodoros) ? Math.max(0, totalPomodoros) : 0;
  const skin = getThemeSkin(safeWorld);
  const resolved = resolveThemeRank(safePomodoros, skin.ranks);
  const pool = listWorldRankArtwork(safeWorld);

  const current = resolveHunterRankArtwork(safeWorld, resolved.current.rank);
  const next = resolved.next
    ? resolveHunterRankArtwork(safeWorld, resolved.next.rank)
    : null;

  const items: WorldRankProgressionItem[] = pool.map((entry) => {
    let status: RankProgressionStatus;
    if (entry.rankOrder === current.rankOrder) {
      status = 'current';
    } else if (entry.rankOrder < current.rankOrder) {
      status = 'unlocked';
    } else {
      status = 'locked';
    }
    return {
      entry,
      status,
      pomodorosRemaining: Math.max(0, entry.minPomodoros - safePomodoros),
    };
  });

  return {
    worldId: safeWorld,
    current,
    next,
    progressPct: resolved.progressPct,
    pomodorosToNext: next ? Math.max(0, next.minPomodoros - safePomodoros) : 0,
    unlockedCount: current.rankOrder,
    items,
  };
}

/**
 * Inventory summary for diagnostics, tests, and documentation verification.
 */
export function getHunterRankArtworkInventory(): {
  totalSlots: number;
  availableCount: number;
  missingCount: number;
  byWorld: Record<
    GameThemeId,
    { folder: HunterRankWorldFolder; total: number; available: number; missing: number }
  >;
} {
  const byWorld = {} as Record<
    GameThemeId,
    { folder: HunterRankWorldFolder; total: number; available: number; missing: number }
  >;

  for (const skin of GAME_THEME_SKINS) {
    const entries = listWorldRankArtwork(skin.id);
    const available = entries.filter((e) => e.assetAvailable).length;
    byWorld[skin.id] = {
      folder: WORLD_ARTWORK_FOLDERS[skin.id],
      total: entries.length,
      available,
      missing: entries.length - available,
    };
  }

  const availableCount = HUNTER_RANK_ARTWORK.filter((e) => e.assetAvailable).length;
  return {
    totalSlots: HUNTER_RANK_ARTWORK.length,
    availableCount,
    missingCount: HUNTER_RANK_ARTWORK.length - availableCount,
    byWorld,
  };
}
