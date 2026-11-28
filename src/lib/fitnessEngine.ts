import { addDays } from './dateTime.ts';
import { loadGamingZoneStore, saveGamingZoneStore } from './gamingZoneEngine.ts';

export type WorkoutCategory = 'push' | 'pull' | 'legs' | 'home' | 'cardio' | 'custom';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'athlete';
export type FitnessGoalType = 'cut' | 'maintain' | 'bulk';
export type BiologicalSex = 'male' | 'female';

export interface WorkoutExerciseEntry {
  id: string;
  name: string;
  sets: number;
  reps: number;
  weightKg: number;
}

export interface WorkoutLog {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  category: WorkoutCategory;
  durationMinutes: number;
  exercises: WorkoutExerciseEntry[];
  prsBroken: string[];
  createdAt: string;
}

export interface DailyHealthLog {
  date: string; // YYYY-MM-DD
  waterMl: number;
  steps: number;
  sleepHours: number;
  waterRewarded?: boolean;
  stepsRewarded?: boolean;
}

export interface WeightEntry {
  date: string;
  weightKg: number;
}

export interface BodyProfile {
  heightCm: number;
  weightKg: number;
  age: number;
  sex: BiologicalSex;
  activityLevel: ActivityLevel;
  goal: FitnessGoalType;
  waterTargetMl: number;
  stepsTarget: number;
}

export interface SweatEquityConfig {
  enabled: boolean;
  rewardPaise: number;
  targetGoalId: string | null;
}

export interface FitnessStore {
  workouts: WorkoutLog[];
  dailyLogs: Record<string, DailyHealthLog>;
  weightHistory: WeightEntry[];
  profile: BodyProfile;
  sweatEquity: SweatEquityConfig;
  totalFitnessTokensEarned: number;
  totalBossDamageBoosted: number;
}

export interface WorkoutTemplate {
  id: string;
  title: string;
  category: WorkoutCategory;
  estimatedMinutes: number;
  exercises: Array<{ name: string; sets: number; reps: number; weightKg: number }>;
}

export const WORKOUT_TEMPLATES: WorkoutTemplate[] = [
  {
    id: 'tpl_push',
    title: 'Push Day (Chest / Shoulders / Triceps)',
    category: 'push',
    estimatedMinutes: 50,
    exercises: [
      { name: 'Bench Press', sets: 4, reps: 8, weightKg: 60 },
      { name: 'Overhead Shoulder Press', sets: 3, reps: 10, weightKg: 35 },
      { name: 'Incline Dumbbell Press', sets: 3, reps: 10, weightKg: 20 },
      { name: 'Tricep Rope Pushdown', sets: 3, reps: 12, weightKg: 22 },
    ],
  },
  {
    id: 'tpl_pull',
    title: 'Pull Day (Back / Biceps)',
    category: 'pull',
    estimatedMinutes: 50,
    exercises: [
      { name: 'Barbell Row', sets: 4, reps: 8, weightKg: 55 },
      { name: 'Lat Pulldown / Pull-Ups', sets: 3, reps: 10, weightKg: 45 },
      { name: 'Face Pulls', sets: 3, reps: 15, weightKg: 18 },
      { name: 'Dumbbell Bicep Curl', sets: 3, reps: 12, weightKg: 12 },
    ],
  },
  {
    id: 'tpl_legs',
    title: 'Leg Day (Quads / Hamstrings / Core)',
    category: 'legs',
    estimatedMinutes: 55,
    exercises: [
      { name: 'Barbell Squat', sets: 4, reps: 8, weightKg: 80 },
      { name: 'Romanian Deadlift', sets: 3, reps: 10, weightKg: 65 },
      { name: 'Walking Lunges', sets: 3, reps: 12, weightKg: 20 },
      { name: 'Standing Calf Raise', sets: 4, reps: 15, weightKg: 40 },
    ],
  },
  {
    id: 'tpl_home',
    title: 'Home Bodyweight Circuit',
    category: 'home',
    estimatedMinutes: 25,
    exercises: [
      { name: 'Push-Ups', sets: 4, reps: 15, weightKg: 0 },
      { name: 'Bodyweight Squats', sets: 4, reps: 20, weightKg: 0 },
      { name: 'Plank Hold (sec)', sets: 3, reps: 45, weightKg: 0 },
      { name: 'Burpees', sets: 3, reps: 12, weightKg: 0 },
    ],
  },
  {
    id: 'tpl_cardio',
    title: 'Cardio & Endurance Run',
    category: 'cardio',
    estimatedMinutes: 30,
    exercises: [
      { name: 'Brisk Run / Cycling (min)', sets: 1, reps: 25, weightKg: 0 },
      { name: 'Jump Rope', sets: 4, reps: 60, weightKg: 0 },
    ],
  },
];

