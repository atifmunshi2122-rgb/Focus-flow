import type { FocusSession, Task } from '../../types/index.ts';
import type { FitnessStore } from '../fitnessEngine.ts';
import type { HomeWorkoutStore } from '../homeWorkoutEngine.ts';
import type { HealthSystemProfile, HealthSystemState } from './healthSystemEngine.ts';
import type { MobilityStore } from './mobilityEngine.ts';
import type { RecoveryStore } from './recoveryEngine.ts';

export type DynamicQuestCategory = 'training' | 'focus' | 'health' | 'discipline';
export type DynamicQuestDifficulty = 'EASY' | 'NORMAL' | 'CHALLENGING';
export type DynamicQuestStatus =
  | 'GENERATED'
  | 'AVAILABLE'
  | 'ACCEPTED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CLAIMED'
  | 'DISMISSED'
  | 'EXPIRED';

export interface DynamicQuestRecord {
  id: string;
  dateKey: string;
  category: DynamicQuestCategory;
  difficulty: DynamicQuestDifficulty;
  title: string;
  description: string;
  conditionText: string;
  reason: string;
  target: number;
  rewardCoins: number;
  status: DynamicQuestStatus;
  relatedTab: 'dashboard' | 'training' | 'focus';
}

export interface EvaluatedDynamicQuest extends DynamicQuestRecord {
  progress: number;
  completed: boolean;
}

/**
 * Deterministic rule-based difficulty selector based on recent verified activity.
 */
export function resolveDynamicQuestDifficulty(params: {
  profile: HealthSystemProfile;
  recentWorkoutsCount: number;
  recentQuestsClaimed: number;
  isRestDay: boolean;
}): DynamicQuestDifficulty {
  if (params.isRestDay) return 'EASY';
  if (params.recentQuestsClaimed >= 6 && params.recentWorkoutsCount >= 3 && params.profile.experienceLevel !== 'beginner') {
    return 'CHALLENGING';
  }
  if (params.recentQuestsClaimed >= 2 || params.recentWorkoutsCount >= 1) {
    return 'NORMAL';
  }
  return 'EASY';
}

/**
 * Generates deterministic daily quests for `todayStr` once and persists identity
 * so re-renders never regenerate or duplicate quests.
 */
export function generateDynamicQuestsForDate(params: {
  todayStr: string;
  systemState: HealthSystemState;
  fitnessStore: FitnessStore;
  homeWorkoutStore: HomeWorkoutStore;
  recoveryPlannedToday: boolean;
  consistencyStreak: number;
}): DynamicQuestRecord[] {
  const existing = params.systemState.dynamicQuestsByDate?.[params.todayStr];
  if (existing && existing.length > 0) {
    return existing;
  }

  const recentWorkouts =
    params.fitnessStore.workouts.slice(0, 7).length +
    params.homeWorkoutStore.sessions.slice(0, 7).length;
  const recentClaims = Object.values(params.systemState.claimedDailyQuestsByDate || {})
    .slice(-7)
    .reduce((sum, arr) => sum + arr.length, 0);

  const difficulty = resolveDynamicQuestDifficulty({
    profile: params.systemState.profile,
    recentWorkoutsCount: recentWorkouts,
    recentQuestsClaimed: recentClaims,
    isRestDay: params.recoveryPlannedToday,
  });

  const focusTarget =
    difficulty === 'CHALLENGING' ? 45 : difficulty === 'NORMAL' ? 25 : 15;
  const waterTarget = params.fitnessStore.profile.waterTargetMl || 3000;
  const rewardScale = difficulty === 'CHALLENGING' ? 14 : difficulty === 'NORMAL' ? 10 : 7;

  const trainingQuest: DynamicQuestRecord = params.recoveryPlannedToday
    ? {
        id: `dq_${params.todayStr}_recovery`,
        dateKey: params.todayStr,
        category: 'health',
        difficulty: 'EASY',
        title: 'Active Mobility & Recovery',
        description: 'Complete 1 gentle mobility flow to support recovery on your planned rest day.',
        conditionText: 'Complete 1 mobility session today',
        reason: 'Scheduled rest day detected — swapped intense training for low-impact recovery.',
        target: 1,
        rewardCoins: 8,
        status: 'AVAILABLE',
        relatedTab: 'training',
      }
    : {
        id: `dq_${params.todayStr}_training`,
        dateKey: params.todayStr,
        category: 'training',
        difficulty,
        title: `${params.systemState.profile.goal === 'endurance' ? 'Conditioning' : 'Strength'} Session`,
        description: `Complete 1 ${params.systemState.profile.equipment.includes('full_gym') ? 'gym or ' : ''}bodyweight training session.`,
        conditionText: 'Log 1 verified workout today',
        reason: `Calibrated for your ${params.systemState.profile.experienceLevel} level & ${params.systemState.profile.goal} goal.`,
        target: 1,
        rewardCoins: rewardScale,
        status: 'AVAILABLE',
        relatedTab: 'training',
      };

  const focusQuest: DynamicQuestRecord = {
    id: `dq_${params.todayStr}_focus`,
    dateKey: params.todayStr,
    category: 'focus',
    difficulty,
    title: `Deep Focus (${focusTarget} min)`,
    description: `Complete ${focusTarget} minutes of verified Focus Timer work sessions today.`,
    conditionText: `${focusTarget} min Focus Timer work logged today`,
    reason:
      difficulty === 'CHALLENGING'
        ? 'Sustained recent consistency unlocked a 45-min focus target.'
        : 'Realistic baseline focus block paired with your physical training.',
    target: focusTarget,
    rewardCoins: rewardScale,
    status: 'AVAILABLE',
    relatedTab: 'focus',
  };

  const hydrationQuest: DynamicQuestRecord = {
    id: `dq_${params.todayStr}_health`,
    dateKey: params.todayStr,
    category: 'health',
    difficulty: 'NORMAL',
    title: 'Hydration Baseline',
    description: `Reach your daily hydration target of ${waterTarget} ml.`,
    conditionText: `${waterTarget} ml water logged today`,
    reason:
      params.consistencyStreak > 0
        ? `Supports your ${params.consistencyStreak}-day Health Consistency Streak.`
        : 'Establishes a foundational daily hydration habit.',
    target: waterTarget,
    rewardCoins: 8,
    status: 'AVAILABLE',
    relatedTab: 'dashboard',
  };

  const disciplineQuest: DynamicQuestRecord = {
    id: `dq_${params.todayStr}_discipline`,
    dateKey: params.todayStr,
    category: 'discipline',
    difficulty: 'EASY',
    title: 'Daily Task Execution',
    description: 'Complete at least 1 planned FocusFlow task today.',
    conditionText: 'Complete 1 FocusFlow task today',
    reason: 'Connects daily productivity execution with Hunter discipline.',
    target: 1,
    rewardCoins: 7,
    status: 'AVAILABLE',
    relatedTab: 'dashboard',
  };

  return [trainingQuest, focusQuest, hydrationQuest, disciplineQuest];
}

