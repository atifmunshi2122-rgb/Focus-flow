import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSystemSoundEngine,
  DEFAULT_SYSTEM_SOUND_SETTINGS,
  isSoundAllowedBySettings,
  normalizeSoundVolume,
  SYSTEM_SOUND_PRIORITY,
} from '../src/lib/fitness/systemSoundEngine.ts';
import {
  DEFAULT_HEALTH_ANIMATION_PREFERENCES,
  normalizeAnimationIntensity,
} from '../src/lib/fitness/healthSystemEngine.ts';

test('SystemSoundEngine: enforces default settings, sub-toggles, and Master Sound OFF silence', () => {
  assert.equal(DEFAULT_SYSTEM_SOUND_SETTINGS.enabled, true);
  assert.equal(DEFAULT_SYSTEM_SOUND_SETTINGS.timerTicking, false);
  assert.equal(DEFAULT_SYSTEM_SOUND_SETTINGS.countdownBeeps, true);
  assert.equal(DEFAULT_SYSTEM_SOUND_SETTINGS.volume, 65);

  // Timer ticking is off by default
  assert.equal(isSoundAllowedBySettings('timer-tick', DEFAULT_SYSTEM_SOUND_SETTINGS), false);
  assert.equal(isSoundAllowedBySettings('countdown-beep', DEFAULT_SYSTEM_SOUND_SETTINGS), true);

  // Master Sound OFF silences every event including countdown beeps and quest completion
  const muted = { ...DEFAULT_SYSTEM_SOUND_SETTINGS, enabled: false };
  assert.equal(isSoundAllowedBySettings('click', muted), false);
  assert.equal(isSoundAllowedBySettings('quest-completed', muted), false);
  assert.equal(isSoundAllowedBySettings('countdown-beep', muted), false);
  assert.equal(isSoundAllowedBySettings('boss-defeat', muted), false);

  // Volume 0 silences all events
  const zeroVol = { ...DEFAULT_SYSTEM_SOUND_SETTINGS, volume: 0 };
  assert.equal(isSoundAllowedBySettings('level-up', zeroVol), false);
});

test('SystemSoundEngine: priority ordering, volume clamping, and safe fallback without AudioContext', () => {
  assert.ok(SYSTEM_SOUND_PRIORITY.cinematic > SYSTEM_SOUND_PRIORITY.important);
  assert.ok(SYSTEM_SOUND_PRIORITY.important > SYSTEM_SOUND_PRIORITY.normal);
  assert.ok(SYSTEM_SOUND_PRIORITY.normal > SYSTEM_SOUND_PRIORITY.ui);

  const engine = createSystemSoundEngine({ volume: 150 });
  assert.equal(engine.getSettings().volume, 100);

  engine.updateSettings({ volume: -20, timerTicking: true });
  assert.equal(engine.getSettings().volume, 0);
  assert.equal(engine.getSettings().timerTicking, true);

  // Node environment has no window.AudioContext -> fails gracefully returning false without throwing
  assert.equal(engine.play('quest-completed', 'q1'), false);
  assert.equal(engine.preview(), false);
  engine.dispose();
});

test('normalizeSoundVolume and normalizeAnimationIntensity clamp invalid inputs safely', () => {
  assert.equal(normalizeSoundVolume(undefined), 65);
  assert.equal(normalizeSoundVolume('not-a-number'), 65);
  assert.equal(normalizeSoundVolume(-15), 0);
  assert.equal(normalizeSoundVolume(180), 100);
  assert.equal(normalizeSoundVolume(42.6), 43);

  assert.equal(DEFAULT_HEALTH_ANIMATION_PREFERENCES.holographicEffects, true);
  assert.equal(DEFAULT_HEALTH_ANIMATION_PREFERENCES.popupAnimations, true);
  assert.equal(DEFAULT_HEALTH_ANIMATION_PREFERENCES.intensityPct, 100);
  assert.equal(normalizeAnimationIntensity(undefined), 100);
  assert.equal(normalizeAnimationIntensity(-5), 0);
  assert.equal(normalizeAnimationIntensity(140), 100);
  assert.equal(normalizeAnimationIntensity(75), 75);
});
