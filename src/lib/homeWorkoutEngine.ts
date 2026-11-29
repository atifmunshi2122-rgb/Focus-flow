import { loadGamingZoneStore, saveGamingZoneStore } from './gamingZoneEngine.ts';

export type MuscleGroup =
  | 'chest_triceps'
  | 'shoulders'
  | 'core'
  | 'legs_glutes'
  | 'back_posture';

export interface MuscleMeta {
  id: MuscleGroup;
  label: string;
  emoji: string;
}

export const MUSCLE_GROUPS: MuscleMeta[] = [
  { id: 'chest_triceps', label: 'Chest & Triceps', emoji: '💪' },
  { id: 'shoulders', label: 'Shoulders', emoji: '🏋️' },
  { id: 'core', label: 'Core & Abs', emoji: '🔥' },
  { id: 'legs_glutes', label: 'Legs & Glutes', emoji: '🦵' },
  { id: 'back_posture', label: 'Back & Posture', emoji: '🧘' },
];

export interface RoutineStep {
  id: string;
  name: string;
  workSec: number;
  restSec: number;
  cue: string;
  muscles: MuscleGroup[];
}

export interface HomeWorkoutRoutine {
  id: string;
  title: string;
  emoji: string;
  durationMin: number;
  intensity: 'Mobility' | 'Beginner' | 'Moderate' | 'HIIT';
  tagline: string;
  estCalories: number;
  tokenReward: number;
  bossDmgTickets: number;
  steps: RoutineStep[];
}

