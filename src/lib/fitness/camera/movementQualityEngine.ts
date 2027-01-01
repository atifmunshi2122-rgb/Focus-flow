import {
  POSE_LANDMARKS,
  calculateHybridJointAngle,
  isValidLandmark,
  type PoseLandmark,
} from './poseGeometry.ts';
import type { CameraExerciseId } from './exerciseDetectorRegistry.ts';
import type { AdaptivePerformanceSnapshot } from './adaptivePerformanceScheduler.ts';

export type MovementTempoLabel = 'controlled' | 'moderate' | 'fast' | 'slow' | 'unknown';

export interface MovementQualityIndicator {
  code: string;
  label: string;
  status: 'good' | 'caution' | 'limited';
  detail: string;
}

export interface RepPerformanceRecord {
  exerciseId: string;
  isCustom: boolean;
  repNumber: number;
  startedAtMs: number;
  completedAtMs: number;
  durationMs: number;
  eccentricMs: number | null;
  concentricMs: number | null;
  romMin: number | null;
  romMax: number | null;
  romPct: number | null;
  tempoLabel: MovementTempoLabel;
  tempoRatio: string | null;
  landmarkReliability: number | null;
  leftRightSymmetryPct: number | null;
  postureStabilityScore: number | null;
  qualityScore: number | null;
  indicators: MovementQualityIndicator[];
}

export interface IsometricHoldInterval {
  exerciseId: string;
  isCustom: boolean;
  intervalNumber: number;
  startedAtMs: number;
  endedAtMs: number;
  durationMs: number;
  avgAlignmentValue: number | null;
  postureStabilityScore: number | null;
  landmarkReliability: number | null;
  interruptedBy: 'alignment_lost' | 'tracking_lost' | 'paused' | 'completed';
}

export interface ExerciseAnalyticsSummary {
  exerciseId: string;
  exerciseName: string;
  isCustom: boolean;
  validated: boolean;
  mode: 'reps' | 'isometric';
  totalValidReps: number;
  totalValidHoldSeconds: number;
  holdIntervalCount: number;
  holdInterruptions: number;
  avgMovementDurationMs: number | null;
  avgEccentricMs: number | null;
  avgConcentricMs: number | null;
  avgRomPct: number | null;
  romConsistencyPct: number | null;
  repToRepVariationMs: number | null;
  avgSymmetryPct: number | null;
  avgPostureStabilityPct: number | null;
  avgLandmarkReliabilityPct: number | null;
  avgQualityScore: number | null;
  qualityTrend: 'improving' | 'stable' | 'declining' | 'insufficient_data';
  detectionInterruptions: number;
  rejectedJumpFrames: number;
  unstableLandmarkFrames: number;
  repRecords: RepPerformanceRecord[];
  holdIntervals: IsometricHoldInterval[];
}

export interface WorkoutCameraAnalyticsSummary {
  schemaVersion: 1;
  capturedAt: string;
  totalValidReps: number;
  totalValidHoldSeconds: number;
  avgMovementDurationMs: number | null;
  romConsistencyPct: number | null;
  trackingReliabilityPct: number | null;
  detectionInterruptions: number;
  qualityTrend: 'improving' | 'stable' | 'declining' | 'insufficient_data';
  exercises: ExerciseAnalyticsSummary[];
  performanceTelemetry: AdaptivePerformanceSnapshot | null;
}

interface ExerciseQualityRule {
  targetRomPct: number;
  idealDurationMinMs: number;
  idealDurationMaxMs: number;
  fastCutoffMs: number;
  slowCutoffMs: number;
  bilateralTriplets?: {
    left: [number, number, number];
    right: [number, number, number];
  };
  stabilityMode: 'torso_line' | 'upright_torso' | 'shoulder_anchor' | 'body_line' | 'none';
  romCue: string;
  tempoCue: string;
  stabilityCue: string;
}

