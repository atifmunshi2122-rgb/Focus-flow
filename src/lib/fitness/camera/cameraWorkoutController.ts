import {
  EXERCISE_DETECTOR_REGISTRY,
  detectBestExercise,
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

export type CameraErrorKind = 'permission_denied' | 'camera_unavailable' | 'stream_error';

export function classifyCameraError(err: unknown): { kind: CameraErrorKind; message: string } {
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return {
      kind: 'permission_denied',
      message: 'Camera permission was denied. Allow camera access in browser settings or use Manual Workout Fallback.',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return {
      kind: 'camera_unavailable',
      message: 'No compatible camera was found on this device. You can continue with Manual Workout Fallback.',
    };
  }
  return {
    kind: 'stream_error',
    message: err instanceof Error ? err.message : 'Unable to start camera stream.',
  };
}

export interface SessionExerciseCounter {
  exerciseId: CameraExerciseId;
  name: string;
  mode: 'reps' | 'isometric';
  reps: number;
  holdMs: number;
}

export interface CameraFrameAnalysis {
  landmarks: PoseLandmark[];
  trackingOk: boolean;
  framing: FramingStatus;
  activeExerciseId: CameraExerciseId;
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
}

export class CameraWorkoutController {
  private stream: MediaStream | null = null;
  private smoothed: PoseLandmark[] | null = null;
  private machines = new Map<CameraExerciseId, RepCountingStateMachine>();
  private exerciseId: CameraExerciseId;
  private autoDetectMode: boolean;
  private recognizedMovement: RecognizedMovementId;
  private pendingCandidate: RecognizedMovementId | null = null;
  private pendingStreak = 0;
  private unknownSampleCount = 0;
  private paused = false;

  constructor(
    initialExerciseId: CameraExerciseId = 'squat',
    options?: { autoDetect?: boolean }
  ) {
    this.exerciseId = initialExerciseId;
    this.recognizedMovement = initialExerciseId;
    this.autoDetectMode = options?.autoDetect ?? false;
    this.getOrCreateMachine(initialExerciseId);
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
    if (!enabled) {
      this.recognizedMovement = this.exerciseId;
    }
  }

  isAutoDetect(): boolean {
    return this.autoDetectMode;
  }

  setExercise(exerciseId: CameraExerciseId): void {
    this.exerciseId = exerciseId;
    this.recognizedMovement = exerciseId;
    this.pendingCandidate = null;
    this.pendingStreak = 0;
    this.smoothed = null;
    this.getOrCreateMachine(exerciseId);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    for (const machine of this.machines.values()) {
      machine.setPaused(paused);
    }
  }

  resetReps(): void {
    for (const machine of this.machines.values()) {
      machine.reset(true);
    }
    this.unknownSampleCount = 0;
  }

  resetExercise(exerciseId: CameraExerciseId): void {
    this.machines.get(exerciseId)?.reset(true);
  }

  getSessionCounters(): SessionExerciseCounter[] {
    const out: SessionExerciseCounter[] = [];
    for (const [id, machine] of this.machines.entries()) {
      const snap = machine.getSnapshot();
      const rule = EXERCISE_DETECTOR_REGISTRY[id];
      if (snap.reps > 0 || snap.holdMs > 0 || id === this.exerciseId) {
        out.push({
          exerciseId: id,
          name: rule.name,
          mode: rule.mode,
          reps: snap.reps,
          holdMs: snap.holdMs,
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
  }

  processLandmarks(
    rawLandmarks: PoseLandmark[] | null,
    timestampMs: number,
    meta?: { poseCount?: number }
  ): CameraFrameAnalysis {
    const multiplePeopleDetected = (meta?.poseCount ?? 1) > 1;
    const currentMachine = this.getOrCreateMachine(this.exerciseId);

    if (!rawLandmarks || rawLandmarks.length === 0) {
      const snap = currentMachine.handleTrackingLost();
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
      };
    }

    this.smoothed = smoothLandmarks(this.smoothed, rawLandmarks, 0.45);

    // Auto-detect supported exercise or unknown movement when enabled
    if (this.autoDetectMode) {
      const torsoVisible = hasMinimumVisibility(
        this.smoothed,
        [POSE_LANDMARKS.LEFT_SHOULDER, POSE_LANDMARKS.LEFT_HIP],
        0.4
      ) || hasMinimumVisibility(
        this.smoothed,
        [POSE_LANDMARKS.RIGHT_SHOULDER, POSE_LANDMARKS.RIGHT_HIP],
        0.4
      );

      if (torsoVisible) {
        const match = detectBestExercise(this.smoothed);
        if (match.exerciseId === this.pendingCandidate) {
          this.pendingStreak += 1;
        } else {
          this.pendingCandidate = match.exerciseId;
          this.pendingStreak = 1;
        }

        const switchThreshold = match.exerciseId === 'unknown' ? 4 : 3;
        if (this.pendingStreak >= switchThreshold) {
          this.recognizedMovement = match.exerciseId;
          if (match.exerciseId !== 'unknown' && match.exerciseId !== this.exerciseId) {
            this.exerciseId = match.exerciseId;
            this.getOrCreateMachine(match.exerciseId);
          }
        }
      }
    }

    const isUnknown = this.autoDetectMode && this.recognizedMovement === 'unknown';
    if (isUnknown) {
      this.unknownSampleCount = Math.min(240, this.unknownSampleCount + 1);
      const snap = currentMachine.getSnapshot();
      const framing = evaluateFraming(this.smoothed, [
        POSE_LANDMARKS.LEFT_SHOULDER,
        POSE_LANDMARKS.RIGHT_SHOULDER,
        POSE_LANDMARKS.LEFT_HIP,
        POSE_LANDMARKS.RIGHT_HIP,
      ]);
      return {
        landmarks: this.smoothed,
        trackingOk: true,
        framing,
        activeExerciseId: this.exerciseId,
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
      };
    }

    const rule = EXERCISE_DETECTOR_REGISTRY[this.exerciseId];
    const activeMachine = this.getOrCreateMachine(this.exerciseId);
    const sample = rule.extractSample(this.smoothed);
    const trackingOk =
      sample !== null &&
      hasMinimumVisibility(this.smoothed, sample.activeJointIndices, rule.minVisibility);
    const framing = evaluateFraming(
      this.smoothed,
      sample?.activeJointIndices ?? rule.requiredLandmarks
    );

    if (!trackingOk || !sample) {
      const snap = activeMachine.handleTrackingLost();
      const feedback = evaluatePostureFeedback({
        exerciseId: this.exerciseId,
        trackingOk: false,
        framing,
        phase: snap.phase,
        sample: null,
      });
      return {
        landmarks: this.smoothed,
        trackingOk: false,
        framing,
        activeExerciseId: this.exerciseId,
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
      };
    }

    const stepRes = activeMachine.step(sample.primaryValue, sample.romPct, timestampMs);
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

    return {
      landmarks: this.smoothed,
      trackingOk: true,
      framing,
      activeExerciseId: this.exerciseId,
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
