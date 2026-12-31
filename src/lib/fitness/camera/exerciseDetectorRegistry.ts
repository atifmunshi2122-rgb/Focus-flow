import {
  POSE_LANDMARKS,
  calculateHybridJointAngle,
  calculateJointAngle,
  distance2D,
  hasMinimumVisibility,
  midpoint2D,
  type PoseLandmark,
} from './poseGeometry.ts';

export type CameraExerciseId =
  | 'squat'
  | 'pushup'
  | 'situp'
  | 'plank'
  | 'lunge'
  | 'jumping_jack'
  | 'bicep_curl'
  | 'shoulder_press';

export type RecognizedMovementId = CameraExerciseId | 'unknown';

export type ExerciseTrackingMode = 'reps' | 'isometric';

export interface ExerciseMetricsSample {
  /** Primary metric driving phase transitions (degrees for angle exercises, ratio*100 for jacks) */
  primaryValue: number;
  /** Normalized 0..100 range of motion progress toward peak contraction/bottom or alignment */
  romPct: number;
  /** Secondary alignment metric when observable */
  secondaryValue?: number | null;
  /** Joint indices to highlight in UI */
  activeJointIndices: number[];
}

export interface ExerciseDetectorRule {
  id: CameraExerciseId;
  name: string;
  mode: ExerciseTrackingMode;
  cameraAngleLabel: string;
  positioningGuide: string;
  defaultTargetReps: number;
  defaultTargetSeconds?: number;
  defaultSets: number;
  requiredLandmarks: number[];
  minVisibility: number;
  /** Thresholds for state machine: READY -> DOWN -> BOTTOM -> UP -> REP_COMPLETE */
  direction: 'decrease_to_bottom' | 'increase_to_bottom';
  enterDownThreshold: number;
  bottomThreshold: number;
  returnUpThreshold: number;
  hysteresis: number;
  cooldownMs: number;
  extractSample: (
    landmarks: PoseLandmark[],
    worldLandmarks?: PoseLandmark[] | null
  ) => ExerciseMetricsSample | null;
  /** Confidence 0..1 that the current pose matches this exercise's posture/movement signature */
  scoreMatch: (landmarks: PoseLandmark[]) => number;
}

const pickBetterSide = (
  landmarks: PoseLandmark[],
  leftIdx: [number, number, number],
  rightIdx: [number, number, number],
  minVis: number
): [number, number, number] | null => {
  const leftOk = hasMinimumVisibility(landmarks, leftIdx, minVis);
  const rightOk = hasMinimumVisibility(landmarks, rightIdx, minVis);
  if (!leftOk && !rightOk) return null;
  if (leftOk && !rightOk) return leftIdx;
  if (!leftOk && rightOk) return rightIdx;
  const leftVis = leftIdx.reduce((s, i) => s + (landmarks[i]?.visibility ?? 1), 0);
  const rightVis = rightIdx.reduce((s, i) => s + (landmarks[i]?.visibility ?? 1), 0);
  return leftVis >= rightVis ? leftIdx : rightIdx;
};

function getTorsoOrientation(landmarks: PoseLandmark[]): 'upright' | 'horizontal' | 'unknown' {
  const ls = landmarks[POSE_LANDMARKS.LEFT_SHOULDER];
  const rs = landmarks[POSE_LANDMARKS.RIGHT_SHOULDER];
  const lh = landmarks[POSE_LANDMARKS.LEFT_HIP];
  const rh = landmarks[POSE_LANDMARKS.RIGHT_HIP];
  const shoulder = ls && rs ? midpoint2D(ls, rs) : ls || rs;
  const hip = lh && rh ? midpoint2D(lh, rh) : lh || rh;
  if (!shoulder || !hip) return 'unknown';
  const dx = Math.abs(shoulder.x - hip.x);
  const dy = Math.abs(shoulder.y - hip.y);
  if (dx + dy < 0.04) return 'unknown';
  // Upright: shoulder clearly above hip vertically
  if (hip.y - shoulder.y > dx * 1.15) return 'upright';
  // Horizontal: shoulder & hip nearly level vertically
  if (dx > dy * 1.2) return 'horizontal';
  return 'unknown';
}

