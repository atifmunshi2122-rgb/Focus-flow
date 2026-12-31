import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { BookOpen, Coins, Crown, Shield, Sparkles, Swords } from 'lucide-react';
import type { GameThemeId } from '../../features/gamification/gameMode/gameModeStore.ts';
import { resolveWorldPresentation } from '../../features/gamification/worlds/worldRegistry.ts';
import { useMotionPreferences } from '../ui/MotionPrimitives.tsx';
import { AmbientParticleLayer } from './passport/AmbientParticleLayer.tsx';
import { HunterRankArtwork } from './HunterRankArtwork.tsx';
import { formatXpDisplay } from '../../features/gamification/unified/unifiedRpgEngine.ts';

export interface HunterIdentityHeroFrameProps {
  worldId: GameThemeId;
  playerName?: string | null;
  playerAvatarUrl?: string | null;
  rankId: string;
  rankLabel: string;
  rankTitle?: string | null;
  rankStageOrder: number;
  overallLevel: number;
  overallXp: number;
  currentLevelXp: number;
  levelXpRequired: number;
  overallXpStr?: string;
  currentLevelXpStr?: string;
  levelXpRequiredStr?: string;
  remainingXpStr?: string;
  progressPercent: number;
  nextStageLabel?: string | null;
  xpToNextStage?: number;
  coins: number;
  academicStats: {
    topicsMastered: number;
    revisionsCompleted: number;
    goalsCompleted: number;
    studySessionsCompleted: number;
  };
  combatStats: {
    verifiedFocusSessions: number;
    tasksCompleted: number;
  };
  localMissionBonusXp?: number;
  footerSlot?: React.ReactNode;
  isLoading: boolean;
  headerBadges?: React.ReactNode;
  headerActions?: React.ReactNode;
  worldSelector?: React.ReactNode;
}

/**
 * Original SVG/CSS Hunter Crest silhouette rendered when a user has no avatar image
 * or the avatar URL fails to load. Zero external network requests.
 */
const HunterSilhouetteFallback: React.FC<{ initial: string; accent: string }> = ({
  initial,
  accent,
}) => (
  <div
    className="relative flex h-full w-full items-center justify-center overflow-hidden bg-[#080D1C]"
    aria-hidden="true"
  >
    <svg viewBox="0 0 96 96" className="absolute inset-0 h-full w-full opacity-55">
      <defs>
        <radialGradient id="hunter-crest-bg" cx="50%" cy="35%" r="65%">
          <stop offset="0%" stopColor={accent} stopOpacity="0.38" />
          <stop offset="100%" stopColor="#060913" stopOpacity="0.95" />
        </radialGradient>
      </defs>
      <rect width="96" height="96" fill="url(#hunter-crest-bg)" />
      <polygon
        points="48,10 80,28 80,68 48,86 16,68 16,28"
        fill="none"
        stroke={accent}
        strokeOpacity="0.45"
        strokeWidth="1.5"
      />
      <path
        d="M48 26 C55 26 60 32 60 39 C60 44 57 48 53 50 L65 68 L31 68 L43 50 C39 48 36 44 36 39 C36 32 41 26 48 26 Z"
        fill={accent}
        fillOpacity="0.28"
        stroke="#E2E8F0"
        strokeOpacity="0.45"
        strokeWidth="1.2"
      />
    </svg>
    <span className="relative z-10 text-xl font-black tracking-wider text-[#F4F5FA] drop-shadow">
      {initial}
    </span>
  </div>
);

