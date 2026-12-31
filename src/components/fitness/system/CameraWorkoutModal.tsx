import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  X,
} from 'lucide-react';
import {
  CAMERA_EXERCISES_LIST,
  EXERCISE_DETECTOR_REGISTRY,
  type CameraExerciseId,
} from '../../../lib/fitness/camera/exerciseDetectorRegistry.ts';
import {
  CameraWorkoutController,
  classifyCameraError,
  drawSkeletonOverlay,
  type CameraDiagnosticsSnapshot,
  type SessionExerciseCounter,
} from '../../../lib/fitness/camera/cameraWorkoutController.ts';
import {
  PoseDetectionService,
  type PoseDetectionServiceStatus,
} from '../../../lib/fitness/camera/poseDetectionService.ts';
import type { RepPhase } from '../../../lib/fitness/camera/repCountingStateMachine.ts';
import { ThemeBadge, ThemeButton, ThemeInput } from '../../ui/ThemePrimitives.tsx';
import { SystemWindow } from './SystemWindow.tsx';

export interface CameraWorkoutCompletionPayload {
  exerciseId: CameraExerciseId;
  exerciseName: string;
  completedSets: number;
  totalReps: number;
  holdSeconds?: number;
  durationMinutes: number;
  formNote: string;
  sessionCounters?: SessionExerciseCounter[];
}

interface CameraWorkoutModalProps {
  open: boolean;
  accentColor: string;
  reducedMotion: boolean;
  onClose: () => void;
  onCompleteWorkout: (payload: CameraWorkoutCompletionPayload) => void;
  onSaveCustomExerciseCandidate?: (candidate: {
    name: string;
    sampleCount: number;
    mode: 'reps' | 'isometric';
    normalizedSequence?: number[][][];
  }) => void;
  savedCustomExercises?: Array<{ id: string; name: string; sampleCount: number }>;
  onDeleteCustomExerciseCandidate?: (id: string) => void;
  onFallbackManual: () => void;
  onPlayRepSound?: () => void;
  onPlaySetSound?: () => void;
}

