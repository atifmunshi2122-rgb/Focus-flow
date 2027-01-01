import type { FocusSession } from '../../types/index.ts';
import { addDays, DEFAULT_TIMEZONE, formatDateInTimezone, getEndOfWeek, getStartOfWeek } from '../dateTime.ts';
import type { FitnessStore } from '../fitnessEngine.ts';
import type { HomeWorkoutStore } from '../homeWorkoutEngine.ts';
import type { RecoveryStore } from './recoveryEngine.ts';

export type WeeklyDungeonDifficulty = 'NORMAL' | 'HARD' | 'ELITE';

export type WeeklyDungeonStatus =
  | 'LOCKED'
  | 'AVAILABLE'
  | 'ACTIVE'
  | 'COMPLETED'
  | 'FAILED'
  | 'EXPIRED';

export interface WeeklyDungeonObjective {
  id: 'wd_training' | 'wd_focus' | 'wd_consistency' | 'wd_recovery';
  title: string;
  description: string;
  progress: number;
  target: number;
  unit: string;
  completed: boolean;
}

export interface WeeklyDungeonRecord {
  weekStart: string; // YYYY-MM-DD (Monday)
  weekEnd: string;   // YYYY-MM-DD (Sunday)
  title: string;
  difficulty: WeeklyDungeonDifficulty;
  status: WeeklyDungeonStatus;
  acceptedAt?: string;
  completedAt?: string;
  rewardClaimed: boolean;
  rewardCoins: number;
  rewardTickets: number;
}

export interface EvaluatedWeeklyDungeon {
  record: WeeklyDungeonRecord;
  objectives: WeeklyDungeonObjective[];
  completedObjectivesCount: number;
  totalObjectivesCount: number;
  overallProgressPct: number;
  statusBannerCopy: string;
}

import { WEEKLY_DUNGEON_HUNTER_XP } from '../../features/gamification/reward-config';

const DUNGEON_REWARDS: Record<WeeklyDungeonDifficulty, { coins: number; tickets: number; hunterXp: number }> = {
  NORMAL: { coins: 25, tickets: 2, hunterXp: WEEKLY_DUNGEON_HUNTER_XP.normal },
  HARD: { coins: 40, tickets: 3, hunterXp: WEEKLY_DUNGEON_HUNTER_XP.hard },
  ELITE: { coins: 60, tickets: 4, hunterXp: WEEKLY_DUNGEON_HUNTER_XP.elite },
};

const DUNGEON_TITLES: Record<WeeklyDungeonDifficulty, string> = {
  NORMAL: 'Azure Gate Trial',
  HARD: 'Crimson Knight Citadel',
  ELITE: 'Monarch Sovereign Rift',
};

/**
 * Deterministically picks safe weekly difficulty from verified prior-week activity.
 * Never increases difficulty because of missed goals and never requires daily exercise.
 */
export function resolveWeeklyDungeonDifficulty(params: {
  fitnessStore: FitnessStore;
  homeWorkoutStore: HomeWorkoutStore;
  focusSessions: FocusSession[];
  currentWeekStart: string;
  timezone?: string;
}): WeeklyDungeonDifficulty {
  const tz = params.timezone || DEFAULT_TIMEZONE;
  const prevWeekStart = addDays(params.currentWeekStart, -7);
  const prevWeekEnd = addDays(params.currentWeekStart, -1);

  const prevWorkouts =
    params.fitnessStore.workouts.filter((w) => w.date >= prevWeekStart && w.date <= prevWeekEnd).length +
    params.homeWorkoutStore.sessions.filter((s) => s.dateKey >= prevWeekStart && s.dateKey <= prevWeekEnd).length;

  const prevFocusMinutes = Math.round(
    params.focusSessions
      .filter((s) => {
        const sf = s as FocusSession & { deletedAt?: unknown };
        if (
          !sf.completed ||
          sf.mode !== 'work' ||
          sf.deletedAt ||
          sf.source === 'manual_log' ||
          sf.source === 'import' ||
          sf.source === 'unverified_direct' ||
          sf.serverVerified === false ||
          !sf.startedAt
        ) {
          return false;
        }
        const d = formatDateInTimezone(sf.startedAt, tz);
        return d >= prevWeekStart && d <= prevWeekEnd;
      })
      .reduce((sum, s) => sum + (s.durationSeconds || 0), 0) / 60
  );

  if (prevWorkouts >= 4 && prevFocusMinutes >= 150) return 'ELITE';
  if (prevWorkouts >= 2 || prevFocusMinutes >= 75) return 'HARD';
  return 'NORMAL';
}