export const HOME_ROUTINES: HomeWorkoutRoutine[] = [
  {
    id: 'morning_wakeup',
    title: '7-Min Morning Wakeup',
    emoji: '☀️',
    durationMin: 7,
    intensity: 'Beginner',
    tagline: 'Zero gear · Boost blood flow & shake off sleepiness.',
    estCalories: 55,
    tokenReward: 1,
    bossDmgTickets: 25,
    steps: [
      { id: 'mw1', name: 'Jumping Jacks', workSec: 40, restSec: 15, cue: 'Land softly on balls of feet, full arm overhead reach.', muscles: ['legs_glutes', 'shoulders'] },
      { id: 'mw2', name: 'Arm Circles & Shoulder Rolls', workSec: 35, restSec: 10, cue: '20s forward, 15s backward — open up your chest.', muscles: ['shoulders', 'back_posture'] },
      { id: 'mw3', name: 'Bodyweight Squats', workSec: 45, restSec: 15, cue: 'Chest proud, sit hips back, knees track over toes.', muscles: ['legs_glutes'] },
      { id: 'mw4', name: 'Incline or Standard Pushups', workSec: 40, restSec: 15, cue: 'Use bed/desk edge if needed; keep body in a straight line.', muscles: ['chest_triceps', 'shoulders'] },
      { id: 'mw5', name: 'Forearm Plank Hold', workSec: 40, restSec: 15, cue: 'Brace core, squeeze glutes, do not let hips sag.', muscles: ['core'] },
      { id: 'mw6', name: 'Cat-Cow Spine Stretch', workSec: 45, restSec: 10, cue: 'Inhale arch slowly, exhale round upper back.', muscles: ['back_posture', 'core'] },
    ],
  },
  {
    id: 'fullbody_hiit',
    title: '15-Min Full-Body HIIT',
    emoji: '🔥',
    durationMin: 15,
    intensity: 'HIIT',
    tagline: 'High-energy fat burn & stamina — just a floor mat.',
    estCalories: 165,
    tokenReward: 2,
    bossDmgTickets: 45,
    steps: [
      { id: 'hi1', name: 'High Knees March / Sprint', workSec: 40, restSec: 20, cue: 'Drive knees to hip height, pump arms fast.', muscles: ['legs_glutes', 'core'] },
      { id: 'hi2', name: 'Standard Pushups', workSec: 40, restSec: 20, cue: 'Elbows at 45°, full range of motion.', muscles: ['chest_triceps', 'shoulders'] },
      { id: 'hi3', name: 'Fast Bodyweight Squats', workSec: 45, restSec: 20, cue: 'Explode up smoothly, keep heels planted.', muscles: ['legs_glutes'] },
      { id: 'hi4', name: 'Mountain Climbers', workSec: 40, restSec: 20, cue: 'Shoulders stacked over wrists, drive knees briskly.', muscles: ['core', 'shoulders'] },
      { id: 'hi5', name: 'Alternating Reverse Lunges', workSec: 45, restSec: 20, cue: 'Step back cleanly, front knee stays over ankle.', muscles: ['legs_glutes'] },
      { id: 'hi6', name: 'No-Jump or Full Burpees', workSec: 35, restSec: 25, cue: 'Step back or hop back cleanly, stand tall at top.', muscles: ['chest_triceps', 'legs_glutes', 'core'] },
      { id: 'hi7', name: 'Superman Back Extensions', workSec: 40, restSec: 15, cue: 'Lift chest & thighs gently, squeeze upper back.', muscles: ['back_posture'] },
      { id: 'hi8', name: 'Plank Shoulder Taps', workSec: 40, restSec: 15, cue: 'Keep hips still while tapping opposite shoulder.', muscles: ['core', 'shoulders'] },
    ],
  },
  {
    id: 'push_core',
    title: '12-Min Push & Core',
    emoji: '💪',
    durationMin: 12,
    intensity: 'Moderate',
    tagline: 'Upper body strength + abs with zero dumbbells.',
    estCalories: 110,
    tokenReward: 2,
    bossDmgTickets: 35,
    steps: [
      { id: 'pc1', name: 'Standard Pushups', workSec: 45, restSec: 20, cue: '2 seconds down, 1 second explosive push up.', muscles: ['chest_triceps'] },
      { id: 'pc2', name: 'Pike Pushups (Shoulders)', workSec: 40, restSec: 20, cue: 'Hips high in inverted-V, lower head toward floor.', muscles: ['shoulders', 'chest_triceps'] },
      { id: 'pc3', name: 'Diamond / Close-Grip Pushups', workSec: 35, restSec: 20, cue: 'Drop to knees if needed to keep crisp form.', muscles: ['chest_triceps'] },
      { id: 'pc4', name: 'Forearm Plank', workSec: 45, restSec: 20, cue: 'Breathe steady, pull elbows mentally toward toes.', muscles: ['core'] },
      { id: 'pc5', name: 'Lying Leg Raises', workSec: 40, restSec: 20, cue: 'Press lower back into floor, lower legs with control.', muscles: ['core'] },
      { id: 'pc6', name: 'Prone Y-T-W Posture Holds', workSec: 45, restSec: 15, cue: 'Thumbs up, squeeze shoulder blades together.', muscles: ['back_posture', 'shoulders'] },
    ],
  },
  {
    id: 'legs_glutes',
    title: '10-Min Home Legs & Glutes',
    emoji: '🦵',
    durationMin: 10,
    intensity: 'Moderate',
    tagline: 'Uses just a bed/chair edge for serious leg strength.',
    estCalories: 105,
    tokenReward: 2,
    bossDmgTickets: 35,
    steps: [
      { id: 'lg1', name: 'Tempo Bodyweight Squats', workSec: 45, restSec: 20, cue: '3-second slow descent, pause 1s at bottom.', muscles: ['legs_glutes'] },
      { id: 'lg2', name: 'Bulgarian Split Squat (Left)', workSec: 40, restSec: 15, cue: 'Rest back foot on bed/chair, drop hips straight down.', muscles: ['legs_glutes'] },
      { id: 'lg3', name: 'Bulgarian Split Squat (Right)', workSec: 40, restSec: 20, cue: 'Keep torso slightly leaned forward, drive through heel.', muscles: ['legs_glutes'] },
      { id: 'lg4', name: 'Glute Bridges', workSec: 45, restSec: 15, cue: 'Drive hips up high, pause 1s at top squeeze.', muscles: ['legs_glutes', 'back_posture'] },
      { id: 'lg5', name: 'Wall Sit Hold', workSec: 45, restSec: 15, cue: 'Thighs parallel to floor, back flat against wall.', muscles: ['legs_glutes', 'core'] },
      { id: 'lg6', name: 'Standing Calf Raises', workSec: 40, restSec: 10, cue: 'Full pause at top tiptoes, slow lower.', muscles: ['legs_glutes'] },
    ],
  },
  {
    id: 'desk_stretch',
    title: '5-Min Study-Break Stretch',
    emoji: '🧘',
    durationMin: 5,
    intensity: 'Mobility',
    tagline: 'Fix coder posture, neck stiffness & eye strain.',
    estCalories: 25,
    tokenReward: 1,
    bossDmgTickets: 15,
    steps: [
      { id: 'ds1', name: '20-20-20 Eye Rest & Blink', workSec: 30, restSec: 5, cue: 'Look 20 feet away, relax jaw & blink slowly.', muscles: ['back_posture'] },
      { id: 'ds2', name: 'Neck Side Tilts & Chin Tucks', workSec: 45, restSec: 5, cue: 'Gentle stretch each side, never force range.', muscles: ['back_posture', 'shoulders'] },
      { id: 'ds3', name: 'Doorway / Chest Opener Stretch', workSec: 45, restSec: 5, cue: 'Clasp hands behind back or use doorframe to open chest.', muscles: ['chest_triceps', 'shoulders'] },
      { id: 'ds4', name: 'Wrist & Forearm Decompression', workSec: 40, restSec: 5, cue: 'Extend arm forward, gently pull fingers back (20s each).', muscles: ['shoulders'] },
      { id: 'ds5', name: 'Standing Forward Fold & Reach', workSec: 45, restSec: 5, cue: 'Soft knees, let spine & hamstrings decompress.', muscles: ['back_posture', 'legs_glutes'] },
    ],
  },
];

