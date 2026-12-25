import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Award, BookOpen, Clock, Flame, Shield, Sparkles, Swords, Target } from 'lucide-react';
import type {
  AchievementPassportSnapshot,
  PassportThemeId,
} from '../../../features/achievement-passport/types.ts';
import { resolveWorldPresentation } from '../../../features/gamification/worlds/worldRegistry.ts';
import { HolographicRankEmblem } from './HolographicRankEmblem.tsx';
import { XPProgressReveal } from './XPProgressReveal.tsx';
import { HolographicMetricCard } from './HolographicMetricCard.tsx';
import { AchievementTrophyCard } from './AchievementTrophyCard.tsx';
import { CinematicTimeline } from './CinematicTimeline.tsx';
import { PASSPORT_EASE } from './passportMotion.ts';

interface IdentityRevealPanelProps {
  snapshot: AchievementPassportSnapshot;
  reducedMotion: boolean;
  allow3DTilt: boolean;
  compact?: boolean;
  showUnavailableMetricsNotice?: boolean;
  renderAvatar?: (avatarUrl: string, displayName?: string) => React.ReactNode;
}

/**
 * Shared Hunter Identity Chamber + Progression Showcase + Trophy Chamber +
 * Academic Milestones + Timeline. Used identically by Page Two (Public Portal)
 * and Page One (Live Miniature Preview inside Passport Forge).
 */
