import React from 'react';
import { motion } from 'motion/react';
import {
  Award,
  Bell,
  Crown,
  Flame,
  Gift,
  Shield,
  SlidersHorizontal,
  Star,
  Trophy,
  Zap,
} from 'lucide-react';
import type { Achievement, XPProgress } from '../../features/gamification/types.ts';
import { getLevelTitle, getNextLevelMilestone } from '../../features/gamification/reward-config.ts';
import { getXPForLevelGap } from '../../features/gamification/xp-calculator.ts';
import { useMotionPreferences } from '../ui/MotionPrimitives.tsx';
import { VIRUS_UI } from './virusTheme.ts';
import { TrophyArtIcon, resolveTrophyArtVariant } from './TrophyArtIcons.tsx';

interface GamificationHUDProps {
  progress: XPProgress;
  streak: number;
  dailyXP: number;
  leaderboardRank?: number | null;
  playerName?: string;
  playerAvatarUrl?: string;
  customTitle?: string | null;
  favoriteAchievements?: Achievement[];
  unreadNotifications?: number;
  onOpenAchievements: () => void;
  onOpenLeaderboard: () => void;
  onOpenNotifications?: () => void;
  onOpenPersonalize?: () => void;
  onSelectAchievement?: (ach: Achievement) => void;
}

