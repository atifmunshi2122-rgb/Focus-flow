/**
 * Fitness 2.0 — Phase 2: Exercise Academy Engine (100% Deterministic, Zero AI)
 * Manually authored educational exercise profiles reusing NO_GEAR_EXERCISE_LIBRARY.
 * Safety-first: general movement education only, no medical claims.
 */

import {
  NO_GEAR_EXERCISE_LIBRARY,
  type ExerciseAnimKind,
  type MuscleGroup,
  type NoGearExercise,
} from '../homeWorkoutEngine.ts';

export type AcademyCategory =
  | 'upper_body'
  | 'lower_body'
  | 'core'
  | 'full_body'
  | 'cardio'
  | 'mobility'
  | 'stretching'
  | 'balance'
  | 'sports_movement';

export interface AcademyExerciseDetail {
  id: string;
  name: string;
  category: AcademyCategory;
  equipment: string;
  muscles: MuscleGroup[];
  anim: ExerciseAnimKind;
  defaultWorkSec: number;
  defaultRestSec: number;
  description: string;
  startingPosition: string;
  movementSequence: string[];
  breathingGuidance: string;
  commonMistakes: string[];
  safetyNotes: string;
  alternatives: string[];
}

export interface AcademyStore {
  bookmarkedIds: string[];
  recentlyViewedIds: string[];
  notesByExerciseId: Record<string, string>;
  collections: Array<{ id: string; name: string; exerciseIds: string[] }>;
}

const ACADEMY_STORAGE_PREFIX = 'ff_fit2_academy_v1_';

export const ACADEMY_CATEGORIES: Array<{ id: AcademyCategory; label: string }> = [
  { id: 'upper_body', label: 'Upper Body' },
  { id: 'lower_body', label: 'Lower Body' },
  { id: 'core', label: 'Core' },
  { id: 'full_body', label: 'Full Body' },
  { id: 'cardio', label: 'Cardio' },
  { id: 'mobility', label: 'Mobility' },
  { id: 'stretching', label: 'Stretching' },
  { id: 'balance', label: 'Balance' },
  { id: 'sports_movement', label: 'Sports Movement' },
];

function inferCategory(ex: NoGearExercise): AcademyCategory {
  const n = ex.name.toLowerCase();
  if (n.includes('stretch')) return 'stretching';
  if (n.includes('cat-cow') || n.includes('mobility')) return 'mobility';
  if (n.includes('burpee')) return 'full_body';
  if (n.includes('jumping jack') || n.includes('high knee') || n.includes('jump squat')) return 'cardio';
  if (n.includes('bulgarian') || n.includes('lunge')) return 'balance';
  if (ex.muscles.includes('core') && !ex.muscles.includes('legs_glutes')) return 'core';
  if (ex.muscles.includes('legs_glutes')) return 'lower_body';
  if (ex.muscles.includes('chest_triceps') || ex.muscles.includes('shoulders')) return 'upper_body';
  return 'sports_movement';
}

function inferEquipment(ex: NoGearExercise): string {
  const n = ex.name.toLowerCase();
  if (n.includes('chair') || n.includes('bed') || n.includes('desk')) return 'Chair / Sturdy Edge';
  if (n.includes('wall')) return 'Flat Wall';
  return 'No Equipment (Optional Mat)';
}