/* ================================================================== *
 * CALISTHENICS PROGRESSION LADDER (Zero Equipment)
 * ================================================================== */
export interface CalisthenicsStep {
  id: string;
  name: string;
  target: number;
  unit: 'reps' | 'sec';
}

export interface CalisthenicsLadder {
  id: string;
  title: string;
  emoji: string;
  muscle: MuscleGroup;
  steps: CalisthenicsStep[];
}

export const CALISTHENICS_LADDERS: CalisthenicsLadder[] = [
  {
    id: 'push',
    title: 'Pushup Progression',
    emoji: '💪',
    muscle: 'chest_triceps',
    steps: [
      { id: 'push_1', name: 'Wall Pushups', target: 20, unit: 'reps' },
      { id: 'push_2', name: 'Incline Pushups (Desk/Bed)', target: 15, unit: 'reps' },
      { id: 'push_3', name: 'Standard Pushups', target: 15, unit: 'reps' },
      { id: 'push_4', name: 'Diamond Pushups', target: 12, unit: 'reps' },
      { id: 'push_5', name: 'Decline Pushups (Feet Elevated)', target: 12, unit: 'reps' },
      { id: 'push_6', name: 'Archer Pushups', target: 8, unit: 'reps' },
    ],
  },
  {
    id: 'legs',
    title: 'Leg Strength Progression',
    emoji: '🦵',
    muscle: 'legs_glutes',
    steps: [
      { id: 'legs_1', name: 'Bodyweight Squats', target: 25, unit: 'reps' },
      { id: 'legs_2', name: 'Reverse Lunges (Each Leg)', target: 15, unit: 'reps' },
      { id: 'legs_3', name: 'Chair/Bed Bulgarian Split Squat', target: 12, unit: 'reps' },
      { id: 'legs_4', name: 'Wall Sit Hold', target: 60, unit: 'sec' },
      { id: 'legs_5', name: 'Assisted Pistol Squat', target: 8, unit: 'reps' },
      { id: 'legs_6', name: 'Full Pistol Squat', target: 5, unit: 'reps' },
    ],
  },
  {
    id: 'core',
    title: 'Core & Abs Progression',
    emoji: '🔥',
    muscle: 'core',
    steps: [
      { id: 'core_1', name: 'Forearm Plank', target: 45, unit: 'sec' },
      { id: 'core_2', name: 'Mountain Climbers', target: 30, unit: 'reps' },
      { id: 'core_3', name: 'Lying Leg Raises', target: 15, unit: 'reps' },
      { id: 'core_4', name: 'Hollow Body Hold', target: 40, unit: 'sec' },
      { id: 'core_5', name: 'Floor Tuck L-Sit', target: 20, unit: 'sec' },
    ],
  },
  {
    id: 'posture',
    title: 'Back & Posture (No Bar)',
    emoji: '🧘',
    muscle: 'back_posture',
    steps: [
      { id: 'post_1', name: 'Wall Angels', target: 15, unit: 'reps' },
      { id: 'post_2', name: 'Superman Hold', target: 40, unit: 'sec' },
      { id: 'post_3', name: 'Prone Y-T-W Raises', target: 12, unit: 'reps' },
      { id: 'post_4', name: 'Towel / Bed-Sheet Rows', target: 15, unit: 'reps' },
      { id: 'post_5', name: 'Reverse Snow Angels', target: 15, unit: 'reps' },
    ],
  },
];

/* ================================================================== *
 * 30-DAY HOME CHALLENGES
 * ================================================================== */
export interface ThirtyDayChallenge {
  id: 'pushup30' | 'plank30' | 'squat30';
  title: string;
  emoji: string;
  unit: 'reps' | 'sec';
  dailyTargets: number[];
}

