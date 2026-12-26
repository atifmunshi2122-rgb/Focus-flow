import React from 'react';
import { motion } from 'motion/react';
import { ArrowRight, History, ShieldCheck } from 'lucide-react';
import type { AchievementPassportSnapshot } from '../../../features/achievement-passport/types.ts';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';
import { listWorldRankArtwork } from '../../../features/gamification/hunterRankArtwork.ts';
import { HunterRankArtwork } from '../HunterRankArtwork.tsx';
import { resolveRankArtworkEntry } from './artwork/RankArtworkManifest.ts';
import { RankArtworkFrame } from './artwork/RankArtworkFrame.tsx';
import { PASSPORT_EASE } from './passportMotion.ts';

interface HunterRankShowcaseProps {
  snapshot: AchievementPassportSnapshot;
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  compact?: boolean;
}

export const HunterRankShowcase: React.FC<HunterRankShowcaseProps> = ({
  snapshot,
  world,
  reducedMotion,
  compact = false,
}) => {
  const hasCurrentRank = Boolean(snapshot.rankCode);
  const hasNextRank = Boolean(snapshot.nextRankCode && snapshot.nextRankRequirementPomodoros !== undefined);
  const hasRankHistory = Array.isArray(snapshot.rankHistory);

  if (!hasCurrentRank && !hasNextRank && !hasRankHistory) {
    return null;
  }

  const currentEntry = resolveRankArtworkEntry(world.worldId, snapshot.rankId || snapshot.rankCode);
  const nextEntry = hasNextRank
    ? resolveRankArtworkEntry(world.worldId, snapshot.nextRankId || snapshot.nextRankCode)
    : null;

  const base = snapshot.currentRankBasePomodoros ?? currentEntry.minPomodoros;
  const target = snapshot.nextRankRequirementPomodoros ?? 0;
  const progress = snapshot.rankProgressPomodoros ?? 0;
  const span = Math.max(1, target - base);
  const doneInTier = Math.max(0, progress - base);
  const remaining = Math.max(0, target - progress);
  const pct = hasNextRank ? Math.min(100, Math.round((doneInTier / span) * 100)) : 100;

  return (
    <motion.section
      initial={reducedMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reducedMotion ? { duration: 0.01 } : { duration: 0.4, ease: PASSPORT_EASE }}
      aria-label="Hunter Rank Showcase"
      className={`rounded-3xl border border-white/12 bg-slate-900/55 backdrop-blur-xl ${
        compact ? 'p-4 space-y-4' : 'p-6 sm:p-7 space-y-6'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p
            className="font-mono text-[10px] font-bold uppercase tracking-[0.22em]"
            style={{ color: world.palette.primaryAccent }}
          >
            RANK PROTOCOL
          </p>
          <h2 className="mt-0.5 text-lg font-bold tracking-tight text-white">
            Hunter Rank Showcase
          </h2>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-[10px] text-slate-300">
          <ShieldCheck className="h-3 w-3" style={{ color: world.palette.primaryAccent }} />
          {world.environmentTag}
        </span>
      </div>

      {/* Current -> Next Rank Comparison */}
      <div className={`grid gap-4 ${hasNextRank ? 'md:grid-cols-[1fr_auto_1fr]' : 'md:grid-cols-1'} items-center`}>
        {/* Current Rank */}
        <div className="flex items-center gap-4 rounded-2xl border border-white/10 bg-black/25 p-4">
          <RankArtworkFrame
            entry={currentEntry}
            world={world}
            displayLabel={snapshot.rankCode || currentEntry.rankLabel}
            size={compact ? 'sm' : 'md'}
            reducedMotion={reducedMotion}
          />
          <div className="min-w-0 space-y-1">
            <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
              Current Rank
            </span>
            <div className="text-xl font-black text-white">
              {snapshot.rankCode || currentEntry.rankLabel}
            </div>
            <div className="text-xs text-slate-300 truncate">
              {snapshot.rankTitle || currentEntry.rankTitle}
            </div>
            {snapshot.level !== undefined && (
              <div className="text-[11px] font-mono text-slate-400">
                Hunter Lv.{snapshot.level}
              </div>
            )}
          </div>
        </div>

        {/* Arrow Connector */}
        {hasNextRank && (
          <div className="hidden md:flex items-center justify-center">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/5"
              style={{ color: world.palette.primaryAccent }}
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
        )}

        {/* Next Rank */}
        {hasNextRank && nextEntry && (
          <div className="flex items-center gap-4 rounded-2xl border border-white/10 bg-black/20 p-4">
            <RankArtworkFrame
              entry={nextEntry}
              world={world}
              displayLabel={snapshot.nextRankCode || nextEntry.rankLabel}
              size={compact ? 'sm' : 'md'}
              reducedMotion={reducedMotion}
              subtle
            />
            <div className="min-w-0 flex-1 space-y-1.5">
              <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                Next Rank
              </span>
              <div className="text-lg font-bold text-slate-100">
                {snapshot.nextRankCode || nextEntry.rankLabel}
              </div>
              <div className="text-xs text-slate-300 truncate">
                {snapshot.nextRankTitle || nextEntry.rankTitle}
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                {Boolean(snapshot.rankTitle?.includes('Stage ')) && target === 100 && base === 0
                  ? `${pct}% rank promotion progress · ${remaining}% remaining`
                  : `${progress.toLocaleString()} / ${target.toLocaleString()} verified sessions · ${remaining.toLocaleString()} remaining`}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <motion.div
                  className="h-full rounded-full"
                  initial={reducedMotion ? false : { width: 0 }}
                  animate={{ width: `${pct}%` }}
                  transition={reducedMotion ? { duration: 0.01 } : { duration: 0.65, ease: PASSPORT_EASE }}
                  style={{
                    background: `linear-gradient(90deg, ${world.palette.primaryAccent}, ${world.palette.secondaryAccent})`,
                  }}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 7-Rank World Progression Showcase (Read-Only Public Projection) */}
      {hasCurrentRank && (
        <div className="border-t border-white/10 pt-4 space-y-3" data-passport-rank-gallery={world.worldId}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-slate-300">
              7-Rank World Ladder
            </h3>
            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
              Tier {currentEntry.rankOrder} of 7
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2">
            {listWorldRankArtwork(world.worldId).map((rankEntry) => {
              const isCurrent = rankEntry.rankOrder === currentEntry.rankOrder;
              const isLocked = rankEntry.rankOrder > currentEntry.rankOrder;
              return (
                <div
                  key={rankEntry.rankId}
                  data-passport-rank-tier={rankEntry.rankId}
                  data-passport-rank-status={isCurrent ? 'current' : isLocked ? 'locked' : 'unlocked'}
                  className="flex flex-col items-center rounded-2xl border p-2 text-center transition-colors"
                  style={{
                    borderColor: isCurrent
                      ? world.palette.borderActive
                      : !isLocked
                      ? 'rgba(255,255,255,0.14)'
                      : 'rgba(255,255,255,0.06)',
                    backgroundColor: isCurrent
                      ? `${world.palette.primaryAccent}1e`
                      : !isLocked
                      ? 'rgba(255,255,255,0.03)'
                      : 'rgba(2,6,23,0.35)',
                    opacity: isLocked ? 0.6 : 1,
                  }}
                >
                  <HunterRankArtwork
                    worldId={rankEntry.worldId}
                    rankId={rankEntry.rankId}
                    size="sm"
                    variant="card"
                    locked={isLocked}
                    isCurrent={isCurrent}
                    showGlow={isCurrent}
                    reducedMotion={reducedMotion}
                  />
                  <div
                    className="mt-2 w-full truncate font-mono text-[11px] font-bold"
                    style={{
                      color: isCurrent
                        ? world.palette.goldAccent
                        : !isLocked
                        ? '#F8FAFC'
                        : '#94A3B8',
                    }}
                  >
                    {rankEntry.rankName}
                  </div>
                  <div className="w-full truncate text-[10px] text-slate-400">
                    {rankEntry.rankTitle}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Rank Evolution History (strictly honest — never fabricated) */}
      {hasRankHistory && (
        <div className="border-t border-white/10 pt-4 space-y-2.5">
          <h3 className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-slate-300">
            <History className="h-3.5 w-3.5" style={{ color: world.palette.secondaryAccent }} />
            Rank Evolution History
          </h3>
          {snapshot.rankHistory && snapshot.rankHistory.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {snapshot.rankHistory.map((h) => (
                <div
                  key={h.id}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-xs"
                >
                  {h.fromRankCode && (
                    <>
                      <span className="font-mono text-slate-400">{h.fromRankCode}</span>
                      <ArrowRight className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    </>
                  )}
                  <span className="font-bold text-white">{h.toRankCode}</span>
                  {h.promotedAtMonth && (
                    <span className="font-mono text-[10px] text-slate-400">{h.promotedAtMonth}</span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              No historical rank transitions have been recorded yet. Future promotions will appear here with genuine timestamps.
            </p>
          )}
        </div>
      )}
    </motion.section>
  );
};
