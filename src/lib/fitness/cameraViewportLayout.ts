/**
 * Responsive Full-Body Mobile Camera Framing & Pose Projection Engine
 * Fixes small mobile preview, object-cover head/feet cropping, and video-to-canvas landmark drift.
 */

export interface VideoRect {
  offsetX: number;
  offsetY: number;
  drawWidth: number;
  drawHeight: number;
  scale: number;
}

export interface PoseLandmark2D {
  x: number; // normalized [0, 1]
  y: number; // normalized [0, 1]
  visibility?: number;
}

export interface FullBodyFramingFeedback {
  isFullBodyFramed: boolean;
  headVisible: boolean;
  shouldersVisible: boolean;
  hipsVisible: boolean;
  kneesVisible: boolean;
  anklesOrFeetVisible: boolean;
  tooClose: boolean;
  guidance: string;
}

export interface ResponsiveCameraConstraintsResult {
  isMobilePortrait: boolean;
  constraints: MediaStreamConstraints;
}

/**
 * Builds portrait-aware MediaStreamConstraints on mobile viewports so the full body
 * (head to feet) fits naturally without forcing landscape 4:3/16:9 cropping.
 */
export function buildResponsiveCameraConstraints(params: {
  viewportWidth: number;
  viewportHeight: number;
  facingMode: 'user' | 'environment';
}): ResponsiveCameraConstraintsResult {
  const isMobilePortrait = params.viewportWidth < 768 && params.viewportHeight > params.viewportWidth;
  if (isMobilePortrait) {
    return {
      isMobilePortrait: true,
      constraints: {
        video: {
          facingMode: { ideal: params.facingMode },
          width: { ideal: 720, min: 480 },
          height: { ideal: 1280, min: 640 },
          aspectRatio: { ideal: 9 / 16 },
        },
        audio: false,
      },
    };
  }
  return {
    isMobilePortrait: false,
    constraints: {
      video: {
        facingMode: { ideal: params.facingMode },
        width: { ideal: 1280, min: 640 },
        height: { ideal: 720, min: 480 },
      },
      audio: false,
    },
  };
}

/**
 * Computes the exact pixel rectangle where an `object-contain` <video> renders inside its container.
 * Guarantees zero distortion and zero head/feet cropping, while giving the pose skeleton canvas
 * the exact same coordinate box as the displayed video frame.
 */
export function computeContainedVideoRect(params: {
  containerWidth: number;
  containerHeight: number;
  videoWidth: number;
  videoHeight: number;
}): VideoRect {
  const cw = Math.max(1, params.containerWidth);
  const ch = Math.max(1, params.containerHeight);
  const vw = Math.max(1, params.videoWidth);
  const vh = Math.max(1, params.videoHeight);

  const scale = Math.min(cw / vw, ch / vh);
  const drawWidth = vw * scale;
  const drawHeight = vh * scale;
  const offsetX = (cw - drawWidth) / 2;
  const offsetY = (ch - drawHeight) / 2;

  return { offsetX, offsetY, drawWidth, drawHeight, scale };
}

/**
 * Projects a normalized MediaPipe pose landmark [0..1] onto the rendered canvas using the
 * exact `object-contain` VideoRect so landmarks remain aligned across all viewports.
 */
export function projectLandmarkToCanvas(
  landmark: PoseLandmark2D,
  videoRect: VideoRect,
  mirrored: boolean
): { x: number; y: number } {
  const nx = mirrored ? 1 - landmark.x : landmark.x;
  return {
    x: videoRect.offsetX + nx * videoRect.drawWidth,
    y: videoRect.offsetY + landmark.y * videoRect.drawHeight,
  };
}

/**
 * Evaluates whether the user's full body (head, shoulders, hips, knees, ankles/feet)
 * is cleanly inside the camera frame without cropping.
 */
export function evaluateFullBodyFraming(
  landmarks: PoseLandmark2D[] | null | undefined,
  minVisibility = 0.45
): FullBodyFramingFeedback {
  if (!landmarks || landmarks.length < 29) {
    return {
      isFullBodyFramed: false,
      headVisible: false,
      shouldersVisible: false,
      hipsVisible: false,
      kneesVisible: false,
      anklesOrFeetVisible: false,
      tooClose: false,
      guidance: 'Step back so your full body from head to feet is visible inside the frame.',
    };
  }

  const isInFrame = (idx: number): boolean => {
    const lm = landmarks[idx];
    if (!lm) return false;
    const vis = lm.visibility ?? 1;
    return vis >= minVisibility && lm.x >= 0.02 && lm.x <= 0.98 && lm.y >= 0.02 && lm.y <= 0.98;
  };

  const headVisible = isInFrame(0);
  const shouldersVisible = isInFrame(11) && isInFrame(12);
  const hipsVisible = isInFrame(23) && isInFrame(24);
  const kneesVisible = isInFrame(25) && isInFrame(26);
  const anklesOrFeetVisible =
    isInFrame(27) || isInFrame(28) || isInFrame(29) || isInFrame(30) || isInFrame(31) || isInFrame(32);

  const headY = landmarks[0]?.y ?? 0;
  const ankleY = Math.max(landmarks[27]?.y ?? 0, landmarks[28]?.y ?? 0);
  const tooClose = headY < 0.05 || ankleY > 0.96;

  const isFullBodyFramed =
    headVisible && shouldersVisible && hipsVisible && kneesVisible && anklesOrFeetVisible && !tooClose;

  let guidance = 'Full body framed — ready for accurate rep tracking.';
  if (!headVisible && !anklesOrFeetVisible) {
    guidance = 'Step back 1–2 steps so both your head and feet fit inside the guide.';
  } else if (!headVisible) {
    guidance = 'Tilt camera slightly up or step back so your head is fully visible.';
  } else if (!anklesOrFeetVisible || !kneesVisible) {
    guidance = 'Step back or tilt camera slightly down so your knees and feet are visible.';
  } else if (tooClose) {
    guidance = 'You are slightly too close to the lens — step back for full-body margin.';
  } else if (!shouldersVisible || !hipsVisible) {
    guidance = 'Center your torso inside the on-screen body guide.';
  }

  return {
    isFullBodyFramed,
    headVisible,
    shouldersVisible,
    hipsVisible,
    kneesVisible,
    anklesOrFeetVisible,
    tooClose,
    guidance,
  };
}

/**
 * Computes responsive preview height so mobile portrait phones dedicate ~68-74% of viewport
 * height to the full-body camera preview instead of a tiny 16:9 strip.
 */
export function computeMobilePreviewDimensions(viewportWidth: number, viewportHeight: number): {
  isMobilePortrait: boolean;
  previewHeightPx: number;
  viewportUtilizationRatio: number;
} {
  const isMobilePortrait = viewportWidth < 768 && viewportHeight > viewportWidth;
  if (isMobilePortrait) {
    const previewHeightPx = Math.round(Math.max(420, Math.min(viewportHeight * 0.7, viewportHeight - 210)));
    return {
      isMobilePortrait: true,
      previewHeightPx,
      viewportUtilizationRatio: Number((previewHeightPx / Math.max(1, viewportHeight)).toFixed(2)),
    };
  }
  const previewHeightPx = Math.round(Math.max(360, Math.min(viewportHeight * 0.68, 620)));
  return {
    isMobilePortrait: false,
    previewHeightPx,
    viewportUtilizationRatio: Number((previewHeightPx / Math.max(1, viewportHeight)).toFixed(2)),
  };
}