export interface DeskStretchStep {
  id: string;
  title: string;
  durationSeconds: number;
  instruction: string;
}

export const DESK_STRETCH_STEPS: DeskStretchStep[] = [
  {
    id: 'eye_20_20_20',
    title: '20-20-20 Eye Reset',
    durationSeconds: 20,
    instruction: 'Look at an object at least 20 feet away and blink slowly to relax eye strain.',
  },
  {
    id: 'neck_release',
    title: 'Neck & Upper Trap Release',
    durationSeconds: 40,
    instruction: 'Gently tilt ear toward shoulder (20s each side) while keeping both shoulders down.',
  },
  {
    id: 'chest_opener',
    title: 'Thoracic Chest & Posture Opener',
    durationSeconds: 45,
    instruction: 'Clasp hands behind your back, open your chest, and take 5 deep diaphragmatic breaths.',
  },
  {
    id: 'wrist_forearm',
    title: 'Wrist & Forearm Decompression',
    durationSeconds: 35,
    instruction: 'Extend arm forward with palm up, gently pull fingers back (15–18s per hand).',
  },
];

const FITNESS_STORAGE_PREFIX = 'ff_fitness_store_v1_';

function defaultFitnessStore(): FitnessStore {
  return {
    workouts: [],
    dailyLogs: {},
    weightHistory: [],
    profile: {
      heightCm: 172,
      weightKg: 68,
      age: 22,
      sex: 'male',
      activityLevel: 'moderate',
      goal: 'maintain',
      waterTargetMl: 3000,
      stepsTarget: 8000,
    },
    sweatEquity: {
      enabled: false,
      rewardPaise: 5000, // ₹50 per completed workout
      targetGoalId: null,
    },
    totalFitnessTokensEarned: 0,
    totalBossDamageBoosted: 0,
  };
}

export function loadFitnessStore(uid?: string | null): FitnessStore {
  if (typeof window === 'undefined') return defaultFitnessStore();
  try {
    const raw = window.localStorage.getItem(`${FITNESS_STORAGE_PREFIX}${uid || 'guest'}`);
    if (!raw) return defaultFitnessStore();
    const parsed = JSON.parse(raw) as Partial<FitnessStore>;
    const def = defaultFitnessStore();
    return {
      workouts: Array.isArray(parsed.workouts) ? parsed.workouts : [],
      dailyLogs: parsed.dailyLogs && typeof parsed.dailyLogs === 'object' ? parsed.dailyLogs : {},
      weightHistory: Array.isArray(parsed.weightHistory) ? parsed.weightHistory : [],
      profile: { ...def.profile, ...(parsed.profile || {}) },
      sweatEquity: { ...def.sweatEquity, ...(parsed.sweatEquity || {}) },
      totalFitnessTokensEarned: Number(parsed.totalFitnessTokensEarned || 0),
      totalBossDamageBoosted: Number(parsed.totalBossDamageBoosted || 0),
    };
  } catch {
    return defaultFitnessStore();
  }
}