export function getWeeklyBounds(todayStr: string, timezone: string): { weekStart: string; weekEnd: string } {
  const weekStart = getStartOfWeek(todayStr, timezone);
  const weekEnd = getEndOfWeek(todayStr, timezone);
  return { weekStart, weekEnd };
}

export function evaluateWeeklyDungeon(params: {
  todayStr: string;
  timezone: string;
  onboardingCompleted: boolean;
  existingRecord?: WeeklyDungeonRecord | null;
  fitnessStore: FitnessStore;
  homeWorkoutStore: HomeWorkoutStore;
  recoveryStore: RecoveryStore;
  focusSessions: FocusSession[];
}): EvaluatedWeeklyDungeon {
  const { weekStart, weekEnd } = getWeeklyBounds(params.todayStr, params.timezone);

  const difficulty =
    params.existingRecord?.difficulty ||
    resolveWeeklyDungeonDifficulty({
      fitnessStore: params.fitnessStore,
      homeWorkoutStore: params.homeWorkoutStore,
      focusSessions: params.focusSessions,
      currentWeekStart: weekStart,
      timezone: params.timezone,
    });

  const targets =
    difficulty === 'ELITE'
      ? { workouts: 4, focusMinutes: 180, activeDays: 5, recoveryDays: 1 }
      : difficulty === 'HARD'
      ? { workouts: 3, focusMinutes: 120, activeDays: 4, recoveryDays: 1 }
      : { workouts: 2, focusMinutes: 60, activeDays: 3, recoveryDays: 1 };

  const workoutsThisWeek =
    params.fitnessStore.workouts.filter((w) => w.date >= weekStart && w.date <= weekEnd).length +
    params.homeWorkoutStore.sessions.filter((s) => s.dateKey >= weekStart && s.dateKey <= weekEnd).length;

  const focusMinutesThisWeek = Math.round(
    params.focusSessions
      .filter((s) => {
        const sf = s as FocusSession & { deletedAt?: unknown };
        if (
          !sf.completed ||
          sf.mode !== 'work' ||
          sf.deletedAt ||
          sf.source === 'manual_log' ||
          sf.source === 'import' ||
          sf.source === 'unverified_direct' ||
          sf.serverVerified === false ||
          !sf.startedAt
        ) {
          return false;
        }
        const d = formatDateInTimezone(sf.startedAt, params.timezone);
        return d >= weekStart && d <= weekEnd;
      })
      .reduce((sum, s) => sum + (s.durationSeconds || 0), 0) / 60
  );

  const waterTarget = Math.max(500, params.fitnessStore.profile.waterTargetMl || 3000);
  const stepsTarget = Math.max(1000, params.fitnessStore.profile.stepsTarget || 8000);
  const activeDaysSet = new Set<string>();
  for (const w of params.fitnessStore.workouts) {
    if (w.date >= weekStart && w.date <= weekEnd) activeDaysSet.add(w.date);
  }
  for (const s of params.homeWorkoutStore.sessions) {
    if (s.dateKey >= weekStart && s.dateKey <= weekEnd) activeDaysSet.add(s.dateKey);
  }
  for (const [d, log] of Object.entries(params.fitnessStore.dailyLogs || {})) {
    if (d >= weekStart && d <= weekEnd && ((log?.waterMl || 0) >= waterTarget || (log?.steps || 0) >= stepsTarget)) {
      activeDaysSet.add(d);
    }
  }
  const activeDaysThisWeek = activeDaysSet.size;

  const recoveryDaysThisWeek = new Set<string>([
    ...params.recoveryStore.restDays
      .filter((r) => r.dateKey >= weekStart && r.dateKey <= weekEnd)
      .map((r) => r.dateKey),
    ...Object.entries(params.fitnessStore.dailyLogs || {})
      .filter(([d, log]) => d >= weekStart && d <= weekEnd && (log?.sleepHours || 0) >= 7)
      .map(([d]) => d),
  ]).size;

  const objectives: WeeklyDungeonObjective[] = [
    {
      id: 'wd_training',
      title: 'Training Clearances',
      description: `Complete ${targets.workouts} verified workouts this week`,
      progress: Math.min(targets.workouts, workoutsThisWeek),
      target: targets.workouts,
      unit: 'workouts',
      completed: workoutsThisWeek >= targets.workouts,
    },
    {
      id: 'wd_focus',
      title: 'Focus Concentration',
      description: `Accumulate ${targets.focusMinutes} verified Focus Timer minutes`,
      progress: Math.min(targets.focusMinutes, focusMinutesThisWeek),
      target: targets.focusMinutes,
      unit: 'min',
      completed: focusMinutesThisWeek >= targets.focusMinutes,
    },
    {
      id: 'wd_consistency',
      title: 'Health Consistency',
      description: `Log workouts or meet hydration/steps targets on ${targets.activeDays} days`,
      progress: Math.min(targets.activeDays, activeDaysThisWeek),
      target: targets.activeDays,
      unit: 'days',
      completed: activeDaysThisWeek >= targets.activeDays,
    },
    {
      id: 'wd_recovery',
      title: 'Recovery Discipline',
      description: 'Follow 1 planned rest day or log 7h+ sleep',
      progress: Math.min(targets.recoveryDays, recoveryDaysThisWeek),
      target: targets.recoveryDays,
      unit: 'day',
      completed: recoveryDaysThisWeek >= targets.recoveryDays,
    },
  ];

  const completedObjectivesCount = objectives.filter((o) => o.completed).length;
  const totalObjectivesCount = objectives.length;
  const overallProgressPct = Math.round(
    (objectives.reduce((sum, o) => sum + Math.min(1, o.progress / Math.max(1, o.target)), 0) /
      totalObjectivesCount) *
      100
  );

  const allCompleted = completedObjectivesCount === totalObjectivesCount;
  const isPastWeek = params.todayStr > weekEnd;
  const rewards = DUNGEON_REWARDS[difficulty];

  let status: WeeklyDungeonStatus;
  if (!params.onboardingCompleted) {
    status = 'LOCKED';
  } else if (allCompleted) {
    status = 'COMPLETED';
  } else if (isPastWeek) {
    status = 'EXPIRED';
  } else if (params.existingRecord?.acceptedAt) {
    status = 'ACTIVE';
  } else {
    status = 'AVAILABLE';
  }

  const record: WeeklyDungeonRecord = {
    weekStart,
    weekEnd,
    title: params.existingRecord?.title || DUNGEON_TITLES[difficulty],
    difficulty,
    status,
    acceptedAt: params.existingRecord?.acceptedAt,
    completedAt:
      params.existingRecord?.completedAt || (allCompleted ? new Date().toISOString() : undefined),
    rewardClaimed: Boolean(params.existingRecord?.rewardClaimed),
    rewardCoins: params.existingRecord?.rewardCoins ?? rewards.coins,
    rewardTickets: params.existingRecord?.rewardTickets ?? rewards.tickets,
  };

  const statusBannerCopy =
    status === 'COMPLETED'
      ? 'DUNGEON CLEARED'
      : status === 'ACTIVE' && completedObjectivesCount === totalObjectivesCount - 1
      ? 'FINAL CHALLENGE'
      : status === 'ACTIVE'
      ? 'COMPLETE YOUR OBJECTIVES'
      : status === 'EXPIRED'
      ? 'DUNGEON EXPIRED'
      : 'YOUR WEEKLY DUNGEON IS OPEN';

  return {
    record,
    objectives,
    completedObjectivesCount,
    totalObjectivesCount,
    overallProgressPct,
    statusBannerCopy,
  };
}

/**
 * Reconciles past-week dungeon records so unfinished gates from prior weeks
 * transition to EXPIRED instead of remaining ACTIVE indefinitely in history.
 */
export function reconcilePastWeeklyDungeons(
  weeklyDungeonsByWeek: Record<string, WeeklyDungeonRecord> | undefined | null,
  currentWeekStart: string
): { reconciled: Record<string, WeeklyDungeonRecord>; changed: boolean } {
  const source = weeklyDungeonsByWeek || {};
  let changed = false;
  const reconciled: Record<string, WeeklyDungeonRecord> = {};

  for (const [weekKey, rec] of Object.entries(source)) {
    if (!rec) continue;
    const isPastRecord = rec.weekStart < currentWeekStart;
    const isUnfinished =
      rec.status === 'ACTIVE' || rec.status === 'AVAILABLE' || rec.status === 'LOCKED';
    if (isPastRecord && isUnfinished) {
      reconciled[weekKey] = { ...rec, status: 'EXPIRED' };
      changed = true;
    } else {
      reconciled[weekKey] = rec;
    }
  }

  return { reconciled, changed };
}