const EXERCISE_QUALITY_RULES: Record<CameraExerciseId, ExerciseQualityRule> = {
  squat: {
    targetRomPct: 80,
    idealDurationMinMs: 1300,
    idealDurationMaxMs: 4200,
    fastCutoffMs: 950,
    slowCutoffMs: 5500,
    bilateralTriplets: {
      left: [POSE_LANDMARKS.LEFT_HIP, POSE_LANDMARKS.LEFT_KNEE, POSE_LANDMARKS.LEFT_ANKLE],
      right: [POSE_LANDMARKS.RIGHT_HIP, POSE_LANDMARKS.RIGHT_KNEE, POSE_LANDMARKS.RIGHT_ANKLE],
    },
    stabilityMode: 'upright_torso',
    romCue: 'Aim for consistent squat depth across repetitions.',
    tempoCue: 'Control the lowering phase before driving back up.',
    stabilityCue: 'Keep chest stacked over midfoot throughout the descent.',
  },
  pushup: {
    targetRomPct: 78,
    idealDurationMinMs: 1100,
    idealDurationMaxMs: 3800,
    fastCutoffMs: 800,
    slowCutoffMs: 5000,
    bilateralTriplets: {
      left: [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_ELBOW, POSE_LANDMARKS.LEFT_WRIST],
      right: [POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_ELBOW, POSE_LANDMARKS.RIGHT_WRIST],
    },
    stabilityMode: 'body_line',
    romCue: 'Lower chest consistently toward elbow depth before pressing up.',
    tempoCue: 'Avoid bouncing at the bottom; keep a steady push-up cadence.',
    stabilityCue: 'Maintain a straight shoulder-to-ankle line without hip sag.',
  },
  situp: {
    targetRomPct: 75,
    idealDurationMinMs: 1100,
    idealDurationMaxMs: 3800,
    fastCutoffMs: 750,
    slowCutoffMs: 5200,
    stabilityMode: 'torso_line',
    romCue: 'Complete the full torso rise and controlled return.',
    tempoCue: 'Use steady tempo rather than rushing the descent.',
    stabilityCue: 'Keep movement smooth through the core range.',
  },
  plank: {
    targetRomPct: 80,
    idealDurationMinMs: 5000,
    idealDurationMaxMs: 120000,
    fastCutoffMs: 1000,
    slowCutoffMs: 180000,
    stabilityMode: 'body_line',
    romCue: 'Hold steady shoulder-hip-ankle alignment.',
    tempoCue: 'Maintain calm breathing and steady hold posture.',
    stabilityCue: 'Keep hips level to avoid sagging or piking.',
  },
  lunge: {
    targetRomPct: 78,
    idealDurationMinMs: 1300,
    idealDurationMaxMs: 4400,
    fastCutoffMs: 900,
    slowCutoffMs: 5600,
    stabilityMode: 'upright_torso',
    romCue: 'Lower smoothly toward a consistent knee-bend depth.',
    tempoCue: 'Control both the drop and return step.',
    stabilityCue: 'Keep torso upright and balanced between repetitions.',
  },
  jumping_jack: {
    targetRomPct: 75,
    idealDurationMinMs: 450,
    idealDurationMaxMs: 1700,
    fastCutoffMs: 380,
    slowCutoffMs: 2500,
    bilateralTriplets: {
      left: [POSE_LANDMARKS.LEFT_HIP, POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_ELBOW],
      right: [POSE_LANDMARKS.RIGHT_HIP, POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_ELBOW],
    },
    stabilityMode: 'upright_torso',
    romCue: 'Raise arms fully overhead and coordinate foot spread.',
    tempoCue: 'Maintain a crisp, rhythmic cardio cadence.',
    stabilityCue: 'Keep torso centered while jumping.',
  },
  bicep_curl: {
    targetRomPct: 80,
    idealDurationMinMs: 1200,
    idealDurationMaxMs: 4200,
    fastCutoffMs: 850,
    slowCutoffMs: 5500,
    bilateralTriplets: {
      left: [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_ELBOW, POSE_LANDMARKS.LEFT_WRIST],
      right: [POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_ELBOW, POSE_LANDMARKS.RIGHT_WRIST],
    },
    stabilityMode: 'shoulder_anchor',
    romCue: 'Extend fully at the bottom and curl cleanly to the top.',
    tempoCue: 'Control the lowering phase rather than letting arms drop.',
    stabilityCue: 'Keep upper arms steady near your torso with minimal swing.',
  },
  shoulder_press: {
    targetRomPct: 80,
    idealDurationMinMs: 1200,
    idealDurationMaxMs: 4200,
    fastCutoffMs: 850,
    slowCutoffMs: 5500,
    bilateralTriplets: {
      left: [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_ELBOW, POSE_LANDMARKS.LEFT_WRIST],
      right: [POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_ELBOW, POSE_LANDMARKS.RIGHT_WRIST],
    },
    stabilityMode: 'upright_torso',
    romCue: 'Press smoothly to overhead extension and lower to shoulder height.',
    tempoCue: 'Use steady pressing and lowering speed.',
    stabilityCue: 'Keep trunk steady and avoid excessive backward lean.',
  },
};

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

