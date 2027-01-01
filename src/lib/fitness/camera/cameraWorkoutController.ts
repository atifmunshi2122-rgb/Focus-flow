import {
  EXERCISE_DETECTOR_REGISTRY,
  type CameraExerciseId,
  type ExerciseMetricsSample,
  type RecognizedMovementId,
} from './exerciseDetectorRegistry.ts';
import {
  POSE_LANDMARKS,
  SKELETON_CONNECTIONS,
  evaluateFraming,
  hasMinimumVisibility,
  isValidLandmark,
  smoothLandmarks,
  type FramingStatus,
  type PoseLandmark,
} from './poseGeometry.ts';
import { evaluatePostureFeedback, type PostureFeedbackResult } from './postureFeedbackEngine.ts';
import { RepCountingStateMachine, type RepPhase } from './repCountingStateMachine.ts';
import {
  TemporalExerciseRecognizer,
  detectBodyOrientation,
  normalizePoseSequenceFrame,
  type BodyOrientation,
} from './temporalRecognizer.ts';
import {
  analyzeBodyFramingAndEnvironment,
  classifyMovementStability,
  type BodyEnvironmentAnalysis,
} from './smartFraming.ts';
import {
  CalibrationSessionCollector,
  type CalibrationProgressSnapshot,
  type ExerciseCalibrationProfile,
} from './personalCalibration.ts';
import {
  CustomExerciseRepTracker,
  DtwMovementClassifier,
  extractPoseFeatureVector,
  type CustomExerciseProfile,
  type PoseFeatureVector,
} from './customMovementRecognizer.ts';
import {
  DetectionReliabilityGuard,
  type ReliabilityEvaluation,
  type ReliabilityStatus,
} from './detectionReliabilityGuard.ts';
import {
  MovementQualitySessionTracker,
  type RepPerformanceRecord,
  type WorkoutCameraAnalyticsSummary,
} from './movementQualityEngine.ts';
import type { AdaptivePerformanceSnapshot } from './adaptivePerformanceScheduler.ts';

export type CameraErrorKind = 'permission_denied' | 'camera_unavailable' | 'stream_error';

