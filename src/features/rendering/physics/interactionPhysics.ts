export interface Bounds2D {
  id: string;
  x: number;
  z: number;
  radius: number;
}

/**
 * Resolves a collision-aware placement on a surface (Achievement Room / Secret Room)
 * without requiring a heavy rigid-body physics engine.
 */
export function resolveNonOverlappingPlacement(
  candidate: { x: number; z: number; radius: number },
  existing: Bounds2D[],
  surfaceBounds: { minX: number; maxX: number; minZ: number; maxZ: number }
): { x: number; z: number; collided: boolean } {
  let x = Math.max(surfaceBounds.minX + candidate.radius, Math.min(surfaceBounds.maxX - candidate.radius, candidate.x));
  let z = Math.max(surfaceBounds.minZ + candidate.radius, Math.min(surfaceBounds.maxZ - candidate.radius, candidate.z));
  let collided = false;

  for (let pass = 0; pass < 4; pass++) {
    let pushed = false;
    for (const item of existing) {
      const dx = x - item.x;
      const dz = z - item.z;
      const minDist = candidate.radius + item.radius + 0.08;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        collided = true;
        pushed = true;
        const dist = Math.sqrt(distSq);
        const dirX = dist > 0.0001 ? dx / dist : 1;
        const dirZ = dist > 0.0001 ? dz / dist : 0;
        const pushDist = minDist - dist;
        x += dirX * pushDist;
        z += dirZ * pushDist;
        x = Math.max(surfaceBounds.minX + candidate.radius, Math.min(surfaceBounds.maxX - candidate.radius, x));
        z = Math.max(surfaceBounds.minZ + candidate.radius, Math.min(surfaceBounds.maxZ - candidate.radius, z));
      }
    }
    if (!pushed) break;
  }

  return { x, z, collided };
}

export function stepSpringRotation(
  current: number,
  target: number,
  velocity: number,
  deltaSec: number,
  stiffness = 120,
  damping = 14
): { angle: number; velocity: number } {
  const dt = Math.min(0.05, Math.max(0, deltaSec));
  const force = (target - current) * stiffness;
  const nextVel = (velocity + force * dt) * Math.exp(-damping * dt);
  return {
    angle: current + nextVel * dt,
    velocity: nextVel,
  };
}

export function computeWindSwayAngle(
  elapsedSec: number,
  windStrength = 0.25,
  phaseOffset = 0,
  reducedMotion = false
): number {
  if (reducedMotion || windStrength <= 0) return 0;
  return (
    Math.sin(elapsedSec * 1.9 + phaseOffset) * 0.08 * windStrength +
    Math.sin(elapsedSec * 3.7 + phaseOffset * 1.7) * 0.03 * windStrength
  );
}
