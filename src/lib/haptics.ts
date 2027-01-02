import { loadAccessibilityPrefs } from './accessibilityPreferences.ts';

/**
 * Lightweight Mobile Haptic Feedback Utility (Zero-Dependency)
 * Uses navigator.vibrate safely on Android/supported mobile browsers while
 * respecting both OS prefers-reduced-motion and user Accessibility preferences.
 */

export type HapticPattern = 'tap' | 'success' | 'warning' | 'celebrate';

const PATTERNS: Record<HapticPattern, number | number[]> = {
  tap: 10,
  success: [14, 40, 18],
  warning: [24, 30, 24],
  celebrate: [16, 35, 16, 35, 28],
};

export function triggerHaptic(kind: HapticPattern = 'tap'): void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  if (typeof navigator.vibrate !== 'function') return;
  try {
    const a11y = loadAccessibilityPrefs();
    if (!a11y.hapticsEnabled || a11y.reducedMotionOverride) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    navigator.vibrate(PATTERNS[kind]);
  } catch {
    // ignore unsupported browsers
  }
}

export const haptics = {
  tap: () => triggerHaptic('tap'),
  success: () => triggerHaptic('success'),
  warning: () => triggerHaptic('warning'),
  celebrate: () => triggerHaptic('celebrate'),
};
