import type { FocusSession } from '../../types/index.ts';
import { getStartOfWeek } from '../dateTime.ts';
import type { FitnessStore } from '../fitnessEngine.ts';
import type { HomeWorkoutStore } from '../homeWorkoutEngine.ts';
import {
  computeCompoundLiftPercentile,
  HEALTH_SYSTEM_ACHIEVEMENTS,
  WORKOUT_TEMPLATES,
  type HealthSystemState,
} from './healthSystemEngine.ts';
import type { DynamicQuestCategory, DynamicQuestStatus } from './dynamicQuestEngine.ts';

export type EvolutionStageId =
  | 'evo_initiate'
  | 'evo_vanguard'
  | 'evo_monarch_guard'
  | 'evo_sovereign';

export interface HunterEvolutionStage {
  id: EvolutionStageId;
  stageNumber: number;
  name: string;
  tagline: string;
  requirementText: string;
  unlocked: boolean;
  auraColor: string;
  borderStyle: string;
}

export type EnvironmentId =
  | 'env_awakening'
  | 'env_training_hall'
  | 'env_hq'
  | 'env_shadow_realm';

export interface HealthEnvironmentDef {
  id: EnvironmentId;
  name: string;
  description: string;
  requirementText: string;
  unlocked: boolean;
  bgTint: string;
  glowColor: string;
}

export interface PersonalRecordItem {
  id: string;
  label: string;
  value: number | null;
  unit: string;
  measurementType: 'verified' | 'estimated';
  recordedAt: string | null;
  note?: string;
}

export interface MissionHistoryItem {
  id: string;
  dateKey: string;
  title: string;
  category: DynamicQuestCategory | 'daily';
  status: DynamicQuestStatus | 'CLAIMED';
  rewardCoins: number | null;
  source: 'dynamic' | 'daily';
}

export interface AcademyPathway {
  id: 'beginner' | 'intermediate' | 'advanced';
  title: string;
  subtitle: string;
  prerequisites: string;
  unlocked: boolean;
  routineNames: string[];
  milestones: string[];
  progressCurrent: number;
  progressTarget: number;
  recommendedNextStep: string;
}

