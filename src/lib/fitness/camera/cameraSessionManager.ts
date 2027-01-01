import {
  EXERCISE_DETECTOR_REGISTRY,
  type CameraExerciseId,
} from './exerciseDetectorRegistry.ts';
import type { CustomExerciseProfile } from './customMovementRecognizer.ts';
import type { WorkoutExerciseEntry } from '../../fitnessEngine.ts';
import type { WorkoutCameraAnalyticsSummary } from './movementQualityEngine.ts';

export type AnyCameraExerciseId = CameraExerciseId | string;

export interface PerExerciseProgress {
  exerciseId: AnyCameraExerciseId;
  name: string;
  mode: 'reps' | 'isometric';
  targetReps: number;
  targetSeconds: number;
  targetSets: number;
  completedSets: number;
  totalReps: number;
  totalHoldSeconds: number;
  completed: boolean;
}

export interface CameraWorkoutExerciseSnapshot {
  exerciseId: AnyCameraExerciseId;
  name: string;
  mode: 'reps' | 'isometric';
  completedSets: number;
  totalReps: number;
  holdSeconds: number;
}

export interface CameraWorkoutCompletionPayload {
  exerciseId: AnyCameraExerciseId;
  exerciseName: string;
  completedSets: number;
  totalReps: number;
  holdSeconds: number;
  durationMinutes: number;
  formNote: string;
  exercises: CameraWorkoutExerciseSnapshot[];
  cameraAnalytics?: WorkoutCameraAnalyticsSummary;
}

export function createInitialExerciseProgress(
  id: AnyCameraExerciseId,
  customProfile?: CustomExerciseProfile
): PerExerciseProgress {
  if (customProfile) {
    return {
      exerciseId: customProfile.id,
      name: customProfile.name,
      mode: customProfile.mode,
      targetReps: customProfile.targetReps,
      targetSeconds: customProfile.targetSeconds,
      targetSets: customProfile.targetSets,
      completedSets: 0,
      totalReps: 0,
      totalHoldSeconds: 0,
      completed: false,
    };
  }
  const rule = EXERCISE_DETECTOR_REGISTRY[id as CameraExerciseId];
  return {
    exerciseId: id,
    name: rule.name,
    mode: rule.mode,
    targetReps: rule.defaultTargetReps,
    targetSeconds: rule.defaultTargetSeconds ?? 45,
    targetSets: rule.defaultSets,
    completedSets: 0,
    totalReps: 0,
    totalHoldSeconds: 0,
    completed: false,
  };
}

export function createInitialSessionProgressMap(
  customProfiles: CustomExerciseProfile[] = []
): Record<string, PerExerciseProgress> {
  const map: Record<string, PerExerciseProgress> = {};
  for (const id of Object.keys(EXERCISE_DETECTOR_REGISTRY) as CameraExerciseId[]) {
    map[id] = createInitialExerciseProgress(id);
  }
  for (const cp of customProfiles) {
    if (cp.status === 'Validated') {
      map[cp.id] = createInitialExerciseProgress(cp.id, cp);
    }
  }
  return map;
}

export function isSetActivityValid(
  mode: 'reps' | 'isometric',
  reps: number,
  holdSeconds: number
): boolean {
  if (mode === 'isometric') {
    return Number.isFinite(holdSeconds) && holdSeconds > 0;
  }
  return Number.isFinite(reps) && reps > 0;
}

/**
 * Records a completed set into the per-exercise progress map if and only if
 * the current set has positive activity (reps > 0 or holdSeconds > 0).
 */
export function recordCompletedSetInMap(
  map: Record<string, PerExerciseProgress>,
  exerciseId: AnyCameraExerciseId,
  liveReps: number,
  liveHoldSeconds: number,
  customProfile?: CustomExerciseProfile
): {
  valid: boolean;
  nextMap: Record<string, PerExerciseProgress>;
  updatedProgress: PerExerciseProgress;
} {
  const cur = map[exerciseId] ?? createInitialExerciseProgress(exerciseId, customProfile);
  const safeReps = Number.isFinite(liveReps) && liveReps > 0 ? Math.floor(liveReps) : 0;
  const safeHold =
    Number.isFinite(liveHoldSeconds) && liveHoldSeconds > 0 ? Math.floor(liveHoldSeconds) : 0;

  if (!isSetActivityValid(cur.mode, safeReps, safeHold)) {
    return { valid: false, nextMap: map, updatedProgress: cur };
  }

  const nextSets = cur.completedSets + 1;
  const updated: PerExerciseProgress = {
    ...cur,
    completedSets: nextSets,
    totalReps: cur.mode === 'reps' ? cur.totalReps + safeReps : cur.totalReps,
    totalHoldSeconds:
      cur.mode === 'isometric' ? cur.totalHoldSeconds + safeHold : cur.totalHoldSeconds,
    completed: nextSets >= cur.targetSets,
  };

  return {
    valid: true,
    nextMap: {
      ...map,
      [exerciseId]: updated,
    },
    updatedProgress: updated,
  };
}

/**
 * Builds an immutable workout snapshot from per-exercise progress plus any
 * unsubmitted live activity for the active exercise (used on Finish Early).
 * Must be called BEFORE resetting counters.
 */