function buildAuthoredDetail(ex: NoGearExercise): AcademyExerciseDetail {
  const category = inferCategory(ex);
  const equipment = inferEquipment(ex);
  const isFloor = ex.anim === 'pushup' || ex.anim === 'plank' || ex.anim === 'core_floor';
  const isStretch = category === 'stretching' || category === 'mobility';

  return {
    id: ex.id,
    name: ex.name,
    category,
    equipment,
    muscles: ex.muscles,
    anim: ex.anim,
    defaultWorkSec: ex.defaultWorkSec,
    defaultRestSec: ex.defaultRestSec,
    description: `${ex.name}: ${ex.cue}`,
    startingPosition: isFloor
      ? 'Start on a flat, non-slip surface or mat with wrists/shoulders aligned comfortably.'
      : 'Stand tall with feet hip-to-shoulder width apart, soft knees, and relaxed shoulders.',
    movementSequence: isStretch
      ? [
          'Move slowly into the position until you feel a mild, comfortable stretch.',
          'Hold gently without bouncing while keeping your jaw and shoulders relaxed.',
          'Return to center with control and repeat smoothly on both sides if applicable.',
        ]
      : [
          'Brace your midsection lightly before initiating the movement.',
          `Execute the move steadily: ${ex.cue}`,
          'Return to the starting position under control for the next repetition.',
        ],
    breathingGuidance: isStretch
      ? 'Take slow, steady nasal breaths — exhale gently as you relax into the stretch.'
      : 'Exhale during the main effort phase and inhale on the controlled return. Never hold your breath.',
    commonMistakes: isFloor
      ? [
          'Letting the lower back sag or hips drift too high.',
          'Rushing repetitions instead of keeping controlled alignment.',
          'Straining the neck upward instead of keeping a neutral gaze.',
        ]
      : [
          'Moving too fast with shortened range of motion.',
          'Collapsing the torso forward or locking joints hard at the top.',
          'Skipping light warm-up before higher-tempo repetitions.',
        ],
    safetyNotes:
      'General movement education only. Stop immediately if you feel sharp pain, dizziness, numbness, or shortness of breath, and consult a qualified professional if discomfort persists.',
    alternatives: NO_GEAR_EXERCISE_LIBRARY.filter(
      (other) => other.id !== ex.id && other.muscles.some((m) => ex.muscles.includes(m))
    )
      .slice(0, 3)
      .map((other) => other.name),
  };
}

export const ACADEMY_EXERCISES: AcademyExerciseDetail[] =
  NO_GEAR_EXERCISE_LIBRARY.map(buildAuthoredDetail);

export function filterAcademyExercises(
  exercises: AcademyExerciseDetail[],
  params: {
    query?: string;
    category?: AcademyCategory | 'all';
    muscle?: MuscleGroup | 'all';
    equipment?: string | 'all';
    onlyBookmarked?: boolean;
    bookmarkedIds?: string[];
  }
): AcademyExerciseDetail[] {
  const q = (params.query || '').trim().toLowerCase();
  const bookmarks = new Set(params.bookmarkedIds || []);

  return exercises.filter((ex) => {
    if (params.onlyBookmarked && !bookmarks.has(ex.id)) return false;
    if (params.category && params.category !== 'all' && ex.category !== params.category) return false;
    if (params.muscle && params.muscle !== 'all' && !ex.muscles.includes(params.muscle)) return false;
    if (params.equipment && params.equipment !== 'all' && ex.equipment !== params.equipment) return false;
    if (q) {
      const hay = `${ex.name} ${ex.description} ${ex.equipment} ${ex.muscles.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function defaultAcademyStore(): AcademyStore {
  return {
    bookmarkedIds: [],
    recentlyViewedIds: [],
    notesByExerciseId: {},
    collections: [],
  };
}

export function loadAcademyStore(uid?: string | null): AcademyStore {
  if (typeof window === 'undefined') return defaultAcademyStore();
  try {
    const raw = window.localStorage.getItem(`${ACADEMY_STORAGE_PREFIX}${uid || 'guest'}`);
    if (!raw) return defaultAcademyStore();
    const parsed = JSON.parse(raw) as Partial<AcademyStore>;
    return {
      bookmarkedIds: Array.isArray(parsed.bookmarkedIds) ? parsed.bookmarkedIds : [],
      recentlyViewedIds: Array.isArray(parsed.recentlyViewedIds) ? parsed.recentlyViewedIds : [],
      notesByExerciseId:
        parsed.notesByExerciseId && typeof parsed.notesByExerciseId === 'object'
          ? parsed.notesByExerciseId
          : {},
      collections: Array.isArray(parsed.collections) ? parsed.collections : [],
    };
  } catch {
    return defaultAcademyStore();
  }
}

export function saveAcademyStore(uid: string | null | undefined, store: AcademyStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${ACADEMY_STORAGE_PREFIX}${uid || 'guest'}`, JSON.stringify(store));
  } catch {
    // ignore storage errors
  }
}
