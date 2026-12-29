import React, { useMemo, useState } from 'react';
import { loadExperienceFlags, type ExperienceFeatureFlags } from '../flags/experienceFlags.ts';
import type {
  ExperienceActionCallbacks,
  ExperienceAchievementSummary,
  ExperienceAvatarSummary,
  ExperienceFocusSummary,
} from '../adapters/experienceAdapters.ts';
import { LIVING_WORLD_CATALOG } from '../catalog/worldCatalog.ts';
import { mapAchievementToCollectible } from '../objects/interactiveObjects.ts';
import { buildAvatarCosmeticPresentation } from '../avatar/avatarEvolutionAdapter.ts';
import { resolveFocusEnvironmentAtmosphere } from '../environment/focusAwareEnvironment.ts';
import { ExperienceErrorBoundary } from '../accessibility/ExperienceErrorBoundary.tsx';
import { LivingWorldFallbackView } from '../accessibility/LivingWorldFallbackView.tsx';

export interface LivingWorldHubProps {
  uid: string;
  flagOverrides?: Partial<ExperienceFeatureFlags>;
  achievements?: readonly ExperienceAchievementSummary[];
  avatarSummary?: ExperienceAvatarSummary | null;
  focusSummary?: ExperienceFocusSummary | null;
  callbacks: ExperienceActionCallbacks;
  webglAvailable?: boolean;
  onClose?: () => void;
}

/**
 * Optional, feature-flagged Living World Hub (Phases 19–28).
 * - Returns `null` when `worldEnabled === false` (default), preserving 100% of existing FocusFlow UX.
 * - Automatically falls back to `LivingWorldFallbackView` when WebGL is unavailable,
 *   `force2dFallback` is enabled, or an error boundary catches a rendering failure.
 */
export const LivingWorldHub: React.FC<LivingWorldHubProps> = ({
  uid,
  flagOverrides,
  achievements = [],
  avatarSummary = null,
  focusSummary = null,
  callbacks,
  webglAvailable = false,
  onClose,
}) => {
  const [selectedCosmeticPreview, setSelectedCosmeticPreview] = useState<string | null>(null);
  const flags = useMemo(() => loadExperienceFlags(uid, flagOverrides), [uid, flagOverrides]);

  if (!flags.worldEnabled) {
    return null;
  }

  const collectibles = useMemo(
    () => achievements.map(mapAchievementToCollectible),
    [achievements]
  );

  const avatarPresentation = useMemo(
    () =>
      flags.avatarShowcaseEnabled && avatarSummary
        ? buildAvatarCosmeticPresentation(avatarSummary, selectedCosmeticPreview)
        : null,
    [flags.avatarShowcaseEnabled, avatarSummary, selectedCosmeticPreview]
  );

  const atmosphere = useMemo(
    () =>
      focusSummary ? resolveFocusEnvironmentAtmosphere(focusSummary) : null,
    [focusSummary]
  );

  const fallbackNode = (
    <LivingWorldFallbackView
      rooms={LIVING_WORLD_CATALOG}
      collectibles={collectibles}
      avatar={avatarPresentation}
      callbacks={{
        ...callbacks,
        onSelectCosmeticPreview: (id) => {
          setSelectedCosmeticPreview(id);
          callbacks.onSelectCosmeticPreview?.(id);
        },
      }}
      reason={
        !webglAvailable || flags.force2dFallback
          ? 'Accessible 2D Living World view (WebGL disabled or 2D mode selected).'
          : atmosphere
            ? `Atmosphere: ${atmosphere.label.replace('_', ' ')}`
            : undefined
      }
      onClose={onClose}
    />
  );

  return (
    <ExperienceErrorBoundary fallback={fallbackNode}>
      {fallbackNode}
    </ExperienceErrorBoundary>
  );
};
