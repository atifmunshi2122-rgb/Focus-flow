import type { VisualQualityId } from '../quality/renderingQuality.ts';

export type ParticleFieldMode = 'orbital' | 'burst' | 'rune_float' | 'ambient_dust';

export interface ParticleFieldBuffers {
  count: number;
  positions: Float32Array;
  velocities: Float32Array;
  phases: Float32Array;
}

function seededRand(seed: number): () => number {
  let s = (seed >>> 0) || 4242;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function resolveParticleBudget(
  requestedCount: number,
  qualityId: VisualQualityId
): number {
  const safe = Math.max(0, Math.floor(requestedCount));
  switch (qualityId) {
    case 'ultra':
      return Math.min(240, safe);
    case 'high':
      return Math.min(160, Math.round(safe * 0.8));
    case 'balanced':
      return Math.min(96, Math.round(safe * 0.5));
    case 'low':
    case 'reduced_motion':
    default:
      return Math.min(32, Math.round(safe * 0.25));
  }
}

export function createParticleFieldBuffers(
  count: number,
  mode: ParticleFieldMode,
  radius = 2.4,
  seed = 1337
): ParticleFieldBuffers {
  const safeCount = Math.max(0, Math.floor(count));
  const positions = new Float32Array(safeCount * 3);
  const velocities = new Float32Array(safeCount * 3);
  const phases = new Float32Array(safeCount);
  const rng = seededRand(seed + mode.length * 97);

  for (let i = 0; i < safeCount; i++) {
    const idx = i * 3;
    const angle = rng() * Math.PI * 2;
    const r = mode === 'burst' ? 0.15 + rng() * 0.45 : 0.4 + rng() * radius;
    const y = mode === 'burst' ? (rng() - 0.5) * 0.4 : (rng() - 0.5) * 2.2;

    positions[idx] = Math.cos(angle) * r;
    positions[idx + 1] = y;
    positions[idx + 2] = Math.sin(angle) * r;

    if (mode === 'burst') {
      const speed = 0.8 + rng() * 1.6;
      velocities[idx] = Math.cos(angle) * speed;
      velocities[idx + 1] = 0.5 + rng() * 1.4;
      velocities[idx + 2] = Math.sin(angle) * speed;
    } else if (mode === 'orbital') {
      velocities[idx] = 0.35 + rng() * 0.55; // angular speed
      velocities[idx + 1] = 0.12 + rng() * 0.22; // vertical bob
      velocities[idx + 2] = r;
    } else {
      velocities[idx] = (rng() - 0.5) * 0.18;
      velocities[idx + 1] = 0.08 + rng() * 0.22;
      velocities[idx + 2] = (rng() - 0.5) * 0.18;
    }
    phases[i] = rng() * Math.PI * 2;
  }

  return { count: safeCount, positions, velocities, phases };
}

export function stepParticleFieldBuffers(
  buffers: ParticleFieldBuffers,
  mode: ParticleFieldMode,
  elapsedSec: number,
  deltaSec: number,
  radius = 2.4
): void {
  const { count, positions, velocities, phases } = buffers;
  const dt = Math.min(0.05, Math.max(0, deltaSec));

  for (let i = 0; i < count; i++) {
    const idx = i * 3;
    if (mode === 'orbital') {
      const ang = phases[i] + elapsedSec * velocities[idx];
      const r = velocities[idx + 2];
      positions[idx] = Math.cos(ang) * r;
      positions[idx + 2] = Math.sin(ang) * r;
      positions[idx + 1] += Math.sin(elapsedSec * 1.5 + phases[i]) * velocities[idx + 1] * dt;
    } else if (mode === 'burst') {
      positions[idx] += velocities[idx] * dt;
      positions[idx + 1] += velocities[idx + 1] * dt;
      positions[idx + 2] += velocities[idx + 2] * dt;
      velocities[idx + 1] -= 1.4 * dt; // subtle gravity
      if (positions[idx + 1] < -1.4) {
        positions[idx] *= 0.15;
        positions[idx + 1] = 0;
        positions[idx + 2] *= 0.15;
        velocities[idx + 1] = Math.abs(velocities[idx + 1]) * 0.8 + 0.6;
      }
    } else {
      positions[idx] += velocities[idx] * dt;
      positions[idx + 1] += velocities[idx + 1] * dt;
      positions[idx + 2] += velocities[idx + 2] * dt;
      if (positions[idx + 1] > 1.4) positions[idx + 1] = -1.2;
      if (Math.abs(positions[idx]) > radius) positions[idx] *= -0.8;
      if (Math.abs(positions[idx + 2]) > radius) positions[idx + 2] *= -0.8;
    }
  }
}