export function saveFitnessStore(uid: string | null | undefined, store: FitnessStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${FITNESS_STORAGE_PREFIX}${uid || 'guest'}`, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}

export function computeExerciseScore(ex: { weightKg: number; reps: number }): number {
  if (ex.weightKg > 0) {
    // Epley 1RM estimate
    return Math.round(ex.weightKg * (1 + ex.reps / 30) * 10) / 10;
  }
  return ex.reps;
}

export function computeExercisePrMap(
  workouts: WorkoutLog[]
): Record<string, { bestWeightKg: number; bestReps: number; bestScore: number; date: string }> {
  const prs: Record<string, { bestWeightKg: number; bestReps: number; bestScore: number; date: string }> = {};
  for (const w of workouts) {
    for (const ex of w.exercises) {
      const key = ex.name.trim().toLowerCase();
      if (!key) continue;
      const score = computeExerciseScore(ex);
      const curr = prs[key];
      if (!curr || score > curr.bestScore) {
        prs[key] = {
          bestWeightKg: ex.weightKg,
          bestReps: ex.reps,
          bestScore: score,
          date: w.date,
        };
      }
    }
  }
  return prs;
}

export function detectNewPrs(
  existingWorkouts: WorkoutLog[],
  candidateExercises: WorkoutExerciseEntry[]
): string[] {
  const prevPrs = computeExercisePrMap(existingWorkouts);
  const broken: string[] = [];
  for (const ex of candidateExercises) {
    const key = ex.name.trim().toLowerCase();
    if (!key) continue;
    const score = computeExerciseScore(ex);
    const prev = prevPrs[key];
    if (prev && score > prev.bestScore) {
      broken.push(ex.name.trim());
    }
  }
  return Array.from(new Set(broken));
}

export function computeBodyMetrics(profile: BodyProfile): {
  bmi: number;
  bmiCategory: 'Underweight' | 'Normal' | 'Overweight' | 'Obese';
  bmr: number;
  tdee: number;
  targetCalories: number;
  proteinGrams: number;
} {
  const hMeters = Math.max(0.5, (Number(profile.heightCm) || 170) / 100);
  const weight = Math.max(20, Number(profile.weightKg) || 65);
  const age = Math.max(10, Math.min(100, Number(profile.age) || 22));

  const bmi = Math.round((weight / (hMeters * hMeters)) * 10) / 10;
  const bmiCategory =
    bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Normal' : bmi < 30 ? 'Overweight' : 'Obese';

  const bmr = Math.round(
    10 * weight + 6.25 * (hMeters * 100) - 5 * age + (profile.sex === 'male' ? 5 : -161)
  );

  const multipliers: Record<ActivityLevel, number> = {
    sedentary: 1.2,
    light: 1.375,
    moderate: 1.55,
    active: 1.725,
    athlete: 1.9,
  };
  const tdee = Math.round(bmr * (multipliers[profile.activityLevel] || 1.55));

  const targetCalories =
    profile.goal === 'cut'
      ? Math.max(1200, tdee - 450)
      : profile.goal === 'bulk'
        ? tdee + 350
        : tdee;

  const proteinFactor = profile.goal === 'cut' ? 2.0 : profile.goal === 'bulk' ? 1.8 : 1.6;
  const proteinGrams = Math.round(weight * proteinFactor);

  return { bmi, bmiCategory, bmr, tdee, targetCalories, proteinGrams };
}

export function getLast7DaysHealthLogs(
  dailyLogs: Record<string, DailyHealthLog>,
  todayStr: string
): DailyHealthLog[] {
  const result: DailyHealthLog[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDays(todayStr, -i);
    result.push(
      dailyLogs[d] || {
        date: d,
        waterMl: 0,
        steps: 0,
        sleepHours: 0,
      }
    );
  }
  return result;
}

export function computeHydrationStreak(
  dailyLogs: Record<string, DailyHealthLog>,
  todayStr: string,
  targetMl: number
): number {
  let streak = 0;
  for (let i = 0; i < 60; i++) {
    const d = addDays(todayStr, -i);
    const log = dailyLogs[d];
    if (log && log.waterMl >= targetMl) {
      streak++;
    } else if (i === 0) {
      // Today not yet hit doesn't break yesterday's streak
      continue;
    } else {
      break;
    }
  }
  return streak;
}

/**
 * Syncs Fitness milestones (workouts, hydration goal, steps goal) into Gaming Zone
 * Arcade Tokens and Weekly Boss Damage.
 */
export function awardFitnessGamingBonus(
  uid: string | null | undefined,
  tokens: number,
  bossTicketBoost: number
): { bonusTokens: number; ticketsEarnedThisWeek: number } {
  const store = loadGamingZoneStore(uid);
  const next = {
    ...store,
    bonusTokens: Math.max(0, (store.bonusTokens || 0) + tokens),
    ticketsEarnedThisWeek: Math.max(0, (store.ticketsEarnedThisWeek || 0) + bossTicketBoost),
  };
  saveGamingZoneStore(uid, next);
  return {
    bonusTokens: next.bonusTokens,
    ticketsEarnedThisWeek: next.ticketsEarnedThisWeek,
  };
}

/**
 * 1RM (Epley & Brzycki) and Visual Barbell Plate Breakdown per side.
 */
export function computeOneRepMaxAndPlates(params: {
  weightKg: number;
  reps: number;
  barKg?: number;
}): {
  epley1Rm: number;
  brzycki1Rm: number;
  perSideKg: number;
  platesPerSide: number[];
  achievableTotalKg: number;
} {
  const weight = Math.max(0, Number(params.weightKg) || 0);
  const reps = Math.max(1, Math.min(30, Math.round(Number(params.reps) || 1)));
  const barKg = Math.max(0, Number(params.barKg ?? 20));

  const epley1Rm =
    reps <= 1 ? weight : Math.round(weight * (1 + reps / 30) * 10) / 10;
  const brzycki1Rm =
    reps <= 1
      ? weight
      : Math.round(weight * (36 / Math.max(1, 37 - reps)) * 10) / 10;

  let remainingPerSide = Math.max(0, (weight - barKg) / 2);
  const availablePlates = [20, 10, 5, 2.5, 1.25];
  const platesPerSide: number[] = [];
  for (const plate of availablePlates) {
    while (remainingPerSide + 1e-6 >= plate) {
      platesPerSide.push(plate);
      remainingPerSide = Math.round((remainingPerSide - plate) * 100) / 100;
    }
  }
  const loadedPerSide = platesPerSide.reduce((s, p) => s + p, 0);
  return {
    epley1Rm,
    brzycki1Rm,
    perSideKg: Math.round(loadedPerSide * 100) / 100,
    platesPerSide,
    achievableTotalKg: Math.round((barKg + loadedPerSide * 2) * 100) / 100,
  };
}

function formatMinutesTo12h(totalMins: number): string {
  const wrapped = ((Math.round(totalMins) % 1440) + 1440) % 1440;
  const h24 = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/**
 * 90-minute Sleep Cycle Calculator (4.5h / 6h / 7.5h / 9h).
 */
export function computeSleepCycles(params: {
  mode: 'wake_from_sleep' | 'bedtime_for_wake';
  timeHHMM: string;
  fallAsleepMin?: number;
}): Array<{ cycles: number; hours: number; timeLabel: string; recommended?: boolean }> {
  const [hhRaw, mmRaw] = (params.timeHHMM || '23:00').split(':').map(Number);
  const baseMins = ((Number.isFinite(hhRaw) ? hhRaw : 23) * 60) + (Number.isFinite(mmRaw) ? mmRaw : 0);
  const fallAsleep = params.fallAsleepMin ?? 14;
  const cycleCounts = [3, 4, 5, 6];

  return cycleCounts.map((cycles) => {
    const sleepMins = cycles * 90;
    const targetMins =
      params.mode === 'wake_from_sleep'
        ? baseMins + fallAsleep + sleepMins
        : baseMins - fallAsleep - sleepMins;
    return {
      cycles,
      hours: (cycles * 90) / 60,
      timeLabel: formatMinutesTo12h(targetMins),
      recommended: cycles === 5,
    };
  });
}

/**
 * Determines which 3D Fitness Gear props are unlocked in My Home 3D room.
 */
export function getUnlockedHomeFitnessGear(store: FitnessStore): {
  yogaMat: boolean;
  proteinShaker: boolean;
  dumbbellRack: boolean;
} {
  const hitWater = Object.values(store.dailyLogs).some(
    (d) => d.waterMl >= (store.profile.waterTargetMl || 3000)
  );
  return {
    yogaMat: store.workouts.length >= 1,
    proteinShaker: hitWater,
    dumbbellRack: store.workouts.length >= 3,
  };
}

