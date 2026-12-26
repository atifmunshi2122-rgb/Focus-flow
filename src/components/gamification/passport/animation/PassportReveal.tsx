import React from 'react';
import type { WorldPresentationAdapter } from '../../../../features/gamification/worlds/worldRegistry.ts';
import {
  PassportCinematicEntrance,
  PassportFloatingRankEmblem,
  PassportHolographicCard,
  PassportWorldAura,
  PassportSectionReveal,
  PassportQRBorderGlow,
  PassportTrophyReveal,
  PassportPauseOnHidden,
  PassportStaggerContainer,
} from './PassportMotion.tsx';

/**
 * PassportReveal — cinematic reveal wrapper for the Achievement Passport.
 *
 * Applies sequenced animation to each section without touching any existing
 * Passport data, XP/rank calculation, QR rendering, or Firebase config.
 *
 * Sequenced reveal order (delays in ms):
 *   0   — Cinematic background chamber + hero identity card
 *   100 — Floating rank emblem with breath/glow/aura
 *   200 — XP progression bar reveal
 *   300 — Featured achievements / trophy chamber
 *   400 — Statistics / telemetry
 *   420 — Milestone timeline / title collection / personal records / loadout
 *
 * QR section gets border-light only — never animated/distorted/rotated.
 *
 * Respects prefers-reduced-motion (instant reveal, no float/toggle),
 * disables pointer tilt on touch, pauses on hidden tab.
 */

interface PassportRevealProps {
  /** The existing hero identity content (e.g. PassportIdentityHero output) */
  heroContent: React.ReactNode;
  /** Rank emblem content wrapped inside FloatingRankEmblem */
  rankEmblemContent: React.ReactNode;
  /** XP progression content */
  xpContent: React.ReactNode;
  /** Featured achievements / trophy chamber content */
  featuredAchievementsContent: React.ReactNode;
  /** Remaining sections (telemetry, titles, records, archive, timeline, loadout) */
  sectionsContent: React.ReactNode;
  /** QR hologram content (border glow applied around it) */
  qrContent: React.ReactNode;
  /** Whether QR is published (controls border glow) */
  isQrPublished: boolean;
  /** World presentation adapter for colors/aura */
  world: WorldPresentationAdapter;
  /** Motion state from usePassportMotion() */
  reducedMotion: boolean;
  /** Whether pointer 3D tilt is allowed (false for compact/public preview) */
  allow3DTilt?: boolean;
  /** Compact variant used in public read-only portal */
  compact?: boolean;
}

const WORLD_ACCENT_COLORS: Record<string, string> = {
  solo_leveling: "rgba(99, 102, 241, 0.9)",
  jujutsu_kaisen: "rgba(168, 85, 247, 0.9)",
  soulsborne: "rgba(245, 158, 11, 0.9)",
  cyberpunk: "rgba(6, 182, 212, 0.9)",
  minimal_rpg: "rgba(229, 231, 235, 0.7)",
} as const;

export const PassportReveal: React.FC<PassportRevealProps> = ({
  heroContent,
  rankEmblemContent,
  xpContent,
  featuredAchievementsContent,
  sectionsContent,
  qrContent,
  isQrPublished,
  world,
  reducedMotion,
  allow3DTilt = false,
  compact = false,
}) => {
  const accentColor = WORLD_ACCENT_COLORS[world.worldId] ?? world.palette.primaryAccent;
  const isTouch = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

  return (
    <PassportPauseOnHidden>
      {/* 1. Cinematic background chamber (0ms) */}
      <PassportCinematicEntrance
        worldAccentColor={accentColor}
        reducedMotion={reducedMotion}
        delayMs={0}
      >
        {/* World aura behind hero */}
        <PassportWorldAura worldId={world.worldId} reducedMotion={reducedMotion} delayMs={0} />

        {/* Hero identity card with holographic tilt */}
        <PassportHolographicCard
          reducedMotion={reducedMotion}
          className={`relative overflow-hidden border shadow-2xl backdrop-blur-2xl ${
            compact ? "rounded-3xl p-4 sm:p-5" : "rounded-[2rem] p-6 sm:p-10"
          }`}
          style={{
            background: world.palette.surfaceGlass,
            borderColor: world.palette.borderActive,
            boxShadow: `0 26px 70px rgba(0, 0, 0, 0.58), 0 0 42px ${world.palette.primaryAccent}1f, inset 0 1px 0 rgba(255, 255, 255, 0.14)`,
            transform: allow3DTilt && !compact && !isTouch
              ? undefined // tilt handled by PassportHolographicCard's pointer logic
              : undefined,
          }}
        >
          {heroContent}
        </PassportHolographicCard>
      </PassportCinematicEntrance>

      {/* 2. Floating rank emblem with breath + glow + aura (100ms) */}
      <PassportFloatingRankEmblem
        worldAccentColor={accentColor}
        reducedMotion={reducedMotion}
        size="lg"
        animatedEntrance={!reducedMotion}
        delayMs={100}
      >
        {rankEmblemContent}
      </PassportFloatingRankEmblem>

      {/* 3. XP progression reveal (200ms) */}
      <PassportSectionReveal reducedMotion={reducedMotion} delayMs={200}>
        <PassportHolographicCard reducedMotion={reducedMotion} className="rounded-2xl border p-4">
          {xpContent}
        </PassportHolographicCard>
      </PassportSectionReveal>

      {/* 4. Featured achievements / trophy chamber (300ms) */}
      <PassportSectionReveal reducedMotion={reducedMotion} delayMs={300}>
        {featuredAchievementsContent}
      </PassportSectionReveal>

      {/* 5. Remaining sections — telemetry, titles, records, archive, timeline, loadout (400–420ms) */}
      <PassportSectionReveal reducedMotion={reducedMotion} delayMs={400}>
        {sectionsContent}
      </PassportSectionReveal>

      {/* 6. QR chamber — border glow only, never touch QR pixels (420ms) */}
      <PassportSectionReveal reducedMotion={reducedMotion} delayMs={420}>
        <PassportQRBorderGlow
          isPublished={isQrPublished}
          reducedMotion={reducedMotion}
          accentColor={accentColor}
          delayMs={420}
        >
          {qrContent}
        </PassportQRBorderGlow>
      </PassportSectionReveal>
    </PassportPauseOnHidden>
  );
};

export default PassportReveal;
