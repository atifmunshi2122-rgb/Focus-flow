import type { PoseLandmark } from './poseGeometry.ts';

export const MEDIAPIPE_WASM_ROOT = '/mediapipe/wasm';
export const MEDIAPIPE_POSE_MODEL_PATH = '/models/mediapipe/pose_landmarker_lite.task';
export const MEDIAPIPE_MODEL_CACHE_NAME = 'ff_mediapipe_pose_v1';

export type ModelLoadStage = 'idle' | 'downloading' | 'initializing' | 'ready' | 'error';

export interface PoseDetectionServiceStatus {
  stage: ModelLoadStage;
  progressPct: number;
  cachedOfflineReady: boolean;
  delegate?: 'GPU' | 'CPU';
  errorMessage?: string;
}

type PoseLandmarkerInstance = {
  detectForVideo: (
    video: HTMLVideoElement,
    timestampMs: number
  ) => { landmarks?: PoseLandmark[][]; worldLandmarks?: PoseLandmark[][] };
  close: () => void;
};

async function loadModelBufferWithCache(
  modelUrl: string,
  onProgress?: (pct: number) => void
): Promise<{ buffer: Uint8Array; fromCache: boolean }> {
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(MEDIAPIPE_MODEL_CACHE_NAME);
      const cached = await cache.match(modelUrl);
      if (cached && cached.ok) {
        onProgress?.(100);
        const ab = await cached.arrayBuffer();
        return { buffer: new Uint8Array(ab), fromCache: true };
      }
    } catch {
      // Cache API unavailable or blocked; fall back to normal fetch
    }
  }

  const res = await fetch(modelUrl);
  if (!res.ok) {
    throw new Error(`Model download failed (HTTP ${res.status})`);
  }

  const contentLength = Number(res.headers.get('content-length') || 0);
  let bytes: Uint8Array;

  if (res.body && contentLength > 0) {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        onProgress?.(Math.min(99, Math.round((received / contentLength) * 100)));
      }
    }
    bytes = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    const ab = await res.arrayBuffer();
    bytes = new Uint8Array(ab);
  }

  onProgress?.(100);

  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(MEDIAPIPE_MODEL_CACHE_NAME);
      await cache.put(
        modelUrl,
        new Response(bytes.slice().buffer, {
          status: 200,
          headers: { 'Content-Type': 'application/octet-stream' },
        })
      );
    } catch {
      // Non-fatal if cache write fails (e.g., quota)
    }
  }

  return { buffer: bytes, fromCache: false };
}

export class PoseDetectionService {
  private landmarker: PoseLandmarkerInstance | null = null;
  private activeDelegate: 'GPU' | 'CPU' = 'CPU';
  private lastTimestampMs = 0;
  private status: PoseDetectionServiceStatus = {
    stage: 'idle',
    progressPct: 0,
    cachedOfflineReady: false,
  };

  getStatus(): PoseDetectionServiceStatus {
    return { ...this.status };
  }

  async initialize(onStatus?: (status: PoseDetectionServiceStatus) => void): Promise<void> {
    if (this.landmarker) {
      this.status = { stage: 'ready', progressPct: 100, cachedOfflineReady: true };
      onStatus?.(this.getStatus());
      return;
    }

    try {
      this.status = { stage: 'downloading', progressPct: 5, cachedOfflineReady: false };
      onStatus?.(this.getStatus());

      const { buffer } = await loadModelBufferWithCache(MEDIAPIPE_POSE_MODEL_PATH, (pct) => {
        this.status = { stage: 'downloading', progressPct: pct, cachedOfflineReady: false };
        onStatus?.(this.getStatus());
      });

      this.status = { stage: 'initializing', progressPct: 100, cachedOfflineReady: true };
      onStatus?.(this.getStatus());

      const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_ROOT);

      // Prefer GPU (WebGL2) delegate on capable devices, falling back cleanly to CPU
      const createWithDelegate = async (delegate: 'GPU' | 'CPU') =>
        (await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetBuffer: buffer,
            delegate,
          },
          runningMode: 'VIDEO',
          numPoses: 2,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
          outputSegmentationMasks: false,
        })) as unknown as PoseLandmarkerInstance;

      try {
        this.landmarker = await createWithDelegate('GPU');
        this.activeDelegate = 'GPU';
      } catch {
        this.landmarker = await createWithDelegate('CPU');
        this.activeDelegate = 'CPU';
      }

      this.status = {
        stage: 'ready',
        progressPct: 100,
        cachedOfflineReady: true,
        delegate: this.activeDelegate,
      };
      onStatus?.(this.getStatus());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to initialize Pose Landmarker Lite';
      this.status = {
        stage: 'error',
        progressPct: 0,
        cachedOfflineReady: false,
        errorMessage: msg,
      };
      onStatus?.(this.getStatus());
      throw err;
    }
  }

  detectFrame(video: HTMLVideoElement, timestampMs: number): PoseLandmark[] | null {
    return this.detectFrameWithMeta(video, timestampMs).landmarks;
  }

  detectFrameWithMeta(
    video: HTMLVideoElement,
    timestampMs: number
  ): {
    landmarks: PoseLandmark[] | null;
    worldLandmarks: PoseLandmark[] | null;
    poseCount: number;
    inferenceMs: number;
    delegate: 'GPU' | 'CPU';
  } {
    if (!this.landmarker || video.readyState < 2) {
      return {
        landmarks: null,
        worldLandmarks: null,
        poseCount: 0,
        inferenceMs: 0,
        delegate: this.activeDelegate,
      };
    }
    // MediaPipe VIDEO mode requires strictly monotonically increasing timestamps
    const monotonicTs = Math.max(Math.round(timestampMs), this.lastTimestampMs + 1);
    this.lastTimestampMs = monotonicTs;
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const result = this.landmarker.detectForVideo(video, monotonicTs);
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const allPoses = Array.isArray(result?.landmarks) ? result.landmarks : [];
    const allWorldPoses = Array.isArray(result?.worldLandmarks) ? result.worldLandmarks : [];
    const first = allPoses[0];
    const firstWorld = allWorldPoses[0];
    return {
      landmarks: Array.isArray(first) && first.length > 0 ? first : null,
      worldLandmarks: Array.isArray(firstWorld) && firstWorld.length > 0 ? firstWorld : null,
      poseCount: allPoses.length,
      inferenceMs: Math.max(0, Math.round((t1 - t0) * 10) / 10),
      delegate: this.activeDelegate,
    };
  }

  dispose(): void {
    try {
      this.landmarker?.close();
    } catch {
      // Ignore close error on teardown
    }
    this.landmarker = null;
    this.status = { stage: 'idle', progressPct: 0, cachedOfflineReady: false };
  }
}