export const THIRTY_DAY_CHALLENGES: ThirtyDayChallenge[] = [
  {
    id: 'pushup30',
    title: '30-Day Pushup Challenge',
    emoji: '💪',
    unit: 'reps',
    dailyTargets: [
      10, 12, 14, 0, 16, 18, 20, 0, 22, 24,
      26, 0, 28, 30, 32, 0, 35, 38, 40, 0,
      42, 45, 48, 0, 50, 52, 55, 0, 58, 60,
    ],
  },
  {
    id: 'plank30',
    title: '30-Day Plank Hold',
    emoji: '⏱️',
    unit: 'sec',
    dailyTargets: [
      20, 25, 30, 0, 35, 40, 45, 0, 50, 55,
      60, 0, 65, 70, 75, 0, 80, 85, 90, 0,
      95, 100, 110, 0, 120, 125, 130, 0, 140, 150,
    ],
  },
  {
    id: 'squat30',
    title: '30-Day Squat Challenge',
    emoji: '🦵',
    unit: 'reps',
    dailyTargets: [
      20, 25, 30, 0, 35, 40, 45, 0, 50, 52,
      55, 0, 60, 62, 65, 0, 70, 72, 75, 0,
      80, 82, 85, 0, 88, 90, 92, 0, 95, 100,
    ],
  },
];

/* ================================================================== *
 * 1-TAP INDIAN / HOSTEL MEAL MACRO PRESETS
 * ================================================================== */
export interface MealPreset {
  id: string;
  label: string;
  emoji: string;
  proteinG: number;
  calories: number;
}

export const INDIAN_MEAL_PRESETS: MealPreset[] = [
  { id: 'eggs2', label: '2 Boiled Eggs', emoji: '🥚', proteinG: 12, calories: 155 },
  { id: 'paneer100', label: 'Paneer (100g)', emoji: '🧀', proteinG: 18, calories: 265 },
  { id: 'chicken150', label: 'Chicken (150g)', emoji: '🍗', proteinG: 36, calories: 250 },
  { id: 'soya50', label: 'Soya Chunks (50g)', emoji: '🫘', proteinG: 26, calories: 172 },
  { id: 'dal_rice', label: 'Dal + Rice Bowl', emoji: '🍛', proteinG: 11, calories: 380 },
  { id: 'roti2', label: '2 Whole Wheat Rotis', emoji: '🫓', proteinG: 6, calories: 210 },
  { id: 'oats_milk', label: 'Oats + Milk Bowl', emoji: '🥣', proteinG: 14, calories: 290 },
  { id: 'banana_pb', label: 'Banana + 1tbsp PB', emoji: '🍌', proteinG: 5, calories: 200 },
  { id: 'curd', label: 'Dahi / Curd Bowl', emoji: '🥛', proteinG: 8, calories: 130 },
  { id: 'whey', label: '1 Scoop Whey', emoji: '🥤', proteinG: 24, calories: 120 },
];

/* ================================================================== *
 * PERSISTENT STORE
 * ================================================================== */
export interface WorkoutSessionLog {
  id: string;
  routineId: string;
  title: string;
  durationMin: number;
  estCalories: number;
  muscles: MuscleGroup[];
  completedAt: string;
  dateKey: string;
}

export interface DailyWellnessLog {
  waterMl: number;
  steps: number;
  sleepHours: number;
  meals: Array<{ id: string; label: string; proteinG: number; calories: number; time: string }>;
}

export interface BodyProfile {
  heightCm: number;
  weightKg: number;
  age: number;
  sex: 'male' | 'female';
  activity: 'sedentary' | 'light' | 'moderate' | 'active';
  goal: 'cut' | 'maintain' | 'bulk';
}

export type DayOfWeek = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export const WEEK_DAYS: Array<{ id: DayOfWeek; label: string }> = [
  { id: 'mon', label: 'Mon' },
  { id: 'tue', label: 'Tue' },
  { id: 'wed', label: 'Wed' },
  { id: 'thu', label: 'Thu' },
  { id: 'fri', label: 'Fri' },
  { id: 'sat', label: 'Sat' },
  { id: 'sun', label: 'Sun' },
];

export interface FitnessBenchmarkEntry {
  id: string;
  dateKey: string;
  pushups1Min: number;
  squats1Min: number;
  plankSec: number;
  score: number;
  tier: 'Starter' | 'Intermediate' | 'Athletic' | 'Beast';
}

export interface HomeWorkoutStore {
  sessions: WorkoutSessionLog[];
  calisthenicsPRs: Record<string, number>;
  challengeProgress: Record<string, number[]>; // challengeId -> completed day indices (0..29)
  dailyLogs: Record<string, DailyWellnessLog>;
  waterGoalMl: number;
  stepsGoal: number;
  bodyProfile: BodyProfile;
  soundMuted: boolean;
  voiceCoachEnabled: boolean;
  customRoutines: HomeWorkoutRoutine[];
  weeklyPlan: Record<DayOfWeek, string>;
  benchmarks: FitnessBenchmarkEntry[];
}

const STORAGE_PREFIX = 'ff_home_workout_v1_';

