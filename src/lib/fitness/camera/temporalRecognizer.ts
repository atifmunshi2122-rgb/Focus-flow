import {
  CAMERA_EXERCISES_LIST,
  EXERCISE_DETECTOR_REGISTRY,
  type CameraExerciseId,
  type RecognizedMovementId,
} from './exerciseDetectorRegistry.ts';
import {
  POSE_LANDMARKS,
  calculateJointAngle,
  distance2D,
  hasMinimumVisibility,
  isValidLandmark,
  midpoint2D,
  type PoseLandmark,
} from './poseGeometry.ts';

export type BodyOrientation = 'upright' | 'horizontal' | 'unknown';

export interface TemporalFrameFeatures {
  timestampMs: number;
  orientation: BodyOrientation;
  avgVisibility: number;
  kneeAngle: number | null;
  elbowAngle: number | null;
  trunkHipAngle: number | null;
  bodyLineAngle: number | null;
  legSpreadRatio: number | null;
  wristAboveShoulder: boolean;
  scores: Record<CameraExerciseId, number>;
}

export interface TemporalRecognitionResult {
  exerciseId: RecognizedMovementId;
  topCandidate: CameraExerciseId | null;
  topScore: number;
  secondCandidate: CameraExerciseId | null;
  secondScore: number;
  confidenceMargin: number;
  orientation: BodyOrientation;
  ambiguous: boolean;
  windowSize: number;
  scores: Record<CameraExerciseId, number>;
  reason: string;
}

export function detectBodyOrientation(landmarks: PoseLandmark[]): BodyOrientation {
  const ls = landmarks[POSE_LANDMARKS.LEFT_SHOULDER];
  const rs = landmarks[POSE_LANDMARKS.RIGHT_SHOULDER];
  const lh = landmarks[POSE_LANDMARKS.LEFT_HIP];
  const rh = landmarks[POSE_LANDMARKS.RIGHT_HIP];
  const shoulder = isValidLandmark(ls) && isValidLandmark(rs) ? midpoint2D(ls, rs) : isValidLandmark(ls) ? ls : isValidLandmark(rs) ? rs : null;
  const hip = isValidLandmark(lh) && isValidLandmark(rh) ? midpoint2D(lh, rh) : isValidLandmark(lh) ? lh : isValidLandmark(rh) ? rh : null;
  if (!shoulder || !hip) return 'unknown';
  const dx = Math.abs(shoulder.x - hip.x);
  const dy = Math.abs(shoulder.y - hip.y);
  if (dx + dy < 0.04) return 'unknown';
  if (hip.y - shoulder.y > dx * 1.1) return 'upright';
  if (dx > dy * 1.15) return 'horizontal';
  return 'unknown';
}

/**
 * Normalizes pose landmarks relative to hip midpoint and torso scale so
 * stored calibration sequences are body-size and camera-position invariant.
 */
export function normalizePoseSequenceFrame(landmarks: PoseLandmark[]): number[][] {
  const lh = landmarks[POSE_LANDMARKS.LEFT_HIP];
  const rh = landmarks[POSE_LANDMARKS.RIGHT_HIP];
  const ls = landmarks[POSE_LANDMARKS.LEFT_SHOULDER];
  const rs = landmarks[POSE_LANDMARKS.RIGHT_SHOULDER];
  const hipMid = isValidLandmark(lh) && isValidLandmark(rh) ? midpoint2D(lh, rh) : { x: 0.5, y: 0.5 };
  const shMid = isValidLandmark(ls) && isValidLandmark(rs) ? midpoint2D(ls, rs) : { x: 0.5, y: 0.3 };
  const scale = Math.max(0.08, distance2D(hipMid, shMid) ?? 0.25);

  return landmarks.map((lm) => {
    if (!isValidLandmark(lm)) return [0, 0, 0];
    return [
      Math.round(((lm.x - (hipMid?.x ?? 0.5)) / scale) * 1000) / 1000,
      Math.round(((lm.y - (hipMid?.y ?? 0.5)) / scale) * 1000) / 1000,
      Math.round((lm.visibility ?? 1) * 100) / 100,
    ];
  });
}

