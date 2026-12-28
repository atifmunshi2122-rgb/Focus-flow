import React from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Crown, Gift, Lock, Shield, Sparkles } from 'lucide-react';
import { buildRankEvolutionLadder } from '../../features/gamification/virusRpgEngine.ts';
import { useMotionPreferences } from '../ui/MotionPrimitives.tsx';
import { VirusBadge, VirusCard, VirusProgressBar } from './VirusPrimitives.tsx';
import { VIRUS_UI } from './virusTheme.ts';
import { TrophyArtIcon, type TrophyArtVariant } from './TrophyArtIcons.tsx';

const RANK_TIER_ARTS: TrophyArtVariant[] = [
  'blue_star_hex',
  'emerald_shield',
  'blue_bolt_hex',
  'purple_diamond_medal',
  'purple_crown_hex',
  'silver_trophy',
  'gold_trophy',
  'crystal_trophy',
  'apex_trophy',
];

interface RankEvolutionSectionProps {
  currentLevel: number;
  totalXP: number;
  unifiedRankLabel?: string;
  unifiedStageOrder?: number;
  activeCustomTitle: string | null;
  onSelectTitle: (title: string | null) => void;
}

export const RankEvolutionSection: React.FC<RankEvolutionSectionProps> = ({
  currentLevel,
  totalXP,
  unifiedRankLabel,
  unifiedStageOrder,
  activeCustomTitle,
  onSelectTitle,
}) => {
  const { isDisabled } = useMotionPreferences();
  const ladder = buildRankEvolutionLadder(currentLevel);
  const unlockedCount = ladder.filter((t) => t.status !== 'upcoming').length;
  const nextTier = ladder.find((t) => t.status === 'upcoming') || null;
  const overallPct = Math.round((unlockedCount / Math.max(1, ladder.length)) * 100);

  return (
    <section aria-label="Rank Evolution" className="space-y-4">
      <VirusCard className="p-5 space-y-4 border-violet-400/20 bg-gradient-to-br from-[#0B1021] via-[#090D1B] to-[#0E1428]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#F4F5FA] flex items-center gap-2">
              <Shield className="w-4 h-4 text-[var(--virus-accent-soft,#B8A0FF)]" />
              Unified Rank &amp; Title Evolution
            </h2>
            <p className="text-xs text-[#929CB1] mt-0.5">
              Anchored to your canonical Unified Level &amp; XP. Unlock titles and cosmetic badges as you climb.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {unifiedRankLabel && (
              <VirusBadge tone="emerald">
                <Crown className="w-3 h-3" />
                <span className="font-mono tabular-nums">
                  {unifiedRankLabel}
                  {unifiedStageOrder ? ` (${unifiedStageOrder}/21)` : ''}
                </span>
              </VirusBadge>
            )}
            <VirusBadge tone="accent">
              <Crown className="w-3 h-3" />
              <span className="font-mono tabular-nums">
                {unlockedCount}/{ladder.length} Titles Unlocked
              </span>
            </VirusBadge>
            <VirusBadge tone="neutral">
              <span className="font-mono tabular-nums">Lv.{currentLevel}</span>
            </VirusBadge>
          </div>
        </div>

        <div className="space-y-1.5">
          <VirusProgressBar
            percent={overallPct}
            tone="accent"
            heightClass="h-2"
            ariaLabel="Rank evolution progress"
          />
          <div className="flex items-center justify-between text-[11px] text-[#929CB1]">
            <span className="font-mono tabular-nums">{totalXP.toLocaleString()} lifetime XP</span>
            <span>
              {nextTier
                ? `Next Evolution: ${nextTier.title} at Level ${nextTier.level} (${Math.max(
                    0,
                    nextTier.level - currentLevel
                  )} levels away)`
                : 'Maximum Grandmaster Rank Reached'}
            </span>
          </div>
        </div>
      </VirusCard>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {ladder.map((tier, idx) => {
          const isUnlocked = tier.status !== 'upcoming';
          const isCurrent = tier.status === 'current';
          const isEquipped =
            activeCustomTitle === tier.title || (!activeCustomTitle && isCurrent);
          const tierArt = RANK_TIER_ARTS[Math.min(idx, RANK_TIER_ARTS.length - 1)];

          return (
            <motion.div
              key={tier.level}
              initial={isDisabled ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                isDisabled ? { duration: 0 } : { duration: 0.25, delay: Math.min(idx * 0.03, 0.2) }
              }
              className={`group relative overflow-hidden ${VIRUS_UI.card} p-4 flex flex-col justify-between gap-3 transition-all ${
                isCurrent
                  ? 'border-violet-400/55 bg-gradient-to-br from-[#131B36] via-[#0E1428] to-[#0B1021] shadow-[0_0_28px_-10px_rgba(152,120,255,0.45)]'
                  : isUnlocked
                    ? 'border-emerald-500/25 hover:border-violet-400/30'
                    : 'opacity-70 bg-[#080C18]/90'
              }`}
            >
              {isCurrent && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-violet-400/70 to-transparent"
                />
              )}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono font-semibold text-[#929CB1] uppercase tracking-wider">
                    {tier.badgeLabel} · Level {tier.level}
                  </span>
                  {isCurrent ? (
                    <VirusBadge tone="accent">Current Rank</VirusBadge>
                  ) : isUnlocked ? (
                    <VirusBadge tone="emerald">
                      <CheckCircle2 className="w-3 h-3" /> Unlocked
                    </VirusBadge>
                  ) : (
                    <VirusBadge tone="neutral">
                      <Lock className="w-3 h-3" /> Locked
                    </VirusBadge>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-[#0B1020] border border-[#24324F] flex items-center justify-center shrink-0">
                    <TrophyArtIcon
                      variant={tierArt}
                      className="w-9 h-9 group-hover:scale-110"
                      locked={!isUnlocked}
                    />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-[#F4F5FA]">{tier.title}</h3>
                    <div className="mt-1 inline-flex items-center gap-1.5 text-xs text-[#929CB1] bg-[#182238] border border-[#24324F] px-2.5 py-0.5 rounded-lg">
                      <Gift className="w-3 h-3 text-amber-400 shrink-0" />
                      <span className="truncate">{tier.reward}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-[#1E2942] flex items-center justify-between gap-2 text-xs">
                {isUnlocked ? (
                  <>
                    <span className="text-[11px] text-[#929CB1]">
                      {isEquipped ? 'Equipped on Player Hero' : 'Available title'}
                    </span>
                    <button
                      type="button"
                      disabled={isEquipped}
                      onClick={() => onSelectTitle(isCurrent ? null : tier.title)}
                      className={`cursor-pointer px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                        isEquipped
                          ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 cursor-default'
                          : 'bg-[#182238] hover:bg-[#1F2C47] text-[#F4F5FA] border border-[#24324F]'
                      }`}
                    >
                      {isEquipped ? 'Active' : 'Equip Title'}
                    </button>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#929CB1]">
                    <Sparkles className="w-3 h-3 text-[var(--virus-accent-soft,#B8A0FF)]" />
                    Reach Level {tier.level} to unlock
                  </span>
                )}
              </div>
            </motion.div>
          );
        })}
      </div>
    </section>
  );
};

export default RankEvolutionSection;