export function getTodayKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function defaultHomeWorkoutStore(): HomeWorkoutStore {
  return {
    sessions: [],
    calisthenicsPRs: {},
    challengeProgress: { pushup30: [], plank30: [], squat30: [] },
    dailyLogs: {},
    waterGoalMl: 3000,
    stepsGoal: 8000,
    bodyProfile: {
      heightCm: 172,
      weightKg: 66,
      age: 20,
      sex: 'male',
      activity: 'moderate',
      goal: 'maintain',
    },
    soundMuted: false,
    voiceCoachEnabled: true,
    customRoutines: [],
    weeklyPlan: {
      mon: 'push_core',
      tue: 'legs_glutes',
      wed: 'desk_stretch',
      thu: 'fullbody_hiit',
      fri: 'push_core',
      sat: 'morning_wakeup',
      sun: 'rest',
    },
    benchmarks: [],
  };
}

export function loadHomeWorkoutStore(uid?: string | null): HomeWorkoutStore {
  if (typeof window === 'undefined') return defaultHomeWorkoutStore();
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${uid || 'guest'}`);
    if (!raw) return defaultHomeWorkoutStore();
    const parsed = JSON.parse(raw);
    const defaults = defaultHomeWorkoutStore();
    return {
      ...defaults,
      ...parsed,
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      customRoutines: Array.isArray(parsed.customRoutines) ? parsed.customRoutines : [],
      benchmarks: Array.isArray(parsed.benchmarks) ? parsed.benchmarks : [],
      calisthenicsPRs: parsed.calisthenicsPRs && typeof parsed.calisthenicsPRs === 'object' ? parsed.calisthenicsPRs : {},
      challengeProgress:
        parsed.challengeProgress && typeof parsed.challengeProgress === 'object'
          ? parsed.challengeProgress
          : defaults.challengeProgress,
      dailyLogs: parsed.dailyLogs && typeof parsed.dailyLogs === 'object' ? parsed.dailyLogs : {},
      weeklyPlan: { ...defaults.weeklyPlan, ...(parsed.weeklyPlan || {}) },
      bodyProfile: { ...defaults.bodyProfile, ...(parsed.bodyProfile || {}) },
    };
  } catch {
    return defaultHomeWorkoutStore();
  }
}

export function saveHomeWorkoutStore(uid: string | null | undefined, store: HomeWorkoutStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${uid || 'guest'}`, JSON.stringify(store));
  } catch {
    // ignore quota error
  }
}

/* ================================================================== *
 * DETERMINISTIC CALCULATORS (Recovery, BMI/TDEE, Sleep Cycles, Streak)
 * ================================================================== */
export function computeMuscleRecovery(
  sessions: WorkoutSessionLog[],
  nowMs: number = Date.now()
): Record<MuscleGroup, { status: 'fresh' | 'recovering' | 'fatigued'; hoursAgo: number | null }> {
  const result = {} as Record<MuscleGroup, { status: 'fresh' | 'recovering' | 'fatigued'; hoursAgo: number | null }>;
  for (const m of MUSCLE_GROUPS) {
    let latestMs: number | null = null;
    for (const s of sessions) {
      if (!s.muscles.includes(m.id)) continue;
      const ts = new Date(s.completedAt).getTime();
      if (Number.isFinite(ts) && (latestMs === null || ts > latestMs)) {
        latestMs = ts;
      }
    }
    if (latestMs === null) {
      result[m.id] = { status: 'fresh', hoursAgo: null };
    } else {
      const hoursAgo = Math.max(0, Math.round((nowMs - latestMs) / 3600000));
      const status = hoursAgo < 24 ? 'fatigued' : hoursAgo < 48 ? 'recovering' : 'fresh';
      result[m.id] = { status, hoursAgo };
    }
  }
  return result;
}

export function computeBodyMetrics(profile: BodyProfile) {
  const hMeters = Math.max(1.2, profile.heightCm / 100);
  const bmi = Math.round((profile.weightKg / (hMeters * hMeters)) * 10) / 10;
  const bmiCategory =
    bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Healthy' : bmi < 30 ? 'Overweight' : 'Obese';

  // Mifflin-St Jeor BMR
  const bmr = Math.round(
    10 * profile.weightKg + 6.25 * profile.heightCm - 5 * profile.age + (profile.sex === 'male' ? 5 : -161)
  );
  const mult =
    profile.activity === 'sedentary'
      ? 1.2
      : profile.activity === 'light'
        ? 1.375
        : profile.activity === 'active'
          ? 1.725
          : 1.55;
  const maintenance = Math.round(bmr * mult);
  const targetCalories =
    profile.goal === 'cut'
      ? Math.max(1300, maintenance - 350)
      : profile.goal === 'bulk'
        ? maintenance + 300
        : maintenance;
  const proteinTargetG = Math.round(profile.weightKg * (profile.goal === 'cut' ? 1.8 : 1.6));

  return { bmi, bmiCategory, bmr, maintenance, targetCalories, proteinTargetG };
}

