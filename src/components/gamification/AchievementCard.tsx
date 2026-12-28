import React from 'react';
import {
  Award,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  Flame,
  Lock,
  Moon,
  Sparkles,
  Star,
  Sun,
  Swords,
  Target,
  Wallet,
  Zap,
} from 'lucide-react';
import type { Achievement, AchievementRarity } from '../../features/gamification/types.ts';
import { VIRUS_UI } from './virusTheme.ts';
import { TrophyArtIcon, resolveTrophyArtVariant } from './TrophyArtIcons.tsx';

interface AchievementCardProps {
  achievement: Achievement;
  onSelect?: (achievement: Achievement) => void;
  isFavorite?: boolean;
  onToggleFavorite?: (id: string) => void;
}

export const RARITY_STYLES: Record<
  AchievementRarity,
  { label: string; badgeClass: string; barClass: string }
> = {
  common: {
    label: 'Common',
    badgeClass: 'bg-[#182238] text-[#929CB1] border-[#24324F]',
    barClass: 'bg-[#929CB1]',
  },
  rare: {
    label: 'Rare',
    badgeClass: 'bg-[#9878FF]/15 text-[#B8A0FF] border-[#9878FF]/30',
    barClass: 'bg-[#9878FF]',
  },
  epic: {
    label: 'Epic',
    badgeClass: 'bg-[#9878FF]/20 text-[#F4F5FA] border-[#B8A0FF]/40',
    barClass: 'bg-gradient-to-r from-[#9878FF] to-[#B8A0FF]',
  },
  legendary: {
    label: 'Legendary',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-400/35',
    barClass: 'bg-gradient-to-r from-amber-500 to-amber-300',
  },
};

export function AchievementGlyph({
  id,
  category,
  className = 'w-4 h-4',
}: {
  id: string;
  category?: string;
  className?: string;
}) {
  if (id.startsWith('night_owl')) return <Moon className={className} />;
  if (id.startsWith('early_bird')) return <Sun className={className} />;
  if (id.startsWith('deep_block') || id === 'focus_master') return <Target className={className} />;
  if (id.startsWith('active_')) return <Calendar className={className} />;
  if (id === 'study_warrior' || id === 'streak_60') return <Swords className={className} />;
  if (id === 'century_club' || id.startsWith('xp_25') || id.startsWith('xp_50')) return <Crown className={className} />;
  if (id.startsWith('xp_')) return <Zap className={className} />;

  switch (category) {
    case 'tasks':
      return <CheckCircle2 className={className} />;
    case 'focus':
      return <Clock className={className} />;
    case 'streaks':
      return <Flame className={className} />;
    case 'academics':
      return <BookOpen className={className} />;
    case 'habits':
      return <Sparkles className={className} />;
    case 'finance':
      return <Wallet className={className} />;
    case 'milestones':
      return <Crown className={className} />;
    default:
      return <Award className={className} />;
  }
}

export function getAchievementProgressStats(achievement: Achievement): {
  safeProgress: number;
  safeRequirement: number;
  percent: number;
  isCompleted: boolean;
} {
  const safeRequirement = Math.max(1, Math.floor(achievement.requirement || 1));
  const safeProgress = Math.max(0, Math.floor(achievement.progress || 0));
  const isCompleted = Boolean(achievement.unlocked) && safeProgress >= safeRequirement;
  const percent = isCompleted
    ? 100
    : Math.min(99, Math.max(0, Math.round((safeProgress / safeRequirement) * 100)));
  return { safeProgress, safeRequirement, percent, isCompleted };
}

export function resolveAchievementSourceMeta(achievement: Achievement): {
  label: string;
  targetTab?: 'study' | 'tasks' | 'focus' | 'habits' | 'finance' | 'hunter_system';
  actionLabel?: string;
} {
  const id = achievement.id || '';
  if (achievement.category === 'academics') {
    if (id.startsWith('rev_')) {
      return {
        label: 'Study OS · Spaced Revisions',
        targetTab: 'study',
        actionLabel: 'Open Study OS Revisions',
      };
    }
    return {
      label: 'Study OS · Syllabus Topics',
      targetTab: 'study',
      actionLabel: 'Open Study OS Syllabus',
    };
  }
  if (achievement.category === 'streaks') {
    return {
      label: 'Focus Lab & Habit Streaks',
      targetTab: 'hunter_system',
      actionLabel: 'Open Hunter Academic Profile',
    };
  }
  if (achievement.category === 'focus') {
    return { label: 'Focus Lab · Verified Sessions', targetTab: 'focus', actionLabel: 'Open Focus Timer' };
  }
  if (achievement.category === 'tasks') {
    return { label: 'Tasks & Study Plans', targetTab: 'tasks', actionLabel: 'Open Tasks' };
  }
  if (achievement.category === 'habits') {
    return { label: 'Habits & Streaks', targetTab: 'habits', actionLabel: 'Open Habits' };
  }
  if (achievement.category === 'finance') {
    return { label: 'Bills & Savings Goals', targetTab: 'finance', actionLabel: 'Open Finance' };
  }
  return { label: 'Study RPG Lifetime Progression' };
}