function stdDev(values: number[]): number | null {
  if (values.length < 2) return null;
  const avg = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - avg) * (v - avg), 0) / values.length;
  return Math.sqrt(variance);
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function landmarksVisible(landmarks: PoseLandmark[], indices: number[], minVis = 0.6): boolean {
  return indices.every((idx) => {
    const lm = landmarks[idx];
    return isValidLandmark(lm) && (lm.visibility ?? 1) >= minVis;
  });
}

/**
 * Computes bilateral left/right symmetry (0..100) only when BOTH sides have
 * reliable landmark visibility (>= 0.6). Returns null if landmarks are unreliable
 * or the exercise does not have bilateral symmetry triplets.
 */
export function computeBilateralSymmetryPct(
  exerciseId: string,
  landmarks: PoseLandmark[],
  worldLandmarks?: PoseLandmark[] | null
): number | null {
  const rule = EXERCISE_QUALITY_RULES[exerciseId as CameraExerciseId];
  const triplets = rule?.bilateralTriplets;
  if (!triplets) return null;

  const { left, right } = triplets;
  if (
    !landmarksVisible(landmarks, [...left], 0.6) ||
    !landmarksVisible(landmarks, [...right], 0.6)
  ) {
    return null;
  }

  const leftAngle = calculateHybridJointAngle(landmarks, worldLandmarks, left[0], left[1], left[2]);
  const rightAngle = calculateHybridJointAngle(
    landmarks,
    worldLandmarks,
    right[0],
    right[1],
    right[2]
  );
  if (leftAngle === null || rightAngle === null) return null;

  const diff = Math.abs(leftAngle - rightAngle);
  // 0° diff => 100%, 45°+ diff => 0%
  return Math.max(0, Math.min(100, Math.round(100 - (diff / 45) * 100)));
}

/**
 * Computes a frame-level posture stability signal (0..100) specific to the
 * exercise's biomechanical posture requirement, or null if required landmarks are unreliable.
 */
export function computeFramePostureStability(
  exerciseId: string,
  landmarks: PoseLandmark[],
  secondaryValue?: number | null
): number | null {
  const rule = EXERCISE_QUALITY_RULES[exerciseId as CameraExerciseId];
  const mode = rule?.stabilityMode ?? 'none';
  if (mode === 'none') return null;

  if (mode === 'body_line') {
    if (typeof secondaryValue === 'number' && Number.isFinite(secondaryValue)) {
      // Ideal body line ~175°; deviations below 145° reduce score
      const deviation = Math.abs(175 - secondaryValue);
      return Math.max(0, Math.min(100, Math.round(100 - (deviation / 45) * 100)));
    }
    return null;
  }

  const shL = landmarks[POSE_LANDMARKS.LEFT_SHOULDER];
  const shR = landmarks[POSE_LANDMARKS.RIGHT_SHOULDER];
  const hipL = landmarks[POSE_LANDMARKS.LEFT_HIP];
  const hipR = landmarks[POSE_LANDMARKS.RIGHT_HIP];

  if (mode === 'upright_torso' || mode === 'torso_line') {
    const useLeft = isValidLandmark(shL) && isValidLandmark(hipL) && (shL.visibility ?? 1) >= 0.55;
    const useRight = isValidLandmark(shR) && isValidLandmark(hipR) && (shR.visibility ?? 1) >= 0.55;
    if (!useLeft && !useRight) return null;
    const sh = useLeft ? shL : shR;
    const hip = useLeft ? hipL : hipR;
    const dx = Math.abs(sh.x - hip.x);
    const dy = Math.max(0.05, Math.abs(hip.y - sh.y));
    const leanRatio = dx / dy;
    // Slight athletic forward lean (~0.25) is normal; excessive lean (>0.9) reduces stability score
    const excess = Math.max(0, leanRatio - 0.35);
    return Math.max(0, Math.min(100, Math.round(100 - excess * 110)));
  }

  if (mode === 'shoulder_anchor') {
    const elL = landmarks[POSE_LANDMARKS.LEFT_ELBOW];
    const elR = landmarks[POSE_LANDMARKS.RIGHT_ELBOW];
    const useLeft =
      isValidLandmark(shL) && isValidLandmark(elL) && (shL.visibility ?? 1) >= 0.55 && (elL.visibility ?? 1) >= 0.55;
    const useRight =
      isValidLandmark(shR) && isValidLandmark(elR) && (shR.visibility ?? 1) >= 0.55 && (elR.visibility ?? 1) >= 0.55;
    if (!useLeft && !useRight) return null;
    const sh = useLeft ? shL : shR;
    const el = useLeft ? elL : elR;
    const horizontalSwing = Math.abs(el.x - sh.x);
    return Math.max(0, Math.min(100, Math.round(100 - Math.max(0, horizontalSwing - 0.08) * 320)));
  }

  return null;
}

