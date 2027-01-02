export type ColorBlindMode = 'none' | 'protanopia' | 'deuteranopia' | 'tritanopia';
export type OneHandedMode = 'off' | 'left' | 'right';
export type ScreenReaderVerbosity = 'standard' | 'verbose';

export interface AccessibilityPreferences {
  reducedMotionOverride: boolean;
  highContrastMode: boolean;
  touchFriendlyTargets: boolean;
  enhancedFocusRings: boolean;
  fontScale: number; // 0.9 to 1.35
  lineHeightScale: number; // 1.0 to 1.5
  dyslexiaFont: boolean;
  colorBlindMode: ColorBlindMode;
  nonColorIndicators: boolean;
  oneHandedMode: OneHandedMode;
  hapticsEnabled: boolean;
  screenReaderVerbosity: ScreenReaderVerbosity;
}

const A11Y_STORAGE_KEY = 'ff_accessibility_prefs_v1';

export const DEFAULT_A11Y_PREFS: AccessibilityPreferences = {
  reducedMotionOverride: false,
  highContrastMode: false,
  touchFriendlyTargets: false,
  enhancedFocusRings: true,
  fontScale: 1,
  lineHeightScale: 1,
  dyslexiaFont: false,
  colorBlindMode: 'none',
  nonColorIndicators: false,
  oneHandedMode: 'off',
  hapticsEnabled: true,
  screenReaderVerbosity: 'standard',
};

function clamp(num: number, min: number, max: number, fallback: number): number {
  if (typeof num !== 'number' || !Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Number(num.toFixed(2))));
}

export function normalizeAccessibilityPrefs(
  raw: Partial<AccessibilityPreferences> | null | undefined
): AccessibilityPreferences {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_A11Y_PREFS };
  const validCb = new Set<ColorBlindMode>(['none', 'protanopia', 'deuteranopia', 'tritanopia']);
  const validOneHanded = new Set<OneHandedMode>(['off', 'left', 'right']);
  return {
    reducedMotionOverride: Boolean(raw.reducedMotionOverride),
    highContrastMode: Boolean(raw.highContrastMode),
    touchFriendlyTargets: Boolean(raw.touchFriendlyTargets),
    enhancedFocusRings: raw.enhancedFocusRings ?? true,
    fontScale: clamp(raw.fontScale ?? 1, 0.9, 1.35, 1),
    lineHeightScale: clamp(raw.lineHeightScale ?? 1, 1.0, 1.5, 1),
    dyslexiaFont: Boolean(raw.dyslexiaFont),
    colorBlindMode: raw.colorBlindMode && validCb.has(raw.colorBlindMode) ? raw.colorBlindMode : 'none',
    nonColorIndicators: Boolean(raw.nonColorIndicators),
    oneHandedMode: raw.oneHandedMode && validOneHanded.has(raw.oneHandedMode) ? raw.oneHandedMode : 'off',
    hapticsEnabled: raw.hapticsEnabled ?? true,
    screenReaderVerbosity: raw.screenReaderVerbosity === 'verbose' ? 'verbose' : 'standard',
  };
}

export function loadAccessibilityPrefs(): AccessibilityPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_A11Y_PREFS };
  try {
    const raw = window.localStorage.getItem(A11Y_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_A11Y_PREFS };
    return normalizeAccessibilityPrefs(JSON.parse(raw) as Partial<AccessibilityPreferences>);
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
  root.dataset.dyslexiaFont = prefs.dyslexiaFont ? 'true' : 'false';
  root.dataset.colorBlind = prefs.colorBlindMode;
  root.dataset.nonColorIndicators = prefs.nonColorIndicators ? 'true' : 'false';
  root.dataset.oneHanded = prefs.oneHandedMode;
  root.dataset.srVerbosity = prefs.screenReaderVerbosity;
  root.style.setProperty('--ff-a11y-font-scale', String(clamp(prefs.fontScale, 0.9, 1.35, 1)));
  root.style.setProperty('--ff-a11y-line-height-scale', String(clamp(prefs.lineHeightScale, 1.0, 1.5, 1)));
}

export function saveAccessibilityPrefs(prefs: AccessibilityPreferences): void {
  const normalized = normalizeAccessibilityPrefs(prefs);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage quota errors
  }
  applyAccessibilityPrefsToDom(normalized);
  window.dispatchEvent(new CustomEvent('ff:a11y-changed', { detail: normalized }));
}

/**
 * Centralized screen-reader live-region announcement utility.
 */
export function announceToScreenReader(message: string, politeness: 'polite' | 'assertive' = 'polite'): void {
  if (typeof document === 'undefined' || !message.trim()) return;
  let region = document.getElementById('ff-sr-announcer');
  if (!region) {
    region = document.createElement('div');
    region.id = 'ff-sr-announcer';
    region.className = 'sr-only';
    region.setAttribute('aria-atomic', 'true');
    document.body.appendChild(region);
  }
  region.setAttribute('aria-live', politeness);
  region.textContent = '';
  window.setTimeout(() => {
    if (region) region.textContent = message;
  }, 20);
}