export function computePersonalRecords(params: {
  systemState: HealthSystemState;
  fitnessStore: FitnessStore;
  homeWorkoutStore: HomeWorkoutStore;
  focusSessions: FocusSession[];
  consistencyStreak: number;
  timezone: string;
}): PersonalRecordItem[] {
  const {
    systemState,
    fitnessStore,
    homeWorkoutStore,
    focusSessions,
    consistencyStreak,
    timezone,
  } = params;

  const totalWorkouts = fitnessStore.workouts.length + homeWorkoutStore.sessions.length;
  const completedWorkFocus = focusSessions.filter((s) => s.completed && s.mode === 'work');

  let longestFocusMin: number | null = null;
  let longestFocusDate: string | null = null;
  const weeklyFocusMap = new Map<string, number>();

  for (const s of completedWorkFocus) {
    const mins = Math.round((s.durationSeconds || 0) / 60);
    if (mins > 0 && (longestFocusMin === null || mins > longestFocusMin)) {
      longestFocusMin = mins;
      longestFocusDate = s.startedAt?.slice(0, 10) || null;
    }
    if (s.startedAt) {
      const wk = getStartOfWeek(s.startedAt, timezone);
      weeklyFocusMap.set(wk, (weeklyFocusMap.get(wk) || 0) + mins);
    }
  }

  let bestWeeklyFocusMin: number | null = null;
  let bestWeeklyFocusWeek: string | null = null;
  for (const [wk, mins] of weeklyFocusMap.entries()) {
    if (bestWeeklyFocusMin === null || mins > bestWeeklyFocusMin) {
      bestWeeklyFocusMin = mins;
      bestWeeklyFocusWeek = wk;
    }
  }

  const weeklyWorkoutMap = new Map<string, number>();
  for (const w of fitnessStore.workouts) {
    if (w.date) {
      const wk = getStartOfWeek(w.date, timezone);
      weeklyWorkoutMap.set(wk, (weeklyWorkoutMap.get(wk) || 0) + 1);
    }
  }
  for (const s of homeWorkoutStore.sessions) {
    if (s.dateKey) {
      const wk = getStartOfWeek(s.dateKey, timezone);
      weeklyWorkoutMap.set(wk, (weeklyWorkoutMap.get(wk) || 0) + 1);
    }
  }
  let bestWeeklyWorkouts: number | null = null;
  let bestWeeklyWorkoutsWeek: string | null = null;
  for (const [wk, count] of weeklyWorkoutMap.entries()) {
    if (bestWeeklyWorkouts === null || count > bestWeeklyWorkouts) {
      bestWeeklyWorkouts = count;
      bestWeeklyWorkoutsWeek = wk;
    }
  }

  // Best verified compound lift / benchmark (deduped by key, highest value)
  let bestLift: PersonalRecordItem = {
    id: 'pr_best_lift',
    label: 'Best Strength Benchmark',
    value: null,
    unit: 'kg',
    measurementType: 'verified',
    recordedAt: null,
    note: 'No benchmark recorded yet',
  };
  const liftBenchmarks = systemState.benchmarks.filter((b) => b.value > 0);
  if (liftBenchmarks.length > 0) {
    const top = [...liftBenchmarks].sort((a, b) => b.value - a.value)[0];
    const estScore =
      top.exerciseKey === 'bench_kg' ||
      top.exerciseKey === 'squat_kg' ||
      top.exerciseKey === 'deadlift_kg' ||
      top.exerciseKey === 'pullups'
        ? computeCompoundLiftPercentile(top.exerciseKey, top.value, systemState.profile.weightKg)
        : null;
    bestLift = {
      id: 'pr_best_lift',
      label: `Best Benchmark (${top.label})`,
      value: top.value,
      unit: top.unit,
      measurementType: 'verified',
      recordedAt: top.recordedAt || null,
      note: estScore ? `Est. ratio score: ${estScore}/99 (heuristic, not population percentile)` : undefined,
    };
  }

  return [
    bestLift,
    {
      id: 'pr_total_workouts',
      label: 'Total Completed Workouts',
      value: totalWorkouts > 0 ? totalWorkouts : null,
      unit: 'sessions',
      measurementType: 'verified',
      recordedAt: fitnessStore.workouts[0]?.date || homeWorkoutStore.sessions[0]?.dateKey || null,
    },
    {
      id: 'pr_longest_focus',
      label: 'Longest Focus Session',
      value: longestFocusMin,
      unit: 'min',
      measurementType: 'verified',
      recordedAt: longestFocusDate,
    },
    {
      id: 'pr_best_weekly_focus',
      label: 'Highest Weekly Focus Minutes',
      value: bestWeeklyFocusMin,
      unit: 'min/wk',
      measurementType: 'verified',
      recordedAt: bestWeeklyFocusWeek,
    },
    {
      id: 'pr_best_weekly_workouts',
      label: 'Best Weekly Workout Consistency',
      value: bestWeeklyWorkouts,
      unit: 'workouts/wk',
      measurementType: 'verified',
      recordedAt: bestWeeklyWorkoutsWeek,
    },
    {
      id: 'pr_consistency_streak',
      label: 'Current Health Consistency Streak',
      value: consistencyStreak > 0 ? consistencyStreak : null,
      unit: 'days',
      measurementType: 'verified',
      recordedAt: null,
    },
  ];
}