export default function GamificationHUD({
  progress,
  streak,
  dailyXP,
  leaderboardRank = null,
  playerName,
  playerAvatarUrl,
  customTitle = null,
  favoriteAchievements = [],
  unreadNotifications = 0,
  onOpenAchievements,
  onOpenLeaderboard,
  onOpenNotifications,
  onOpenPersonalize,
  onSelectAchievement,
}: GamificationHUDProps) {
  const { isDisabled } = useMotionPreferences();
  const rankTitle = customTitle || getLevelTitle(progress.level);
  const nextMilestone = getNextLevelMilestone(progress.level);
  const gapRequired = progress.levelXPRequired ?? getXPForLevelGap(progress.level);
  const xpRemaining = Math.max(0, gapRequired - progress.currentLevelXP);
  const pct = Math.min(100, Math.max(0, progress.progressPercent));
  const displayName = playerName || 'Virus Scholar';

  return (
    <section
      aria-label="Player Profile and XP Progression"
      className={`${VIRUS_UI.card} p-5 sm:p-6 space-y-4`}
    >
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-center">
        {/* Left: Player Avatar, Rank, Level Badge & XP Progression */}
        <div className="xl:col-span-7 flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
          {/* Avatar + Level Crest */}
          <div className="relative shrink-0 w-16 h-16">
            <div className="w-16 h-16 rounded-2xl bg-[#182238] border border-[#24324F] overflow-hidden flex items-center justify-center text-lg font-bold text-[var(--virus-accent-soft,#B8A0FF)]">
              {playerAvatarUrl ? (
                <img
                  src={playerAvatarUrl}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                displayName.charAt(0).toUpperCase()
              )}
            </div>
            <span
              className="absolute -bottom-1.5 -right-1.5 px-1.5 py-0.5 rounded-md bg-[var(--virus-accent,#9878FF)] text-[#0B1020] text-[10px] font-extrabold font-mono tabular-nums border-2 border-[#121A2B]"
              title={`Level ${progress.level}`}
            >
              LV {progress.level}
            </span>
          </div>

          <div className="flex-1 min-w-0 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                <h1 className="text-base sm:text-lg font-semibold tracking-tight text-[#F4F5FA] truncate">
                  {displayName}
                </h1>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--virus-accent-bg,rgba(152,120,255,0.14))] text-[var(--virus-accent-soft,#B8A0FF)] border border-[var(--virus-accent-border,rgba(152,120,255,0.34))]">
                  <Shield className="w-3 h-3" />
                  {rankTitle}
                </span>
              </div>

              <span className="text-xs sm:text-sm font-mono font-semibold text-[var(--virus-accent-soft,#B8A0FF)] tabular-nums">
                {progress.totalXP.toLocaleString()} XP
              </span>
            </div>

            {/* Animated XP Progress Track */}
            <div className="space-y-1.5">
              <div
                role="progressbar"
                aria-valuenow={Math.round(pct)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`Level ${progress.level} XP progress`}
                className="h-2 w-full rounded-full bg-[#182238] overflow-hidden border border-[#24324F]"
              >
                <motion.div
                  initial={isDisabled ? { width: `${pct}%` } : { width: 0 }}
                  animate={{ width: `${pct}%` }}
                  transition={
                    isDisabled ? { duration: 0 } : { duration: 0.7, ease: [0.22, 1, 0.36, 1] }
                  }
                  className="h-full rounded-full"
                  style={{
                    background:
                      'linear-gradient(90deg, var(--virus-accent, #9878FF) 0%, var(--virus-accent-soft, #B8A0FF) 100%)',
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#929CB1]">
                <span className="font-mono tabular-nums">
                  {progress.currentLevelXP.toLocaleString()} / {gapRequired.toLocaleString()} XP
                  <span className="text-[var(--virus-accent-soft,#B8A0FF)] ml-1.5">({pct}%)</span>
                </span>
                <span>
                  <strong className="text-[#F4F5FA] font-mono tabular-nums">
                    {xpRemaining.toLocaleString()} XP
                  </strong>{' '}
                  remaining to Level {progress.level + 1}
                </span>
              </div>
            </div>

            {/* Next Level Reward + Pinned Favourites */}
            <div className="flex flex-wrap items-center gap-2">
              {nextMilestone && (
                <div className="inline-flex items-center gap-1.5 text-xs text-[#929CB1] bg-[#182238] border border-[#24324F] rounded-lg px-2.5 py-1 max-w-full">
                  <Gift className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="truncate">
                    Next Reward (Lv.{nextMilestone.level} {nextMilestone.title}):{' '}
                    <strong className="text-[#F4F5FA] font-medium">{nextMilestone.reward}</strong>
                  </span>
                </div>
              )}

              {favoriteAchievements.slice(0, 3).map((ach) => (
                <button
                  key={ach.id}
                  type="button"
                  onClick={() => onSelectAchievement?.(ach)}
                  className="cursor-pointer inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-200 bg-amber-500/10 border border-amber-400/25 hover:border-amber-400/50 rounded-lg px-2 py-0.5 transition-colors"
                  title={`Pinned Achievement: ${ach.title}`}
                >
                  <TrophyArtIcon
                    variant={resolveTrophyArtVariant({
                      id: ach.id,
                      category: ach.category,
                      rarity: ach.rarity,
                      rewardXP: ach.rewardXP,
                    })}
                    className="w-5 h-5"
                  />
                  <span className="truncate max-w-[120px]">{ach.title}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: 3 Compact Metric Tiles + Utility Actions */}
        <div className="xl:col-span-5 flex flex-col sm:flex-row xl:flex-col gap-3">
          <div className="grid grid-cols-3 gap-2.5 flex-1">
            <div className={`${VIRUS_UI.elevated} px-3 py-2.5`}>
              <div className="flex items-center gap-1.5 text-[11px] text-[#929CB1]">
                <Flame className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="truncate">Streak</span>
              </div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#F4F5FA]">
                {streak}
                <span className="text-xs font-sans font-normal text-[#929CB1] ml-0.5">d</span>
              </div>
            </div>

            <div className={`${VIRUS_UI.elevated} px-3 py-2.5`}>
              <div className="flex items-center gap-1.5 text-[11px] text-[#929CB1]">
                <Zap className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">Today</span>
              </div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-emerald-400">
                +{dailyXP}
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenLeaderboard}
              className={`cursor-pointer text-left ${VIRUS_UI.elevated} hover:border-[var(--virus-accent-border,rgba(152,120,255,0.4))] px-3 py-2.5 transition-colors`}
              title="View XP Leaderboard"
            >
              <div className="flex items-center gap-1.5 text-[11px] text-[#929CB1]">
                <Crown className="w-3.5 h-3.5 text-[var(--virus-accent-soft,#B8A0FF)] shrink-0" />
                <span className="truncate">Rank</span>
              </div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[var(--virus-accent-soft,#B8A0FF)]">
                {leaderboardRank !== null ? `#${leaderboardRank}` : '—'}
              </div>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onOpenAchievements}
              className={`flex-1 min-w-[116px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs min-h-[38px] ${VIRUS_UI.subtleButton}`}
            >
              <Award className="w-3.5 h-3.5 text-[var(--virus-accent-soft,#B8A0FF)] shrink-0" />
              <span className="truncate">Achievements</span>
            </button>
            <button
              type="button"
              onClick={onOpenLeaderboard}
              className={`flex-1 min-w-[112px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs min-h-[38px] ${VIRUS_UI.subtleButton}`}
            >
              <Trophy className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="truncate">Leaderboard</span>
            </button>

            {onOpenNotifications && (
              <button
                type="button"
                onClick={onOpenNotifications}
                className={`relative inline-flex items-center justify-center w-9.5 h-9.5 rounded-xl shrink-0 ${VIRUS_UI.subtleButton}`}
                aria-label="Open Notification Center"
                title="Notification Center"
              >
                <Bell className="w-4 h-4 text-[#F4F5FA]" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[var(--virus-accent,#9878FF)] text-[#0B1020] text-[9px] font-bold font-mono flex items-center justify-center">
                    {unreadNotifications > 9 ? '9+' : unreadNotifications}
                  </span>
                )}
              </button>
            )}

            {onOpenPersonalize && (
              <button
                type="button"
                onClick={onOpenPersonalize}
                className={`inline-flex items-center justify-center w-9.5 h-9.5 rounded-xl shrink-0 ${VIRUS_UI.subtleButton}`}
                aria-label="Personalize Virus RPG"
                title="Personalize"
              >
                <SlidersHorizontal className="w-4 h-4 text-[#F4F5FA]" />
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
