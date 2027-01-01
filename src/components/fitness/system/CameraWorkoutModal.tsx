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
import {
  sampleVideoFrameLuma,
  type BodyEnvironmentAnalysis,
} from '../../../lib/fitness/camera/smartFraming.ts';
import type {
  CalibrationProgressSnapshot,
  ExerciseCalibrationProfile,
} from '../../../lib/fitness/camera/personalCalibration.ts';
import {
  buildImmutableWorkoutSnapshot,
  createInitialSessionProgressMap,
  recordCompletedSetInMap,
  type CameraWorkoutCompletionPayload,
  type PerExerciseProgress,
} from '../../../lib/fitness/camera/cameraSessionManager.ts';
import {
  analyzeCustomTemplateDynamics,
  buildDefaultNegativeSequences,
  extractPoseFeatureVector,
  resampleFeatureSequence,
  validateCustomExerciseProfile,
  type CustomExerciseProfile,
  type CustomExerciseTemplate,
  type PoseFeatureVector,
} from '../../../lib/fitness/camera/customMovementRecognizer.ts';
import {
  AdaptivePerformanceScheduler,
  type AdaptivePerformanceSnapshot,
} from '../../../lib/fitness/camera/adaptivePerformanceScheduler.ts';
import { ThemeBadge, ThemeButton, ThemeInput } from '../../ui/ThemePrimitives.tsx';
import { SystemWindow } from './SystemWindow.tsx';

