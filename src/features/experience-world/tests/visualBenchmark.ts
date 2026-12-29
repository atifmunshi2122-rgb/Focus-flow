import type { VisualQualityId } from '../../rendering/quality/renderingQuality.ts';
import type { LivingWorldRoomId } from '../catalog/worldCatalog.ts';

export interface VisualBenchmarkSnapshot {
  readonly roomId: LivingWorldRoomId;
  readonly qualityPreset: VisualQualityId;
  readonly seed: number;
  readonly initialRouteJsKb: number;
  readonly deferred3dJsKb: number;
  readonly fps: number;
  readonly frameTimeMs: number;
  readonly recordedAtIso: string;
}

export interface VisualBenchmarkComparison {
  readonly fpsDelta: number;
  readonly frameTimeDeltaMs: number;
  readonly deferredJsDeltaKb: number;
  readonly regressionDetected: boolean;
}

export function createVisualBenchmarkSnapshot(
  input: Omit<VisualBenchmarkSnapshot, 'recordedAtIso'>
): VisualBenchmarkSnapshot {
  return Object.freeze({
    ...input,
    recordedAtIso: new Date().toISOString(),
  });
}

export function compareVisualBenchmarkSnapshots(
  baseline: VisualBenchmarkSnapshot,
  current: VisualBenchmarkSnapshot
): VisualBenchmarkComparison {
  const fpsDelta = Math.round((current.fps - baseline.fps) * 10) / 10;
  const frameTimeDeltaMs = Math.round((current.frameTimeMs - baseline.frameTimeMs) * 10) / 10;
  const deferredJsDeltaKb = Math.round((current.deferred3dJsKb - baseline.deferred3dJsKb) * 10) / 10;
  const regressionDetected =
    fpsDelta < -10 || frameTimeDeltaMs > 8 || deferredJsDeltaKb > 150;

  return {
    fpsDelta,
    frameTimeDeltaMs,
    deferredJsDeltaKb,
    regressionDetected,
  };
}
