import { WORKOUT_TEMPLATES, type BodyProfile, type FitnessStore, type WorkoutLog } from '../fitnessEngine.ts';
import type { HomeWorkoutStore } from '../homeWorkoutEngine.ts';
import { getTodayDateString, DEFAULT_TIMEZONE } from '../dateTime.ts';

import type { DynamicQuestRecord } from './dynamicQuestEngine.ts';
import type { CameraExerciseId } from './camera/exerciseDetectorRegistry.ts';
import type { ExerciseCalibrationProfile } from './camera/personalCalibration.ts';
import {
  DEFAULT_SYSTEM_SOUND_SETTINGS,
  type SystemSoundSettings,
} from './systemSoundEngine.ts';
import type { WeeklyDungeonRecord } from './weeklyDungeonEngine.ts';

export interface HealthAnimationPreferences {
  mode: 'full' | 'reduced' | 'off';
  cinematicVideos: boolean;
  ambientEffects: boolean;
  microInteractions: boolean;
  holographicEffects?: boolean;
  popupAnimations?: boolean;
  intensityPct?: number;
}

export const DEFAULT_HEALTH_ANIMATION_PREFERENCES: HealthAnimationPreferences = {
  mode: 'full',
  cinematicVideos: true,
  ambientEffects: true,
  microInteractions: true,
  holographicEffects: true,
  popupAnimations: true,
  intensityPct: 100,
};

export function normalizeAnimationIntensity(value: unknown): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 100;
  return Math.min(100, Math.max(0, Math.round(numeric)));
}

export type HealthEquipmentId =
  | 'bodyweight'
  | 'dumbbells'
  | 'barbell_rack'
  | 'full_gym'
  | 'resistance_bands'
  | 'pullup_bar';

export type HealthLimitationId =
  | 'none'
  | 'knees'
  | 'lower_back'
  | 'shoulders'
  | 'wrists'
  | 'elbows'
  | 'neck'
  | 'hips'
  | 'ankles_feet'
  | 'heart_breathing'
  | 'low_impact_only';

export type RunningAbility = 'beginner' | '1km' | '5km' | '10km_plus';
export type ExperienceLevel = 'beginner' | 'intermediate' | 'advanced';
export type HealthSystemGoal = 'strength' | 'endurance' | 'balanced' | 'fat_loss';
export type HealthSystemRole = 'general' | 'student';
export type UnitSystem = 'metric' | 'imperial';
export type HealthThemePresetId = 'system-blue' | 'inherit' | 'custom';

export interface HealthThemePreference {
  presetId: HealthThemePresetId;
  accentColor: string;
}

export const DEFAULT_HEALTH_ACCENT_HEX = '#6988f2';

export function validateHexColor(hex: string): string | null {
  const trimmed = hex.trim();
  const match = /^#?([0-9a-fA-F]{6})$/.exec(trimmed);
  return match ? `#${match[1].toLowerCase()}` : null;
}

export interface HealthSystemProfile {
  codename: string;
  heightCm: number | null;
  weightKg: number | null;
  age: number | null;
  bioNote?: string;
  equipment: HealthEquipmentId[];
  limitations: HealthLimitationId[];
  maxPushups: number;
  maxSquats: number;
  runningAbility: RunningAbility;
  experienceLevel: ExperienceLevel;
  goal: HealthSystemGoal;
  trainingDaysPerWeek: number;
  trainingDaysOfWeek?: DaySlug[];
  role: HealthSystemRole;
  unitSystem: UnitSystem;
  soundEffects: boolean;
  timerTicking: boolean;
  animationIntensity?: 'full' | 'reduced' | 'off';
  animationSoundEnabled?: boolean;
  soundSettings?: SystemSoundSettings;
  animationPreferences?: HealthAnimationPreferences;
  socialOptIn: boolean;
  cloudSyncConsent: boolean;
  customObjectiveTitle: string;
  themePreference?: HealthThemePreference;
  cameraWorkoutEnabled?: boolean;
  onboardingCompleted: boolean;
  onboardingCompletedAt?: string;
}

export interface CustomCameraExerciseCandidate {
  id: string;
  name: string;
  createdAt: string;
  sampleCount: number;
  mode: 'reps' | 'isometric';
  notes?: string;
  /** Optional hip-centered, torso-scaled landmark sequence [frames][landmarks][x,y,vis] */
  normalizedSequence?: number[][][];
}

export interface HealthSystemExercise {
  id: string;
  name: string;
  muscleGroup: 'chest' | 'back' | 'legs' | 'shoulders' | 'arms' | 'core' | 'cardio' | 'mobility';
  equipmentRequired: HealthEquipmentId;
  difficulty: ExperienceLevel;
  instructions: string;
  defaultSets: number;
  defaultReps: string;
  restSeconds: number;
  contraindications: HealthLimitationId[];
  isHighImpact?: boolean;
}

