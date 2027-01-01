import { addDays } from './dateTime.ts';
import { loadGamingZoneStore, saveGamingZoneStore } from './gamingZoneEngine.ts';
import type { WorkoutCameraAnalyticsSummary } from './fitness/camera/movementQualityEngine.ts';

export type WorkoutCategory = 'push' | 'pull' | 'legs' | 'home' | 'cardio' | 'custom';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'athlete';
export type FitnessGoalType = 'cut' | 'maintain' | 'bulk';
export type BiologicalSex = 'male' | 'female';
export type FitnessPhaseMode = 'exam_control' | 'transformation';
export type MealSlot = 'breakfast' | 'lunch' | 'snack' | 'dinner' | 'late_night';

export interface MealLogEntry {
  id: string;
  date: string; // YYYY-MM-DD
  slot: MealSlot;
  name: string;
  portion: string;
  costInr: number;
  calories: number;
  proteinGrams: number;
  isTreat?: boolean;
  syncedToFinance?: boolean;
  createdAt: string;
}

export interface FoodControlChecklist {
  proteinFirst: boolean;
  oilDrained: boolean;
  noJunkSnack: boolean;
  healthyLateSnack: boolean;
}

export interface WaistEntry {
  date: string;
  waistCm: number;
}

export interface IndianMealPreset {
  id: string;
  slot: MealSlot;
  name: string;
  portion: string;
  costInr: number;
  calories: number;
  proteinGrams: number;
  isTreat?: boolean;
  tag: string;
}

export interface WorkoutExerciseEntry {
  id: string;
  name: string;
  sets: number;
  reps: number;
  holdSeconds?: number;
  weightKg: number;
}

export function formatWorkoutExerciseMetric(ex: WorkoutExerciseEntry): string {
  if (typeof ex.holdSeconds === 'number' && ex.holdSeconds > 0 && (!ex.reps || ex.reps <= 0)) {
    return `${ex.sets}×${ex.holdSeconds}s hold`;
  }
  return `${ex.sets}×${ex.reps} reps`;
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
  /** Optional Phase 8 camera movement analytics (backward compatible with legacy logs). */
  cameraAnalytics?: WorkoutCameraAnalyticsSummary;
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
  waistHistory: WaistEntry[];
  profile: BodyProfile;
  sweatEquity: SweatEquityConfig;
  totalFitnessTokensEarned: number;
  totalBossDamageBoosted: number;
  phaseMode: FitnessPhaseMode;
  forearmSafeMode: boolean;
  dailyFoodBudgetInr: number;
  weeklyTreatLimit: number;
  autoSyncMealsToFinance: boolean;
  mealLogs: MealLogEntry[];
  foodControlByDate: Record<string, FoodControlChecklist>;
}

export interface WorkoutTemplate {
  id: string;
  title: string;
  category: WorkoutCategory;
  estimatedMinutes: number;
  forearmSafe?: boolean;
  shortLabel?: string;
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
    forearmSafe: true,
    shortLabel: 'CARDIO',
    exercises: [
      { name: 'Brisk Run / Cycling (min)', sets: 1, reps: 25, weightKg: 0 },
      { name: 'Jump Rope', sets: 4, reps: 60, weightKg: 0 },
    ],
  },
  {
    id: 'tpl_safe_upper',
    title: 'Forearm-Safe Upper Body (Neutral Grip)',
    category: 'push',
    estimatedMinutes: 40,
    forearmSafe: true,
    shortLabel: 'SAFE UPPER',
    exercises: [
      { name: 'Incline Push-Ups (Desk / Handles)', sets: 3, reps: 12, weightKg: 0 },
      { name: 'Neutral-Grip Dumbbell / Band Row', sets: 3, reps: 12, weightKg: 10 },
      { name: 'Neutral-Grip Overhead Press', sets: 3, reps: 10, weightKg: 8 },
      { name: 'Hammer Curls (Neutral Grip)', sets: 3, reps: 12, weightKg: 8 },
      { name: 'Rope / Overhead Tricep Extension', sets: 3, reps: 12, weightKg: 10 },
    ],
  },
  {
    id: 'tpl_safe_lower_core',
    title: 'Lower Body + Forearm-Free Core',
    category: 'legs',
    estimatedMinutes: 40,
    forearmSafe: true,
    shortLabel: 'SAFE LOWER',
    exercises: [
      { name: 'Bodyweight / Goblet Squats', sets: 3, reps: 12, weightKg: 0 },
      { name: 'Glute Bridges', sets: 3, reps: 15, weightKg: 0 },
      { name: 'Reverse Lunges', sets: 3, reps: 10, weightKg: 0 },
      { name: 'Forearm Plank (sec)', sets: 3, reps: 40, weightKg: 0 },
      { name: 'Dead Bugs (per side)', sets: 3, reps: 10, weightKg: 0 },
      { name: 'Lying Leg Raises', sets: 3, reps: 12, weightKg: 0 },
    ],
  },
  {
    id: 'tpl_safe_full',
    title: 'Forearm-Safe Full Body Strength',
    category: 'custom',
    estimatedMinutes: 45,
    forearmSafe: true,
    shortLabel: 'SAFE FULL',
    exercises: [
      { name: 'Neutral-Grip Dumbbell Floor / Bench Press', sets: 3, reps: 12, weightKg: 10 },
      { name: 'Neutral-Grip Lat Pulldown / Band Pull', sets: 3, reps: 12, weightKg: 25 },
      { name: 'Dumbbell Lateral Raises', sets: 3, reps: 12, weightKg: 5 },
      { name: 'Dumbbell Romanian Deadlift', sets: 3, reps: 12, weightKg: 12 },
      { name: 'Hammer Curls (Neutral Grip)', sets: 2, reps: 12, weightKg: 8 },
    ],
  },
];

