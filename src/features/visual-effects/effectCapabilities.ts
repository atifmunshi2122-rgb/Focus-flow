/**
 * FocusFlow 3D Visual Engine — Runtime WebGL & GPU Capability Detection
 *
 * Inspects actual WebGL context capabilities, extensions, viewport size, DPR,
 * and reduced-motion preference rather than relying on user-agent sniffing.
 */

import {
  getQualityProfile,
  type VisualQualityId,
  type VisualQualityProfile,
  type VisualQualitySelection,
} from './qualityProfiles.ts';

export interface VisualCapabilities {
  webglAvailable: boolean;
  webgl2: boolean;
  floatTextures: boolean;
  maxTextureSize: number;
  viewportWidth: number;
  devicePixelRatio: number;
  prefersReducedMotion: boolean;
  hardwareConcurrency: number;
  isCompactViewport: boolean;
  ssrCapable: boolean;
  spectralOceanCapable: boolean;
  rendererHint: string;
}

export const FALLBACK_CAPABILITIES: VisualCapabilities = {
  webglAvailable: false,
  webgl2: false,
  floatTextures: false,
  maxTextureSize: 0,
  viewportWidth: 1024,
  devicePixelRatio: 1,
  prefersReducedMotion: false,
  hardwareConcurrency: 4,
  isCompactViewport: false,
  ssrCapable: false,
  spectralOceanCapable: false,
  rendererHint: 'none',
};

let cachedCapabilities: VisualCapabilities | null = null;

export function probeVisualCapabilities(forceRefresh = false): VisualCapabilities {
  if (cachedCapabilities && !forceRefresh) return cachedCapabilities;
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return FALLBACK_CAPABILITIES;
  }

  const viewportWidth = window.innerWidth || 1024;
  const devicePixelRatio = Math.min(3, window.devicePixelRatio || 1);
  const prefersReducedMotion = Boolean(
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
  const hardwareConcurrency =
    typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
      ? navigator.hardwareConcurrency
      : 4;
  const isCompactViewport = viewportWidth < 768;

  let webglAvailable = false;
  let webgl2 = false;
  let floatTextures = false;
  let maxTextureSize = 0;
  let rendererHint = 'unknown';

  try {
    const canvas = document.createElement('canvas');
    const gl2 = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
    const gl = gl2 || canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false });
    if (gl) {
      webglAvailable = true;
      webgl2 = Boolean(gl2);
      maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 2048;
      floatTextures = Boolean(
        webgl2
          ? gl.getExtension('EXT_color_buffer_float') || gl.getExtension('OES_texture_float_linear')
          : gl.getExtension('OES_texture_float')
      );
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        const raw = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
        if (typeof raw === 'string' && raw.trim()) {
          rendererHint = raw.trim().slice(0, 80);
        }
      }
      const loseCtx = gl.getExtension('WEBGL_lose_context');
      loseCtx?.loseContext?.();
    }
  } catch {
    webglAvailable = false;
  }

  const isSoftwareRenderer = /swiftshader|llvmpipe|software|basic render/i.test(rendererHint);
  const ssrCapable =
    webglAvailable && webgl2 && !isCompactViewport && !isSoftwareRenderer && maxTextureSize >= 4096;
  const spectralOceanCapable =
    webglAvailable && (webgl2 || floatTextures) && !isSoftwareRenderer && maxTextureSize >= 2048;

  cachedCapabilities = {
    webglAvailable,
    webgl2,
    floatTextures,
    maxTextureSize,
    viewportWidth,
    devicePixelRatio,
    prefersReducedMotion,
    hardwareConcurrency,
    isCompactViewport,
    ssrCapable,
    spectralOceanCapable,
    rendererHint,
  };
  return cachedCapabilities;
}

export function resolveVisualQualityProfile(
  caps: VisualCapabilities,
  selection: VisualQualitySelection = 'auto',
  reducedMotionOverride?: boolean
): VisualQualityProfile {
  const reduced = reducedMotionOverride ?? caps.prefersReducedMotion;
  if (!caps.webglAvailable) return getQualityProfile('low');
  if (reduced) return getQualityProfile('reduced_motion');

  if (selection !== 'auto') {
    const chosen = getQualityProfile(selection);
    if (selection === 'ultra' && !caps.ssrCapable) {
      return { ...chosen, ssrEnabled: false };
    }
    return chosen;
  }

  let autoId: VisualQualityId = 'high';
  if (caps.isCompactViewport) {
    autoId = caps.hardwareConcurrency >= 6 && caps.webgl2 ? 'balanced' : 'low';
  } else if (
    /swiftshader|llvmpipe|software/i.test(caps.rendererHint) ||
    caps.hardwareConcurrency <= 2
  ) {
    autoId = 'balanced';
  } else if (
    caps.webgl2 &&
    caps.maxTextureSize >= 8192 &&
    caps.hardwareConcurrency >= 8 &&
    caps.ssrCapable
  ) {
    // Keep auto capped at 'high' by default so heavy SSRPass stays opt-in Ultra unless user requests it
    autoId = 'high';
  }

  return getQualityProfile(autoId);
}

/** Testing helper: clears cached capabilities probe */
export function resetCapabilitiesCache(): void {
  cachedCapabilities = null;
}
