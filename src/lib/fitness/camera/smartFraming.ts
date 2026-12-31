import type { CameraExerciseId } from './exerciseDetectorRegistry.ts';
import {
  POSE_LANDMARKS,
  isValidLandmark,
  type FramingStatus,
  type PoseLandmark,
} from './poseGeometry.ts';
import { detectBodyOrientation, type BodyOrientation } from './temporalRecognizer.ts';

export type BodyRegionPart =
  | 'head'
  | 'shoulders'
  | 'elbows'
  | 'wrists'
  | 'hips'
  | 'knees'
  | 'ankles';

export type ExtendedFramingStatus = FramingStatus | 'too_far';

export type MovementStabilityState = 'stable' | 'movement_instability' | 'camera_movement';

export type VisibilityDiagnosis =
  | 'ok'
  | 'likely_poor_lighting'
  | 'body_obstruction'
  | 'unsuitable_camera_angle'
  | 'low_model_confidence'
  | 'unknown_visibility_issue';

export interface ExerciseFramingSpec {
  requiredRegions: BodyRegionPart[];
  requiredIndices: number[];
  minSpan: number;
  maxSpan: number;
  preferredOrientation: 'upright' | 'horizontal' | 'any';
  sideViewRecommended: boolean;
}

export const EXERCISE_FRAMING_SPECS: Record<CameraExerciseId, ExerciseFramingSpec> = {
  squat: {
    requiredRegions: ['hips', 'knees', 'ankles'],
    requiredIndices: [23, 25, 27],
    minSpan: 0.25,
    maxSpan: 0.88,
    preferredOrientation: 'upright',
    sideViewRecommended: true,
  },
  pushup: {
    requiredRegions: ['shoulders', 'elbows', 'wrists', 'hips', 'ankles'],
    requiredIndices: [11, 13, 15, 23, 27],
    minSpan: 0.24,
    maxSpan: 0.92,
    preferredOrientation: 'horizontal',
    sideViewRecommended: true,
  },
  situp: {
    requiredRegions: ['shoulders', 'hips', 'knees'],
    requiredIndices: [11, 23, 25],
    minSpan: 0.22,
    maxSpan: 0.9,
    preferredOrientation: 'any',
    sideViewRecommended: true,
  },
  plank: {
    requiredRegions: ['shoulders', 'hips', 'ankles'],
    requiredIndices: [11, 23, 27],
    minSpan: 0.24,
    maxSpan: 0.92,
    preferredOrientation: 'horizontal',
    sideViewRecommended: true,
  },
  lunge: {
    requiredRegions: ['hips', 'knees', 'ankles'],
    requiredIndices: [23, 25, 27, 24, 26, 28],
    minSpan: 0.25,
    maxSpan: 0.9,
    preferredOrientation: 'upright',
    sideViewRecommended: true,
  },
  jumping_jack: {
    requiredRegions: ['shoulders', 'wrists', 'ankles'],
    requiredIndices: [11, 12, 15, 16, 27, 28],
    minSpan: 0.3,
    maxSpan: 0.9,
    preferredOrientation: 'upright',
    sideViewRecommended: false,
  },
  bicep_curl: {
    requiredRegions: ['shoulders', 'elbows', 'wrists'],
    requiredIndices: [11, 13, 15],
    minSpan: 0.16,
    maxSpan: 0.88,
    preferredOrientation: 'upright',
    sideViewRecommended: false,
  },
  shoulder_press: {
    requiredRegions: ['shoulders', 'elbows', 'wrists'],
    requiredIndices: [11, 13, 15],
    minSpan: 0.16,
    maxSpan: 0.88,
    preferredOrientation: 'upright',
    sideViewRecommended: false,
  },
};

export interface BodyEnvironmentAnalysis {
  framing: ExtendedFramingStatus;
  orientation: BodyOrientation;
  partVisibility: Record<BodyRegionPart, number>;
  missingParts: BodyRegionPart[];
  missingRequiredParts: BodyRegionPart[];
  visibilityDiagnosis: VisibilityDiagnosis;
  frameLuma: number | null;
  poorLightingOrLowConfidence: boolean;
  movementStability: MovementStabilityState;
  cameraShakeDetected: boolean;
  unsuitableAngle: boolean;
  overallReliability: number;
  guidance: string;
}

