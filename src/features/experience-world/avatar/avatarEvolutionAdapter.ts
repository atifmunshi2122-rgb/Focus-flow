import type { ExperienceAvatarSummary } from '../adapters/experienceAdapters.ts';

export interface AvatarCosmeticPresentation {
  readonly ownerUid: string;
  readonly displayRankTitle: string;
  readonly badgeLevel: number;
  readonly activeCosmeticId: string | null;
  readonly isPreviewOnly: boolean;
  readonly previewBadgeText: string | null;
  readonly auraHex: string;
}

function resolveAuraForLevel(level: number): string {
  if (level >= 40) return '#f59e0b';
  if (level >= 25) return '#a855f7';
  if (level >= 10) return '#38bdf8';
  return '#64748b';
}

/**
 * Maps authoritative avatar/rank profile into a read-only 3D cosmetic presentation.
 * If a user inspects an unowned cosmetic, it is strictly marked `isPreviewOnly: true`
 * and never writes back rank, XP, or unlocks.
 */
export function buildAvatarCosmeticPresentation(
  summary: ExperienceAvatarSummary,
  requestedCosmeticId?: string | null
): AvatarCosmeticPresentation {
  const cleanId = requestedCosmeticId?.trim() || null;
  const ownsCosmetic = cleanId ? summary.unlockedCosmeticIds.includes(cleanId) : true;
  const isPreviewOnly = Boolean(cleanId && !ownsCosmetic);

  return Object.freeze({
    ownerUid: summary.ownerUid,
    displayRankTitle: summary.rankTitle,
    badgeLevel: summary.overallLevel,
    activeCosmeticId: cleanId,
    isPreviewOnly,
    previewBadgeText: isPreviewOnly ? 'Preview' : null,
    auraHex: resolveAuraForLevel(summary.overallLevel),
  });
}