export const HunterIdentityHeroFrame: React.FC<HunterIdentityHeroFrameProps> = ({
  worldId,
  playerName,
  playerAvatarUrl,
  rankId,
  rankLabel,
  rankTitle,
  rankStageOrder,
  overallLevel,
  overallXp,
  currentLevelXp,
  levelXpRequired,
  overallXpStr,
  currentLevelXpStr,
  levelXpRequiredStr,
  remainingXpStr,
  progressPercent,
  nextStageLabel,
  xpToNextStage,
  coins,
  academicStats,
  combatStats,
  localMissionBonusXp = 0,
  footerSlot,
  isLoading,
  headerBadges,
  headerActions,
  worldSelector,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isVisible, setIsVisible] = useState(true);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const osReducedMotion = useReducedMotion();
  const { isDisabled: appMotionDisabled } = useMotionPreferences();
  const reducedMotion = Boolean(osReducedMotion || appMotionDisabled);
  const animateAmbient = !reducedMotion && isVisible;

  useEffect(() => {
    setAvatarFailed(false);
  }, [playerAvatarUrl]);

  useEffect(() => {
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setIsVisible(entry.isIntersecting);
      },
      { threshold: 0.05 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const world = resolveWorldPresentation(worldId);
  const safeName = (playerName || '').trim() || 'Hunter Initiate';
  const safeInitial = safeName.charAt(0).toUpperCase();
  const clampedPct = Math.min(100, Math.max(0, Number.isFinite(progressPercent) ? progressPercent : 0));
  const xpRemainingToLevel = Math.max(0, levelXpRequired - currentLevelXp);

  return (
    <div
      ref={containerRef}
      className="relative overflow-hidden rounded-2xl border border-violet-400/20 bg-[#060913] shadow-[0_24px_60px_-24px_rgba(0,0,0,0.9)]"
    >
      {/* Atmospheric obsidian & violet/electric-blue depth layer */}
      <AmbientParticleLayer
        world={world}
        reducedMotion={!animateAmbient}
        density="compact"
        showWorldArtwork={false}
      />

      {/* Subtle top edge silver-violet rim highlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-violet-400/50 to-transparent"
      />

      <div className="relative z-10 p-4 sm:p-6 space-y-5">
        {/* Top bar: Badges & Server Controls */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">{headerBadges}</div>
            <p className="text-xs text-slate-400">
              Single Overall XP, infinite Level &amp; Coin Wallet — Academic &amp; Combat are contribution branches.
            </p>
          </div>
          {headerActions && <div className="flex items-center gap-2 flex-wrap">{headerActions}</div>}
        </div>

        {/* World / Theme Selector */}
        {worldSelector}

        {/* Hero Centerpiece: Character/Rank Crest + Identity + XP Progress */}
        {isLoading ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 animate-pulse">
            <div className="lg:col-span-4 h-44 rounded-2xl bg-slate-800/40 border border-slate-700/40" />
            <div className="lg:col-span-8 h-44 rounded-2xl bg-slate-800/40 border border-slate-700/40" />
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
            {/* Left / Top: Central Character & Rank Crest Presentation */}
            <div className="lg:col-span-4 flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#0A0F1F]/80 backdrop-blur-md p-4 sm:p-5 relative overflow-hidden">
              {/* Breathing aura behind crest (transform + opacity only) */}
              <motion.div
                aria-hidden="true"
                className="pointer-events-none absolute w-40 h-40 rounded-full"
                style={{
                  background: `radial-gradient(circle, ${world.palette.primaryAccent}33 0%, ${world.palette.secondaryAccent}18 45%, transparent 72%)`,
                }}
                animate={
                  animateAmbient
                    ? { scale: [0.96, 1.07, 0.96], opacity: [0.55, 0.9, 0.55] }
                    : { scale: 1, opacity: 0.65 }
                }
                transition={
                  animateAmbient
                    ? { duration: 4.5, repeat: Infinity, ease: 'easeInOut' }
                    : { duration: 0 }
                }
              />

              <div className="relative flex items-center justify-center">
                <HunterRankArtwork
                  worldId={worldId}
                  rankId={rankId}
                  size="xl"
                  variant="showcase"
                  showGlow
                  showBorder
                  animation={animateAmbient ? 'float' : 'none'}
                  reducedMotion={!animateAmbient}
                  displayLabel={rankLabel}
                />

                {/* Authenticated Hunter Avatar Medallion */}
                <div
                  className="absolute -bottom-2 -right-2 w-12 h-12 rounded-xl border-2 border-[#0A0F1F] bg-[#10172A] overflow-hidden shadow-lg ring-1 ring-violet-400/40"
                  title={safeName}
                >
                  {playerAvatarUrl && !avatarFailed ? (
                    <img
                      src={playerAvatarUrl}
                      alt={safeName}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <HunterSilhouetteFallback initial={safeInitial} accent={world.palette.primaryAccent} />
                  )}
                </div>
              </div>

              <div className="mt-4 text-center space-y-0.5 min-w-0 w-full">
                <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-violet-300/80">
                  Stage {rankStageOrder} of 21
                </div>
                <div className="text-sm font-bold text-[#F4F5FA] truncate">{safeName}</div>
                <div className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-300/90">
                  <Crown className="w-3 h-3 text-amber-300 shrink-0" />
                  <span className="truncate">{rankTitle || world.environmentTag}</span>
                </div>
              </div>
            </div>

            {/* Right / Bottom: Authoritative Rank, XP Bar & Contribution Branches */}
            <div className="lg:col-span-8 space-y-4 min-w-0">
              {/* Primary Rank & XP Readout */}
              <div className="rounded-2xl border border-white/10 bg-[#0A0F1F]/80 backdrop-blur-md p-4 sm:p-5 space-y-3.5">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-slate-400">
                      <Shield className="w-3.5 h-3.5 text-violet-400" />
                      <span>Authoritative Hunter Standing</span>
                    </div>
                    <div
                      className="text-xl sm:text-2xl font-black tracking-tight text-[#F4F5FA] break-words"
                      data-testid="unified-level-rank"
                    >
                      Lv.{overallLevel} · {rankLabel}
                    </div>
                  </div>

                  <div className="text-left sm:text-right">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                      Total Authoritative XP
                    </div>
                    <div
                      className="text-lg sm:text-xl font-black font-mono tabular-nums text-violet-300"
                      data-testid="unified-xp-readout"
                    >
                      {formatXpDisplay(overallXpStr ?? overallXp)} XP
                    </div>
                  </div>
                </div>

                {/* Premium XP Progress Bar */}
                <div className="space-y-1.5">
                  <div
                    role="progressbar"
                    aria-valuenow={Math.round(clampedPct)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`Unified Level ${overallLevel} XP progress`}
                    className="relative h-2.5 w-full rounded-full bg-[#121A30] border border-white/10 overflow-hidden"
                  >
                    <motion.div
                      initial={reducedMotion ? { width: `${clampedPct}%` } : { width: 0 }}
                      animate={{ width: `${clampedPct}%` }}
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { duration: 0.75, ease: [0.22, 1, 0.36, 1] }
                      }
                      className="relative h-full rounded-full overflow-hidden"
                      style={{
                        background: `linear-gradient(90deg, ${world.palette.primaryAccent} 0%, ${world.palette.secondaryAccent} 100%)`,
                      }}
                    >
                      {animateAmbient && clampedPct > 4 && (
                        <motion.span
                          aria-hidden="true"
                          className="absolute inset-y-0 w-16 bg-gradient-to-r from-transparent via-white/35 to-transparent"
                          animate={{ x: ['-120%', '420%'] }}
                          transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut', repeatDelay: 1.4 }}
                        />
                      )}
                    </motion.div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                    <span className="font-mono tabular-nums">
                      {formatXpDisplay(currentLevelXpStr ?? currentLevelXp)} / {formatXpDisplay(levelXpRequiredStr ?? levelXpRequired)} XP
                      <span className="text-violet-300 ml-1.5 font-semibold">({clampedPct}%)</span>
                    </span>
                    <span className="text-slate-400">
                      <strong className="font-mono tabular-nums text-slate-200">
                        {formatXpDisplay(remainingXpStr ?? xpRemainingToLevel)} XP
                      </strong>{' '}
                      to Lv.{overallLevel + 1}
                      {nextStageLabel
                        ? ` · Next Rank: ${nextStageLabel}${
                            typeof xpToNextStage === 'number' && xpToNextStage > 0
                              ? ` (${xpToNextStage.toLocaleString()} XP)`
                              : ''
                          }`
                        : ''}
                    </span>
                  </div>
                </div>

                {footerSlot ? (
                  footerSlot
                ) : localMissionBonusXp > 0 ? (
                  <div
                    className="text-[11px] text-slate-400 pt-1 border-t border-white/5"
                    data-testid="local-mission-bonus-note"
                  >
                    +{localMissionBonusXp.toLocaleString()} XP local Daily Missions (browser-only, excluded from server parity)
                  </div>
                ) : null}
              </div>

              {/* Contribution Branches & Universal Coin Wallet */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-white/10 bg-[#0A0F1F]/75 p-3.5 space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-sky-400" />
                    Academic Branch (Stats Only)
                  </div>
                  <div className="text-sm font-semibold text-[#F4F5FA]">
                    {academicStats.topicsMastered} topics · {academicStats.revisionsCompleted} revisions
                  </div>
                  <div className="text-xs text-slate-400">
                    {academicStats.goalsCompleted} goals · {academicStats.studySessionsCompleted} study sessions
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-[#0A0F1F]/75 p-3.5 space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold flex items-center gap-1.5">
                    <Swords className="w-3.5 h-3.5 text-amber-400" />
                    Combat Branch &amp; Wallet
                  </div>
                  <div className="text-sm font-semibold text-[#F4F5FA]">
                    {combatStats.verifiedFocusSessions} focus · {combatStats.tasksCompleted} tasks
                  </div>
                  <div
                    className="text-xs text-amber-300 flex items-center gap-1.5 font-semibold"
                    data-testid="unified-coin-wallet"
                  >
                    <Coins className="w-3.5 h-3.5 shrink-0" />
                    <span className="font-mono tabular-nums">{coins.toLocaleString()} Universal Coins</span>
                    <Sparkles className="w-3 h-3 text-amber-200/70 ml-auto shrink-0" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default HunterIdentityHeroFrame;