export default function AchievementCard({
  achievement,
  onSelect,
  isFavorite = false,
  onToggleFavorite,
}: AchievementCardProps) {
  const rarity: AchievementRarity = achievement.rarity || 'common';
  const style = RARITY_STYLES[rarity];
  const { safeProgress, safeRequirement, percent, isCompleted } =
    getAchievementProgressStats(achievement);
  const displayedCount = Math.min(safeProgress, safeRequirement);

  const artVariant = resolveTrophyArtVariant({
    id: achievement.id,
    category: achievement.category,
    rarity,
    rewardXP: achievement.rewardXP,
  });

  return (
    <div
      className={`group w-full text-left p-4 ${VIRUS_UI.cardInteractive} ${
        isCompleted
          ? 'border-violet-400/35 bg-gradient-to-br from-[#101730] via-[#0B1021] to-[#080D1B] shadow-[0_0_24px_-12px_rgba(152,120,255,0.35)]'
          : 'opacity-75 bg-[#070B16]/90 border-[#1A233A]'
      }`}
    >
      <div className="flex items-start gap-3.5">
        <button
          type="button"
          onClick={() => onSelect?.(achievement)}
          className={`cursor-pointer w-12 h-12 rounded-xl flex items-center justify-center shrink-0 border ${
            isCompleted
              ? rarity === 'legendary'
                ? 'bg-gradient-to-b from-amber-500/15 to-[#0B1020] border-amber-400/35'
                : rarity === 'epic'
                  ? 'bg-gradient-to-b from-purple-500/15 to-[#0B1020] border-purple-400/35'
                  : 'bg-[#0B1020] border-emerald-500/30'
              : 'bg-[#0E1525] border-[#24324F]'
          }`}
          aria-label={`Inspect ${achievement.title}`}
        >
          <TrophyArtIcon
            variant={artVariant}
            className="w-10 h-10 group-hover:scale-110"
            locked={!isCompleted}
          />
        </button>

        <div className="flex-1 min-w-0 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              onClick={() => onSelect?.(achievement)}
              className="cursor-pointer min-w-0 text-left flex-1"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <h3 className="text-sm font-semibold text-[#F4F5FA] truncate min-w-0">{achievement.title}</h3>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold border shrink-0 whitespace-nowrap ${style.badgeClass}`}
                >
                  {style.label}
                </span>
              </div>
              <p className="text-xs text-[#929CB1] mt-0.5 line-clamp-2">{achievement.description}</p>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              {isCompleted && onToggleFavorite && (
                <button
                  type="button"
                  onClick={() => onToggleFavorite(achievement.id)}
                  title={isFavorite ? 'Remove from favourites' : 'Pin to Trophy Room & Hero'}
                  aria-label={isFavorite ? `Unpin ${achievement.title}` : `Pin ${achievement.title}`}
                  className="cursor-pointer p-1 rounded-md hover:bg-[#182238] text-[#929CB1] hover:text-amber-400 transition-colors"
                >
                  <Star
                    className={`w-3.5 h-3.5 ${isFavorite ? 'text-amber-400 fill-amber-400' : ''}`}
                  />
                </button>
              )}

              {isCompleted ? (
                <span
                  className="w-5 h-5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center shrink-0"
                  title="Unlocked"
                  aria-label="Unlocked"
                >
                  <Check className="w-3 h-3 stroke-[2.75]" />
                </span>
              ) : (
                <span
                  className="w-5 h-5 rounded-full bg-[#182238] border border-[#24324F] text-[#929CB1] flex items-center justify-center shrink-0"
                  title="Locked"
                  aria-label="Locked"
                >
                  <Lock className="w-2.5 h-2.5" />
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onSelect?.(achievement)}
            className="cursor-pointer w-full text-left space-y-1"
          >
            <div className="h-1.5 w-full rounded-full bg-[#182238] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  isCompleted ? 'bg-emerald-400' : style.barClass
                }`}
                style={{ width: `${percent}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
              <span className={isCompleted ? 'text-emerald-400 font-semibold' : 'text-[#929CB1]'}>
                {displayedCount.toLocaleString()} / {safeRequirement.toLocaleString()} ({percent}%)
              </span>
              <span className="text-[var(--virus-accent-soft,#B8A0FF)] font-semibold">
                +{achievement.rewardXP} XP
              </span>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}