export class TemporalExerciseRecognizer {
  private window: TemporalFrameFeatures[] = [];
  private readonly maxWindowFrames: number;

  constructor(maxWindowFrames = 15) {
    this.maxWindowFrames = maxWindowFrames;
  }

  reset(): void {
    this.window = [];
  }

  pushFrame(landmarks: PoseLandmark[], timestampMs: number): TemporalRecognitionResult {
    const orientation = detectBodyOrientation(landmarks);
    const keyIndices = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
    const visSum = keyIndices.reduce((sum, idx) => sum + (landmarks[idx]?.visibility ?? 0), 0);
    const avgVisibility = visSum / keyIndices.length;

    const leftKnee = hasMinimumVisibility(landmarks, [23, 25, 27], 0.4)
      ? calculateJointAngle(landmarks[23], landmarks[25], landmarks[27])
      : null;
    const rightKnee = hasMinimumVisibility(landmarks, [24, 26, 28], 0.4)
      ? calculateJointAngle(landmarks[24], landmarks[26], landmarks[28])
      : null;
    const kneeAngle = leftKnee !== null && rightKnee !== null ? (leftKnee + rightKnee) / 2 : (leftKnee ?? rightKnee);

    const leftElbow = hasMinimumVisibility(landmarks, [11, 13, 15], 0.4)
      ? calculateJointAngle(landmarks[11], landmarks[13], landmarks[15])
      : null;
    const rightElbow = hasMinimumVisibility(landmarks, [12, 14, 16], 0.4)
      ? calculateJointAngle(landmarks[12], landmarks[14], landmarks[16])
      : null;
    const elbowAngle = leftElbow !== null && rightElbow !== null ? (leftElbow + rightElbow) / 2 : (leftElbow ?? rightElbow);

    const trunkHipAngle = hasMinimumVisibility(landmarks, [11, 23, 25], 0.4)
      ? calculateJointAngle(landmarks[11], landmarks[23], landmarks[25])
      : hasMinimumVisibility(landmarks, [12, 24, 26], 0.4)
      ? calculateJointAngle(landmarks[12], landmarks[24], landmarks[26])
      : null;

    const bodyLineAngle = hasMinimumVisibility(landmarks, [11, 23, 27], 0.4)
      ? calculateJointAngle(landmarks[11], landmarks[23], landmarks[27])
      : hasMinimumVisibility(landmarks, [12, 24, 28], 0.4)
      ? calculateJointAngle(landmarks[12], landmarks[24], landmarks[28])
      : null;

    const shoulderWidth = distance2D(landmarks[11], landmarks[12]);
    const ankleSpread = distance2D(landmarks[27], landmarks[28]);
    const legSpreadRatio =
      shoulderWidth && shoulderWidth > 1e-4 && ankleSpread !== null ? ankleSpread / shoulderWidth : null;

    const shMid = midpoint2D(landmarks[11], landmarks[12]);
    const wrMid = midpoint2D(landmarks[15], landmarks[16]);
    const wristAboveShoulder = Boolean(shMid && wrMid && wrMid.y < shMid.y + 0.03);

    const frameScores = {} as Record<CameraExerciseId, number>;
    for (const rule of CAMERA_EXERCISES_LIST) {
      frameScores[rule.id] = rule.scoreMatch(landmarks);
    }

    this.window.push({
      timestampMs,
      orientation,
      avgVisibility,
      kneeAngle,
      elbowAngle,
      trunkHipAngle,
      bodyLineAngle,
      legSpreadRatio,
      wristAboveShoulder,
      scores: frameScores,
    });

    if (this.window.length > this.maxWindowFrames) {
      this.window.shift();
    }

    return this.evaluateWindow();
  }

