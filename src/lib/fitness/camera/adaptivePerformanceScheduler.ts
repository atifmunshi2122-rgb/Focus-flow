/**
 * Adaptive Inference Performance Scheduler & Runtime Telemetry.
 *
 * Measures real on-device inference time, effective inference FPS,
 * dropped/skipped frames, detection interruptions, UI render overhead,
 * and long-session stability using bounded ring buffers.
 *
 * Never fabricates device temperature or unsupported hardware telemetry.
 */

export interface AdaptiveSchedulerConfig {
  /** Default target interval in ms (~15 FPS = 66ms). */
  baseIntervalMs?: number;
  /** Minimum allowed interval in ms (default 50ms = 20 FPS). */
  minIntervalMs?: number;
  /** Maximum adaptive interval in ms (default 160ms = ~6.25 FPS) to preserve rep timing accuracy. */
  maxIntervalMs?: number;
  /** Rolling sample buffer capacity for bounded memory in long sessions. */
  maxSamples?: number;
}

export interface AdaptivePerformanceSnapshot {
  /** Current adaptive frame scheduling interval (ms). */
  targetIntervalMs: number;
  /** Rolling average inference latency (ms), or null if no inferences completed. */
  avgInferenceMs: number | null;
  /** Rolling p95 inference latency (ms), or null if insufficient samples. */
  p95InferenceMs: number | null;
  /** Peak observed inference latency (ms), or null if no inferences completed. */
  maxInferenceMs: number | null;
  /** Measured effective inference FPS over the recent window. */
  effectiveFps: number;
  /** Total rAF ticks observed. */
  totalFramesObserved: number;
  /** Total completed inference calls. */
  totalInferencesCompleted: number;
  /** Frames skipped due to adaptive interval throttling or overlap guard. */
  skippedFrames: number;
  /** Frames classified as dropped (frame gap > 2.2x target interval or inference exceeded budget). */
  droppedFrames: number;
  /** Overlap attempts prevented while an inference call was already in flight. */
  overlapsPrevented: number;
  /** Number of tracking-loss interruptions observed during active workout. */
  detectionInterruptions: number;
  /** Rolling average UI commit / render overhead (ms), or null if unmeasured. */
  avgUiRenderOverheadMs: number | null;
  /** Whether adaptive throttling is currently active for a slower device. */
  adaptiveThrottleActive: boolean;
  /** Total monitored session duration (ms). */
  sessionDurationMs: number;
}

export class AdaptivePerformanceScheduler {
  private readonly baseIntervalMs: number;
  private readonly minIntervalMs: number;
  private readonly maxIntervalMs: number;
  private readonly maxSamples: number;

  private targetIntervalMs: number;
  private inFlight = false;
  private lastInferenceStartMs: number | null = null;
  private firstTickMs: number | null = null;
  private lastTickMs: number | null = null;

  private inferenceSamples: number[] = [];
  private uiRenderSamples: number[] = [];
  private completedTimestamps: number[] = [];

  private totalFramesObserved = 0;
  private totalInferencesCompleted = 0;
  private skippedFrames = 0;
  private droppedFrames = 0;
  private overlapsPrevented = 0;
  private detectionInterruptions = 0;
  private prevTrackingOk: boolean | null = null;

  constructor(config?: AdaptiveSchedulerConfig) {
    this.baseIntervalMs = Math.max(33, config?.baseIntervalMs ?? 66);
    this.minIntervalMs = Math.max(33, config?.minIntervalMs ?? 50);
    this.maxIntervalMs = Math.max(this.baseIntervalMs, config?.maxIntervalMs ?? 160);
    this.maxSamples = Math.max(20, config?.maxSamples ?? 120);
    this.targetIntervalMs = this.baseIntervalMs;
  }

  reset(): void {
    this.targetIntervalMs = this.baseIntervalMs;
    this.inFlight = false;
    this.lastInferenceStartMs = null;
    this.firstTickMs = null;
    this.lastTickMs = null;
    this.inferenceSamples = [];
    this.uiRenderSamples = [];
    this.completedTimestamps = [];
    this.totalFramesObserved = 0;
    this.totalInferencesCompleted = 0;
    this.skippedFrames = 0;
    this.droppedFrames = 0;
    this.overlapsPrevented = 0;
    this.detectionInterruptions = 0;
    this.prevTrackingOk = null;
  }

  /**
   * Decides whether to run inference on this animation tick.
   * Enforces non-overlapping execution and adaptive interval pacing.
   */
  tryBeginInference(nowMs: number): boolean {
    if (!Number.isFinite(nowMs)) return false;
    this.totalFramesObserved += 1;
    if (this.firstTickMs === null) {
      this.firstTickMs = nowMs;
    }
    this.lastTickMs = nowMs;

    if (this.inFlight) {
      this.overlapsPrevented += 1;
      this.skippedFrames += 1;
      return false;
    }

    if (this.lastInferenceStartMs !== null) {
      const elapsed = nowMs - this.lastInferenceStartMs;
      if (elapsed < this.targetIntervalMs) {
        this.skippedFrames += 1;
        return false;
      }
      if (elapsed > this.targetIntervalMs * 2.2) {
        this.droppedFrames += 1;
      }
    }

    this.inFlight = true;
    this.lastInferenceStartMs = nowMs;
    return true;
  }

