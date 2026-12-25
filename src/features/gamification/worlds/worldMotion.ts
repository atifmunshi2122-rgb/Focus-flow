/**
 * Hunter System — Event-Driven World Motion Profiles
 * Uses transform & opacity only; respects prefers-reduced-motion;
 * deduplicates celebratory animations by event ID so refresh never replays them.
 */

import type { Transition } from 'motion/react';

export interface WorldMotionProfile {
  worldEnter: {
    initial: { opacity: number; y: number; scale: number };
    animate: { opacity: number; y: number; scale: number };
    transition: Transition;
  };
  tabPanel: {
    initial: { opacity: number; y: number };
    animate: { opacity: number; y: number };
    exit: { opacity: number; y: number };
    transition: Transition;
  };
  chronicleSlide: {
    initial: { opacity: number; x: number };
    animate: { opacity: number; x: number };
    exit: { opacity: number; x: number };
    transition: Transition;
  };
  confirmPulse: {
    initial: { opacity: number; scale: number; y: number };
    animate: { opacity: number; scale: number; y: number };
    exit: { opacity: number; scale: number; y: number };
    transition: Transition;
  };
}

export function getWorldMotionProfile(reducedMotion: boolean): WorldMotionProfile {
  if (reducedMotion) {
    const instant: Transition = { duration: 0.01 };
    return {
      worldEnter: {
        initial: { opacity: 1, y: 0, scale: 1 },
        animate: { opacity: 1, y: 0, scale: 1 },
        transition: instant,
      },
      tabPanel: {
        initial: { opacity: 1, y: 0 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 1, y: 0 },
        transition: instant,
      },
      chronicleSlide: {
        initial: { opacity: 1, x: 0 },
        animate: { opacity: 1, x: 0 },
        exit: { opacity: 1, x: 0 },
        transition: instant,
      },
      confirmPulse: {
        initial: { opacity: 1, scale: 1, y: 0 },
        animate: { opacity: 1, scale: 1, y: 0 },
        exit: { opacity: 0, scale: 1, y: 0 },
        transition: instant,
      },
    };
  }

  return {
    worldEnter: {
      initial: { opacity: 0, y: 10, scale: 0.992 },
      animate: { opacity: 1, y: 0, scale: 1 },
      transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] },
    },
    tabPanel: {
      initial: { opacity: 0, y: 8 },
      animate: { opacity: 1, y: 0 },
      exit: { opacity: 0, y: -6 },
      transition: { duration: 0.2, ease: [0.22, 1, 0.36, 1] },
    },
    chronicleSlide: {
      initial: { opacity: 0, x: 18 },
      animate: { opacity: 1, x: 0 },
      exit: { opacity: 0, x: -18 },
      transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
    },
    confirmPulse: {
      initial: { opacity: 0, scale: 0.92, y: 6 },
      animate: { opacity: 1, scale: 1, y: 0 },
      exit: { opacity: 0, scale: 0.96, y: -6 },
      transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] },
    },
  };
}

/**
 * Idempotent event animation guard so celebratory cues (rank-up, XP gain, summon)
 * never replay on page refresh or duplicate renders.
 */
export function shouldTriggerEventAnimation(
  lastAnimatedKey: string | null,
  nextEventKey: string | null | undefined
): boolean {
  if (!nextEventKey || !nextEventKey.trim()) return false;
  return lastAnimatedKey !== nextEventKey;
}