  private evaluateWindow(): TemporalRecognitionResult {
    const n = this.window.length;
    const latest = this.window[n - 1];
    const emptyScores = {} as Record<CameraExerciseId, number>;
    for (const r of CAMERA_EXERCISES_LIST) emptyScores[r.id] = 0;

    if (!latest || n < 3) {
      return {
        exerciseId: 'unknown',
        topCandidate: null,
        topScore: 0,
        secondCandidate: null,
        secondScore: 0,
        confidenceMargin: 0,
        orientation: latest?.orientation ?? 'unknown',
        ambiguous: true,
        windowSize: n,
        scores: latest?.scores ?? emptyScores,
        reason: 'Collecting temporal observations',
      };
    }

    // Weighted temporal average (recent frames weigh slightly higher) + movement dynamics bonus
    const avgScores = {} as Record<CameraExerciseId, number>;
    let weightTotal = 0;
    for (let i = 0; i < n; i++) {
      const w = 0.6 + (i / Math.max(1, n - 1)) * 0.8;
      weightTotal += w;
      for (const r of CAMERA_EXERCISES_LIST) {
        avgScores[r.id] = (avgScores[r.id] || 0) + (this.window[i].scores[r.id] || 0) * w;
      }
    }
    for (const r of CAMERA_EXERCISES_LIST) {
      avgScores[r.id] = avgScores[r.id] / weightTotal;
    }

    // Temporal velocity / stability refinement for plank vs pushup and dynamic vs static poses
    const elbows = this.window.map((f) => f.elbowAngle).filter((v): v is number => v !== null);
    const elbowRange = elbows.length >= 3 ? Math.max(...elbows) - Math.min(...elbows) : 0;
    if (latest.orientation === 'horizontal') {
      // If elbow angle is actively changing across window (> 18 deg), favor pushup over static plank
      if (elbowRange > 18 && avgScores.pushup > 0.45) {
        avgScores.pushup = Math.min(0.98, avgScores.pushup + 0.12);
        avgScores.plank = Math.max(0, avgScores.plank - 0.18);
      } else if (elbowRange <= 10 && avgScores.plank > 0.55) {
        avgScores.plank = Math.min(0.98, avgScores.plank + 0.08);
      }
    }

    // Sort candidates
    const ranked = (Object.keys(avgScores) as CameraExerciseId[])
      .map((id) => ({ id, score: avgScores[id] }))
      .sort((a, b) => b.score - a.score);

    const top = ranked[0];
    const second = ranked[1];
    const topScore = Math.round((top?.score ?? 0) * 1000) / 1000;
    const secondScore = Math.round((second?.score ?? 0) * 1000) / 1000;
    const margin = Math.round((topScore - secondScore) * 1000) / 1000;

    // Require minimum confidence >= 0.58 and clear margin >= 0.12
    const minScore = 0.58;
    const minMargin = 0.12;
    if (!top || topScore < minScore) {
      return {
        exerciseId: 'unknown',
        topCandidate: top?.id ?? null,
        topScore,
        secondCandidate: second?.id ?? null,
        secondScore,
        confidenceMargin: margin,
        orientation: latest.orientation,
        ambiguous: true,
        windowSize: n,
        scores: avgScores,
        reason: 'Pose does not match any supported exercise confidently',
      };
    }

    if (margin < minMargin) {
      return {
        exerciseId: 'unknown',
        topCandidate: top.id,
        topScore,
        secondCandidate: second?.id ?? null,
        secondScore,
        confidenceMargin: margin,
        orientation: latest.orientation,
        ambiguous: true,
        windowSize: n,
        scores: avgScores,
        reason: `Exercise recognition ambiguous (${EXERCISE_DETECTOR_REGISTRY[top.id].name} vs ${second ? EXERCISE_DETECTOR_REGISTRY[second.id].name : 'none'})`,
      };
    }

    return {
      exerciseId: top.id,
      topCandidate: top.id,
      topScore,
      secondCandidate: second?.id ?? null,
      secondScore,
      confidenceMargin: margin,
      orientation: latest.orientation,
      ambiguous: false,
      windowSize: n,
      scores: avgScores,
      reason: `Recognized ${EXERCISE_DETECTOR_REGISTRY[top.id].name}`,
    };
  }
}