export const INDIAN_MEAL_PRESETS: IndianMealPreset[] = [
  {
    id: 'preset_bf_eggs_bread',
    slot: 'breakfast',
    name: '2 Boiled Eggs + 2 Bread Slices',
    portion: '2 eggs + 2 slices',
    costInr: 25,
    calories: 290,
    proteinGrams: 16,
    tag: 'High Protein',
  },
  {
    id: 'preset_bf_muri_chola',
    slot: 'breakfast',
    name: 'Muri + Bhaja Chola + 1 Banana',
    portion: '1 bati muri + 1 mutho chola + 1 banana',
    costInr: 20,
    calories: 310,
    proteinGrams: 10,
    tag: 'Budget Fiber',
  },
  {
    id: 'preset_bf_omelette_ruti',
    slot: 'breakfast',
    name: '2-Egg Low-Oil Omelette + 2 Ruti',
    portion: '2 eggs + 2 atta ruti',
    costInr: 30,
    calories: 340,
    proteinGrams: 16,
    tag: 'Filling',
  },
  {
    id: 'preset_ln_bhat_dal_fish',
    slot: 'lunch',
    name: 'Bhat + Ghono Dal + 1pc Fish (Oil Drained)',
    portion: '1.5 bati bhat + 1 bati dal + 1pc fish',
    costInr: 50,
    calories: 520,
    proteinGrams: 28,
    tag: 'Hotel Balanced',
  },
  {
    id: 'preset_ln_bhat_dal_egg',
    slot: 'lunch',
    name: 'Bhat + Dal + 2 Egg Curry (Oil Drained)',
    portion: '1.5 bati bhat + 1 bati dal + 2 eggs',
    costInr: 45,
    calories: 510,
    proteinGrams: 22,
    tag: 'Budget Protein',
  },
  {
    id: 'preset_ln_bhat_soya_chicken',
    slot: 'lunch',
    name: 'Bhat + Soya / Chicken Curry (Oil Drained)',
    portion: '1.5 bati bhat + 1 bowl curry',
    costInr: 55,
    calories: 540,
    proteinGrams: 30,
    tag: 'High Protein',
  },
  {
    id: 'preset_sn_sattu',
    slot: 'snack',
    name: 'Chhatu (Sattu) Shorbot',
    portion: '2 tbsp sattu + lemon + water',
    costInr: 12,
    calories: 140,
    proteinGrams: 8,
    tag: 'Junk Swap',
  },
  {
    id: 'preset_sn_chola_badam',
    slot: 'snack',
    name: 'Bhaja Chola + 10 Peanuts',
    portion: '1 mutho chola + 10 peanuts',
    costInr: 15,
    calories: 190,
    proteinGrams: 9,
    tag: 'Crunchy Swap',
  },
  {
    id: 'preset_sn_doi',
    slot: 'snack',
    name: 'Plain Tok Doi (Curd)',
    portion: '1 small cup (~100g)',
    costInr: 15,
    calories: 95,
    proteinGrams: 5,
    tag: 'Gut Friendly',
  },
  {
    id: 'preset_dn_ruti_tarka',
    slot: 'dinner',
    name: '2-3 Atta Ruti + Tarka / Dal (Low Oil)',
    portion: '2-3 ruti + 1 bati tarka',
    costInr: 35,
    calories: 380,
    proteinGrams: 14,
    tag: 'Light Dinner',
  },
  {
    id: 'preset_dn_ruti_egg',
    slot: 'dinner',
    name: '2 Atta Ruti + 2 Egg Poach / Bhurji',
    portion: '2 ruti + 2 eggs',
    costInr: 35,
    calories: 360,
    proteinGrams: 18,
    tag: 'High Protein',
  },
  {
    id: 'preset_dn_ruti_chicken',
    slot: 'dinner',
    name: '2 Atta Ruti + Chicken (2pcs, Oil Drained)',
    portion: '2 ruti + 2pcs chicken',
    costInr: 50,
    calories: 420,
    proteinGrams: 26,
    tag: 'Protein Dinner',
  },
  {
    id: 'preset_ln_boiled_egg',
    slot: 'late_night',
    name: '1 Boiled Egg (Late-Night Study)',
    portion: '1 boiled egg + pinch salt',
    costInr: 8,
    calories: 75,
    proteinGrams: 6,
    tag: 'Study Fuel',
  },
  {
    id: 'preset_ln_muri_chola',
    slot: 'late_night',
    name: 'Muri + Bhaja Chola (Late-Night)',
    portion: '1 small mutho + water',
    costInr: 10,
    calories: 140,
    proteinGrams: 5,
    tag: 'Binge Guard',
  },
  {
    id: 'preset_ln_banana',
    slot: 'late_night',
    name: '1 Banana + Glass of Water',
    portion: '1 medium banana',
    costInr: 6,
    calories: 95,
    proteinGrams: 1,
    tag: 'Sweet Craving',
  },
  {
    id: 'preset_treat_biryani',
    slot: 'lunch',
    name: 'Half Plate Biryani + Plain Curd',
    portion: 'Half plate (or split across 2 meals)',
    costInr: 90,
    calories: 580,
    proteinGrams: 22,
    isTreat: true,
    tag: 'Weekly Treat',
  },
  {
    id: 'preset_treat_chicken_roll',
    slot: 'dinner',
    name: 'Heavy Chicken Curry / Roll Treat',
    portion: '1 controlled portion',
    costInr: 80,
    calories: 520,
    proteinGrams: 24,
    isTreat: true,
    tag: 'Weekly Treat',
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

export function defaultFoodControlChecklist(): FoodControlChecklist {
  return {
    proteinFirst: false,
    oilDrained: false,
    noJunkSnack: false,
    healthyLateSnack: false,
  };
}

function defaultFitnessStore(): FitnessStore {
  return {
    workouts: [],
    dailyLogs: {},
    weightHistory: [],
    waistHistory: [],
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
    phaseMode: 'exam_control',
    forearmSafeMode: true,
    dailyFoodBudgetInr: 120,
    weeklyTreatLimit: 1,
    autoSyncMealsToFinance: false,
    mealLogs: [],
    foodControlByDate: {},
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
      waistHistory: Array.isArray(parsed.waistHistory) ? parsed.waistHistory : [],
      profile: { ...def.profile, ...(parsed.profile || {}) },
      sweatEquity: { ...def.sweatEquity, ...(parsed.sweatEquity || {}) },
      totalFitnessTokensEarned: Number(parsed.totalFitnessTokensEarned || 0),
      totalBossDamageBoosted: Number(parsed.totalBossDamageBoosted || 0),
      phaseMode: parsed.phaseMode === 'transformation' ? 'transformation' : 'exam_control',
      forearmSafeMode: typeof parsed.forearmSafeMode === 'boolean' ? parsed.forearmSafeMode : true,
      dailyFoodBudgetInr:
        Number.isFinite(Number(parsed.dailyFoodBudgetInr)) && Number(parsed.dailyFoodBudgetInr) >= 10
          ? Math.round(Number(parsed.dailyFoodBudgetInr))
          : def.dailyFoodBudgetInr,
      weeklyTreatLimit: Math.max(0, Number(parsed.weeklyTreatLimit ?? 1)),
      autoSyncMealsToFinance: Boolean(parsed.autoSyncMealsToFinance),
      mealLogs: Array.isArray(parsed.mealLogs) ? parsed.mealLogs : [],
      foodControlByDate:
        parsed.foodControlByDate && typeof parsed.foodControlByDate === 'object'
          ? parsed.foodControlByDate
          : {},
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

export function computeExerciseScore(ex: {
  weightKg: number;
  reps: number;
  holdSeconds?: number;
}): number {
  if (typeof ex.holdSeconds === 'number' && ex.holdSeconds > 0 && (!ex.reps || ex.reps <= 0)) {
    return ex.holdSeconds;
  }
  if (ex.weightKg > 0) {
    // Epley 1RM estimate
    return Math.round(ex.weightKg * (1 + ex.reps / 30) * 10) / 10;
  }
  return ex.reps;
}

export function computeExercisePrMap(
  workouts: WorkoutLog[]
): Record<string, { bestWeightKg: number; bestReps: number; bestHoldSeconds?: number; bestScore: number; date: string }> {
  const prs: Record<string, { bestWeightKg: number; bestReps: number; bestHoldSeconds?: number; bestScore: number; date: string }> = {};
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
          ...(ex.holdSeconds && ex.holdSeconds > 0 ? { bestHoldSeconds: ex.holdSeconds } : {}),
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
  carbsGrams: number;
  fatGrams: number;
} {
  const rawH = Number(profile.heightCm);
  const rawW = Number(profile.weightKg);
  const rawA = Number(profile.age);
  const hCm = Number.isFinite(rawH) && rawH >= 50 ? Math.min(260, rawH) : 170;
  const hMeters = hCm / 100;
  const weight = Number.isFinite(rawW) && rawW >= 20 ? Math.min(350, rawW) : 65;
  const age = Number.isFinite(rawA) && rawA >= 10 ? Math.min(100, rawA) : 22;

  const bmi = Math.round((weight / (hMeters * hMeters)) * 10) / 10;
  const bmiCategory =
    bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Normal' : bmi < 30 ? 'Overweight' : 'Obese';

  const bmr = Math.round(
    10 * weight + 6.25 * hCm - 5 * age + (profile.sex === 'male' ? 5 : -161)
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
  const proteinCalories = proteinGrams * 4;
  const fatCalories = Math.min(
    Math.max(0, targetCalories - proteinCalories),
    Math.round(targetCalories * 0.27)
  );
  const fatGrams = Math.max(20, Math.round(fatCalories / 9));
  const carbsGrams = Math.max(0, Math.round((targetCalories - proteinCalories - fatGrams * 9) / 4));

  return { bmi, bmiCategory, bmr, tdee, targetCalories, proteinGrams, carbsGrams, fatGrams };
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

/**
 * Deterministic Forearm-Safety Check for users with limited forearm rotation.
 * Returns a safe neutral-grip alternative when a wrist-twisting movement is detected.
 */
export function getForearmRiskWarning(exerciseName: string): {
  warning: string;
  safeAlternative: string;
} | null {
  const lower = exerciseName.trim().toLowerCase();
  if (!lower || lower.includes('neutral') || lower.includes('hammer') || lower.includes('forearm plank') || lower.includes('incline')) {
    return null;
  }
  if (lower.includes('barbell curl') || lower.includes('bicep curl') || lower.includes('ez bar curl')) {
    return {
      warning: 'Supinated curls twist the forearm.',
      safeAlternative: 'Hammer Curls (Neutral Grip)',
    };
  }
  if (lower.includes('barbell row') || lower.includes('underhand row')) {
    return {
      warning: 'Straight-bar rows strain forearm rotation.',
      safeAlternative: 'Neutral-Grip Dumbbell / Band Row',
    };
  }
  if (lower.includes('push-up') || lower.includes('pushup') || lower.includes('burpee')) {
    return {
      warning: 'Flat-palm floor impact can irritate the wrist/forearm.',
      safeAlternative: 'Incline Push-Ups (Desk / Handles)',
    };
  }
  if (lower.includes('bench press') && !lower.includes('dumbbell')) {
    return {
      warning: 'Fixed barbell locks wrist angle.',
      safeAlternative: 'Neutral-Grip Dumbbell Floor / Bench Press',
    };
  }
  if (lower.includes('dip')) {
    return {
      warning: 'Straight-bar dips put heavy torque on wrists.',
      safeAlternative: 'Rope / Overhead Tricep Extension',
    };
  }
  if (lower.includes('plank') && !lower.includes('forearm')) {
    return {
      warning: 'High wrist plank loads wrist extension.',
      safeAlternative: 'Forearm Plank (sec)',
    };
  }
  return null;
}

export function computeDailyNutritionSummary(
  mealLogs: MealLogEntry[],
  dateStr: string,
  dailyBudgetInr: number
): {
  totalCostInr: number;
  totalCalories: number;
  totalProteinGrams: number;
  mealCount: number;
  remainingBudgetInr: number;
  isOverBudget: boolean;
} {
  const dayMeals = mealLogs.filter((m) => m.date === dateStr);
  const totalCostInr = dayMeals.reduce((s, m) => s + (Number(m.costInr) || 0), 0);
  const totalCalories = dayMeals.reduce((s, m) => s + (Number(m.calories) || 0), 0);
  const totalProteinGrams = dayMeals.reduce((s, m) => s + (Number(m.proteinGrams) || 0), 0);
  const remainingBudgetInr = dailyBudgetInr - totalCostInr;
  return {
    totalCostInr,
    totalCalories,
    totalProteinGrams,
    mealCount: dayMeals.length,
    remainingBudgetInr,
    isOverBudget: remainingBudgetInr < 0,
  };
}

export function countWeeklyTreats(mealLogs: MealLogEntry[], todayStr: string): number {
  const windowDates = new Set<string>();
  for (let i = 0; i < 7; i++) {
    windowDates.add(addDays(todayStr, -i));
  }
  return mealLogs.filter((m) => m.isTreat && windowDates.has(m.date)).length;
}

