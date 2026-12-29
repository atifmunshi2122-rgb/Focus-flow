import {
  probeVisualCapabilities,
  resolveVisualQualityProfile,
  type VisualCapabilities,
} from '../../visual-effects/effectCapabilities.ts';
import {
  getQualityProfile,
  stepDownQualityProfile,
  type VisualQualityId,
  type VisualQualityProfile,
} from '../../visual-effects/qualityProfiles.ts';
import { AdaptiveFrameMonitor } from '../../visual-effects/performanceController.ts';

export {
  probeVisualCapabilities,
  resolveVisualQualityProfile,
  getQualityProfile,
  stepDownQualityProfile,
  AdaptiveFrameMonitor,
  type VisualCapabilities,
  type VisualQualityId,
  type VisualQualityProfile,
};

export interface RendererBackendDetection {
  webglSupported: boolean;
  webgl2Supported: boolean;
  webgpuSupported: boolean;
  activeBackend: 'webgl2' | 'webgl1' | 'none';
}

/**
 * Detects WebGL / WebGPU availability while keeping WebGL as the active
 * production renderer and isolating experimental WebGPU behind explicit opt-in.
 */
export function detectRendererBackend(): RendererBackendDetection {
  const caps = probeVisualCapabilities();
  const webgpuSupported =
    typeof navigator !== 'undefined' &&
    Boolean((navigator as Navigator & { gpu?: unknown }).gpu);
  return {
    webglSupported: caps.webglAvailable,
    webgl2Supported: caps.webgl2,
    webgpuSupported,
    activeBackend: caps.webgl2 ? 'webgl2' : caps.webglAvailable ? 'webgl1' : 'none',
  };
}
