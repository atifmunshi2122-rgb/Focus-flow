import {
  POSE_LANDMARKS,
  calculateJointAngle,
  distance2D,
  isValidLandmark,
  midpoint2D,
  type PoseLandmark,
} from './poseGeometry.ts';
import { normalizePoseSequenceFrame } from './temporalRecognizer.ts';
import type {
  CompletedHoldIntervalTiming,
  CompletedRepTiming,
} from './repCountingStateMachine.ts';

export type CustomExerciseStatus =
  | 'Learning'
  | 'Awaiting Validation'
  | 'Validated'
  | 'Unreliable'
  | 'Needs Recalibration'
  | 'Disabled';

export interface PoseFeatureVector {
  /** 8 normalized joint angles [0..1] + 2 relative distances [0..1] */
  features: number[];
  /** Hip-centered, torso-scaled landmark coordinates [33][x,y,vis] */
  normalizedLandmarks: number[][];
  /** Mean confidence across key body landmarks */
  reliability: number;
}

export interface CustomExerciseTemplate {
  id: string;
  createdAt: string;
  featureVectors: number[][];
  normalizedFrames: number[][][];
  durationMs: number;
}

export interface CustomExerciseProfile {
  id: string;
  name: string;
  description?: string;
  mode: 'reps' | 'isometric';
  targetReps: number;
  targetSeconds: number;
  targetSets: number;
  status: CustomExerciseStatus;
  confidenceScore: number;
  confidenceThreshold: number;
  dominantFeatureIndex: number;
  startFeatureValue: number;
  peakFeatureValue: number;
  templates: CustomExerciseTemplate[];
  validationStats?: {
    truePositives: number;
    falseNegatives: number;
    falsePositives: number;
    testedAt: string;
  };
  createdAt: string;
  lastTrainedAt: string;
}

export interface SequenceClassificationResult {
  matchedId: string | null;
  matchedName: string | null;
  confidence: number;
  secondBestId: string | null;
  secondBestConfidence: number;
  margin: number;
  bestTemplateId: string | null;
  reliability: number;
  ambiguous: boolean;
}

/**
 * Pluggable sequence classifier interface so a future validated TFLite/ONNX
 * on-device classifier can replace DTW without rewriting the app.
 */
export interface MovementSequenceClassifier {
  readonly kind: 'dtw_template' | 'ml_model';
  classify(
    sequence: PoseFeatureVector[],
    profiles: CustomExerciseProfile[]
  ): SequenceClassificationResult;
}

const KEY_ANGLE_TRIPLETS: Array<[number, number, number]> = [
  [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_ELBOW, POSE_LANDMARKS.LEFT_WRIST],
  [POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_ELBOW, POSE_LANDMARKS.RIGHT_WRIST],
  [POSE_LANDMARKS.LEFT_HIP, POSE_LANDMARKS.LEFT_KNEE, POSE_LANDMARKS.LEFT_ANKLE],
  [POSE_LANDMARKS.RIGHT_HIP, POSE_LANDMARKS.RIGHT_KNEE, POSE_LANDMARKS.RIGHT_ANKLE],
  [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_HIP, POSE_LANDMARKS.LEFT_KNEE],
  [POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_HIP, POSE_LANDMARKS.RIGHT_KNEE],
  [POSE_LANDMARKS.LEFT_HIP, POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_ELBOW],
  [POSE_LANDMARKS.RIGHT_HIP, POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_ELBOW],
];