export function classifyTempo(
  exerciseId: string,
  durationMs: number,
  customTemplateDurationMs?: number | null
): MovementTempoLabel {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 'unknown';
  const rule = EXERCISE_QUALITY_RULES[exerciseId as CameraExerciseId];
  if (rule) {
    if (durationMs < rule.fastCutoffMs) return 'fast';
    if (durationMs > rule.slowCutoffMs) return 'slow';
    if (durationMs >= rule.idealDurationMinMs && durationMs <= rule.idealDurationMaxMs) {
      return 'controlled';
    }
    return 'moderate';
  }
  if (customTemplateDurationMs && customTemplateDurationMs > 0) {
    const ratio = durationMs / customTemplateDurationMs;
    if (ratio < 0.65) return 'fast';
    if (ratio > 1.65) return 'slow';
    if (ratio >= 0.8 && ratio <= 1.35) return 'controlled';
    return 'moderate';
  }
  return durationMs < 750 ? 'fast' : durationMs > 4800 ? 'slow' : 'controlled';
}

export function computeQualityTrend(
  scores: number[]
): 'improving' | 'stable' | 'declining' | 'insufficient_data' {
  if (scores.length < 4) return 'insufficient_data';
  const mid = Math.floor(scores.length / 2);
  const firstHalf = mean(scores.slice(0, mid));
  const secondHalf = mean(scores.slice(mid));
  if (firstHalf === null || secondHalf === null) return 'insufficient_data';
  const delta = secondHalf - firstHalf;
  if (delta >= 4) return 'improving';
  if (delta <= -4) return 'declining';
  return 'stable';
}

interface CycleAccumulator {
  symmetrySamples: number[];
  stabilitySamples: number[];
  reliabilitySamples: number[];
}

interface ExerciseTrackerState {
  exerciseId: string;
  exerciseName: string;
  isCustom: boolean;
  validated: boolean;
  mode: 'reps' | 'isometric';
  customTemplateDurationMs: number | null;
  cycle: CycleAccumulator;
  repRecords: RepPerformanceRecord[];
  holdIntervals: IsometricHoldInterval[];
  detectionInterruptions: number;
  rejectedJumpFrames: number;
  unstableLandmarkFrames: number;
}

const MAX_REP_RECORDS_PER_EXERCISE = 200;
const MAX_HOLD_INTERVALS_PER_EXERCISE = 100;

/**
 * Per-session movement quality & rep-by-rep performance collector.
 * Supports all built-in exercises and validated custom exercises via the same interface.
 * Unvalidated custom exercises never receive fabricated quality scores.
 */
export class MovementQualitySessionTracker {
  private trackers = new Map<string, ExerciseTrackerState>();

  reset(): void {
    this.trackers.clear();
  }

