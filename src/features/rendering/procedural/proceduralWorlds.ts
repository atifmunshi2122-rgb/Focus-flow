import type { VisualQualityId } from '../quality/renderingQuality.ts';

export type ProceduralWorldArchetype =
  | 'hunter_portal'
  | 'command_center'
  | 'floating_islands'
  | 'ancient_temple'
  | 'cyberpunk_city'
  | 'achievement_gallery'
  | 'secret_room';

export interface ProceduralPropPlacement {
  id: string;
  kind: 'pillar' | 'crystal' | 'rune_pad' | 'beacon';
  position: [number, number, number];
  scale: [number, number, number];
  rotationY: number;
}

export interface ProceduralWorldLayout {
  archetype: ProceduralWorldArchetype;
  seed: number;
  props: ProceduralPropPlacement[];
  boundsRadius: number;
}

function createDeterministicRng(seed: number): () => number {
  let state = (seed >>> 0) || 7777;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * Generates reproducible, bounded procedural geometry placements from a seed.
 * Respects device quality budgets and never spawns unbounded world sizes.
 */
export function generateProceduralWorldLayout(
  archetype: ProceduralWorldArchetype,
  seed: number,
  qualityId: VisualQualityId = 'balanced'
): ProceduralWorldLayout {
  const rng = createDeterministicRng(seed + archetype.length * 131);
  const maxProps =
    qualityId === 'ultra' ? 18 : qualityId === 'high' ? 14 : qualityId === 'balanced' ? 10 : 6;
  const boundsRadius = archetype === 'floating_islands' ? 8.5 : 6.2;
  const props: ProceduralPropPlacement[] = [];

  for (let i = 0; i < maxProps; i++) {
    const angle = (i / maxProps) * Math.PI * 2 + (rng() - 0.5) * 0.25;
    const dist = 2.6 + rng() * (boundsRadius - 2.6);
    const kind: ProceduralPropPlacement['kind'] =
      i % 4 === 0
        ? 'pillar'
        : i % 4 === 1
          ? 'crystal'
          : i % 4 === 2
            ? 'rune_pad'
            : 'beacon';
    const y =
      kind === 'crystal'
        ? 0.6 + rng() * 1.8
        : archetype === 'floating_islands'
          ? (rng() - 0.5) * 0.9
          : 0;
    const heightScale = kind === 'pillar' ? 1.2 + rng() * 1.4 : 0.7 + rng() * 0.6;

    props.push({
      id: `${archetype}_${seed}_${i}`,
      kind,
      position: [
        Math.round(Math.cos(angle) * dist * 100) / 100,
        Math.round(y * 100) / 100,
        Math.round(Math.sin(angle) * dist * 100) / 100,
      ],
      scale: [1, Math.round(heightScale * 100) / 100, 1],
      rotationY: Math.round(rng() * Math.PI * 2 * 100) / 100,
    });
  }

  return {
    archetype,
    seed,
    props,
    boundsRadius,
  };
}
