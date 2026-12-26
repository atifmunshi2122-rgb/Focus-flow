import React, { useState } from 'react';
import { motion } from 'motion/react';
import { GraduationCap, Shield } from 'lucide-react';
import type { AchievementPassportSnapshot } from '../../../features/achievement-passport/types.ts';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';
import { resolveRankArtworkEntry } from './artwork/RankArtworkManifest.ts';
import { RankArtworkFrame } from './artwork/RankArtworkFrame.tsx';
import { XPProgressReveal } from './XPProgressReveal.tsx';
import { PASSPORT_EASE } from './passportMotion.ts';

interface PassportIdentityHeroProps {
  snapshot: AchievementPassportSnapshot;
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  allow3DTilt: boolean;
  compact?: boolean;
  renderAvatar?: (avatarUrl: string, displayName?: string) => React.ReactNode;
}

export const PassportIdentityHero: React.FC<PassportIdentityHeroProps> = ({
  snapshot,
  world,
  reducedMotion,
  allow3DTilt,
  compact = false,
  renderAvatar,
}) => {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, active: false });
  const hasIdentity = Boolean(snapshot.displayName || snapshot.avatarUrl || snapshot.rankCode);
  const rankEntry = resolveRankArtworkEntry(
    world.worldId,
    snapshot.rankId || snapshot.rankCode
  );

  return (
    <motion.header
      initial={reducedMotion ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reducedMotion ? { duration: 0.01 } : { duration: 0.45, ease: PASSPORT_EASE }}
      onPointerMove={(e) => {
        if (!allow3DTilt || compact || e.pointerType !== 'mouse') return;
        const rect = e.currentTarget.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const px = (e.clientX - rect.left) / rect.width;
        const py = (e.clientY - rect.top) / rect.height;
        setTilt({ rx: (0.5 - py) * 3, ry: (px - 0.5) * 3, active: true });
      }}
      onPointerLeave={() => {
        if (tilt.active) setTilt({ rx: 0, ry: 0, active: false });
      }}
      className={`relative overflow-hidden border shadow-2xl backdrop-blur-2xl transition-transform duration-200 will-change-transform ${
        compact ? 'rounded-3xl p-4 sm:p-5' : 'rounded-[2rem] p-6 sm:p-10'
      }`}
      style={{
        background: world.palette.surfaceGlass,
        borderColor: world.palette.borderActive,
        transform:
          allow3DTilt && !compact && tilt.active
            ? `perspective(1200px) rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg)`
            : undefined,
        boxShadow: `0 26px 70px rgba(0, 0, 0, 0.58), 0 0 42px ${world.palette.primaryAccent}1f, inset 0 1px 0 rgba(255, 255, 255, 0.14)`,
      }}
    >
      {/* Background artwork & contrast scrim */}
      {world.heroAsset?.src && (
        <img
          src={world.heroAsset.src}
          alt=""
          aria-hidden="true"
          loading={world.heroAsset.loading}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25"
          style={{ objectPosition: world.heroAsset.focalPoint }}
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ backgroundImage: world.palette.scrimGradient }}
      />

      {/* Subtle top energy line */}
      {!reducedMotion && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
          style={{
            background: `linear-gradient(90deg, transparent, ${world.palette.primaryAccent}, ${world.palette.secondaryAccent}, transparent)`,
          }}
          animate={{ opacity: [0.45, 0.95, 0.45] }}
          transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
        />
      )}

      <div className="relative z-10 space-y-6">
        {/* Top Protocol Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-mono text-[10px] font-bold uppercase tracking-[0.24em] text-slate-300">
            <Shield className="h-3.5 w-3.5 shrink-0" style={{ color: world.palette.primaryAccent }} />
            <span>FOCUSFLOW // HUNTER IDENTITY PROTOCOL</span>
          </div>
          <span className="rounded-full border border-white/15 bg-black/30 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-slate-300">
            {snapshot.metricTrust === 'server-derived' ? 'Verified snapshot' : 'Owner-published snapshot'}
          </span>
        </div>

        {/* Main Identity Composition */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4 min-w-0">
            {snapshot.avatarUrl && renderAvatar ? (
              renderAvatar(snapshot.avatarUrl, snapshot.displayName)
            ) : snapshot.avatarUrl ? (
              <div
                className="relative shrink-0 rounded-2xl p-[2px]"
                style={{
                  background: `linear-gradient(135deg, ${world.palette.primaryAccent}, ${world.palette.secondaryAccent})`,
                }}
              >
                <img
                  src={snapshot.avatarUrl}
                  alt={`${snapshot.displayName || 'FocusFlow Hunter'} avatar`}
                  width={compact ? 56 : 76}
                  height={compact ? 56 : 76}
                  referrerPolicy="no-referrer"
                  className={`${
                    compact ? 'h-14 w-14' : 'h-16 w-16 sm:h-[76px] sm:w-[76px]'
                  } rounded-[14px] bg-slate-950 object-cover`}
                />
              </div>
            ) : null}

            <div className="min-w-0 space-y-1.5">
              <p
                className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em]"
                style={{ color: world.palette.primaryAccent }}
              >
                {world.environmentTag}
              </p>
              <h1
                className={`font-black tracking-tight text-white truncate ${
                  compact ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-4xl'
                }`}
              >
                {snapshot.displayName || (hasIdentity ? 'FocusFlow Hunter' : 'Private Identity')}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                {snapshot.rankTitle && (
                  <span className="font-medium text-slate-200">{snapshot.rankTitle}</span>
                )}
                {snapshot.equippedTitle && (
                  <span
                    className="rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
                    style={{
                      borderColor: `${world.palette.secondaryAccent}66`,
                      backgroundColor: `${world.palette.secondaryAccent}1a`,
                      color: '#E2E8F0',
                    }}
                  >
                    {snapshot.equippedTitle}
                  </span>
                )}
                {snapshot.academicLevel !== undefined && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-200">
                    <GraduationCap className="h-3 w-3" aria-hidden="true" />
                    Academic Lv.{snapshot.academicLevel}
                  </span>
                )}
              </div>
            </div>
          </div>

          {snapshot.rankCode && (
            <div className="flex items-center gap-3 self-start sm:self-center">
              <RankArtworkFrame
                entry={rankEntry}
                world={world}
                displayLabel={snapshot.rankCode}
                size={compact ? 'sm' : 'lg'}
                reducedMotion={reducedMotion}
              />
            </div>
          )}
        </div>

        {/* Hunter Level & XP Progress */}
        {snapshot.level !== undefined && (
          <div className="pt-2 border-t border-white/10">
            <XPProgressReveal
              level={snapshot.level}
              overallXp={snapshot.overallXp}
              xp={snapshot.xp ?? 0}
              xpToNextLevel={snapshot.xpToNextLevel ?? 100}
              world={world}
              reducedMotion={reducedMotion}
              compact={compact}
            />
          </div>
        )}
      </div>
    </motion.header>
  );
};
