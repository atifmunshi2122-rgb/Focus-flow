/**
 * Fitness 2.0 — Phase 5: Fitness Quest & Achievement World Engine (Zero AI)
 * Deterministic quest progress + idempotent reward event ledger (no duplicate XP).
 * Integrates with existing Gaming Zone / Gamification tokens without a competing economy.
 */

export type QuestCategory =
  | 'movement'
  | 'consistency'
  | 'mobility'
  | 'sports'
  | 'recovery';

export interface FitnessQuestDefinition {
  id: string;
  category: QuestCategory;
  title: string;
  description: string;
  goal: number;
  rewardTokens: number;
  rewardBossTickets: number;
  metric:
    | 'workouts_total'
    | 'sports_total'
    | 'mobility_total'
    | 'academy_bookmarks'
    | 'rest_days_planned'
    | 'custom_routines'
    | 'streak_days';
}

export interface FitnessQuestProgress {
  quest: FitnessQuestDefinition;
  current: number;
  completed: boolean;
  pct: number;
  rewardClaimed: boolean;
}

export interface FitnessQuestStore {
  /** Event IDs that have already been rewarded (strict idempotency guard) */
  awardedEventIds: string[];
  completedDates: Record<string, string>; // questId -> YYYY-MM-DD
}

const QUEST_STORAGE_PREFIX = 'ff_fit2_quests_v1_';

export const FITNESS_QUESTS: FitnessQuestDefinition[] = [
  {
    id: 'fq_first_workout',
    category: 'movement',
    title: 'First Workout Logged',
    description: 'Complete and log your first guided or studio workout session.',
    goal: 1,
    rewardTokens: 1,
    rewardBossTickets: 20,
    metric: 'workouts_total',
  },
  {
    id: 'fq_consistency_5',
    category: 'consistency',
    title: 'Consistency Builder',
    description: 'Log 5 total workout sessions at your own pace.',
    goal: 5,
    rewardTokens: 2,
    rewardBossTickets: 35,
    metric: 'workouts_total',
  },
  {
    id: 'fq_streak_3',
    category: 'consistency',
    title: '3-Day Movement Rhythm',
    description: 'Maintain a 3-day active movement streak.',
    goal: 3,
    rewardTokens: 2,
    rewardBossTickets: 30,
    metric: 'streak_days',
  },
  {
    id: 'fq_mobility_1',
    category: 'mobility',
    title: 'Mobility Session Completed',
    description: 'Complete a gentle desk break or mobility flow.',
    goal: 1,
    rewardTokens: 1,
    rewardBossTickets: 15,
    metric: 'mobility_total',
  },
  {
    id: 'fq_sports_1',
    category: 'sports',
    title: 'First Sports Session',
    description: 'Record any sport or outdoor recreational activity.',
    goal: 1,
    rewardTokens: 1,
    rewardBossTickets: 20,
    metric: 'sports_total',
  },
  {
    id: 'fq_academy_3',
    category: 'movement',
    title: 'Exercise Academy Explorer',
    description: 'Bookmark 3 exercises inside the Exercise Academy.',
    goal: 3,
    rewardTokens: 1,
    rewardBossTickets: 15,
    metric: 'academy_bookmarks',
  },
  {
    id: 'fq_routine_1',
    category: 'movement',
    title: 'Personal Routine Created',
    description: 'Build your own custom routine using the routine builder.',
    goal: 1,
    rewardTokens: 1,
    rewardBossTickets: 20,
    metric: 'custom_routines',
  },
  {
    id: 'fq_recovery_1',
    category: 'recovery',
    title: 'Recovery Awareness',
    description: 'Plan at least 1 intentional rest day to recharge.',
    goal: 1,
    rewardTokens: 1,
    rewardBossTickets: 15,
    metric: 'rest_days_planned',
  },
];

export interface QuestMetricsInput {
  workoutsTotal: number;
  sportsTotal: number;
  mobilityTotal: number;
  academyBookmarks: number;
  restDaysPlanned: number;
  customRoutines: number;
  streakDays: number;
}

export function evaluateFitnessQuests(
  metrics: QuestMetricsInput,
  store: FitnessQuestStore
): FitnessQuestProgress[] {
  const valueFor = (m: FitnessQuestDefinition['metric']): number => {
    switch (m) {
      case 'workouts_total':
        return metrics.workoutsTotal;
      case 'sports_total':
        return metrics.sportsTotal;
      case 'mobility_total':
        return metrics.mobilityTotal;
      case 'academy_bookmarks':
        return metrics.academyBookmarks;
      case 'rest_days_planned':
        return metrics.restDaysPlanned;
      case 'custom_routines':
        return metrics.customRoutines;
      case 'streak_days':
        return metrics.streakDays;
    }
  };

  return FITNESS_QUESTS.map((quest) => {
    const current = Math.max(0, valueFor(quest.metric));
    const completed = current >= quest.goal;
    const pct = Math.min(100, Math.round((current / Math.max(1, quest.goal)) * 100));
    const rewardClaimed = store.awardedEventIds.includes(`reward_${quest.id}`);
    return { quest, current, completed, pct, rewardClaimed };
  });
}

/** Strict idempotent reward claim — returns claimed=false if already awarded. */
export function claimQuestReward(
  store: FitnessQuestStore,
  questId: string,
  todayKey: string
): { store: FitnessQuestStore; claimed: boolean; quest: FitnessQuestDefinition | null } {
  const quest = FITNESS_QUESTS.find((q) => q.id === questId) || null;
  if (!quest) return { store, claimed: false, quest: null };
  const eventId = `reward_${quest.id}`;
  if (store.awardedEventIds.includes(eventId)) {
    return { store, claimed: false, quest };
  }
  return {
    claimed: true,
    quest,
    store: {
      awardedEventIds: [...store.awardedEventIds, eventId],
      completedDates: {
        ...store.completedDates,
        [quest.id]: store.completedDates[quest.id] || todayKey,
      },
    },
  };
}

export function defaultFitnessQuestStore(): FitnessQuestStore {
  return { awardedEventIds: [], completedDates: {} };
}

export function loadFitnessQuestStore(uid?: string | null): FitnessQuestStore {
  if (typeof window === 'undefined') return defaultFitnessQuestStore();
  try {
    const raw = window.localStorage.getItem(`${QUEST_STORAGE_PREFIX}${uid || 'guest'}`);
    if (!raw) return defaultFitnessQuestStore();
    const parsed = JSON.parse(raw) as Partial<FitnessQuestStore>;
    return {
      awardedEventIds: Array.isArray(parsed.awardedEventIds) ? parsed.awardedEventIds : [],
      completedDates:
        parsed.completedDates && typeof parsed.completedDates === 'object'
          ? parsed.completedDates
          : {},
    };
  } catch {
    return defaultFitnessQuestStore();
  }
}

export function saveFitnessQuestStore(
  uid: string | null | undefined,
  store: FitnessQuestStore
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${QUEST_STORAGE_PREFIX}${uid || 'guest'}`, JSON.stringify(store));
  } catch {
    // ignore
  }
}
