import {
  EXERCISE_DETECTOR_REGISTRY,
  type CameraExerciseId,
} from './exerciseDetectorRegistry.ts';
import {
  POSE_LANDMARKS,
  calculateJointAngle,
  calculateJointAngle3D,
  distance2D,
  isValidLandmark,
  midpoint2D,
  type PoseLandmark,
} from './poseGeometry.ts';
import type { BodyEnvironmentAnalysis } from './smartFraming.ts';

export type CalibrationStage =
  | 'idle'
  | 'neutral_baseline'
  | 'guided_movement'
  | 'validation'
  | 'validated';

export interface ExerciseCalibrationProfile {
  exerciseId: CameraExerciseId;
  calibratedAt: string;
  stage?: 'neutral_only' | 'validated';
  baselinePrimaryAngle: number;
  observedRomMin?: number;
  observedRomMax?: number;
  recommendedRomSpan: number;
  avgLandmarkReliability: number;
  torsoToLegRatio: number | null;
  preferredGeometrySource: '3d_world' | '2d_image';
}

export interface CalibrationProgressSnapshot {
  status: 'idle' | 'collecting' | 'ready' | 'blocked';
  stage: CalibrationStage;
  progressPct: number;
  samplesCollected: number;
  requiredSamples: number;
  failureReason: string | null;
  profile: ExerciseCalibrationProfile | null;
}

function variance(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  return values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
}

function isWorldPoseValid(worldLandmarks: PoseLandmark[] | null | undefined, indices: number[]): boolean {
  if (!Array.isArray(worldLandmarks) || worldLandmarks.length === 0) return false;
  return indices.every((idx) => {
    const lm = worldLandmarks[idx];
    return (
      isValidLandmark(lm) &&
      typeof lm.z === 'number' &&
      Number.isFinite(lm.z)
    );
  });
}

/**
 * Multi-stage personalized calibration collector:
 * - Stage A (neutral_baseline): 4 steady starting-pose frames
 * - Stage B (guided_movement): controlled movement frames verifying ROM & landmark stability
 * - Stage C (validation): checks consistency & selects reliable 2D vs 3D geometry source
 */
export class CalibrationSessionCollector {
  private readonly neutralTarget: number;
  private readonly movementTarget: number;
  private readonly requireGuidedMovement: boolean;
  private stage: CalibrationStage = 'idle';
  private neutralImageAngles: number[] = [];
  private neutralWorldAngles: number[] = [];
  private movementImageAngles: number[] = [];
  private movementWorldAngles: number[] = [];
  private reliabilities: number[] = [];
  private ratios: number[] = [];
  private completedProfile: ExerciseCalibrationProfile | null = null;

  constructor(
    private exerciseId: CameraExerciseId,
    options?: {
      neutralSamples?: number;
      movementSamples?: number;
      requireGuidedMovement?: boolean;
    }
  ) {
    this.neutralTarget = options?.neutralSamples ?? 4;
    this.movementTarget = options?.movementSamples ?? 4;
    this.requireGuidedMovement = options?.requireGuidedMovement ?? true;
  }

  reset(exerciseId?: CameraExerciseId): void {
    if (exerciseId) this.exerciseId = exerciseId;
    this.stage = 'idle';
    this.neutralImageAngles = [];
    this.neutralWorldAngles = [];
    this.movementImageAngles = [];
    this.movementWorldAngles = [];
    this.reliabilities = [];
    this.ratios = [];
    this.completedProfile = null;
  }

  setProfile(profile: ExerciseCalibrationProfile | null): void {
    this.completedProfile = profile;
    this.stage = profile ? 'validated' : 'idle';
  }

  getSnapshot(): CalibrationProgressSnapshot {
    const totalReq = this.requireGuidedMovement
      ? this.neutralTarget + this.movementTarget
      : this.neutralTarget;

    if (this.completedProfile) {
      return {
        status: 'ready',
        stage: 'validated',
        progressPct: 100,
        samplesCollected: totalReq,
        requiredSamples: totalReq,
        failureReason: null,
        profile: this.completedProfile,
      };
    }

    const collected = this.neutralImageAngles.length + this.movementImageAngles.length;
    return {
      status: collected > 0 ? 'collecting' : 'idle',
      stage: this.stage,
      progressPct: Math.min(99, Math.round((collected / Math.max(1, totalReq)) * 100)),
      samplesCollected: collected,
      requiredSamples: totalReq,
      failureReason: null,
      profile: null,
    };
  }

