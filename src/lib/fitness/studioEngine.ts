/**
 * Fitness 2.0 — Phase 1: Smart Workout Studio Engine (100% Deterministic, Zero AI)
 * Filters existing HomeWorkoutRoutine items by environment, equipment, and duration,
 * computes exact duration from steps, and guarantees idempotent session recording.
 */

import {
  HOME_ROUTINES,
  type HomeWorkoutRoutine,
  type RoutineStep,
} from '../homeWorkoutEngine.ts';

export type WorkoutEnvironment =
  | 'home'
  | 'hostel_room'
  | 'outdoor'
  | 'open_space'
  | 'minimal_equipment';

export type EquipmentOption =
  | 'none'
  | 'yoga_mat'
  | 'resistance_band'
  | 'dumbbells'
  | 'chair'
  | 'pullup_bar'
  | 'jump_rope'
  | 'custom';

export interface StudioEnvironmentMeta {
  id: WorkoutEnvironment;
  label: string;
  description: string;
  supportedEquipment: EquipmentOption[];
}

export const STUDIO_ENVIRONMENTS: StudioEnvironmentMeta[] = [
  {
    id: 'home',
    label: 'Home',
    description: 'Comfortable floor space with optional mat, chair, or dumbbells.',
    supportedEquipment: ['none', 'yoga_mat', 'resistance_band', 'dumbbells', 'chair', 'pullup_bar', 'jump_rope', 'custom'],
  },
  {
    id: 'hostel_room',
    label: 'Hostel Room',
    description: 'Compact quiet space near bed/desk — low-impact friendly.',
    supportedEquipment: ['none', 'yoga_mat', 'resistance_band', 'chair', 'custom'],
  },
  {
    id: 'outdoor',
    label: 'Outdoor',
    description: 'Park, terrace, or courtyard with open air.',
    supportedEquipment: ['none', 'yoga_mat', 'resistance_band', 'jump_rope', 'pullup_bar', 'custom'],
  },
  {
    id: 'open_space',
    label: 'Open Space',
    description: 'Unrestricted movement area for dynamic circuits.',
    supportedEquipment: ['none', 'yoga_mat', 'resistance_band', 'dumbbells', 'jump_rope', 'custom'],
  },
  {
    id: 'minimal_equipment',
    label: 'Minimal Equipment',
    description: 'Bodyweight, mat, or a single resistance band only.',
    supportedEquipment: ['none', 'yoga_mat', 'resistance_band', 'chair'],
  },
];

export const EQUIPMENT_OPTIONS: Array<{ id: EquipmentOption; label: string }> = [
  { id: 'none', label: 'No Equipment' },
  { id: 'yoga_mat', label: 'Yoga Mat' },
  { id: 'resistance_band', label: 'Resistance Band' },
  { id: 'dumbbells', label: 'Dumbbells' },
  { id: 'chair', label: 'Chair / Bed Edge' },
  { id: 'pullup_bar', label: 'Pull-up Bar' },
  { id: 'jump_rope', label: 'Jump Rope' },
];

export interface StudioSessionConfig {
  environment: WorkoutEnvironment;
  equipment: EquipmentOption[];
  customEquipmentLabel?: string;
  maxDurationMin: number;
  intensityFilter: 'all' | HomeWorkoutRoutine['intensity'];
  includeWarmup: boolean;
  includeCooldown: boolean;
}

export interface StudioSessionRecord {
  id: string;
  idempotencyKey: string;
  routineId: string;
  routineTitle: string;
  environment: WorkoutEnvironment;
  equipment: EquipmentOption[];
  completedExercises: string[];
  skippedExercises: string[];
  actualDurationSec: number;
  status: 'completed' | 'partial';
  notes: string;
  completedAt: string; // ISO
  dateKey: string;     // YYYY-MM-DD
}

export interface StudioStore {
  config: StudioSessionConfig;
  history: StudioSessionRecord[];
  recordedKeys: string[];
}

const STUDIO_STORAGE_PREFIX = 'ff_fit2_studio_v1_';

export const DEFAULT_STUDIO_CONFIG: StudioSessionConfig = {
  environment: 'home',
  equipment: ['none'],
  maxDurationMin: 20,
  intensityFilter: 'all',
  includeWarmup: true,
  includeCooldown: true,
};

export function defaultStudioStore(): StudioStore {
  return {
    config: { ...DEFAULT_STUDIO_CONFIG },
    history: [],
    recordedKeys: [],
  };
}

export function loadStudioStore(uid?: string | null): StudioStore {
  if (typeof window === 'undefined') return defaultStudioStore();
  try {
    const raw = window.localStorage.getItem(`${STUDIO_STORAGE_PREFIX}${uid || 'guest'}`);
    if (!raw) return defaultStudioStore();
    const parsed = JSON.parse(raw) as Partial<StudioStore>;
    const defaults = defaultStudioStore();
    return {
      config: {
        ...defaults.config,
        ...(parsed.config || {}),
        equipment: Array.isArray(parsed.config?.equipment) && parsed.config.equipment.length > 0
          ? parsed.config.equipment
          : ['none'],
      },
      history: Array.isArray(parsed.history) ? parsed.history : [],
      recordedKeys: Array.isArray(parsed.recordedKeys) ? parsed.recordedKeys : [],
    };
  } catch {
    return defaultStudioStore();
  }
}

