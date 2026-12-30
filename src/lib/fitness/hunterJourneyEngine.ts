import type { FocusSession } from '../../types/index.ts';
import type { FitnessStore } from '../fitnessEngine.ts';
import type { HomeWorkoutStore } from '../homeWorkoutEngine.ts';
import type { HealthSystemState } from './healthSystemEngine.ts';
import type { MobilityStore } from './mobilityEngine.ts';
import type { RecoveryStore } from './recoveryEngine.ts';

export type JourneyStageId =
  | 'stage_01_awakening'
  | 'stage_02_first_steps'
  | 'stage_03_training'
  | 'stage_04_discipline'
  | 'stage_05_bosses'
  | 'stage_06_advancement';

export interface JourneyMilestone {
  id: string;
  stageId: JourneyStageId;
  stageNumber: number;
  stageTitle: string;
  title: string;
  description: string;
  requirementText: string;
  completed: boolean;
  isCurrent: boolean;
  completedAt: string | null; // YYYY-MM-DD from real record or null if unrecorded
  progressCurrent: number;
  progressTarget: number;
  relatedTab: 'dashboard' | 'training' | 'boss' | 'focus' | 'analytics' | 'profile';
  rewardSummary?: string;
}

export interface HunterJourneyEvaluation {
  milestones: JourneyMilestone[];
  completedCount: number;
  totalCount: number;
  currentStageTitle: string;
  currentMilestoneId: string | null;
  newlyCompletedIds: string[];
}

function earliestDate(dates: Array<string | undefined | null>): string | null {
  const valid = dates
    .filter((d): d is string => typeof d === 'string' && d.length >= 10)
    .map((d) => d.slice(0, 10))
    .sort();
  return valid[0] || null;
}

