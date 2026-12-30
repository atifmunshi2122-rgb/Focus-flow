import React from 'react';
import { RotateCcw, Sparkles, Volume2 } from 'lucide-react';
import {
  DEFAULT_HEALTH_ANIMATION_PREFERENCES,
  normalizeAnimationIntensity,
  type HealthAnimationPreferences,
} from '../../../lib/fitness/healthSystemEngine.ts';
import {
  DEFAULT_SYSTEM_SOUND_SETTINGS,
  normalizeSoundVolume,
  type SystemSoundSettings,
} from '../../../lib/fitness/systemSoundEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../../ui/ThemePrimitives.tsx';

interface SystemPreferencesPanelProps {
  soundSettings: SystemSoundSettings;
  animationPrefs: HealthAnimationPreferences;
  osReducedMotion: boolean;
  onChangeSound: (updates: Partial<SystemSoundSettings>) => void;
  onTestSound: () => void;
  onResetSound: () => void;
  onChangeAnimation: (updates: Partial<HealthAnimationPreferences>) => void;
  onPreviewAnimation: () => void;
  onResetAnimation: () => void;
}

export const SystemPreferencesPanel: React.FC<SystemPreferencesPanelProps> = ({
  soundSettings,
  animationPrefs,
  osReducedMotion,
  onChangeSound,
  onTestSound,
  onResetSound,
  onChangeAnimation,
  onPreviewAnimation,
  onResetAnimation,
}) => {
  const masterOff = !soundSettings.enabled;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
      {/* SYSTEM SOUND EFFECTS */}
      <ThemeCard className="p-4 space-y-3 border-[var(--ff-border-color)]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-[var(--ff-accent-text)]" />
            <h5 className="text-xs font-extrabold uppercase tracking-wider text-[var(--ff-text-primary)]">
              System Sound Effects
            </h5>
          </div>
          <ThemeBadge tone={soundSettings.enabled ? 'success' : 'neutral'}>
            {soundSettings.enabled ? 'ON' : 'OFF'}
          </ThemeBadge>
        </div>

        <div className="space-y-2">
          <label className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--ff-surface-muted)]/40 cursor-pointer">
            <span className="font-semibold text-[var(--ff-text-primary)]">Master Sound</span>
            <input
              type="checkbox"
              checked={soundSettings.enabled}
              onChange={(e) => onChangeSound({ enabled: e.target.checked })}
              className="accent-[var(--ff-accent)]"
            />
          </label>

          <label
            className={`flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--ff-surface-muted)]/25 ${
              masterOff ? 'opacity-50' : 'cursor-pointer'
            }`}
          >
            <span>UI Interaction Sounds (clicks &amp; toggles)</span>
            <input
              type="checkbox"
              checked={soundSettings.uiSounds}
              disabled={masterOff}
              onChange={(e) => onChangeSound({ uiSounds: e.target.checked })}
              className="accent-[var(--ff-accent)]"
            />
          </label>

          <label
            className={`flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--ff-surface-muted)]/25 ${
              masterOff ? 'opacity-50' : 'cursor-pointer'
            }`}
          >
            <span>System Event Sounds (Quests, XP, Boss, Rank)</span>
            <input
              type="checkbox"
              checked={soundSettings.eventSounds}
              disabled={masterOff}
              onChange={(e) => onChangeSound({ eventSounds: e.target.checked })}
              className="accent-[var(--ff-accent)]"
            />
          </label>

          <label
            className={`flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--ff-surface-muted)]/25 ${
              masterOff ? 'opacity-50' : 'cursor-pointer'
            }`}
          >
            <span>Timer Ticking (off by default)</span>
            <input
              type="checkbox"
              checked={soundSettings.timerTicking}
              disabled={masterOff}
              onChange={(e) => onChangeSound({ timerTicking: e.target.checked })}
              className="accent-[var(--ff-accent)]"
            />
          </label>

          <label
            className={`flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--ff-surface-muted)]/25 ${
              masterOff ? 'opacity-50' : 'cursor-pointer'
            }`}
          >
            <span>Final Countdown Beeps (last 5s)</span>
            <input
              type="checkbox"
              checked={soundSettings.countdownBeeps}
              disabled={masterOff}
              onChange={(e) => onChangeSound({ countdownBeeps: e.target.checked })}
              className="accent-[var(--ff-accent)]"
            />
          </label>

          <div className={`p-2 rounded-lg bg-[var(--ff-surface-muted)]/25 space-y-1 ${masterOff ? 'opacity-50' : ''}`}>
            <div className="flex justify-between">
              <span>Sound Volume</span>
              <span className="font-mono">{soundSettings.volume}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={soundSettings.volume}
              disabled={masterOff}
              aria-label="System sound volume"
              onChange={(e) => onChangeSound({ volume: normalizeSoundVolume(e.target.value) })}
              className="w-full accent-[var(--ff-accent)]"
            />
          </div>
          {masterOff && (
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Sub-options are disabled while Master Sound is OFF.
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <ThemeButton variant="primary" size="sm" disabled={masterOff} onClick={onTestSound}>
            Test System Sound
          </ThemeButton>
          <ThemeButton variant="secondary" size="sm" onClick={onResetSound}>
            <RotateCcw className="w-3 h-3" />
            <span>Reset Sound Settings</span>
          </ThemeButton>
        </div>
      </ThemeCard>

      {/* SYSTEM ANIMATION SETTINGS */}
      <ThemeCard className="p-4 space-y-3 border-[var(--ff-border-color)]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--ff-accent-text)]" />
            <h5 className="text-xs font-extrabold uppercase tracking-wider text-[var(--ff-text-primary)]">
              System Animation Settings
            </h5>
          </div>
          {osReducedMotion && <ThemeBadge tone="warning">OS Reduced Motion</ThemeBadge>}
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {(['full', 'reduced', 'off'] as const).map((mode) => (
              <ThemeButton
                key={mode}
                variant={animationPrefs.mode === mode ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => onChangeAnimation({ mode })}
              >
                {mode === 'full' ? 'Full Motion' : mode === 'reduced' ? 'Reduced Motion' : 'Animations Off'}
              </ThemeButton>
            ))}
          </div>

          <label className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--ff-surface-muted)]/25 cursor-pointer">
            <span>Cinematic Video Playback</span>
            <input
              type="checkbox"
              checked={animationPrefs.cinematicVideos}
              disabled={animationPrefs.mode === 'off'}
              onChange={(e) => onChangeAnimation({ cinematicVideos: e.target.checked })}
              className="accent-[var(--ff-accent)]"
            />
          </label>

          <label className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--ff-surface-muted)]/25 cursor-pointer">
            <span>Ambient Background Effects</span>
            <input
              type="checkbox"
              checked={animationPrefs.ambientEffects}
              disabled={animationPrefs.mode === 'off'}
              onChange={(e) => onChangeAnimation({ ambientEffects: e.target.checked })}
              className="accent-[var(--ff-accent)]"
            />
          </label>

          <label className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--ff-surface-muted)]/25 cursor-pointer">
            <span>UI Micro-Interactions</span>
            <input
              type="checkbox"
              checked={animationPrefs.microInteractions}
              disabled={animationPrefs.mode === 'off'}
              onChange={(e) => onChangeAnimation({ microInteractions: e.target.checked })}
              className="accent-[var(--ff-accent)]"
            />
          </label>

          <label className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--ff-surface-muted)]/25 cursor-pointer">
            <span>Holographic Effects</span>
            <input
              type="checkbox"
              checked={animationPrefs.holographicEffects !== false}
              disabled={animationPrefs.mode === 'off'}
              onChange={(e) => onChangeAnimation({ holographicEffects: e.target.checked })}
              className="accent-[var(--ff-accent)]"
            />
          </label>

          <label className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--ff-surface-muted)]/25 cursor-pointer">
            <span>System Popup Animations</span>
            <input
              type="checkbox"
              checked={animationPrefs.popupAnimations !== false}
              disabled={animationPrefs.mode === 'off'}
              onChange={(e) => onChangeAnimation({ popupAnimations: e.target.checked })}
              className="accent-[var(--ff-accent)]"
            />
          </label>

          <div
            className={`p-2 rounded-lg bg-[var(--ff-surface-muted)]/25 space-y-1 ${
              animationPrefs.mode === 'off' ? 'opacity-50' : ''
            }`}
          >
            <div className="flex justify-between">
              <span>Animation Intensity</span>
              <span className="font-mono">{normalizeAnimationIntensity(animationPrefs.intensityPct)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={normalizeAnimationIntensity(animationPrefs.intensityPct)}
              disabled={animationPrefs.mode === 'off'}
              aria-label="System animation intensity"
              onChange={(e) =>
                onChangeAnimation({ intensityPct: normalizeAnimationIntensity(e.target.value) })
              }
              className="w-full accent-[var(--ff-accent)]"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <ThemeButton
            variant="primary"
            size="sm"
            disabled={animationPrefs.mode === 'off'}
            onClick={onPreviewAnimation}
          >
            Preview Animation
          </ThemeButton>
          <ThemeButton variant="secondary" size="sm" onClick={onResetAnimation}>
            <RotateCcw className="w-3 h-3" />
            <span>Reset Animation Settings</span>
          </ThemeButton>
        </div>
      </ThemeCard>
    </div>
  );
};

export { DEFAULT_HEALTH_ANIMATION_PREFERENCES, DEFAULT_SYSTEM_SOUND_SETTINGS };
