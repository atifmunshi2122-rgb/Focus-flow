import { EXPERIENCE_AUDIO_AMBIENCE } from '../flags/experienceFlags.ts';

export type AmbienceSoundscapeId = 'none' | 'soft_rain' | 'library_hum' | 'astral_pad';

export interface OptionalAmbienceState {
  readonly enabled: boolean;
  readonly activeSoundscape: AmbienceSoundscapeId;
  readonly volume: number;
  readonly blockedReason:
    | 'feature_flag_off'
    | 'muted'
    | 'reduced_motion'
    | 'user_gesture_required'
    | null;
}

/**
 * Evaluates whether optional 3D world ambience may start.
 * Strictly respects `EXPERIENCE_AUDIO_AMBIENCE`, mute, reduced-motion,
 * and browser user-gesture requirements. Never competes with System Voice.
 */
export function evaluateOptionalAmbienceGate(params: {
  flagEnabled?: boolean;
  soundMuted: boolean;
  reducedMotion: boolean;
  userGestureActivated: boolean;
  requestedSoundscape: AmbienceSoundscapeId;
  volume?: number;
}): OptionalAmbienceState {
  const enabled = params.flagEnabled ?? EXPERIENCE_AUDIO_AMBIENCE;
  if (!enabled) {
    return {
      enabled: false,
      activeSoundscape: 'none',
      volume: 0,
      blockedReason: 'feature_flag_off',
    };
  }
  if (params.soundMuted) {
    return {
      enabled: false,
      activeSoundscape: 'none',
      volume: 0,
      blockedReason: 'muted',
    };
  }
  if (params.reducedMotion) {
    return {
      enabled: false,
      activeSoundscape: 'none',
      volume: 0,
      blockedReason: 'reduced_motion',
    };
  }
  if (!params.userGestureActivated) {
    return {
      enabled: false,
      activeSoundscape: 'none',
      volume: 0,
      blockedReason: 'user_gesture_required',
    };
  }
  return {
    enabled: params.requestedSoundscape !== 'none',
    activeSoundscape: params.requestedSoundscape,
    volume: Math.max(0, Math.min(0.5, params.volume ?? 0.25)),
    blockedReason: null,
  };
}
