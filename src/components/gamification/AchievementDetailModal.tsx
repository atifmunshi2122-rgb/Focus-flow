import React, { useEffect } from 'react';
import { ArrowRight, Calendar, CheckCircle2, Database, Lock, Sparkles, Star, X } from 'lucide-react';
import type { Achievement, AchievementRarity } from '../../features/gamification/types.ts';
import {
  RARITY_STYLES,
  getAchievementProgressStats,
  resolveAchievementSourceMeta,
} from './AchievementCard.tsx';
import { TrophyArtIcon, resolveTrophyArtVariant } from './TrophyArtIcons.tsx';
import { VIRUS_UI } from './virusTheme.ts';

interface AchievementDetailModalProps {
  achievement: Achievement | null;
  onClose: () => void;
  isFavorite?: boolean;
  onToggleFavorite?: (id: string) => void;
  onNavigateTab?: (tab: 'study' | 'tasks' | 'focus' | 'habits' | 'finance' | 'hunter_system') => void;
}

export const AchievementDetailModal: React.FC<AchievementDetailModalProps> = ({
  achievement,
  onClose,
  isFavorite = false,
  onToggleFavorite,
  onNavigateTab,
}) => {
  useEffect(() => {
    if (!achievement) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [achievement, onClose]);

  if (!achievement) return null;

  const rarity: AchievementRarity = achievement.rarity || 'common';
  const style = RARITY_STYLES[rarity];
  const { safeProgress, safeRequirement, percent, isCompleted } =
    getAchievementProgressStats(achievement);
  const remaining = Math.max(0, safeRequirement - safeProgress);
  const sourceMeta = resolveAchievementSourceMeta(achievement);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-[#0B1020]/80 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="achievement-modal-title"
    >
      <div
        className={`w-full max-w-md ${VIRUS_UI.card} border-[#24324F] p-5 sm:p-6 shadow-2xl space-y-5`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-14 h-14 rounded-2xl border flex items-center justify-center shrink-0 ${
                isCompleted
                  ? rarity === 'legendary'
                    ? 'bg-gradient-to-b from-amber-500/15 to-[#0B1020] border-amber-400/40'
                    : rarity === 'epic'
                      ? 'bg-gradient-to-b from-purple-500/15 to-[#0B1020] border-purple-400/40'
                      : 'bg-[#0B1020] border-emerald-500/35'
                  : 'bg-[#0E1525] border-[#24324F]'
              }`}
            >
              <TrophyArtIcon
                variant={resolveTrophyArtVariant({
                  id: achievement.id,
                  category: achievement.category,
                  rarity,
                  rewardXP: achievement.rewardXP,
                })}
                className="w-12 h-12"
                locked={!isCompleted}
              />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wider border ${style.badgeClass}`}
                >
                  {style.label}
                </span>
                {achievement.category && (
                  <span className="text-[11px] capitalize text-[#929CB1]">
                    {achievement.category}
                  </span>
                )}
              </div>
              <h3 id="achievement-modal-title" className="text-base font-semibold text-[#F4F5FA] mt-1">
                {achievement.title}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer p-1.5 rounded-lg text-[#929CB1] hover:text-[#F4F5FA] hover:bg-[#182238] transition-colors"
            aria-label="Close achievement details"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-[#929CB1] leading-relaxed">{achievement.description}</p>

        <div className={`${VIRUS_UI.elevated} px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs`}>
          <div className="flex items-center gap-1.5 text-[#929CB1] min-w-0">
            <Database className="w-3.5 h-3.5 text-[var(--virus-accent-soft,#B8A0FF)] shrink-0" />
            <span>Verified Source:</span>
            <span className="font-semibold text-[#F4F5FA] truncate">{sourceMeta.label}</span>
          </div>
          {onNavigateTab && sourceMeta.targetTab && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigateTab(sourceMeta.targetTab!);
              }}
              className="cursor-pointer inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--virus-accent-soft,#B8A0FF)] hover:text-[#F4F5FA] shrink-0"
            >
              <span>{sourceMeta.actionLabel || 'Open'}</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className={`${VIRUS_UI.elevated} p-4 space-y-2.5`}>
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#929CB1]">Completion Progress</span>
            <span className="font-mono font-semibold text-[#F4F5FA] tabular-nums">
              {Math.min(safeProgress, safeRequirement).toLocaleString()} /{' '}
              {safeRequirement.toLocaleString()} ({percent}%)
            </span>
          </div>
          <div className="h-2 rounded-full bg-[#121A2B] overflow-hidden">
            <div
              className={`h-full rounded-full ${isCompleted ? 'bg-emerald-400' : style.barClass}`}
              style={{ width: `${percent}%` }}
            />
          </div>
          <div className="text-[11px] text-[#929CB1]">
            {isCompleted
              ? 'Requirement fulfilled — XP reward credited to your profile.'
              : `${remaining.toLocaleString()} more needed to unlock this achievement.`}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className={`${VIRUS_UI.elevated} p-3`}>
            <div className="text-[#929CB1] flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-[var(--virus-accent-soft,#B8A0FF)]" />
              Reward
            </div>
            <div className="mt-1 text-sm font-bold font-mono text-[var(--virus-accent-soft,#B8A0FF)] tabular-nums">
              +{achievement.rewardXP} XP
            </div>
          </div>

          <div className={`${VIRUS_UI.elevated} p-3`}>
            <div className="text-[#929CB1] flex items-center gap-1">
              {isCompleted ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-[#929CB1]" />
              )}
              Status
            </div>
            <div
              className={`mt-1 text-sm font-semibold ${
                isCompleted ? 'text-emerald-400' : 'text-[#F4F5FA]'
              }`}
            >
              {isCompleted ? 'Unlocked' : 'In Progress'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {isCompleted && achievement.unlockedAt ? (
            <div className="flex items-center gap-1.5 text-xs text-[#929CB1]">
              <Calendar className="w-3.5 h-3.5" />
              <span>
                Unlocked on{' '}
                {new Date(achievement.unlockedAt).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </span>
            </div>
          ) : (
            <span />
          )}

          {isCompleted && onToggleFavorite && (
            <button
              type="button"
              onClick={() => onToggleFavorite(achievement.id)}
              className={`cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                isFavorite
                  ? 'bg-amber-500/15 text-amber-300 border-amber-400/35'
                  : 'bg-[#182238] text-[#F4F5FA] border-[#24324F] hover:border-amber-400/40'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${isFavorite ? 'fill-amber-400 text-amber-400' : ''}`} />
              <span>{isFavorite ? 'Pinned to Showcase' : 'Pin as Favourite'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default AchievementDetailModal;