export function buildMissionHistoryTimeline(params: {
  systemState: HealthSystemState;
  todayStr: string;
}): MissionHistoryItem[] {
  const items: MissionHistoryItem[] = [];
  const seenIds = new Set<string>();

  for (const [dateKey, quests] of Object.entries(params.systemState.dynamicQuestsByDate || {})) {
    for (const q of quests || []) {
      const effectiveStatus: DynamicQuestStatus =
        q.status !== 'CLAIMED' && q.status !== 'DISMISSED' && q.status !== 'COMPLETED' && dateKey < params.todayStr
          ? 'EXPIRED'
          : q.status;
      if (seenIds.has(q.id)) continue;
      seenIds.add(q.id);
      items.push({
        id: q.id,
        dateKey,
        title: q.title,
        category: q.category,
        status: effectiveStatus,
        rewardCoins: effectiveStatus === 'CLAIMED' ? q.rewardCoins : null,
        source: 'dynamic',
      });
    }
  }

  for (const [dateKey, questIds] of Object.entries(params.systemState.claimedDailyQuestsByDate || {})) {
    for (const qId of questIds || []) {
      const id = `daily_${dateKey}_${qId}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      items.push({
        id,
        dateKey,
        title: qId.replace(/^hq_/, '').replace(/_/g, ' ').toUpperCase(),
        category: 'daily',
        status: 'CLAIMED',
        rewardCoins: null,
        source: 'daily',
      });
    }
  }

  return items.sort((a, b) => b.dateKey.localeCompare(a.dateKey));
}

export function evaluateTrainingAcademy(params: {
  workoutsCount: number;
  benchmarksCount: number;
  defeatedBossesCount: number;
}): AcademyPathway[] {
  const { workoutsCount, benchmarksCount, defeatedBossesCount } = params;
  const tplNames = WORKOUT_TEMPLATES.map((t) => t.title);

  return [
    {
      id: 'beginner',
      title: 'Beginner Foundation',
      subtitle: 'Joint-safe bodyweight mechanics & daily consistency',
      prerequisites: 'None — open after onboarding',
      unlocked: true,
      routineNames: tplNames.slice(0, 2),
      milestones: ['Complete 1 workout', 'Log 3 consistent health days'],
      progressCurrent: Math.min(5, workoutsCount),
      progressTarget: 5,
      recommendedNextStep:
        workoutsCount < 5
          ? `Complete ${5 - workoutsCount} more session(s) to finish Beginner Foundation.`
          : 'Foundation complete — ready for Intermediate Conditioning.',
    },
    {
      id: 'intermediate',
      title: 'Intermediate Conditioning',
      subtitle: 'Structured splits, progressive overload & strength benchmarks',
      prerequisites: '5+ completed workouts',
      unlocked: workoutsCount >= 5,
      routineNames: tplNames.slice(1, 4),
      milestones: ['Record 1 compound benchmark', 'Reach 15 total workouts'],
      progressCurrent: Math.min(15, workoutsCount),
      progressTarget: 15,
      recommendedNextStep:
        workoutsCount < 5
          ? 'Unlock by completing 5 total workouts.'
          : benchmarksCount === 0
          ? 'Record your first strength benchmark in Training.'
          : 'Continue logging structured sessions toward 15 workouts.',
    },
    {
      id: 'advanced',
      title: 'Advanced Hunter Mastery',
      subtitle: 'High-consistency training, Boss Gatekeepers & Weekly Dungeons',
      prerequisites: '15+ workouts & 1+ Boss defeated',
      unlocked: workoutsCount >= 15 && defeatedBossesCount >= 1,
      routineNames: tplNames.slice(2),
      milestones: ['Clear 3+ Boss Gatekeepers', 'Complete HARD/ELITE Weekly Dungeons'],
      progressCurrent: Math.min(3, defeatedBossesCount),
      progressTarget: 3,
      recommendedNextStep:
        workoutsCount < 15 || defeatedBossesCount < 1
          ? 'Reach 15 workouts and clear 1 Boss Gatekeeper to unlock.'
          : 'Challenge higher-tier Bosses and maintain recovery discipline.',
    },
  ];
}

export function evaluateHunterEvolution(params: {
  onboardingCompleted: boolean;
  workoutsCount: number;
  defeatedBossesCount: number;
  hunterLevel: number;
  hunterRank: string;
  previouslyUnlockedIds?: string[];
}): HunterEvolutionStage[] {
  const prev = new Set(params.previouslyUnlockedIds || []);
  const rankDPlus = ['D', 'C', 'B', 'A', 'S'].includes(params.hunterRank);
  const rankBPlus = ['B', 'A', 'S'].includes(params.hunterRank);

  return [
    {
      id: 'evo_initiate',
      stageNumber: 1,
      name: 'Shadow Initiate',
      tagline: 'Calibrated electric-blue Hunter frame',
      requirementText: 'Complete Health System onboarding',
      unlocked: params.onboardingCompleted || prev.has('evo_initiate'),
      auraColor: '#6988f2',
      borderStyle: '1px solid rgba(105, 136, 242, 0.45)',
    },
    {
      id: 'evo_vanguard',
      stageNumber: 2,
      name: 'Iron Vanguard',
      tagline: 'Reinforced cobalt border & subtle pulse',
      requirementText: '5+ workouts OR Rank D+',
      unlocked: params.workoutsCount >= 5 || rankDPlus || prev.has('evo_vanguard'),
      auraColor: '#38bdf8',
      borderStyle: '1px solid rgba(56, 189, 248, 0.65)',
    },
    {
      id: 'evo_monarch_guard',
      stageNumber: 3,
      name: 'Azure Sentinel',
      tagline: 'Dual electric-blue & violet energy halo',
      requirementText: '1+ Boss defeated OR Hunter Lv.5+',
      unlocked:
        params.defeatedBossesCount >= 1 || params.hunterLevel >= 5 || prev.has('evo_monarch_guard'),
      auraColor: '#818cf8',
      borderStyle: '1px solid rgba(129, 140, 248, 0.75)',
    },
    {
      id: 'evo_sovereign',
      stageNumber: 4,
      name: 'Sovereign Aura',
      tagline: 'Sovereign deep-violet & cyan holographic frame',
      requirementText: '3+ Bosses defeated OR Rank B+',
      unlocked: params.defeatedBossesCount >= 3 || rankBPlus || prev.has('evo_sovereign'),
      auraColor: '#a855f7',
      borderStyle: '1px solid rgba(168, 85, 247, 0.8)',
    },
  ];
}

export function evaluateEnvironmentEvolution(params: {
  onboardingCompleted: boolean;
  workoutsCount: number;
  defeatedBossesCount: number;
  hunterLevel: number;
  hunterRank: string;
  previouslyUnlockedIds?: string[];
}): HealthEnvironmentDef[] {
  const prev = new Set(params.previouslyUnlockedIds || []);
  const rankBPlus = ['B', 'A', 'S'].includes(params.hunterRank);

  return [
    {
      id: 'env_awakening',
      name: 'Awakening Chamber',
      description: 'Clean obsidian navy slate with calm electric-blue focus lighting.',
      requirementText: 'Default after onboarding',
      unlocked: params.onboardingCompleted || prev.has('env_awakening'),
      bgTint: '#0b0e15',
      glowColor: '#6988f2',
    },
    {
      id: 'env_training_hall',
      name: 'Training Hall',
      description: 'Crisp slate-blue atmosphere tuned for active training blocks.',
      requirementText: 'Complete 3+ workouts',
      unlocked: params.workoutsCount >= 3 || prev.has('env_training_hall'),
      bgTint: '#091220',
      glowColor: '#38bdf8',
    },
    {
      id: 'env_hq',
      name: 'Hunter Headquarters',
      description: 'High-contrast tactical command deck with subtle indigo ambient light.',
      requirementText: '1+ Boss defeated OR Hunter Lv.5+',
      unlocked: params.defeatedBossesCount >= 1 || params.hunterLevel >= 5 || prev.has('env_hq'),
      bgTint: '#0a0f24',
      glowColor: '#818cf8',
    },
    {
      id: 'env_shadow_realm',
      name: 'Shadow Realm',
      description: 'Deep abyssal violet-black atmosphere with restrained portal luminescence.',
      requirementText: '3+ Bosses defeated OR Rank B+',
      unlocked: params.defeatedBossesCount >= 3 || rankBPlus || prev.has('env_shadow_realm'),
      bgTint: '#090714',
      glowColor: '#a855f7',
    },
  ];
}

export function getAchievementCatalogLookup() {
  return HEALTH_SYSTEM_ACHIEVEMENTS;
}
