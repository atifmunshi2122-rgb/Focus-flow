import test from 'node:test';
import assert from 'node:assert/strict';
import { COMPLETE_THEME_COLLECTION } from '../src/theme/presetThemes.ts';
import {
  buildThemeCssVariables,
  isSafeCssBackdrop,
  isSafeCssColor,
  normalizeGlassOpacityPercent,
  sanitizeThemeConfig,
} from '../src/theme/themeEngine.ts';
import { generateGradientCss } from '../src/theme/gradientEngine.ts';
import { getContrastRatio, getRelativeLuminance, normalizeHex } from '../src/theme/colorUtils.ts';
import { DEFAULT_THEME_CONFIG } from '../src/theme/stylesRegistry.ts';

test('1. Full Preset Matrix: every preset in COMPLETE_THEME_COLLECTION resolves valid CSS variables in dark and light modes', () => {
  assert.ok(COMPLETE_THEME_COLLECTION.length >= 21);

  for (const preset of COMPLETE_THEME_COLLECTION) {
    const sanitized = sanitizeThemeConfig(preset.config);
    assert.equal(sanitized.styleId, preset.config.styleId);

    for (const mode of ['dark', 'light'] as const) {
      const vars = buildThemeCssVariables(sanitized, mode);
      assert.ok(vars['--ff-bg-canvas'], `${preset.id} (${mode}) missing --ff-bg-canvas`);
      assert.ok(vars['--ff-surface-card'], `${preset.id} (${mode}) missing --ff-surface-card`);
      assert.ok(vars['--ff-text-primary'], `${preset.id} (${mode}) missing --ff-text-primary`);
      assert.ok(vars['--ff-accent'], `${preset.id} (${mode}) missing --ff-accent`);
      assert.ok(vars['--ff-btn-primary-bg'], `${preset.id} (${mode}) missing --ff-btn-primary-bg`);
      assert.ok(vars['--ff-btn-primary-contrast'], `${preset.id} (${mode}) missing --ff-btn-primary-contrast`);

      // Mode luminance guard: light mode must never get a dark canvas and vice versa
      const canvasHex = normalizeHex(vars['--ff-bg-canvas']);
      if (canvasHex) {
        const lum = getRelativeLuminance(canvasHex);
        if (mode === 'light') {
          assert.ok(lum >= 0.4, `${preset.id} leaked dark canvas ${canvasHex} in light mode`);
        } else {
          assert.ok(lum < 0.45, `${preset.id} leaked light canvas ${canvasHex} in dark mode`);
        }
      }

      // Primary button text contrast >= 4.5:1
      const btnBg = normalizeHex(vars['--ff-btn-primary-bg']);
      const btnFg = normalizeHex(vars['--ff-btn-primary-contrast']);
      if (btnBg && btnFg) {
        assert.ok(
          getContrastRatio(btnBg, btnFg) >= 4.5,
          `${preset.id} (${mode}) primary button contrast < 4.5:1`
        );
      }
    }
  }
});

test('2. Sanitization rejects CSS injection, invalid colors, malformed gradients, and out-of-range numbers', () => {
  assert.equal(isSafeCssColor('#7F1D35'), true);
  assert.equal(isSafeCssColor('rgba(183, 161, 170, 0.14)'), true);
  assert.equal(isSafeCssColor('red; background: url(https://evil.test)'), false);
  assert.equal(isSafeCssColor('javascript:alert(1)'), false);
  assert.equal(isSafeCssBackdrop('linear-gradient(135deg, #09090D 0%, #17151C 100%)'), true);
  assert.equal(isSafeCssBackdrop('url(https://evil.test/x.png)'), false);

  const malformed = sanitizeThemeConfig({
    styleId: 'nonexistent_style' as never,
    colorMode: 'invalid' as never,
    accentColor: 'red; position: fixed' as never,
    secondaryAccentColor: 'expression(alert(1))' as never,
    fontPairing: 'invalid_font' as never,
    fontScale: 'huge' as never,
    cardRadius: 999,
    customGradient: 'url(https://evil.test)' as never,
    customPalette: {
      bgCanvas: 'javascript:alert(1)',
      bgBackdrop: 'url(https://evil.test)',
      textPrimary: '#F4EEF1',
    },
    threeDLighting: {
      glassBlur: 999,
      glowIntensity: -50,
      glowColor: 'red; color: blue',
    },
  });

  assert.equal(malformed.styleId, DEFAULT_THEME_CONFIG.styleId);
  assert.equal(malformed.colorMode, DEFAULT_THEME_CONFIG.colorMode);
  assert.equal(malformed.accentColor, null);
  assert.equal(malformed.secondaryAccentColor, null);
  assert.equal(malformed.fontPairing, 'auto');
  assert.equal(malformed.fontScale, 'default');
  assert.equal(malformed.cardRadius, 32);
  assert.equal(malformed.customGradient, null);
  assert.equal(malformed.customPalette?.bgCanvas, undefined);
  assert.equal(malformed.customPalette?.bgBackdrop, undefined);
  assert.equal(malformed.customPalette?.textPrimary, '#f4eef1');
  assert.equal(malformed.threeDLighting?.glassBlur, 40);
  assert.equal(malformed.threeDLighting?.glowIntensity, 0);
  assert.equal(malformed.threeDLighting?.glowColor, undefined);
});

test('3. Glass opacity normalization, animated gradient duration, and malformed stops safety', () => {
  // Canonical 0..100 and legacy 0..1 both normalize cleanly to 0..100%
  assert.equal(normalizeGlassOpacityPercent(85), 85);
  assert.equal(normalizeGlassOpacityPercent(0.85), 85);
  assert.equal(normalizeGlassOpacityPercent(72), 72);
  assert.equal(normalizeGlassOpacityPercent(undefined), 85);

  const vars85 = buildThemeCssVariables(
    sanitizeThemeConfig({
      ...DEFAULT_THEME_CONFIG,
      threeDLighting: { glassOpacity: 85 },
    }),
    'dark'
  );
  assert.equal(vars85['--ff-glass-opacity'], '0.85');

  const varsLegacy = buildThemeCssVariables(
    sanitizeThemeConfig({
      ...DEFAULT_THEME_CONFIG,
      threeDLighting: { glassOpacity: 0.72 },
    }),
    'dark'
  );
  assert.equal(varsLegacy['--ff-glass-opacity'], '0.72');

  // Animated gradient duration resolves & clamps speedSeconds
  const animVars = buildThemeCssVariables(
    sanitizeThemeConfig({
      ...DEFAULT_THEME_CONFIG,
      gradientConfig: {
        type: 'animated',
        angle: 135,
        animated: true,
        speedSeconds: 20,
        stops: [
          { color: '#0f172a', position: 0 },
          { color: '#6366f1', position: 100 },
        ],
      },
    }),
    'dark'
  );
  assert.equal(animVars['--ff-bg-anim-duration'], '20s');

  // Malformed stops never crash generateGradientCss
  const safeCss = generateGradientCss({
    type: 'linear',
    angle: 90,
    stops: null as never,
  });
  assert.match(safeCss, /^linear-gradient\(90deg,/);
});