  resetExercise(exerciseId: string): void {
    const existing = this.trackers.get(exerciseId);
    if (!existing) return;
    existing.cycle = { symmetrySamples: [], stabilitySamples: [], reliabilitySamples: [] };
    existing.repRecords = [];
    existing.holdIntervals = [];
  }

  /** Resets only the in-progress cycle accumulators between sets, preserving completed session reps/holds. */
  resetExerciseCycle(exerciseId: string): void {
    const existing = this.trackers.get(exerciseId);
    if (!existing) return;
    existing.cycle = { symmetrySamples: [], stabilitySamples: [], reliabilitySamples: [] };
  }

  private getOrCreate(params: {
    exerciseId: string;
    exerciseName: string;
    isCustom: boolean;
    validated: boolean;
    mode: 'reps' | 'isometric';
    customTemplateDurationMs?: number | null;
  }): ExerciseTrackerState {
    let st = this.trackers.get(params.exerciseId);
    if (!st) {
      st = {
        exerciseId: params.exerciseId,
        exerciseName: params.exerciseName,
        isCustom: params.isCustom,
        validated: params.validated,
        mode: params.mode,
        customTemplateDurationMs: params.customTemplateDurationMs ?? null,
        cycle: { symmetrySamples: [], stabilitySamples: [], reliabilitySamples: [] },
        repRecords: [],
        holdIntervals: [],
        detectionInterruptions: 0,
        rejectedJumpFrames: 0,
        unstableLandmarkFrames: 0,
      };
      this.trackers.set(params.exerciseId, st);
    } else {
      st.validated = params.validated;
      st.exerciseName = params.exerciseName;
      if (params.customTemplateDurationMs !== undefined) {
        st.customTemplateDurationMs = params.customTemplateDurationMs;
      }
    }
    return st;
  }

  recordReliabilityEvent(params: {
    exerciseId: string;
    exerciseName: string;
    isCustom: boolean;
    validated: boolean;
    mode: 'reps' | 'isometric';
    event: 'interruption' | 'impossible_jump' | 'unstable_landmarks';
  }): void {
    const st = this.getOrCreate(params);
    if (params.event === 'interruption') st.detectionInterruptions += 1;
    if (params.event === 'impossible_jump') st.rejectedJumpFrames += 1;
    if (params.event === 'unstable_landmarks') st.unstableLandmarkFrames += 1;
  }

  observeFrame(params: {
    exerciseId: string;
    exerciseName: string;
    isCustom: boolean;
    validated: boolean;
    mode: 'reps' | 'isometric';
    landmarks: PoseLandmark[];
    worldLandmarks?: PoseLandmark[] | null;
    landmarkReliability: number;
    secondaryValue?: number | null;
    customTemplateDurationMs?: number | null;
  }): void {
    const st = this.getOrCreate(params);
    if (Number.isFinite(params.landmarkReliability)) {
      st.cycle.reliabilitySamples.push(params.landmarkReliability);
      if (st.cycle.reliabilitySamples.length > 60) st.cycle.reliabilitySamples.shift();
    }
    const sym = computeBilateralSymmetryPct(
      params.exerciseId,
      params.landmarks,
      params.worldLandmarks
    );
    if (sym !== null) {
      st.cycle.symmetrySamples.push(sym);
      if (st.cycle.symmetrySamples.length > 60) st.cycle.symmetrySamples.shift();
    }
    const stab = computeFramePostureStability(
      params.exerciseId,
      params.landmarks,
      params.secondaryValue
    );
    if (stab !== null) {
      st.cycle.stabilitySamples.push(stab);
      if (st.cycle.stabilitySamples.length > 60) st.cycle.stabilitySamples.shift();
    }
  }

