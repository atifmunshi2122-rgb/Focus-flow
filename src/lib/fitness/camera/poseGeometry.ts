export interface PoseLandmark {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
  presence?: number;
}

export const POSE_LANDMARKS = {
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
} as const;

export const SKELETON_CONNECTIONS: Array<[number, number]> = [
  [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.RIGHT_SHOULDER],
  [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_ELBOW],
  [POSE_LANDMARKS.LEFT_ELBOW, POSE_LANDMARKS.LEFT_WRIST],
  [POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_ELBOW],
  [POSE_LANDMARKS.RIGHT_ELBOW, POSE_LANDMARKS.RIGHT_WRIST],
  [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_HIP],
  [POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_HIP],
  [POSE_LANDMARKS.LEFT_HIP, POSE_LANDMARKS.RIGHT_HIP],
  [POSE_LANDMARKS.LEFT_HIP, POSE_LANDMARKS.LEFT_KNEE],
  [POSE_LANDMARKS.LEFT_KNEE, POSE_LANDMARKS.LEFT_ANKLE],
  [POSE_LANDMARKS.RIGHT_HIP, POSE_LANDMARKS.RIGHT_KNEE],
  [POSE_LANDMARKS.RIGHT_KNEE, POSE_LANDMARKS.RIGHT_ANKLE],
];

export function isValidLandmark(lm: PoseLandmark | undefined | null): lm is PoseLandmark {
  if (!lm) return false;
  return Number.isFinite(lm.x) && Number.isFinite(lm.y);
}

/**
 * Computes the 3D joint angle (in degrees, 0..180) at vertex `b` using (x, y, z)
 * when all three landmarks carry finite z coordinates, falling back to 2D otherwise.
 */
export function calculateJointAngle3D(
  a: PoseLandmark | undefined | null,
  b: PoseLandmark | undefined | null,
  c: PoseLandmark | undefined | null
): number | null {
  if (!isValidLandmark(a) || !isValidLandmark(b) || !isValidLandmark(c)) return null;
  const hasZ =
    typeof a.z === 'number' &&
    Number.isFinite(a.z) &&
    typeof b.z === 'number' &&
    Number.isFinite(b.z) &&
    typeof c.z === 'number' &&
    Number.isFinite(c.z);
  if (!hasZ) {
    return calculateJointAngle(a, b, c);
  }
  const bax = a.x - b.x;
  const bay = a.y - b.y;
  const baz = (a.z as number) - (b.z as number);
  const bcx = c.x - b.x;
  const bcy = c.y - b.y;
  const bcz = (c.z as number) - (b.z as number);
  const magBA = Math.hypot(bax, bay, baz);
  const magBC = Math.hypot(bcx, bcy, bcz);
  if (magBA < 1e-6 || magBC < 1e-6) return null;
  const cosTheta = Math.max(
    -1,
    Math.min(1, (bax * bcx + bay * bcy + baz * bcz) / (magBA * magBC))
  );
  return (Math.acos(cosTheta) * 180) / Math.PI;
}

/**
 * Selects 3D world-landmark angle when valid world coordinates exist for the
 * requested indices, safely falling back to 2D image-landmark angle otherwise.
 */
export function calculateHybridJointAngle(
  imageLandmarks: PoseLandmark[],
  worldLandmarks: PoseLandmark[] | null | undefined,
  iA: number,
  iB: number,
  iC: number
): number | null {
  if (
    Array.isArray(worldLandmarks) &&
    isValidLandmark(worldLandmarks[iA]) &&
    isValidLandmark(worldLandmarks[iB]) &&
    isValidLandmark(worldLandmarks[iC]) &&
    typeof worldLandmarks[iA].z === 'number' &&
    typeof worldLandmarks[iB].z === 'number' &&
    typeof worldLandmarks[iC].z === 'number'
  ) {
    const angle3d = calculateJointAngle3D(
      worldLandmarks[iA],
      worldLandmarks[iB],
      worldLandmarks[iC]
    );
    if (angle3d !== null) return angle3d;
  }
  return calculateJointAngle(imageLandmarks[iA], imageLandmarks[iB], imageLandmarks[iC]);
}
export function calculateJointAngle(
  a: PoseLandmark | undefined | null,
  b: PoseLandmark | undefined | null,
  c: PoseLandmark | undefined | null
): number | null {
  if (!isValidLandmark(a) || !isValidLandmark(b) || !isValidLandmark(c)) return null;
  const bax = a.x - b.x;
  const bay = a.y - b.y;
  const bcx = c.x - b.x;
  const bcy = c.y - b.y;
  const magBA = Math.hypot(bax, bay);
  const magBC = Math.hypot(bcx, bcy);
  if (magBA < 1e-6 || magBC < 1e-6) return null;
  const cosTheta = Math.max(-1, Math.min(1, (bax * bcx + bay * bcy) / (magBA * magBC)));
  return (Math.acos(cosTheta) * 180) / Math.PI;
}

export function distance2D(
  a: PoseLandmark | undefined | null,
  b: PoseLandmark | undefined | null
): number | null {
  if (!isValidLandmark(a) || !isValidLandmark(b)) return null;
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function midpoint2D(
  a: PoseLandmark | undefined | null,
  b: PoseLandmark | undefined | null
): PoseLandmark | null {
  if (!isValidLandmark(a) || !isValidLandmark(b)) return null;
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    visibility: Math.min(a.visibility ?? 1, b.visibility ?? 1),
  };
}

export function hasMinimumVisibility(
  landmarks: PoseLandmark[],
  indices: number[],
  minVisibility = 0.55,
  minPresence = 0.4
): boolean {
  if (!Array.isArray(landmarks) || landmarks.length === 0) return false;
  return indices.every((idx) => {
    const lm = landmarks[idx];
    if (!isValidLandmark(lm)) return false;
    const vis = typeof lm.visibility === 'number' ? lm.visibility : 1;
    const pres = typeof lm.presence === 'number' ? lm.presence : 1;
    return vis >= minVisibility && pres >= minPresence;
  });
}

export function smoothLandmarks(
  prev: PoseLandmark[] | null,
  next: PoseLandmark[],
  alpha = 0.45
): PoseLandmark[] {
  if (!prev || prev.length !== next.length) {
    return next.map((lm) => ({ ...lm }));
  }
  const a = Math.max(0.05, Math.min(1, alpha));
  return next.map((lm, i) => {
    const p = prev[i];
    if (!isValidLandmark(p) || !isValidLandmark(lm)) return { ...lm };
    return {
      x: a * lm.x + (1 - a) * p.x,
      y: a * lm.y + (1 - a) * p.y,
      z:
        typeof lm.z === 'number' && typeof p.z === 'number'
          ? a * lm.z + (1 - a) * p.z
          : lm.z,
      visibility: lm.visibility,
    };
  });
}

export type FramingStatus = 'ok' | 'out_of_frame' | 'too_close';

export function evaluateFraming(
  landmarks: PoseLandmark[],
  requiredIndices: number[]
): FramingStatus {
  const pts = requiredIndices.map((i) => landmarks[i]).filter(isValidLandmark);
  if (pts.length < requiredIndices.length) return 'out_of_frame';
  let minY = 1;
  let maxY = 0;
  for (const p of pts) {
    if (p.x < 0.03 || p.x > 0.97 || p.y < 0.03 || p.y > 0.97) {
      return 'out_of_frame';
    }
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  if (maxY - minY > 0.88) return 'too_close';
  return 'ok';
}
