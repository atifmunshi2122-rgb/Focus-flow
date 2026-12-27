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
import { PassportTitleCollection } from './PassportTitleCollection.tsx';
import { PassportAcademicArchive } from './PassportAcademicArchive.tsx';
import { PassportMilestoneChronicle } from './PassportMilestoneChronicle.tsx';
import { PassportLoadoutShowcase } from './PassportLoadoutShowcase.tsx';
import { PassportIdentityShareCard } from './PassportIdentityShareCard.tsx';

interface IdentityRevealPanelProps {
  snapshot: AchievementPassportSnapshot;
  reducedMotion: boolean;
  allow3DTilt: boolean;
  compact?: boolean;
  enable3DChambers?: boolean;
  showUnavailableMetricsNotice?: boolean;
  shareUrl?: string;
  renderAvatar?: (avatarUrl: string, displayName?: string) => React.ReactNode;
}

/**
 * Shared Hunter Identity layout used identically by Page Two (Public Read-Only Portal)
 * and Page One (Live Preview inside Passport Forge).
 *
 * Canonical 13-Section Order:
 * 01. Cinematic Hunter Identity & 02. Overall Progression (Hero)
 * 03. Full 21-Stage Rank Evolution & 04. Rank Evolution History
 * 05. Featured Achievements & 06. Complete Achievement Trophy Chamber
 * 07. Title Collection (strictly separated from Achievements)
 * 08. Verified Progression Statistics
 * 09. Academic Archive (strictly separated Study RPG / Hunter Academic)
 * 10. Milestone Chronicle (initial 5 + View All + category filters)
 * 11. Personal Best Records
 * 12. Skill & Cosmetic Showcase
 * 13. Public Identity Sharing Card
 */
export const IdentityRevealPanel: React.FC<IdentityRevealPanelProps> = ({
  snapshot,
  reducedMotion,
  allow3DTilt,
  compact = false,
  enable3DChambers = true,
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
        enable3D={enable3DChambers}
      />

      <PassportAchievementGallery
        snapshot={snapshot}
        world={world}
        reducedMotion={reducedMotion}
        compact={compact}
        enable3D={enable3DChambers}
      />

      <PassportTitleCollection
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
        enable3D={enable3DChambers}
      />

      <PassportPersonalRecords
        snapshot={snapshot}
        world={world}
        reducedMotion={reducedMotion}
        compact={compact}
      />

      <PassportLoadoutShowcase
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
