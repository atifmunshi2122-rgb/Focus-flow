import React, { Suspense, lazy } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, CheckCircle2, History, Lock, ShieldCheck } from 'lucide-react';
import type { AchievementPassportSnapshot } from '../../../features/achievement-passport/types.ts';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';
import { UNIFIED_RANK_STAGES } from '../../../features/gamification/unified/unifiedRpgEngine.ts';
import { listWorldRankArtwork } from '../../../features/gamification/hunterRankArtwork.ts';
import { HunterRankArtwork } from '../HunterRankArtwork.tsx';
import { resolveRankArtworkEntry } from './artwork/RankArtworkManifest.ts';
import { RankArtworkFrame } from './artwork/RankArtworkFrame.tsx';
import { PASSPORT_EASE } from './passportMotion.ts';

const LazyPassportRankChamber = lazy(() => import('./scene/PassportRankChamber.tsx'));

interface HunterRankShowcaseProps {
  snapshot: AchievementPassportSnapshot;
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  compact?: boolean;
  enable3D?: boolean;
}

export const HunterRankShowcase: React.FC<HunterRankShowcaseProps> = ({
  snapshot,
  world,
  reducedMotion,
  compact = false,
  enable3D = true,
}) => {
  const hasCurrentRank = Boolean(snapshot.rankCode || snapshot.rankStageOrder);
  const hasCanonicalProgress = snapshot.rankProgressPercent !== undefined;
  const hasLegacyNextRank =
    !hasCanonicalProgress &&
    Boolean(snapshot.nextRankCode && snapshot.nextRankRequirementPomodoros !== undefined);
  const hasNextRank = Boolean(snapshot.nextRankCode && (hasCanonicalProgress || hasLegacyNextRank));
  const hasRankHistory = Array.isArray(snapshot.rankHistory);

  if (!hasCurrentRank && !hasNextRank && !hasRankHistory) {
    return null;
  }

  const currentEntry = resolveRankArtworkEntry(world.worldId, snapshot.rankId || snapshot.rankCode);
  const nextEntry = hasNextRank
    ? resolveRankArtworkEntry(world.worldId, snapshot.nextRankId || snapshot.nextRankCode)
    : null;

  // Canonical 21-stage resolution (falls back to stage order from tier only when explicitly present)
  const resolvedStageOrder =
    typeof snapshot.rankStageOrder === 'number' && snapshot.rankStageOrder >= 1
      ? Math.min(21, snapshot.rankStageOrder)
      : null;

  // Compute progress cleanly WITHOUT treating percentage as raw completed pomodoros
  let pct = 100;
  let progressLabelText = '';
  if (hasCanonicalProgress && hasNextRank) {
    pct = Math.max(0, Math.min(100, snapshot.rankProgressPercent ?? 0));
    if (
      snapshot.rankProgressCurrent !== undefined &&
      snapshot.rankProgressTarget !== undefined &&
      snapshot.rankProgressTarget > 0
    ) {
      const remaining = Math.max(
        0,
        snapshot.rankRemainingRequirement ?? snapshot.rankProgressTarget - snapshot.rankProgressCurrent
      );
      progressLabelText = `${snapshot.rankProgressCurrent.toLocaleString()} / ${snapshot.rankProgressTarget.toLocaleString()} (${pct}%) · ${remaining.toLocaleString()} remaining`;
    } else {
      const remainingPct = Math.max(0, 100 - pct);
      progressLabelText = `${pct}% rank promotion progress · ${remainingPct}% remaining`;
    }
  } else if (hasLegacyNextRank) {
    const base = snapshot.currentRankBasePomodoros ?? currentEntry.minPomodoros;
    const target = snapshot.nextRankRequirementPomodoros ?? 0;
    const progress = snapshot.rankProgressPomodoros ?? 0;
    const span = Math.max(1, target - base);
    const doneInTier = Math.max(0, progress - base);
    const remaining = Math.max(0, target - progress);
    pct = Math.min(100, Math.round((doneInTier / span) * 100));
    progressLabelText = `${progress.toLocaleString()} / ${target.toLocaleString()} verified sessions · ${remaining.toLocaleString()} remaining`;
  }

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
            RANK PROTOCOL · 21 STAGES
          </p>
          <h2 className="mt-0.5 text-lg font-bold tracking-tight text-white">
            Hunter Rank Evolution
          </h2>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-[10px] text-slate-300">
          <ShieldCheck className="h-3 w-3" style={{ color: world.palette.primaryAccent }} />
          {resolvedStageOrder ? `Stage ${resolvedStageOrder} / 21` : world.environmentTag}
        </span>
      </div>

      {/* Previous -> Current -> Next Stage Comparison */}
      <div
        className={`grid gap-3 ${
          hasNextRank ? (snapshot.previousRankCode && !compact ? 'lg:grid-cols-[0.7fr_1.1fr_auto_1.1fr]' : 'md:grid-cols-[1fr_auto_1fr]') : 'md:grid-cols-1'
        } items-center`}
      >
        {snapshot.previousRankCode && !compact && (
          <div className="rounded-2xl border border-white/8 bg-black/20 p-3.5 text-xs opacity-80 space-y-0.5">
            <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
              Previous Stage
            </span>
            <div className="font-bold text-slate-200 truncate">{snapshot.previousRankCode}</div>
          </div>
        )}

        {/* Current Rank */}
        <div
          className="flex items-center gap-4 rounded-2xl border p-4"
          style={{
            borderColor: world.palette.borderActive,
            backgroundColor: `${world.palette.primaryAccent}12`,
          }}
        >
          <RankArtworkFrame
            entry={currentEntry}
            world={world}
            displayLabel={snapshot.rankCode || currentEntry.rankLabel}
            size={compact ? 'sm' : 'md'}
            reducedMotion={reducedMotion}
          />
          <div className="min-w-0 space-y-1">
            <span className="font-mono text-[10px] uppercase tracking-wider text-slate-300">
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
                Overall Lv.{snapshot.level}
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
                Next Stage
              </span>
              <div className="text-lg font-bold text-slate-100">
                {snapshot.nextRankCode || nextEntry.rankLabel}
              </div>
              <div className="text-xs text-slate-300 truncate">
                {snapshot.nextRankTitle || nextEntry.rankTitle}
              </div>
              {progressLabelText && (
                <div className="text-[11px] font-mono text-slate-400">{progressLabelText}</div>
              )}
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

      {/* Interactive 3D 21-Stage Rank Evolution Chamber */}
      {resolvedStageOrder !== null && enable3D && (
        <Suspense
          fallback={
            <div className="grid h-[260px] place-items-center rounded-2xl border border-white/10 bg-slate-950/50 text-xs font-mono text-slate-400">
              Loading 3D Rank Evolution Chamber…
            </div>
          }
        >
          <LazyPassportRankChamber
            worldId={world.worldId}
            currentStageOrder={resolvedStageOrder}
            reducedMotion={reducedMotion}
          />
        </Suspense>
      )}

      {/* Full Canonical 21-Stage Ladder (7 Tiers × 3 Substages) */}
      {resolvedStageOrder !== null && (
        <div
          className="border-t border-white/10 pt-4 space-y-3"
          data-testid="canonical-21-stage-ladder"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-slate-300">
              Canonical 21-Stage Progression Ladder
            </h3>
            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
              {resolvedStageOrder} / 21 unlocked
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-1.5">
            {UNIFIED_RANK_STAGES.map((stage) => {
              const isCurrent = stage.stageOrder === resolvedStageOrder;
              const isUnlocked = stage.stageOrder < resolvedStageOrder;
              const isLocked = stage.stageOrder > resolvedStageOrder;
              return (
                <div
                  key={stage.id}
                  data-stage-status={isCurrent ? 'current' : isUnlocked ? 'unlocked' : 'locked'}
                  className="min-w-0 overflow-hidden flex flex-col items-center justify-center rounded-xl border px-1.5 py-2 text-center transition-colors"
                  style={{
                    borderColor: isCurrent
                      ? world.palette.borderActive
                      : isUnlocked
                        ? 'rgba(52, 211, 153, 0.35)'
                        : 'rgba(255,255,255,0.07)',
                    backgroundColor: isCurrent
                      ? `${world.palette.primaryAccent}24`
                      : isUnlocked
                        ? 'rgba(16, 185, 129, 0.08)'
                        : 'rgba(2, 6, 23, 0.4)',
                    opacity: isLocked ? 0.58 : 1,
                  }}
                >
                  <div className="flex max-w-full min-w-0 items-center justify-center gap-1 font-mono text-[9px] font-bold leading-tight text-white">
                    {isUnlocked ? (
                      <CheckCircle2 className="h-2.5 w-2.5 text-emerald-400 shrink-0" aria-hidden="true" />
                    ) : isLocked ? (
                      <Lock className="h-2.5 w-2.5 text-slate-500 shrink-0" aria-hidden="true" />
                    ) : null}
                    <span className="truncate">{stage.defaultLabel}</span>
                  </div>
                  <span className="font-mono text-[8.5px] text-slate-400">
                    Lv.{stage.minLevel}+
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 7-Tier World Artwork Gallery (Preserved & Read-Only) */}
      {hasCurrentRank && (
        <div className="border-t border-white/10 pt-4 space-y-3" data-passport-rank-gallery={world.worldId}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-slate-300">
              7-Tier World Artwork Ladder
            </h3>
            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
              Tier {currentEntry.rankOrder} of 7
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 2xl:grid-cols-7 gap-2">
            {listWorldRankArtwork(world.worldId).map((rankEntry) => {
              const isCurrent = rankEntry.rankOrder === currentEntry.rankOrder;
              const isLocked = rankEntry.rankOrder > currentEntry.rankOrder;
              return (
                <div
                  key={rankEntry.rankId}
                  data-passport-rank-tier={rankEntry.rankId}
                  data-passport-rank-status={isCurrent ? 'current' : isLocked ? 'locked' : 'unlocked'}
                  className="min-w-0 flex flex-col items-center rounded-2xl border p-2.5 text-center transition-colors"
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
                    className="mt-2 w-full whitespace-normal leading-tight font-mono text-[10px] font-bold"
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
                  <div className="mt-0.5 w-full whitespace-normal leading-tight text-[9.5px] text-slate-400">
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