  recordCompletedRep(params: {
    exerciseId: string;
    exerciseName: string;
    isCustom: boolean;
    validated: boolean;
    repNumber: number;
    startedAtMs: number;
    completedAtMs: number;
    eccentricMs: number | null;
    concentricMs: number | null;
    romMin: number | null;
    romMax: number | null;
    romPct: number | null;
    customTemplateDurationMs?: number | null;
  }): RepPerformanceRecord {
    const st = this.getOrCreate({
      exerciseId: params.exerciseId,
      exerciseName: params.exerciseName,
      isCustom: params.isCustom,
      validated: params.validated,
      mode: 'reps',
      customTemplateDurationMs: params.customTemplateDurationMs,
    });

    const durationMs = Math.max(0, Math.round(params.completedAtMs - params.startedAtMs));
    const avgRel = mean(st.cycle.reliabilitySamples);
    const avgSym = mean(st.cycle.symmetrySamples);
    const avgStab = mean(st.cycle.stabilitySamples);
    const tempoLabel = classifyTempo(
      params.exerciseId,
      durationMs,
      st.customTemplateDurationMs
    );

    const tempoRatio =
      params.eccentricMs !== null && params.concentricMs !== null
        ? `${round1(params.eccentricMs / 1000)}s / ${round1(params.concentricMs / 1000)}s`
        : null;

    const indicators: MovementQualityIndicator[] = [];
    const rule = EXERCISE_QUALITY_RULES[params.exerciseId as CameraExerciseId];
    const targetRom = rule?.targetRomPct ?? 75;

    if (params.romPct !== null) {
      indicators.push({
        code: 'rom',
        label: 'Range of Motion',
        status: params.romPct >= targetRom ? 'good' : 'caution',
        detail:
          params.romPct >= targetRom
            ? `${Math.round(params.romPct)}% full range achieved`
            : rule?.romCue ?? 'Increase movement range consistently.',
      });
    }

    indicators.push({
      code: 'tempo',
      label: 'Movement Tempo',
      status: tempoLabel === 'controlled' || tempoLabel === 'moderate' ? 'good' : 'caution',
      detail:
        tempoLabel === 'fast'
          ? rule?.tempoCue ?? 'Repetition was fast; try a more controlled cadence.'
          : tempoLabel === 'slow'
          ? 'Slow, controlled tempo recorded.'
          : `${round1(durationMs / 1000)}s controlled repetition.`,
    });

    if (avgSym !== null) {
      indicators.push({
        code: 'symmetry',
        label: 'Left/Right Symmetry',
        status: avgSym >= 80 ? 'good' : 'caution',
        detail: `${Math.round(avgSym)}% bilateral balance observed.`,
      });
    }

    if (avgStab !== null) {
      indicators.push({
        code: 'stability',
        label: 'Posture Stability',
        status: avgStab >= 75 ? 'good' : 'caution',
        detail:
          avgStab >= 75
            ? `${Math.round(avgStab)}% stable alignment`
            : rule?.stabilityCue ?? 'Keep posture steady through the movement.',
      });
    }

    // Do NOT fabricate quality scores for unvalidated custom exercises or unreliable landmarks
    let qualityScore: number | null = null;
    if (st.validated && (avgRel === null || avgRel >= 0.45)) {
      const components: Array<{ score: number; weight: number }> = [];
      if (params.romPct !== null) {
        const romNorm = Math.min(100, Math.round((params.romPct / targetRom) * 100));
        components.push({ score: romNorm, weight: 0.45 });
      }
      const tempoScore =
        tempoLabel === 'controlled'
          ? 95
          : tempoLabel === 'moderate'
          ? 82
          : tempoLabel === 'slow'
          ? 78
          : 62;
      components.push({ score: tempoScore, weight: 0.25 });

      if (avgStab !== null) {
        components.push({ score: avgStab, weight: 0.2 });
      }
      if (avgSym !== null) {
        components.push({ score: avgSym, weight: 0.1 });
      }
      const totalWeight = components.reduce((s, c) => s + c.weight, 0);
      if (totalWeight > 0) {
        qualityScore = Math.round(
          components.reduce((s, c) => s + c.score * c.weight, 0) / totalWeight
        );
      }
    }

    const record: RepPerformanceRecord = {
      exerciseId: params.exerciseId,
      isCustom: params.isCustom,
      repNumber: params.repNumber,
      startedAtMs: Math.round(params.startedAtMs),
      completedAtMs: Math.round(params.completedAtMs),
      durationMs,
      eccentricMs: params.eccentricMs !== null ? Math.round(params.eccentricMs) : null,
      concentricMs: params.concentricMs !== null ? Math.round(params.concentricMs) : null,
      romMin: params.romMin !== null ? round1(params.romMin) : null,
      romMax: params.romMax !== null ? round1(params.romMax) : null,
      romPct: params.romPct !== null ? Math.round(params.romPct) : null,
      tempoLabel,
      tempoRatio,
      landmarkReliability: avgRel !== null ? Math.round(avgRel * 100) / 100 : null,
      leftRightSymmetryPct: avgSym !== null ? Math.round(avgSym) : null,
      postureStabilityScore: avgStab !== null ? Math.round(avgStab) : null,
      qualityScore,
      indicators,
    };

    st.repRecords.push(record);
    if (st.repRecords.length > MAX_REP_RECORDS_PER_EXERCISE) {
      st.repRecords.shift();
    }

    // Reset per-rep accumulators for next cycle
    st.cycle = { symmetrySamples: [], stabilitySamples: [], reliabilitySamples: [] };
    return record;
  }