  pushFrame(params: {
    imageLandmarks: PoseLandmark[];
    worldLandmarks?: PoseLandmark[] | null;
    env: BodyEnvironmentAnalysis;
    multiplePeopleDetected?: boolean;
  }): CalibrationProgressSnapshot {
    if (this.completedProfile) {
      return this.getSnapshot();
    }

    const { imageLandmarks, worldLandmarks, env, multiplePeopleDetected } = params;
    if (multiplePeopleDetected) {
      return {
        ...this.getSnapshot(),
        status: 'blocked',
        failureReason: 'Multiple people detected — ensure only one person is in frame.',
      };
    }
    if (env.movementStability === 'camera_movement') {
      return {
        ...this.getSnapshot(),
        status: 'blocked',
        failureReason: env.guidance,
      };
    }
    if (env.poorLightingOrLowConfidence || env.framing !== 'ok' || env.unsuitableAngle) {
      return {
        ...this.getSnapshot(),
        status: 'blocked',
        failureReason: env.guidance,
      };
    }

    const rule = EXERCISE_DETECTOR_REGISTRY[this.exerciseId];
    const sample2d = rule.extractSample(imageLandmarks, null);
    if (!sample2d) {
      return {
        ...this.getSnapshot(),
        status: 'blocked',
        failureReason: 'Required joints are not clearly visible for calibration.',
      };
    }

    const worldValid = isWorldPoseValid(worldLandmarks, sample2d.activeJointIndices);
    const sample3d = worldValid ? rule.extractSample(imageLandmarks, worldLandmarks) : null;

    // Stage A: Neutral Baseline
    if (this.neutralImageAngles.length < this.neutralTarget) {
      this.stage = 'neutral_baseline';
      if (env.movementStability === 'movement_instability') {
        return {
          ...this.getSnapshot(),
          status: 'blocked',
          failureReason: 'Hold starting position steady during neutral baseline calibration.',
        };
      }
      this.neutralImageAngles.push(sample2d.primaryValue);
      if (sample3d) this.neutralWorldAngles.push(sample3d.primaryValue);
      this.reliabilities.push(env.overallReliability);

      const shMid = midpoint2D(
        imageLandmarks[POSE_LANDMARKS.LEFT_SHOULDER],
        imageLandmarks[POSE_LANDMARKS.RIGHT_SHOULDER]
      );
      const hipMid = midpoint2D(
        imageLandmarks[POSE_LANDMARKS.LEFT_HIP],
        imageLandmarks[POSE_LANDMARKS.RIGHT_HIP]
      );
      const ankMid = midpoint2D(
        imageLandmarks[POSE_LANDMARKS.LEFT_ANKLE],
        imageLandmarks[POSE_LANDMARKS.RIGHT_ANKLE]
      );
      const torsoLen = distance2D(shMid, hipMid);
      const legLen = distance2D(hipMid, ankMid);
      if (torsoLen && legLen && legLen > 0.05) {
        this.ratios.push(torsoLen / legLen);
      }

      if (this.neutralImageAngles.length < this.neutralTarget || this.requireGuidedMovement) {
        if (this.neutralImageAngles.length >= this.neutralTarget && this.requireGuidedMovement) {
          this.stage = 'guided_movement';
        }
        return this.getSnapshot();
      }
    }

    // Stage B: Guided Movement Calibration
    if (this.requireGuidedMovement && this.movementImageAngles.length < this.movementTarget) {
      this.stage = 'guided_movement';
      // Reject wild single-frame noise spikes (> 60 deg jump in 1 frame)
      const prevAngle =
        this.movementImageAngles.length > 0
          ? this.movementImageAngles[this.movementImageAngles.length - 1]
          : this.neutralImageAngles[this.neutralImageAngles.length - 1];
      if (Math.abs(sample2d.primaryValue - prevAngle) > 65) {
        return {
          ...this.getSnapshot(),
          status: 'blocked',
          failureReason: 'Contradictory noisy jump detected — move slowly and smoothly.',
        };
      }
      this.movementImageAngles.push(sample2d.primaryValue);
      if (sample3d) this.movementWorldAngles.push(sample3d.primaryValue);
      this.reliabilities.push(env.overallReliability);

      if (this.movementImageAngles.length < this.movementTarget) {
        return this.getSnapshot();
      }
    }

    // Stage C: Validation & 2D vs 3D Stability Selection
    this.stage = 'validation';
    const all2d = [...this.neutralImageAngles, ...this.movementImageAngles];
    const all3d = [...this.neutralWorldAngles, ...this.movementWorldAngles];

    if (this.requireGuidedMovement && rule.mode === 'reps') {
      const minObs = Math.min(...all2d);
      const maxObs = Math.max(...all2d);
      if (maxObs - minObs < 20) {
        // Need more movement ROM before validating
        this.movementImageAngles.shift();
        if (this.movementWorldAngles.length > 0) this.movementWorldAngles.shift();
        this.stage = 'guided_movement';
        return {
          ...this.getSnapshot(),
          status: 'blocked',
          failureReason: `Perform a slow controlled ${rule.name.toLowerCase()} movement to measure your range.`,
        };
      }
    }

    // 2D vs 3D selection: verify 3D exists across >= 75% of frames and baseline variance is stable
    const neutralVar2d = variance(this.neutralImageAngles);
    const hasEnoughWorld =
      all3d.length >= Math.ceil(all2d.length * 0.75) &&
      this.neutralWorldAngles.length >= Math.ceil(this.neutralTarget * 0.75);
    const neutralVar3d = hasEnoughWorld ? variance(this.neutralWorldAngles) : Number.POSITIVE_INFINITY;
    const preferredGeometrySource: '3d_world' | '2d_image' =
      hasEnoughWorld && neutralVar3d <= Math.max(12, neutralVar2d * 1.25)
        ? '3d_world'
        : '2d_image';

    const chosenNeutral =
      preferredGeometrySource === '3d_world' ? this.neutralWorldAngles : this.neutralImageAngles;
    const chosenAll = preferredGeometrySource === '3d_world' ? all3d : all2d;

    const avgBaseline =
      Math.round((chosenNeutral.reduce((s, v) => s + v, 0) / chosenNeutral.length) * 10) / 10;
    const observedMin = Math.round(Math.min(...chosenAll) * 10) / 10;
    const observedMax = Math.round(Math.max(...chosenAll) * 10) / 10;
    const avgRel =
      Math.round((this.reliabilities.reduce((s, v) => s + v, 0) / this.reliabilities.length) * 100) /
      100;
    const avgRatio =
      this.ratios.length > 0
        ? Math.round((this.ratios.reduce((s, v) => s + v, 0) / this.ratios.length) * 100) / 100
        : null;

    const defaultSpan = Math.abs(rule.returnUpThreshold - rule.bottomThreshold);
    const romSpan = Math.max(
      28,
      this.requireGuidedMovement ? Math.min(defaultSpan + 10, Math.max(28, observedMax - observedMin)) : defaultSpan
    );

    this.stage = 'validated';
    this.completedProfile = {
      exerciseId: this.exerciseId,
      calibratedAt: new Date().toISOString(),
      stage: this.requireGuidedMovement ? 'validated' : 'neutral_only',
      baselinePrimaryAngle: avgBaseline,
      observedRomMin: observedMin,
      observedRomMax: observedMax,
      recommendedRomSpan: Math.round(romSpan),
      avgLandmarkReliability: avgRel,
      torsoToLegRatio: avgRatio,
      preferredGeometrySource,
    };

    return this.getSnapshot();
  }
}

export function compare2dVs3dAngle(
  imageLandmarks: PoseLandmark[],
  worldLandmarks: PoseLandmark[] | null | undefined,
  iA: number,
  iB: number,
  iC: number
): { angle2d: number | null; angle3d: number | null } {
  const angle2d = calculateJointAngle(imageLandmarks[iA], imageLandmarks[iB], imageLandmarks[iC]);
  const angle3d =
    Array.isArray(worldLandmarks) &&
    worldLandmarks[iA] &&
    worldLandmarks[iB] &&
    worldLandmarks[iC]
      ? calculateJointAngle3D(worldLandmarks[iA], worldLandmarks[iB], worldLandmarks[iC])
      : null;
  return { angle2d, angle3d };
}