export function computeSleepCycles(bedtimeHHMM: string): Array<{ cycles: number; hours: string; wakeTime: string; label: string }> {
  const [hStr, mStr] = bedtimeHHMM.split(':');
  const hNum = Number(hStr);
  const mNum = Number(mStr);
  const safeHour = Number.isFinite(hNum) && hNum >= 0 && hNum <= 23 ? hNum : 23;
  const safeMin = Number.isFinite(mNum) && mNum >= 0 && mNum <= 59 ? mNum : 0;
  const baseMin = safeHour * 60 + safeMin + 14; // +14 min avg fall-asleep buffer
  return [4, 5, 6].map((cycles) => {
    const total = (baseMin + cycles * 90) % (24 * 60);
    const hh = Math.floor(total / 60);
    const mm = total % 60;
    const ampm = hh >= 12 ? 'PM' : 'AM';
    const h12 = hh % 12 === 0 ? 12 : hh % 12;
    return {
      cycles,
      hours: `${(cycles * 1.5).toFixed(1)}h`,
      wakeTime: `${h12}:${String(mm).padStart(2, '0')} ${ampm}`,
      label: cycles === 5 ? 'Optimal (5 cycles)' : cycles === 6 ? 'Deep Recovery (6 cycles)' : 'Minimum (4 cycles)',
    };
  });
}