export const IdentityRevealPanel: React.FC<IdentityRevealPanelProps> = ({
  snapshot,
  reducedMotion,
  allow3DTilt,
  compact = false,
  showUnavailableMetricsNotice = false,
  renderAvatar,
}) => {
  const worldId: PassportThemeId = snapshot.themeId || 'solo_leveling';
  const world = useMemo(() => resolveWorldPresentation(worldId), [worldId]);

  const [heroTilt, setHeroTilt] = useState<{ rx: number; ry: number; active: boolean }>({
    rx: 0,
    ry: 0,
    active: false,
  });

  const metricCards = useMemo(() => {
    const items: Array<{
      label: string;
      valueText: string;
      numericValue?: number;
      suffix?: string;
      sublabel?: string;
      icon: React.ReactNode;
    }> = [];

    if (snapshot.totalFocusSessions !== undefined) {
      items.push({
        label: 'Focus Sessions',
        valueText: snapshot.totalFocusSessions.toLocaleString(),
        numericValue: snapshot.totalFocusSessions,
        sublabel: 'Verified work completions',
        icon: <Target className="h-4 w-4" aria-hidden="true" />,
      });
    }
    if (snapshot.totalFocusMinutes !== undefined) {
      items.push({
        label: 'Focus Minutes',
        valueText: `${snapshot.totalFocusMinutes.toLocaleString()}m`,
        numericValue: snapshot.totalFocusMinutes,
        suffix: 'm',
        sublabel: 'Actual recorded duration',
        icon: <Clock className="h-4 w-4" aria-hidden="true" />,
      });
    }
    if (snapshot.completedQuestsCount !== undefined) {
      items.push({
        label: 'Quests Cleared',
        valueText: snapshot.completedQuestsCount.toLocaleString(),
        numericValue: snapshot.completedQuestsCount,
        sublabel: 'Daily directives claimed',
        icon: <Sparkles className="h-4 w-4" aria-hidden="true" />,
      });
    }
    if (snapshot.todayVerifiedPomodoros !== undefined) {
      items.push({
        label: 'Today Verified Focus',
        valueText: snapshot.todayVerifiedPomodoros.toLocaleString(),
        numericValue: snapshot.todayVerifiedPomodoros,
        sublabel: 'Sessions completed today',
        icon: <Target className="h-4 w-4" aria-hidden="true" />,
      });
    }
    if (snapshot.clearedDungeonsCount !== undefined) {
      items.push({
        label: 'Gates Cleared',
        valueText: snapshot.clearedDungeonsCount.toLocaleString(),
        numericValue: snapshot.clearedDungeonsCount,
        sublabel: 'Dungeon portals conquered',
        icon: <Swords className="h-4 w-4" aria-hidden="true" />,
      });
    }
    if (snapshot.completedStudyTopicsCount !== undefined) {
      items.push({
        label: 'Study Topics',
        valueText: snapshot.completedStudyTopicsCount.toLocaleString(),
        numericValue: snapshot.completedStudyTopicsCount,
        sublabel:
          snapshot.academicLevel !== undefined
            ? `Academic Lv. ${snapshot.academicLevel}`
            : 'Mastered syllabus topics',
        icon: <BookOpen className="h-4 w-4" aria-hidden="true" />,
      });
    } else if (snapshot.academicLevel !== undefined) {
      items.push({
        label: 'Academic Level',
        valueText: `Lv. ${snapshot.academicLevel}`,
        numericValue: snapshot.academicLevel,
        sublabel: 'Study OS progression',
        icon: <Award className="h-4 w-4" aria-hidden="true" />,
      });
    }
    if (snapshot.bestStreakDays !== undefined) {
      items.push({
        label: 'Best Streak',
        valueText: `${snapshot.bestStreakDays.toLocaleString()}d`,
        numericValue: snapshot.bestStreakDays,
        suffix: 'd',
        sublabel: 'Longest active streak',
        icon: <Flame className="h-4 w-4" aria-hidden="true" />,
      });
    }
    if (snapshot.habitConsistencyPct !== undefined) {
      items.push({
        label: 'Habit Consistency',
        valueText: `${snapshot.habitConsistencyPct}%`,
        numericValue: snapshot.habitConsistencyPct,
        suffix: '%',
        sublabel: '30-day scheduled rate',
        icon: <Award className="h-4 w-4" aria-hidden="true" />,
      });
    }
    return items;
  }, [snapshot]);

  return (
    <div className={compact ? 'space-y-4' : 'space-y-7'}>
      {/* HERO IDENTITY CHAMBER */}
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
          setHeroTilt({ rx: (0.5 - py) * 3, ry: (px - 0.5) * 3, active: true });
        }}
        onPointerLeave={() => {
          if (heroTilt.active) setHeroTilt({ rx: 0, ry: 0, active: false });
        }}
        className={`relative overflow-hidden border shadow-2xl backdrop-blur-2xl transition-transform duration-200 will-change-transform ${
          compact ? 'rounded-3xl p-4 sm:p-5' : 'rounded-[2rem] p-6 sm:p-10'
        }`}
        style={{
          background: world.palette.surfaceGlass,
          borderColor: world.palette.borderActive,
          transform:
            allow3DTilt && !compact && heroTilt.active
              ? `perspective(1200px) rotateX(${heroTilt.rx.toFixed(2)}deg) rotateY(${heroTilt.ry.toFixed(2)}deg)`
              : undefined,
          boxShadow: `0 26px 70px rgba(0, 0, 0, 0.58), 0 0 42px ${world.palette.primaryAccent}1f, inset 0 1px 0 rgba(255, 255, 255, 0.14)`,
        }}
      >
        {/* Layered World Artwork & Contrast Scrim */}
        {world.heroAsset?.src && (
          <img
            src={world.heroAsset.src}
            alt=""
            aria-hidden="true"
            loading={world.heroAsset.loading}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-30"
            style={{ objectPosition: world.heroAsset.focalPoint }}
          />
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{ backgroundImage: world.palette.scrimGradient }}
        />

        {/* Animated Top Energy Line */}
        {!reducedMotion && (
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
            style={{
              background: `linear-gradient(90deg, transparent, ${world.palette.primaryAccent}, ${world.palette.secondaryAccent}, transparent)`,
            }}
            animate={{ opacity: [0.45, 0.95, 0.45] }}
            transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
          />
        )}

        {/* Protocol Header Strip */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{
                backgroundColor: world.palette.primaryAccent,
                boxShadow: `0 0 8px ${world.palette.primaryAccent}`,
              }}
              aria-hidden="true"
            />
            <p
              className="font-mono text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.26em]"
              style={{ color: world.palette.primaryAccent }}
            >
              FOCUSFLOW // HUNTER IDENTITY PROTOCOL
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-slate-200">
              READ-ONLY
            </span>
            <span
              className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold tracking-wider"
              style={{
                borderColor: world.palette.borderSubtle,
                color: world.palette.goldAccent,
                backgroundColor: 'rgba(255,255,255,0.04)',
              }}
            >
              <Shield className="h-3 w-3" aria-hidden="true" />
              {snapshot.metricTrust === 'server-derived'
                ? 'SERVER SNAPSHOT'
                : 'Owner-published FocusFlow snapshot'}
            </span>
          </div>
        </div>

        {/* Hero Identity Content */}
        <div
          className={`relative z-10 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between ${
            compact ? 'mt-4' : 'mt-7'
          }`}
        >
          <div className="flex flex-wrap items-center gap-4 sm:gap-5 min-w-0">
            {snapshot.rankCode && (
              <HolographicRankEmblem
                rankCode={snapshot.rankCode}
                world={world}
                reducedMotion={reducedMotion}
                size={compact ? 'md' : 'lg'}
                animatedEntrance={!compact}
              />
            )}

            <div className="flex items-center gap-3.5 min-w-0 flex-1">
              {snapshot.avatarUrl &&
                (renderAvatar ? (
                  renderAvatar(snapshot.avatarUrl, snapshot.displayName)
                ) : (
                  <div
                    className="relative shrink-0 rounded-2xl p-[2px]"
                    style={{
                      background: `linear-gradient(135deg, ${world.palette.primaryAccent}, ${world.palette.secondaryAccent})`,
                    }}
                  >
                    <img
                      src={snapshot.avatarUrl}
                      alt={`${snapshot.displayName || 'FocusFlow player'} avatar`}
                      width={compact ? 52 : 76}
                      height={compact ? 52 : 76}
                      referrerPolicy="no-referrer"
                      className={`rounded-[14px] bg-slate-950 object-cover ${
                        compact ? 'h-12 w-12' : 'h-16 w-16 sm:h-[76px] sm:w-[76px]'
                      }`}
                    />
                  </div>
                ))}

              <div className="min-w-0">
                <h1
                  className={`truncate font-black tracking-tight text-white ${
                    compact ? 'text-xl sm:text-2xl' : 'text-3xl sm:text-5xl'
                  }`}
                >
                  {snapshot.displayName || 'FocusFlow Hunter'}
                </h1>

                {(snapshot.rankCode || snapshot.rankTitle) && (
                  <p
                    className={`mt-1 font-semibold ${compact ? 'text-xs sm:text-sm' : 'text-base sm:text-lg'}`}
                    style={{ color: world.palette.primaryAccent }}
                  >
                    {snapshot.rankCode ? `${snapshot.rankCode}-Rank` : ''}
                    {snapshot.rankCode && snapshot.rankTitle ? ' · ' : ''}
                    {snapshot.rankTitle || ''}
                  </p>
                )}

                {snapshot.themeId && (
                  <p className="mt-1 font-mono text-[10px] sm:text-xs uppercase tracking-[0.22em] text-slate-400">
                    {world.environmentTag}
                  </p>
                )}
              </div>
            </div>
          </div>

          <XPProgressReveal
            level={snapshot.level}
            xp={snapshot.xp}
            xpToNextLevel={snapshot.xpToNextLevel}
            world={world}
            reducedMotion={reducedMotion}
            compact={compact}
          />
        </div>
      </motion.header>

      {/* PROGRESSION SHOWCASE */}
      {metricCards.length > 0 && (
        <section aria-labelledby="passport-metrics-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="passport-metrics-heading"
              className="font-mono text-xs font-bold uppercase tracking-[0.24em] text-slate-300"
            >
              Progression Telemetry
            </h2>
            {showUnavailableMetricsNotice && (
              <span className="text-[11px] text-slate-400">
                Live cached metrics only
              </span>
            )}
          </div>
          <div
            className={`grid gap-3 ${
              compact ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
            }`}
          >
            {metricCards.map((item, idx) => (
              <HolographicMetricCard
                key={item.label}
                label={item.label}
                valueText={item.valueText}
                numericValue={item.numericValue}
                suffix={item.suffix}
                sublabel={compact ? undefined : item.sublabel}
                icon={item.icon}
                world={world}
                reducedMotion={reducedMotion}
                allow3DTilt={allow3DTilt && !compact}
                index={idx}
              />
            ))}
          </div>
        </section>
      )}

      {/* ACHIEVEMENT TROPHY CHAMBER */}
      {snapshot.achievements && snapshot.achievements.length > 0 && (
        <section aria-labelledby="passport-achievements-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2
              id="passport-achievements-heading"
              className={`font-bold tracking-tight text-white ${
                compact ? 'text-xs uppercase tracking-[0.2em] text-slate-300' : 'text-lg sm:text-xl'
              }`}
            >
              Trophy Chamber
            </h2>
            <span className="font-mono text-xs font-medium text-slate-400">
              {snapshot.achievements.length} unlocked
            </span>
          </div>
          <div
            className={`grid gap-3 ${
              compact ? 'grid-cols-1 sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'
            }`}
          >
            {(compact ? snapshot.achievements.slice(0, 4) : snapshot.achievements).map((ach, idx) => (
              <AchievementTrophyCard
                key={ach.id}
                achievement={ach}
                world={world}
                reducedMotion={reducedMotion}
                index={idx}
                compact={compact}
              />
            ))}
          </div>
        </section>
      )}

      {/* ACADEMIC MILESTONES & GATE TIMELINE */}
      <CinematicTimeline
        items={
          compact
            ? (snapshot.academicMilestones || []).slice(0, 3)
            : snapshot.academicMilestones || []
        }
        world={world}
        reducedMotion={reducedMotion}
        heading="Verified Academic Milestones"
        headingId="passport-academic-milestones-heading"
        compact={compact}
      />

      <CinematicTimeline
        items={compact ? (snapshot.timeline || []).slice(0, 3) : snapshot.timeline || []}
        world={world}
        reducedMotion={reducedMotion}
        heading="Milestone Timeline"
        headingId="passport-timeline-heading"
        compact={compact}
      />
    </div>
  );
};
