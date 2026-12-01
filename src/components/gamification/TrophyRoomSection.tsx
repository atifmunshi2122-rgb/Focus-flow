import React, { useMemo } from 'react';
import { Award, Crown, EyeOff, Lock, Sparkles, Star, Trophy } from 'lucide-react';
import type { Achievement, AchievementRarity } from '../../features/gamification/types.ts';
import { isHiddenSecretTrophy } from '../../features/gamification/virusRpgEngine.ts';
import {
  RARITY_STYLES,
  getAchievementProgressStats,
} from './AchievementCard.tsx';
import {
  TrophyArtIcon,
  resolveTrophyArtVariant,
  type TrophyArtVariant,
} from './TrophyArtIcons.tsx';
import { VirusBadge, VirusCard, VirusEmptyState, VirusProgressBar } from './VirusPrimitives.tsx';
import { VIRUS_UI } from './virusTheme.ts';

interface TrophyRoomSectionProps {
  achievements: Achievement[];
  favoriteIds: string[];
  onToggleFavorite: (id: string) => void;
  onSelectAchievement: (ach: Achievement) => void;
  onOpenAchievements: () => void;
}

const RARITY_SUMMARY_ART: Record<AchievementRarity, TrophyArtVariant> = {
  common: 'blue_star_hex',
  rare: 'silver_trophy',
  epic: 'gold_trophy',
  legendary: 'apex_trophy',
};