const REGION_INDICES: Record<BodyRegionPart, number[]> = {
  head: [POSE_LANDMARKS.NOSE],
  shoulders: [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.RIGHT_SHOULDER],
  elbows: [POSE_LANDMARKS.LEFT_ELBOW, POSE_LANDMARKS.RIGHT_ELBOW],
  wrists: [POSE_LANDMARKS.LEFT_WRIST, POSE_LANDMARKS.RIGHT_WRIST],
  hips: [POSE_LANDMARKS.LEFT_HIP, POSE_LANDMARKS.RIGHT_HIP],
  knees: [POSE_LANDMARKS.LEFT_KNEE, POSE_LANDMARKS.RIGHT_KNEE],
  ankles: [POSE_LANDMARKS.LEFT_ANKLE, POSE_LANDMARKS.RIGHT_ANKLE],
};

function computePartScore(landmarks: PoseLandmark[], indices: number[]): number {
  let best = 0;
  for (const idx of indices) {
    const lm = landmarks[idx];
    if (!isValidLandmark(lm)) continue;
    const vis = typeof lm.visibility === 'number' ? lm.visibility : 1;
    const pres = typeof lm.presence === 'number' ? lm.presence : 1;
    best = Math.max(best, Math.min(vis, pres));
  }
  return Math.round(best * 100) / 100;
}

/**
 * Privacy-preserving in-memory luma sampler (16x12 downsample).
 * Never stores or uploads image pixels.
 */
export function sampleVideoFrameLuma(
  video: HTMLVideoElement | null | undefined,
  scratchCanvas?: HTMLCanvasElement | null
): number | null {
  if (!video || video.readyState < 2 || typeof document === 'undefined') return null;
  try {
    const canvas = scratchCanvas || document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 12;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, 16, 12);
    const data = ctx.getImageData(0, 0, 16, 12).data;
    let sumLuma = 0;
    const pixels = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      sumLuma += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    }
    return Math.round(sumLuma / Math.max(1, pixels));
  } catch {
    return null;
  }
}

/**
 * Distinguishes coherent whole-frame camera movement from localized user
 * exercise movement and temporary landmark noise/instability.
 */
export function classifyMovementStability(params: {
  landmarks: PoseLandmark[];
  prevLandmarks?: PoseLandmark[] | null;
  consecutiveGlobalShiftCount?: number;
}): {
  stability: MovementStabilityState;
  globalShiftDetected: boolean;
} {
  const { landmarks, prevLandmarks, consecutiveGlobalShiftCount = 0 } = params;
  if (!prevLandmarks || prevLandmarks.length !== landmarks.length) {
    return { stability: 'stable', globalShiftDetected: false };
  }

  const anchors = [
    POSE_LANDMARKS.NOSE,
    POSE_LANDMARKS.LEFT_SHOULDER,
    POSE_LANDMARKS.RIGHT_SHOULDER,
    POSE_LANDMARKS.LEFT_HIP,
    POSE_LANDMARKS.RIGHT_HIP,
    POSE_LANDMARKS.LEFT_ANKLE,
    POSE_LANDMARKS.RIGHT_ANKLE,
  ];

  const deltas: Array<{ dx: number; dy: number; mag: number }> = [];
  for (const idx of anchors) {
    const cur = landmarks[idx];
    const prev = prevLandmarks[idx];
    if (!isValidLandmark(cur) || !isValidLandmark(prev)) continue;
    if ((cur.visibility ?? 1) < 0.4 || (prev.visibility ?? 1) < 0.4) continue;
    const dx = cur.x - prev.x;
    const dy = cur.y - prev.y;
    deltas.push({ dx, dy, mag: Math.hypot(dx, dy) });
  }

  if (deltas.length < 3) {
    return { stability: 'stable', globalShiftDetected: false };
  }

  const meanDx = deltas.reduce((s, d) => s + d.dx, 0) / deltas.length;
  const meanDy = deltas.reduce((s, d) => s + d.dy, 0) / deltas.length;
  const meanMag = Math.hypot(meanDx, meanDy);

  // Measure coherence: if all visible anchors translate together in same direction, residual spread is small
  const residual =
    deltas.reduce((s, d) => s + Math.hypot(d.dx - meanDx, d.dy - meanDy), 0) / deltas.length;

  // Coherent whole-frame shift across >= 2 consecutive frames -> likely camera movement
  const coherentShift = meanMag > 0.055 && residual < meanMag * 0.45;
  if (coherentShift && consecutiveGlobalShiftCount >= 1) {
    return { stability: 'camera_movement', globalShiftDetected: true };
  }
  if (coherentShift) {
    return { stability: 'movement_instability', globalShiftDetected: true };
  }

  // Non-coherent high residual jitter without uniform translation -> movement instability / pose noise
  const maxMag = Math.max(...deltas.map((d) => d.mag));
  if (residual > 0.065 && maxMag > 0.11) {
    return { stability: 'movement_instability', globalShiftDetected: false };
  }

  // Normal exercise motion (e.g. hips/wrists move while feet/anchors stay grounded)
  return { stability: 'stable', globalShiftDetected: false };
}