export function saveStudioStore(uid: string | null | undefined, store: StudioStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STUDIO_STORAGE_PREFIX}${uid || 'guest'}`, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}

/** Infer required equipment deterministically from a routine's step names. */
export function inferRoutineEquipment(routine: HomeWorkoutRoutine): EquipmentOption[] {
  const req = new Set<EquipmentOption>();
  const text = routine.steps.map((s) => `${s.name} ${s.cue}`).join(' ').toLowerCase();
  if (text.includes('chair') || text.includes('bulgarian') || text.includes('bed/desk') || text.includes('dips')) {
    req.add('chair');
  }
  if (text.includes('dumbbell')) req.add('dumbbells');
  if (text.includes('pull-up') || text.includes('pullup')) req.add('pullup_bar');
  if (text.includes('jump rope')) req.add('jump_rope');
  if (text.includes('band')) req.add('resistance_band');
  if (req.size === 0) req.add('none');
  return Array.from(req);
}

/** Exact duration calculated strictly from routine steps (+ optional warmup/cooldown). */
export function calculateRoutineDurationSec(
  steps: RoutineStep[],
  includeWarmup = false,
  includeCooldown = false
): number {
  const coreSec = steps.reduce(
    (sum, st) => sum + Math.max(0, st.workSec) + Math.max(0, st.restSec),
    0
  );
  const warmupSec = includeWarmup ? 60 : 0;
  const cooldownSec = includeCooldown ? 60 : 0;
  return coreSec + warmupSec + cooldownSec;
}

export function buildStudioRoutine(
  base: HomeWorkoutRoutine,
  includeWarmup: boolean,
  includeCooldown: boolean
): HomeWorkoutRoutine {
  const steps: RoutineStep[] = [...base.steps];
  if (includeWarmup) {
    steps.unshift({
      id: `${base.id}_warmup`,
      name: 'Gentle Joint Warm-Up',
      workSec: 45,
      restSec: 15,
      cue: 'Roll shoulders, wrists, ankles, and march in place gently.',
      muscles: ['shoulders', 'legs_glutes'],
    });
  }
  if (includeCooldown) {
    steps.push({
      id: `${base.id}_cooldown`,
      name: 'Slow Cool-Down Stretch',
      workSec: 50,
      restSec: 10,
      cue: 'Deep nasal breathing, gentle hamstring and chest stretch. Stop if dizzy.',
      muscles: ['back_posture', 'legs_glutes'],
    });
  }
  const totalSec = calculateRoutineDurationSec(steps, false, false);
  return {
    ...base,
    durationMin: Math.max(1, Math.round(totalSec / 60)),
    steps,
  };
}

export function filterStudioRoutines(
  routines: HomeWorkoutRoutine[],
  config: StudioSessionConfig
): HomeWorkoutRoutine[] {
  const envMeta = STUDIO_ENVIRONMENTS.find((e) => e.id === config.environment);
  const effectiveEquipment = new Set<EquipmentOption>(
    config.equipment.filter((eq) => !envMeta || envMeta.supportedEquipment.includes(eq))
  );
  effectiveEquipment.add('none');

  const source = routines.length > 0 ? routines : HOME_ROUTINES;

  return source.filter((r) => {
    if (config.intensityFilter !== 'all' && r.intensity !== config.intensityFilter) {
      return false;
    }
    const totalSec = calculateRoutineDurationSec(r.steps, config.includeWarmup, config.includeCooldown);
    const estMin = Math.ceil(totalSec / 60);
    if (estMin > config.maxDurationMin) {
      return false;
    }
    const reqEquip = inferRoutineEquipment(r);
    if (!reqEquip.every((eq) => eq === 'none' || effectiveEquipment.has(eq))) {
      return false;
    }
    // Hostel room avoids high-jump HIIT unless user specifically selects HIIT
    if (config.environment === 'hostel_room' && config.intensityFilter === 'all') {
      const hasHighJump = r.steps.some((s) => /burpee|jump squat/i.test(s.name));
      if (hasHighJump) return false;
    }
    return true;
  });
}

/** Idempotent session recorder: never inserts the same idempotencyKey twice. */
export function recordStudioSession(
  store: StudioStore,
  record: StudioSessionRecord
): { store: StudioStore; added: boolean } {
  if (store.recordedKeys.includes(record.idempotencyKey)) {
    return { store, added: false };
  }
  return {
    added: true,
    store: {
      ...store,
      history: [record, ...store.history].slice(0, 150),
      recordedKeys: [...store.recordedKeys, record.idempotencyKey].slice(-300),
    },
  };
}
