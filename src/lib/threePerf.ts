import { useEffect, useState, type RefObject } from 'react';

export interface Adaptive3DConfig {
  tier: 'low' | 'medium' | 'high';
  dpr: [number, number];
  shadows: boolean;
  antialias: boolean;
}

/**
 * Resolve adaptive WebGL rendering quality for desktop, tablet, and lower-end mobile devices
 * without removing any 3D features or animations.
 */
export function resolveAdaptive3DConfig(
  viewportWidth: number = typeof window !== 'undefined' ? window.innerWidth : 1440,
  hardwareConcurrency: number = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 8 : 8,
  deviceMemory?: number
): Adaptive3DConfig {
  const mem =
    deviceMemory ??
    (typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
      : undefined);

  const isConstrainedHardware = hardwareConcurrency <= 4 || (typeof mem === 'number' && mem <= 4);

  if (viewportWidth < 640 || isConstrainedHardware) {
    return {
      tier: 'low',
      dpr: [1, 1.15],
      shadows: false,
      antialias: false,
    };
  }

  if (viewportWidth < 1024) {
    return {
      tier: 'medium',
      dpr: [1, 1.35],
      shadows: true,
      antialias: true,
    };
  }

  return {
    tier: 'high',
    dpr: [1, 1.5],
    shadows: true,
    antialias: true,
  };
}

/**
 * Pause continuous R3F frame loops when the 3D container is offscreen or the browser tab is hidden.
 */
export function useCanvasVisibilityPause(containerRef: RefObject<HTMLElement | null>): boolean {
  const [inViewport, setInViewport] = useState(true);
  const [tabVisible, setTabVisible] = useState(
    () => typeof document === 'undefined' || document.visibilityState === 'visible'
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisChange = () => {
      setTabVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setInViewport(entry.isIntersecting);
        }
      },
      { threshold: 0.05 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [containerRef]);

  return inViewport && tabVisible;
}
