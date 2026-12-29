import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPLETE_THEME_COLLECTION,
  getPresetThemeById,
} from '../src/theme/presetThemes.ts';
import {
  buildThemeCssVariables,
  sanitizeThemeConfig,
} from '../src/theme/themeEngine.ts';
import { getContrastRatio } from '../src/theme/colorUtils.ts';

test('1. Eclipse Sovereign preset is registered uniquely in Dark & Neon with valid ThemeConfig', () => {
  const matches = COMPLETE_THEME_COLLECTION.filter(
    (t) => t.id === 'eclipse_sovereign'
  );
  assert.equal(matches.length, 1);

  const eclipse = getPresetThemeById('eclipse_sovereign');
  assert.ok(eclipse);
  assert.equal(eclipse.name, 'Eclipse Sovereign');
  assert.equal(eclipse.category, 'Dark & Neon');
  assert.equal(eclipse.isDarkDefault, true);
  assert.equal(eclipse.config.colorMode, 'dark');
  assert.equal(eclipse.config.accentColor, '#7F1D35');
  assert.equal(eclipse.config.secondaryAccentColor, '#B7A1AA');

  const sanitized = sanitizeThemeConfig(eclipse.config);
  assert.equal(sanitized.styleId, eclipse.config.styleId);
  assert.equal(sanitized.accentColor, '#7f1d35');
  assert.equal(sanitized.cardRadius, 12);
});

test('2. Eclipse Sovereign resolves dark mode CSS variables with accessible contrast and restrained 3D lighting', () => {
  const eclipse = getPresetThemeById('eclipse_sovereign')!;
  const darkVars = buildThemeCssVariables(eclipse.config, 'dark');

  assert.equal(darkVars['--ff-bg-canvas'], '#09090D');
  assert.equal(darkVars['--ff-surface-card'], '#17151C');
  assert.equal(darkVars['--ff-surface-elevated'], '#211D26');
  assert.equal(darkVars['--ff-text-primary'], '#F4EEF1');
  assert.equal(darkVars['--ff-text-secondary'], '#C2B6BE');
  assert.equal(darkVars['--ff-text-muted'], '#90848D');
  assert.equal(darkVars['--ff-accent'], '#7f1d35');
  assert.equal(darkVars['--ff-success'], '#4EAD83');
  assert.equal(darkVars['--ff-warning'], '#D6A34A');
  assert.equal(darkVars['--ff-danger'], '#D45B6E');

  // Contrast checks (WCAG AA >= 4.5:1)
  assert.ok(getContrastRatio('#F4EEF1', '#09090D') >= 4.5);
  assert.ok(getContrastRatio('#F4EEF1', '#17151C') >= 4.5);
  assert.ok(getContrastRatio('#C2B6BE', '#17151C') >= 4.5);
  assert.ok(getContrastRatio('#90848D', '#17151C') >= 4.5);

  // Restrained 3D lighting (no heavy glass blur)
  assert.equal(eclipse.config.threeDLighting?.glassBlur, 0);
  assert.ok((eclipse.config.threeDLighting?.glowIntensity ?? 100) <= 30);
});

test('3. Eclipse Sovereign supports light mode fallback cleanly and preserves accent overrides', () => {
  const eclipse = getPresetThemeById('eclipse_sovereign')!;
  const lightVars = buildThemeCssVariables(
    { ...eclipse.config, colorMode: 'light' },
    'light'
  );

  // Mode mismatch guard switches canvas/text to light surfaces while keeping crimson accent
  assert.notEqual(lightVars['--ff-bg-canvas'], '#09090D');
  assert.equal(lightVars['--ff-accent'], '#7f1d35');

  const overridden = buildThemeCssVariables(
    { ...eclipse.config, accentColor: '#A83250' },
    'dark'
  );
  assert.equal(overridden['--ff-accent'], '#a83250');
});