export function buildImmutableWorkoutSnapshot(params: {
  progressMap: Record<string, PerExerciseProgress>;
  activeExerciseId: AnyCameraExerciseId;
  uncommittedLiveReps?: number;
  uncommittedLiveHoldSeconds?: number;
  elapsedSeconds: number;
  formNote: string;
  cameraAnalytics?: WorkoutCameraAnalyticsSummary;
}): CameraWorkoutCompletionPayload | null {
  const {
    progressMap,
    activeExerciseId,
    uncommittedLiveReps = 0,
    uncommittedLiveHoldSeconds = 0,
    elapsedSeconds,
    formNote,
    cameraAnalytics,
  } = params;

  const exercises: CameraWorkoutExerciseSnapshot[] = [];

  for (const id of Object.keys(progressMap) as CameraExerciseId[]) {
    const p = progressMap[id];
    const isCurrent = id === activeExerciseId;
    const extraReps =
      isCurrent && p.mode === 'reps' && Number.isFinite(uncommittedLiveReps) && uncommittedLiveReps > 0
        ? Math.floor(uncommittedLiveReps)
        : 0;
    const extraHold =
      isCurrent &&
      p.mode === 'isometric' &&
      Number.isFinite(uncommittedLiveHoldSeconds) &&
      uncommittedLiveHoldSeconds > 0
        ? Math.floor(uncommittedLiveHoldSeconds)
        : 0;

    const totalReps = p.totalReps + extraReps;
    const holdSeconds = p.totalHoldSeconds + extraHold;
    const sets = Math.max(
      p.completedSets,
      extraReps > 0 || extraHold > 0 ? p.completedSets + 1 : 0
    );

    const hasValidActivity =
      p.mode === 'isometric' ? holdSeconds > 0 && sets > 0 : totalReps > 0 && sets > 0;

    if (hasValidActivity) {
      exercises.push({
        exerciseId: p.exerciseId,
        name: p.name,
        mode: p.mode,
        completedSets: sets,
        totalReps: p.mode === 'reps' ? totalReps : 0,
        holdSeconds: p.mode === 'isometric' ? holdSeconds : 0,
      });
    }
  }

  if (exercises.length === 0) return null;

  const activeEntry =
    exercises.find((e) => e.exerciseId === activeExerciseId) ?? exercises[exercises.length - 1];

  return {
    exerciseId: activeEntry.exerciseId,
    exerciseName: activeEntry.name,
    completedSets: activeEntry.completedSets,
    totalReps: activeEntry.totalReps,
    holdSeconds: activeEntry.holdSeconds,
    durationMinutes: Math.max(1, Math.round(Math.max(1, elapsedSeconds) / 60)),
    formNote,
    exercises,
    ...(cameraAnalytics ? { cameraAnalytics } : {}),
  };
}

/**
 * Authoritative reward/persistence boundary validator.
 * Rejects zero-rep, negative, or missing-activity payloads and preserves
 * isometric holdSeconds separately from repetitions.
 */
export function buildValidatedWorkoutExercises(
  payload: Partial<CameraWorkoutCompletionPayload> | null | undefined,
  nowMs = Date.now()
): WorkoutExerciseEntry[] {
  if (!payload) return [];

  if (Array.isArray(payload.exercises) && payload.exercises.length > 0) {
    const out: WorkoutExerciseEntry[] = [];
    payload.exercises.forEach((ex, idx) => {
      const sets = Number.isFinite(ex.completedSets) ? Math.floor(ex.completedSets) : 0;
      if (sets <= 0) return;

      if (ex.mode === 'isometric') {
        const hold = Number.isFinite(ex.holdSeconds) ? Math.floor(ex.holdSeconds) : 0;
        if (hold <= 0) return;
        out.push({
          id: `ex_cam_${nowMs}_${idx}`,
          name: `${ex.name} (${hold}s hold)`,
          sets,
          reps: 0,
          holdSeconds: hold,
          weightKg: 0,
        });
      } else {
        const totalReps = Number.isFinite(ex.totalReps) ? Math.floor(ex.totalReps) : 0;
        if (totalReps <= 0) return;
        out.push({
          id: `ex_cam_${nowMs}_${idx}`,
          name: ex.name,
          sets,
          reps: totalReps,
          weightKg: 0,
        });
      }
    });
    return out;
  }

  // Fallback for legacy single-exercise payload shape (never clamp 0 to 1)
  const sets =
    typeof payload.completedSets === 'number' && Number.isFinite(payload.completedSets)
      ? Math.floor(payload.completedSets)
      : 0;
  if (sets <= 0) return [];

  const hold =
    typeof payload.holdSeconds === 'number' && Number.isFinite(payload.holdSeconds)
      ? Math.floor(payload.holdSeconds)
      : 0;
  const totalReps =
    typeof payload.totalReps === 'number' && Number.isFinite(payload.totalReps)
      ? Math.floor(payload.totalReps)
      : 0;

  if (hold > 0 && totalReps <= 0) {
    return [
      {
        id: `ex_cam_${nowMs}`,
        name: `${payload.exerciseName || 'Isometric Hold'} (${hold}s hold)`,
        sets,
        reps: 0,
        holdSeconds: hold,
        weightKg: 0,
      },
    ];
  }

  if (totalReps <= 0) return [];

  return [
    {
      id: `ex_cam_${nowMs}`,
      name: payload.exerciseName || 'Camera Exercise',
      sets,
      reps: totalReps,
      weightKg: 0,
    },
  ];
}