export const CameraWorkoutModal: React.FC<CameraWorkoutModalProps> = ({
  open,
  accentColor,
  reducedMotion,
  onClose,
  onCompleteWorkout,
  onSaveCustomExerciseCandidate,
  savedCustomExercises = [],
  onDeleteCustomExerciseCandidate,
  onFallbackManual,
  onPlayRepSound,
  onPlaySetSound,
}) => {
  const [selectedExercise, setSelectedExercise] = useState<CameraExerciseId>('squat');
  const [autoDetect, setAutoDetect] = useState(true);
  const [targetReps, setTargetReps] = useState(EXERCISE_DETECTOR_REGISTRY.squat.defaultTargetReps);
  const [targetSets, setTargetSets] = useState(EXERCISE_DETECTOR_REGISTRY.squat.defaultSets);
  const [stage, setStage] = useState<'setup' | 'calibrating' | 'active' | 'resting' | 'error'>('setup');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [paused, setPaused] = useState(false);
  const [reps, setReps] = useState(0);
  const [holdSec, setHoldSec] = useState(0);
  const [completedSets, setCompletedSets] = useState(0);
  const [totalRepsAccumulated, setTotalRepsAccumulated] = useState(0);
  const [totalHoldSecAccumulated, setTotalHoldSecAccumulated] = useState(0);
  const [phase, setPhase] = useState<RepPhase>('READY');
  const [romPct, setRomPct] = useState(0);
  const [feedbackMsg, setFeedbackMsg] = useState('Position yourself in clear lighting.');
  const [feedbackSeverity, setFeedbackSeverity] = useState<'good' | 'caution' | 'warning'>('good');
  const [trackingOk, setTrackingOk] = useState(false);
  const [unknownDetected, setUnknownDetected] = useState(false);
  const [unknownSampleCount, setUnknownSampleCount] = useState(0);
  const [multiplePeopleDetected, setMultiplePeopleDetected] = useState(false);
  const [sessionCounters, setSessionCounters] = useState<SessionExerciseCounter[]>([]);
  const [customExerciseName, setCustomExerciseName] = useState('');
  const [customSavedName, setCustomSavedName] = useState<string | null>(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [diagnostics, setDiagnostics] = useState<CameraDiagnosticsSnapshot | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [restLeftSec, setRestLeftSec] = useState(0);
  const [fpsEstimate, setFpsEstimate] = useState(0);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [modelStatus, setModelStatus] = useState<PoseDetectionServiceStatus>({
    stage: 'idle',
    progressPct: 0,
    cachedOfflineReady: false,
  });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const poseServiceRef = useRef<PoseDetectionService | null>(null);
  const controllerRef = useRef<CameraWorkoutController | null>(null);
  const rafRef = useRef<number | null>(null);
  const pausedRef = useRef(false);
  const stageRef = useRef(stage);

  pausedRef.current = paused;
  stageRef.current = stage;

  const stopAllCameraResources = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    controllerRef.current?.stopCamera();
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
  };

  useEffect(() => {
    if (!open) {
      stopAllCameraResources();
      poseServiceRef.current?.dispose();
      poseServiceRef.current = null;
      setStage('setup');
      setCameraError(null);
      setPaused(false);
      setReps(0);
      setHoldSec(0);
      setCompletedSets(0);
      setTotalRepsAccumulated(0);
      setTotalHoldSecAccumulated(0);
      setUnknownDetected(false);
      setUnknownSampleCount(0);
      setMultiplePeopleDetected(false);
      setSessionCounters([]);
      setCustomExerciseName('');
      setCustomSavedName(null);
      setDiagnostics(null);
      setElapsedSec(0);
      setRestLeftSec(0);
    }
    return () => {
      stopAllCameraResources();
      poseServiceRef.current?.dispose();
      poseServiceRef.current = null;
    };
  }, [open]);

  useEffect(() => {
    if (!open || (stage !== 'active' && stage !== 'calibrating') || paused) return;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [open, stage, paused]);

  useEffect(() => {
    if (!open || stage !== 'resting') return;
    if (restLeftSec <= 0) {
      setStage('active');
      return;
    }
    const id = window.setInterval(() => {
      setRestLeftSec((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, stage, restLeftSec]);

  if (!open) return null;

  const rule = EXERCISE_DETECTOR_REGISTRY[selectedExercise];

  const handleSelectExercise = (id: CameraExerciseId) => {
    setSelectedExercise(id);
    const nextRule = EXERCISE_DETECTOR_REGISTRY[id];
    setTargetReps(nextRule.defaultTargetReps);
    setTargetSets(nextRule.defaultSets);
    controllerRef.current?.setExercise(id);
    setReps(0);
    setPhase('READY');
    setRomPct(0);
  };

  const startDetectionLoop = () => {
    let lastInferenceMs = 0;
    let lastUiUpdateMs = 0;
    let framesProcessed = 0;
    let fpsWindowStart = performance.now();

    const tick = (now: number) => {
      if (!open) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const ctrl = controllerRef.current;
      const poseSvc = poseServiceRef.current;

      if (video && canvas && ctrl && poseSvc && video.readyState >= 2) {
        if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
          canvas.width = video.videoWidth || 640;
          canvas.height = video.videoHeight || 480;
        }

        // Throttle inference to ~15 FPS (66ms) to protect battery & mobile CPUs
        if (now - lastInferenceMs >= 66 && !pausedRef.current && stageRef.current !== 'resting') {
          lastInferenceMs = now;
          const { landmarks: rawLandmarks, poseCount, inferenceMs } = poseSvc.detectFrameWithMeta(video, now);
          const analysis = ctrl.processLandmarks(rawLandmarks, now, { poseCount, inferenceMs });

          const ctx = canvas.getContext('2d');
          if (ctx) {
            drawSkeletonOverlay(ctx, canvas.width, canvas.height, analysis, accentColor);
          }

          framesProcessed += 1;
          if (now - fpsWindowStart >= 1000) {
            setFpsEstimate(framesProcessed);
            framesProcessed = 0;
            fpsWindowStart = now;
          }

          if (analysis.repIncremented) {
            onPlayRepSound?.();
          }

          if (now - lastUiUpdateMs >= 100 || analysis.repIncremented) {
            lastUiUpdateMs = now;
            setTrackingOk(analysis.trackingOk);
            if (analysis.trackingOk && stageRef.current === 'calibrating') {
              setStage('active');
            }
            setSelectedExercise(analysis.activeExerciseId);
            setPhase(analysis.phase);
            setReps(analysis.reps);
            setHoldSec(Math.floor(analysis.holdMs / 1000));
            setRomPct(analysis.romPct);
            setFeedbackMsg(analysis.feedback.message);
            setFeedbackSeverity(analysis.feedback.severity);
            setUnknownDetected(analysis.unknownMovementDetected);
            setUnknownSampleCount(analysis.unknownSampleCount);
            setMultiplePeopleDetected(analysis.multiplePeopleDetected);
            setSessionCounters(analysis.sessionCounters);
            setDiagnostics(analysis.diagnostics);
          }
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  };

  const handleStartCameraWorkout = async () => {
    setCameraError(null);
    if (!controllerRef.current) {
      controllerRef.current = new CameraWorkoutController(selectedExercise, { autoDetect });
    } else {
      controllerRef.current.setAutoDetect(autoDetect);
      controllerRef.current.setExercise(selectedExercise);
    }
    if (!poseServiceRef.current) {
      poseServiceRef.current = new PoseDetectionService();
    }

    try {
      const stream = await controllerRef.current.startCamera(facingMode);
      stream.getVideoTracks().forEach((track) => {
        track.onended = () => {
          stopAllCameraResources();
          setCameraError('Camera stream was interrupted or disconnected. You can retry or use Manual Workout Fallback.');
          setStage('error');
        };
      });
      setStage('calibrating');
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      await poseServiceRef.current.initialize((status) => setModelStatus(status));
      startDetectionLoop();
    } catch (err) {
      stopAllCameraResources();
      if (modelStatus.stage === 'error') {
        setCameraError(modelStatus.errorMessage || 'Failed to load Pose Landmarker Lite model.');
      } else {
        setCameraError(classifyCameraError(err).message);
      }
      setStage('error');
    }
  };

  const handleFlipCamera = async () => {
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextMode);
    if (!controllerRef.current) return;
    try {
      const stream = await controllerRef.current.startCamera(nextMode);
      stream.getVideoTracks().forEach((track) => {
        track.onended = () => {
          stopAllCameraResources();
          setCameraError('Camera stream was interrupted or disconnected. You can retry or use Manual Workout Fallback.');
          setStage('error');
        };
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch (err) {
      stopAllCameraResources();
      setCameraError(classifyCameraError(err).message);
      setStage('error');
    }
  };

  const handleCompleteSet = () => {
    const nextSets = completedSets + 1;
    const newTotalReps = totalRepsAccumulated + reps;
    const newTotalHoldSec = totalHoldSecAccumulated + holdSec;
    setCompletedSets(nextSets);
    setTotalRepsAccumulated(newTotalReps);
    setTotalHoldSecAccumulated(newTotalHoldSec);
    controllerRef.current?.resetExercise(selectedExercise);
    setReps(0);
    setHoldSec(0);
    setPhase('READY');
    onPlaySetSound?.();

    if (nextSets >= targetSets) {
      const counters = controllerRef.current?.getSessionCounters() ?? sessionCounters;
      stopAllCameraResources();
      onCompleteWorkout({
        exerciseId: selectedExercise,
        exerciseName: rule.name,
        completedSets: nextSets,
        totalReps: newTotalReps,
        holdSeconds: newTotalHoldSec,
        durationMinutes: Math.max(1, Math.round(elapsedSec / 60)),
        formNote: feedbackMsg,
        sessionCounters: counters,
      });
      return;
    }

    setRestLeftSec(30);
    setStage('resting');
  };

  const handleFinishEarly = () => {
    const counters = controllerRef.current?.getSessionCounters() ?? sessionCounters;
    const totalReps = totalRepsAccumulated + reps;
    const totalHold = totalHoldSecAccumulated + holdSec;
    const setsDone = Math.max(completedSets, totalReps > 0 || totalHold > 0 ? 1 : 0);
    stopAllCameraResources();
    if (totalReps === 0 && setsDone === 0 && totalHold === 0) {
      onClose();
      return;
    }
    onCompleteWorkout({
      exerciseId: selectedExercise,
      exerciseName: rule.name,
      completedSets: setsDone,
      totalReps,
      holdSeconds: totalHold,
      durationMinutes: Math.max(1, Math.round(elapsedSec / 60)),
      formNote: feedbackMsg,
      sessionCounters: counters,
    });
  };

  const handleExit = () => {
    stopAllCameraResources();
    onClose();
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Camera Workout Intelligence"
    >
      <SystemWindow
        className="w-full max-w-4xl p-4 sm:p-6 space-y-4 my-auto"
        label="Hunter Training Room · On-Device Pose Intelligence"
        rightSlot={
          <div className="flex items-center gap-2">
            {(stage === 'calibrating' || stage === 'active' || stage === 'resting') && (
              <ThemeBadge tone="success">
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 mr-1.5" />
                Camera Active (Local Only)
              </ThemeBadge>
            )}
            <button
              type="button"
              onClick={handleExit}
              aria-label="Exit camera workout"
              className="p-1.5 rounded-lg border border-[var(--ff-border-color)] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        }
      >
        {/* SETUP STAGE */}
        {stage === 'setup' && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold text-[var(--ff-text-primary)]">
                  100% On-Device Privacy · MediaPipe Pose Landmarker Lite (Apache-2.0)
                </div>
                <p className="text-[var(--ff-text-muted)]">
                  Camera frames are analyzed locally in your browser via WebAssembly. No video, frame, or recording is ever uploaded or stored.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ff-accent-text)]">
                    1. Select Exercise ({CAMERA_EXERCISES_LIST.length} Supported)
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !autoDetect;
                      setAutoDetect(next);
                      controllerRef.current?.setAutoDetect(next);
                    }}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${
                      autoDetect
                        ? 'border-[var(--ff-accent)] bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)]'
                        : 'border-[var(--ff-border-color)] text-[var(--ff-text-muted)]'
                    }`}
                  >
                    Auto-Detect: {autoDetect ? 'ON' : 'OFF'}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                  {CAMERA_EXERCISES_LIST.map((ex) => (
                    <button
                      key={ex.id}
                      type="button"
                      onClick={() => handleSelectExercise(ex.id)}
                      className={`p-2.5 rounded-xl border text-left transition-colors ${
                        selectedExercise === ex.id
                          ? 'border-[var(--ff-accent)] bg-[var(--ff-accent-soft)] text-[var(--ff-text-primary)] font-bold'
                          : 'border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/35 text-[var(--ff-text-secondary)]'
                      }`}
                    >
                      <div>{ex.name}</div>
                      <div className="text-[10px] text-[var(--ff-text-muted)] font-normal mt-0.5">
                        {ex.mode === 'isometric'
                          ? `${ex.defaultSets}×${ex.defaultTargetSeconds ?? 45}s hold`
                          : `${ex.defaultSets}×${ex.defaultTargetReps} reps`}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ff-accent-text)]">
                  2. Camera Setup & Targets
                </div>
                <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/35 space-y-1">
                  <div className="font-semibold text-[var(--ff-text-primary)]">
                    Recommended Angle: {rule.cameraAngleLabel}
                  </div>
                  <p className="text-[var(--ff-text-muted)]">{rule.positioningGuide}</p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] font-mono text-[var(--ff-text-muted)]">Target Reps / Set</span>
                    <ThemeInput
                      type="number"
                      min={1}
                      max={100}
                      value={targetReps}
                      onChange={(e) => setTargetReps(Math.max(1, Number(e.target.value) || 1))}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] font-mono text-[var(--ff-text-muted)]">Target Sets</span>
                    <ThemeInput
                      type="number"
                      min={1}
                      max={20}
                      value={targetSets}
                      onChange={(e) => setTargetSets(Math.max(1, Number(e.target.value) || 1))}
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--ff-border-color)]">
              <ThemeButton variant="secondary" size="sm" onClick={onFallbackManual}>
                Use Manual Workout Instead
              </ThemeButton>
              <ThemeButton variant="primary" size="md" onClick={handleStartCameraWorkout}>
                <Camera className="w-4 h-4 mr-1.5" />
                Start Camera Workout
              </ThemeButton>
            </div>
          </div>
        )}

        {/* ERROR STAGE */}
        {stage === 'error' && (
          <div className="p-6 text-center space-y-4 text-xs">
            <CameraOff className="w-10 h-10 text-rose-400 mx-auto" />
            <div className="space-y-1">
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Camera / Model Unavailable</h4>
              <p className="text-[var(--ff-text-muted)] max-w-md mx-auto">{cameraError}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <ThemeButton variant="primary" size="sm" onClick={handleStartCameraWorkout}>
                <RefreshCw className="w-3.5 h-3.5 mr-1" />
                Retry Camera & Model
              </ThemeButton>
              <ThemeButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  handleExit();
                  onFallbackManual();
                }}
              >
                Manual Workout Fallback
              </ThemeButton>
            </div>
          </div>
        )}

        {/* CALIBRATING / ACTIVE / RESTING STAGE */}
        {(stage === 'calibrating' || stage === 'active' || stage === 'resting') && (
          <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-4 text-xs">
            {/* Video + Skeleton Overlay */}
            <div className="relative rounded-xl overflow-hidden border border-[var(--ff-border-color)] bg-[#070a12] aspect-video flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
              />
              <canvas
                ref={canvasRef}
                className={`pointer-events-none absolute inset-0 w-full h-full ${
                  facingMode === 'user' ? 'scale-x-[-1]' : ''
                }`}
              />

              {/* Model Loading Bar */}
              {modelStatus.stage !== 'ready' && (
                <div className="absolute inset-0 bg-black/75 flex flex-col items-center justify-center p-4 space-y-2 text-center">
                  <div className="font-mono text-xs text-[var(--ff-accent-text)] uppercase">
                    {modelStatus.stage === 'downloading'
                      ? `Loading Pose Landmarker Lite (${modelStatus.progressPct}%)`
                      : 'Initializing On-Device WASM Runtime...'}
                  </div>
                  <div className="w-56 h-2 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--ff-accent)] transition-all"
                      style={{ width: `${modelStatus.progressPct}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Calibration Banner */}
              {modelStatus.stage === 'ready' && stage === 'calibrating' && (
                <div className="absolute inset-x-3 bottom-3 p-3 rounded-xl bg-black/80 border border-[var(--ff-accent-border)] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-[var(--ff-text-primary)]">
                      Calibration: {rule.cameraAngleLabel}
                    </div>
                    <div className="text-[11px] text-[var(--ff-text-muted)]">
                      {trackingOk
                        ? 'Full required landmarks detected! Ready to count reps.'
                        : rule.positioningGuide}
                    </div>
                  </div>
                  <ThemeButton
                    variant="primary"
                    size="sm"
                    disabled={!trackingOk}
                    onClick={() => {
                      controllerRef.current?.resetReps();
                      setReps(0);
                      setStage('active');
                    }}
                  >
                    Begin Counting
                  </ThemeButton>
                </div>
              )}

              {/* Rest Overlay */}
              {stage === 'resting' && (
                <div className="absolute inset-0 bg-black/75 flex flex-col items-center justify-center space-y-2">
                  <div className="font-mono text-xs uppercase text-emerald-300">Rest Interval</div>
                  <div className="font-mono text-4xl font-extrabold text-white">{restLeftSec}s</div>
                  <ThemeButton variant="secondary" size="sm" onClick={() => setStage('active')}>
                    Skip Rest
                  </ThemeButton>
                </div>
              )}

              {/* Top-left telemetry pill */}
              <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
                <ThemeBadge tone={trackingOk ? 'success' : 'warning'}>
                  {trackingOk ? 'Body Visible' : 'Reposition Body'}
                </ThemeBadge>
                <ThemeBadge tone="neutral">{fpsEstimate} FPS</ThemeBadge>
              </div>
            </div>

            {/* Live Metrics & Controls */}
            <div className="space-y-3 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/35">
                    <div className="font-mono text-[10px] text-[var(--ff-text-muted)] uppercase">Reps</div>
                    <div
                      className={`font-mono text-2xl font-black text-[var(--ff-text-primary)] ${
                        !reducedMotion && phase === 'REP_COMPLETE' ? 'scale-105 transition-transform' : ''
                      }`}
                    >
                      {rule.mode === 'isometric' ? (
                        <>
                          {holdSec}s{' '}
                          <span className="text-xs font-normal text-[var(--ff-text-muted)]">
                            / {rule.defaultTargetSeconds ?? 45}s
                          </span>
                        </>
                      ) : (
                        <>
                          {reps}{' '}
                          <span className="text-xs font-normal text-[var(--ff-text-muted)]">
                            / {targetReps}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/35">
                    <div className="font-mono text-[10px] text-[var(--ff-text-muted)] uppercase">Sets</div>
                    <div className="font-mono text-2xl font-black text-[var(--ff-text-primary)]">
                      {completedSets} <span className="text-xs font-normal text-[var(--ff-text-muted)]">/ {targetSets}</span>
                    </div>
                  </div>
                  <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/35">
                    <div className="font-mono text-[10px] text-[var(--ff-text-muted)] uppercase">Phase</div>
                    <div className="font-mono text-sm font-bold text-[var(--ff-accent-text)]">{phase}</div>
                  </div>
                  <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/35">
                    <div className="font-mono text-[10px] text-[var(--ff-text-muted)] uppercase">Elapsed</div>
                    <div className="font-mono text-sm font-bold text-[var(--ff-text-primary)]">
                      {formatTimer(elapsedSec)}
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between font-mono text-[11px] text-[var(--ff-text-muted)]">
                    <span>Movement Range</span>
                    <span>{romPct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--ff-accent)] transition-all"
                      style={{ width: `${romPct}%` }}
                    />
                  </div>
                </div>

                <div
                  className={`p-3 rounded-xl border text-xs ${
                    feedbackSeverity === 'good'
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                      : feedbackSeverity === 'caution'
                      ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                      : 'border-rose-500/35 bg-rose-500/10 text-rose-200'
                  }`}
                >
                  {feedbackMsg}
                </div>

                {multiplePeopleDetected && (
                  <div className="p-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 text-[11px] text-amber-200">
                    Multiple people detected in frame — tracking primary person only.
                  </div>
                )}

                {unknownDetected && (
                  <div className="p-3 rounded-xl border border-[var(--ff-accent)]/45 bg-[var(--ff-accent-soft)]/35 space-y-2 text-xs">
                    <div className="font-bold text-[var(--ff-text-primary)]">
                      Unknown Exercise / New Movement Detected
                    </div>
                    <p className="text-[11px] text-[var(--ff-text-muted)]">
                      Skeleton tracking remains live ({unknownSampleCount} frames). Save normalized landmarks locally only (no video, no upload). Saving a sample does not automatically train a validated ML model.
                    </p>
                    <div className="flex gap-1.5">
                      <ThemeInput
                        placeholder="e.g. Pike Push-Up"
                        value={customExerciseName}
                        onChange={(e) => setCustomExerciseName(e.target.value)}
                      />
                      <ThemeButton
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          const trimmed = customExerciseName.trim();
                          if (!trimmed) return;
                          onSaveCustomExerciseCandidate?.({
                            name: trimmed,
                            sampleCount: Math.max(1, unknownSampleCount),
                            mode: 'reps',
                            normalizedSequence: controllerRef.current?.getNormalizedSampleSequence(),
                          });
                          setCustomSavedName(trimmed);
                          setCustomExerciseName('');
                        }}
                      >
                        Save
                      </ThemeButton>
                    </div>
                    {customSavedName && (
                      <div className="text-[11px] text-emerald-300">
                        Saved &ldquo;{customSavedName}&rdquo; locally (normalized landmarks only).
                      </div>
                    )}
                    {savedCustomExercises.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {savedCustomExercises.slice(0, 5).map((item) => (
                          <span
                            key={item.id}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--ff-border-color)] text-[10px] text-[var(--ff-text-secondary)]"
                          >
                            {item.name} ({item.sampleCount})
                            {onDeleteCustomExerciseCandidate && (
                              <button
                                type="button"
                                aria-label={`Delete ${item.name}`}
                                onClick={() => onDeleteCustomExerciseCandidate(item.id)}
                                className="text-rose-400 hover:text-rose-300 ml-0.5"
                              >
                                ×
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {sessionCounters.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {sessionCounters.map((c) => (
                      <ThemeBadge key={c.exerciseId} tone={c.exerciseId === selectedExercise ? 'accent' : 'neutral'}>
                        {c.name}: {c.mode === 'isometric' ? `${Math.floor(c.holdMs / 1000)}s` : `${c.reps} reps`}
                      </ThemeBadge>
                    ))}
                  </div>
                )}

                <div>
                  <button
                    type="button"
                    onClick={() => setShowDiagnostics((v) => !v)}
                    className="font-mono text-[10px] text-[var(--ff-accent-text)] underline"
                  >
                    {showDiagnostics ? 'Hide Detection Diagnostics' : 'Show Detection Diagnostics'}
                  </button>
                  {showDiagnostics && diagnostics && (
                    <div className="mt-2 p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[#070a12]/80 font-mono text-[10px] space-y-1 text-[var(--ff-text-secondary)]">
                      <div>
                        Status: <span className="text-[var(--ff-text-primary)]">{diagnostics.statusReason}</span>
                      </div>
                      <div>
                        FPS: {fpsEstimate} | Inference: {diagnostics.inferenceMs}ms | Poses: {diagnostics.poseCount}
                      </div>
                      <div>
                        Vis: All {diagnostics.overallVisibility} · Upper {diagnostics.upperBodyVisibility} · Lower {diagnostics.lowerBodyVisibility}
                      </div>
                      <div>
                        Framing: {diagnostics.framing} | Orient: {diagnostics.orientation}
                      </div>
                      <div>
                        Top-1: {diagnostics.topCandidate ?? 'none'} ({diagnostics.topScore}) | Top-2: {diagnostics.secondCandidate ?? 'none'} ({diagnostics.secondScore}) | Margin: {diagnostics.confidenceMargin}
                      </div>
                      <div>
                        Active: {diagnostics.activeExerciseId} | Phase: {diagnostics.phase} | Angle: {diagnostics.jointAngle ?? '—'}° | Base: {diagnostics.calibratedBaseline ?? '—'}° | ROM: {diagnostics.romPct}%
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Controls */}
              <div className="space-y-2 pt-2 border-t border-[var(--ff-border-color)]">
                <div className="flex flex-wrap gap-1.5">
                  <ThemeButton
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const next = !paused;
                      setPaused(next);
                      controllerRef.current?.setPaused(next);
                    }}
                  >
                    {paused ? <Play className="w-3.5 h-3.5 mr-1" /> : <Pause className="w-3.5 h-3.5 mr-1" />}
                    {paused ? 'Resume' : 'Pause'}
                  </ThemeButton>
                  <ThemeButton
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      controllerRef.current?.resetReps();
                      setReps(0);
                      setHoldSec(0);
                      setPhase('READY');
                    }}
                  >
                    <RotateCcw className="w-3.5 h-3.5 mr-1" />
                    Restart
                  </ThemeButton>
                  <ThemeButton
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleFlipCamera()}
                  >
                    Flip Camera
                  </ThemeButton>
                  <ThemeButton variant="primary" size="sm" onClick={handleCompleteSet}>
                    <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                    Complete Set
                  </ThemeButton>
                  <ThemeButton
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const idx = CAMERA_EXERCISES_LIST.findIndex((e) => e.id === selectedExercise);
                      const next = CAMERA_EXERCISES_LIST[(idx + 1) % CAMERA_EXERCISES_LIST.length];
                      handleSelectExercise(next.id);
                    }}
                  >
                    <SkipForward className="w-3.5 h-3.5 mr-1" />
                    Skip Exercise
                  </ThemeButton>
                </div>

                <div className="flex flex-wrap justify-between gap-2">
                  <ThemeButton variant="danger" size="sm" onClick={handleExit}>
                    <CameraOff className="w-3.5 h-3.5 mr-1" />
                    Stop Camera
                  </ThemeButton>
                  <ThemeButton variant="primary" size="sm" onClick={handleFinishEarly}>
                    Finish &amp; Save Workout
                  </ThemeButton>
                </div>
              </div>
            </div>
          </div>
        )}
      </SystemWindow>
    </div>
  );
};