export function computeWorkoutStreak(sessions: WorkoutSessionLog[]): number {
  if (sessions.length === 0) return 0;
  const uniqueDays = new Set(sessions.map((s) => s.dateKey));
  let streak = 0;
  const cursor = new Date();
  for (let i = 0; i < 365; i++) {
    const key = getTodayKey(cursor);
    if (uniqueDays.has(key)) {
      streak += 1;
    } else if (i > 0) {
      break;
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

/**
 * Sync completed home workout rewards directly into Gaming Zone (Tokens + Weekly Boss Strike Tickets).
 */
export function creditWorkoutToGamingZone(uid: string | null | undefined, tokens: number, tickets: number): void {
  const gz = loadGamingZoneStore(uid);
  saveGamingZoneStore(uid, {
    ...gz,
    bonusTokens: gz.bonusTokens + tokens,
    ticketsBalance: gz.ticketsBalance + tickets,
    ticketsEarnedThisWeek: gz.ticketsEarnedThisWeek + tickets,
  });
}

/* ================================================================== *
 * PURE WEB AUDIO WORKOUT TIMER BEEPS (Zero External Audio)
 * ================================================================== */
let workoutAudioCtx: AudioContext | null = null;

export function playWorkoutBeep(kind: 'tick' | 'go' | 'rest' | 'done', muted: boolean): void {
  if (muted || typeof window === 'undefined') return;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  if (!workoutAudioCtx) {
    try {
      workoutAudioCtx = new Ctx();
    } catch {
      return;
    }
  }
  if (workoutAudioCtx.state === 'suspended') {
    void workoutAudioCtx.resume().catch(() => {});
  }

  const tone = (freq: number, offset: number, dur: number, type: OscillatorType = 'sine', peak = 0.09) => {
    if (!workoutAudioCtx) return;
    const now = workoutAudioCtx.currentTime + offset;
    const osc = workoutAudioCtx.createOscillator();
    const gain = workoutAudioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(workoutAudioCtx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  };

  if (kind === 'tick') tone(660, 0, 0.08, 'triangle', 0.06);
  else if (kind === 'go') {
    tone(784, 0, 0.09, 'square', 0.07);
    tone(1046.5, 0.09, 0.14, 'square', 0.08);
  } else if (kind === 'rest') {
    tone(523.25, 0, 0.12, 'sine', 0.07);
    tone(392, 0.12, 0.16, 'sine', 0.07);
  } else if (kind === 'done') {
    tone(523.25, 0, 0.09, 'triangle', 0.08);
    tone(659.25, 0.1, 0.09, 'triangle', 0.08);
    tone(783.99, 0.2, 0.09, 'triangle', 0.08);
    tone(1046.5, 0.3, 0.25, 'triangle', 0.09);
  }
}

/* ================================================================== *
 * OFFLINE VOICE COACH (Browser Web Speech API — Zero AI / Offline)
 * ================================================================== */
export function speakWorkoutCue(text: string, enabled: boolean): void {
  if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.05;
    utter.pitch = 1.0;
    utter.volume = 0.9;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speech synthesis errors on restricted browsers
  }
}

export function stopWorkoutVoice(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

/* ================================================================== *
 * 24 NO-EQUIPMENT EXERCISE LIBRARY + ANIMATION CLASSIFIER
 * ================================================================== */
export type ExerciseAnimKind =
  | 'pushup'
  | 'squat'
  | 'plank'
  | 'lunge'
  | 'jumping'
  | 'core_floor'
  | 'stretch';

export interface NoGearExercise {
  id: string;
  name: string;
  cue: string;
  muscles: MuscleGroup[];
  defaultWorkSec: number;
  defaultRestSec: number;
  anim: ExerciseAnimKind;
}

export const NO_GEAR_EXERCISE_LIBRARY: NoGearExercise[] = [
  { id: 'lib_pushup', name: 'Standard Pushups', cue: 'Elbows at 45°, chest near floor, straight torso.', muscles: ['chest_triceps', 'shoulders'], defaultWorkSec: 40, defaultRestSec: 20, anim: 'pushup' },
  { id: 'lib_incline_pushup', name: 'Incline Pushups (Bed/Desk)', cue: 'Hands on sturdy bed/desk edge, controlled descent.', muscles: ['chest_triceps'], defaultWorkSec: 40, defaultRestSec: 15, anim: 'pushup' },
  { id: 'lib_diamond_pushup', name: 'Diamond Pushups', cue: 'Hands form a diamond under chest, focus on triceps.', muscles: ['chest_triceps'], defaultWorkSec: 35, defaultRestSec: 20, anim: 'pushup' },
  { id: 'lib_pike_pushup', name: 'Pike Pushups', cue: 'Hips high in inverted-V, lower head toward mat.', muscles: ['shoulders', 'chest_triceps'], defaultWorkSec: 35, defaultRestSec: 20, anim: 'pushup' },
  { id: 'lib_decline_pushup', name: 'Decline Pushups (Feet on Bed)', cue: 'Feet elevated, engage core & upper chest.', muscles: ['chest_triceps', 'shoulders'], defaultWorkSec: 35, defaultRestSec: 20, anim: 'pushup' },
  { id: 'lib_chair_dips', name: 'Chair / Bed Tricep Dips', cue: 'Keep back close to edge, bend elbows to 90°.', muscles: ['chest_triceps', 'shoulders'], defaultWorkSec: 35, defaultRestSec: 20, anim: 'pushup' },
  { id: 'lib_squat', name: 'Bodyweight Squats', cue: 'Sit hips back, chest tall, knees track over toes.', muscles: ['legs_glutes'], defaultWorkSec: 45, defaultRestSec: 15, anim: 'squat' },
  { id: 'lib_jump_squat', name: 'Explosive Jump Squats', cue: 'Soft landing directly into next squat.', muscles: ['legs_glutes'], defaultWorkSec: 35, defaultRestSec: 20, anim: 'squat' },
  { id: 'lib_wall_sit', name: 'Wall Sit Hold', cue: 'Thighs parallel to floor, back pressed flat.', muscles: ['legs_glutes', 'core'], defaultWorkSec: 45, defaultRestSec: 15, anim: 'squat' },
  { id: 'lib_lunge', name: 'Alternating Reverse Lunges', cue: 'Step back cleanly, keep front shin vertical.', muscles: ['legs_glutes'], defaultWorkSec: 45, defaultRestSec: 15, anim: 'lunge' },
  { id: 'lib_bulgarian', name: 'Bulgarian Split Squats (Chair)', cue: 'Rear foot on chair/bed, drop back knee down.', muscles: ['legs_glutes'], defaultWorkSec: 40, defaultRestSec: 20, anim: 'lunge' },
  { id: 'lib_calf_raise', name: 'Standing Calf Raises', cue: 'Pause 1 second at top tiptoes, slow lower.', muscles: ['legs_glutes'], defaultWorkSec: 40, defaultRestSec: 10, anim: 'squat' },
  { id: 'lib_plank', name: 'Forearm Plank Hold', cue: 'Squeeze glutes & abs, body in one straight line.', muscles: ['core'], defaultWorkSec: 45, defaultRestSec: 15, anim: 'plank' },
  { id: 'lib_plank_tap', name: 'Plank Shoulder Taps', cue: 'Minimize hip sway while tapping opposite shoulder.', muscles: ['core', 'shoulders'], defaultWorkSec: 40, defaultRestSec: 15, anim: 'plank' },
  { id: 'lib_mountain', name: 'Mountain Climbers', cue: 'Drive knees briskly toward chest, shoulders over wrists.', muscles: ['core', 'shoulders'], defaultWorkSec: 40, defaultRestSec: 20, anim: 'plank' },
  { id: 'lib_leg_raise', name: 'Lying Leg Raises', cue: 'Keep lower back glued to floor, slow lower.', muscles: ['core'], defaultWorkSec: 40, defaultRestSec: 20, anim: 'core_floor' },
  { id: 'lib_bicycle', name: 'Bicycle Crunches', cue: 'Rotate torso slowly, elbow toward opposite knee.', muscles: ['core'], defaultWorkSec: 40, defaultRestSec: 15, anim: 'core_floor' },
  { id: 'lib_glute_bridge', name: 'Glute Bridges', cue: 'Drive through heels, squeeze glutes at top.', muscles: ['legs_glutes', 'back_posture'], defaultWorkSec: 45, defaultRestSec: 15, anim: 'core_floor' },
  { id: 'lib_superman', name: 'Superman Back Hold', cue: 'Lift chest and legs gently, squeeze upper back.', muscles: ['back_posture'], defaultWorkSec: 40, defaultRestSec: 15, anim: 'core_floor' },
  { id: 'lib_jumping_jacks', name: 'Jumping Jacks', cue: 'Light bouncy rhythm, arms reach full overhead.', muscles: ['legs_glutes', 'shoulders'], defaultWorkSec: 40, defaultRestSec: 15, anim: 'jumping' },
  { id: 'lib_high_knees', name: 'High Knees Sprint', cue: 'Drive knees to hip level, pump arms fast.', muscles: ['legs_glutes', 'core'], defaultWorkSec: 35, defaultRestSec: 20, anim: 'jumping' },
  { id: 'lib_burpees', name: 'No-Jump or Full Burpees', cue: 'Drop cleanly, stand tall and reach overhead.', muscles: ['chest_triceps', 'legs_glutes', 'core'], defaultWorkSec: 35, defaultRestSec: 25, anim: 'jumping' },
  { id: 'lib_cat_cow', name: 'Cat-Cow Spine Mobility', cue: 'Sync slow breath with spinal arch & round.', muscles: ['back_posture', 'core'], defaultWorkSec: 45, defaultRestSec: 10, anim: 'stretch' },
  { id: 'lib_neck_chest', name: 'Desk Neck & Chest Stretch', cue: 'Open chest wide, relax shoulders away from ears.', muscles: ['back_posture', 'shoulders'], defaultWorkSec: 45, defaultRestSec: 5, anim: 'stretch' },
];

export function inferExerciseAnimKind(name: string): ExerciseAnimKind {
  const n = name.toLowerCase();
  if (n.includes('pushup') || n.includes('dip')) return 'pushup';
  if (n.includes('plank') || n.includes('mountain')) return 'plank';
  if (n.includes('lunge') || n.includes('split')) return 'lunge';
  if (n.includes('squat') || n.includes('wall sit') || n.includes('calf')) return 'squat';
  if (n.includes('jump') || n.includes('high knee') || n.includes('burpee')) return 'jumping';
  if (n.includes('leg raise') || n.includes('crunch') || n.includes('bridge') || n.includes('superman') || n.includes('y-t-w')) return 'core_floor';
  return 'stretch';
}

/* ================================================================== *
 * 12-WEEK WORKOUT CONSISTENCY HEATMAP & FITNESS BENCHMARK SCORER
 * ================================================================== */
export function computeWorkoutHeatmap(sessions: WorkoutSessionLog[], weeks = 12) {
  const totalDays = weeks * 7;
  const map = new Map<string, { count: number; minutes: number }>();
  for (const s of sessions) {
    const prev = map.get(s.dateKey) || { count: 0, minutes: 0 };
    map.set(s.dateKey, { count: prev.count + 1, minutes: prev.minutes + s.durationMin });
  }
  const cells: Array<{ dateKey: string; count: number; minutes: number }> = [];
  const cursor = new Date();
  cursor.setDate(cursor.getDate() - (totalDays - 1));
  for (let i = 0; i < totalDays; i++) {
    const key = getTodayKey(cursor);
    const stats = map.get(key) || { count: 0, minutes: 0 };
    cells.push({ dateKey: key, count: stats.count, minutes: stats.minutes });
    cursor.setDate(cursor.getDate() + 1);
  }
  return cells;
}

export function computeFitnessBenchmarkScore(params: {
  pushups1Min: number;
  squats1Min: number;
  plankSec: number;
}): { score: number; tier: FitnessBenchmarkEntry['tier'] } {
  const pushPts = Math.min(35, Math.round((Math.max(0, params.pushups1Min) / 45) * 35));
  const squatPts = Math.min(35, Math.round((Math.max(0, params.squats1Min) / 55) * 35));
  const plankPts = Math.min(30, Math.round((Math.max(0, params.plankSec) / 150) * 30));
  const score = Math.min(100, pushPts + squatPts + plankPts);
  const tier: FitnessBenchmarkEntry['tier'] =
    score >= 85 ? 'Beast' : score >= 62 ? 'Athletic' : score >= 38 ? 'Intermediate' : 'Starter';
  return { score, tier };
}
