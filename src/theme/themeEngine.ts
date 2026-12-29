import {
  BackgroundMode,
  ColorModePreference,
  ThemeConfig,
} from '../types/theme.ts';
import {
  BACKGROUND_GRADIENT_PRESETS,
  DEFAULT_THEME_CONFIG,
  getFontPairing,
  getStyleDefinition,
} from './stylesRegistry.ts';
import {
  deepenColorForWhiteText,
  ensureReadableAccentOnSurface,
  getAccessibleContrastText,
  getContrastRatio,
  getRelativeLuminance,
  hexToRgba,
  mixColors,
  normalizeHex,
} from './colorUtils.ts';
import { getPaletteById } from './palettes100.ts';
import { generateGradientCss } from './gradientEngine.ts';
import { computeFusedTokens } from './styleFusionEngine.ts';

export const THEME_CACHE_KEY = 'ff_theme_cache_v1';

export function getSystemColorMode(): 'light' | 'dark' {
  if (typeof window === 'undefined' || !window.matchMedia) return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function resolveColorMode(pref: ColorModePreference): 'light' | 'dark' {
  if (pref === 'system') return getSystemColorMode();
  return pref;
}

const SAFE_CSS_FUNC_RE =
  /^(rgb|rgba|hsl|hsla)\(\s*[\d.\s,%+-]+\)$/i;
const UNSAFE_CSS_RE = /(;|{|}|url\s*\(|expression\s*\(|javascript:|<|>)/i;

export function isSafeCssColor(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 80 || UNSAFE_CSS_RE.test(trimmed)) return false;
  if (normalizeHex(trimmed)) return true;
  return SAFE_CSS_FUNC_RE.test(trimmed);
}

export function isSafeCssBackdrop(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 600 || UNSAFE_CSS_RE.test(trimmed)) return false;
  if (isSafeCssColor(trimmed)) return true;
  return /^(linear-gradient|radial-gradient|conic-gradient)\(/i.test(trimmed);
}

function sanitizeCustomPalette(
  raw: unknown
): ThemeConfig['customPalette'] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const out: Record<string, string> = {};
  const colorKeys = [
    'primary',
    'secondary',
    'accent',
    'bgCanvas',
    'surfaceCard',
    'surfaceElevated',
    'surfaceMuted',
    'surfaceInset',
    'borderColor',
    'borderGlow',
    'textPrimary',
    'textSecondary',
    'textMuted',
    'ambientLight',
    'shadowTint',
    'glassTint',
    'highlight',
    'success',
    'warning',
    'danger',
    'info',
  ];
  for (const key of colorKeys) {
    const val = obj[key];
    if (isSafeCssColor(val)) {
      out[key] = normalizeHex(val) || val.trim();
    }
  }
  if (isSafeCssBackdrop(obj.bgBackdrop)) {
    out.bgBackdrop = obj.bgBackdrop.trim();
  }
  return Object.keys(out).length > 0
    ? (out as ThemeConfig['customPalette'])
    : null;
}

export function normalizeGlassOpacityPercent(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 85;
  if (value > 0 && value <= 1) {
    return Math.max(0, Math.min(100, Math.round(value * 100)));
  }
  return Math.max(0, Math.min(100, Math.round(value)));
}

function sanitizeThreeDLighting(
  raw: unknown
): ThemeConfig['threeDLighting'] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const out: Record<string, string | number> = {};
  const clampNum = (v: unknown, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.max(min, Math.min(max, v))
      : undefined;

  for (const [k, min, max] of [
    ['ambientLightIntensity', 0, 100],
    ['shadowIntensity', 0, 100],
    ['glassBlur', 0, 40],
    ['glowIntensity', 0, 100],
    ['cardElevation', 0, 32],
    ['depthIntensity', 0, 100],
  ] as const) {
    const clamped = clampNum(obj[k], min, max);
    if (clamped !== undefined) out[k] = clamped;
  }
  if (typeof obj.glassOpacity === 'number' && Number.isFinite(obj.glassOpacity)) {
    out.glassOpacity = normalizeGlassOpacityPercent(obj.glassOpacity);
  }
  for (const ck of [
    'ambientLightColor',
    'shadowColor',
    'glassTint',
    'glowColor',
    'highlightColor',
  ] as const) {
    if (isSafeCssColor(obj[ck])) {
      out[ck] = normalizeHex(obj[ck] as string) || (obj[ck] as string).trim();
    }
  }
  return Object.keys(out).length > 0
    ? (out as ThemeConfig['threeDLighting'])
    : null;
}

const VALID_FONT_PAIRINGS = new Set([
  'auto',
  'jakarta',
  'inter',
  'outfit',
  'space',
  'editorial',
  'cyber',
  'classic',
  'system',
]);
const VALID_FONT_SCALES = new Set(['compact', 'default', 'large']);

export function sanitizeThemeConfig(partial?: Partial<ThemeConfig> | null): ThemeConfig {
  if (!partial || typeof partial !== 'object' || Array.isArray(partial)) {
    return { ...DEFAULT_THEME_CONFIG };
  }
  const styleIdInput =
    typeof partial.styleId === 'string' ? partial.styleId : DEFAULT_THEME_CONFIG.styleId;
  const styleDef = getStyleDefinition(styleIdInput);
  return {
    styleId: styleDef.id,
    colorMode:
      partial.colorMode && ['light', 'dark', 'system'].includes(partial.colorMode)
        ? partial.colorMode
        : DEFAULT_THEME_CONFIG.colorMode,
    accentColor: isSafeCssColor(partial.accentColor)
      ? normalizeHex(partial.accentColor) || partial.accentColor.trim()
      : null,
    secondaryAccentColor: isSafeCssColor(partial.secondaryAccentColor)
      ? normalizeHex(partial.secondaryAccentColor) || partial.secondaryAccentColor.trim()
      : null,
    fontPairing:
      typeof partial.fontPairing === 'string' && VALID_FONT_PAIRINGS.has(partial.fontPairing)
        ? partial.fontPairing
        : 'auto',
    fontScale:
      typeof partial.fontScale === 'string' && VALID_FONT_SCALES.has(partial.fontScale)
        ? partial.fontScale
        : 'default',
    cardRadius:
      typeof partial.cardRadius === 'number' && Number.isFinite(partial.cardRadius)
        ? Math.max(0, Math.min(32, partial.cardRadius))
        : null,
    shadowIntensity:
      partial.shadowIntensity &&
      ['auto', 'none', 'subtle', 'elevated', 'dramatic'].includes(partial.shadowIntensity)
        ? partial.shadowIntensity
        : 'auto',
    backgroundMode:
      partial.backgroundMode &&
      ['auto', 'solid', 'gradient', 'mesh', 'grid', 'aurora'].includes(partial.backgroundMode)
        ? partial.backgroundMode
        : 'auto',
    customGradient: isSafeCssBackdrop(partial.customGradient)
      ? partial.customGradient.trim()
      : null,
    animationIntensity:
      partial.animationIntensity &&
      ['none', 'subtle', 'standard', 'expressive'].includes(partial.animationIntensity)
        ? partial.animationIntensity
        : 'standard',
    density:
      partial.density && ['compact', 'comfortable', 'spacious'].includes(partial.density)
        ? partial.density
        : 'comfortable',
    activePaletteId:
      typeof partial.activePaletteId === 'string' && partial.activePaletteId.trim()
        ? partial.activePaletteId.trim().slice(0, 80)
        : null,
    customPalette: sanitizeCustomPalette(partial.customPalette),
    gradientConfig:
      partial.gradientConfig &&
      typeof partial.gradientConfig === 'object' &&
      !Array.isArray(partial.gradientConfig) &&
      Array.isArray(partial.gradientConfig.stops) &&
      partial.gradientConfig.stops.length >= 2 &&
      partial.gradientConfig.stops.every(
        (s) => s && isSafeCssColor(s.color) && typeof s.position === 'number' && Number.isFinite(s.position)
      )
        ? {
            name:
              typeof partial.gradientConfig.name === 'string'
                ? partial.gradientConfig.name.slice(0, 80)
                : undefined,
            type: ['linear', 'radial', 'conic', 'mesh', 'aurora', 'metallic', 'animated'].includes(
              partial.gradientConfig.type
            )
              ? partial.gradientConfig.type
              : 'linear',
            angle:
              typeof partial.gradientConfig.angle === 'number' &&
              Number.isFinite(partial.gradientConfig.angle)
                ? Math.max(0, Math.min(360, partial.gradientConfig.angle))
                : 135,
            stops: partial.gradientConfig.stops.slice(0, 5).map((s, idx) => ({
              id: typeof s.id === 'string' ? s.id.slice(0, 32) : String(idx + 1),
              color: normalizeHex(s.color) || s.color.trim(),
              position: Math.max(0, Math.min(100, s.position)),
            })),
            animated: Boolean(partial.gradientConfig.animated),
            speedSeconds:
              typeof partial.gradientConfig.speedSeconds === 'number' &&
              Number.isFinite(partial.gradientConfig.speedSeconds)
                ? Math.max(4, Math.min(60, partial.gradientConfig.speedSeconds))
                : 15,
          }
        : null,
    threeDLighting: sanitizeThreeDLighting(partial.threeDLighting),
    fusionConfig: partial.fusionConfig && typeof partial.fusionConfig === 'object'
      ? {
          primaryStyleId:
            typeof partial.fusionConfig.primaryStyleId === 'string'
              ? getStyleDefinition(partial.fusionConfig.primaryStyleId).id
              : 'claymorphism',
          secondaryStyleId:
            typeof partial.fusionConfig.secondaryStyleId === 'string'
              ? getStyleDefinition(partial.fusionConfig.secondaryStyleId).id
              : 'glassmorphism',
          blendRatio: Math.max(0, Math.min(100, Number(partial.fusionConfig.blendRatio) || 50)),
          translucency: Math.max(0, Math.min(100, Number(partial.fusionConfig.translucency) || 65)),
          inflation: Math.max(0, Math.min(100, Number(partial.fusionConfig.inflation) || 75)),
          blur: Math.max(0, Math.min(32, Number(partial.fusionConfig.blur) || 18)),
          borderSpecularity: Math.max(0, Math.min(100, Number(partial.fusionConfig.borderSpecularity) || 80)),
          shadowWeight: Math.max(0, Math.min(100, Number(partial.fusionConfig.shadowWeight) || 60)),
          springFactor: Math.max(0, Math.min(100, Number(partial.fusionConfig.springFactor) || 85)),
        }
      : null,
  };
}

function buildBackgroundCss(
  mode: Exclude<BackgroundMode, 'auto'>,
  baseCanvas: string,
  accent: string,
  secondary: string,
  resolvedMode: 'light' | 'dark',
  nativeBackdrop: string
): string {
  const isDark = resolvedMode === 'dark';
  switch (mode) {
    case 'solid':
      return baseCanvas;
    case 'gradient':
      return `linear-gradient(135deg, ${mixColors(accent, baseCanvas, isDark ? 0.16 : 0.10)} 0%, ${baseCanvas} 52%, ${mixColors(secondary, baseCanvas, isDark ? 0.14 : 0.10)} 100%)`;
    case 'mesh':
      return `radial-gradient(at 15% 18%, ${hexToRgba(accent, isDark ? 0.28 : 0.22)} 0px, transparent 48%), radial-gradient(at 85% 15%, ${hexToRgba(secondary, isDark ? 0.24 : 0.20)} 0px, transparent 46%), radial-gradient(at 55% 88%, ${hexToRgba(accent, isDark ? 0.18 : 0.14)} 0px, transparent 50%), ${baseCanvas}`;
    case 'grid': {
      const line = hexToRgba(isDark ? accent : '#0f172a', isDark ? 0.09 : 0.06);
      return `linear-gradient(to right, ${line} 1px, transparent 1px) 0 0 / 28px 28px, linear-gradient(to bottom, ${line} 1px, transparent 1px) 0 0 / 28px 28px, ${baseCanvas}`;
    }
    case 'aurora':
      return `radial-gradient(at 18% 12%, ${hexToRgba('#10b981', isDark ? 0.24 : 0.18)} 0px, transparent 50%), radial-gradient(at 82% 20%, ${hexToRgba(accent, isDark ? 0.28 : 0.20)} 0px, transparent 48%), radial-gradient(at 48% 85%, ${hexToRgba(secondary, isDark ? 0.24 : 0.18)} 0px, transparent 52%), ${baseCanvas}`;
    default:
      return nativeBackdrop;
  }
}

export function buildThemeCssVariables(
  config: ThemeConfig,
  resolvedMode: 'light' | 'dark'
): Record<string, string> {
  const styleDef = getStyleDefinition(config.styleId);
  const basePalette = resolvedMode === 'dark' ? styleDef.dark : styleDef.light;
  const isDark = resolvedMode === 'dark';

  // Check for active curated palette or custom palette overrides.
  // Guard against mode mismatch: if user toggles Dark/Light mode while a palette of the
  // opposite luminance is active, keep its accent/semantic colors but use basePalette's
  // mode-accurate canvas, surfaces, and text so the ENTIRE app (not just the sidebar) switches cleanly.
  const curatedPal = config.activePaletteId ? getPaletteById(config.activePaletteId) : null;
  const palTokens = config.customPalette || curatedPal?.tokens || null;
  const palCanvasHex = palTokens?.bgCanvas ? normalizeHex(palTokens.bgCanvas) : null;
  const palMatchesResolvedMode = (() => {
    if (!palTokens) return false;
    if (!palCanvasHex) return true;
    const lum = getRelativeLuminance(palCanvasHex);
    return isDark ? lum < 0.42 : lum >= 0.42;
  })();
  const surfacePal = palMatchesResolvedMode ? palTokens : null;

  // Check for dynamic style fusion configuration
  const fusedTokens = config.fusionConfig
    ? computeFusedTokens(config.fusionConfig, resolvedMode)
    : null;

  // Resolved palette
  const palette = {
    ...basePalette,
    bgCanvas: surfacePal?.bgCanvas || basePalette.bgCanvas,
    bgBackdrop: surfacePal?.bgBackdrop || basePalette.bgBackdrop,
    surfaceCard: surfacePal?.surfaceCard || fusedTokens?.surfaceCard || basePalette.surfaceCard,
    surfaceElevated:
      surfacePal?.surfaceElevated || fusedTokens?.surfaceElevated || basePalette.surfaceElevated,
    surfaceMuted: surfacePal?.surfaceMuted || basePalette.surfaceMuted,
    surfaceInset: surfacePal?.surfaceInset || basePalette.surfaceInset,
    borderColor: surfacePal?.borderColor || fusedTokens?.borderColor || basePalette.borderColor,
    borderStrong:
      surfacePal?.borderGlow || fusedTokens?.borderStrong || basePalette.borderStrong,
    textPrimary: surfacePal?.textPrimary || basePalette.textPrimary,
    textSecondary: surfacePal?.textSecondary || basePalette.textSecondary,
    textMuted: surfacePal?.textMuted || basePalette.textMuted,
    accentDefault: palTokens?.accent || basePalette.accentDefault,
    secondaryDefault: palTokens?.secondary || basePalette.secondaryDefault,
    success: palTokens?.success || basePalette.success,
    warning: palTokens?.warning || basePalette.warning,
    danger: palTokens?.danger || basePalette.danger,
    info: palTokens?.info || basePalette.info,
  };

  // Typography
  const fontPairingId =
    config.fontPairing === 'auto' ? styleDef.defaultFontPairing : config.fontPairing;
  const fontDef = getFontPairing(fontPairingId);
  const fontScaleVal =
    config.fontScale === 'compact' ? '0.93' : config.fontScale === 'large' ? '1.07' : '1';

  // Colors & Contrast
  const accent: string =
    normalizeHex(config.accentColor || '') ||
    (palTokens?.accent ? normalizeHex(palTokens.accent) : null) ||
    palette.accentDefault ||
    '#6366f1';
  const secondary: string =
    normalizeHex(config.secondaryAccentColor || '') ||
    (palTokens?.secondary ? normalizeHex(palTokens.secondary) : null) ||
    palette.secondaryDefault ||
    '#8b5cf6';
  const accentContrast = getAccessibleContrastText(accent);

  const surfaceSampleHex =
    normalizeHex(palette.surfaceCard) ||
    normalizeHex(palette.bgCanvas) ||
    (isDark ? '#111827' : '#ffffff');
  const accentText = ensureReadableAccentOnSurface(accent, surfaceSampleHex, 4.5);
  const accentHover = mixColors(accent, isDark ? '#ffffff' : '#000000', 0.85);
  const accentSoft = hexToRgba(accent, isDark ? 0.18 : 0.11);
  const accentBorder = hexToRgba(accent, isDark ? 0.44 : 0.30);

  // Primary action button contrast-safe tokens (preserves >=4.5:1 across solid, gradient & hover)
  const accentLum = getRelativeLuminance(accent);
  const btnPrimaryBg =
    accentLum > 0.175 && accentLum <= 0.32
      ? deepenColorForWhiteText(accent, 4.6)
      : accent;
  const btnPrimaryContrast = getAccessibleContrastText(btnPrimaryBg);
  const btnHoverTarget = btnPrimaryContrast === '#09090b' ? '#ffffff' : '#000000';
  const rawBtnHover = mixColors(btnPrimaryBg, btnHoverTarget, 0.86);
  const btnPrimaryHover =
    getContrastRatio(rawBtnHover, btnPrimaryContrast) >= 4.6
      ? rawBtnHover
      : btnPrimaryContrast === '#ffffff'
        ? deepenColorForWhiteText(rawBtnHover, 4.6)
        : ensureReadableAccentOnSurface(rawBtnHover, btnPrimaryContrast, 4.6);

  const btnPrimarySecondary =
    getContrastRatio(secondary, btnPrimaryContrast) >= 4.5
      ? secondary
      : btnPrimaryContrast === '#ffffff'
        ? deepenColorForWhiteText(secondary, 4.5)
        : ensureReadableAccentOnSurface(secondary, btnPrimaryContrast, 4.5);
  const rawBtnSecHover = mixColors(btnPrimarySecondary, btnHoverTarget, 0.86);
  const btnPrimarySecondaryHover =
    getContrastRatio(rawBtnSecHover, btnPrimaryContrast) >= 4.5
      ? rawBtnSecHover
      : btnPrimaryContrast === '#ffffff'
        ? deepenColorForWhiteText(rawBtnSecHover, 4.5)
        : ensureReadableAccentOnSurface(rawBtnSecHover, btnPrimaryContrast, 4.5);

  // Shape / Radius
  const effectiveRadius =
    config.cardRadius !== null && config.cardRadius !== undefined
      ? config.cardRadius
      : fusedTokens?.defaultRadius ?? styleDef.defaultRadius;

  const buttonRadius =
    config.cardRadius !== null
      ? effectiveRadius === 0
        ? '0px'
        : styleDef.buttonRadius === '9999px'
        ? '9999px'
        : `${Math.max(4, Math.round(effectiveRadius * 0.65))}px`
      : styleDef.buttonRadius;

  const inputRadius =
    effectiveRadius === 0 ? '0px' : `${Math.max(4, Math.round(effectiveRadius * 0.6))}px`;

  const badgeRadius =
    effectiveRadius === 0
      ? '0px'
      : styleDef.badgeRadius === '9999px'
      ? '9999px'
      : `${Math.max(3, Math.round(effectiveRadius * 0.45))}px`;

  // Shadows
  let shadowCard = fusedTokens?.shadowCard || palette.shadowCard;
  let shadowElevated = fusedTokens?.shadowElevated || palette.shadowElevated;
  let shadowButton = palette.shadowButton;

  if (config.shadowIntensity !== 'auto') {
    if (config.shadowIntensity === 'none') {
      shadowCard = 'none';
      shadowElevated = isDark ? '0 0 0 1px rgba(255,255,255,0.16)' : '0 0 0 1px rgba(0,0,0,0.1)';
      shadowButton = 'none';
    } else if (config.shadowIntensity === 'subtle') {
      shadowCard = isDark
        ? '0 2px 8px rgba(0, 0, 0, 0.36)'
        : '0 1px 4px rgba(15, 23, 42, 0.08)';
      shadowElevated = isDark
        ? '0 8px 20px rgba(0, 0, 0, 0.48)'
        : '0 6px 16px rgba(15, 23, 42, 0.10)';
      shadowButton = isDark ? '0 2px 6px rgba(0,0,0,0.3)' : '0 1px 3px rgba(0,0,0,0.10)';
    } else if (config.shadowIntensity === 'elevated') {
      shadowCard = isDark
        ? `0 12px 30px -6px rgba(0, 0, 0, 0.62), 0 0 0 1px ${hexToRgba(accent, 0.14)}`
        : `0 10px 28px -6px rgba(15, 23, 42, 0.14), 0 4px 10px rgba(15, 23, 42, 0.06)`;
      shadowElevated = isDark
        ? '0 20px 44px -8px rgba(0, 0, 0, 0.72)'
        : '0 16px 38px -6px rgba(15, 23, 42, 0.18)';
      shadowButton = `0 6px 18px -4px ${hexToRgba(accent, 0.42)}`;
    } else if (config.shadowIntensity === 'dramatic') {
      shadowCard =
        styleDef.id === 'brutalism'
          ? `8px 8px 0px ${palette.borderStrong}`
          : styleDef.id === 'neumorphism'
          ? `11px 11px 24px ${palette.neuDark}, -11px -11px 24px ${palette.neuLight}`
          : isDark
          ? `0 22px 52px -10px rgba(0, 0, 0, 0.85), 0 0 28px -8px ${hexToRgba(accent, 0.30)}`
          : `0 20px 46px -10px rgba(15, 23, 42, 0.22), 0 6px 16px ${hexToRgba(accent, 0.14)}`;
      shadowElevated = isDark
        ? '0 28px 64px -10px rgba(0, 0, 0, 0.90)'
        : '0 26px 56px -10px rgba(15, 23, 42, 0.28)';
      shadowButton = `0 10px 26px -4px ${hexToRgba(accent, 0.55)}`;
    }
  }

  // Backdrop / Custom gradient
  let bgBackdrop = palette.bgBackdrop;
  if (config.gradientConfig) {
    bgBackdrop = generateGradientCss(config.gradientConfig);
  } else if (config.customGradient && config.customGradient !== 'auto') {
    const preset = BACKGROUND_GRADIENT_PRESETS.find((g) => g.id === config.customGradient);
    if (preset) {
      bgBackdrop = isDark ? preset.darkCss : preset.lightCss;
    } else {
      bgBackdrop = config.customGradient;
    }
  } else if (config.backgroundMode !== 'auto') {
    bgBackdrop = buildBackgroundCss(
      config.backgroundMode,
      palette.bgCanvas,
      accent,
      secondary,
      resolvedMode,
      palette.bgBackdrop
    );
  }

  // 3D Lighting & Depth tokens
  const threeD = config.threeDLighting || {};
  const ambientLight =
    threeD.ambientLightColor ||
    palTokens?.ambientLight ||
    hexToRgba(accent, isDark ? 0.28 : 0.20);
  const shadowTint =
    threeD.shadowColor ||
    palTokens?.shadowTint ||
    hexToRgba(isDark ? '#000000' : '#0f172a', isDark ? 0.70 : 0.16);
  const glassTint =
    threeD.glassTint || palTokens?.glassTint || hexToRgba(palette.surfaceCard, 0.75);
  const glowColor =
    threeD.glowColor || palTokens?.borderGlow || hexToRgba(accent, 0.50);
  const highlightColor =
    threeD.highlightColor ||
    palTokens?.highlight ||
    hexToRgba('#ffffff', isDark ? 0.18 : 0.35);
  const cardElevation =
    threeD.cardElevation !== undefined ? `${threeD.cardElevation}px` : '12px';
  const depthIntensity =
    threeD.depthIntensity !== undefined ? `${threeD.depthIntensity}%` : '100%';
  const glassBlur =
    threeD.glassBlur !== undefined
      ? `${threeD.glassBlur}px`
      : fusedTokens?.backdropBlur || styleDef.backdropBlur;
  const glassOpacity = (
    normalizeGlassOpacityPercent(threeD.glassOpacity) / 100
  ).toFixed(2);
  const bgAnimDuration = `${
    config.gradientConfig?.speedSeconds &&
    Number.isFinite(config.gradientConfig.speedSeconds)
      ? Math.max(4, Math.min(60, config.gradientConfig.speedSeconds))
      : 15
  }s`;

  // Density
  const densityMap = {
    compact: {
      cardPad: '0.9rem',
      sectionGap: '1.15rem',
      gridGap: '0.75rem',
      rowPad: '0.625rem 0.9rem',
    },
    comfortable: {
      cardPad: '1.25rem',
      sectionGap: '1.75rem',
      gridGap: '1rem',
      rowPad: '0.875rem 1.15rem',
    },
    spacious: {
      cardPad: '1.65rem',
      sectionGap: '2.35rem',
      gridGap: '1.4rem',
      rowPad: '1.15rem 1.4rem',
    },
  }[config.density];

  // Animation duration
  const animMap = {
    none: { fast: '0ms', normal: '0ms', ease: 'linear' },
    subtle: { fast: '120ms', normal: '180ms', ease: 'ease-out' },
    standard: {
      fast: styleDef.id === 'brutalism' ? '50ms' : '160ms',
      normal: styleDef.id === 'brutalism' ? '80ms' : '260ms',
      ease:
        styleDef.id === 'claymorphism'
          ? 'cubic-bezier(0.34, 1.56, 0.64, 1)'
          : 'cubic-bezier(0.22, 1, 0.36, 1)',
    },
    expressive: {
      fast: styleDef.id === 'brutalism' ? '70ms' : '200ms',
      normal: styleDef.id === 'brutalism' ? '120ms' : '380ms',
      ease: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
    },
  }[config.animationIntensity];

  // Hero surface adapts subtly if user sets custom accent on accent-driven styles
  const heroSurface =
    config.accentColor &&
    !['oled', 'editorial', 'minimalism'].includes(styleDef.id)
      ? styleDef.id === 'brutalism' || styleDef.id === 'flat'
        ? accent
        : `linear-gradient(135deg, ${accent} 0%, ${secondary} 100%)`
      : palette.surfaceHero;

  const heroText =
    config.accentColor &&
    (styleDef.id === 'brutalism' || styleDef.id === 'flat')
      ? accentContrast
      : palette.heroText;

  return {
    '--ff-bg-canvas': palette.bgCanvas,
    '--ff-bg-backdrop': bgBackdrop,
    '--ff-surface-card': palette.surfaceCard,
    '--ff-surface-elevated': palette.surfaceElevated,
    '--ff-surface-muted': palette.surfaceMuted,
    '--ff-surface-subtle': mixColors(palette.surfaceCard, palette.bgCanvas, isDark ? 0.35 : 0.25),
    '--ff-surface-inset': palette.surfaceInset,
    '--ff-surface-hover': palette.surfaceHover,
    '--ff-surface-sidebar': palette.surfaceSidebar,
    '--ff-surface-header': palette.surfaceHeader,
    '--ff-surface-hero': heroSurface,
    '--ff-hero-text': heroText,
    '--ff-hero-muted':
      config.accentColor && (styleDef.id === 'brutalism' || styleDef.id === 'flat')
        ? hexToRgba(heroText, 0.82)
        : palette.heroMuted,
    '--ff-text-primary': palette.textPrimary,
    '--ff-text-secondary': palette.textSecondary,
    '--ff-text-muted': palette.textMuted,
    '--ff-border-color': palette.borderColor,
    '--ff-border-strong': palette.borderStrong,
    '--ff-border-highlight': palette.borderHighlight,
    '--ff-border-width': fusedTokens?.borderWidth || styleDef.borderWidth,
    '--ff-backdrop-blur': glassBlur,
    '--ff-shadow-card': shadowCard,
    '--ff-shadow-elevated': shadowElevated,
    '--ff-shadow-button': shadowButton,
    '--ff-shadow-inset': palette.shadowInset || 'none',
    '--ff-neu-light': palette.neuLight,
    '--ff-neu-dark': palette.neuDark,
    '--ff-ambient-light': ambientLight,
    '--ff-shadow-tint': shadowTint,
    '--ff-glass-tint': glassTint,
    '--ff-glow-color': glowColor,
    '--ff-highlight-color': highlightColor,
    '--ff-card-elevation': cardElevation,
    '--ff-depth-intensity': depthIntensity,
    '--ff-glass-blur': glassBlur,
    '--ff-glass-opacity': glassOpacity,
    '--ff-card-bg': palette.surfaceCard,
    '--ff-border': palette.borderColor,
    '--ff-border-hover': palette.borderStrong,
    '--ff-muted': palette.surfaceMuted,
    '--ff-bg-primary': palette.bgCanvas,
    '--ff-bg-secondary': palette.surfaceCard,
    '--ff-accent': accent,
    '--ff-accent-secondary': secondary,
    '--ff-accent-hover': accentHover,
    '--ff-accent-soft': accentSoft,
    '--ff-accent-border': accentBorder,
    '--ff-accent-contrast': accentContrast,
    '--ff-accent-text': accentText,
    '--ff-btn-primary-bg': btnPrimaryBg,
    '--ff-btn-primary-hover': btnPrimaryHover,
    '--ff-btn-primary-secondary': btnPrimarySecondary,
    '--ff-btn-primary-secondary-hover': btnPrimarySecondaryHover,
    '--ff-btn-primary-contrast': btnPrimaryContrast,
    '--ff-success': palette.success,
    '--ff-success-soft': hexToRgba(palette.success, isDark ? 0.18 : 0.12),
    '--ff-warning': palette.warning,
    '--ff-warning-soft': hexToRgba(palette.warning, isDark ? 0.18 : 0.13),
    '--ff-danger': palette.danger,
    '--ff-danger-soft': hexToRgba(palette.danger, isDark ? 0.18 : 0.12),
    '--ff-info': palette.info,
    '--ff-info-soft': hexToRgba(palette.info, isDark ? 0.18 : 0.12),
    '--ff-font-display': fontDef.displayFont,
    '--ff-font-sans': fontDef.bodyFont,
    '--ff-font-mono': fontDef.monoFont,
    '--ff-font-scale': fontScaleVal,
    '--ff-heading-weight': styleDef.headingWeight,
    '--ff-heading-tracking': styleDef.headingTracking || '-0.015em',
    '--ff-radius-card': `${effectiveRadius}px`,
    '--ff-radius-button': buttonRadius,
    '--ff-radius-input': inputRadius,
    '--ff-radius-badge': badgeRadius,
    '--ff-card-pad': densityMap.cardPad,
    '--ff-section-gap': densityMap.sectionGap,
    '--ff-grid-gap': densityMap.gridGap,
    '--ff-row-pad': densityMap.rowPad,
    '--ff-duration-fast': animMap.fast,
    '--ff-duration-normal': animMap.normal,
    '--ff-ease': animMap.ease,
    '--ff-bg-anim-duration': bgAnimDuration,
  };
}

export function applyThemeToDocument(
  config: ThemeConfig,
  resolvedMode: 'light' | 'dark',
  persistCache = true,
  ownerUid: string | null = null
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  // 1. Update data attributes for style-specific structural CSS rules
  root.setAttribute('data-design-style', config.styleId);
  root.setAttribute('data-theme-mode', resolvedMode);
  root.setAttribute('data-density', config.density);
  root.setAttribute('data-animation', config.animationIntensity);
  const isAnimatedGradient = Boolean(
    config.gradientConfig &&
      (config.gradientConfig.type === 'animated' || config.gradientConfig.animated)
  );
  root.setAttribute('data-animated-gradient', isAnimatedGradient ? 'true' : 'false');

  // 2. Sync <meta name="color-scheme"> and .dark class (Tailwind v4 + UA controls)
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute(
      'content',
      config.colorMode === 'system' ? 'light dark' : config.colorMode
    );
  }
  if (resolvedMode === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  // 3. Apply computed CSS custom properties to :root
  const vars = buildThemeCssVariables(config, resolvedMode);
  for (const [key, value] of Object.entries(vars)) {
    root.style.setProperty(key, value);
  }

  // 4. Persist lightweight anti-FOUC cache in localStorage
  if (persistCache) {
    try {
      localStorage.setItem(
        THEME_CACHE_KEY,
        JSON.stringify({
          uid: ownerUid,
          config,
          colorSchemeMeta: config.colorMode === 'system' ? 'light dark' : config.colorMode,
          resolvedMode,
        })
      );
      localStorage.setItem(
        'color-scheme',
        config.colorMode === 'system' ? 'light dark' : config.colorMode
      );
    } catch {
      // ignore storage restrictions
    }
  }
}