export function extractPoseFeatureVector(landmarks: PoseLandmark[]): PoseFeatureVector {
  const normalizedLandmarks = normalizePoseSequenceFrame(landmarks);
  const features: number[] = [];

  for (const [a, b, c] of KEY_ANGLE_TRIPLETS) {
    const ang = calculateJointAngle(landmarks[a], landmarks[b], landmarks[c]);
    features.push(ang !== null ? Math.round((ang / 180) * 1000) / 1000 : 0.5);
  }

  const shW = distance2D(landmarks[POSE_LANDMARKS.LEFT_SHOULDER], landmarks[POSE_LANDMARKS.RIGHT_SHOULDER]);
  const ankW = distance2D(landmarks[POSE_LANDMARKS.LEFT_ANKLE], landmarks[POSE_LANDMARKS.RIGHT_ANKLE]);
  const legSpread = shW && shW > 1e-4 && ankW !== null ? Math.min(2, ankW / shW) / 2 : 0.35;
  features.push(Math.round(legSpread * 1000) / 1000);

  const shMid = midpoint2D(landmarks[POSE_LANDMARKS.LEFT_SHOULDER], landmarks[POSE_LANDMARKS.RIGHT_SHOULDER]);
  const wrMid = midpoint2D(landmarks[POSE_LANDMARKS.LEFT_WRIST], landmarks[POSE_LANDMARKS.RIGHT_WRIST]);
  const wristHeight =
    shMid && wrMid ? Math.max(0, Math.min(1, 0.5 + (shMid.y - wrMid.y))) : 0.5;
  features.push(Math.round(wristHeight * 1000) / 1000);

  const trackedIndices = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
  let visSum = 0;
  for (const idx of trackedIndices) {
    const lm = landmarks[idx];
    if (isValidLandmark(lm)) {
      visSum += Math.min(lm.visibility ?? 1, lm.presence ?? 1);
    }
  }
  const reliability = Math.round((visSum / trackedIndices.length) * 100) / 100;

  return { features, normalizedLandmarks, reliability };
}

function featureDistance(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 1;
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const d = a[i] - b[i];
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / len);
}

/**
 * Normalized Dynamic Time Warping (DTW) distance with Sakoe-Chiba band.
 * Returns normalized per-step distance (0 = identical, higher = more different).
 */
export function computeFeatureDtwDistance(seqA: number[][], seqB: number[][]): number {
  const n = seqA.length;
  const m = seqB.length;
  if (n === 0 || m === 0) return Number.POSITIVE_INFINITY;

  const band = Math.max(3, Math.ceil(Math.max(n, m) * 0.35));
  const INF = 1e9;
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array(m + 1).fill(INF));
  dp[0][0] = 0;

  for (let i = 1; i <= n; i++) {
    const jStart = Math.max(1, Math.floor((i * m) / n) - band);
    const jEnd = Math.min(m, Math.ceil((i * m) / n) + band);
    for (let j = jStart; j <= jEnd; j++) {
      const cost = featureDistance(seqA[i - 1], seqB[j - 1]);
      dp[i][j] = cost + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }

  return dp[n][m] / (n + m);
}

export function dtwDistanceToConfidence(distance: number): number {
  if (!Number.isFinite(distance)) return 0;
  // Tuned so distance <= 0.04 -> ~0.78+, distance >= 0.14 -> <0.40
  return Math.round(Math.exp(-distance * 6.5) * 1000) / 1000;
}

/**
 * Resamples a variable-length feature sequence to a fixed target length
 * for consistent template storage and fast DTW comparison.
 */