export function evaluateDynamicQuests(params: {
  quests: DynamicQuestRecord[];
  todayStr: string;
  fitnessStore: FitnessStore;
  homeWorkoutStore: HomeWorkoutStore;
  mobilityStore: MobilityStore;
  recoveryStore: RecoveryStore;
  focusSessions: FocusSession[];
  tasks: Task[];
}): EvaluatedDynamicQuest[] {
  const dailyLog = params.fitnessStore.dailyLogs[params.todayStr];
  const workoutsToday =
    params.fitnessStore.workouts.filter((w) => w.date === params.todayStr).length +
    params.homeWorkoutStore.sessions.filter((s) => s.dateKey === params.todayStr).length;
  const mobilityToday = params.mobilityStore.history.filter(
    (h) => h.completedAt.slice(0, 10) === params.todayStr
  ).length;
  const focusMinutesToday = Math.round(
    params.focusSessions
      .filter((s) => {
        const sf = s as FocusSession & { deletedAt?: unknown };
        return (
          Boolean(sf.completed) &&
          sf.mode === 'work' &&
          !sf.deletedAt &&
          sf.source !== 'manual_log' &&
          sf.source !== 'import' &&
          sf.source !== 'unverified_direct' &&
          sf.serverVerified !== false &&
          Boolean(sf.startedAt) &&
          sf.startedAt.slice(0, 10) === params.todayStr
        );
      })
      .reduce((sum, s) => sum + (s.durationSeconds || 0), 0) / 60
  );
  const waterMlToday = dailyLog?.waterMl || 0;
  const completedTasksToday = params.tasks.filter(
    (t) => t.status === 'completed' && !t.deletedAt && (t.completedAt || '').slice(0, 10) === params.todayStr
  ).length;

  return params.quests.map((q) => {
    let progress = 0;
    if (q.id.endsWith('_recovery')) {
      progress = mobilityToday;
    } else if (q.category === 'training') {
      progress = workoutsToday;
    } else if (q.category === 'focus') {
      progress = focusMinutesToday;
    } else if (q.category === 'health') {
      progress = waterMlToday;
    } else if (q.category === 'discipline') {
      progress = completedTasksToday;
    }

    const completed = progress >= q.target;
    let status: DynamicQuestStatus = q.status;
    if (status !== 'CLAIMED' && status !== 'DISMISSED') {
      if (q.dateKey < params.todayStr) {
        status = 'EXPIRED';
      } else if (completed) {
        status = 'COMPLETED';
      } else if (status === 'ACCEPTED' && progress > 0) {
        status = 'IN_PROGRESS';
      }
    }

    return {
      ...q,
      status,
      progress: Math.min(q.target, progress),
      completed,
    };
  });
}