export function evaluateHunterJourney(params: {
  systemState: HealthSystemState;
  fitnessStore: FitnessStore;
  homeWorkoutStore: HomeWorkoutStore;
  mobilityStore: MobilityStore;
  recoveryStore: RecoveryStore;
  focusSessions: FocusSession[];
  hunterLevel: number;
  hunterRank: string;
  consistencyStreak: number;
  unlockedAchievementsCount: number;
  persistedDates?: Record<string, string | null>;
}): HunterJourneyEvaluation {
  const {
    systemState,
    fitnessStore,
    homeWorkoutStore,
    mobilityStore,
    recoveryStore,
    focusSessions,
    hunterLevel,
    hunterRank,
    consistencyStreak,
    unlockedAchievementsCount,
    persistedDates = {},
  } = params;

  const totalWorkouts = fitnessStore.workouts.length + homeWorkoutStore.sessions.length;
  const completedWorkFocus = focusSessions.filter((s) => s.completed && s.mode === 'work');
  const claimedEntries = Object.entries(systemState.claimedDailyQuestsByDate || {});
  const totalQuestsClaimed = claimedEntries.reduce((sum, [, arr]) => sum + arr.length, 0);

  const earliestWorkoutDate = earliestDate([
    ...fitnessStore.workouts.map((w) => w.date),
    ...homeWorkoutStore.sessions.map((s) => s.dateKey),
  ]);
  const earliestFocusDate = earliestDate(completedWorkFocus.map((s) => s.startedAt));
  const earliestQuestDate = earliestDate(
    claimedEntries.filter(([, arr]) => arr.length > 0).map(([d]) => d)
  );
  const earliestLogDate = earliestDate(
    Object.entries(fitnessStore.dailyLogs || {})
      .filter(([, log]) => (log?.steps || 0) > 0 || (log?.waterMl || 0) > 0 || (log?.sleepHours || 0) > 0)
      .map(([d]) => d)
  );
  const earliestActivityDate = earliestDate([
    earliestWorkoutDate,
    earliestFocusDate,
    earliestQuestDate,
    earliestLogDate,
  ]);
  const earliestMobilityDate = earliestDate(mobilityStore.history.map((h) => h.completedAt));
  const earliestBenchmarkDate = earliestDate(systemState.benchmarks.map((b) => b.recordedAt));
  const earliestBossDate = earliestDate(systemState.bossHistory.map((b) => b.completedAt));
  const recoverySleepDates = Object.entries(fitnessStore.dailyLogs || {})
    .filter(([, log]) => (log?.sleepHours || 0) >= 7)
    .map(([d]) => d);
  const hasRecovery = recoveryStore.restDays.length > 0 || recoverySleepDates.length > 0;
  const earliestRecoveryDate = earliestDate([
    ...recoveryStore.restDays.map((r) => r.dateKey),
    ...recoverySleepDates,
  ]);

  const rawDefs: Array<Omit<JourneyMilestone, 'isCurrent'>> = [
    // Stage 01 — Awakening
    {
      id: 'jm_init',
      stageId: 'stage_01_awakening',
      stageNumber: 1,
      stageTitle: 'Stage 01 — Awakening',
      title: 'System Calibration',
      description: 'Complete your Health System profile, equipment, and safety limitations.',
      requirementText: 'Complete Health System onboarding',
      completed: Boolean(systemState.profile.onboardingCompleted),
      completedAt: systemState.profile.onboardingCompletedAt?.slice(0, 10) || null,
      progressCurrent: systemState.profile.onboardingCompleted ? 1 : 0,
      progressTarget: 1,
      relatedTab: 'profile',
    },
    {
      id: 'jm_awakened',
      stageId: 'stage_01_awakening',
      stageNumber: 1,
      stageTitle: 'Stage 01 — Awakening',
      title: 'Hunter Awakening',
      description: 'Receive your System notification and enter the Health System.',
      requirementText: 'Complete first-time Awakening sequence',
      completed: Boolean(systemState.awakeningCompleted),
      completedAt: systemState.awakeningCompletedAt?.slice(0, 10) || null,
      progressCurrent: systemState.awakeningCompleted ? 1 : 0,
      progressTarget: 1,
      relatedTab: 'dashboard',
    },
    {
      id: 'jm_first_activity',
      stageId: 'stage_01_awakening',
      stageNumber: 1,
      stageTitle: 'Stage 01 — Awakening',
      title: 'First Signal Recorded',
      description: 'Log your first verified workout, focus session, hydration, or step record.',
      requirementText: 'Record 1 verified health or focus activity',
      completed: Boolean(earliestActivityDate),
      completedAt: earliestActivityDate,
      progressCurrent: earliestActivityDate ? 1 : 0,
      progressTarget: 1,
      relatedTab: 'dashboard',
    },

    // Stage 02 — First Steps
    {
      id: 'jm_first_workout',
      stageId: 'stage_02_first_steps',
      stageNumber: 2,
      stageTitle: 'Stage 02 — First Steps',
      title: 'First Training Session',
      description: 'Log a workout in Fitness Hub, Home Workouts, or THE SYSTEM Training.',
      requirementText: 'Complete 1 workout',
      completed: totalWorkouts >= 1,
      completedAt: earliestWorkoutDate,
      progressCurrent: Math.min(1, totalWorkouts),
      progressTarget: 1,
      relatedTab: 'training',
    },
    {
      id: 'jm_first_focus',
      stageId: 'stage_02_first_steps',
      stageNumber: 2,
      stageTitle: 'Stage 02 — First Steps',
      title: 'First Focus Block',
      description: 'Complete a verified work session using the FocusFlow Focus Timer.',
      requirementText: 'Complete 1 work Focus session',
      completed: completedWorkFocus.length >= 1,
      completedAt: earliestFocusDate,
      progressCurrent: Math.min(1, completedWorkFocus.length),
      progressTarget: 1,
      relatedTab: 'focus',
    },
    {
      id: 'jm_first_quest',
      stageId: 'stage_02_first_steps',
      stageNumber: 2,
      stageTitle: 'Stage 02 — First Steps',
      title: 'First Daily Quest Claimed',
      description: 'Verify and claim your first Daily Health Quest.',
      requirementText: 'Claim 1 Daily Health Quest',
      completed: totalQuestsClaimed >= 1,
      completedAt: earliestQuestDate,
      progressCurrent: Math.min(1, totalQuestsClaimed),
      progressTarget: 1,
      relatedTab: 'dashboard',
      rewardSummary: 'Gaming Tokens + Boss Ticket (awarded at claim)',
    },

    // Stage 03 — Training Development
    {
      id: 'jm_workouts_5',
      stageId: 'stage_03_training',
      stageNumber: 3,
      stageTitle: 'Stage 03 — Training Development',
      title: 'Consistent Conditioning (5)',
      description: 'Build a verified training base of five completed workouts.',
      requirementText: 'Complete 5 total workouts',
      completed: totalWorkouts >= 5,
      completedAt: totalWorkouts >= 5 ? earliestDate([fitnessStore.workouts[0]?.date]) : null,
      progressCurrent: Math.min(5, totalWorkouts),
      progressTarget: 5,
      relatedTab: 'training',
    },
    {
      id: 'jm_benchmark',
      stageId: 'stage_03_training',
      stageNumber: 3,
      stageTitle: 'Stage 03 — Training Development',
      title: 'Baseline Strength Measured',
      description: 'Record a compound lift or bodyweight strength benchmark.',
      requirementText: 'Save 1 strength benchmark in Training',
      completed: systemState.benchmarks.length >= 1,
      completedAt: earliestBenchmarkDate,
      progressCurrent: Math.min(1, systemState.benchmarks.length),
      progressTarget: 1,
      relatedTab: 'training',
    },
    {
      id: 'jm_mobility',
      stageId: 'stage_03_training',
      stageNumber: 3,
      stageTitle: 'Stage 03 — Training Development',
      title: 'Mobility & Joint Control',
      description: 'Complete at least one guided mobility session.',
      requirementText: 'Complete 1 mobility session',
      completed: mobilityStore.history.length >= 1,
      completedAt: earliestMobilityDate,
      progressCurrent: Math.min(1, mobilityStore.history.length),
      progressTarget: 1,
      relatedTab: 'training',
    },

    // Stage 04 — Discipline
    {
      id: 'jm_streak_3',
      stageId: 'stage_04_discipline',
      stageNumber: 4,
      stageTitle: 'Stage 04 — Discipline',
      title: '3-Day Consistency Streak',
      description: 'Log workouts or hit daily hydration/steps targets for 3 consecutive days.',
      requirementText: 'Reach a 3-day Health Consistency Streak',
      completed: consistencyStreak >= 3,
      completedAt: null,
      progressCurrent: Math.min(3, consistencyStreak),
      progressTarget: 3,
      relatedTab: 'analytics',
    },
    {
      id: 'jm_quests_10',
      stageId: 'stage_04_discipline',
      stageNumber: 4,
      stageTitle: 'Stage 04 — Discipline',
      title: 'Quest Veteran (10)',
      description: 'Claim ten Daily Health Quests across your training journey.',
      requirementText: 'Claim 10 Daily Health Quests',
      completed: totalQuestsClaimed >= 10,
      completedAt: null,
      progressCurrent: Math.min(10, totalQuestsClaimed),
      progressTarget: 10,
      relatedTab: 'dashboard',
    },
    {
      id: 'jm_recovery',
      stageId: 'stage_04_discipline',
      stageNumber: 4,
      stageTitle: 'Stage 04 — Discipline',
      title: 'Intentional Recovery',
      description: 'Schedule a rest day or log 7+ hours of restorative sleep.',
      requirementText: 'Plan 1 rest day or log 7h+ sleep',
      completed: hasRecovery,
      completedAt: earliestRecoveryDate,
      progressCurrent: hasRecovery ? 1 : 0,
      progressTarget: 1,
      relatedTab: 'dashboard',
    },

    // Stage 05 — Boss Challenges
    {
      id: 'jm_boss_1',
      stageId: 'stage_05_bosses',
      stageNumber: 5,
      stageTitle: 'Stage 05 — Boss Challenges',
      title: 'First Gatekeeper Cleared',
      description: 'Defeat your first Boss Arena gatekeeper after meeting its real prerequisites.',
      requirementText: 'Defeat 1 Boss in Boss Arena',
      completed: systemState.defeatedBossIds.length >= 1,
      completedAt: earliestBossDate,
      progressCurrent: Math.min(1, systemState.defeatedBossIds.length),
      progressTarget: 1,
      relatedTab: 'boss',
    },
    {
      id: 'jm_boss_3',
      stageId: 'stage_05_bosses',
      stageNumber: 5,
      stageTitle: 'Stage 05 — Boss Challenges',
      title: 'Mid-Tier Dungeon Breaker',
      description: 'Defeat three Boss Arena gatekeepers sequentially.',
      requirementText: 'Defeat 3 Bosses in Boss Arena',
      completed: systemState.defeatedBossIds.length >= 3,
      completedAt: null,
      progressCurrent: Math.min(3, systemState.defeatedBossIds.length),
      progressTarget: 3,
      relatedTab: 'boss',
    },
    {
      id: 'jm_boss_all',
      stageId: 'stage_05_bosses',
      stageNumber: 5,
      stageTitle: 'Stage 05 — Boss Challenges',
      title: 'The Architect Vanquished',
      description: 'Clear the final S-Rank Gatekeeper in Boss Arena.',
      requirementText: 'Defeat The Architect (S-Rank Boss)',
      completed: systemState.defeatedBossIds.includes('boss_architect_s'),
      completedAt:
        systemState.bossHistory
          .find((b) => b.bossId === 'boss_architect_s')
          ?.completedAt.slice(0, 10) || null,
      progressCurrent: systemState.defeatedBossIds.includes('boss_architect_s') ? 1 : 0,
      progressTarget: 1,
      relatedTab: 'boss',
    },

    // Stage 06 — Hunter Advancement
    {
      id: 'jm_level_5',
      stageId: 'stage_06_advancement',
      stageNumber: 6,
      stageTitle: 'Stage 06 — Hunter Advancement',
      title: 'Hunter Level 5',
      description: 'Reach canonical Hunter Level 5 through verified FocusFlow progression.',
      requirementText: 'Reach Hunter Lv.5',
      completed: hunterLevel >= 5,
      completedAt: null,
      progressCurrent: Math.min(5, hunterLevel),
      progressTarget: 5,
      relatedTab: 'dashboard',
    },
    {
      id: 'jm_rank_d',
      stageId: 'stage_06_advancement',
      stageNumber: 6,
      stageTitle: 'Stage 06 — Hunter Advancement',
      title: 'Rank D+ Authority',
      description: 'Advance beyond E-Rank into D-Rank or higher canonical standing.',
      requirementText: 'Reach Rank D or higher',
      completed: ['D', 'C', 'B', 'A', 'S'].includes(hunterRank),
      completedAt: null,
      progressCurrent: ['D', 'C', 'B', 'A', 'S'].includes(hunterRank) ? 1 : 0,
      progressTarget: 1,
      relatedTab: 'dashboard',
    },
    {
      id: 'jm_ach_5',
      stageId: 'stage_06_advancement',
      stageNumber: 6,
      stageTitle: 'Stage 06 — Hunter Advancement',
      title: 'System Honors (5)',
      description: 'Unlock five verified Health System achievements.',
      requirementText: 'Unlock 5 Health System achievements',
      completed: unlockedAchievementsCount >= 5,
      completedAt: null,
      progressCurrent: Math.min(5, unlockedAchievementsCount),
      progressTarget: 5,
      relatedTab: 'analytics',
    },
  ];

  // Preserve previously completed milestones so ordinary refreshes never regress them
  const newlyCompletedIds: string[] = [];
  const merged = rawDefs.map((m) => {
    const previouslyRecorded = m.id in persistedDates;
    const completed = m.completed || previouslyRecorded;
    if (m.completed && !previouslyRecorded) {
      newlyCompletedIds.push(m.id);
    }
    return {
      ...m,
      completed,
      completedAt: m.completedAt ?? persistedDates[m.id] ?? null,
    };
  });

  const firstIncompleteIdx = merged.findIndex((m) => !m.completed);
  const currentIdx = firstIncompleteIdx >= 0 ? firstIncompleteIdx : merged.length - 1;
  const milestones: JourneyMilestone[] = merged.map((m, idx) => ({
    ...m,
    isCurrent: idx === currentIdx && !m.completed,
  }));

  const completedCount = milestones.filter((m) => m.completed).length;
  const currentStageTitle = milestones[currentIdx]?.stageTitle || 'Stage 01 — Awakening';
  const currentMilestoneId = milestones[currentIdx]?.id || null;

  return {
    milestones,
    completedCount,
    totalCount: milestones.length,
    currentStageTitle,
    currentMilestoneId,
    newlyCompletedIds,
  };
}
