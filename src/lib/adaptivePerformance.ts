import { useEffect, useState } from 'react';
import { useReducedMotion } from 'motion/react';

export type AdaptivePerformanceTier = 'high' | 'balanced' | 'lite';

export interface AdaptivePerformanceState {
  tier: AdaptivePerformanceTier;
  reduceMotion: boolean;
  isDesktopFinePointer: boolean;
  isMobile: boolean;
  isLowPowerDevice: boolean;
  isPageVisible: boolean;
  enableInteractive3D: boolean;
}

function detectLowPowerDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : 8;
  const mem =
    typeof (navigator as unknown as { deviceMemory?: number }).deviceMemory === 'number'
      ? (navigator as unknown as { deviceMemory: number }).deviceMemory
      : 8;
  const saveData =
    Boolean((navigator as unknown as { connection?: { saveData?: boolean } }).connection?.saveData);
  return cores <= 4 || mem <= 4 || saveData;
}

/**
 * Adaptive Performance Engine:
 * Evaluates reduced-motion preferences, viewport size, pointer precision,
 * hardware capabilities, data-saver mode, and document visibility.
 */
export function useAdaptivePerformance(): AdaptivePerformanceState {
  const osReducedMotion = useReducedMotion() ?? false;
  const [isLowPowerDevice] = useState(detectLowPowerDevice);
  const [isDesktopFinePointer, setIsDesktopFinePointer] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 1024px)').matches
      : false
  );
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [isPageVisible, setIsPageVisible] = useState(() =>
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia?.('(hover: hover) and (pointer: fine) and (min-width: 1024px)');
    const onMqChange = () => setIsDesktopFinePointer(Boolean(mq?.matches));
    const onResize = () => setIsMobile(window.innerWidth < 768);
    const onVisibility = () => setIsPageVisible(document.visibilityState === 'visible');

    mq?.addEventListener('change', onMqChange);
    window.addEventListener('resize', onResize, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      mq?.removeEventListener('change', onMqChange);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const enableInteractive3D =
    isDesktopFinePointer && !osReducedMotion && !isLowPowerDevice && isPageVisible;

  const tier: AdaptivePerformanceTier =
    osReducedMotion || isLowPowerDevice
      ? 'lite'
      : isDesktopFinePointer
        ? 'high'
        : 'balanced';

  return {
    tier,
    reduceMotion: osReducedMotion,
    isDesktopFinePointer,
    isMobile,
    isLowPowerDevice,
    isPageVisible,
    enableInteractive3D,
  };
}