export const TrophyRoomSection: React.FC<TrophyRoomSectionProps> = ({
  achievements,
  favoriteIds,
  onToggleFavorite,
  onSelectAchievement,
  onOpenAchievements,
}) => {
  const { unlocked, favorites, rareShowcase, secretLocked, rarityCounts, completionPct } =
    useMemo(() => {
      const unlockedList = achievements.filter((a) => getAchievementProgressStats(a).isCompleted);
      const favSet = new Set(favoriteIds);
      const favList = unlockedList.filter((a) => favSet.has(a.id));

      const rarityOrder: Record<AchievementRarity, number> = {
        legendary: 4,
        epic: 3,
        rare: 2,
        common: 1,
      };
      const rareList = [...unlockedList]
        .sort((a, b) => {
          const ra = rarityOrder[a.rarity || 'common'];
          const rb = rarityOrder[b.rarity || 'common'];
          if (rb !== ra) return rb - ra;
          return b.rewardXP - a.rewardXP;
        })
        .slice(0, 8);

      const secretList = achievements.filter((a) => isHiddenSecretTrophy(a));

      const counts: Record<AchievementRarity, { unlocked: number; total: number }> = {
        common: { unlocked: 0, total: 0 },
        rare: { unlocked: 0, total: 0 },
        epic: { unlocked: 0, total: 0 },
        legendary: { unlocked: 0, total: 0 },
      };
      for (const a of achievements) {
        const r = a.rarity || 'common';
        counts[r].total += 1;
        if (getAchievementProgressStats(a).isCompleted) counts[r].unlocked += 1;
      }

      const pct =
        achievements.length > 0
          ? Math.round((unlockedList.length / achievements.length) * 100)
          : 0;

      return {
        unlocked: unlockedList,
        favorites: favList,
        rareShowcase: rareList,
        secretLocked: secretList,
        rarityCounts: counts,
        completionPct: pct,
      };
    }, [achievements, favoriteIds]);

  return (
    <section aria-label="Trophy Room" className="space-y-5">
      {/* Collection Summary */}
      <VirusCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#F4F5FA] flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-400" />
              Virus Trophy Room
            </h2>
            <p className="text-xs text-[#929CB1] mt-0.5">
              Showcase your pinned badges, rarest unlocked trophies, and discoverable milestones.
            </p>
          </div>
          <VirusBadge tone="accent">
            <span className="font-mono tabular-nums">
              {unlocked.length} / {achievements.length} Collected ({completionPct}%)
            </span>
          </VirusBadge>
        </div>

        <VirusProgressBar
          percent={completionPct}
          tone="accent"
          heightClass="h-2"
          ariaLabel="Trophy collection completion"
        />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          {(['common', 'rare', 'epic', 'legendary'] as const).map((r) => {
            const st = RARITY_STYLES[r];
            const c = rarityCounts[r];
            return (
              <div key={r} className={`${VIRUS_UI.elevated} p-3 flex items-center justify-between gap-2`}>
                <div className="flex items-center gap-2 min-w-0">
                  <TrophyArtIcon
                    variant={RARITY_SUMMARY_ART[r]}
                    className="w-7 h-7"
                    locked={c.unlocked === 0}
                  />
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${st.badgeClass}`}>
                    {st.label}
                  </span>
                </div>
                <span className="font-mono font-semibold text-[#F4F5FA] tabular-nums">
                  {c.unlocked}/{c.total}
                </span>
              </div>
            );
          })}
        </div>
      </VirusCard>

      {/* Pinned Favourite Showcase */}
      <VirusCard className="p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#F4F5FA] flex items-center gap-2">
            <Star className="w-4 h-4 text-amber-400" />
            Favourite Showcase ({favorites.length}/4)
          </h3>
          <button
            type="button"
            onClick={onOpenAchievements}
            className="cursor-pointer text-xs font-semibold text-[var(--virus-accent-soft,#B8A0FF)] hover:text-[#F4F5FA]"
          >
            Browse All 110 →
          </button>
        </div>

        {favorites.length === 0 ? (
          <div className={`${VIRUS_UI.elevated} p-4 text-xs text-[#929CB1]`}>
            Pin any unlocked achievement using the star icon to showcase it here and on your Player Hero.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {favorites.map((ach) => {
              const st = RARITY_STYLES[ach.rarity || 'common'];
              const artVariant = resolveTrophyArtVariant({
                id: ach.id,
                category: ach.category,
                rarity: ach.rarity,
                rewardXP: ach.rewardXP,
              });
              return (
                <div
                  key={ach.id}
                  className={`group ${VIRUS_UI.elevated} border-amber-400/40 bg-gradient-to-b from-amber-500/10 via-[#121A2B] to-[#0E1525] p-3.5 flex flex-col justify-between gap-2.5`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectAchievement(ach)}
                      className="cursor-pointer flex items-center gap-2.5 min-w-0 text-left"
                    >
                      <div className="w-12 h-12 rounded-xl bg-[#0B1020]/90 border border-amber-400/35 flex items-center justify-center shrink-0">
                        <TrophyArtIcon variant={artVariant} className="w-10 h-10 group-hover:scale-110" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#F4F5FA] truncate">{ach.title}</div>
                        <span className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-semibold border ${st.badgeClass}`}>
                          {st.label}
                        </span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(ach.id)}
                      aria-label={`Unpin ${ach.title}`}
                      className="cursor-pointer p-1 rounded text-amber-400 hover:bg-[#121A2B]"
                    >
                      <Star className="w-3.5 h-3.5 fill-amber-400" />
                    </button>
                  </div>
                  <div className="text-[11px] font-mono text-emerald-400">+{ach.rewardXP} XP</div>
                </div>
              );
            })}
          </div>
        )}
      </VirusCard>

      {/* Rarest Unlocked Trophies */}
      <VirusCard className="p-5 space-y-3.5">
        <h3 className="text-sm font-semibold text-[#F4F5FA] flex items-center gap-2">
          <Crown className="w-4 h-4 text-[var(--virus-accent-soft,#B8A0FF)]" />
          Unlocked Trophies &amp; Badges
        </h3>

        {rareShowcase.length === 0 ? (
          <VirusEmptyState
            icon={<Award className="w-5 h-5" />}
            title="Your Trophy Shelf Awaits"
            description="Complete your first task or focus session to unlock your first verified badge."
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {rareShowcase.map((ach) => {
              const st = RARITY_STYLES[ach.rarity || 'common'];
              const isFav = favoriteIds.includes(ach.id);
              const artVariant = resolveTrophyArtVariant({
                id: ach.id,
                category: ach.category,
                rarity: ach.rarity,
                rewardXP: ach.rewardXP,
              });
              const frameBorder =
                ach.rarity === 'legendary'
                  ? 'border-amber-400/35 bg-gradient-to-b from-amber-500/10 to-[#0B1020]'
                  : ach.rarity === 'epic'
                    ? 'border-purple-400/35 bg-gradient-to-b from-purple-500/10 to-[#0B1020]'
                    : ach.rarity === 'rare'
                      ? 'border-sky-400/30 bg-gradient-to-b from-sky-500/10 to-[#0B1020]'
                      : 'border-emerald-400/25 bg-[#0B1020]';
              return (
                <div
                  key={ach.id}
                  className={`group ${VIRUS_UI.elevated} p-3.5 flex flex-col justify-between gap-2.5 hover:border-[#3A4F7A] transition-colors`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectAchievement(ach)}
                      className="cursor-pointer text-left flex items-center gap-2.5 min-w-0"
                    >
                      <div className={`w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 ${frameBorder}`}>
                        <TrophyArtIcon variant={artVariant} className="w-10 h-10 group-hover:scale-110" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#F4F5FA] truncate">{ach.title}</div>
                        <span className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-semibold border ${st.badgeClass}`}>
                          {st.label}
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleFavorite(ach.id)}
                      title={isFav ? 'Remove from favourites' : 'Pin to favourites'}
                      aria-label={isFav ? `Unpin ${ach.title}` : `Pin ${ach.title}`}
                      className="cursor-pointer p-1 rounded text-[#929CB1] hover:text-amber-400"
                    >
                      <Star className={`w-3.5 h-3.5 ${isFav ? 'text-amber-400 fill-amber-400' : ''}`} />
                    </button>
                  </div>
                  <p className="text-[11px] text-[#929CB1] line-clamp-2">{ach.description}</p>
                </div>
              );
            })}
          </div>
        )}
      </VirusCard>

      {/* Discoverable Mystery Trophies */}
      {secretLocked.length > 0 && (
        <VirusCard className="p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#F4F5FA] flex items-center gap-2">
              <EyeOff className="w-4 h-4 text-[#929CB1]" />
              Mystery Apex Trophies ({secretLocked.length} Undiscovered)
            </h3>
            <span className="text-[11px] text-[#929CB1]">Reveal by reaching elite milestones</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {secretLocked.map((ach) => (
              <div
                key={ach.id}
                className="rounded-xl p-3.5 bg-[#121A2B] border border-dashed border-amber-400/25 flex items-center gap-3"
              >
                <div className="relative w-11 h-11 rounded-xl bg-[#0B1020] border border-[#24324F] flex items-center justify-center shrink-0">
                  <TrophyArtIcon variant="apex_trophy" className="w-9 h-9" locked={true} />
                  <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-[#182238] border border-amber-400/40 text-amber-300 flex items-center justify-center">
                    <Lock className="w-2.5 h-2.5" />
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#F4F5FA] flex items-center gap-1.5">
                    <span>Hidden Legendary Trophy</span>
                    <Sparkles className="w-3 h-3 text-amber-400 shrink-0" />
                  </div>
                  <div className="text-[11px] text-[#929CB1] mt-0.5 capitalize">
                    Category: {ach.category || 'milestones'} · +{ach.rewardXP} XP
                  </div>
                </div>
              </div>
            ))}
          </div>
        </VirusCard>
      )}
    </section>
  );
};

export default TrophyRoomSection;
