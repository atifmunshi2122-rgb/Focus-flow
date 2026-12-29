import {
  AdaptiveFrameMonitor,
  getQualityProfile,
  stepDownQualityProfile,
  type VisualQualityId,
  type VisualQualityProfile,
} from '../../rendering/quality/renderingQuality.ts';

export type ExperienceQualityPreset = 'ultra' | 'balanced' | 'low';

export interface AdaptiveRenderingSnapshot {
  activeTier: VisualQualityId;
  manualOverride: VisualQualityId | null;
  profile: VisualQualityProfile;
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  downshifted: boolean;
}

export function detectWebGLSupport(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      canvas.getContext('webgl2') ||
        canvas.getContext('webgl') ||
        canvas.getContext('experimental-webgl')
    );
  } catch {
    return false;
  }
}

export function resolveInitialQualityTier(opts?: {
  isMobile?: boolean;
  prefersReducedMotion?: boolean;
  deviceMemoryGb?: number;
}): VisualQualityId {
  if (opts?.prefersReducedMotion) return 'low';
  if (typeof opts?.deviceMemoryGb === 'number' && opts.deviceMemoryGb > 0 && opts.deviceMemoryGb <= 4) {
    return 'low';
  }
  if (opts?.isMobile) return 'balanced';
  return 'ultra';
}

export class AdaptiveRenderingManager {
  private activeTier: VisualQualityId;
  private manualOverride: VisualQualityId | null;
  private readonly monitor: AdaptiveFrameMonitor;
  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private lastFps = 60;
  private lastFrameMs = 16.6;

  constructor(initialTier: VisualQualityId = 'balanced', manualOverride: VisualQualityId | null = null) {
    this.manualOverride = manualOverride;
    this.activeTier = manualOverride ?? initialTier;
    this.monitor = new AdaptiveFrameMonitor(30, 32);
  }

  setManualOverride(tier: VisualQualityId | null): void {
    this.manualOverride = tier;
    if (tier) {
      this.activeTier = tier;
    }
    this.monitor.reset();
  }

  recordFrame(deltaSec: number, rendererStats?: { drawCalls?: number; triangles?: number }): AdaptiveRenderingSnapshot {
    if (rendererStats) {
      this.lastDrawCalls = Math.max(0, Math.floor(rendererStats.drawCalls ?? 0));
      this.lastTriangles = Math.max(0, Math.floor(rendererStats.triangles ?? 0));
    }
    const safeDelta = Math.max(0.001, deltaSec);
    this.lastFrameMs = Math.round(safeDelta * 1000 * 10) / 10;
    this.lastFps = Math.round(Math.min(240, 1 / safeDelta));

    let downshifted = false;
    if (!this.manualOverride) {
      const check = this.monitor.record(safeDelta);
      if (check.shouldDownshift) {
        const nextTier = stepDownQualityProfile(this.activeTier);
        if (nextTier !== this.activeTier) {
          this.activeTier = nextTier;
          downshifted = true;
        }
        this.monitor.reset();
      }
    }

    return {
      activeTier: this.activeTier,
      manualOverride: this.manualOverride,
      profile: getQualityProfile(this.activeTier),
      fps: this.lastFps,
      frameTimeMs: this.lastFrameMs,
      drawCalls: this.lastDrawCalls,
      triangles: this.lastTriangles,
      downshifted,
    };
  }

  getSnapshot(): AdaptiveRenderingSnapshot {
    return {
      activeTier: this.activeTier,
      manualOverride: this.manualOverride,
      profile: getQualityProfile(this.activeTier),
      fps: this.lastFps,
      frameTimeMs: this.lastFrameMs,
      drawCalls: this.lastDrawCalls,
      triangles: this.lastTriangles,
      downshifted: false,
    };
  }
}
