import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  FlipHorizontal2,
  Maximize2,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  buildResponsiveCameraConstraints,
  computeContainedVideoRect,
  computeMobilePreviewDimensions,
  evaluateFullBodyFraming,
  projectLandmarkToCanvas,
  type PoseLandmark2D,
} from '../../../lib/fitness/cameraViewportLayout.ts';

interface CameraWorkoutFullBodyPreviewProps {
  open: boolean;
  exerciseName?: string;
  onClose: () => void;
  onFallbackManual?: () => void;
  demoSimulationMode?: boolean;
}

const SKELETON_CONNECTIONS: Array<[number, number]> = [
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [25, 27],
  [24, 26],
  [26, 28],
];

const DEMO_FULL_BODY_LANDMARKS: PoseLandmark2D[] = (() => {
  const arr: PoseLandmark2D[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
  arr[0] = { x: 0.5, y: 0.14, visibility: 0.98 }; // head
  arr[11] = { x: 0.41, y: 0.27, visibility: 0.97 }; // left shoulder
  arr[12] = { x: 0.59, y: 0.27, visibility: 0.97 }; // right shoulder
  arr[13] = { x: 0.36, y: 0.41, visibility: 0.95 }; // left elbow
  arr[14] = { x: 0.64, y: 0.41, visibility: 0.95 }; // right elbow
  arr[15] = { x: 0.34, y: 0.53, visibility: 0.94 }; // left wrist
  arr[16] = { x: 0.66, y: 0.53, visibility: 0.94 }; // right wrist
  arr[23] = { x: 0.44, y: 0.52, visibility: 0.97 }; // left hip
  arr[24] = { x: 0.56, y: 0.52, visibility: 0.97 }; // right hip
  arr[25] = { x: 0.43, y: 0.71, visibility: 0.96 }; // left knee
  arr[26] = { x: 0.57, y: 0.71, visibility: 0.96 }; // right knee
  arr[27] = { x: 0.43, y: 0.89, visibility: 0.95 }; // left ankle
  arr[28] = { x: 0.57, y: 0.89, visibility: 0.95 }; // right ankle
  arr[31] = { x: 0.41, y: 0.92, visibility: 0.92 }; // left foot
  arr[32] = { x: 0.59, y: 0.92, visibility: 0.92 }; // right foot
  return arr;
})();

export const CameraWorkoutFullBodyPreview: React.FC<CameraWorkoutFullBodyPreviewProps> = ({
  open,
  exerciseName = 'Bodyweight Squats',
  onClose,
  onFallbackManual,
  demoSimulationMode = false,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [paused, setPaused] = useState(false);
  const [reps, setReps] = useState(0);
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'active' | 'error'>(
    demoSimulationMode ? 'active' : 'idle'
  );
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? window.innerHeight : 844,
  }));

  useEffect(() => {
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const startCamera = async (nextFacing: 'user' | 'environment') => {
    if (demoSimulationMode) {
      setCameraStatus('active');
      setCameraError(null);
      return;
    }
    stopStream();
    setCameraError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraStatus('error');
      setCameraError('Camera API is unavailable in this browser. You can use Manual Workout mode instead.');
      return;
    }
    try {
      const { constraints } = buildResponsiveCameraConstraints({
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        facingMode: nextFacing,
      });
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraStatus('active');
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      setCameraStatus('error');
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraError('Camera permission was denied. Allow camera access in browser settings or switch to Manual Workout.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setCameraError('No camera device was detected on this device.');
      } else {
        setCameraError('Could not initialize camera stream. Please retry or use Manual Workout.');
      }
    }
  };

  useEffect(() => {
    if (!open) {
      stopStream();
      return;
    }
    void startCamera(facingMode);
    return () => {
      stopStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, facingMode, demoSimulationMode]);

  // Synchronized object-contain skeleton & full-body framing guide rendering
  useEffect(() => {
    if (!open || cameraStatus !== 'active') return;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const draw = () => {
      const rect = container.getBoundingClientRect();
      const cw = Math.max(1, Math.round(rect.width));
      const ch = Math.max(1, Math.round(rect.height));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, cw, ch);

      const vw = videoRef.current?.videoWidth || (viewport.w < 768 ? 720 : 1280);
      const vh = videoRef.current?.videoHeight || (viewport.w < 768 ? 1280 : 720);
      const videoRect = computeContainedVideoRect({
        containerWidth: cw,
        containerHeight: ch,
        videoWidth: vw,
        videoHeight: vh,
      });

      // Draw full-body positioning guide box inside the contained video rect
      const guideX = videoRect.offsetX + videoRect.drawWidth * 0.14;
      const guideY = videoRect.offsetY + videoRect.drawHeight * 0.06;
      const guideW = videoRect.drawWidth * 0.72;
      const guideH = videoRect.drawHeight * 0.88;
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(guideX, guideY, guideW, guideH);
      ctx.restore();

      // In demo/simulation mode, render aligned full-body skeleton inside the exact object-contain rect
      if (demoSimulationMode) {
        const mirrored = facingMode === 'user';
        ctx.save();
        ctx.strokeStyle = '#34D399';
        ctx.lineWidth = 3;
        for (const [a, b] of SKELETON_CONNECTIONS) {
          const pA = projectLandmarkToCanvas(DEMO_FULL_BODY_LANDMARKS[a], videoRect, mirrored);
          const pB = projectLandmarkToCanvas(DEMO_FULL_BODY_LANDMARKS[b], videoRect, mirrored);
          ctx.beginPath();
          ctx.moveTo(pA.x, pA.y);
          ctx.lineTo(pB.x, pB.y);
          ctx.stroke();
        }
        ctx.fillStyle = '#38BDF8';
        for (const idx of [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 31, 32]) {
          const pt = projectLandmarkToCanvas(DEMO_FULL_BODY_LANDMARKS[idx], videoRect, mirrored);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    };

    draw();
    const timer = window.setInterval(draw, 250);
    return () => window.clearInterval(timer);
  }, [open, cameraStatus, viewport, facingMode, demoSimulationMode]);

  if (!open) return null;

  const dims = computeMobilePreviewDimensions(viewport.w, viewport.h);
  const framing = evaluateFullBodyFraming(demoSimulationMode ? DEMO_FULL_BODY_LANDMARKS : null);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Full-Body Camera Workout Preview"
      className="fixed inset-0 z-[120] bg-[#04070E]/96 text-slate-100 flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
    >
      {/* Compact Top Bar (Never covers the user's head/body) */}
      <header className="flex items-center justify-between px-3 py-2.5 border-b border-slate-800/80 bg-[#080D1A]/95 shrink-0">
        <div className="min-w-0">
          <div className="text-xs font-bold text-white truncate flex items-center gap-1.5">
            <Camera className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>{exerciseName} — Full-Body View</span>
          </div>
          <div className="text-[10px] text-slate-400 flex items-center gap-1.5">
            <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
            <span>On-device only · No video uploaded · Contain framing</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Camera Workout"
          className="min-w-[40px] min-h-[40px] rounded-xl border border-slate-700 bg-slate-900 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </header>

      {/* Main Responsive Full-Body Camera Stage (Uses 68–74% of mobile viewport height) */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 p-2.5 sm:p-4 max-w-6xl w-full mx-auto">
        <div
          ref={containerRef}
          data-testid="mobile-camera-preview-stage"
          style={{ minHeight: `${dims.previewHeightPx}px` }}
          className="relative flex-1 w-full rounded-2xl overflow-hidden border border-sky-400/30 bg-[#050811] flex items-center justify-center"
        >
          {cameraStatus === 'error' ? (
            <div className="p-6 text-center space-y-3 max-w-sm">
              <CameraOff className="w-10 h-10 text-rose-400 mx-auto" />
              <div className="text-sm font-bold text-white">Camera Unavailable</div>
              <p className="text-xs text-slate-400">{cameraError}</p>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void startCamera(facingMode)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry Camera
                </button>
                {onFallbackManual && (
                  <button
                    type="button"
                    onClick={onFallbackManual}
                    className="px-3.5 py-2 rounded-xl border border-slate-700 bg-slate-900 text-xs font-semibold text-slate-200 cursor-pointer"
                  >
                    Manual Workout
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                data-testid="camera-preview-video"
                className={`w-full h-full object-contain ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
              />
              <canvas
                ref={canvasRef}
                data-testid="camera-skeleton-canvas"
                className="pointer-events-none absolute inset-0 w-full h-full"
              />

              {/* Non-obstructing top-left framing badge */}
              <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold backdrop-blur-md border ${
                    framing.isFullBodyFramed
                      ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                      : 'bg-slate-950/75 border-sky-400/35 text-sky-200'
                  }`}
                >
                  {framing.isFullBodyFramed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5 text-sky-400" />
                  )}
                  <span>{framing.isFullBodyFramed ? 'Full Body Framed (Head–Feet)' : 'Position Full Body Inside Guide'}</span>
                </span>
              </div>
            </>
          )}
        </div>

        {/* Dedicated Bottom / Side Control Dock (NEVER overlaps video landmarks) */}
        <aside className="lg:w-72 shrink-0 rounded-2xl border border-slate-800 bg-[#0A101E] p-3 sm:p-4 flex flex-col justify-between gap-3 text-xs">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                Framing Guidance
              </span>
              <span className="font-mono text-lg font-black text-sky-300">{reps} reps</span>
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">{framing.guidance}</p>
          </div>

          <div className="grid grid-cols-3 lg:grid-cols-1 gap-2">
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 text-slate-950 font-bold px-3 py-2 cursor-pointer"
            >
              {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              <span>{paused ? 'Resume' : 'Pause'}</span>
            </button>
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 text-slate-200 font-semibold px-3 py-2 cursor-pointer"
            >
              <FlipHorizontal2 className="w-4 h-4" />
              <span>Flip Lens</span>
            </button>
            <button
              type="button"
              onClick={() => setReps((r) => r + 1)}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-200 font-semibold px-3 py-2 cursor-pointer"
            >
              <span>+1 Test Rep</span>
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
};
