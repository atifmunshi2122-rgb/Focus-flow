/**
 * FocusFlow 3D Visual Engine — Performance Controller & GPU Resource Cleanup
 *
 * Provides:
 * - Adaptive frame-time sampling (recommends stepping down quality on slow GPUs)
 * - `useSceneVisibility()` hook (pauses animation loops when tab is hidden or offscreen)
 * - Safe recursive Three.js geometry/material/texture disposal helper
 */

import { useEffect, useState, type RefObject } from 'react';
import type * as THREE from 'three';

export interface FrameBudgetSample {
  avgMs: number;
  shouldDownshift: boolean;
}

export class AdaptiveFrameMonitor {
  private readonly samples: number[] = [];
  private readonly maxSamples: number;
  private readonly downshiftThresholdMs: number;

  constructor(maxSamples = 45, downshiftThresholdMs = 30) {
    this.maxSamples = Math.max(10, maxSamples);
    this.downshiftThresholdMs = downshiftThresholdMs;
  }

  record(deltaSeconds: number): FrameBudgetSample {
    const ms = Math.min(250, Math.max(0, deltaSeconds * 1000));
    this.samples.push(ms);
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }
    const avgMs =
      this.samples.reduce((acc, v) => acc + v, 0) / Math.max(1, this.samples.length);
    return {
      avgMs,
      shouldDownshift: this.samples.length >= this.maxSamples && avgMs > this.downshiftThresholdMs,
    };
  }

  reset(): void {
    this.samples.length = 0;
  }
}

/**
 * Tracks whether a 3D scene container is visible (tab active + intersects viewport).
 */
export function useSceneVisibility(ref?: RefObject<HTMLElement | null>): boolean {
  const [pageVisible, setPageVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : !document.hidden
  );
  const [inViewport, setInViewport] = useState(true);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => setPageVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    if (!ref?.current || typeof IntersectionObserver === 'undefined') return;
    const el = ref.current;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        setInViewport(entry ? entry.isIntersecting : true);
      },
      { threshold: 0.01 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);

  return pageVisible && inViewport;
}

/**
 * Recursively disposes geometries, materials, and texture maps on a detached Three.js subtree.
 */
export function disposeThreeObject(root: THREE.Object3D | null | undefined): void {
  if (!root) return;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && typeof mesh.geometry.dispose === 'function') {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    const list = Array.isArray(mat) ? mat : mat ? [mat] : [];
    for (const m of list) {
      if (!m) continue;
      for (const value of Object.values(m)) {
        if (value && typeof value === 'object' && 'isTexture' in value && typeof (value as THREE.Texture).dispose === 'function') {
          (value as THREE.Texture).dispose();
        }
      }
      if (typeof m.dispose === 'function') {
        m.dispose();
      }
    }
  });
}