export const EXERCISE_DETECTOR_REGISTRY: Record<CameraExerciseId, ExerciseDetectorRule> = {
  squat: {
    id: 'squat',
    name: 'Squats',
    mode: 'reps',
    cameraAngleLabel: 'Side or 45° Angled View',
    positioningGuide: 'Step back so your shoulders, hips, knees, and ankles stay fully inside the frame.',
    defaultTargetReps: 12,
    defaultSets: 3,
    requiredLandmarks: [
      POSE_LANDMARKS.LEFT_HIP,
      POSE_LANDMARKS.LEFT_KNEE,
      POSE_LANDMARKS.LEFT_ANKLE,
    ],
    minVisibility: 0.5,
    direction: 'decrease_to_bottom',
    enterDownThreshold: 140,
    bottomThreshold: 105,
    returnUpThreshold: 158,
    hysteresis: 5,
    cooldownMs: 450,
    extractSample: (landmarks, worldLandmarks) => {
      const side = pickBetterSide(
        landmarks,
        [POSE_LANDMARKS.LEFT_HIP, POSE_LANDMARKS.LEFT_KNEE, POSE_LANDMARKS.LEFT_ANKLE],
        [POSE_LANDMARKS.RIGHT_HIP, POSE_LANDMARKS.RIGHT_KNEE, POSE_LANDMARKS.RIGHT_ANKLE],
        0.5
      );
      if (!side) return null;
      const kneeAngle = calculateHybridJointAngle(landmarks, worldLandmarks, side[0], side[1], side[2]);
      if (kneeAngle === null) return null;
      const shoulderIdx = side[0] === POSE_LANDMARKS.LEFT_HIP ? POSE_LANDMARKS.LEFT_SHOULDER : POSE_LANDMARKS.RIGHT_SHOULDER;
      const hipKneeAnkleDeltaX = Math.abs((landmarks[side[1]].x ?? 0) - (landmarks[side[2]].x ?? 0));
      const romPct = Math.max(0, Math.min(100, Math.round(((170 - kneeAngle) / (170 - 95)) * 100)));
      return {
        primaryValue: kneeAngle,
        romPct,
        secondaryValue: landmarks[shoulderIdx] ? hipKneeAnkleDeltaX : null,
        activeJointIndices: [...side],
      };
    },
    scoreMatch: (landmarks) => {
      if (getTorsoOrientation(landmarks) !== 'upright') return 0.1;
      const leftKnee = hasMinimumVisibility(landmarks, [23, 25, 27], 0.45)
        ? calculateJointAngle(landmarks[23], landmarks[25], landmarks[27])
        : null;
      const rightKnee = hasMinimumVisibility(landmarks, [24, 26, 28], 0.45)
        ? calculateJointAngle(landmarks[24], landmarks[26], landmarks[28])
        : null;
      if (leftKnee === null && rightKnee === null) return 0;
      const avgKnee = leftKnee !== null && rightKnee !== null ? (leftKnee + rightKnee) / 2 : (leftKnee ?? rightKnee)!;
      const kneeDiff = leftKnee !== null && rightKnee !== null ? Math.abs(leftKnee - rightKnee) : 0;
      // Symmetric knee bend without huge split stance
      if (avgKnee < 148 && kneeDiff < 25) return 0.88;
      return 0.25;
    },
  },

  pushup: {
    id: 'pushup',
    name: 'Push-ups',
    mode: 'reps',
    cameraAngleLabel: 'Side or Low-Angle Side View',
    positioningGuide: 'Place camera at floor height to your side so shoulder, elbow, wrist, and hip are visible.',
    defaultTargetReps: 10,
    defaultSets: 3,
    requiredLandmarks: [
      POSE_LANDMARKS.LEFT_SHOULDER,
      POSE_LANDMARKS.LEFT_ELBOW,
      POSE_LANDMARKS.LEFT_WRIST,
    ],
    minVisibility: 0.5,
    direction: 'decrease_to_bottom',
    enterDownThreshold: 140,
    bottomThreshold: 100,
    returnUpThreshold: 155,
    hysteresis: 5,
    cooldownMs: 450,
    extractSample: (landmarks, worldLandmarks) => {
      const side = pickBetterSide(
        landmarks,
        [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_ELBOW, POSE_LANDMARKS.LEFT_WRIST],
        [POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_ELBOW, POSE_LANDMARKS.RIGHT_WRIST],
        0.5
      );
      if (!side) return null;
      const elbowAngle = calculateHybridJointAngle(landmarks, worldLandmarks, side[0], side[1], side[2]);
      if (elbowAngle === null) return null;
      const hipIdx = side[0] === POSE_LANDMARKS.LEFT_SHOULDER ? POSE_LANDMARKS.LEFT_HIP : POSE_LANDMARKS.RIGHT_HIP;
      const ankleIdx = side[0] === POSE_LANDMARKS.LEFT_SHOULDER ? POSE_LANDMARKS.LEFT_ANKLE : POSE_LANDMARKS.RIGHT_ANKLE;
      const bodyLineAngle = calculateHybridJointAngle(landmarks, worldLandmarks, side[0], hipIdx, ankleIdx);
      const romPct = Math.max(0, Math.min(100, Math.round(((165 - elbowAngle) / (165 - 90)) * 100)));
      return {
        primaryValue: elbowAngle,
        romPct,
        secondaryValue: bodyLineAngle,
        activeJointIndices: [...side, hipIdx],
      };
    },
    scoreMatch: (landmarks) => {
      if (getTorsoOrientation(landmarks) !== 'horizontal') return 0.1;
      const side = pickBetterSide(landmarks, [11, 13, 15], [12, 14, 16], 0.45);
      if (!side) return 0;
      const elbow = calculateJointAngle(landmarks[side[0]], landmarks[side[1]], landmarks[side[2]]);
      const hipIdx = side[0] === 11 ? 23 : 24;
      const ankleIdx = side[0] === 11 ? 27 : 28;
      const bodyLine = calculateJointAngle(landmarks[side[0]], landmarks[hipIdx], landmarks[ankleIdx]);
      if (elbow === null || bodyLine === null || bodyLine < 135) return 0.15;
      // Push-up distinguishes from forearm plank via wrist clearly below elbow and straight body line
      const wristBelowShoulder = (landmarks[side[2]]?.y ?? 0) > (landmarks[side[0]]?.y ?? 0) + 0.04;
      const forearmHorizontal =
        Math.abs((landmarks[side[1]]?.y ?? 0) - (landmarks[side[2]]?.y ?? 0)) <= 0.035;
      if (forearmHorizontal && elbow >= 70 && elbow <= 120) return 0.35;
      if (wristBelowShoulder && elbow < 155) return 0.92;
      if (wristBelowShoulder) return 0.8;
      return 0.3;
    },
  },

  situp: {
    id: 'situp',
    name: 'Sit-ups',
    mode: 'reps',
    cameraAngleLabel: 'Side Floor View',
    positioningGuide: 'Lie sideways to the camera with knees bent and shoulders, hips, and knees visible.',
    defaultTargetReps: 15,
    defaultSets: 3,
    requiredLandmarks: [
      POSE_LANDMARKS.LEFT_SHOULDER,
      POSE_LANDMARKS.LEFT_HIP,
      POSE_LANDMARKS.LEFT_KNEE,
    ],
    minVisibility: 0.45,
    direction: 'decrease_to_bottom',
    enterDownThreshold: 120,
    bottomThreshold: 82,
    returnUpThreshold: 138,
    hysteresis: 5,
    cooldownMs: 450,
    extractSample: (landmarks, worldLandmarks) => {
      const side = pickBetterSide(
        landmarks,
        [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_HIP, POSE_LANDMARKS.LEFT_KNEE],
        [POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_HIP, POSE_LANDMARKS.RIGHT_KNEE],
        0.45
      );
      if (!side) return null;
      const trunkHipAngle = calculateHybridJointAngle(landmarks, worldLandmarks, side[0], side[1], side[2]);
      if (trunkHipAngle === null) return null;
      const ankleIdx = side[2] === POSE_LANDMARKS.LEFT_KNEE ? POSE_LANDMARKS.LEFT_ANKLE : POSE_LANDMARKS.RIGHT_ANKLE;
      const kneeAngle = calculateHybridJointAngle(landmarks, worldLandmarks, side[1], side[2], ankleIdx);
      const romPct = Math.max(0, Math.min(100, Math.round(((150 - trunkHipAngle) / (150 - 75)) * 100)));
      return {
        primaryValue: trunkHipAngle,
        romPct,
        secondaryValue: kneeAngle,
        activeJointIndices: [...side, ankleIdx],
      };
    },
    scoreMatch: (landmarks) => {
      const side = pickBetterSide(landmarks, [11, 23, 25], [12, 24, 26], 0.45);
      if (!side) return 0;
      const ankleIdx = side[2] === 25 ? 27 : 28;
      const kneeAngle = calculateJointAngle(landmarks[side[1]], landmarks[side[2]], landmarks[ankleIdx]);
      const trunkHipAngle = calculateJointAngle(landmarks[side[0]], landmarks[side[1]], landmarks[side[2]]);
      if (kneeAngle === null || trunkHipAngle === null) return 0;
      // Supine sit-up: knees bent (< 130°) and hip near floor level (hip.y >= ankle.y - 0.12)
      const hipNearFloor = (landmarks[side[1]]?.y ?? 0) >= (landmarks[ankleIdx]?.y ?? 0) - 0.12;
      if (kneeAngle < 130 && hipNearFloor && trunkHipAngle <= 155) return 0.9;
      return 0.1;
    },
  },

  plank: {
    id: 'plank',
    name: 'Planks',
    mode: 'isometric',
    cameraAngleLabel: 'Side Floor View',
    positioningGuide: 'Place camera at floor height to your side; keep shoulders, hips, and ankles in a straight line.',
    defaultTargetReps: 1,
    defaultTargetSeconds: 45,
    defaultSets: 3,
    requiredLandmarks: [
      POSE_LANDMARKS.LEFT_SHOULDER,
      POSE_LANDMARKS.LEFT_HIP,
      POSE_LANDMARKS.LEFT_ANKLE,
    ],
    minVisibility: 0.45,
    direction: 'increase_to_bottom',
    enterDownThreshold: 145,
    bottomThreshold: 152,
    returnUpThreshold: 140,
    hysteresis: 4,
    cooldownMs: 0,
    extractSample: (landmarks, worldLandmarks) => {
      const side = pickBetterSide(
        landmarks,
        [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_HIP, POSE_LANDMARKS.LEFT_ANKLE],
        [POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_HIP, POSE_LANDMARKS.RIGHT_ANKLE],
        0.45
      );
      if (!side) return null;
      const bodyLineAngle = calculateHybridJointAngle(landmarks, worldLandmarks, side[0], side[1], side[2]);
      if (bodyLineAngle === null) return null;
      const elbowIdx = side[0] === POSE_LANDMARKS.LEFT_SHOULDER ? POSE_LANDMARKS.LEFT_ELBOW : POSE_LANDMARKS.RIGHT_ELBOW;
      const wristIdx = side[0] === POSE_LANDMARKS.LEFT_SHOULDER ? POSE_LANDMARKS.LEFT_WRIST : POSE_LANDMARKS.RIGHT_WRIST;
      const elbowAngle = calculateHybridJointAngle(landmarks, worldLandmarks, side[0], elbowIdx, wristIdx);
      const romPct = Math.max(0, Math.min(100, Math.round(((bodyLineAngle - 130) / (180 - 130)) * 100)));
      return {
        primaryValue: bodyLineAngle,
        romPct,
        secondaryValue: elbowAngle,
        activeJointIndices: [...side, elbowIdx],
      };
    },
    scoreMatch: (landmarks) => {
      if (getTorsoOrientation(landmarks) !== 'horizontal') return 0.1;
      const side = pickBetterSide(landmarks, [11, 23, 27], [12, 24, 28], 0.45);
      if (!side) return 0;
      const bodyLine = calculateJointAngle(landmarks[side[0]], landmarks[side[1]], landmarks[side[2]]);
      const elbowIdx = side[0] === 11 ? 13 : 14;
      const wristIdx = side[0] === 11 ? 15 : 16;
      const elbow = calculateJointAngle(landmarks[side[0]], landmarks[elbowIdx], landmarks[wristIdx]);
      if (bodyLine === null || bodyLine < 150) return 0.15;
      // Forearm plank: elbow ~70..120 deg and steady horizontal line
      if (elbow !== null && elbow >= 65 && elbow <= 125) return 0.92;
      return 0.55;
    },
  },

  lunge: {
    id: 'lunge',
    name: 'Lunges',
    mode: 'reps',
    cameraAngleLabel: 'Side or 45° View',
    positioningGuide: 'Step forward into a split stance with both knees and ankles visible inside the frame.',
    defaultTargetReps: 12,
    defaultSets: 3,
    requiredLandmarks: [
      POSE_LANDMARKS.LEFT_HIP,
      POSE_LANDMARKS.LEFT_KNEE,
      POSE_LANDMARKS.LEFT_ANKLE,
      POSE_LANDMARKS.RIGHT_HIP,
      POSE_LANDMARKS.RIGHT_KNEE,
      POSE_LANDMARKS.RIGHT_ANKLE,
    ],
    minVisibility: 0.45,
    direction: 'decrease_to_bottom',
    enterDownThreshold: 138,
    bottomThreshold: 105,
    returnUpThreshold: 158,
    hysteresis: 5,
    cooldownMs: 450,
    extractSample: (landmarks, worldLandmarks) => {
      const req = [23, 25, 27, 24, 26, 28];
      if (!hasMinimumVisibility(landmarks, req, 0.45)) return null;
      const leftKnee = calculateHybridJointAngle(landmarks, worldLandmarks, 23, 25, 27);
      const rightKnee = calculateHybridJointAngle(landmarks, worldLandmarks, 24, 26, 28);
      if (leftKnee === null || rightKnee === null) return null;
      const minKnee = Math.min(leftKnee, rightKnee);
      const stanceSpread = Math.abs((landmarks[27].x ?? 0) - (landmarks[28].x ?? 0));
      const romPct = Math.max(0, Math.min(100, Math.round(((170 - minKnee) / (170 - 95)) * 100)));
      return {
        primaryValue: minKnee,
        romPct,
        secondaryValue: stanceSpread,
        activeJointIndices: req,
      };
    },
    scoreMatch: (landmarks) => {
      if (getTorsoOrientation(landmarks) !== 'upright') return 0.1;
      if (!hasMinimumVisibility(landmarks, [23, 25, 27, 24, 26, 28], 0.45)) return 0;
      const leftKnee = calculateJointAngle(landmarks[23], landmarks[25], landmarks[27]);
      const rightKnee = calculateJointAngle(landmarks[24], landmarks[26], landmarks[28]);
      if (leftKnee === null || rightKnee === null) return 0;
      const kneeDiff = Math.abs(leftKnee - rightKnee);
      const ankleDx = Math.abs((landmarks[27].x ?? 0) - (landmarks[28].x ?? 0));
      if (Math.min(leftKnee, rightKnee) < 142 && (kneeDiff >= 25 || ankleDx > 0.2)) return 0.86;
      return 0.2;
    },
  },

  jumping_jack: {
    id: 'jumping_jack',
    name: 'Jumping Jacks',
    mode: 'reps',
    cameraAngleLabel: 'Full-Body Front View',
    positioningGuide: 'Face the camera with full head-to-ankle visibility and room to raise both arms.',
    defaultTargetReps: 20,
    defaultSets: 3,
    requiredLandmarks: [
      POSE_LANDMARKS.LEFT_SHOULDER,
      POSE_LANDMARKS.RIGHT_SHOULDER,
      POSE_LANDMARKS.LEFT_WRIST,
      POSE_LANDMARKS.RIGHT_WRIST,
      POSE_LANDMARKS.LEFT_ANKLE,
      POSE_LANDMARKS.RIGHT_ANKLE,
    ],
    minVisibility: 0.45,
    direction: 'increase_to_bottom',
    enterDownThreshold: 40,
    bottomThreshold: 72,
    returnUpThreshold: 26,
    hysteresis: 4,
    cooldownMs: 320,
    extractSample: (landmarks) => {
      const req = [
        POSE_LANDMARKS.LEFT_SHOULDER,
        POSE_LANDMARKS.RIGHT_SHOULDER,
        POSE_LANDMARKS.LEFT_WRIST,
        POSE_LANDMARKS.RIGHT_WRIST,
        POSE_LANDMARKS.LEFT_ANKLE,
        POSE_LANDMARKS.RIGHT_ANKLE,
      ];
      if (!hasMinimumVisibility(landmarks, req, 0.45)) return null;
      const shoulderWidth = distance2D(
        landmarks[POSE_LANDMARKS.LEFT_SHOULDER],
        landmarks[POSE_LANDMARKS.RIGHT_SHOULDER]
      );
      const ankleSpread = distance2D(
        landmarks[POSE_LANDMARKS.LEFT_ANKLE],
        landmarks[POSE_LANDMARKS.RIGHT_ANKLE]
      );
      const shoulderMid = midpoint2D(
        landmarks[POSE_LANDMARKS.LEFT_SHOULDER],
        landmarks[POSE_LANDMARKS.RIGHT_SHOULDER]
      );
      const wristMid = midpoint2D(
        landmarks[POSE_LANDMARKS.LEFT_WRIST],
        landmarks[POSE_LANDMARKS.RIGHT_WRIST]
      );
      if (!shoulderWidth || shoulderWidth < 1e-4 || ankleSpread === null || !shoulderMid || !wristMid) {
        return null;
      }
      const legRatio = Math.min(2.2, ankleSpread / shoulderWidth);
      const armElevationScore = wristMid.y < shoulderMid.y ? 1 : Math.max(0, 1 - (wristMid.y - shoulderMid.y) / 0.25);
      const openScore = Math.round(((Math.min(1.6, legRatio) / 1.6) * 0.5 + armElevationScore * 0.5) * 100);
      return {
        primaryValue: openScore,
        romPct: Math.max(0, Math.min(100, openScore)),
        secondaryValue: legRatio,
        activeJointIndices: req,
      };
    },
    scoreMatch: (landmarks) => {
      if (getTorsoOrientation(landmarks) !== 'upright') return 0.1;
      const shoulderWidth = distance2D(landmarks[11], landmarks[12]);
      const ankleSpread = distance2D(landmarks[27], landmarks[28]);
      const shoulderMid = midpoint2D(landmarks[11], landmarks[12]);
      const wristMid = midpoint2D(landmarks[15], landmarks[16]);
      if (!shoulderWidth || shoulderWidth < 1e-4 || ankleSpread === null || !shoulderMid || !wristMid) return 0;
      const legRatio = ankleSpread / shoulderWidth;
      if (legRatio > 1.15 && wristMid.y < shoulderMid.y + 0.05) return 0.9;
      return 0.2;
    },
  },

  bicep_curl: {
    id: 'bicep_curl',
    name: 'Bicep Curls',
    mode: 'reps',
    cameraAngleLabel: 'Front or 45° Side View',
    positioningGuide: 'Stand facing or angled to the camera with upper body and arms clearly visible.',
    defaultTargetReps: 12,
    defaultSets: 3,
    requiredLandmarks: [
      POSE_LANDMARKS.LEFT_SHOULDER,
      POSE_LANDMARKS.LEFT_ELBOW,
      POSE_LANDMARKS.LEFT_WRIST,
    ],
    minVisibility: 0.5,
    direction: 'decrease_to_bottom',
    enterDownThreshold: 125,
    bottomThreshold: 60,
    returnUpThreshold: 145,
    hysteresis: 5,
    cooldownMs: 400,
    extractSample: (landmarks, worldLandmarks) => {
      const side = pickBetterSide(
        landmarks,
        [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_ELBOW, POSE_LANDMARKS.LEFT_WRIST],
        [POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_ELBOW, POSE_LANDMARKS.RIGHT_WRIST],
        0.5
      );
      if (!side) return null;
      const elbowAngle = calculateHybridJointAngle(landmarks, worldLandmarks, side[0], side[1], side[2]);
      if (elbowAngle === null) return null;
      const hipIdx = side[0] === POSE_LANDMARKS.LEFT_SHOULDER ? POSE_LANDMARKS.LEFT_HIP : POSE_LANDMARKS.RIGHT_HIP;
      const upperArmSwing = calculateHybridJointAngle(landmarks, worldLandmarks, hipIdx, side[0], side[1]);
      const romPct = Math.max(0, Math.min(100, Math.round(((160 - elbowAngle) / (160 - 50)) * 100)));
      return {
        primaryValue: elbowAngle,
        romPct,
        secondaryValue: upperArmSwing,
        activeJointIndices: [...side],
      };
    },
    scoreMatch: (landmarks) => {
      if (getTorsoOrientation(landmarks) !== 'upright') return 0.1;
      const side = pickBetterSide(landmarks, [11, 13, 15], [12, 14, 16], 0.45);
      if (!side) return 0;
      const elbowAngle = calculateJointAngle(landmarks[side[0]], landmarks[side[1]], landmarks[side[2]]);
      const elbowBelowShoulder = (landmarks[side[1]]?.y ?? 0) > (landmarks[side[0]]?.y ?? 0) + 0.05;
      if (elbowAngle !== null && elbowBelowShoulder && elbowAngle < 135) return 0.85;
      return 0.2;
    },
  },

  shoulder_press: {
    id: 'shoulder_press',
    name: 'Shoulder Presses',
    mode: 'reps',
    cameraAngleLabel: 'Front Upper-Body View',
    positioningGuide: 'Face the camera so shoulders, elbows, and wrists stay visible even at full overhead reach.',
    defaultTargetReps: 10,
    defaultSets: 3,
    requiredLandmarks: [
      POSE_LANDMARKS.LEFT_SHOULDER,
      POSE_LANDMARKS.LEFT_ELBOW,
      POSE_LANDMARKS.LEFT_WRIST,
    ],
    minVisibility: 0.45,
    direction: 'increase_to_bottom',
    enterDownThreshold: 120,
    bottomThreshold: 155,
    returnUpThreshold: 102,
    hysteresis: 5,
    cooldownMs: 420,
    extractSample: (landmarks, worldLandmarks) => {
      const side = pickBetterSide(
        landmarks,
        [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_ELBOW, POSE_LANDMARKS.LEFT_WRIST],
        [POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_ELBOW, POSE_LANDMARKS.RIGHT_WRIST],
        0.45
      );
      if (!side) return null;
      const elbowAngle = calculateHybridJointAngle(landmarks, worldLandmarks, side[0], side[1], side[2]);
      if (elbowAngle === null) return null;
      const wristAboveShoulder = (landmarks[side[0]].y ?? 0) - (landmarks[side[2]].y ?? 0);
      const romPct = Math.max(0, Math.min(100, Math.round(((elbowAngle - 85) / (170 - 85)) * 100)));
      return {
        primaryValue: elbowAngle,
        romPct,
        secondaryValue: wristAboveShoulder,
        activeJointIndices: [...side],
      };
    },
    scoreMatch: (landmarks) => {
      if (getTorsoOrientation(landmarks) !== 'upright') return 0.1;
      const side = pickBetterSide(landmarks, [11, 13, 15], [12, 14, 16], 0.45);
      if (!side) return 0;
      const wristAboveOrNearShoulder = (landmarks[side[2]]?.y ?? 1) <= (landmarks[side[0]]?.y ?? 0) + 0.04;
      const elbowAtShoulderHeight = Math.abs((landmarks[side[1]]?.y ?? 1) - (landmarks[side[0]]?.y ?? 0)) < 0.16;
      if (wristAboveOrNearShoulder && elbowAtShoulderHeight) return 0.88;
      return 0.15;
    },
  },
};

export const CAMERA_EXERCISES_LIST: ExerciseDetectorRule[] = Object.values(EXERCISE_DETECTOR_REGISTRY);

export interface ExerciseRecognitionMatch {
  exerciseId: RecognizedMovementId;
  confidence: number;
  scores: Record<CameraExerciseId, number>;
}

/**
 * Evaluates all registered exercise detector rules against the current pose landmarks
 * and returns the best match, or `'unknown'` if no registered rule matches confidently.
 */
export function detectBestExercise(
  landmarks: PoseLandmark[],
  minConfidence = 0.6
): ExerciseRecognitionMatch {
  const scores = {} as Record<CameraExerciseId, number>;
  let bestId: CameraExerciseId | null = null;
  let bestScore = 0;

  for (const rule of CAMERA_EXERCISES_LIST) {
    const score = rule.scoreMatch(landmarks);
    scores[rule.id] = score;
    if (score > bestScore) {
      bestScore = score;
      bestId = rule.id;
    }
  }

  if (!bestId || bestScore < minConfidence) {
    return {
      exerciseId: 'unknown',
      confidence: bestScore,
      scores,
    };
  }

  return {
    exerciseId: bestId,
    confidence: bestScore,
    scores,
  };
}