export type { CameraWorkoutCompletionPayload };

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
  savedCalibrations?: Partial<Record<CameraExerciseId, ExerciseCalibrationProfile>>;
  onSaveCalibration?: (profile: ExerciseCalibrationProfile) => void;
  onResetCalibration?: (exerciseId: CameraExerciseId) => void;
  customProfiles?: CustomExerciseProfile[];
  onSaveCustomProfile?: (profile: CustomExerciseProfile) => void;
  initialCustomExerciseId?: string | null;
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
  savedCalibrations = {},
  onSaveCalibration,
  onResetCalibration,
  customProfiles = [],
  onSaveCustomProfile,
  initialCustomExerciseId = null,
  onFallbackManual,
  onPlayRepSound,
  onPlaySetSound,
}) => {
  const [selectedExercise, setSelectedExercise] = useState<CameraExerciseId>('squat');
  const [autoDetect, setAutoDetect] = useState(true);
  const [exerciseProgressMap, setExerciseProgressMap] = useState<
    Record<CameraExerciseId, PerExerciseProgress>
  >(() => createInitialSessionProgressMap());
  const [stage, setStage] = useState<'setup' | 'calibrating' | 'active' | 'resting' | 'error'>('setup');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [paused, setPaused] = useState(false);
  const [reps, setReps] = useState(0);
  const [holdSec, setHoldSec] = useState(0);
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
  const [dismissedUnknownPrompt, setDismissedUnknownPrompt] = useState(false);
  const [learnStep, setLearnStep] = useState<
    'idle' | 'name' | 'capture_demos' | 'validate' | 'result'
  >('idle');
  const [learnMode, setLearnMode] = useState<'reps' | 'isometric'>('reps');
  const [learnDesc, setLearnDesc] = useState('');
  const [learnTargetReps, setLearnTargetReps] = useState(10);
  const [learnTargetSec, setLearnTargetSec] = useState(30);
  const [learnTemplates, setLearnTemplates] = useState<CustomExerciseTemplate[]>([]);
  const [learnRecordingDemo, setLearnRecordingDemo] = useState(false);
  const [learnValidationResult, setLearnValidationResult] = useState<CustomExerciseProfile | null>(null);
  const [activeCustomId, setActiveCustomId] = useState<string | null>(initialCustomExerciseId);
  const learnBufferRef = useRef<PoseFeatureVector[]>([]);
  const learnRecordingRef = useRef(false);
  learnRecordingRef.current = learnRecordingDemo;
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [diagnostics, setDiagnostics] = useState<CameraDiagnosticsSnapshot | null>(null);
  const [perfSnapshot, setPerfSnapshot] = useState<AdaptivePerformanceSnapshot | null>(null);
  const [envAnalysis, setEnvAnalysis] = useState<BodyEnvironmentAnalysis | null>(null);
  const [calSnapshot, setCalSnapshot] = useState<CalibrationProgressSnapshot | null>(null);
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
  const lumaCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const poseServiceRef = useRef<PoseDetectionService | null>(null);
  const controllerRef = useRef<CameraWorkoutController | null>(null);
  const schedulerRef = useRef<AdaptivePerformanceScheduler | null>(null);
  const showDiagnosticsRef = useRef(showDiagnostics);
  const rafRef = useRef<number | null>(null);
  const pausedRef = useRef(false);
  const stageRef = useRef(stage);
  const progressMapRef = useRef(exerciseProgressMap);
  const sessionIdRef = useRef(0);
  const submittingSetRef = useRef(false);
  const lastUiSnapshotRef = useRef<{
    trackingOk: boolean;
    activeExerciseId: CameraExerciseId;
    activeCustomExerciseId: string | null;
    phase: RepPhase;
    reps: number;
    holdSec: number;
    romPct: number;
    feedbackMsg: string;
    feedbackSeverity: 'good' | 'caution' | 'warning';
    unknownDetected: boolean;
    unknownSampleCount: number;
    multiplePeopleDetected: boolean;
    counterSig: string;
  } | null>(null);

  showDiagnosticsRef.current = showDiagnostics;

  pausedRef.current = paused;
  stageRef.current = stage;
  progressMapRef.current = exerciseProgressMap;

  useEffect(() => {
    controllerRef.current?.setCustomProfiles(customProfiles);
  }, [customProfiles]);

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
      sessionIdRef.current += 1;
      submittingSetRef.current = false;
      stopAllCameraResources();
      controllerRef.current = null;
      poseServiceRef.current?.dispose();
      poseServiceRef.current = null;
      const freshMap = createInitialSessionProgressMap();
      progressMapRef.current = freshMap;
      setExerciseProgressMap(freshMap);
      setStage('setup');
      setCameraError(null);
      setPaused(false);
      setReps(0);
      setHoldSec(0);
      setUnknownDetected(false);
      setUnknownSampleCount(0);
      setMultiplePeopleDetected(false);
      setSessionCounters([]);
      setCustomExerciseName('');
      setCustomSavedName(null);
      setDismissedUnknownPrompt(false);
      setLearnStep('idle');
      setLearnTemplates([]);
      setLearnRecordingDemo(false);
      setLearnValidationResult(null);
      setActiveCustomId(initialCustomExerciseId);
      setDiagnostics(null);
      setEnvAnalysis(null);
      setCalSnapshot(null);
      setElapsedSec(0);
      setRestLeftSec(0);
    }
    return () => {
      sessionIdRef.current += 1;
      stopAllCameraResources();
      controllerRef.current = null;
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
  const currentProgress = exerciseProgressMap[selectedExercise];
  const targetReps = currentProgress.targetReps;
  const targetSets = currentProgress.targetSets;
  const completedSets = currentProgress.completedSets;

  const setTargetReps = (val: number) => {
    setExerciseProgressMap((prev) => ({
      ...prev,
      [selectedExercise]: { ...prev[selectedExercise], targetReps: val },
    }));
  };

  const setTargetSets = (val: number) => {
    setExerciseProgressMap((prev) => ({
      ...prev,
      [selectedExercise]: { ...prev[selectedExercise], targetSets: val },
    }));
  };

  const handleSelectExercise = (id: CameraExerciseId) => {
    setSelectedExercise(id);
    controllerRef.current?.setExercise(id);
    const counters = controllerRef.current?.getSessionCounters() ?? [];
    const existing = counters.find((c) => c.exerciseId === id);
    setReps(existing?.reps ?? 0);
    setHoldSec(existing ? Math.floor(existing.holdMs / 1000) : 0);
    setPhase('READY');
    setRomPct(0);
  };

  const startDetectionLoop = () => {
    if (!schedulerRef.current) {
      schedulerRef.current = new AdaptivePerformanceScheduler({
        baseIntervalMs: 66,
        minIntervalMs: 50,
        maxIntervalMs: 160,
      });
    } else {
      schedulerRef.current.reset();
    }
    lastUiSnapshotRef.current = null;
    let lastUiUpdateMs = 0;
    let lastTelemetryUpdateMs = 0;

    const tick = (now: number) => {
      if (!open) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const ctrl = controllerRef.current;
      const poseSvc = poseServiceRef.current;
      const scheduler = schedulerRef.current;

      if (video && canvas && ctrl && poseSvc && scheduler && video.readyState >= 2) {
        if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
          canvas.width = video.videoWidth || 640;
          canvas.height = video.videoHeight || 480;
        }

        if (!pausedRef.current && stageRef.current !== 'resting' && scheduler.tryBeginInference(now)) {
          try {
            const {
              landmarks: rawLandmarks,
              worldLandmarks,
              poseCount,
              inferenceMs,
              delegate,
            } = poseSvc.detectFrameWithMeta(video, now);
            if (!lumaCanvasRef.current && typeof document !== 'undefined') {
              lumaCanvasRef.current = document.createElement('canvas');
            }
            const frameLuma = sampleVideoFrameLuma(video, lumaCanvasRef.current);
            if (learnRecordingRef.current && rawLandmarks && rawLandmarks.length > 0) {
              const fv = extractPoseFeatureVector(rawLandmarks);
              if (fv.reliability >= 0.45 && learnBufferRef.current.length < 32) {
                learnBufferRef.current.push(fv);
              }
            }
            const analysis = ctrl.processLandmarks(rawLandmarks, now, {
              poseCount,
              inferenceMs,
              worldLandmarks,
              delegate,
              frameLuma,
            });

            scheduler.completeInference({
              nowMs: now,
              inferenceMs,
              trackingOk: analysis.trackingOk,
            });

            const ctx = canvas.getContext('2d');
            if (ctx) {
              drawSkeletonOverlay(ctx, canvas.width, canvas.height, analysis, accentColor);
            }

            if (analysis.repIncremented) {
              onPlayRepSound?.();
            }

            if (now - lastUiUpdateMs >= 120 || analysis.repIncremented) {
              lastUiUpdateMs = now;
              const uiStart = performance.now();
              const nextHoldSec = Math.floor(analysis.holdMs / 1000);
              const nextCounterSig = analysis.sessionCounters
                .map((c) => `${c.exerciseId}:${c.reps}:${Math.floor(c.holdMs / 1000)}`)
                .join('|');
              const prev = lastUiSnapshotRef.current;

              if (!prev || prev.trackingOk !== analysis.trackingOk) setTrackingOk(analysis.trackingOk);
              if (analysis.trackingOk && stageRef.current === 'calibrating') {
                setStage('active');
              }
              if (!prev || prev.activeExerciseId !== analysis.activeExerciseId) {
                setSelectedExercise(analysis.activeExerciseId);
              }
              if (!prev || prev.activeCustomExerciseId !== analysis.activeCustomExerciseId) {
                setActiveCustomId(analysis.activeCustomExerciseId);
              }
              if (!prev || prev.phase !== analysis.phase) setPhase(analysis.phase);
              if (!prev || prev.reps !== analysis.reps) setReps(analysis.reps);
              if (!prev || prev.holdSec !== nextHoldSec) setHoldSec(nextHoldSec);
              if (!prev || Math.abs(prev.romPct - analysis.romPct) >= 2) setRomPct(analysis.romPct);
              if (!prev || prev.feedbackMsg !== analysis.feedback.message) {
                setFeedbackMsg(analysis.feedback.message);
              }
              if (!prev || prev.feedbackSeverity !== analysis.feedback.severity) {
                setFeedbackSeverity(analysis.feedback.severity);
              }
              if (!prev || prev.unknownDetected !== analysis.unknownMovementDetected) {
                setUnknownDetected(analysis.unknownMovementDetected);
              }
              if (!prev || prev.unknownSampleCount !== analysis.unknownSampleCount) {
                setUnknownSampleCount(analysis.unknownSampleCount);
              }
              if (!prev || prev.multiplePeopleDetected !== analysis.multiplePeopleDetected) {
                setMultiplePeopleDetected(analysis.multiplePeopleDetected);
              }
              if (!prev || prev.counterSig !== nextCounterSig) {
                setSessionCounters(analysis.sessionCounters);
              }
              setEnvAnalysis(analysis.environment);
              setCalSnapshot(analysis.calibration);

              if (now - lastTelemetryUpdateMs >= 500 || showDiagnosticsRef.current) {
                lastTelemetryUpdateMs = now;
                const perf = scheduler.getSnapshot();
                setFpsEstimate(Math.round(perf.effectiveFps));
                setPerfSnapshot(perf);
                if (showDiagnosticsRef.current) {
                  setDiagnostics(analysis.diagnostics);
                }
              }

              lastUiSnapshotRef.current = {
                trackingOk: analysis.trackingOk,
                activeExerciseId: analysis.activeExerciseId,
                activeCustomExerciseId: analysis.activeCustomExerciseId,
                phase: analysis.phase,
                reps: analysis.reps,
                holdSec: nextHoldSec,
                romPct: analysis.romPct,
                feedbackMsg: analysis.feedback.message,
                feedbackSeverity: analysis.feedback.severity,
                unknownDetected: analysis.unknownMovementDetected,
                unknownSampleCount: analysis.unknownSampleCount,
                multiplePeopleDetected: analysis.multiplePeopleDetected,
                counterSig: nextCounterSig,
              };

              if (
                analysis.calibration.status === 'ready' &&
                analysis.calibration.profile &&
                savedCalibrations[analysis.calibration.profile.exerciseId]?.calibratedAt !==
                  analysis.calibration.profile.calibratedAt
              ) {
                onSaveCalibration?.(analysis.calibration.profile);
              }
              scheduler.recordUiRenderOverhead(performance.now() - uiStart);
            }
          } catch {
            scheduler.abortInference();
          }
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  };

  const handleStartCameraWorkout = async () => {
    const mySessionId = ++sessionIdRef.current;
    submittingSetRef.current = false;
    setCameraError(null);
    stopAllCameraResources();

    const freshMap = createInitialSessionProgressMap(customProfiles);
    freshMap[selectedExercise] = {
      ...freshMap[selectedExercise],
      targetReps,
      targetSets,
    };
    progressMapRef.current = freshMap;
    setExerciseProgressMap(freshMap);
    setReps(0);
    setHoldSec(0);
    setPhase('READY');
    setRomPct(0);
    setSessionCounters([]);

    controllerRef.current = new CameraWorkoutController(selectedExercise, {
      autoDetect: initialCustomExerciseId ? false : autoDetect,
      calibrations: savedCalibrations,
      customProfiles,
    });
    if (initialCustomExerciseId) {
      setAutoDetect(false);
      controllerRef.current.setCustomExercise(initialCustomExerciseId);
      setActiveCustomId(initialCustomExerciseId);
    }
    if (!savedCalibrations[selectedExercise]) {
      setCalSnapshot(controllerRef.current.startCalibration());
    } else {
      setCalSnapshot(controllerRef.current.getCalibrationSnapshot());
    }
    if (!poseServiceRef.current) {
      poseServiceRef.current = new PoseDetectionService();
    }

    try {
      const stream = await controllerRef.current.startCamera(facingMode);
      if (mySessionId !== sessionIdRef.current) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      stream.getVideoTracks().forEach((track) => {
        track.onended = () => {
          if (mySessionId !== sessionIdRef.current) return;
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
      await poseServiceRef.current.initialize((status) => {
        if (mySessionId === sessionIdRef.current) setModelStatus(status);
      });
      if (mySessionId !== sessionIdRef.current) {
        stopAllCameraResources();
        return;
      }
      startDetectionLoop();
    } catch (err) {
      if (mySessionId !== sessionIdRef.current) return;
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
    if (submittingSetRef.current) return;
    const activeId = activeCustomId || selectedExercise;
    const activeCustomProfile = activeCustomId
      ? customProfiles.find((p) => p.id === activeCustomId)
      : undefined;
    const activeMode = activeCustomProfile?.mode ?? rule.mode;
    const res = recordCompletedSetInMap(
      progressMapRef.current,
      activeId,
      reps,
      holdSec,
      activeCustomProfile
    );
    if (!res.valid) {
      setFeedbackMsg(
        activeMode === 'isometric'
          ? 'Hold the position for at least 1 second before completing a set.'
          : 'Complete at least 1 full repetition before completing a set.'
      );
      setFeedbackSeverity('caution');
      return;
    }

    submittingSetRef.current = true;
    progressMapRef.current = res.nextMap;
    setExerciseProgressMap(res.nextMap);
    onPlaySetSound?.();

    if (res.updatedProgress.completedSets >= res.updatedProgress.targetSets) {
      const cameraAnalytics = controllerRef.current?.finalizeSessionAnalytics(
        schedulerRef.current?.getSnapshot() ?? null
      );
      const snapshot = buildImmutableWorkoutSnapshot({
        progressMap: res.nextMap,
        activeExerciseId: activeId,
        uncommittedLiveReps: 0,
        uncommittedLiveHoldSeconds: 0,
        elapsedSeconds: elapsedSec,
        formNote: feedbackMsg,
        cameraAnalytics,
      });
      stopAllCameraResources();
      controllerRef.current = null;
      if (snapshot) {
        onCompleteWorkout(snapshot);
      } else {
        onClose();
      }
      return;
    }

    controllerRef.current?.resetExercise(activeId);
    setReps(0);
    setHoldSec(0);
    setPhase('READY');
    setRestLeftSec(30);
    setStage('resting');
    submittingSetRef.current = false;
  };

  const handleFinishEarly = () => {
    if (submittingSetRef.current) return;
    submittingSetRef.current = true;
    const activeId = activeCustomId || selectedExercise;
    const cameraAnalytics = controllerRef.current?.finalizeSessionAnalytics(
      schedulerRef.current?.getSnapshot() ?? null
    );
    const snapshot = buildImmutableWorkoutSnapshot({
      progressMap: progressMapRef.current,
      activeExerciseId: activeId,
      uncommittedLiveReps: reps,
      uncommittedLiveHoldSeconds: holdSec,
      elapsedSeconds: elapsedSec,
      formNote: feedbackMsg,
      cameraAnalytics,
    });
    stopAllCameraResources();
    controllerRef.current = null;
    if (!snapshot) {
      onClose();
      return;
    }
    onCompleteWorkout(snapshot);
  };

  const handleExit = () => {
    sessionIdRef.current += 1;
    submittingSetRef.current = false;
    stopAllCameraResources();
    controllerRef.current = null;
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
                      onClick={() => {
                        setActiveCustomId(null);
                        handleSelectExercise(ex.id);
                      }}
                      className={`p-2.5 rounded-xl border text-left transition-colors ${
                        !activeCustomId && selectedExercise === ex.id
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
                  {customProfiles
                    .filter((cp) => cp.status === 'Validated')
                    .map((cp) => (
                      <button
                        key={cp.id}
                        type="button"
                        onClick={() => {
                          setActiveCustomId(cp.id);
                          setAutoDetect(false);
                          controllerRef.current?.setAutoDetect(false);
                          controllerRef.current?.setCustomExercise(cp.id);
                        }}
                        className={`p-2.5 rounded-xl border text-left transition-colors ${
                          activeCustomId === cp.id
                            ? 'border-[var(--ff-accent)] bg-[var(--ff-accent-soft)] text-[var(--ff-text-primary)] font-bold'
                            : 'border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/35 text-[var(--ff-text-secondary)]'
                        }`}
                      >
                        <div>{cp.name} (Custom)</div>
                        <div className="text-[10px] text-[var(--ff-text-muted)] font-normal mt-0.5">
                          {cp.mode === 'isometric'
                            ? `${cp.targetSets}×${cp.targetSeconds}s hold`
                            : `${cp.targetSets}×${cp.targetReps} reps`}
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

                {/* Smart Framing, Landmark Visibility & Personal Calibration */}
                {envAnalysis && (
                  <div className="p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/25 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-mono text-[10px] uppercase text-[var(--ff-accent-text)]">
                        Body Framing &amp; Calibration
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (controllerRef.current) {
                              setCalSnapshot(controllerRef.current.startCalibration());
                            }
                          }}
                          className="font-mono text-[10px] px-2 py-0.5 rounded border border-[var(--ff-border-color)] text-[var(--ff-text-primary)] hover:border-[var(--ff-accent)]"
                        >
                          Recalibrate
                        </button>
                        {calSnapshot?.profile && (
                          <button
                            type="button"
                            onClick={() => {
                              if (controllerRef.current) {
                                setCalSnapshot(controllerRef.current.resetCalibration(selectedExercise));
                              }
                              onResetCalibration?.(selectedExercise);
                            }}
                            className="font-mono text-[10px] px-2 py-0.5 rounded border border-[var(--ff-border-color)] text-[var(--ff-text-muted)] hover:text-rose-300"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {(
                        [
                          ['Head', envAnalysis.partVisibility.head],
                          ['Shoulders', envAnalysis.partVisibility.shoulders],
                          ['Arms', Math.min(envAnalysis.partVisibility.elbows, envAnalysis.partVisibility.wrists)],
                          ['Hips', envAnalysis.partVisibility.hips],
                          ['Legs', Math.min(envAnalysis.partVisibility.knees, envAnalysis.partVisibility.ankles)],
                        ] as const
                      ).map(([label, score]) => (
                        <span
                          key={label}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                            score >= 0.55
                              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                              : score >= 0.35
                              ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                              : 'border-rose-500/35 bg-rose-500/10 text-rose-300'
                          }`}
                        >
                          {label}: {Math.round(score * 100)}%
                        </span>
                      ))}
                    </div>

                    {(envAnalysis.framing !== 'ok' ||
                      envAnalysis.poorLightingOrLowConfidence ||
                      envAnalysis.cameraShakeDetected ||
                      envAnalysis.unsuitableAngle) && (
                      <div className="text-[11px] text-amber-200">{envAnalysis.guidance}</div>
                    )}

                    {calSnapshot && calSnapshot.status !== 'ready' && (
                      <div className="space-y-1">
                        <div className="flex justify-between font-mono text-[10px] text-[var(--ff-text-muted)]">
                          <span>
                            Calibration ({rule.name} · {calSnapshot.stage.replace(/_/g, ' ')})
                          </span>
                          <span>{calSnapshot.progressPct}%</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
                          <div
                            className="h-full bg-[var(--ff-accent)] transition-all"
                            style={{ width: `${calSnapshot.progressPct}%` }}
                          />
                        </div>
                        {calSnapshot.failureReason && (
                          <div className="text-[10px] text-amber-300">{calSnapshot.failureReason}</div>
                        )}
                      </div>
                    )}

                    {calSnapshot?.status === 'ready' && calSnapshot.profile && (
                      <div className="font-mono text-[10px] text-emerald-300">
                        Calibrated ({calSnapshot.profile.preferredGeometrySource === '3d_world' ? '3D World' : '2D Image'} · Base {calSnapshot.profile.baselinePrimaryAngle}°)
                      </div>
                    )}
                  </div>
                )}

                {multiplePeopleDetected && (
                  <div className="p-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 text-[11px] text-amber-200">
                    Multiple people detected in frame — tracking primary person only.
                  </div>
                )}

                {(unknownDetected && !dismissedUnknownPrompt) || learnStep !== 'idle' ? (
                  <div className="p-3 rounded-xl border border-[var(--ff-accent)]/45 bg-[var(--ff-accent-soft)]/35 space-y-2 text-xs">
                    {learnStep === 'idle' && (
                      <>
                        <div className="font-bold text-[var(--ff-text-primary)]">
                          NEW MOVEMENT DETECTED
                        </div>
                        <p className="text-[11px] text-[var(--ff-text-muted)]">
                          Unrecognized movement ({unknownSampleCount} frames). Skeleton tracking remains live with no fake reps.
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          <ThemeButton
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              setLearnStep('name');
                              setLearnTemplates([]);
                              setLearnValidationResult(null);
                            }}
                          >
                            Learn This Exercise
                          </ThemeButton>
                          <ThemeButton
                            variant="secondary"
                            size="sm"
                            onClick={() => setDismissedUnknownPrompt(true)}
                          >
                            Continue Without Saving
                          </ThemeButton>
                          <ThemeButton
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setDismissedUnknownPrompt(true);
                              setAutoDetect(false);
                              controllerRef.current?.setAutoDetect(false);
                            }}
                          >
                            Return to Workout
                          </ThemeButton>
                        </div>
                      </>
                    )}

                    {learnStep === 'name' && (
                      <div className="space-y-2">
                        <div className="font-bold text-[var(--ff-text-primary)]">
                          Step A — Name Exercise ({activeCustomId ? 'Custom' : 'New'})
                        </div>
                        <ThemeInput
                          placeholder="Exercise name (e.g. Pike Push-Up)"
                          value={customExerciseName}
                          onChange={(e) => setCustomExerciseName(e.target.value)}
                        />
                        <ThemeInput
                          placeholder="Optional description"
                          value={learnDesc}
                          onChange={(e) => setLearnDesc(e.target.value)}
                        />
                        <div className="flex flex-wrap gap-1.5">
                          <ThemeButton
                            variant={learnMode === 'reps' ? 'primary' : 'secondary'}
                            size="sm"
                            onClick={() => setLearnMode('reps')}
                          >
                            Repetition
                          </ThemeButton>
                          <ThemeButton
                            variant={learnMode === 'isometric' ? 'primary' : 'secondary'}
                            size="sm"
                            onClick={() => setLearnMode('isometric')}
                          >
                            Isometric Hold
                          </ThemeButton>
                          <ThemeInput
                            type="number"
                            min={1}
                            max={120}
                            className="w-20"
                            value={learnMode === 'reps' ? learnTargetReps : learnTargetSec}
                            onChange={(e) => {
                              const v = Math.max(1, Number(e.target.value) || 1);
                              if (learnMode === 'reps') setLearnTargetReps(v);
                              else setLearnTargetSec(v);
                            }}
                          />
                        </div>
                        <div className="flex gap-1.5">
                          <ThemeButton
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              if (!customExerciseName.trim()) return;
                              setLearnStep('capture_demos');
                            }}
                          >
                            Next: Capture Demos
                          </ThemeButton>
                          <ThemeButton variant="secondary" size="sm" onClick={() => setLearnStep('idle')}>
                            Cancel
                          </ThemeButton>
                        </div>
                      </div>
                    )}

                    {learnStep === 'capture_demos' && (
                      <div className="space-y-2">
                        <div className="font-bold text-[var(--ff-text-primary)]">
                          Step B — Capture Demonstrations ({learnTemplates.length}/2)
                        </div>
                        <p className="text-[11px] text-[var(--ff-text-muted)]">
                          Perform 1 slow, complete movement per demo. Normalized pose sequences only — zero video saved.
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {!learnRecordingDemo ? (
                            <ThemeButton
                              variant="primary"
                              size="sm"
                              onClick={() => {
                                learnBufferRef.current = [];
                                setLearnRecordingDemo(true);
                              }}
                            >
                              Record Demo {learnTemplates.length + 1}
                            </ThemeButton>
                          ) : (
                            <ThemeButton
                              variant="primary"
                              size="sm"
                              onClick={() => {
                                setLearnRecordingDemo(false);
                                const buf = learnBufferRef.current;
                                if (buf.length < 6) {
                                  setFeedbackMsg('Demo too short or low confidence — try recording slowly for 1-2s.');
                                  return;
                                }
                                const tpl: CustomExerciseTemplate = {
                                  id: `tpl_${Date.now()}`,
                                  createdAt: new Date().toISOString(),
                                  featureVectors: resampleFeatureSequence(buf.map((b) => b.features), 16),
                                  normalizedFrames: buf.map((b) => b.normalizedLandmarks),
                                  durationMs: buf.length * 66,
                                };
                                setLearnTemplates((prev) => [...prev, tpl]);
                              }}
                            >
                              Finish Demo ({learnBufferRef.current.length} frames)
                            </ThemeButton>
                          )}
                          {learnTemplates.length >= 2 && (
                            <ThemeButton
                              variant="secondary"
                              size="sm"
                              onClick={() => setLearnStep('validate')}
                            >
                              Next: Validate
                            </ThemeButton>
                          )}
                        </div>
                      </div>
                    )}

                    {learnStep === 'validate' && (
                      <div className="space-y-2">
                        <div className="font-bold text-[var(--ff-text-primary)]">
                          Step D — Validation Sequence
                        </div>
                        <p className="text-[11px] text-[var(--ff-text-muted)]">
                          Record 1 held-out validation repetition to test DTW matching &amp; false positives.
                        </p>
                        {!learnRecordingDemo ? (
                          <ThemeButton
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              learnBufferRef.current = [];
                              setLearnRecordingDemo(true);
                            }}
                          >
                            Record Validation Sequence
                          </ThemeButton>
                        ) : (
                          <ThemeButton
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              setLearnRecordingDemo(false);
                              const valBuf = learnBufferRef.current;
                              const dyn = analyzeCustomTemplateDynamics(learnTemplates);
                              const candidate: CustomExerciseProfile = {
                                id: `custom_${Date.now()}`,
                                name: customExerciseName.trim(),
                                description: learnDesc.trim() || undefined,
                                mode: learnMode,
                                targetReps: learnTargetReps,
                                targetSeconds: learnTargetSec,
                                targetSets: 3,
                                status: 'Awaiting Validation',
                                confidenceScore: 0,
                                confidenceThreshold: 0.66,
                                dominantFeatureIndex: dyn.dominantFeatureIndex,
                                startFeatureValue: dyn.startFeatureValue,
                                peakFeatureValue: dyn.peakFeatureValue,
                                templates: learnTemplates,
                                createdAt: new Date().toISOString(),
                                lastTrainedAt: new Date().toISOString(),
                              };
                              const valRes = validateCustomExerciseProfile({
                                candidate,
                                positiveValidationSequences: valBuf.length >= 6 ? [valBuf] : [],
                                negativeSequences: buildDefaultNegativeSequences(
                                  candidate.id,
                                  customProfiles
                                ),
                                otherProfiles: customProfiles,
                              });
                              const finalProfile: CustomExerciseProfile = {
                                ...candidate,
                                status: valRes.status,
                                confidenceScore: valRes.confidenceScore,
                                validationStats: {
                                  truePositives: valRes.truePositives,
                                  falseNegatives: valRes.falseNegatives,
                                  falsePositives: valRes.falsePositives,
                                  testedAt: new Date().toISOString(),
                                },
                              };
                              setLearnValidationResult(finalProfile);
                              setLearnStep('result');
                            }}
                          >
                            Run Validation ({learnBufferRef.current.length} frames)
                          </ThemeButton>
                        )}
                      </div>
                    )}

                    {learnStep === 'result' && learnValidationResult && (
                      <div className="space-y-2">
                        <div className="font-bold text-[var(--ff-text-primary)]">
                          Step E — Validation Result: {learnValidationResult.status} (
                          {Math.round(learnValidationResult.confidenceScore * 100)}%)
                        </div>
                        <p className="text-[11px] text-[var(--ff-text-muted)]">
                          {learnValidationResult.status === 'Validated'
                            ? 'DTW sequence validation passed. Save locally to enable Auto-Detect.'
                            : 'Validation did not meet threshold — save as Unreliable or re-record demos.'}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          <ThemeButton
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              onSaveCustomProfile?.(learnValidationResult);
                              controllerRef.current?.setCustomProfiles([
                                ...customProfiles.filter((p) => p.id !== learnValidationResult.id),
                                learnValidationResult,
                              ]);
                              controllerRef.current?.clearSampleSequence();
                              setUnknownSampleCount(0);
                              setCustomSavedName(learnValidationResult.name);
                              setLearnStep('idle');
                              setDismissedUnknownPrompt(true);
                            }}
                          >
                            Save Locally
                          </ThemeButton>
                          <ThemeButton
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setLearnTemplates([]);
                              setLearnStep('capture_demos');
                            }}
                          >
                            Re-record Demos
                          </ThemeButton>
                        </div>
                      </div>
                    )}

                    {customSavedName && (
                      <div className="text-[11px] text-emerald-300">
                        Saved &ldquo;{customSavedName}&rdquo; to Custom Exercise Library.
                      </div>
                    )}
                    {savedCustomExercises.length > 0 && learnStep === 'idle' && (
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
                ) : null}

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
                        Status: <span className="text-[var(--ff-text-primary)]">{diagnostics.statusReason}</span> | Reliability: {diagnostics.reliabilityStatus}
                      </div>
                      <div>
                        FPS: {perfSnapshot?.effectiveFps ?? fpsEstimate} | Inference: {diagnostics.inferenceMs}ms (Avg {perfSnapshot?.avgInferenceMs ?? '—'}ms · P95 {perfSnapshot?.p95InferenceMs ?? '—'}ms · {diagnostics.delegate}) | 3D World: {diagnostics.usingWorldLandmarks ? 'YES' : '2D Fallback'} | Poses: {diagnostics.poseCount}
                      </div>
                      {perfSnapshot && (
                        <div>
                          Scheduler: {perfSnapshot.targetIntervalMs}ms{perfSnapshot.adaptiveThrottleActive ? ' (Adaptive)' : ''} | Skipped: {perfSnapshot.skippedFrames} | Dropped: {perfSnapshot.droppedFrames} | Overlaps Blocked: {perfSnapshot.overlapsPrevented} | UI: {perfSnapshot.avgUiRenderOverheadMs ?? '—'}ms | Interrupts: {perfSnapshot.detectionInterruptions}
                        </div>
                      )}
                      <div>
                        Vis: All {diagnostics.overallVisibility} · Upper {diagnostics.upperBodyVisibility} · Lower {diagnostics.lowerBodyVisibility}
                      </div>
                      <div>
                        Framing: {envAnalysis?.framing ?? diagnostics.framing} | Orient: {diagnostics.orientation} | Stability: {envAnalysis?.movementStability ?? 'stable'}
                      </div>
                      {envAnalysis && (
                        <div>
                          Visibility: {envAnalysis.visibilityDiagnosis} (Luma: {envAnalysis.frameLuma ?? '—'}) | Missing: {envAnalysis.missingParts.length > 0 ? envAnalysis.missingParts.join(', ') : 'none'}
                        </div>
                      )}
                      {calSnapshot && (
                        <div>
                          Calibration: {calSnapshot.stage} ({calSnapshot.progressPct}%) | Source: {calSnapshot.profile?.preferredGeometrySource ?? (diagnostics.usingWorldLandmarks ? '3d_world' : '2d_image')}
                        </div>
                      )}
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