  recordIsometricHoldInterval(params: {
    exerciseId: string;
    exerciseName: string;
    isCustom: boolean;
    validated: boolean;
    startedAtMs: number;
    endedAtMs: number;
    avgAlignmentValue: number | null;
    interruptedBy: IsometricHoldInterval['interruptedBy'];
  }): IsometricHoldInterval {
    const st = this.getOrCreate({
      exerciseId: params.exerciseId,
      exerciseName: params.exerciseName,
      isCustom: params.isCustom,
      validated: params.validated,
      mode: 'isometric',
    });

    const durationMs = Math.max(0, Math.round(params.endedAtMs - params.startedAtMs));
    const avgRel = mean(st.cycle.reliabilitySamples);
    const avgStab = mean(st.cycle.stabilitySamples);

    const interval: IsometricHoldInterval = {
      exerciseId: params.exerciseId,
      isCustom: params.isCustom,
      intervalNumber: st.holdIntervals.length + 1,
      startedAtMs: Math.round(params.startedAtMs),
      endedAtMs: Math.round(params.endedAtMs),
      durationMs,
      avgAlignmentValue:
        params.avgAlignmentValue !== null ? round1(params.avgAlignmentValue) : null,
      postureStabilityScore:
        st.validated && avgStab !== null ? Math.round(avgStab) : null,
      landmarkReliability: avgRel !== null ? Math.round(avgRel * 100) / 100 : null,
      interruptedBy: params.interruptedBy,
    };

    if (durationMs >= 250) {
      st.holdIntervals.push(interval);
      if (st.holdIntervals.length > MAX_HOLD_INTERVALS_PER_EXERCISE) {
        st.holdIntervals.shift();
      }
    }
    st.cycle = { symmetrySamples: [], stabilitySamples: [], reliabilitySamples: [] };
    return interval;
  }