export interface CustomHealthRoutine {
  id: string;
  name: string;
  targetMuscles: string[];
  exercises: Array<{
    exerciseId: string;
    name: string;
    sets: number;
    reps: string;
    restSeconds: number;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface StrengthBenchmarkRecord {
  id: string;
  exerciseKey: 'pushups' | 'squats' | 'pullups' | 'run_5k_min' | 'bench_kg' | 'squat_kg' | 'deadlift_kg';
  label: string;
  value: number;
  unit: string;
  recordedAt: string;
}

export interface BossChallengeDef {
  id: string;
  name: string;
  title: string;
  rank: 'E' | 'D' | 'C' | 'B' | 'A' | 'S';
  cadence: 'daily' | 'weekly';
  requiredWorkouts: number;
  requiredQuests: number;
  requiredStreak: number;
  rewardXp: number;
  rewardCoins: number;
  description: string;
}

export interface BossCompletionRecord {
  bossId: string;
  bossName: string;
  completedAt: string;
  rewardXp: number;
  rewardCoins: number;
}

export const DAILY_XP_CAP = 260;
export const DAILY_GOLD_CAP = 150;

export type DaySlug = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';

export const HEALTH_EQUIPMENT_OPTIONS: Array<{ id: HealthEquipmentId; label: string; sub: string }> = [
  { id: 'bodyweight', label: 'Bodyweight Only', sub: 'Zero gear required' },
  { id: 'dumbbells', label: 'Dumbbells', sub: 'Home or gym pair' },
  { id: 'barbell_rack', label: 'Barbell & Rack', sub: 'Compound strength lifts' },
  { id: 'full_gym', label: 'Full Gym', sub: 'Machines, cables & free weights' },
  { id: 'resistance_bands', label: 'Resistance Bands', sub: 'Portable tension training' },
  { id: 'pullup_bar', label: 'Pull-Up Bar', sub: 'Upper back & core work' },
];

export const HEALTH_LIMITATION_OPTIONS: Array<{ id: HealthLimitationId; label: string }> = [
  { id: 'none', label: 'No known limitations' },
  { id: 'knees', label: 'Knees' },
  { id: 'lower_back', label: 'Lower back' },
  { id: 'shoulders', label: 'Shoulders' },
  { id: 'wrists', label: 'Wrists' },
  { id: 'elbows', label: 'Elbows' },
  { id: 'neck', label: 'Neck' },
  { id: 'hips', label: 'Hips' },
  { id: 'ankles_feet', label: 'Ankles and feet' },
  { id: 'heart_breathing', label: 'Heart or breathing limitations' },
  { id: 'low_impact_only', label: 'Low-impact only' },
];

export const HEALTH_GOAL_OPTIONS: Array<{ id: HealthSystemGoal; label: string; desc: string }> = [
  { id: 'strength', label: 'Strength', desc: 'Progressive resistance & compound power' },
  { id: 'endurance', label: 'Endurance', desc: 'Stamina, cardio capacity & work rate' },
  { id: 'balanced', label: 'Balanced', desc: 'All-around Hunter conditioning & mobility' },
  { id: 'fat_loss', label: 'Fat Loss', desc: 'Sustainable conditioning & daily activity' },
];

export const HEALTH_DAY_OPTIONS: Array<{ id: DaySlug; short: string; label: string }> = [
  { id: 'mon', short: 'Mon', label: 'Monday' },
  { id: 'tue', short: 'Tue', label: 'Tuesday' },
  { id: 'wed', short: 'Wed', label: 'Wednesday' },
  { id: 'thu', short: 'Thu', label: 'Thursday' },
  { id: 'fri', short: 'Fri', label: 'Friday' },
  { id: 'sat', short: 'Sat', label: 'Saturday' },
  { id: 'sun', short: 'Sun', label: 'Sunday' },
];

export interface HunterBodyStats {
  strength: number;
  agility: number;
  vitality: number;
  sense: number;
}

export interface SystemStoreItem {
  id: string;
  name: string;
  rank: 'E' | 'D' | 'C' | 'B' | 'A' | 'S';
  category: 'equipment' | 'upgrade' | 'collectible' | 'badge';
  costCoins: number;
  description: string;
  equippable: boolean;
  bonusLabel: string;
  passiveEffect: {
    xpBonusPerQuest?: number;
    xpMultiplierPct?: number;
    goldMultiplierPct?: number;
    freeMissedDaysPerWeek?: number;
    statCeilingBonus?: Partial<Record<keyof HunterBodyStats, number>>;
  };
}

export interface HealthSystemAchievementDef {
  id: string;
  title: string;
  description: string;
  category: 'training' | 'consistency' | 'boss' | 'store' | 'focus' | 'benchmark';
}

export interface StorePurchaseRecord {
  id: string;
  itemId: string;
  itemName: string;
  costCoins: number;
  purchasedAt: string;
}

export interface WorkoutFeedbackEntry {
  id: string;
  workoutId?: string;
  date: string;
  rpe?: number; // 1-10 subjective
  energyLevel?: number; // 1-5 subjective
  soreness?: number; // 1-5 subjective
  perceivedRecovery?: 'low' | 'moderate' | 'good';
  effortRating?: 'too_easy' | 'appropriate' | 'too_difficult';
  recordedAt: string;
}

export interface HealthSystemState {
  schemaVersion: 2;
  profile: HealthSystemProfile;
  customRoutines: CustomHealthRoutine[];
  benchmarks: StrengthBenchmarkRecord[];
  workoutFeedback: WorkoutFeedbackEntry[];
  claimedDailyQuestsByDate: Record<string, string[]>;
  customObjectiveDoneByDate: Record<string, boolean>;
  defeatedBossIds: string[];
  bossHistory: BossCompletionRecord[];
  ownedItemIds: string[];
  equippedItemIds: string[];
  purchaseHistory: StorePurchaseRecord[];
  systemCoinsSpent: number;
  hunterStats?: HunterBodyStats;
  dailyXpEarnedByDate?: Record<string, number>;
  dailyGoldEarnedByDate?: Record<string, number>;
  loggedRoutineIdsByDate?: Record<string, string[]>;
  unlockedAchievementIds?: string[];
  awakeningCompleted?: boolean;
  awakeningCompletedAt?: string;
  persistedMilestoneDates?: Record<string, string | null>;
  weeklyDungeonsByWeek?: Record<string, WeeklyDungeonRecord>;
  dynamicQuestsByDate?: Record<string, DynamicQuestRecord[]>;
  selectedEvolutionId?: string;
  unlockedEvolutionIds?: string[];
  selectedEnvironmentId?: string;
  unlockedEnvironmentIds?: string[];
  featuredAchievementIds?: string[];
  customCameraExercises?: CustomCameraExerciseCandidate[];
  cameraCalibrations?: Partial<Record<CameraExerciseId, ExerciseCalibrationProfile>>;
  lastSyncedAt?: string;
  lastBackupExportAt?: string;
}

export const HEALTH_SYSTEM_EXERCISES: HealthSystemExercise[] = [
  {
    id: 'ex_pushup',
    name: 'Standard Push-Up',
    muscleGroup: 'chest',
    equipmentRequired: 'bodyweight',
    difficulty: 'beginner',
    instructions: 'Keep core braced, lower chest toward floor with elbows at 45°, press back up.',
    defaultSets: 3,
    defaultReps: '10-15',
    restSeconds: 60,
    contraindications: ['wrists', 'shoulders', 'elbows'],
  },
  {
    id: 'ex_incline_pushup',
    name: 'Incline Wall / Desk Push-Up',
    muscleGroup: 'chest',
    equipmentRequired: 'bodyweight',
    difficulty: 'beginner',
    instructions: 'Hands on elevated surface, lower with control to reduce wrist & shoulder load.',
    defaultSets: 3,
    defaultReps: '12-15',
    restSeconds: 45,
    contraindications: [],
  },
  {
    id: 'ex_db_floor_press',
    name: 'Dumbbell Floor Press',
    muscleGroup: 'chest',
    equipmentRequired: 'dumbbells',
    difficulty: 'intermediate',
    instructions: 'Lie on floor, lower dumbbells until triceps touch floor gently, press evenly.',
    defaultSets: 4,
    defaultReps: '8-12',
    restSeconds: 75,
    contraindications: ['shoulders', 'wrists'],
  },
  {
    id: 'ex_pullup',
    name: 'Pull-Up / Chin-Up',
    muscleGroup: 'back',
    equipmentRequired: 'pullup_bar',
    difficulty: 'intermediate',
    instructions: 'Hang with active shoulders, pull chest toward bar, lower with full control.',
    defaultSets: 3,
    defaultReps: '5-10',
    restSeconds: 90,
    contraindications: ['shoulders', 'elbows'],
  },
  {
    id: 'ex_band_row',
    name: 'Resistance Band Seated Row',
    muscleGroup: 'back',
    equipmentRequired: 'resistance_bands',
    difficulty: 'beginner',
    instructions: 'Anchor band securely, squeeze shoulder blades together as you row to ribs.',
    defaultSets: 3,
    defaultReps: '12-15',
    restSeconds: 60,
    contraindications: [],
  },
  {
    id: 'ex_db_row',
    name: 'Single-Arm Dumbbell Row',
    muscleGroup: 'back',
    equipmentRequired: 'dumbbells',
    difficulty: 'beginner',
    instructions: 'Brace one hand on bench, keep spine neutral, pull dumbbell toward hip.',
    defaultSets: 3,
    defaultReps: '10-12',
    restSeconds: 60,
    contraindications: ['lower_back'],
  },
  {
    id: 'ex_bodyweight_squat',
    name: 'Bodyweight Squat',
    muscleGroup: 'legs',
    equipmentRequired: 'bodyweight',
    difficulty: 'beginner',
    instructions: 'Sit hips back and down with chest tall, knees tracking over toes.',
    defaultSets: 3,
    defaultReps: '12-20',
    restSeconds: 60,
    contraindications: ['knees', 'hips'],
  },
  {
    id: 'ex_glute_bridge',
    name: 'Glute Bridge',
    muscleGroup: 'legs',
    equipmentRequired: 'bodyweight',
    difficulty: 'beginner',
    instructions: 'Lie supine with knees bent, drive through heels to lift hips without arching lower back.',
    defaultSets: 3,
    defaultReps: '15',
    restSeconds: 45,
    contraindications: [],
  },
  {
    id: 'ex_barbell_squat',
    name: 'Barbell Back Squat',
    muscleGroup: 'legs',
    equipmentRequired: 'barbell_rack',
    difficulty: 'advanced',
    instructions: 'Brace torso inside rack, descend to parallel with controlled tempo, drive up.',
    defaultSets: 4,
    defaultReps: '5-8',
    restSeconds: 120,
    contraindications: ['knees', 'lower_back', 'hips'],
  },
  {
    id: 'ex_pike_press',
    name: 'Dumbbell Overhead Press',
    muscleGroup: 'shoulders',
    equipmentRequired: 'dumbbells',
    difficulty: 'intermediate',
    instructions: 'Press dumbbells overhead with ribs stacked over pelvis, avoid lower-back arch.',
    defaultSets: 3,
    defaultReps: '8-12',
    restSeconds: 75,
    contraindications: ['shoulders', 'neck', 'lower_back'],
  },
  {
    id: 'ex_band_pullapart',
    name: 'Band Pull-Apart',
    muscleGroup: 'shoulders',
    equipmentRequired: 'resistance_bands',
    difficulty: 'beginner',
    instructions: 'Hold band at shoulder height and pull apart smoothly to strengthen rear delts.',
    defaultSets: 3,
    defaultReps: '15-20',
    restSeconds: 45,
    contraindications: [],
  },
  {
    id: 'ex_db_curl',
    name: 'Hammer Dumbbell Curl',
    muscleGroup: 'arms',
    equipmentRequired: 'dumbbells',
    difficulty: 'beginner',
    instructions: 'Neutral grip curls with elbows pinned at sides, controlled lowering.',
    defaultSets: 3,
    defaultReps: '10-12',
    restSeconds: 45,
    contraindications: ['elbows', 'wrists'],
  },
  {
    id: 'ex_dead_bug',
    name: 'Dead Bug Core Brace',
    muscleGroup: 'core',
    equipmentRequired: 'bodyweight',
    difficulty: 'beginner',
    instructions: 'Press lower back flat to floor, extend opposite arm and leg slowly.',
    defaultSets: 3,
    defaultReps: '10/side',
    restSeconds: 45,
    contraindications: [],
  },
  {
    id: 'ex_plank',
    name: 'Forearm Plank',
    muscleGroup: 'core',
    equipmentRequired: 'bodyweight',
    difficulty: 'beginner',
    instructions: 'Elbows under shoulders, glutes and abs engaged, neutral neck.',
    defaultSets: 3,
    defaultReps: '30-45s',
    restSeconds: 45,
    contraindications: ['shoulders', 'lower_back'],
  },
  {
    id: 'ex_jumping_jacks',
    name: 'Jumping Jacks',
    muscleGroup: 'cardio',
    equipmentRequired: 'bodyweight',
    difficulty: 'beginner',
    instructions: 'Light rhythmic jumps landing softly on balls of feet.',
    defaultSets: 3,
    defaultReps: '40s',
    restSeconds: 30,
    contraindications: ['knees', 'ankles_feet', 'heart_breathing'],
    isHighImpact: true,
  },
  {
    id: 'ex_step_march',
    name: 'Low-Impact Brisk March',
    muscleGroup: 'cardio',
    equipmentRequired: 'bodyweight',
    difficulty: 'beginner',
    instructions: 'Steady controlled marching in place with arm swing to elevate heart rate safely.',
    defaultSets: 3,
    defaultReps: '60s',
    restSeconds: 30,
    contraindications: [],
  },
  {
    id: 'ex_cat_cow_mobility',
    name: 'Thoracic & Hip Mobility Flow',
    muscleGroup: 'mobility',
    equipmentRequired: 'bodyweight',
    difficulty: 'beginner',
    instructions: 'Gentle spine flexion/extension and hip circles to relieve desk stiffness.',
    defaultSets: 2,
    defaultReps: '8-10',
    restSeconds: 30,
    contraindications: [],
  },
  {
    id: 'ex_gym_cable_pulldown',
    name: 'Lat Pulldown Machine',
    muscleGroup: 'back',
    equipmentRequired: 'full_gym',
    difficulty: 'beginner',
    instructions: 'Pull bar to upper chest with depressed shoulders and controlled eccentric.',
    defaultSets: 3,
    defaultReps: '10-12',
    restSeconds: 75,
    contraindications: ['shoulders'],
  },
];

export const HEALTH_SYSTEM_BOSSES: BossChallengeDef[] = [
  {
    id: 'boss_trial_goblin',
    name: 'Trial Goblin',
    title: 'Rank E Gatekeeper',
    rank: 'E',
    cadence: 'daily',
    requiredWorkouts: 1,
    requiredQuests: 1,
    requiredStreak: 1,
    rewardXp: 60,
    rewardCoins: 20,
    description: 'Even the weakest hunter has to start somewhere. Requires Level 3+ & Strength 12+ (or 1+ workout & quest).',
  },
  {
    id: 'boss_stone_golem',
    name: 'Stone Golem',
    title: 'Rank D Gatekeeper',
    rank: 'D',
    cadence: 'weekly',
    requiredWorkouts: 3,
    requiredQuests: 3,
    requiredStreak: 2,
    rewardXp: 120,
    rewardCoins: 40,
    description: 'Brute force meets brute force. Defeat Trial Goblin first.',
  },
  {
    id: 'boss_igris',
    name: 'Igris, the Blood-Red Knight',
    title: 'Rank C Gatekeeper',
    rank: 'C',
    cadence: 'weekly',
    requiredWorkouts: 5,
    requiredQuests: 5,
    requiredStreak: 3,
    rewardXp: 220,
    rewardCoins: 75,
    description: 'Loyalty is earned, not given. Defeat Stone Golem first.',
  },
  {
    id: 'boss_ice_elf',
    name: 'Ice Elf Lord',
    title: 'Rank B Gatekeeper',
    rank: 'B',
    cadence: 'weekly',
    requiredWorkouts: 8,
    requiredQuests: 7,
    requiredStreak: 5,
    rewardXp: 320,
    rewardCoins: 110,
    description: 'Cold, precise, merciless. Defeat Igris first.',
  },
  {
    id: 'boss_beru',
    name: 'Beru, the Ant King',
    title: 'Rank A Gatekeeper',
    rank: 'A',
    cadence: 'weekly',
    requiredWorkouts: 12,
    requiredQuests: 10,
    requiredStreak: 7,
    rewardXp: 450,
    rewardCoins: 160,
    description: 'Your Highness... I live to serve. Defeat Ice Elf Lord first.',
  },
  {
    id: 'boss_architect',
    name: 'The Architect',
    title: 'Rank S Gatekeeper',
    rank: 'S',
    cadence: 'weekly',
    requiredWorkouts: 20,
    requiredQuests: 15,
    requiredStreak: 14,
    rewardXp: 700,
    rewardCoins: 250,
    description: 'The Monarch before the Monarch. Defeat Beru first.',
  },
];

export const HEALTH_SYSTEM_STORE_ITEMS: SystemStoreItem[] = [
  {
    id: 'item_hunters_dagger',
    name: "Hunter's Dagger",
    rank: 'E',
    category: 'equipment',
    costCoins: 50,
    description: '+2 XP per quest item while equipped.',
    equippable: true,
    bonusLabel: '+2 XP / quest item',
    passiveEffect: { xpBonusPerQuest: 2 },
  },
  {
    id: 'item_leather_armor',
    name: 'Leather Armor',
    rank: 'E',
    category: 'equipment',
    costCoins: 60,
    description: '+10% gold from quests while equipped.',
    equippable: true,
    bonusLabel: '+10% quest gold',
    passiveEffect: { goldMultiplierPct: 10 },
  },
  {
    id: 'item_mana_orb',
    name: 'Mana Orb',
    rank: 'D',
    category: 'upgrade',
    costCoins: 120,
    description: '+5 max Sense ceiling (still earned via training).',
    equippable: true,
    bonusLabel: '+5 Max Sense Ceiling',
    passiveEffect: { statCeilingBonus: { sense: 5 } },
  },
  {
    id: 'item_shadow_blade',
    name: 'Shadow Blade',
    rank: 'C',
    category: 'equipment',
    costCoins: 300,
    description: '+10% XP from all activity while equipped.',
    equippable: true,
    bonusLabel: '+10% All XP',
    passiveEffect: { xpMultiplierPct: 10 },
  },
  {
    id: 'item_iron_will_band',
    name: 'Iron Will Band',
    rank: 'C',
    category: 'upgrade',
    costCoins: 350,
    description: '+6 max Strength ceiling (still earned via training).',
    equippable: true,
    bonusLabel: '+6 Max Strength Ceiling',
    passiveEffect: { statCeilingBonus: { strength: 6 } },
  },
  {
    id: 'item_knights_plate',
    name: "Knight's Plate",
    rank: 'B',
    category: 'equipment',
    costCoins: 500,
    description: '+20% gold from quests while equipped.',
    equippable: true,
    bonusLabel: '+20% quest gold',
    passiveEffect: { goldMultiplierPct: 20 },
  },
  {
    id: 'item_swiftstep_boots',
    name: 'Swiftstep Boots',
    rank: 'B',
    category: 'upgrade',
    costCoins: 700,
    description: '+6 max Agility ceiling (still earned via training).',
    equippable: true,
    bonusLabel: '+6 Max Agility Ceiling',
    passiveEffect: { statCeilingBonus: { agility: 6 } },
  },
  {
    id: 'item_monarchs_cloak',
    name: "Monarch's Cloak",
    rank: 'A',
    category: 'upgrade',
    costCoins: 1200,
    description: '1 free missed day per week without streak penalty.',
    equippable: true,
    bonusLabel: '1 Free Missed Day / Week',
    passiveEffect: { freeMissedDaysPerWeek: 1 },
  },
  {
    id: 'item_demon_kings_greatsword',
    name: "Demon King's Greatsword",
    rank: 'S',
    category: 'equipment',
    costCoins: 2000,
    description: '+25% XP from all activity while equipped.',
    equippable: true,
    bonusLabel: '+25% All XP',
    passiveEffect: { xpMultiplierPct: 25 },
  },
  {
    id: 'item_shadow_monarch_crown',
    name: 'Shadow Monarch Crown',
    rank: 'S',
    category: 'collectible',
    costCoins: 2500,
    description: '+10 max ceiling across all stats (still earned via training).',
    equippable: true,
    bonusLabel: '+10 Max All Stats',
    passiveEffect: { statCeilingBonus: { strength: 10, agility: 10, vitality: 10, sense: 10 } },
  },
];

export const HEALTH_SYSTEM_ACHIEVEMENTS: HealthSystemAchievementDef[] = [
  { id: 'ach_awakened', title: 'Awakened', description: 'Complete System Initialization', category: 'training' },
  { id: 'ach_first_blood', title: 'First Blood', description: 'Log your first workout session', category: 'training' },
  { id: 'ach_benchmarked', title: 'Benchmarked', description: 'Record a compound lift benchmark', category: 'benchmark' },
  { id: 'ach_architect', title: 'Architect', description: 'Create and save a custom routine', category: 'training' },
  { id: 'ach_quest_1', title: 'Daily Initiate', description: 'Claim your first daily health quest', category: 'consistency' },
  { id: 'ach_quest_5', title: 'Quest Hunter', description: 'Claim 5 daily health quests', category: 'consistency' },
  { id: 'ach_quest_15', title: 'System Devotee', description: 'Claim 15 daily health quests', category: 'consistency' },
  { id: 'ach_streak_3', title: '3-Day Spark', description: 'Reach a 3-day consistency streak', category: 'consistency' },
  { id: 'ach_streak_7', title: 'Week Warrior', description: 'Reach a 7-day consistency streak', category: 'consistency' },
  { id: 'ach_streak_14', title: 'Fortnight Iron', description: 'Reach a 14-day consistency streak', category: 'consistency' },
  { id: 'ach_streak_30', title: 'Unbroken Month', description: 'Reach a 30-day consistency streak', category: 'consistency' },
  { id: 'ach_workout_5', title: 'Iron Habit', description: 'Log 5 workouts', category: 'training' },
  { id: 'ach_workout_15', title: 'Dungeon Grinder', description: 'Log 15 workouts', category: 'training' },
  { id: 'ach_workout_30', title: 'Monarch Vessel', description: 'Log 30 workouts', category: 'training' },
  { id: 'ach_boss_1', title: 'Gate Closer', description: 'Defeat Trial Goblin', category: 'boss' },
  { id: 'ach_boss_3', title: 'Knight Slayer', description: 'Defeat 3 Gatekeeper Bosses', category: 'boss' },
  { id: 'ach_boss_6', title: 'System Sovereign', description: 'Defeat all 6 Gatekeeper Bosses', category: 'boss' },
  { id: 'ach_store_1', title: 'Equipped', description: 'Purchase your first System Store item', category: 'store' },
  { id: 'ach_store_3', title: 'Armory Collector', description: 'Own 3 System Store items', category: 'store' },
  { id: 'ach_focus_1', title: 'Deep Sense', description: 'Complete a Focus Session', category: 'focus' },
  { id: 'ach_weight_1', title: 'Tracked Vessel', description: 'Log a body weight check-in', category: 'benchmark' },
  { id: 'ach_student_1', title: 'Scholar Hunter', description: 'Enable Student schedule mode', category: 'consistency' },
  { id: 'ach_pr_1', title: 'Limit Breaker', description: 'Set a new personal record', category: 'benchmark' },
];

export const TARGET_MUSCLE_GROUPS = [
  { id: 'chest', label: 'Chest', engineGroup: 'chest' as const },
  { id: 'back', label: 'Back (Wings)', engineGroup: 'back' as const },
  { id: 'shoulders', label: 'Shoulders', engineGroup: 'shoulders' as const },
  { id: 'traps', label: 'Traps', engineGroup: 'back' as const },
  { id: 'arms', label: 'Arms', engineGroup: 'arms' as const },
  { id: 'abs', label: 'Abs', engineGroup: 'core' as const },
  { id: 'quads', label: 'Quads', engineGroup: 'legs' as const },
  { id: 'hamstrings', label: 'Hamstrings', engineGroup: 'legs' as const },
  { id: 'calves', label: 'Calves', engineGroup: 'legs' as const },
  { id: 'glutes', label: 'Glutes', engineGroup: 'legs' as const },
] as const;

export const CUSTOM_SESSION_ACTIVITIES = [
  { id: 'pushups', label: 'Push-ups', xpPerSet: 20, goldPerSet: 7, stat: 'strength' as const },
  { id: 'situps', label: 'Sit-ups', xpPerSet: 18, goldPerSet: 6, stat: 'vitality' as const },
  { id: 'squats', label: 'Squats', xpPerSet: 20, goldPerSet: 7, stat: 'strength' as const },
  { id: 'pullups', label: 'Pull-ups', xpPerSet: 25, goldPerSet: 8, stat: 'strength' as const },
  { id: 'running', label: 'Running (km)', xpPerSet: 30, goldPerSet: 10, stat: 'agility' as const },
  { id: 'bench', label: 'Bench Press', xpPerSet: 25, goldPerSet: 8, stat: 'strength' as const },
  { id: 'deadlift', label: 'Deadlift', xpPerSet: 28, goldPerSet: 9, stat: 'strength' as const },
  { id: 'reading', label: 'Reading (pages)', xpPerSet: 15, goldPerSet: 5, stat: 'sense' as const },
  { id: 'study', label: 'Study Session (min)', xpPerSet: 20, goldPerSet: 6, stat: 'sense' as const },
  { id: 'custom_strength', label: 'Custom Strength Session', xpPerSet: 30, goldPerSet: 10, stat: 'strength' as const },
  { id: 'custom_cardio', label: 'Custom Cardio Session', xpPerSet: 30, goldPerSet: 10, stat: 'agility' as const },
] as const;

export function defaultHealthSystemProfile(fitnessProfile?: Partial<BodyProfile>): HealthSystemProfile {
  const mappedGoal: HealthSystemGoal =
    fitnessProfile?.goal === 'bulk'
      ? 'strength'
      : fitnessProfile?.goal === 'cut'
      ? 'fat_loss'
      : 'balanced';

  return {
    codename: 'Hunter',
    heightCm: fitnessProfile?.heightCm ?? null,
    weightKg: fitnessProfile?.weightKg ?? null,
    age: fitnessProfile?.age ?? null,
    bioNote: '',
    equipment: ['bodyweight'],
    limitations: ['none'],
    maxPushups: 10,
    maxSquats: 15,
    runningAbility: '1km',
    experienceLevel: 'beginner',
    goal: mappedGoal,
    trainingDaysPerWeek: 4,
    trainingDaysOfWeek: ['mon', 'tue', 'thu', 'fri'],
    role: 'general',
    unitSystem: 'metric',
    soundEffects: true,
    timerTicking: false,
    animationIntensity: 'full',
    animationSoundEnabled: false,
    soundSettings: { ...DEFAULT_SYSTEM_SOUND_SETTINGS },
    animationPreferences: { ...DEFAULT_HEALTH_ANIMATION_PREFERENCES },
    socialOptIn: false,
    cloudSyncConsent: false,
    customObjectiveTitle: '15-min post-study walk or stretch',
    themePreference: {
      presetId: 'system-blue',
      accentColor: DEFAULT_HEALTH_ACCENT_HEX,
    },
    cameraWorkoutEnabled: true,
    onboardingCompleted: false,
  };
}

export function defaultHealthSystemState(fitnessProfile?: Partial<BodyProfile>): HealthSystemState {
  return {
    schemaVersion: 2,
    profile: defaultHealthSystemProfile(fitnessProfile),
    customRoutines: [],
    benchmarks: [],
    workoutFeedback: [],
    claimedDailyQuestsByDate: {},
    customObjectiveDoneByDate: {},
    defeatedBossIds: [],
    bossHistory: [],
    ownedItemIds: [],
    equippedItemIds: [],
    purchaseHistory: [],
    systemCoinsSpent: 0,
    hunterStats: { strength: 13, agility: 12, vitality: 14, sense: 10 },
    dailyXpEarnedByDate: {},
    dailyGoldEarnedByDate: {},
    loggedRoutineIdsByDate: {},
    unlockedAchievementIds: [],
    awakeningCompleted: false,
    persistedMilestoneDates: {},
    weeklyDungeonsByWeek: {},
    dynamicQuestsByDate: {},
    selectedEvolutionId: 'evo_initiate',
    unlockedEvolutionIds: [],
    selectedEnvironmentId: 'env_awakening',
    unlockedEnvironmentIds: [],
    featuredAchievementIds: [],
    customCameraExercises: [],
    cameraCalibrations: {},
  };
}

function storageKey(uid?: string | null): string {
  return `ff_health_system_v2_${uid || 'usr_guest'}`;
}

export function loadHealthSystemState(
  uid?: string | null,
  fitnessProfile?: Partial<BodyProfile>
): HealthSystemState {
  const fallback = defaultHealthSystemState(fitnessProfile);
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(storageKey(uid));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<HealthSystemState>;
    return migrateHealthSystemState(parsed, fitnessProfile);
  } catch {
    return fallback;
  }
}

export function migrateHealthSystemState(
  parsed: Partial<HealthSystemState> | null | undefined,
  fitnessProfile?: Partial<BodyProfile>
): HealthSystemState {
  const base = defaultHealthSystemState(fitnessProfile);
  if (!parsed || typeof parsed !== 'object') return base;
  return {
    ...base,
    ...parsed,
    schemaVersion: 2,
    profile: {
      ...base.profile,
      ...(parsed.profile || {}),
      cameraWorkoutEnabled: parsed.profile?.cameraWorkoutEnabled !== false,
      equipment:
        Array.isArray(parsed.profile?.equipment) && parsed.profile.equipment.length > 0
          ? parsed.profile.equipment
          : base.profile.equipment,
      limitations:
        Array.isArray(parsed.profile?.limitations) && parsed.profile.limitations.length > 0
          ? parsed.profile.limitations
          : base.profile.limitations,
    },
    customRoutines: Array.isArray(parsed.customRoutines) ? parsed.customRoutines : [],
    benchmarks: Array.isArray(parsed.benchmarks) ? parsed.benchmarks : [],
    workoutFeedback: Array.isArray(parsed.workoutFeedback) ? parsed.workoutFeedback : [],
    claimedDailyQuestsByDate:
      parsed.claimedDailyQuestsByDate && typeof parsed.claimedDailyQuestsByDate === 'object'
        ? parsed.claimedDailyQuestsByDate
        : {},
    customObjectiveDoneByDate:
      parsed.customObjectiveDoneByDate && typeof parsed.customObjectiveDoneByDate === 'object'
        ? parsed.customObjectiveDoneByDate
        : {},
    defeatedBossIds: Array.isArray(parsed.defeatedBossIds) ? parsed.defeatedBossIds : [],
    bossHistory: Array.isArray(parsed.bossHistory) ? parsed.bossHistory : [],
    customCameraExercises: Array.isArray(parsed.customCameraExercises)
      ? parsed.customCameraExercises
      : [],
    cameraCalibrations:
      parsed.cameraCalibrations && typeof parsed.cameraCalibrations === 'object'
        ? parsed.cameraCalibrations
        : {},
    ownedItemIds: Array.isArray(parsed.ownedItemIds) ? parsed.ownedItemIds : [],
    equippedItemIds: Array.isArray(parsed.equippedItemIds) ? parsed.equippedItemIds : [],
    purchaseHistory: Array.isArray(parsed.purchaseHistory) ? parsed.purchaseHistory : [],
    systemCoinsSpent: typeof parsed.systemCoinsSpent === 'number' ? Math.max(0, parsed.systemCoinsSpent) : 0,
    awakeningCompleted: Boolean(parsed.awakeningCompleted),
    awakeningCompletedAt: typeof parsed.awakeningCompletedAt === 'string' ? parsed.awakeningCompletedAt : undefined,
    persistedMilestoneDates:
      parsed.persistedMilestoneDates && typeof parsed.persistedMilestoneDates === 'object'
        ? parsed.persistedMilestoneDates
        : {},
    weeklyDungeonsByWeek:
      parsed.weeklyDungeonsByWeek && typeof parsed.weeklyDungeonsByWeek === 'object'
        ? parsed.weeklyDungeonsByWeek
        : {},
    dynamicQuestsByDate:
      parsed.dynamicQuestsByDate && typeof parsed.dynamicQuestsByDate === 'object'
        ? parsed.dynamicQuestsByDate
        : {},
    selectedEvolutionId:
      typeof parsed.selectedEvolutionId === 'string' ? parsed.selectedEvolutionId : 'evo_initiate',
    unlockedEvolutionIds: Array.isArray(parsed.unlockedEvolutionIds) ? parsed.unlockedEvolutionIds : [],
    selectedEnvironmentId:
      typeof parsed.selectedEnvironmentId === 'string' ? parsed.selectedEnvironmentId : 'env_awakening',
    unlockedEnvironmentIds: Array.isArray(parsed.unlockedEnvironmentIds)
      ? parsed.unlockedEnvironmentIds
      : [],
    featuredAchievementIds: Array.isArray(parsed.featuredAchievementIds)
      ? parsed.featuredAchievementIds.slice(0, 3)
      : [],
    lastBackupExportAt:
      typeof parsed.lastBackupExportAt === 'string' ? parsed.lastBackupExportAt : undefined,
  };
}

export function saveHealthSystemState(uid: string | null | undefined, state: HealthSystemState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(uid), JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function filterSafeExercises(
  exercises: HealthSystemExercise[],
  equipment: HealthEquipmentId[],
  limitations: HealthLimitationId[]
): HealthSystemExercise[] {
  const activeEquip = new Set<HealthEquipmentId>(equipment.length > 0 ? equipment : ['bodyweight']);
  activeEquip.add('bodyweight');
  const activeLimits = new Set<HealthLimitationId>(limitations.filter((l) => l !== 'none'));
  const hasFullGym = activeEquip.has('full_gym');
  const requireLowImpact =
    activeLimits.has('low_impact_only') ||
    activeLimits.has('knees') ||
    activeLimits.has('ankles_feet') ||
    activeLimits.has('heart_breathing');

  return exercises.filter((ex) => {
    const equipOk = hasFullGym || activeEquip.has(ex.equipmentRequired);
    if (!equipOk) return false;
    if (requireLowImpact && ex.isHighImpact) return false;
    for (const contra of ex.contraindications) {
      if (activeLimits.has(contra)) return false;
    }
    return true;
  });
}

export interface GeneratedTrainingPlan {
  splitTitle: string;
  targetMuscles: string[];
  estimatedMinutes: number;
  exercises: HealthSystemExercise[];
  safetyNotice: string;
}

export function generateTrainingSplit(
  profile: HealthSystemProfile,
  recentWorkouts: WorkoutLog[],
  targetMuscleFilter?: HealthSystemExercise['muscleGroup'] | 'auto',
  variationSeed: number = 0
): GeneratedTrainingPlan {
  const safePool = filterSafeExercises(
    HEALTH_SYSTEM_EXERCISES,
    profile.equipment,
    profile.limitations
  );
  const pool = safePool.length > 0 ? safePool : HEALTH_SYSTEM_EXERCISES.filter((e) => e.contraindications.length === 0);

  const recentCats = new Set(recentWorkouts.slice(0, 2).map((w) => w.category));
  let desiredMuscles: Array<HealthSystemExercise['muscleGroup']>;

  if (targetMuscleFilter && targetMuscleFilter !== 'auto') {
    desiredMuscles = [targetMuscleFilter, 'core', 'mobility'];
  } else if (profile.goal === 'endurance' || profile.goal === 'fat_loss') {
    desiredMuscles = ['cardio', 'legs', 'core', 'mobility'];
  } else if (recentCats.has('push')) {
    desiredMuscles = ['back', 'legs', 'core', 'mobility'];
  } else {
    desiredMuscles = ['chest', 'back', 'legs', 'core'];
  }

  const picked: HealthSystemExercise[] = [];
  for (const muscle of desiredMuscles) {
    const matching = pool.filter((e) => e.muscleGroup === muscle);
    if (matching.length > 0) {
      const idx = variationSeed % matching.length;
      picked.push(matching[idx]);
    }
  }

  const maxCount = profile.role === 'student' ? 4 : 5;
  for (const ex of pool) {
    if (picked.length >= maxCount) break;
    if (!picked.some((p) => p.id === ex.id)) {
      picked.push(ex);
    }
  }

  const estimatedMinutes = Math.max(
    15,
    picked.reduce((sum, ex) => sum + ex.defaultSets * (ex.restSeconds >= 75 ? 3 : 2), 0)
  );

  const splitTitle =
    targetMuscleFilter && targetMuscleFilter !== 'auto'
      ? `Targeted ${targetMuscleFilter.toUpperCase()} Conditioning`
      : profile.role === 'student'
      ? 'Student Focus-Friendly Home Split'
      : profile.goal === 'strength'
      ? 'Strength Foundation Split'
      : profile.goal === 'endurance'
      ? 'Endurance & Stamina Circuit'
      : profile.goal === 'fat_loss'
      ? 'Metabolic Conditioning Split'
      : 'Balanced Hunter Split';

  const hasLimits = profile.limitations.some((l) => l !== 'none');
  const safetyNotice = hasLimits
    ? 'Filtered for your declared physical limitations. Stop immediately if you feel pain; this planner is informational and not medical advice.'
    : 'Generated from your equipment, experience, and recent workout recovery.';

  return {
    splitTitle,
    targetMuscles: Array.from(new Set(picked.map((p) => p.muscleGroup))),
    estimatedMinutes,
    exercises: picked,
    safetyNotice,
  };
}

export interface DailyHealthQuestItem {
  id: string;
  title: string;
  requirementLabel: string;
  progress: number;
  target: number;
  completed: boolean;
  claimed: boolean;
  rewardXp: number;
  rewardCoins: number;
}

export function evaluateDailyHealthQuests(params: {
  fitnessStore: FitnessStore;
  homeWorkoutStore: HomeWorkoutStore;
  systemState: HealthSystemState;
  todayStr?: string;
  mobilityTodayCount?: number;
  recoveryPlannedToday?: boolean;
  todayFocusMinutes?: number;
}): DailyHealthQuestItem[] {
  const todayStr = params.todayStr || getTodayDateString(DEFAULT_TIMEZONE);
  const dailyLog = params.fitnessStore.dailyLogs[todayStr];
  const claimedSet = new Set(params.systemState.claimedDailyQuestsByDate[todayStr] || []);

  const workoutsToday =
    params.fitnessStore.workouts.filter((w) => w.date === todayStr).length +
    params.homeWorkoutStore.sessions.filter((s) => s.dateKey === todayStr).length;
  const waterMl = dailyLog?.waterMl || 0;
  const waterTarget = params.fitnessStore.profile.waterTargetMl || 3000;
  const steps = dailyLog?.steps || 0;
  const stepsTarget = params.fitnessStore.profile.stepsTarget || 8000;
  const sleepHours = dailyLog?.sleepHours || 0;
  const mobilityToday = params.mobilityTodayCount || 0;
  const recoveryDone = sleepHours >= 7 || Boolean(params.recoveryPlannedToday);
  const customDone = Boolean(params.systemState.customObjectiveDoneByDate[todayStr]);
  const isStudentMode = params.systemState.profile.role === 'student';
  const focusMinsToday = Math.max(0, Math.round(params.todayFocusMinutes ?? 0));

  return [
    {
      id: 'hq_workout',
      title: 'Complete a Workout',
      requirementLabel: `${Math.min(1, workoutsToday)}/1 session logged today`,
      progress: Math.min(1, workoutsToday),
      target: 1,
      completed: workoutsToday >= 1,
      claimed: claimedSet.has('hq_workout'),
      rewardXp: 35,
      rewardCoins: 8,
    },
    {
      id: 'hq_hydration',
      title: 'Meet Hydration Target',
      requirementLabel: `${waterMl}/${waterTarget} ml`,
      progress: waterMl,
      target: waterTarget,
      completed: waterMl >= waterTarget,
      claimed: claimedSet.has('hq_hydration'),
      rewardXp: 20,
      rewardCoins: 5,
    },
    {
      id: 'hq_steps',
      title:
        isStudentMode
          ? 'Study Session 30 min'
          : params.systemState.profile.limitations.some((l) => l === 'knees' || l === 'ankles_feet' || l === 'low_impact_only')
          ? 'Brisk Walk 2 km (Low-Impact Swap)'
          : 'Complete Walking Goal',
      requirementLabel:
        isStudentMode
          ? `${focusMinsToday}/30 min focus logged today`
          : `${steps}/${stepsTarget} steps`,
      progress: isStudentMode ? Math.min(30, focusMinsToday) : steps,
      target: isStudentMode ? 30 : stepsTarget,
      completed: isStudentMode ? focusMinsToday >= 30 : steps >= stepsTarget,
      claimed: claimedSet.has('hq_steps'),
      rewardXp: 45,
      rewardCoins: 12,
    },
    {
      id: 'hq_mobility',
      title: 'Complete Mobility Session',
      requirementLabel: `${Math.min(1, mobilityToday)}/1 mobility flow`,
      progress: Math.min(1, mobilityToday),
      target: 1,
      completed: mobilityToday >= 1,
      claimed: claimedSet.has('hq_mobility'),
      rewardXp: 20,
      rewardCoins: 5,
    },
    {
      id: 'hq_recovery',
      title: 'Recovery Activity / 7h+ Sleep',
      requirementLabel: sleepHours >= 7 ? `${sleepHours}h sleep logged` : 'Log 7h+ sleep or rest day',
      progress: recoveryDone ? 1 : 0,
      target: 1,
      completed: recoveryDone,
      claimed: claimedSet.has('hq_recovery'),
      rewardXp: 20,
      rewardCoins: 5,
    },
    {
      id: 'hq_custom',
      title: params.systemState.profile.customObjectiveTitle || 'Custom Fitness Objective',
      requirementLabel: customDone ? 'Completed today' : 'Mark objective complete',
      progress: customDone ? 1 : 0,
      target: 1,
      completed: customDone,
      claimed: claimedSet.has('hq_custom'),
      rewardXp: 15,
      rewardCoins: 4,
    },
  ];
}

export function purchaseSystemStoreItem(
  state: HealthSystemState,
  itemId: string,
  availableBalance: number,
  nowIso: string = new Date().toISOString()
): { ok: boolean; reason?: string; state: HealthSystemState; item?: SystemStoreItem } {
  const item = HEALTH_SYSTEM_STORE_ITEMS.find((i) => i.id === itemId);
  if (!item) return { ok: false, reason: 'Item not found', state };
  if (state.ownedItemIds.includes(itemId)) {
    return { ok: false, reason: 'Item already owned', state };
  }
  if (availableBalance < item.costCoins) {
    return { ok: false, reason: `Need ${item.costCoins} coins (available: ${availableBalance})`, state };
  }

  return {
    ok: true,
    item,
    state: {
      ...state,
      ownedItemIds: [...state.ownedItemIds, itemId],
      equippedItemIds: item.equippable ? [...state.equippedItemIds, itemId] : state.equippedItemIds,
      systemCoinsSpent: state.systemCoinsSpent + item.costCoins,
      purchaseHistory: [
        {
          id: `pur_${Date.now()}_${itemId}`,
          itemId,
          itemName: item.name,
          costCoins: item.costCoins,
          purchasedAt: nowIso,
        },
        ...state.purchaseHistory,
      ],
    },
  };
}

export function toggleEquipSystemItem(state: HealthSystemState, itemId: string): HealthSystemState {
  if (!state.ownedItemIds.includes(itemId)) return state;
  const isEquipped = state.equippedItemIds.includes(itemId);
  return {
    ...state,
    equippedItemIds: isEquipped
      ? state.equippedItemIds.filter((id) => id !== itemId)
      : [...state.equippedItemIds, itemId],
  };
}

export interface PublicHealthRankingProjection {
  codename: string;
  rank: string;
  level: number;
  weeklyXp: number;
  lifetimeXp: number;
  bestStreak: number;
  completedQuests: number;
}

/**
 * Strictly strips sensitive body metrics, limitations, and private workout notes
 * before exposing any Health System ranking summary.
 */
export function buildPublicHealthRankingPayload(params: {
  profile: HealthSystemProfile;
  rank: string;
  level: number;
  weeklyXp: number;
  lifetimeXp: number;
  bestStreak: number;
  completedQuests: number;
}): PublicHealthRankingProjection | null {
  if (!params.profile.socialOptIn) return null;
  return {
    codename: params.profile.codename.trim() || 'Hunter',
    rank: params.rank,
    level: params.level,
    weeklyXp: params.weeklyXp,
    lifetimeXp: params.lifetimeXp,
    bestStreak: params.bestStreak,
    completedQuests: params.completedQuests,
  };
}

export function suggestActivityForSlot(profile: HealthSystemProfile, freeMinutes: number): string {
  const safe = filterSafeExercises(HEALTH_SYSTEM_EXERCISES, profile.equipment, profile.limitations);
  if (freeMinutes <= 15) {
    return '10–15 min Mobility & Desk Stretch Reset (low disruption)';
  }
  if (profile.role === 'student' && freeMinutes <= 30) {
    const pick = safe[0]?.name || 'Incline Push-Up + Dead Bug Circuit';
    return `20–25 min Study-Break Circuit: ${pick}`;
  }
  if (profile.goal === 'endurance' || profile.goal === 'fat_loss') {
    return '30–40 min Low-Impact Conditioning + Brisk Walk';
  }
  return `35–45 min ${profile.goal.toUpperCase()} Training Split (${safe.slice(0, 3).map((s) => s.name).join(', ') || 'Bodyweight Core'})`;
}

export function isBossUnlockEligible(params: {
  boss: BossChallengeDef;
  workoutsCount: number;
  completedQuestsCount: number;
  streakDays: number;
  defeatedBossIds?: string[];
}): boolean {
  const idx = HEALTH_SYSTEM_BOSSES.findIndex((b) => b.id === params.boss.id);
  if (idx > 0 && params.defeatedBossIds) {
    const prevBossId = HEALTH_SYSTEM_BOSSES[idx - 1].id;
    if (!params.defeatedBossIds.includes(prevBossId)) {
      return false;
    }
  }
  return (
    params.workoutsCount >= params.boss.requiredWorkouts &&
    params.completedQuestsCount >= params.boss.requiredQuests &&
    params.streakDays >= params.boss.requiredStreak
  );
}

export function getSystemStatCeilings(equippedItemIds: string[]): HunterBodyStats {
  const ceilings: HunterBodyStats = { strength: 60, agility: 60, vitality: 60, sense: 60 };
  for (const itemId of equippedItemIds) {
    const item = HEALTH_SYSTEM_STORE_ITEMS.find((i) => i.id === itemId);
    const bonus = item?.passiveEffect.statCeilingBonus;
    if (!bonus) continue;
    if (bonus.strength) ceilings.strength += bonus.strength;
    if (bonus.agility) ceilings.agility += bonus.agility;
    if (bonus.vitality) ceilings.vitality += bonus.vitality;
    if (bonus.sense) ceilings.sense += bonus.sense;
  }
  return ceilings;
}

export function applyDailyRewardCaps(
  state: HealthSystemState,
  todayStr: string,
  rawXp: number,
  rawCoins: number
): { xpGranted: number; coinsGranted: number; state: HealthSystemState } {
  let xpMult = 1;
  let goldMult = 1;
  for (const itemId of state.equippedItemIds) {
    const item = HEALTH_SYSTEM_STORE_ITEMS.find((i) => i.id === itemId);
    if (item?.passiveEffect.xpMultiplierPct) xpMult += item.passiveEffect.xpMultiplierPct / 100;
    if (item?.passiveEffect.goldMultiplierPct) goldMult += item.passiveEffect.goldMultiplierPct / 100;
  }

  const usedXp = state.dailyXpEarnedByDate?.[todayStr] || 0;
  const usedGold = state.dailyGoldEarnedByDate?.[todayStr] || 0;
  const xpGranted = Math.max(0, Math.min(DAILY_XP_CAP - usedXp, Math.round(rawXp * xpMult)));
  const coinsGranted = Math.max(0, Math.min(DAILY_GOLD_CAP - usedGold, Math.round(rawCoins * goldMult)));

  return {
    xpGranted,
    coinsGranted,
    state: {
      ...state,
      dailyXpEarnedByDate: {
        ...(state.dailyXpEarnedByDate || {}),
        [todayStr]: usedXp + xpGranted,
      },
      dailyGoldEarnedByDate: {
        ...(state.dailyGoldEarnedByDate || {}),
        [todayStr]: usedGold + coinsGranted,
      },
    },
  };
}

export function computeCompoundLiftPercentile(
  key: 'bench_kg' | 'squat_kg' | 'deadlift_kg' | 'pullups',
  value: number,
  bodyWeightKg: number | null
): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const bw = Math.max(45, bodyWeightKg || 70);
  if (key === 'pullups') {
    return Math.min(99, Math.max(5, Math.round((value / 20) * 85)));
  }
  const ratio = value / bw;
  const eliteRatio = key === 'bench_kg' ? 1.5 : key === 'squat_kg' ? 2.0 : 2.3;
  return Math.min(99, Math.max(5, Math.round((ratio / eliteRatio) * 80)));
}

export function isTrainingDayToday(profile: HealthSystemProfile, todayStr: string): boolean {
  const days = profile.trainingDaysOfWeek && profile.trainingDaysOfWeek.length > 0
    ? profile.trainingDaysOfWeek
    : (['mon', 'tue', 'thu', 'fri'] as DaySlug[]);
  const [y, m, d] = todayStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const slugs: DaySlug[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return days.includes(slugs[dt.getUTCDay()]);
}

export function generateTargetedMuscleWorkout(
  profile: HealthSystemProfile,
  selectedTargets: string[],
  variationSeed: number = 0
): GeneratedTrainingPlan {
  const safePool = filterSafeExercises(
    HEALTH_SYSTEM_EXERCISES,
    profile.equipment,
    profile.limitations
  );
  const mappedGroups = Array.from(
    new Set(
      selectedTargets
        .map((id) => TARGET_MUSCLE_GROUPS.find((m) => m.id === id)?.engineGroup)
        .filter((g): g is NonNullable<typeof g> => Boolean(g))
    )
  );
  const picked: HealthSystemExercise[] = [];
  for (const grp of mappedGroups) {
    const matches = safePool.filter((e) => e.muscleGroup === grp);
    for (let i = 0; i < Math.min(3, matches.length); i++) {
      const item = matches[(i + variationSeed) % matches.length];
      if (!picked.some((p) => p.id === item.id)) picked.push(item);
    }
  }
  if (picked.length === 0) {
    picked.push(...safePool.slice(0, 4));
  }
  return {
    splitTitle: selectedTargets.length > 0 ? selectedTargets.map((t) => t.toUpperCase()).join(' + ') : 'Targeted Split',
    targetMuscles: mappedGroups,
    estimatedMinutes: Math.max(15, picked.length * 6),
    exercises: picked.slice(0, 6),
    safetyNotice:
      'Filtered for your equipment and limitations. Stop immediately if you feel pain; general fitness guidance only.',
  };
}

export function evaluateSystemAchievements(params: {
  state: HealthSystemState;
  workoutsCount: number;
  streakDays: number;
  questsClaimedCount: number;
  focusSessionsCount: number;
  weightEntriesCount: number;
  prCount: number;
}): string[] {
  const unlocked = new Set<string>(params.state.unlockedAchievementIds || []);
  if (params.state.profile.onboardingCompleted) unlocked.add('ach_awakened');
  if (params.workoutsCount >= 1) unlocked.add('ach_first_blood');
  if (params.workoutsCount >= 5) unlocked.add('ach_workout_5');
  if (params.workoutsCount >= 15) unlocked.add('ach_workout_15');
  if (params.workoutsCount >= 30) unlocked.add('ach_workout_30');
  if (params.state.benchmarks.length >= 1) unlocked.add('ach_benchmarked');
  if (params.state.customRoutines.length >= 1) unlocked.add('ach_architect');
  if (params.questsClaimedCount >= 1) unlocked.add('ach_quest_1');
  if (params.questsClaimedCount >= 5) unlocked.add('ach_quest_5');
  if (params.questsClaimedCount >= 15) unlocked.add('ach_quest_15');
  if (params.streakDays >= 3) unlocked.add('ach_streak_3');
  if (params.streakDays >= 7) unlocked.add('ach_streak_7');
  if (params.streakDays >= 14) unlocked.add('ach_streak_14');
  if (params.streakDays >= 30) unlocked.add('ach_streak_30');
  if (params.state.defeatedBossIds.includes('boss_trial_goblin')) unlocked.add('ach_boss_1');
  if (params.state.defeatedBossIds.length >= 3) unlocked.add('ach_boss_3');
  if (params.state.defeatedBossIds.length >= 6) unlocked.add('ach_boss_6');
  if (params.state.ownedItemIds.length >= 1) unlocked.add('ach_store_1');
  if (params.state.ownedItemIds.length >= 3) unlocked.add('ach_store_3');
  if (params.focusSessionsCount >= 1) unlocked.add('ach_focus_1');
  if (params.weightEntriesCount >= 1) unlocked.add('ach_weight_1');
  if (params.state.profile.role === 'student') unlocked.add('ach_student_1');
  if (params.prCount >= 1) unlocked.add('ach_pr_1');
  return Array.from(unlocked);
}

const MAX_HEALTH_BACKUP_BYTES = 512_000;

export function validateHealthSystemBackupPayload(
  rawText: string,
  fitnessProfile?: Partial<BodyProfile>
): { ok: true; state: HealthSystemState } | { ok: false; error: string } {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return { ok: false, error: 'Backup file is empty.' };
  }
  if (rawText.length > MAX_HEALTH_BACKUP_BYTES) {
    return { ok: false, error: 'Backup file exceeds 512 KB safety limit.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Backup file is not valid JSON.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Backup payload must be a JSON object.' };
  }
  const obj = parsed as Partial<HealthSystemState>;
  if (!obj.profile || typeof obj.profile !== 'object') {
    return { ok: false, error: 'Backup payload is missing profile data.' };
  }
  if (typeof obj.systemCoinsSpent === 'number' && obj.systemCoinsSpent < 0) {
    return { ok: false, error: 'Invalid negative coin balance in backup.' };
  }

  const migrated = migrateHealthSystemState(obj, fitnessProfile);
  // Deduplicate array records by id to prevent duplicate imports
  const dedupeById = <T extends { id: string }>(items: T[]): T[] => {
    const seen = new Set<string>();
    return items.filter((item) => {
      if (!item || typeof item.id !== 'string' || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  };
  migrated.customRoutines = dedupeById(migrated.customRoutines);
  migrated.benchmarks = dedupeById(migrated.benchmarks);
  migrated.workoutFeedback = dedupeById(migrated.workoutFeedback);
  migrated.purchaseHistory = dedupeById(migrated.purchaseHistory);
  migrated.ownedItemIds = Array.from(new Set(migrated.ownedItemIds));
  migrated.equippedItemIds = Array.from(new Set(migrated.equippedItemIds));
  migrated.defeatedBossIds = Array.from(new Set(migrated.defeatedBossIds));

  return { ok: true, state: migrated };
}

export interface TrainingHistoryAnalysis {
  workoutsLast7Days: number;
  workoutsPrev7Days: number;
  plannedWorkoutsPerWeek: number;
  adherencePct: number;
  totalMinutesLast7Days: number;
  totalVolumeKgLast7Days: number;
  muscleFrequency: Record<string, number>;
  averageRpe: number | null;
  latestRecovery: 'low' | 'moderate' | 'good' | null;
  latestEffortRating: 'too_easy' | 'appropriate' | 'too_difficult' | null;
  prCount: number;
  consistencyTrend: 'improving' | 'steady' | 'needs_attention' | 'insufficient_data';
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function analyzeTrainingHistory(params: {
  workouts: WorkoutLog[];
  homeSessions: HomeWorkoutStore['sessions'];
  feedback: WorkoutFeedbackEntry[];
  plannedDaysPerWeek: number;
  todayStr?: string;
}): TrainingHistoryAnalysis {
  const todayStr = params.todayStr || getTodayDateString(DEFAULT_TIMEZONE);
  const min7 = shiftYmd(todayStr, -6);
  const min14 = shiftYmd(todayStr, -13);
  const prevMax = shiftYmd(todayStr, -7);

  const recentWorkouts = params.workouts.filter((w) => w.date >= min7 && w.date <= todayStr);
  const prevWorkouts = params.workouts.filter((w) => w.date >= min14 && w.date <= prevMax);
  const recentHome = params.homeSessions.filter((s) => s.dateKey >= min7 && s.dateKey <= todayStr);
  const prevHome = params.homeSessions.filter((s) => s.dateKey >= min14 && s.dateKey <= prevMax);

  const workoutsLast7Days = recentWorkouts.length + recentHome.length;
  const workoutsPrev7Days = prevWorkouts.length + prevHome.length;
  const plannedWorkoutsPerWeek = Math.max(1, params.plannedDaysPerWeek || 3);
  const adherencePct = Math.min(100, Math.round((workoutsLast7Days / plannedWorkoutsPerWeek) * 100));

  const totalMinutesLast7Days =
    recentWorkouts.reduce((s, w) => s + (w.durationMinutes || 0), 0) +
    recentHome.reduce((s, h) => s + (h.durationMin || 0), 0);

  let totalVolumeKgLast7Days = 0;
  let prCount = 0;
  const muscleFrequency: Record<string, number> = {};

  for (const w of recentWorkouts) {
    muscleFrequency[w.category] = (muscleFrequency[w.category] || 0) + 1;
    prCount += Array.isArray(w.prsBroken) ? w.prsBroken.length : 0;
    for (const ex of w.exercises || []) {
      totalVolumeKgLast7Days += (ex.sets || 0) * (ex.reps || 0) * (ex.weightKg || 0);
    }
  }
  for (const h of recentHome) {
    for (const m of h.muscles || []) {
      muscleFrequency[m] = (muscleFrequency[m] || 0) + 1;
    }
  }

  const recentFeedback = params.feedback.filter((f) => f.date >= min7 && f.date <= todayStr);
  const rpes = recentFeedback.map((f) => f.rpe).filter((v): v is number => typeof v === 'number');
  const averageRpe =
    rpes.length > 0 ? Math.round((rpes.reduce((a, b) => a + b, 0) / rpes.length) * 10) / 10 : null;
  const latestFb = recentFeedback[0] || params.feedback[0] || null;

  let consistencyTrend: TrainingHistoryAnalysis['consistencyTrend'] = 'insufficient_data';
  if (workoutsLast7Days > 0 || workoutsPrev7Days > 0) {
    if (workoutsLast7Days > workoutsPrev7Days) consistencyTrend = 'improving';
    else if (workoutsLast7Days === workoutsPrev7Days || adherencePct >= 75) consistencyTrend = 'steady';
    else consistencyTrend = 'needs_attention';
  }

  return {
    workoutsLast7Days,
    workoutsPrev7Days,
    plannedWorkoutsPerWeek,
    adherencePct,
    totalMinutesLast7Days,
    totalVolumeKgLast7Days: Math.round(totalVolumeKgLast7Days),
    muscleFrequency,
    averageRpe,
    latestRecovery: latestFb?.perceivedRecovery ?? null,
    latestEffortRating: latestFb?.effortRating ?? null,
    prCount,
    consistencyTrend,
  };
}

export type ProgressionAction =
  | 'increase_reps'
  | 'increase_sets'
  | 'increase_resistance'
  | 'maintain'
  | 'reduce_workload'
  | 'schedule_recovery';

export interface AdaptiveTrainingRecommendation {
  progressionAction: ProgressionAction;
  actionLabel: string;
  phaseLabel: string;
  reasons: string[];
  requiresUserApproval: true;
  recommendedPlan: GeneratedTrainingPlan;
  nonMedicalNotice: string;
}

export function buildAdaptiveTrainingRecommendation(params: {
  profile: HealthSystemProfile;
  recentWorkouts: WorkoutLog[];
  analysis: TrainingHistoryAnalysis;
  targetMuscleFilter?: HealthSystemExercise['muscleGroup'] | 'auto';
  variationSeed?: number;
}): AdaptiveTrainingRecommendation {
  const { profile, recentWorkouts, analysis } = params;
  const basePlan = generateTrainingSplit(
    profile,
    recentWorkouts,
    params.targetMuscleFilter,
    params.variationSeed || 0
  );

  let progressionAction: ProgressionAction = 'maintain';
  let actionLabel = 'Maintain Current Difficulty';
  const reasons: string[] = [];

  if (
    analysis.latestRecovery === 'low' ||
    (analysis.averageRpe !== null && analysis.averageRpe >= 8.5) ||
    analysis.latestEffortRating === 'too_difficult'
  ) {
    progressionAction = analysis.latestRecovery === 'low' ? 'schedule_recovery' : 'reduce_workload';
    actionLabel =
      progressionAction === 'schedule_recovery'
        ? 'Schedule Active Recovery / Mobility'
        : 'Reduce Workload (-1 Set)';
    reasons.push(
      analysis.latestRecovery === 'low'
        ? 'Recent subjective recovery was marked Low — prioritizing lighter mobility & recovery.'
        : `Recent difficulty/RPE (${analysis.averageRpe ?? 'high'}) indicates high strain — trimming volume to avoid overreaching.`
    );
  } else if (analysis.workoutsLast7Days === 0) {
    progressionAction = 'maintain';
    actionLabel = 'Resume Gently (No Catch-Up Overload)';
    reasons.push(
      'No sessions logged in the last 7 days — keeping a manageable baseline without extra catch-up volume.'
    );
  } else if (
    analysis.adherencePct >= 80 &&
    (analysis.latestEffortRating === 'too_easy' || (analysis.averageRpe !== null && analysis.averageRpe <= 6))
  ) {
    progressionAction = profile.goal === 'strength' ? 'increase_resistance' : 'increase_reps';
    actionLabel =
      progressionAction === 'increase_resistance'
        ? 'Optional: Slight Resistance Increase'
        : 'Optional: +1–2 Reps per Set';
    reasons.push(
      `High consistency (${analysis.adherencePct}% of weekly target) with low-to-moderate RPE — ready for optional gradual progression.`
    );
  } else {
    progressionAction = 'maintain';
    actionLabel = 'Maintain Steady Progression';
    reasons.push(
      `Logged ${analysis.workoutsLast7Days}/${analysis.plannedWorkoutsPerWeek} planned sessions this week — staying consistent at current load.`
    );
  }

  const adjustedExercises = basePlan.exercises.map((ex) => {
    if (progressionAction === 'reduce_workload') {
      return { ...ex, defaultSets: Math.max(1, ex.defaultSets - 1) };
    }
    if (progressionAction === 'schedule_recovery') {
      return { ...ex, defaultSets: Math.max(1, Math.min(2, ex.defaultSets)) };
    }
    return ex;
  });

  const phaseLabel =
    progressionAction === 'schedule_recovery'
      ? 'Recovery & Deload'
      : profile.role === 'student'
      ? 'Student Focus-Friendly'
      : profile.goal.replace('_', ' ');

  return {
    progressionAction,
    actionLabel,
    phaseLabel,
    reasons,
    requiresUserApproval: true,
    recommendedPlan: {
      ...basePlan,
      exercises: adjustedExercises,
    },
    nonMedicalNotice:
      'General fitness guidance only, not medical advice. Stop immediately if you experience pain, dizziness, or concerning symptoms and consult a qualified professional.',
  };
}

export interface WeeklyTrainingReview {
  completedSessions: number;
  plannedSessions: number;
  totalMinutes: number;
  totalVolumeKg: number;
  prCount: number;
  muscleDistribution: Array<{ muscle: string; count: number }>;
  whatImproved: string[];
  needsAttention: string[];
}

export function buildWeeklyTrainingReview(analysis: TrainingHistoryAnalysis): WeeklyTrainingReview {
  const muscleDistribution = Object.entries(analysis.muscleFrequency)
    .map(([muscle, count]) => ({ muscle, count }))
    .sort((a, b) => b.count - a.count);

  const whatImproved: string[] = [];
  const needsAttention: string[] = [];

  if (analysis.workoutsLast7Days > analysis.workoutsPrev7Days) {
    whatImproved.push(
      `Workout frequency rose from ${analysis.workoutsPrev7Days} to ${analysis.workoutsLast7Days} session(s) this week.`
    );
  }
  if (analysis.prCount > 0) {
    whatImproved.push(`Set ${analysis.prCount} new personal record(s) in logged strength sessions.`);
  }
  if (analysis.adherencePct >= 80) {
    whatImproved.push(`Met ${analysis.adherencePct}% of your weekly session target.`);
  }
  if (whatImproved.length === 0 && analysis.workoutsLast7Days > 0) {
    whatImproved.push(`Logged ${analysis.totalMinutesLast7Days} active training minutes this week.`);
  }

  if (analysis.adherencePct < 60) {
    needsAttention.push(
      `Completed ${analysis.workoutsLast7Days} of ${analysis.plannedWorkoutsPerWeek} planned sessions — consider shorter 15–25m splits on busy days.`
    );
  }
  if (analysis.latestRecovery === 'low' || (analysis.averageRpe !== null && analysis.averageRpe >= 8.5)) {
    needsAttention.push('Recovery feedback indicates fatigue — schedule a rest day or low-impact mobility flow.');
  }

  return {
    completedSessions: analysis.workoutsLast7Days,
    plannedSessions: analysis.plannedWorkoutsPerWeek,
    totalMinutes: analysis.totalMinutesLast7Days,
    totalVolumeKg: analysis.totalVolumeKgLast7Days,
    prCount: analysis.prCount,
    muscleDistribution,
    whatImproved,
    needsAttention,
  };
}

export interface BusyGapShiftItem<T extends { id: string; title: string; startMinute: number; endMinute: number }> {
  block: T;
  originalStartMinute: number;
  originalEndMinute: number;
  newStartMinute: number;
  newEndMinute: number;
  overflow?: boolean;
}

export interface BusyGapPreviewResult<T extends { id: string; title: string; startMinute: number; endMinute: number }> {
  busyStartMinute: number;
  busyEndMinute: number;
  shiftedBlocks: BusyGapShiftItem<T>[];
  unchangedBlocks: T[];
  overflowCount: number;
}

function shiftDateKeyUtc(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

/**
 * Counts consecutive days ending today (or yesterday if today has no entry yet)
 * where the user logged at least 1 workout/home workout, OR met their daily
 * hydration target, OR met their daily steps target.
 */
export function computeHealthConsistencyStreak(
  fitnessStore: FitnessStore,
  homeWorkoutStore: HomeWorkoutStore,
  todayStr: string
): number {
  const waterTarget = Math.max(500, fitnessStore.profile.waterTargetMl || 3000);
  const stepsTarget = Math.max(1000, fitnessStore.profile.stepsTarget || 8000);
  const activeDates = new Set<string>();
  for (const w of fitnessStore.workouts) {
    if (w.date) activeDates.add(w.date);
  }
  for (const s of homeWorkoutStore.sessions) {
    if (s.dateKey) activeDates.add(s.dateKey);
  }
  for (const [dateKey, log] of Object.entries(fitnessStore.dailyLogs || {})) {
    if ((log?.steps || 0) >= stepsTarget || (log?.waterMl || 0) >= waterTarget) {
      activeDates.add(dateKey);
    }
  }
  let cursor = activeDates.has(todayStr) ? todayStr : shiftDateKeyUtc(todayStr, -1);
  let streak = 0;
  for (let i = 0; i < 365; i++) {
    if (!activeDates.has(cursor)) break;
    streak += 1;
    cursor = shiftDateKeyUtc(cursor, -1);
  }
  return streak;
}

/**
 * Previews which existing TimeBlocks collide with a busy gap and computes
 * non-overlapping shifted slots without mutating the input array.
 */
export function previewBusyGapShift<
  T extends { id: string; title: string; startMinute: number; endMinute: number }
>(blocks: T[], startMinute: number, durationMinutes: number): BusyGapPreviewResult<T> {
  const busyStartMinute = Math.max(0, Math.min(24 * 60 - 5, Math.round(startMinute)));
  const clampedDur = Math.max(5, Math.min(720, Math.round(durationMinutes)));
  const busyEndMinute = Math.min(24 * 60, busyStartMinute + clampedDur);

  const sorted = [...blocks].sort((a, b) => a.startMinute - b.startMinute);
  const shiftedBlocks: BusyGapShiftItem<T>[] = [];
  const unchangedBlocks: T[] = [];
  let occupiedUntil = busyEndMinute;
  let overflowCount = 0;

  for (const block of sorted) {
    if (block.endMinute <= busyStartMinute || block.startMinute >= occupiedUntil) {
      unchangedBlocks.push(block);
      continue;
    }
    const dur = Math.max(5, block.endMinute - block.startMinute);
    const overflow = occupiedUntil >= 24 * 60 - 5 || occupiedUntil + dur > 24 * 60;
    if (overflow) overflowCount += 1;
    const newStartMinute = Math.min(24 * 60 - 5, occupiedUntil);
    const newEndMinute = Math.min(24 * 60, newStartMinute + dur);
    occupiedUntil = newEndMinute;
    shiftedBlocks.push({
      block,
      originalStartMinute: block.startMinute,
      originalEndMinute: block.endMinute,
      newStartMinute,
      newEndMinute,
      overflow,
    });
  }

  return {
    busyStartMinute,
    busyEndMinute,
    shiftedBlocks,
    unchangedBlocks,
    overflowCount,
  };
}

export function shouldTriggerFirstAwakening(
  state: HealthSystemState,
  isEditingExistingOnboarding: boolean
): boolean {
  return !isEditingExistingOnboarding && !state.awakeningCompleted;
}

export function markAwakeningCompleted(
  state: HealthSystemState,
  completedAtIso?: string
): HealthSystemState {
  if (state.awakeningCompleted) return state;
  return {
    ...state,
    awakeningCompleted: true,
    awakeningCompletedAt: completedAtIso || new Date().toISOString(),
  };
}

export { WORKOUT_TEMPLATES };
