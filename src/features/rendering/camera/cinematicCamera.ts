export type RewardCinematicKind =
  | 'level_up'
  | 'rank_evolution'
  | 'achievement_unlock'
  | 'passport_upgrade'
  | 'quest_completion';

export type RewardCinematicPhase =
  | 'idle'
  | 'scene_prep'
  | 'camera_approach'
  | 'reward_reveal'
  | 'particle_burst'
  | 'settled';

export interface CameraKeyframe {
  position: [number, number, number];
  lookAt: [number, number, number];
  fov?: number;
}

export interface RewardCinematicState {
  kind: RewardCinematicKind;
  phase: RewardCinematicPhase;
  elapsedMs: number;
  totalDurationMs: number;
  progress: number;
  skipped: boolean;
  camera: CameraKeyframe;
  revealScale: number;
  particleBurstActive: boolean;
  lightBoost: number;
}

export function easeOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 3);
}

export function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function lerpVec3(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

export function computeControlledCameraShake(
  elapsedSec: number,
  intensity: number,
  reducedMotion: boolean
): [number, number, number] {
  if (reducedMotion || intensity <= 0.0001) return [0, 0, 0];
  const damp = Math.max(0, Math.min(1, intensity));
  return [
    Math.sin(elapsedSec * 37.0) * 0.025 * damp,
    Math.cos(elapsedSec * 43.0) * 0.02 * damp,
    Math.sin(elapsedSec * 29.0) * 0.015 * damp,
  ];
}

const DEFAULT_START_CAM: CameraKeyframe = {
  position: [0, 2.2, 7.2],
  lookAt: [0, 0.4, 0],
  fov: 46,
};

const DEFAULT_FOCUS_CAM: CameraKeyframe = {
  position: [0, 1.35, 3.8],
  lookAt: [0, 0.55, 0],
  fov: 40,
};

export function evaluateRewardCinematic(params: {
  kind: RewardCinematicKind;
  elapsedMs: number;
  reducedMotion: boolean;
  skipped?: boolean;
  startCam?: CameraKeyframe;
  focusCam?: CameraKeyframe;
}): RewardCinematicState {
  const totalDurationMs = params.kind === 'rank_evolution' ? 3200 : 2400;
  const startCam = params.startCam ?? DEFAULT_START_CAM;
  const focusCam = params.focusCam ?? DEFAULT_FOCUS_CAM;

  if (params.reducedMotion || params.skipped) {
    return {
      kind: params.kind,
      phase: 'settled',
      elapsedMs: totalDurationMs,
      totalDurationMs,
      progress: 1,
      skipped: Boolean(params.skipped),
      camera: focusCam,
      revealScale: 1,
      particleBurstActive: false,
      lightBoost: 1.0,
    };
  }

  const clampedMs = Math.max(0, Math.min(totalDurationMs, params.elapsedMs));
  const p = clampedMs / totalDurationMs;

  let phase: RewardCinematicPhase = 'settled';
  if (p < 0.12) phase = 'scene_prep';
  else if (p < 0.48) phase = 'camera_approach';
  else if (p < 0.72) phase = 'reward_reveal';
  else if (p < 0.96) phase = 'particle_burst';

  const camT = easeInOutCubic(Math.min(1, p / 0.55));
  const revealT = easeOutCubic(Math.max(0, Math.min(1, (p - 0.35) / 0.38)));

  return {
    kind: params.kind,
    phase,
    elapsedMs: clampedMs,
    totalDurationMs,
    progress: p,
    skipped: false,
    camera: {
      position: lerpVec3(startCam.position, focusCam.position, camT),
      lookAt: lerpVec3(startCam.lookAt, focusCam.lookAt, camT),
      fov: (startCam.fov ?? 46) + ((focusCam.fov ?? 40) - (startCam.fov ?? 46)) * camT,
    },
    revealScale: 0.25 + 0.75 * revealT,
    particleBurstActive: p >= 0.55 && p < 0.96,
    lightBoost: p >= 0.45 && p < 0.9 ? 1.35 : 1.0,
  };
}