export function analyzeBodyFramingAndEnvironment(params: {
  landmarks: PoseLandmark[];
  prevLandmarks?: PoseLandmark[] | null;
  consecutiveGlobalShiftCount?: number;
  exerciseId: CameraExerciseId;
  requiredIndices?: number[];
  minVisibility?: number;
  frameLuma?: number | null;
}): BodyEnvironmentAnalysis {
  const {
    landmarks,
    prevLandmarks = null,
    consecutiveGlobalShiftCount = 0,
    exerciseId,
    requiredIndices,
    minVisibility = 0.45,
    frameLuma = null,
  } = params;

  const spec = EXERCISE_FRAMING_SPECS[exerciseId];
  const partVisibility = {} as Record<BodyRegionPart, number>;
  const missingParts: BodyRegionPart[] = [];
  let sumVis = 0;
  const parts = Object.keys(REGION_INDICES) as BodyRegionPart[];

  for (const part of parts) {
    const score = computePartScore(landmarks, REGION_INDICES[part]);
    partVisibility[part] = score;
    sumVis += score;
    if (score < minVisibility) {
      missingParts.push(part);
    }
  }

  const missingRequiredParts = spec.requiredRegions.filter(
    (region) => partVisibility[region] < minVisibility
  );
  const reqReliabilitySum = spec.requiredRegions.reduce(
    (s, region) => s + partVisibility[region],
    0
  );
  const overallReliability =
    Math.round((reqReliabilitySum / Math.max(1, spec.requiredRegions.length)) * 100) / 100;
  const orientation = detectBodyOrientation(landmarks);

  // Evaluate framing across exercise-specific required landmarks (plus any explicit override)
  const checkIndices =
    requiredIndices && requiredIndices.length > 0 ? requiredIndices : spec.requiredIndices;
  const reqPts = checkIndices.map((i) => landmarks[i]).filter(isValidLandmark);
  let framing: ExtendedFramingStatus = 'ok';

  if (reqPts.length < checkIndices.length || missingRequiredParts.length > 0) {
    framing = 'out_of_frame';
  } else {
    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    let edgeClipped = false;
    for (const p of reqPts) {
      if (p.x < 0.03 || p.x > 0.97 || p.y < 0.03 || p.y > 0.97) {
        edgeClipped = true;
      }
    }

    const spanIndices = spec.requiredRegions.flatMap((r) => REGION_INDICES[r]);
    const spanPts = spanIndices
      .map((i) => landmarks[i])
      .filter((l) => isValidLandmark(l) && (l.visibility ?? 1) >= minVisibility);
    const boxPts = spanPts.length >= 2 ? spanPts : reqPts;
    for (const p of boxPts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const span = Math.max(maxY - minY, maxX - minX);
    if (edgeClipped) {
      framing = 'out_of_frame';
    } else if (span > spec.maxSpan) {
      framing = 'too_close';
    } else if (span < spec.minSpan) {
      framing = 'too_far';
    }
  }

  const { stability: movementStability } = classifyMovementStability({
    landmarks,
    prevLandmarks,
    consecutiveGlobalShiftCount,
  });
  const cameraShakeDetected = movementStability === 'camera_movement';

  const unsuitableAngle =
    (spec.preferredOrientation === 'horizontal' && orientation === 'upright') ||
    (spec.preferredOrientation === 'upright' && orientation === 'horizontal');

  // Separate lighting/obstruction/confidence diagnosis without guessing poor lighting blindly
  const maxPartVis = Math.max(...parts.map((p) => partVisibility[p]));
  let visibilityDiagnosis: VisibilityDiagnosis = 'ok';
  if (overallReliability < 0.45 || missingRequiredParts.length > 0) {
    if (frameLuma !== null && frameLuma < 52) {
      visibilityDiagnosis = 'likely_poor_lighting';
    } else if (maxPartVis >= 0.7 && missingRequiredParts.length > 0) {
      visibilityDiagnosis = 'body_obstruction';
    } else if (unsuitableAngle) {
      visibilityDiagnosis = 'unsuitable_camera_angle';
    } else if (frameLuma !== null && frameLuma >= 70) {
      visibilityDiagnosis = 'low_model_confidence';
    } else {
      visibilityDiagnosis = 'unknown_visibility_issue';
    }
  } else if (unsuitableAngle) {
    visibilityDiagnosis = 'unsuitable_camera_angle';
  }

  const poorLightingOrLowConfidence =
    visibilityDiagnosis === 'likely_poor_lighting' ||
    visibilityDiagnosis === 'low_model_confidence' ||
    visibilityDiagnosis === 'unknown_visibility_issue';

  // Exercise-specific actionable guidance
  let guidance = 'Positioning looks good — maintain steady framing.';
  if (visibilityDiagnosis === 'likely_poor_lighting') {
    guidance = 'Likely poor lighting — brighten the room or face a light source.';
  } else if (movementStability === 'camera_movement') {
    guidance = 'Camera movement detected — place device on a stable surface.';
  } else if (movementStability === 'movement_instability') {
    guidance = 'Movement instability detected — hold position steady briefly.';
  } else if (framing === 'out_of_frame') {
    const needsArms =
      missingRequiredParts.includes('elbows') || missingRequiredParts.includes('wrists');
    const needsLegs =
      missingRequiredParts.includes('knees') || missingRequiredParts.includes('ankles');
    if (needsArms && !needsLegs && spec.requiredRegions.length <= 3) {
      guidance = 'Show your arms clearly inside the frame.';
    } else if (needsLegs && !needsArms) {
      guidance = 'Show your legs clearly inside the frame.';
    } else if (spec.requiredRegions.length >= 4) {
      guidance = 'Show your full body inside the frame.';
    } else {
      guidance = 'Keep your body inside the frame.';
    }
  } else if (framing === 'too_close') {
    guidance = 'Move farther away so required joints stay visible.';
  } else if (framing === 'too_far') {
    guidance = 'Move closer so your joints are clearly resolved.';
  } else if (unsuitableAngle) {
    guidance =
      spec.preferredOrientation === 'horizontal'
        ? 'Move camera to your side at floor height.'
        : 'Stand upright facing or 45° angled to the camera.';
  } else if (visibilityDiagnosis === 'body_obstruction') {
    guidance = `Body obstruction detected (${missingRequiredParts.join(', ')} obscured).`;
  } else if (visibilityDiagnosis === 'low_model_confidence' || visibilityDiagnosis === 'unknown_visibility_issue') {
    guidance = 'Visibility confidence is low — adjust lighting or camera position.';
  }

  return {
    framing,
    orientation,
    partVisibility,
    missingParts,
    missingRequiredParts,
    visibilityDiagnosis,
    frameLuma,
    poorLightingOrLowConfidence,
    movementStability,
    cameraShakeDetected,
    unsuitableAngle,
    overallReliability,
    guidance,
  };
}
