export interface AccessibilityPreferences {
  reducedMotionOverride: boolean;
  highContrastMode: boolean;
  touchFriendlyTargets: boolean;
  enhancedFocusRings: boolean;
}

const A11Y_STORAGE_KEY = 'ff_accessibility_prefs_v1';

export const DEFAULT_A11Y_PREFS: AccessibilityPreferences = {
  reducedMotionOverride: false,
  highContrastMode: false,
  touchFriendlyTargets: false,
  enhancedFocusRings: true,
};

export function loadAccessibilityPrefs(): AccessibilityPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_A11Y_PREFS };
  try {
    const raw = window.localStorage.getItem(A11Y_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_A11Y_PREFS };
    const parsed = JSON.parse(raw) as Partial<AccessibilityPreferences>;
    return {
      reducedMotionOverride: Boolean(parsed.reducedMotionOverride),
      highContrastMode: Boolean(parsed.highContrastMode),
      touchFriendlyTargets: Boolean(parsed.touchFriendlyTargets),
      enhancedFocusRings: parsed.enhancedFocusRings ?? true,
    };
  } catch {
    return { ...DEFAULT_A11Y_PREFS };
  }
}

export function applyAccessibilityPrefsToDom(prefs: AccessibilityPreferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.reducedMotion = prefs.reducedMotionOverride ? 'true' : 'false';
  root.dataset.highContrast = prefs.highContrastMode ? 'true' : 'false';
  root.dataset.touchFriendly = prefs.touchFriendlyTargets ? 'true' : 'false';
  root.dataset.enhancedFocus = prefs.enhancedFocusRings ? 'true' : 'false';
}

export function saveAccessibilityPrefs(prefs: AccessibilityPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
  applyAccessibilityPrefsToDom(prefs);
  window.dispatchEvent(new CustomEvent('ff:a11y-changed', { detail: prefs }));
}
