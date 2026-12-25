import { useEffect, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { loadAccessibilityPrefs } from '../../../lib/accessibilityPreferences.ts';

export interface PassportMotionState {
  reducedMotion: boolean;
  isTouchDevice: boolean;
  allow3DTilt: boolean;
  allowAmbientEffects: boolean;
}

/**
 * Standalone-safe motion preference hook (zero private provider dependency so it
 * works identically in both In-App Passport Forge and Public Identity Portal).
 */
export function usePassportMotion(): PassportMotionState {
  const osReduced = Boolean(useReducedMotion());
  const [userReduced, setUserReduced] = useState<boolean>(() => {
    try {
      return loadAccessibilityPrefs().reducedMotionOverride;
    } catch {
      return false;
    }
  });
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onA11yChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ reducedMotionOverride?: boolean }>).detail;
      if (detail && typeof detail.reducedMotionOverride === 'boolean') {
        setUserReduced(detail.reducedMotionOverride);
      } else {
        try {
          setUserReduced(loadAccessibilityPrefs().reducedMotionOverride);
        } catch {
          setUserReduced(false);
        }
      }
    };
    const updateDevice = () => {
      const coarse =
        typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
      setIsTouchDevice(coarse || window.innerWidth < 768);
    };
    window.addEventListener('ff:a11y-changed', onA11yChanged);
    window.addEventListener('resize', updateDevice);
    return () => {
      window.removeEventListener('ff:a11y-changed', onA11yChanged);
      window.removeEventListener('resize', updateDevice);
    };
  }, []);

  const reducedMotion = osReduced || userReduced;
  return {
    reducedMotion,
    isTouchDevice,
    allow3DTilt: !reducedMotion && !isTouchDevice,
    allowAmbientEffects: !reducedMotion,
  };
}

export const PASSPORT_EASE = [0.22, 1, 0.36, 1] as const;

export function getStaggerContainerVariants(reducedMotion: boolean, delayChildren = 0.08) {
  if (reducedMotion) {
    return {
      hidden: { opacity: 1 },
      visible: { opacity: 1 },
    };
  }
  return {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.065,
        delayChildren,
      },
    },
  };
}

export function getStaggerItemVariants(reducedMotion: boolean) {
  if (reducedMotion) {
    return {
      hidden: { opacity: 1, y: 0, scale: 1 },
      visible: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.01 } },
    };
  }
  return {
    hidden: { opacity: 0, y: 14, scale: 0.97 },
    visible: {
      opacity: 1,
      y: 0,
      scale: 1,
      transition: { duration: 0.38, ease: PASSPORT_EASE },
    },
  };
}
