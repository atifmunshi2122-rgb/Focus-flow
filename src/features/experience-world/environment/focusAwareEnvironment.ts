import type { ExperienceFocusSummary } from '../adapters/experienceAdapters.ts';

export interface FocusEnvironmentAtmosphere {
  readonly label: 'static' | 'deep_focus' | 'calm_break' | 'quest_celebration' | 'ambient_idle';
  readonly tintHex: string;
  readonly lightMultiplier: number;
  readonly particleSpeedMultiplier: number;
}

/**
 * Pure presentation mapping from FocusFlow's authoritative Focus/Study state.
 * Never implements a second timer or modifies the active Focus session.
 */
export function resolveFocusEnvironmentAtmosphere(
  summary: ExperienceFocusSummary,
  options?: { staticThemeOnly?: boolean }
): FocusEnvironmentAtmosphere {
  if (options?.staticThemeOnly) {
    return Object.freeze({
      label: 'static',
      tintHex: '#94a3b8',
      lightMultiplier: 1.0,
      particleSpeedMultiplier: 1.0,
    });
  }
  if (summary.questCompletedRecently) {
    return Object.freeze({
      label: 'quest_celebration',
      tintHex: '#fbbf24',
      lightMultiplier: 1.22,
      particleSpeedMultiplier: 1.35,
    });
  }
  if (summary.timerActive && summary.mode === 'focus') {
    return Object.freeze({
      label: 'deep_focus',
      tintHex: '#38bdf8',
      lightMultiplier: 0.92,
      particleSpeedMultiplier: 0.7,
    });
  }
  if (summary.timerActive && summary.mode === 'break') {
    return Object.freeze({
      label: 'calm_break',
      tintHex: '#34d399',
      lightMultiplier: 1.08,
      particleSpeedMultiplier: 0.85,
    });
  }
  return Object.freeze({
    label: 'ambient_idle',
    tintHex: '#818cf8',
    lightMultiplier: 1.0,
    particleSpeedMultiplier: 1.0,
  });
}