  /**
   * Completes an in-flight inference call, records real timing metrics,
   * and adjusts the adaptive interval within safe bounds.
   */
  completeInference(params: {
    nowMs: number;
    inferenceMs: number;
    trackingOk: boolean;
  }): void {
    const { nowMs, inferenceMs, trackingOk } = params;
    this.inFlight = false;
    this.totalInferencesCompleted += 1;

    const safeInferenceMs =
      Number.isFinite(inferenceMs) && inferenceMs >= 0 ? inferenceMs : 0;

    this.inferenceSamples.push(safeInferenceMs);
    if (this.inferenceSamples.length > this.maxSamples) {
      this.inferenceSamples.shift();
    }

    this.completedTimestamps.push(nowMs);
    while (
      this.completedTimestamps.length > 0 &&
      nowMs - this.completedTimestamps[0] > 2000
    ) {
      this.completedTimestamps.shift();
    }
    if (this.completedTimestamps.length > this.maxSamples) {
      this.completedTimestamps.shift();
    }

    if (safeInferenceMs > this.targetIntervalMs) {
      this.droppedFrames += 1;
    }

    if (this.prevTrackingOk === true && !trackingOk) {
      this.detectionInterruptions += 1;
    }
    this.prevTrackingOk = trackingOk;

    this.recomputeTargetInterval();
  }

  /**
   * Releases the overlap lock if an inference call threw or was aborted.
   */
  abortInference(): void {
    this.inFlight = false;
    this.droppedFrames += 1;
  }

  /**
   * Records real UI render/commit overhead in milliseconds.
   */
  recordUiRenderOverhead(durationMs: number): void {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    this.uiRenderSamples.push(durationMs);
    if (this.uiRenderSamples.length > this.maxSamples) {
      this.uiRenderSamples.shift();
    }
  }

  private recomputeTargetInterval(): void {
    if (this.inferenceSamples.length < 3) return;
    const recent = this.inferenceSamples.slice(-10);
    const recentAvg = recent.reduce((s, v) => s + v, 0) / recent.length;

    // Leave headroom for canvas rendering & UI commit:
    // If inference exceeds 42ms, scale interval smoothly up to maxIntervalMs (160ms).
    if (recentAvg > 42) {
      const desired = Math.min(
        this.maxIntervalMs,
        Math.max(this.baseIntervalMs, Math.round(recentAvg * 1.75))
      );
      this.targetIntervalMs = Math.round(this.targetIntervalMs * 0.65 + desired * 0.35);
    } else if (recentAvg < 28 && this.targetIntervalMs > this.baseIntervalMs) {
      // Smoothly recover back toward base interval when device catches up
      this.targetIntervalMs = Math.max(
        this.baseIntervalMs,
        Math.round(this.targetIntervalMs * 0.8 + this.baseIntervalMs * 0.2)
      );
    }

    this.targetIntervalMs = Math.max(
      this.minIntervalMs,
      Math.min(this.maxIntervalMs, this.targetIntervalMs)
    );
  }

  getSnapshot(): AdaptivePerformanceSnapshot {
    const count = this.inferenceSamples.length;
    let avgInferenceMs: number | null = null;
    let p95InferenceMs: number | null = null;
    let maxInferenceMs: number | null = null;

    if (count > 0) {
      const sum = this.inferenceSamples.reduce((s, v) => s + v, 0);
      avgInferenceMs = Math.round((sum / count) * 10) / 10;
      const sorted = [...this.inferenceSamples].sort((a, b) => a - b);
      maxInferenceMs = Math.round(sorted[sorted.length - 1] * 10) / 10;
      if (count >= 5) {
        const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
        p95InferenceMs = Math.round(sorted[idx] * 10) / 10;
      }
    }

    let effectiveFps = 0;
    if (this.completedTimestamps.length >= 2) {
      const spanMs =
        this.completedTimestamps[this.completedTimestamps.length - 1] -
        this.completedTimestamps[0];
      if (spanMs > 0) {
        effectiveFps =
          Math.round(((this.completedTimestamps.length - 1) / (spanMs / 1000)) * 10) / 10;
      }
    }

    const avgUiRenderOverheadMs =
      this.uiRenderSamples.length > 0
        ? Math.round(
            (this.uiRenderSamples.reduce((s, v) => s + v, 0) / this.uiRenderSamples.length) * 10
          ) / 10
        : null;

    const sessionDurationMs =
      this.firstTickMs !== null && this.lastTickMs !== null
        ? Math.max(0, Math.round(this.lastTickMs - this.firstTickMs))
        : 0;

    return {
      targetIntervalMs: this.targetIntervalMs,
      avgInferenceMs,
      p95InferenceMs,
      maxInferenceMs,
      effectiveFps,
      totalFramesObserved: this.totalFramesObserved,
      totalInferencesCompleted: this.totalInferencesCompleted,
      skippedFrames: this.skippedFrames,
      droppedFrames: this.droppedFrames,
      overlapsPrevented: this.overlapsPrevented,
      detectionInterruptions: this.detectionInterruptions,
      avgUiRenderOverheadMs,
      adaptiveThrottleActive: this.targetIntervalMs > this.baseIntervalMs + 6,
      sessionDurationMs,
    };
  }
}