  buildSummary(
    performanceTelemetry: AdaptivePerformanceSnapshot | null = null
  ): WorkoutCameraAnalyticsSummary {
    const exercises: ExerciseAnalyticsSummary[] = [];

    for (const st of this.trackers.values()) {
      const totalValidReps = st.repRecords.length;
      const totalHoldMs = st.holdIntervals.reduce((s, h) => s + h.durationMs, 0);
      const totalValidHoldSeconds = Math.floor(totalHoldMs / 1000);
      const holdInterruptions = st.holdIntervals.filter(
        (h) => h.interruptedBy === 'alignment_lost' || h.interruptedBy === 'tracking_lost'
      ).length;

      if (totalValidReps === 0 && totalHoldMs === 0 && st.detectionInterruptions === 0) {
        continue;
      }

      const durations = st.repRecords.map((r) => r.durationMs);
      const eccentrics = st.repRecords
        .map((r) => r.eccentricMs)
        .filter((v): v is number => v !== null);
      const concentrics = st.repRecords
        .map((r) => r.concentricMs)
        .filter((v): v is number => v !== null);
      const roms = st.repRecords
        .map((r) => r.romPct)
        .filter((v): v is number => v !== null);
      const syms = st.repRecords
        .map((r) => r.leftRightSymmetryPct)
        .filter((v): v is number => v !== null);
      const stabs = [
        ...st.repRecords
          .map((r) => r.postureStabilityScore)
          .filter((v): v is number => v !== null),
        ...st.holdIntervals
          .map((h) => h.postureStabilityScore)
          .filter((v): v is number => v !== null),
      ];
      const rels = [
        ...st.repRecords
          .map((r) => r.landmarkReliability)
          .filter((v): v is number => v !== null),
        ...st.holdIntervals
          .map((h) => h.landmarkReliability)
          .filter((v): v is number => v !== null),
      ];
      const scores = st.repRecords
        .map((r) => r.qualityScore)
        .filter((v): v is number => v !== null);

      const romStd = stdDev(roms);
      const romConsistencyPct =
        romStd !== null ? Math.max(0, Math.min(100, Math.round(100 - romStd * 2))) : null;
      const durStd = stdDev(durations);

      const avgDur = mean(durations);
      const avgEcc = mean(eccentrics);
      const avgCon = mean(concentrics);
      const avgRom = mean(roms);
      const avgSym = mean(syms);
      const avgStab = mean(stabs);
      const avgRel = mean(rels);
      const avgQuality = mean(scores);

      exercises.push({
        exerciseId: st.exerciseId,
        exerciseName: st.exerciseName,
        isCustom: st.isCustom,
        validated: st.validated,
        mode: st.mode,
        totalValidReps,
        totalValidHoldSeconds,
        holdIntervalCount: st.holdIntervals.length,
        holdInterruptions,
        avgMovementDurationMs: avgDur !== null ? Math.round(avgDur) : null,
        avgEccentricMs: avgEcc !== null ? Math.round(avgEcc) : null,
        avgConcentricMs: avgCon !== null ? Math.round(avgCon) : null,
        avgRomPct: avgRom !== null ? Math.round(avgRom) : null,
        romConsistencyPct,
        repToRepVariationMs: durStd !== null ? Math.round(durStd) : null,
        avgSymmetryPct: avgSym !== null ? Math.round(avgSym) : null,
        avgPostureStabilityPct: avgStab !== null ? Math.round(avgStab) : null,
        avgLandmarkReliabilityPct: avgRel !== null ? Math.round(avgRel * 100) : null,
        avgQualityScore: st.validated && avgQuality !== null ? Math.round(avgQuality) : null,
        qualityTrend: computeQualityTrend(scores),
        detectionInterruptions: st.detectionInterruptions,
        rejectedJumpFrames: st.rejectedJumpFrames,
        unstableLandmarkFrames: st.unstableLandmarkFrames,
        repRecords: [...st.repRecords],
        holdIntervals: [...st.holdIntervals],
      });
    }

    const allReps = exercises.flatMap((e) => e.repRecords);
    const totalValidReps = exercises.reduce((s, e) => s + e.totalValidReps, 0);
    const totalValidHoldSeconds = exercises.reduce((s, e) => s + e.totalValidHoldSeconds, 0);
    const allDur = allReps.map((r) => r.durationMs);
    const allRomCons = exercises
      .map((e) => e.romConsistencyPct)
      .filter((v): v is number => v !== null);
    const allRel = exercises
      .map((e) => e.avgLandmarkReliabilityPct)
      .filter((v): v is number => v !== null);
    const allScores = allReps
      .map((r) => r.qualityScore)
      .filter((v): v is number => v !== null);
    const detectionInterruptions =
      performanceTelemetry?.detectionInterruptions ??
      exercises.reduce((s, e) => s + e.detectionInterruptions, 0);

    const avgDurAll = mean(allDur);
    const avgRomConsAll = mean(allRomCons);
    const avgRelAll = mean(allRel);

    return {
      schemaVersion: 1,
      capturedAt: new Date().toISOString(),
      totalValidReps,
      totalValidHoldSeconds,
      avgMovementDurationMs: avgDurAll !== null ? Math.round(avgDurAll) : null,
      romConsistencyPct: avgRomConsAll !== null ? Math.round(avgRomConsAll) : null,
      trackingReliabilityPct: avgRelAll !== null ? Math.round(avgRelAll) : null,
      detectionInterruptions,
      qualityTrend: computeQualityTrend(allScores),
      exercises,
      performanceTelemetry,
    };
  }
}