export function resampleFeatureSequence(seq: number[][], targetLen = 16): number[][] {
  if (seq.length === 0) return [];
  if (seq.length === targetLen) return seq.map((f) => [...f]);
  if (seq.length === 1) return Array.from({ length: targetLen }, () => [...seq[0]]);

  const out: number[][] = [];
  for (let i = 0; i < targetLen; i++) {
    const pos = (i / (targetLen - 1)) * (seq.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(seq.length - 1, Math.ceil(pos));
    const frac = pos - lo;
    const row = seq[lo].map((v, k) => Math.round((v * (1 - frac) + seq[hi][k] * frac) * 1000) / 1000);
    out.push(row);
  }
  return out;
}

/**
 * Extracts dominant moving feature axis and start/peak values across demonstrations.
 */
export function analyzeCustomTemplateDynamics(templates: CustomExerciseTemplate[]): {
  dominantFeatureIndex: number;
  startFeatureValue: number;
  peakFeatureValue: number;
} {
  if (templates.length === 0 || templates[0].featureVectors.length === 0) {
    return { dominantFeatureIndex: 0, startFeatureValue: 0.5, peakFeatureValue: 0.5 };
  }
  const numFeatures = templates[0].featureVectors[0].length;
  let bestIdx = 0;
  let bestSpan = -1;
  let bestStart = 0.5;
  let bestPeak = 0.5;

  for (let f = 0; f < numFeatures; f++) {
    let spanSum = 0;
    let startSum = 0;
    let peakSum = 0;
    for (const tpl of templates) {
      const vals = tpl.featureVectors.map((row) => row[f] ?? 0.5);
      const start = vals[0];
      let peak = start;
      let maxDev = 0;
      for (const v of vals) {
        const dev = Math.abs(v - start);
        if (dev > maxDev) {
          maxDev = dev;
          peak = v;
        }
      }
      spanSum += maxDev;
      startSum += start;
      peakSum += peak;
    }
    const avgSpan = spanSum / templates.length;
    if (avgSpan > bestSpan) {
      bestSpan = avgSpan;
      bestIdx = f;
      bestStart = Math.round((startSum / templates.length) * 1000) / 1000;
      bestPeak = Math.round((peakSum / templates.length) * 1000) / 1000;
    }
  }

  return {
    dominantFeatureIndex: bestIdx,
    startFeatureValue: bestStart,
    peakFeatureValue: bestPeak,
  };
}

export class DtwMovementClassifier implements MovementSequenceClassifier {
  readonly kind = 'dtw_template' as const;

  classify(
    sequence: PoseFeatureVector[],
    profiles: CustomExerciseProfile[]
  ): SequenceClassificationResult {
    const empty: SequenceClassificationResult = {
      matchedId: null,
      matchedName: null,
      confidence: 0,
      secondBestId: null,
      secondBestConfidence: 0,
      margin: 0,
      bestTemplateId: null,
      reliability: 0,
      ambiguous: true,
    };

    const activeProfiles = profiles.filter(
      (p) => p.status === 'Validated' && p.templates.length > 0
    );
    if (sequence.length < 6 || activeProfiles.length === 0) {
      return empty;
    }

    const avgReliability =
      sequence.reduce((s, f) => s + f.reliability, 0) / sequence.length;
    if (avgReliability < 0.45) {
      return { ...empty, reliability: Math.round(avgReliability * 100) / 100 };
    }

    const querySeq = resampleFeatureSequence(
      sequence.map((s) => s.features),
      16
    );

    const scored: Array<{
      profile: CustomExerciseProfile;
      confidence: number;
      templateId: string;
    }> = [];

    for (const profile of activeProfiles) {
      let bestConf = 0;
      let bestTplId = profile.templates[0].id;
      for (const tpl of profile.templates) {
        const dist = computeFeatureDtwDistance(querySeq, tpl.featureVectors);
        const conf = dtwDistanceToConfidence(dist);
        if (conf > bestConf) {
          bestConf = conf;
          bestTplId = tpl.id;
        }
      }
      scored.push({ profile, confidence: bestConf, templateId: bestTplId });
    }

    scored.sort((a, b) => b.confidence - a.confidence);
    const top = scored[0];
    const second = scored[1];
    const topConf = top?.confidence ?? 0;
    const secondConf = second?.confidence ?? 0;
    const margin = Math.round((topConf - secondConf) * 1000) / 1000;
    const threshold = top?.profile.confidenceThreshold ?? 0.68;

    const passesMargin = scored.length === 1 || margin >= 0.08;
    const passesThreshold = topConf >= threshold;

    if (!top || !passesThreshold || !passesMargin) {
      return {
        matchedId: null,
        matchedName: null,
        confidence: topConf,
        secondBestId: second?.profile.id ?? null,
        secondBestConfidence: secondConf,
        margin,
        bestTemplateId: top?.templateId ?? null,
        reliability: Math.round(avgReliability * 100) / 100,
        ambiguous: true,
      };
    }

    return {
      matchedId: top.profile.id,
      matchedName: top.profile.name,
      confidence: topConf,
      secondBestId: second?.profile.id ?? null,
      secondBestConfidence: secondConf,
      margin,
      bestTemplateId: top.templateId,
      reliability: Math.round(avgReliability * 100) / 100,
      ambiguous: false,
    };
  }
}

/**
 * Evaluates held-out positive validation sequences and negative/confusion sequences
 * against a candidate custom exercise profile before marking it Validated.
 */
/**
 * Builds negative validation sequences from other validated profiles plus neutral
 * static idle sequences so validation rejects static/ambiguous movements.
 */
export function buildDefaultNegativeSequences(
  candidateId: string,
  otherProfiles: CustomExerciseProfile[]
): PoseFeatureVector[][] {
  const negatives: PoseFeatureVector[][] = [];
  for (const profile of otherProfiles) {
    if (profile.id === candidateId || profile.status !== 'Validated') continue;
    for (const tpl of profile.templates) {
      if (tpl.featureVectors.length >= 4) {
        negatives.push(
          tpl.featureVectors.map((features, idx) => ({
            features,
            normalizedLandmarks: tpl.normalizedFrames[idx] ?? [],
            reliability: 0.9,
          }))
        );
      }
    }
  }
  const makeStaticSeq = (features: number[]): PoseFeatureVector[] =>
    Array.from({ length: 8 }, () => ({
      features,
      normalizedLandmarks: [],
      reliability: 0.9,
    }));
  // Neutral standing idle & static horizontal idle
  negatives.push(makeStaticSeq([1, 1, 1, 1, 0.5, 0.5, 0.5, 0.5, 0.4, 0.25]));
  negatives.push(makeStaticSeq([0.95, 0.95, 0.95, 0.95, 0.95, 0.95, 0.2, 0.2, 0.5, 0.5]));
  return negatives;
}

export function validateCustomExerciseProfile(params: {
  candidate: CustomExerciseProfile;
  positiveValidationSequences: PoseFeatureVector[][];
  negativeSequences: PoseFeatureVector[][];
  otherProfiles?: CustomExerciseProfile[];
}): {
  status: CustomExerciseStatus;
  confidenceScore: number;
  truePositives: number;
  falseNegatives: number;
  falsePositives: number;
} {
  const { candidate, positiveValidationSequences, negativeSequences, otherProfiles = [] } = params;
  const classifier = new DtwMovementClassifier();
  const tempCandidate: CustomExerciseProfile = {
    ...candidate,
    status: 'Validated',
  };
  const pool = [
    tempCandidate,
    ...otherProfiles.filter((p) => p.id !== candidate.id && p.status === 'Validated'),
  ];

  let tp = 0;
  let fn = 0;
  let fp = 0;
  let confSum = 0;

  for (const seq of positiveValidationSequences) {
    const res = classifier.classify(seq, pool);
    if (res.matchedId === candidate.id) {
      tp += 1;
      confSum += res.confidence;
    } else {
      fn += 1;
    }
  }

  for (const negSeq of negativeSequences) {
    const res = classifier.classify(negSeq, pool);
    if (res.matchedId === candidate.id) {
      fp += 1;
    }
  }

  const posCount = positiveValidationSequences.length;
  const avgConf = tp > 0 ? Math.round((confSum / tp) * 100) / 100 : 0;
  const validated = posCount > 0 && tp >= Math.ceil(posCount * 0.66) && fp === 0;

  return {
    status: validated ? 'Validated' : 'Unreliable',
    confidenceScore: avgConf,
    truePositives: tp,
    falseNegatives: fn,
    falsePositives: fp,
  };
}

/**
 * Tracks repetitions or isometric hold duration for an active custom exercise,
 * using its learned dominant feature range and requiring sequence pattern confirmation.
 * Emits the same per-rep and isometric hold timing structures as built-in exercises.
 */
export class CustomExerciseRepTracker {
  private phase: 'READY' | 'MOVING' | 'PEAK' | 'RETURNING' | 'REP_COMPLETE' = 'READY';
  private reps = 0;
  private holdMs = 0;
  private lastTimestampMs: number | null = null;
  private cycleStartMs: number | null = null;
  private peakReachedAtMs: number | null = null;
  private lastRepAtMs: number | null = null;
  private reachedPeak = false;
  private cycleMinVal: number | null = null;
  private cycleMaxVal: number | null = null;
  private cyclePeakRomPct = 0;

  // Isometric hold interval tracking
  private activeHoldStartMs: number | null = null;
  private activeHoldLastMs: number | null = null;
  private activeHoldValueSum = 0;
  private activeHoldValueCount = 0;
  private missingFrameStreak = 0;
  private readonly maxMissingGraceFrames = 4;

  constructor(private profile: CustomExerciseProfile) {}

  setProfile(profile: CustomExerciseProfile): void {
    this.profile = profile;
  }

  private resetCycleTrackers(): void {
    this.peakReachedAtMs = null;
    this.cycleMinVal = null;
    this.cycleMaxVal = null;
    this.cyclePeakRomPct = 0;
  }

  flushActiveHold(
    endedAtMs: number,
    interruptedBy: CompletedHoldIntervalTiming['interruptedBy']
  ): CompletedHoldIntervalTiming | null {
    if (this.activeHoldStartMs === null) return null;
    const endTs = Math.max(this.activeHoldStartMs, endedAtMs);
    const durationMs = Math.max(0, Math.round(endTs - this.activeHoldStartMs));
    const avgAlignmentValue =
      this.activeHoldValueCount > 0
        ? Math.round((this.activeHoldValueSum / this.activeHoldValueCount) * 1000) / 1000
        : null;
    const interval: CompletedHoldIntervalTiming = {
      startedAtMs: this.activeHoldStartMs,
      endedAtMs: endTs,
      durationMs,
      avgAlignmentValue,
      interruptedBy,
    };
    this.activeHoldStartMs = null;
    this.activeHoldLastMs = null;
    this.activeHoldValueSum = 0;
    this.activeHoldValueCount = 0;
    return durationMs > 0 ? interval : null;
  }

  reset(resetCounters = true): void {
    this.phase = 'READY';
    this.reachedPeak = false;
    this.cycleStartMs = null;
    this.lastTimestampMs = null;
    this.missingFrameStreak = 0;
    this.resetCycleTrackers();
    this.activeHoldStartMs = null;
    this.activeHoldLastMs = null;
    this.activeHoldValueSum = 0;
    this.activeHoldValueCount = 0;
    if (resetCounters) {
      this.reps = 0;
      this.holdMs = 0;
      this.lastRepAtMs = null;
    }
  }

  getSnapshot(): { reps: number; holdMs: number; phase: string } {
    return { reps: this.reps, holdMs: this.holdMs, phase: this.phase };
  }

  step(params: {
    featureVector: PoseFeatureVector;
    timestampMs: number;
    sequenceConfirmed: boolean;
  }): {
    reps: number;
    holdMs: number;
    repIncremented: boolean;
    completedRepTiming?: CompletedRepTiming;
    completedHoldInterval?: CompletedHoldIntervalTiming;
    exceededOcclusionGrace?: boolean;
  } {
    const { featureVector, timestampMs, sequenceConfirmed } = params;
    if (featureVector.reliability < 0.45) {
      this.missingFrameStreak += 1;
      const exceeded = this.missingFrameStreak > this.maxMissingGraceFrames;
      let completedHoldInterval: CompletedHoldIntervalTiming | undefined;
      if (exceeded) {
        if (this.profile.mode === 'isometric') {
          const flushed = this.flushActiveHold(
            this.activeHoldLastMs ?? timestampMs,
            'tracking_lost'
          );
          if (flushed) completedHoldInterval = flushed;
        }
        this.phase = 'READY';
        this.reachedPeak = false;
        this.cycleStartMs = null;
        this.resetCycleTrackers();
      }
      this.lastTimestampMs = null;
      return {
        reps: this.reps,
        holdMs: this.holdMs,
        repIncremented: false,
        completedHoldInterval,
        exceededOcclusionGrace: exceeded,
      };
    }

    this.missingFrameStreak = 0;
    const prevTs = this.lastTimestampMs;
    if (prevTs !== null && timestampMs <= prevTs) {
      return { reps: this.reps, holdMs: this.holdMs, repIncremented: false };
    }
    this.lastTimestampMs = timestampMs;

    const val = featureVector.features[this.profile.dominantFeatureIndex] ?? 0.5;

    if (this.profile.mode === 'isometric') {
      let completedHoldInterval: CompletedHoldIntervalTiming | undefined;
      if (sequenceConfirmed) {
        if (this.activeHoldStartMs === null) {
          this.activeHoldStartMs = timestampMs;
          this.activeHoldValueSum = val;
          this.activeHoldValueCount = 1;
        } else {
          this.activeHoldValueSum += val;
          this.activeHoldValueCount += 1;
        }
        this.activeHoldLastMs = timestampMs;
        if (prevTs !== null) {
          const dt = timestampMs - prevTs;
          if (dt > 0 && dt <= 1500) {
            this.holdMs += dt;
          }
        }
        this.phase = 'PEAK';
      } else {
        if (this.activeHoldStartMs !== null) {
          const flushed = this.flushActiveHold(
            this.activeHoldLastMs ?? timestampMs,
            'alignment_lost'
          );
          if (flushed) completedHoldInterval = flushed;
        }
        this.phase = 'READY';
      }
      return {
        reps: this.reps,
        holdMs: this.holdMs,
        repIncremented: false,
        completedHoldInterval,
      };
    }

    const start = this.profile.startFeatureValue;
    const peak = this.profile.peakFeatureValue;
    const span = Math.max(0.06, Math.abs(peak - start));
    const dir = peak >= start ? 1 : -1;
    const progress = ((val - start) * dir) / span;
    const romPct = Math.max(0, Math.min(100, Math.round(progress * 100)));

    let repIncremented = false;
    let completedRepTiming: CompletedRepTiming | undefined;

    const updateExtremes = () => {
      const scaledDeg = Math.round(val * 180 * 10) / 10;
      this.cycleMinVal =
        this.cycleMinVal === null ? scaledDeg : Math.min(this.cycleMinVal, scaledDeg);
      this.cycleMaxVal =
        this.cycleMaxVal === null ? scaledDeg : Math.max(this.cycleMaxVal, scaledDeg);
      this.cyclePeakRomPct = Math.max(this.cyclePeakRomPct, romPct);
    };

    switch (this.phase) {
      case 'READY':
      case 'REP_COMPLETE': {
        if (this.phase === 'REP_COMPLETE' && progress <= 0.25) {
          this.phase = 'READY';
          this.reachedPeak = false;
          this.cycleStartMs = null;
          this.resetCycleTrackers();
        } else if (progress >= 0.35) {
          this.phase = 'MOVING';
          this.cycleStartMs = timestampMs;
          this.resetCycleTrackers();
          updateExtremes();
          if (progress >= 0.72) {
            this.phase = 'PEAK';
            this.reachedPeak = true;
            this.peakReachedAtMs = timestampMs;
          }
        }
        break;
      }
      case 'MOVING': {
        updateExtremes();
        if (progress >= 0.72) {
          this.phase = 'PEAK';
          this.reachedPeak = true;
          this.peakReachedAtMs = timestampMs;
        } else if (progress <= 0.2) {
          this.phase = 'READY';
          this.cycleStartMs = null;
          this.reachedPeak = false;
          this.resetCycleTrackers();
        }
        break;
      }
      case 'PEAK':
      case 'RETURNING': {
        updateExtremes();
        if (progress <= 0.25 && this.reachedPeak && sequenceConfirmed) {
          const pastCooldown = this.lastRepAtMs === null || timestampMs - this.lastRepAtMs >= 400;
          const longEnough = this.cycleStartMs === null || timestampMs - this.cycleStartMs >= 380;
          if (pastCooldown && longEnough) {
            const startMs = this.cycleStartMs ?? timestampMs;
            const durationMs = Math.max(0, Math.round(timestampMs - startMs));
            const eccentricMs =
              this.peakReachedAtMs !== null
                ? Math.max(0, Math.round(this.peakReachedAtMs - startMs))
                : null;
            const concentricMs =
              this.peakReachedAtMs !== null
                ? Math.max(0, Math.round(timestampMs - this.peakReachedAtMs))
                : null;

            this.reps += 1;
            this.lastRepAtMs = timestampMs;
            this.phase = 'REP_COMPLETE';
            repIncremented = true;
            completedRepTiming = {
              repNumber: this.reps,
              startedAtMs: startMs,
              bottomReachedAtMs: this.peakReachedAtMs,
              completedAtMs: timestampMs,
              durationMs,
              eccentricMs,
              concentricMs,
              romMin: this.cycleMinVal,
              romMax: this.cycleMaxVal,
              peakRomPct: this.cyclePeakRomPct,
            };
          } else {
            this.phase = 'READY';
          }
          this.reachedPeak = false;
          this.cycleStartMs = null;
          this.resetCycleTrackers();
        } else if (progress < 0.65 && progress > 0.25) {
          this.phase = 'RETURNING';
        }
        break;
      }
    }

    return { reps: this.reps, holdMs: this.holdMs, repIncremented, completedRepTiming };
  }
}