export function classifyCameraError(err: unknown): { kind: CameraErrorKind; message: string } {
  const name = err instanceof Error ? err.name : '';
  const detail = err instanceof Error ? err.message : '';
  if (name === 'SecurityError') {
    return {
      kind: 'permission_denied',
      message: `Camera blocked by browser security context (${name}${detail ? `: ${detail}` : ''}). Use HTTPS or localhost, or switch to Manual Workout Fallback.`,
    };
  }
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    const policyBlocked = /permissions? policy|feature policy/i.test(detail);
    return {
      kind: 'permission_denied',
      message: policyBlocked
        ? `Camera blocked by Permissions-Policy (${name}: ${detail}).`
        : `Camera permission was denied (${name}${detail ? `: ${detail}` : ''}). Allow camera access in browser settings or use Manual Workout Fallback.`,
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return {
      kind: 'camera_unavailable',
      message: `No compatible camera was found on this device (${name}${detail ? `: ${detail}` : ''}). You can continue with Manual Workout Fallback.`,
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return {
      kind: 'stream_error',
      message: `Camera hardware is busy or unreadable (${name}${detail ? `: ${detail}` : ''}). Close other apps using the camera and retry.`,
    };
  }
  return {
    kind: 'stream_error',
    message: err instanceof Error ? `${name || 'Error'}: ${err.message}` : 'Unable to start camera stream.',
  };
}

export interface SessionExerciseCounter {
  exerciseId: string;
  name: string;
  mode: 'reps' | 'isometric';
  reps: number;
  holdMs: number;
  isCustom?: boolean;
}

export interface CameraDiagnosticsSnapshot {
  poseCount: number;
  inferenceMs: number;
  delegate: 'GPU' | 'CPU';
  usingWorldLandmarks: boolean;
  overallVisibility: number;
  upperBodyVisibility: number;
  lowerBodyVisibility: number;
  framing: FramingStatus;
  orientation: BodyOrientation;
  recognitionScores: Record<CameraExerciseId, number>;
  topCandidate: CameraExerciseId | null;
  topScore: number;
  secondCandidate: CameraExerciseId | null;
  secondScore: number;
  confidenceMargin: number;
  jointAngle: number | null;
  calibratedBaseline: number | null;
  romPct: number;
  phase: RepPhase;
  activeExerciseId: CameraExerciseId;
  statusReason: string;
  reliabilityStatus: ReliabilityStatus;
}

export interface CameraFrameAnalysis {
  landmarks: PoseLandmark[];
  trackingOk: boolean;
  framing: FramingStatus;
  activeExerciseId: CameraExerciseId;
  activeCustomExerciseId: string | null;
  activeCustomExerciseName: string | null;
  recognizedMovement: RecognizedMovementId;
  unknownMovementDetected: boolean;
  unknownSampleCount: number;
  multiplePeopleDetected: boolean;
  phase: RepPhase;
  reps: number;
  holdMs: number;
  repIncremented: boolean;
  romPct: number;
  feedback: PostureFeedbackResult;
  sample: ExerciseMetricsSample | null;
  sessionCounters: SessionExerciseCounter[];
  diagnostics: CameraDiagnosticsSnapshot;
  environment: BodyEnvironmentAnalysis | null;
  calibration: CalibrationProgressSnapshot;
  reliability: ReliabilityEvaluation;
  lastRepRecord: RepPerformanceRecord | null;
}

function avgRegionVisibility(landmarks: PoseLandmark[], indices: number[]): number {
  if (!landmarks.length) return 0;
  let sum = 0;
  let count = 0;
  for (const idx of indices) {
    const lm = landmarks[idx];
    if (isValidLandmark(lm)) {
      sum += typeof lm.visibility === 'number' ? lm.visibility : 1;
      count += 1;
    }
  }
  return count > 0 ? Math.round((sum / indices.length) * 100) / 100 : 0;
}

export class CameraWorkoutController {
  private stream: MediaStream | null = null;
  private smoothed: PoseLandmark[] | null = null;
  private machines = new Map<CameraExerciseId, RepCountingStateMachine>();
  private recognizer = new TemporalExerciseRecognizer(15);
  private exerciseId: CameraExerciseId;
  private autoDetectMode: boolean;
  private recognizedMovement: RecognizedMovementId;
  private pendingCandidate: RecognizedMovementId | null = null;
  private pendingStreak = 0;
  private unknownSampleCount = 0;
  private normalizedSequenceBuffer: number[][][] = [];
  private paused = false;
  private prevRawLandmarks: PoseLandmark[] | null = null;
  private consecutiveGlobalShiftCount = 0;
  private calibrations: Partial<Record<CameraExerciseId, ExerciseCalibrationProfile>> = {};
  private calibrationCollector: CalibrationSessionCollector;
  private calibrationActive = false;
  private customProfiles: CustomExerciseProfile[] = [];
  private activeCustomId: string | null = null;
  private customTrackers = new Map<string, CustomExerciseRepTracker>();
  private customClassifier = new DtwMovementClassifier();
  private featureWindow: PoseFeatureVector[] = [];
  private reliabilityGuards = new Map<string, DetectionReliabilityGuard>();
  private qualityTracker = new MovementQualitySessionTracker();
  private lastProcessedTsMs = 0;

  constructor(
    initialExerciseId: CameraExerciseId = 'squat',
    options?: {
      autoDetect?: boolean;
      calibrations?: Partial<Record<CameraExerciseId, ExerciseCalibrationProfile>>;
      customProfiles?: CustomExerciseProfile[];
    }
  ) {
    this.exerciseId = initialExerciseId;
    this.recognizedMovement = initialExerciseId;
    this.autoDetectMode = options?.autoDetect ?? false;
    this.calibrationCollector = new CalibrationSessionCollector(initialExerciseId, {
      neutralSamples: 4,
      movementSamples: 4,
      requireGuidedMovement: true,
    });
    if (options?.calibrations) {
      this.loadCalibrations(options.calibrations);
    }
    if (options?.customProfiles) {
      this.setCustomProfiles(options.customProfiles);
    }
    this.getOrCreateMachine(initialExerciseId);
  }

  setCustomProfiles(profiles: CustomExerciseProfile[]): void {
    this.customProfiles = profiles.filter((p) => p.status === 'Validated');
    for (const p of this.customProfiles) {
      const existing = this.customTrackers.get(p.id);
      if (existing) {
        existing.setProfile(p);
      } else {
        this.customTrackers.set(p.id, new CustomExerciseRepTracker(p));
      }
    }
  }

  setCustomExercise(customId: string | null): void {
    this.activeCustomId = customId;
    if (customId) {
      this.pendingCandidate = null;
      this.pendingStreak = 0;
    }
  }

  loadCalibrations(map: Partial<Record<CameraExerciseId, ExerciseCalibrationProfile>>): void {
    this.calibrations = { ...map };
    const existing = this.calibrations[this.exerciseId] ?? null;
    this.calibrationCollector.setProfile(existing);
    if (existing) {
      this.getOrCreateMachine(this.exerciseId).setCalibratedBaseline(existing.baselinePrimaryAngle);
    }
  }

  startCalibration(): CalibrationProgressSnapshot {
    this.calibrationActive = true;
    this.calibrationCollector.reset(this.exerciseId);
    return this.calibrationCollector.getSnapshot();
  }

  resetCalibration(exerciseId: CameraExerciseId = this.exerciseId): CalibrationProgressSnapshot {
    delete this.calibrations[exerciseId];
    this.getOrCreateMachine(exerciseId).setCalibratedBaseline(null);
    if (exerciseId === this.exerciseId) {
      this.calibrationActive = false;
      this.calibrationCollector.reset(exerciseId);
    }
    return this.calibrationCollector.getSnapshot();
  }

  getCalibrationSnapshot(): CalibrationProgressSnapshot {
    return this.calibrationCollector.getSnapshot();
  }

  private getOrCreateMachine(id: CameraExerciseId): RepCountingStateMachine {
    let machine = this.machines.get(id);
    if (!machine) {
      machine = new RepCountingStateMachine(EXERCISE_DETECTOR_REGISTRY[id]);
      if (this.paused) {
        machine.setPaused(true);
      }
      this.machines.set(id, machine);
    }
    return machine;
  }

  setAutoDetect(enabled: boolean): void {
    this.autoDetectMode = enabled;
    this.pendingCandidate = null;
    this.pendingStreak = 0;
    this.recognizer.reset();
    if (!enabled) {
      this.recognizedMovement = this.exerciseId;
    }
  }

  isAutoDetect(): boolean {
    return this.autoDetectMode;
  }

  setExercise(exerciseId: CameraExerciseId): void {
    this.exerciseId = exerciseId;
    this.activeCustomId = null;
    this.recognizedMovement = exerciseId;
    this.pendingCandidate = null;
    this.pendingStreak = 0;
    this.smoothed = null;
    this.recognizer.reset();
    this.calibrationCollector.reset(exerciseId);
    const existingCal = this.calibrations[exerciseId] ?? null;
    if (existingCal) {
      this.calibrationCollector.setProfile(existingCal);
      this.getOrCreateMachine(exerciseId).setCalibratedBaseline(existingCal.baselinePrimaryAngle);
    }
    this.getOrCreateMachine(exerciseId);
  }

  private getReliabilityGuard(key: string): DetectionReliabilityGuard {
    let guard = this.reliabilityGuards.get(key);
    if (!guard) {
      guard = new DetectionReliabilityGuard();
      this.reliabilityGuards.set(key, guard);
    }
    return guard;
  }

  private flushActiveHoldsFor(interruptedBy: 'paused' | 'completed'): void {
    const endTs = this.lastProcessedTsMs || Date.now();
    for (const [id, machine] of this.machines.entries()) {
      const rule = EXERCISE_DETECTOR_REGISTRY[id];
      if (rule.mode !== 'isometric') continue;
      const flushed = machine.flushActiveHold(endTs, interruptedBy);
      if (flushed) {
        this.qualityTracker.recordIsometricHoldInterval({
          exerciseId: id,
          exerciseName: rule.name,
          isCustom: false,
          validated: true,
          startedAtMs: flushed.startedAtMs,
          endedAtMs: flushed.endedAtMs,
          avgAlignmentValue: flushed.avgAlignmentValue,
          interruptedBy: flushed.interruptedBy,
        });
      }
    }
    for (const cp of this.customProfiles) {
      if (cp.mode !== 'isometric') continue;
      const tracker = this.customTrackers.get(cp.id);
      const flushed = tracker?.flushActiveHold(endTs, interruptedBy);
      if (flushed) {
        this.qualityTracker.recordIsometricHoldInterval({
          exerciseId: cp.id,
          exerciseName: cp.name,
          isCustom: true,
          validated: cp.status === 'Validated',
          startedAtMs: flushed.startedAtMs,
          endedAtMs: flushed.endedAtMs,
          avgAlignmentValue: flushed.avgAlignmentValue,
          interruptedBy: flushed.interruptedBy,
        });
      }
    }
  }

  setPaused(paused: boolean): void {
    if (paused && !this.paused) {
      this.flushActiveHoldsFor('paused');
    }
    this.paused = paused;
    for (const machine of this.machines.values()) {
      machine.setPaused(paused);
    }
  }

  resetReps(): void {
    for (const machine of this.machines.values()) {
      machine.reset(true);
    }
    for (const tracker of this.customTrackers.values()) {
      tracker.reset(true);
    }
    for (const guard of this.reliabilityGuards.values()) {
      guard.reset();
    }
    this.qualityTracker.reset();
    this.unknownSampleCount = 0;
    this.normalizedSequenceBuffer = [];
    this.featureWindow = [];
    this.recognizer.reset();
  }

  resetExercise(exerciseId: string): void {
    const endTs = this.lastProcessedTsMs || Date.now();
    if (this.customTrackers.has(exerciseId)) {
      const cp = this.customProfiles.find((p) => p.id === exerciseId);
      const tracker = this.customTrackers.get(exerciseId);
      if (cp?.mode === 'isometric' && tracker) {
        const flushed = tracker.flushActiveHold(endTs, 'completed');
        if (flushed) {
          this.qualityTracker.recordIsometricHoldInterval({
            exerciseId: cp.id,
            exerciseName: cp.name,
            isCustom: true,
            validated: cp.status === 'Validated',
            startedAtMs: flushed.startedAtMs,
            endedAtMs: flushed.endedAtMs,
            avgAlignmentValue: flushed.avgAlignmentValue,
            interruptedBy: flushed.interruptedBy,
          });
        }
      }
      tracker?.reset(true);
      this.reliabilityGuards.get(exerciseId)?.reset();
      this.qualityTracker.resetExerciseCycle(exerciseId);
      return;
    }
    const rule = EXERCISE_DETECTOR_REGISTRY[exerciseId as CameraExerciseId];
    const machine = this.machines.get(exerciseId as CameraExerciseId);
    if (rule?.mode === 'isometric' && machine) {
      const flushed = machine.flushActiveHold(endTs, 'completed');
      if (flushed) {
        this.qualityTracker.recordIsometricHoldInterval({
          exerciseId,
          exerciseName: rule.name,
          isCustom: false,
          validated: true,
          startedAtMs: flushed.startedAtMs,
          endedAtMs: flushed.endedAtMs,
          avgAlignmentValue: flushed.avgAlignmentValue,
          interruptedBy: flushed.interruptedBy,
        });
      }
    }
    machine?.reset(true);
    this.reliabilityGuards.get(exerciseId)?.reset();
    this.qualityTracker.resetExerciseCycle(exerciseId);
  }

  getSessionAnalyticsSnapshot(
    performanceTelemetry: AdaptivePerformanceSnapshot | null = null
  ): WorkoutCameraAnalyticsSummary {
    return this.qualityTracker.buildSummary(performanceTelemetry);
  }

  finalizeSessionAnalytics(
    performanceTelemetry: AdaptivePerformanceSnapshot | null = null
  ): WorkoutCameraAnalyticsSummary {
    this.flushActiveHoldsFor('completed');
    return this.qualityTracker.buildSummary(performanceTelemetry);
  }

  getNormalizedSampleSequence(): number[][][] {
    return this.normalizedSequenceBuffer.map((frame) => frame.map((pt) => [...pt]));
  }

  clearSampleSequence(): void {
    this.unknownSampleCount = 0;
    this.normalizedSequenceBuffer = [];
  }

  getSessionCounters(): SessionExerciseCounter[] {
    const out: SessionExerciseCounter[] = [];
    for (const [id, machine] of this.machines.entries()) {
      const snap = machine.getSnapshot();
      const rule = EXERCISE_DETECTOR_REGISTRY[id];
      if (snap.reps > 0 || snap.holdMs > 0 || (!this.activeCustomId && id === this.exerciseId)) {
        out.push({
          exerciseId: id,
          name: rule.name,
          mode: rule.mode,
          reps: snap.reps,
          holdMs: snap.holdMs,
          isCustom: false,
        });
      }
    }
    for (const cp of this.customProfiles) {
      const tracker = this.customTrackers.get(cp.id);
      if (!tracker) continue;
      const snap = tracker.getSnapshot();
      if (snap.reps > 0 || snap.holdMs > 0 || this.activeCustomId === cp.id) {
        out.push({
          exerciseId: cp.id,
          name: cp.name,
          mode: cp.mode,
          reps: snap.reps,
          holdMs: snap.holdMs,
          isCustom: true,
        });
      }
    }
    return out;
  }

  getStream(): MediaStream | null {
    return this.stream;
  }

  async startCamera(facingMode: 'user' | 'environment' = 'user'): Promise<MediaStream> {
    this.stopCamera();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      const err = new Error('Camera API unavailable in this browser');
      err.name = 'NotFoundError';
      throw err;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode,
        width: { ideal: 640 },
        height: { ideal: 480 },
      },
      audio: false,
    });
    this.stream = stream;
    return stream;
  }

  stopCamera(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop failure
        }
      }
      this.stream = null;
    }
    this.smoothed = null;
    this.prevRawLandmarks = null;
    this.consecutiveGlobalShiftCount = 0;
    this.recognizer.reset();
  }

  processLandmarks(
    rawLandmarks: PoseLandmark[] | null,
    timestampMs: number,
    meta?: {
      poseCount?: number;
      inferenceMs?: number;
      worldLandmarks?: PoseLandmark[] | null;
      delegate?: 'GPU' | 'CPU';
      frameLuma?: number | null;
    }
  ): CameraFrameAnalysis {
    if (Number.isFinite(timestampMs)) {
      this.lastProcessedTsMs = timestampMs;
    }
    const poseCount = meta?.poseCount ?? (rawLandmarks && rawLandmarks.length > 0 ? 1 : 0);
    const inferenceMs = meta?.inferenceMs ?? 0;
    const delegate = meta?.delegate ?? 'CPU';
    const frameLuma = meta?.frameLuma ?? null;
    const worldLandmarks = meta?.worldLandmarks ?? null;
    const usingWorldLandmarks = Array.isArray(worldLandmarks) && worldLandmarks.length > 0;
    const multiplePeopleDetected = poseCount > 1;
    const currentMachine = this.getOrCreateMachine(this.exerciseId);
    const currentRule = EXERCISE_DETECTOR_REGISTRY[this.exerciseId];
    const emptyScores = {} as Record<CameraExerciseId, number>;
    for (const id of Object.keys(EXERCISE_DETECTOR_REGISTRY) as CameraExerciseId[]) {
      emptyScores[id] = 0;
    }

    if (!rawLandmarks || rawLandmarks.length === 0) {
      const lossRes = currentMachine.handleTrackingLostWithInterval(timestampMs);
      const snap = lossRes.snapshot;
      const guard = this.getReliabilityGuard(this.exerciseId);
      const reliability = guard.recordTrackingLoss(lossRes.exceededGrace);
      if (lossRes.completedHoldInterval) {
        this.qualityTracker.recordIsometricHoldInterval({
          exerciseId: this.exerciseId,
          exerciseName: currentRule.name,
          isCustom: false,
          validated: true,
          startedAtMs: lossRes.completedHoldInterval.startedAtMs,
          endedAtMs: lossRes.completedHoldInterval.endedAtMs,
          avgAlignmentValue: lossRes.completedHoldInterval.avgAlignmentValue,
          interruptedBy: lossRes.completedHoldInterval.interruptedBy,
        });
      }
      if (lossRes.exceededGrace) {
        this.qualityTracker.recordReliabilityEvent({
          exerciseId: this.exerciseId,
          exerciseName: currentRule.name,
          isCustom: false,
          validated: true,
          mode: currentRule.mode,
          event: 'interruption',
        });
      }
      const feedback = evaluatePostureFeedback({
        exerciseId: this.exerciseId,
        trackingOk: false,
        framing: 'out_of_frame',
        phase: snap.phase,
        sample: null,
      });
      return {
        landmarks: [],
        trackingOk: false,
        framing: 'out_of_frame',
        activeExerciseId: this.exerciseId,
        activeCustomExerciseId: this.activeCustomId,
        activeCustomExerciseName:
          this.customProfiles.find((p) => p.id === this.activeCustomId)?.name ?? null,
        recognizedMovement: this.recognizedMovement,
        unknownMovementDetected: false,
        unknownSampleCount: this.unknownSampleCount,
        multiplePeopleDetected,
        phase: snap.phase,
        reps: snap.reps,
        holdMs: snap.holdMs,
        repIncremented: false,
        romPct: 0,
        feedback,
        sample: null,
        sessionCounters: this.getSessionCounters(),
        environment: null,
        calibration: this.calibrationCollector.getSnapshot(),
        reliability,
        lastRepRecord: null,
        diagnostics: {
          poseCount,
          inferenceMs,
          delegate,
          usingWorldLandmarks: false,
          overallVisibility: 0,
          upperBodyVisibility: 0,
          lowerBodyVisibility: 0,
          framing: 'out_of_frame',
          orientation: 'unknown',
          recognitionScores: emptyScores,
          topCandidate: null,
          topScore: 0,
          secondCandidate: null,
          secondScore: 0,
          confidenceMargin: 0,
          jointAngle: null,
          calibratedBaseline: snap.calibratedBaseline,
          romPct: 0,
          phase: snap.phase,
          activeExerciseId: this.exerciseId,
          statusReason: lossRes.exceededGrace
            ? 'Tracking lost — full body not visible'
            : 'Brief occlusion — preserving current movement progress',
          reliabilityStatus: reliability.status,
        },
      };
    }

    this.smoothed = smoothLandmarks(this.smoothed, rawLandmarks, 0.45);
    const shiftProbe = classifyMovementStability({
      landmarks: this.smoothed,
      prevLandmarks: this.prevRawLandmarks,
      consecutiveGlobalShiftCount: this.consecutiveGlobalShiftCount,
    });
    this.consecutiveGlobalShiftCount = shiftProbe.globalShiftDetected
      ? this.consecutiveGlobalShiftCount + 1
      : 0;

    const activeRuleForEnv = EXERCISE_DETECTOR_REGISTRY[this.exerciseId];
    const envAnalysis = analyzeBodyFramingAndEnvironment({
      landmarks: this.smoothed,
      prevLandmarks: this.prevRawLandmarks,
      consecutiveGlobalShiftCount: this.consecutiveGlobalShiftCount,
      exerciseId: this.exerciseId,
      requiredIndices: activeRuleForEnv.requiredLandmarks,
      minVisibility: activeRuleForEnv.minVisibility,
      frameLuma,
    });
    this.prevRawLandmarks = this.smoothed.map((l) => ({ ...l }));

    if (this.calibrationActive) {
      const calSnap = this.calibrationCollector.pushFrame({
        imageLandmarks: this.smoothed,
        worldLandmarks,
        env: envAnalysis,
        multiplePeopleDetected,
      });
      if (calSnap.status === 'ready' && calSnap.profile) {
        this.calibrations[this.exerciseId] = calSnap.profile;
        this.getOrCreateMachine(this.exerciseId).setCalibratedBaseline(
          calSnap.profile.baselinePrimaryAngle
        );
        this.calibrationActive = false;
      }
    }
    const upperBodyVisibility = avgRegionVisibility(this.smoothed, [0, 11, 12, 13, 14, 15, 16]);
    const lowerBodyVisibility = avgRegionVisibility(this.smoothed, [23, 24, 25, 26, 27, 28]);
    const overallVisibility = Math.round(((upperBodyVisibility + lowerBodyVisibility) / 2) * 100) / 100;
    const orientation = detectBodyOrientation(this.smoothed);

    const temporal = this.recognizer.pushFrame(this.smoothed, timestampMs);
    const featVec = extractPoseFeatureVector(this.smoothed);
    this.featureWindow.push(featVec);
    if (this.featureWindow.length > 20) this.featureWindow.shift();

    if (this.autoDetectMode && !this.calibrationActive) {
      const torsoVisible =
        hasMinimumVisibility(this.smoothed, [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_HIP], 0.4) ||
        hasMinimumVisibility(this.smoothed, [POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_HIP], 0.4);

      if (torsoVisible && temporal.windowSize >= 3) {
        if (temporal.exerciseId === this.pendingCandidate) {
          this.pendingStreak += 1;
        } else {
          this.pendingCandidate = temporal.exerciseId;
          this.pendingStreak = 1;
        }

        const switchThreshold = temporal.exerciseId === 'unknown' ? 3 : 2;
        if (this.pendingStreak >= switchThreshold) {
          this.recognizedMovement = temporal.exerciseId;
          if (temporal.exerciseId !== 'unknown') {
            this.activeCustomId = null;
            if (temporal.exerciseId !== this.exerciseId) {
              this.exerciseId = temporal.exerciseId;
              this.getOrCreateMachine(temporal.exerciseId);
            }
          }
        }
      }
    }

    // Only attempt custom exercise DTW recognition when predefined exercises did not match
    if (
      (this.autoDetectMode && this.recognizedMovement === 'unknown' && this.customProfiles.length > 0) ||
      (!this.autoDetectMode && this.activeCustomId)
    ) {
      const targetPool = this.activeCustomId
        ? this.customProfiles.filter((p) => p.id === this.activeCustomId)
        : this.customProfiles;
      const customMatch = this.customClassifier.classify(this.featureWindow, targetPool);
      const activeCustom = customMatch.matchedId
        ? this.customProfiles.find((p) => p.id === customMatch.matchedId)
        : this.activeCustomId
        ? this.customProfiles.find((p) => p.id === this.activeCustomId)
        : undefined;

      if (activeCustom && (customMatch.matchedId === activeCustom.id || !this.autoDetectMode)) {
        this.activeCustomId = activeCustom.id;
        let tracker = this.customTrackers.get(activeCustom.id);
        if (!tracker) {
          tracker = new CustomExerciseRepTracker(activeCustom);
          this.customTrackers.set(activeCustom.id, tracker);
        }

        const isValidatedCustom = activeCustom.status === 'Validated';
        const templateDurations = activeCustom.templates
          .map((t) => t.durationMs)
          .filter((d) => Number.isFinite(d) && d > 0);
        const avgTemplateDurationMs =
          templateDurations.length > 0
            ? templateDurations.reduce((s, d) => s + d, 0) / templateDurations.length
            : null;
        const dominantVal = featVec.features[activeCustom.dominantFeatureIndex] ?? 0.5;
        const customGuard = this.getReliabilityGuard(activeCustom.id);
        const customReliability =
          featVec.reliability >= 0.45
            ? customGuard.evaluateFrame({
                exerciseId: activeCustom.id,
                primaryValue: dominantVal * 180,
                landmarks: this.smoothed,
                activeIndices: [11, 12, 13, 14, 23, 24, 25, 26],
                timestampMs,
              })
            : customGuard.recordTrackingLoss(false);

        if (featVec.reliability >= 0.45 && !customReliability.accepted) {
          if (
            customReliability.status === 'impossible_jump' ||
            customReliability.status === 'unstable_landmarks'
          ) {
            this.qualityTracker.recordReliabilityEvent({
              exerciseId: activeCustom.id,
              exerciseName: activeCustom.name,
              isCustom: true,
              validated: isValidatedCustom,
              mode: activeCustom.mode,
              event: customReliability.status,
            });
          }
          const snap = tracker.getSnapshot();
          return {
            landmarks: this.smoothed,
            trackingOk: false,
            framing: envAnalysis.framing === 'too_far' ? 'out_of_frame' : envAnalysis.framing,
            activeExerciseId: this.exerciseId,
            activeCustomExerciseId: activeCustom.id,
            activeCustomExerciseName: activeCustom.name,
            recognizedMovement: this.recognizedMovement,
            unknownMovementDetected: false,
            unknownSampleCount: this.unknownSampleCount,
            multiplePeopleDetected,
            phase: 'READY',
            reps: snap.reps,
            holdMs: snap.holdMs,
            repIncremented: false,
            romPct: Math.round(customMatch.confidence * 100),
            feedback: {
              message:
                customReliability.reason ??
                'Unstable landmark reading — holding current movement progress.',
              severity: 'caution',
              highlightWarning: true,
            },
            sample: null,
            sessionCounters: this.getSessionCounters(),
            environment: envAnalysis,
            calibration: this.calibrationCollector.getSnapshot(),
            reliability: customReliability,
            lastRepRecord: null,
            diagnostics: {
              poseCount,
              inferenceMs,
              delegate,
              usingWorldLandmarks,
              overallVisibility,
              upperBodyVisibility,
              lowerBodyVisibility,
              framing: envAnalysis.framing === 'too_far' ? 'out_of_frame' : envAnalysis.framing,
              orientation: temporal.orientation,
              recognitionScores: temporal.scores,
              topCandidate: temporal.topCandidate,
              topScore: customMatch.confidence,
              secondCandidate: temporal.secondCandidate,
              secondScore: customMatch.secondBestConfidence,
              confidenceMargin: customMatch.margin,
              jointAngle: null,
              calibratedBaseline: null,
              romPct: Math.round(customMatch.confidence * 100),
              phase: 'READY',
              activeExerciseId: this.exerciseId,
              statusReason: customReliability.reason ?? 'Unreliable landmark reading',
              reliabilityStatus: customReliability.status,
            },
          };
        }

        if (featVec.reliability >= 0.45) {
          this.qualityTracker.observeFrame({
            exerciseId: activeCustom.id,
            exerciseName: activeCustom.name,
            isCustom: true,
            validated: isValidatedCustom,
            mode: activeCustom.mode,
            landmarks: this.smoothed,
            worldLandmarks,
            landmarkReliability: featVec.reliability,
            customTemplateDurationMs: avgTemplateDurationMs,
          });
        }

        const stepRes = tracker.step({
          featureVector: featVec,
          timestampMs,
          sequenceConfirmed: customMatch.matchedId === activeCustom.id,
        });

        if (stepRes.exceededOcclusionGrace) {
          customGuard.recordTrackingLoss(true);
          this.qualityTracker.recordReliabilityEvent({
            exerciseId: activeCustom.id,
            exerciseName: activeCustom.name,
            isCustom: true,
            validated: isValidatedCustom,
            mode: activeCustom.mode,
            event: 'interruption',
          });
        }

        if (stepRes.completedHoldInterval) {
          this.qualityTracker.recordIsometricHoldInterval({
            exerciseId: activeCustom.id,
            exerciseName: activeCustom.name,
            isCustom: true,
            validated: isValidatedCustom,
            startedAtMs: stepRes.completedHoldInterval.startedAtMs,
            endedAtMs: stepRes.completedHoldInterval.endedAtMs,
            avgAlignmentValue: stepRes.completedHoldInterval.avgAlignmentValue,
            interruptedBy: stepRes.completedHoldInterval.interruptedBy,
          });
        }

        let lastRepRecord: RepPerformanceRecord | null = null;
        if (stepRes.completedRepTiming) {
          lastRepRecord = this.qualityTracker.recordCompletedRep({
            exerciseId: activeCustom.id,
            exerciseName: activeCustom.name,
            isCustom: true,
            validated: isValidatedCustom,
            repNumber: stepRes.completedRepTiming.repNumber,
            startedAtMs: stepRes.completedRepTiming.startedAtMs,
            completedAtMs: stepRes.completedRepTiming.completedAtMs,
            eccentricMs: stepRes.completedRepTiming.eccentricMs,
            concentricMs: stepRes.completedRepTiming.concentricMs,
            romMin: stepRes.completedRepTiming.romMin,
            romMax: stepRes.completedRepTiming.romMax,
            romPct: stepRes.completedRepTiming.peakRomPct,
            customTemplateDurationMs: avgTemplateDurationMs,
          });
        }

        const effectiveCustomReliability: ReliabilityEvaluation =
          stepRes.exceededOcclusionGrace
            ? {
                accepted: false,
                status: 'tracking_lost',
                reason: 'Tracking lost — custom exercise cycle reset',
                angleDeltaDeg: null,
                angularVelocityDegPerSec: null,
                landmarkJitter: 0,
              }
            : customReliability;

        return {
          landmarks: this.smoothed,
          trackingOk: featVec.reliability >= 0.45,
          framing: envAnalysis.framing === 'too_far' ? 'out_of_frame' : envAnalysis.framing,
          activeExerciseId: this.exerciseId,
          activeCustomExerciseId: activeCustom.id,
          activeCustomExerciseName: activeCustom.name,
          recognizedMovement: this.recognizedMovement,
          unknownMovementDetected: false,
          unknownSampleCount: this.unknownSampleCount,
          multiplePeopleDetected,
          phase: stepRes.repIncremented ? 'REP_COMPLETE' : 'DOWN',
          reps: stepRes.reps,
          holdMs: stepRes.holdMs,
          repIncremented: stepRes.repIncremented,
          romPct: customMatch.confidence * 100,
          feedback: {
            message: `${activeCustom.name} recognized (${Math.round(customMatch.confidence * 100)}% DTW match).`,
            severity: 'good',
            highlightWarning: false,
          },
          sample: null,
          sessionCounters: this.getSessionCounters(),
          environment: envAnalysis,
          calibration: this.calibrationCollector.getSnapshot(),
          reliability: effectiveCustomReliability,
          lastRepRecord,
          diagnostics: {
            poseCount,
            inferenceMs,
            delegate,
            usingWorldLandmarks,
            overallVisibility,
            upperBodyVisibility,
            lowerBodyVisibility,
            framing: envAnalysis.framing === 'too_far' ? 'out_of_frame' : envAnalysis.framing,
            orientation: temporal.orientation,
            recognitionScores: temporal.scores,
            topCandidate: temporal.topCandidate,
            topScore: customMatch.confidence,
            secondCandidate: temporal.secondCandidate,
            secondScore: customMatch.secondBestConfidence,
            confidenceMargin: customMatch.margin,
            jointAngle: null,
            calibratedBaseline: null,
            romPct: Math.round(customMatch.confidence * 100),
            phase: stepRes.repIncremented ? 'REP_COMPLETE' : 'DOWN',
            activeExerciseId: this.exerciseId,
            statusReason: `Custom Exercise: ${activeCustom.name}`,
            reliabilityStatus: effectiveCustomReliability.status,
          },
        };
      }
    }

    const isUnknown = this.autoDetectMode && this.recognizedMovement === 'unknown';
    if (isUnknown) {
      if (this.normalizedSequenceBuffer.length >= 30) {
        this.normalizedSequenceBuffer.shift();
      }
      this.normalizedSequenceBuffer.push(normalizePoseSequenceFrame(this.smoothed));
      this.unknownSampleCount = this.normalizedSequenceBuffer.length;
      const snap = currentMachine.getSnapshot();
      const framing = evaluateFraming(this.smoothed, [
        POSE_LANDMARKS.LEFT_SHOULDER,
        POSE_LANDMARKS.RIGHT_SHOULDER,
        POSE_LANDMARKS.LEFT_HIP,
        POSE_LANDMARKS.RIGHT_HIP,
      ]);
      const statusReason = temporal.ambiguous
        ? temporal.reason
        : 'Unknown Exercise / New Movement Detected';
      const unknownReliability: ReliabilityEvaluation = {
        accepted: true,
        status: 'reliable',
        reason: null,
        angleDeltaDeg: null,
        angularVelocityDegPerSec: null,
        landmarkJitter: 0,
      };
      return {
        landmarks: this.smoothed,
        trackingOk: true,
        framing,
        activeExerciseId: this.exerciseId,
        activeCustomExerciseId: null,
        activeCustomExerciseName: null,
        recognizedMovement: 'unknown',
        unknownMovementDetected: true,
        unknownSampleCount: this.unknownSampleCount,
        multiplePeopleDetected,
        phase: snap.phase,
        reps: snap.reps,
        holdMs: snap.holdMs,
        repIncremented: false,
        romPct: 0,
        feedback: {
          message: multiplePeopleDetected
            ? 'Multiple people detected — only primary person is tracked. Unknown movement detected.'
            : 'Unknown Exercise / New Movement Detected — live skeleton active; rep counter paused.',
          severity: 'caution',
          highlightWarning: true,
        },
        sample: null,
        sessionCounters: this.getSessionCounters(),
        environment: envAnalysis,
        calibration: this.calibrationCollector.getSnapshot(),
        reliability: unknownReliability,
        lastRepRecord: null,
        diagnostics: {
          poseCount,
          inferenceMs,
          delegate,
          usingWorldLandmarks,
          overallVisibility,
          upperBodyVisibility,
          lowerBodyVisibility,
          framing,
          orientation: temporal.orientation,
          recognitionScores: temporal.scores,
          topCandidate: temporal.topCandidate,
          topScore: temporal.topScore,
          secondCandidate: temporal.secondCandidate,
          secondScore: temporal.secondScore,
          confidenceMargin: temporal.confidenceMargin,
          jointAngle: null,
          calibratedBaseline: snap.calibratedBaseline,
          romPct: 0,
          phase: snap.phase,
          activeExerciseId: this.exerciseId,
          statusReason,
          reliabilityStatus: 'reliable',
        },
      };
    }

    const rule = EXERCISE_DETECTOR_REGISTRY[this.exerciseId];
    const activeMachine = this.getOrCreateMachine(this.exerciseId);
    const guard = this.getReliabilityGuard(this.exerciseId);
    const calProfile = this.calibrations[this.exerciseId];
    const useWorld = calProfile?.preferredGeometrySource !== '2d_image';
    const sample = rule.extractSample(this.smoothed, useWorld ? worldLandmarks : null);
    const trackingOk =
      sample !== null &&
      hasMinimumVisibility(this.smoothed, sample.activeJointIndices, rule.minVisibility);
    const framing = evaluateFraming(
      this.smoothed,
      sample?.activeJointIndices ?? rule.requiredLandmarks
    );

    if (!trackingOk || !sample) {
      const lossRes = activeMachine.handleTrackingLostWithInterval(timestampMs);
      const snap = lossRes.snapshot;
      const reliability = guard.recordTrackingLoss(lossRes.exceededGrace);
      if (lossRes.completedHoldInterval) {
        this.qualityTracker.recordIsometricHoldInterval({
          exerciseId: this.exerciseId,
          exerciseName: rule.name,
          isCustom: false,
          validated: true,
          startedAtMs: lossRes.completedHoldInterval.startedAtMs,
          endedAtMs: lossRes.completedHoldInterval.endedAtMs,
          avgAlignmentValue: lossRes.completedHoldInterval.avgAlignmentValue,
          interruptedBy: lossRes.completedHoldInterval.interruptedBy,
        });
      }
      if (lossRes.exceededGrace) {
        this.qualityTracker.recordReliabilityEvent({
          exerciseId: this.exerciseId,
          exerciseName: rule.name,
          isCustom: false,
          validated: true,
          mode: rule.mode,
          event: 'interruption',
        });
      }
      const feedback = evaluatePostureFeedback({
        exerciseId: this.exerciseId,
        trackingOk: false,
        framing,
        phase: snap.phase,
        sample: null,
      });
      const reason = !lossRes.exceededGrace
        ? 'Brief occlusion — preserving current movement progress'
        : framing === 'out_of_frame'
        ? 'Full body not visible in frame'
        : sample === null
        ? 'Required landmarks unavailable'
        : 'Pose confidence too low';
      return {
        landmarks: this.smoothed,
        trackingOk: false,
        framing,
        activeExerciseId: this.exerciseId,
        activeCustomExerciseId: null,
        activeCustomExerciseName: null,
        recognizedMovement: this.recognizedMovement,
        unknownMovementDetected: false,
        unknownSampleCount: this.unknownSampleCount,
        multiplePeopleDetected,
        phase: snap.phase,
        reps: snap.reps,
        holdMs: snap.holdMs,
        repIncremented: false,
        romPct: 0,
        feedback,
        sample: null,
        sessionCounters: this.getSessionCounters(),
        environment: envAnalysis,
        calibration: this.calibrationCollector.getSnapshot(),
        reliability,
        lastRepRecord: null,
        diagnostics: {
          poseCount,
          inferenceMs,
          delegate,
          usingWorldLandmarks,
          overallVisibility,
          upperBodyVisibility,
          lowerBodyVisibility,
          framing,
          orientation,
          recognitionScores: temporal.scores,
          topCandidate: temporal.topCandidate,
          topScore: temporal.topScore,
          secondCandidate: temporal.secondCandidate,
          secondScore: temporal.secondScore,
          confidenceMargin: temporal.confidenceMargin,
          jointAngle: null,
          calibratedBaseline: snap.calibratedBaseline,
          romPct: 0,
          phase: snap.phase,
          activeExerciseId: this.exerciseId,
          statusReason: reason,
          reliabilityStatus: reliability.status,
        },
      };
    }

    // Phase 8: Reject sudden impossible joint-angle jumps or severe landmark jitter
    const reliability = guard.evaluateFrame({
      exerciseId: this.exerciseId,
      primaryValue: sample.primaryValue,
      landmarks: this.smoothed,
      activeIndices: sample.activeJointIndices,
      timestampMs,
    });

    if (!reliability.accepted) {
      if (
        reliability.status === 'impossible_jump' ||
        reliability.status === 'unstable_landmarks'
      ) {
        this.qualityTracker.recordReliabilityEvent({
          exerciseId: this.exerciseId,
          exerciseName: rule.name,
          isCustom: false,
          validated: true,
          mode: rule.mode,
          event: reliability.status,
        });
      }
      const snap = activeMachine.getSnapshot();
      return {
        landmarks: this.smoothed,
        trackingOk: false,
        framing,
        activeExerciseId: this.exerciseId,
        activeCustomExerciseId: null,
        activeCustomExerciseName: null,
        recognizedMovement: this.recognizedMovement,
        unknownMovementDetected: false,
        unknownSampleCount: this.unknownSampleCount,
        multiplePeopleDetected,
        phase: snap.phase,
        reps: snap.reps,
        holdMs: snap.holdMs,
        repIncremented: false,
        romPct: snap.romPct,
        feedback: {
          message:
            reliability.reason ??
            'Unstable landmark sequence detected — ignoring outlier frame.',
          severity: 'caution',
          highlightWarning: true,
        },
        sample,
        sessionCounters: this.getSessionCounters(),
        environment: envAnalysis,
        calibration: this.calibrationCollector.getSnapshot(),
        reliability,
        lastRepRecord: null,
        diagnostics: {
          poseCount,
          inferenceMs,
          delegate,
          usingWorldLandmarks,
          overallVisibility,
          upperBodyVisibility,
          lowerBodyVisibility,
          framing,
          orientation,
          recognitionScores: temporal.scores,
          topCandidate: temporal.topCandidate,
          topScore: temporal.topScore,
          secondCandidate: temporal.secondCandidate,
          secondScore: temporal.secondScore,
          confidenceMargin: temporal.confidenceMargin,
          jointAngle: Math.round(sample.primaryValue * 10) / 10,
          calibratedBaseline: snap.calibratedBaseline,
          romPct: snap.romPct,
          phase: snap.phase,
          activeExerciseId: this.exerciseId,
          statusReason: reliability.reason ?? 'Rejected unreliable landmark reading',
          reliabilityStatus: reliability.status,
        },
      };
    }

    const activeLandmarkRel = avgRegionVisibility(this.smoothed, sample.activeJointIndices);
    this.qualityTracker.observeFrame({
      exerciseId: this.exerciseId,
      exerciseName: rule.name,
      isCustom: false,
      validated: true,
      mode: rule.mode,
      landmarks: this.smoothed,
      worldLandmarks,
      landmarkReliability: activeLandmarkRel,
      secondaryValue: sample.secondaryValue ?? null,
    });

    const stepRes = activeMachine.step(sample.primaryValue, sample.romPct, timestampMs);

    if (stepRes.completedHoldInterval) {
      this.qualityTracker.recordIsometricHoldInterval({
        exerciseId: this.exerciseId,
        exerciseName: rule.name,
        isCustom: false,
        validated: true,
        startedAtMs: stepRes.completedHoldInterval.startedAtMs,
        endedAtMs: stepRes.completedHoldInterval.endedAtMs,
        avgAlignmentValue: stepRes.completedHoldInterval.avgAlignmentValue,
        interruptedBy: stepRes.completedHoldInterval.interruptedBy,
      });
    }

    let lastRepRecord: RepPerformanceRecord | null = null;
    if (stepRes.completedRepTiming) {
      lastRepRecord = this.qualityTracker.recordCompletedRep({
        exerciseId: this.exerciseId,
        exerciseName: rule.name,
        isCustom: false,
        validated: true,
        repNumber: stepRes.completedRepTiming.repNumber,
        startedAtMs: stepRes.completedRepTiming.startedAtMs,
        completedAtMs: stepRes.completedRepTiming.completedAtMs,
        eccentricMs: stepRes.completedRepTiming.eccentricMs,
        concentricMs: stepRes.completedRepTiming.concentricMs,
        romMin: stepRes.completedRepTiming.romMin,
        romMax: stepRes.completedRepTiming.romMax,
        romPct: stepRes.completedRepTiming.peakRomPct,
      });
    }

    let feedback = evaluatePostureFeedback({
      exerciseId: this.exerciseId,
      trackingOk: true,
      framing,
      phase: stepRes.snapshot.phase,
      sample,
    });

    if (multiplePeopleDetected) {
      feedback = {
        message: `Multiple people detected — tracking primary person only. ${feedback.message}`,
        severity: 'caution',
        highlightWarning: true,
      };
    }

    const statusReason = stepRes.repIncremented
      ? 'Rep cycle completed'
      : stepRes.rejectedReason === 'incomplete_rom'
      ? 'Movement incomplete'
      : stepRes.rejectedReason === 'too_fast'
      ? 'Movement too fast (ignored)'
      : framing === 'too_close'
      ? 'Camera angle/distance too close'
      : 'Active / Body Visible';

    return {
      landmarks: this.smoothed,
      trackingOk: true,
      framing,
      activeExerciseId: this.exerciseId,
      activeCustomExerciseId: null,
      activeCustomExerciseName: null,
      recognizedMovement: this.recognizedMovement,
      unknownMovementDetected: false,
      unknownSampleCount: this.unknownSampleCount,
      multiplePeopleDetected,
      phase: stepRes.snapshot.phase,
      reps: stepRes.snapshot.reps,
      holdMs: stepRes.snapshot.holdMs,
      repIncremented: stepRes.repIncremented,
      romPct: stepRes.snapshot.romPct,
      feedback,
      sample,
      sessionCounters: this.getSessionCounters(),
      environment: envAnalysis,
      calibration: this.calibrationCollector.getSnapshot(),
      reliability,
      lastRepRecord,
      diagnostics: {
        poseCount,
        inferenceMs,
        delegate,
        usingWorldLandmarks,
        overallVisibility,
        upperBodyVisibility,
        lowerBodyVisibility,
        framing,
        orientation,
        recognitionScores: temporal.scores,
        topCandidate: temporal.topCandidate,
        topScore: temporal.topScore,
        secondCandidate: temporal.secondCandidate,
        secondScore: temporal.secondScore,
        confidenceMargin: temporal.confidenceMargin,
        jointAngle: Math.round(sample.primaryValue * 10) / 10,
        calibratedBaseline: stepRes.snapshot.calibratedBaseline,
        romPct: stepRes.snapshot.romPct,
        phase: stepRes.snapshot.phase,
        activeExerciseId: this.exerciseId,
        statusReason,
        reliabilityStatus: reliability.status,
      },
    };
  }
}

