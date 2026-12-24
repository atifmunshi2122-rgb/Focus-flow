import React, { useMemo, useState } from 'react';
import { Award, CheckCircle2, Gift } from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import {
  creditWorkoutToGamingZone,
  getTodayKey,
  type HomeWorkoutStore,
} from '../../../lib/homeWorkoutEngine.ts';
import { loadAcademyStore } from '../../../lib/fitness/exerciseAcademyEngine.ts';
import { loadMobilityStore } from '../../../lib/fitness/mobilityEngine.ts';
import { loadSportsStore } from '../../../lib/fitness/sportsActivityEngine.ts';
import { loadRecoveryStore } from '../../../lib/fitness/recoveryEngine.ts';
import {
  claimQuestReward,
  evaluateFitnessQuests,
  loadFitnessQuestStore,
  saveFitnessQuestStore,
  type FitnessQuestStore,
} from '../../../lib/fitness/fitnessQuestEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../../ui/ThemePrimitives.tsx';

interface FitnessQuestsViewProps {
  uid: string;
  workoutStore: HomeWorkoutStore;
  streakDays: number;
}

export const FitnessQuestsView: React.FC<FitnessQuestsViewProps> = ({
  uid,
  workoutStore,
  streakDays,
}) => {
  const { showToast } = useApp();
  const [questStore, setQuestStore] = useState<FitnessQuestStore>(() => loadFitnessQuestStore(uid));

  const questProgress = useMemo(() => {
    const academy = loadAcademyStore(uid);
    const mobility = loadMobilityStore(uid);
    const sports = loadSportsStore(uid);
    const recovery = loadRecoveryStore(uid);

    return evaluateFitnessQuests(
      {
        workoutsTotal: workoutStore.sessions.length,
        sportsTotal: sports.sessions.length,
        mobilityTotal: mobility.history.length,
        academyBookmarks: academy.bookmarkedIds.length,
        restDaysPlanned: recovery.restDays.length,
        customRoutines: workoutStore.customRoutines.length,
        streakDays,
      },
      questStore
    );
  }, [uid, workoutStore, streakDays, questStore]);

  const completedCount = questProgress.filter((q) => q.completed).length;

  const handleClaim = (questId: string) => {
    const res = claimQuestReward(questStore, questId, getTodayKey());
    if (!res.claimed || !res.quest) {
      showToast('Reward already claimed', 'info');
      return;
    }
    setQuestStore(res.store);
    saveFitnessQuestStore(uid, res.store);
    creditWorkoutToGamingZone(uid, res.quest.rewardTokens, res.quest.rewardBossTickets);
    showToast(
      `Quest reward claimed! +${res.quest.rewardTokens} Token & +${res.quest.rewardBossTickets} Boss Tickets`,
      'success'
    );
  };

  return (
    <div className="space-y-4">
      <ThemeCard className="p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-amber-500/15 text-amber-700 dark:text-amber-300">
            <Award className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Fitness Quest &amp; Achievement World
            </h3>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Deterministic quests with idempotent reward claiming integrated with Gaming Zone.
            </p>
          </div>
        </div>
        <ThemeBadge tone="success">
          {completedCount}/{questProgress.length} completed
        </ThemeBadge>
      </ThemeCard>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {questProgress.map(({ quest, current, completed, pct, rewardClaimed }) => (
          <ThemeCard key={quest.id} className="p-4 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--ff-accent-text)]">
                  {quest.category}
                </span>
                <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">{quest.title}</h4>
                <p className="text-[11px] text-[var(--ff-text-muted)] mt-0.5">{quest.description}</p>
              </div>
              <ThemeBadge tone={completed ? 'success' : 'neutral'}>
                {Math.min(current, quest.goal)}/{quest.goal}
              </ThemeBadge>
            </div>

            <div className="w-full h-1.5 rounded-full bg-[var(--ff-border-color)] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  completed ? 'bg-emerald-400' : 'bg-[var(--ff-accent)]'
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px]">
              <span className="font-mono text-amber-700 dark:text-amber-300">
                +{quest.rewardTokens} Token · +{quest.rewardBossTickets} Tickets
              </span>
              {rewardClaimed ? (
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Claimed
                </span>
              ) : completed ? (
                <ThemeButton variant="primary" size="sm" onClick={() => handleClaim(quest.id)}>
                  <Gift className="w-3.5 h-3.5" />
                  <span>Claim</span>
                </ThemeButton>
              ) : (
                <span className="text-[var(--ff-text-muted)]">{pct}%</span>
              )}
            </div>
          </ThemeCard>
        ))}
      </div>
    </div>
  );
};
