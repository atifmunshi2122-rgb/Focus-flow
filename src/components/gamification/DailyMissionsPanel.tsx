import React from 'react';
import { motion } from 'motion/react';
import { BookOpen, CheckCircle2, Clock, Flame, Sparkles, Target } from 'lucide-react';
import type { DailyMission } from '../../features/gamification/virusRpgEngine.ts';
import { useMotionPreferences } from '../ui/MotionPrimitives.tsx';
import { VirusBadge, VirusCard, VirusProgressBar } from './VirusPrimitives.tsx';
import { VIRUS_UI } from './virusTheme.ts';

interface DailyMissionsPanelProps {
  missions: DailyMission[];
  resetIn: string;
  claimedTodayXP: number;
  onClaim: (mission: DailyMission) => void;
  onOpenQuestCenter?: () => void;
  compact?: boolean;
}

const CATEGORY_ICON: Record<DailyMission['category'], React.ComponentType<{ className?: string }>> = {
  focus: Clock,
  tasks: CheckCircle2,
  academics: BookOpen,
  streak: Flame,
};

export const DailyMissionsPanel: React.FC<DailyMissionsPanelProps> = ({
  missions,
  resetIn,
  claimedTodayXP,
  onClaim,
  onOpenQuestCenter,
  compact = false,
}) => {
  const { isDisabled } = useMotionPreferences();
  const completedCount = missions.filter((m) => m.completed).length;
  const claimedCount = missions.filter((m) => m.claimed).length;

  return (
    <VirusCard className="p-4 sm:p-5 space-y-4 border-violet-400/15 bg-gradient-to-br from-[#0B1021] via-[#090D1B] to-[#0D1326]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[#F4F5FA] flex items-center gap-2">
            <Target className="w-4 h-4 text-[var(--virus-accent-soft,#B8A0FF)]" />
            Daily Missions
          </h2>
          <p className="text-[11px] text-[#929CB1] mt-0.5">
            {completedCount}/{missions.length} completed · Resets in{' '}
            <span className="font-mono text-[#F4F5FA] tabular-nums">{resetIn}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {claimedTodayXP > 0 && (
            <VirusBadge tone="emerald">
              <Sparkles className="w-3 h-3" />
              <span className="font-mono tabular-nums">+{claimedTodayXP} XP claimed</span>
            </VirusBadge>
          )}
          <VirusBadge tone="neutral">
            <span className="font-mono tabular-nums">
              {claimedCount}/{missions.length} claimed
            </span>
          </VirusBadge>
          {onOpenQuestCenter && (
            <button
              type="button"
              onClick={onOpenQuestCenter}
              className="cursor-pointer rounded-lg border border-[var(--virus-accent-border,rgba(152,120,255,0.45))] bg-[var(--virus-accent,#9878FF)]/10 px-2.5 py-1 text-[11px] font-semibold text-[var(--virus-accent-soft,#B8A0FF)] hover:bg-[var(--virus-accent,#9878FF)]/20 transition-colors"
            >
              Open Quest Center
            </button>
          )}
        </div>
      </div>

      <div className={`grid grid-cols-1 ${compact ? 'md:grid-cols-2' : 'md:grid-cols-2 xl:grid-cols-4'} gap-3`}>
        {missions.map((m) => {
          const Icon = CATEGORY_ICON[m.category];
          const canClaim = m.completed && !m.claimed;

          return (
            <motion.div
              key={m.id}
              layout={!isDisabled}
              transition={isDisabled ? { duration: 0 } : { duration: 0.22 }}
              className={`${VIRUS_UI.elevated} p-3.5 flex flex-col justify-between gap-3 transition-all hover:border-violet-400/35 ${
                m.claimed
                  ? 'border-emerald-500/35 bg-emerald-500/[0.06]'
                  : canClaim
                    ? 'border-violet-400/50 shadow-[0_0_20px_-10px_rgba(152,120,255,0.45)]'
                    : ''
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${
                        m.claimed
                          ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                          : 'bg-[#121A2B] border-[#24324F] text-[var(--virus-accent-soft,#B8A0FF)]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="text-xs font-semibold text-[#F4F5FA] truncate">{m.title}</div>
                  </div>
                  <span className="text-[11px] font-mono font-semibold text-[var(--virus-accent-soft,#B8A0FF)] shrink-0 tabular-nums">
                    +{m.rewardXP} XP
                  </span>
                </div>

                <p className="text-[11px] text-[#929CB1] leading-relaxed">{m.description}</p>
              </div>

              <div className="space-y-2">
                <VirusProgressBar
                  percent={m.percent}
                  tone={m.completed ? 'emerald' : 'accent'}
                  heightClass="h-1.5"
                  ariaLabel={`${m.title} progress`}
                />
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono text-[#929CB1] tabular-nums">
                    {m.current} / {m.target}
                  </span>

                  {m.claimed ? (
                    <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Claimed
                    </span>
                  ) : canClaim ? (
                    <button
                      type="button"
                      onClick={() => (onOpenQuestCenter ? onOpenQuestCenter() : onClaim(m))}
                      className="cursor-pointer px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[var(--virus-accent,#9878FF)] text-[#0B1020] hover:opacity-90 transition-opacity"
                    >
                      View in Quest Center
                    </button>
                  ) : (
                    <span className="text-[#929CB1]">In Progress</span>
                  )}
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>
    </VirusCard>
  );
};

export default DailyMissionsPanel;