export function drawSkeletonOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  analysis: CameraFrameAnalysis,
  accentColor: string
): void {
  ctx.clearRect(0, 0, width, height);
  const { landmarks, sample, feedback } = analysis;
  if (!landmarks.length) return;

  const activeSet = new Set(sample?.activeJointIndices || []);
  const lineColor = feedback.highlightWarning ? '#f5b84b' : accentColor;

  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.strokeStyle = lineColor;

  for (const [iA, iB] of SKELETON_CONNECTIONS) {
    const a = landmarks[iA];
    const b = landmarks[iB];
    if (!isValidLandmark(a) || !isValidLandmark(b)) continue;
    if ((a.visibility ?? 1) < 0.35 || (b.visibility ?? 1) < 0.35) continue;
    ctx.beginPath();
    ctx.moveTo(a.x * width, a.y * height);
    ctx.lineTo(b.x * width, b.y * height);
    ctx.stroke();
  }

  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i];
    if (!isValidLandmark(lm) || (lm.visibility ?? 1) < 0.35) continue;
    const isActive = activeSet.has(i);
    ctx.beginPath();
    ctx.arc(lm.x * width, lm.y * height, isActive ? 6 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = isActive ? (feedback.highlightWarning ? '#f5b84b' : '#54d8ff') : '#eaf3ff';
    ctx.fill();
  }
}
