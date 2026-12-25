import React, { useMemo } from 'react';
import type {
  AchievementPassportSnapshot,
  PassportThemeId,
} from '../../../features/achievement-passport/types.ts';
import { resolveWorldPresentation } from '../../../features/gamification/worlds/worldRegistry.ts';
import { PassportIdentityHero } from './PassportIdentityHero.tsx';
import { HunterRankShowcase } from './HunterRankShowcase.tsx';
import { PassportProgressionTelemetry } from './PassportProgressionTelemetry.tsx';
import { PassportPersonalRecords } from './PassportPersonalRecords.tsx';
import { PassportAchievementGallery } from './PassportAchievementGallery.tsx';
import { PassportAcademicArchive } from './PassportAcademicArchive.tsx';
import { PassportMilestoneChronicle } from './PassportMilestoneChronicle.tsx';
import { PassportIdentityShareCard } from './PassportIdentityShareCard.tsx';

interface IdentityRevealPanelProps {
  snapshot: AchievementPassportSnapshot;
  reducedMotion: boolean;
  allow3DTilt: boolean;
  compact?: boolean;
  showUnavailableMetricsNotice?: boolean;
  shareUrl?: string;
  renderAvatar?: (avatarUrl: string, displayName?: string) => React.ReactNode;
}

/**
 * Shared Passport 3.0 Hunter Identity layout used identically by Page Two
 * (Public Read-Only Portal) and Page One (Live Preview inside Passport Forge).
 *
 * Section order:
 * 01. Cinematic Identity Hero
 * 02. Hunter Rank Showcase
 * 03. Progression Telemetry
 * 04. Personal Best Records
 * 05. Achievement Trophy Chamber
 * 06. Academic Achievement Archive
 * 07. Milestone Chronicle (initial 5 + View All)
 * 08. Shareable Identity Card
 */
export const IdentityRevealPanel: React.FC<IdentityRevealPanelProps> = ({
  snapshot,
  reducedMotion,
  allow3DTilt,
  compact = false,
  shareUrl,
  renderAvatar,
}) => {
  const worldId: PassportThemeId = snapshot.themeId || 'solo_leveling';
  const world = useMemo(() => resolveWorldPresentation(worldId), [worldId]);

  return (
    <div className={compact ? 'space-y-4' : 'space-y-8'}>
      <PassportIdentityHero
        snapshot={snapshot}
        world={world}
        reducedMotion={reducedMotion}
        allow3DTilt={allow3DTilt}
        compact={compact}
        renderAvatar={renderAvatar}
      />

      <HunterRankShowcase
        snapshot={snapshot}
        world={world}
        reducedMotion={reducedMotion}
        compact={compact}
      />

      <PassportProgressionTelemetry
        snapshot={snapshot}
        world={world}
        reducedMotion={reducedMotion}
        compact={compact}
      />

      <PassportPersonalRecords
        snapshot={snapshot}
        world={world}
        reducedMotion={reducedMotion}
        compact={compact}
      />

      <PassportAchievementGallery
        snapshot={snapshot}
        world={world}
        reducedMotion={reducedMotion}
        compact={compact}
      />

      <PassportAcademicArchive
        snapshot={snapshot}
        world={world}
        compact={compact}
      />

      <PassportMilestoneChronicle
        snapshot={snapshot}
        world={world}
        reducedMotion={reducedMotion}
        compact={compact}
      />

      {!compact && (
        <PassportIdentityShareCard
          snapshot={snapshot}
          world={world}
          reducedMotion={reducedMotion}
          shareUrl={shareUrl}
        />
      )}
    </div>
  );
};
