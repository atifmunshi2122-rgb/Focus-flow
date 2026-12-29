import type { VisualQualityId } from '../quality/renderingQuality.ts';

export type LodLevel = 0 | 1 | 2;

export interface RenderingTelemetrySnapshot {
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  activeParticles: number;
  estimatedTextureBytes: number;
  contextLost: boolean;
}

/**
 * Selects mesh/shader Level of Detail (0 = full, 1 = medium, 2 = low)
 * based on camera distance and device quality profile.
 */
export function selectLodLevel(distance: number, qualityId: VisualQualityId): LodLevel {
  if (qualityId === 'low' || qualityId === 'reduced_motion') {
    return distance > 4 ? 2 : 1;
  }
  if (qualityId === 'balanced') {
    if (distance > 12) return 2;
    if (distance > 6) return 1;
    return 0;
  }
  if (distance > 18) return 2;
  if (distance > 10) return 1;
  return 0;
}

export function estimateTextureMemoryBytes(
  width: number,
  height: number,
  channels = 4,
  mipmapped = true
): number {
  const base = Math.max(0, width) * Math.max(0, height) * Math.max(1, channels);
  return Math.round(mipmapped ? base * 1.333 : base);
}

/**
 * Attaches WebGL context loss/restore listeners to a canvas and returns a cleanup function.
 */
export function attachWebGLContextRecovery(
  canvas: HTMLCanvasElement | null | undefined,
  onLost: () => void,
  onRestored: () => void
): () => void {
  if (!canvas || typeof canvas.addEventListener !== 'function') {
    return () => undefined;
  }
  const handleLost = (e: Event) => {
    e.preventDefault();
    onLost();
  };
  const handleRestored = () => {
    onRestored();
  };
  canvas.addEventListener('webglcontextlost', handleLost, false);
  canvas.addEventListener('webglcontextrestored', handleRestored, false);
  return () => {
    canvas.removeEventListener('webglcontextlost', handleLost, false);
    canvas.removeEventListener('webglcontextrestored', handleRestored, false);
  };
}
