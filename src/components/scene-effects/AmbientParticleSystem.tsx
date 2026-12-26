import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { VisualParticleStyle } from '../../features/visual-effects/scenePresets.ts';

export interface AmbientParticleSystemProps {
  style: VisualParticleStyle;
  color: string;
  secondaryColor?: string;
  count?: number;
  size?: number;
  opacity?: number;
  speed?: number;
  spread?: [number, number, number];
  position?: [number, number, number];
  animated?: boolean;
}

/**
 * Unified GPU-buffer ambient particle system powering all 5 Hunter Worlds,
 * Living World dust, and Study World calm motes.
 * Zero React state updates per frame; deterministic seeded layout & full cleanup.
 */
export const AmbientParticleSystem: React.FC<AmbientParticleSystemProps> = ({
  style,
  color,
  secondaryColor,
  count = 80,
  size = 0.065,
  opacity = 0.78,
  speed = 0.5,
  spread = [8, 4.5, 6],
  position = [0, 1.5, 0],
  animated = true,
}) => {
  const pointsRef = useRef<THREE.Points>(null);
  const safeCount = Math.max(0, Math.min(260, Math.floor(count)));

  const { geo, seeds } = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    if (safeCount === 0) {
      return { geo: geometry, seeds: new Float32Array(0) };
    }
    const positions = new Float32Array(safeCount * 3);
    const colors = new Float32Array(safeCount * 3);
    const phaseSeeds = new Float32Array(safeCount * 2);

    const c1 = new THREE.Color(color);
    const c2 = new THREE.Color(secondaryColor || color);
    const tmp = new THREE.Color();

    let s = 4242 + style.length * 137;
    const rng = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < safeCount; i++) {
      positions[i * 3] = (rng() - 0.5) * spread[0];
      positions[i * 3 + 1] = (rng() - 0.5) * spread[1];
      positions[i * 3 + 2] = (rng() - 0.5) * spread[2];
      phaseSeeds[i * 2] = rng() * Math.PI * 2;
      phaseSeeds[i * 2 + 1] = 0.5 + rng() * 1.1;

      tmp.copy(rng() > 0.45 ? c1 : c2);
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return { geo: geometry, seeds: phaseSeeds };
  }, [safeCount, color, secondaryColor, style, spread[0], spread[1], spread[2]]);

  useEffect(() => {
    return () => {
      geo.dispose();
    };
  }, [geo]);

  useFrame(({ clock }, delta) => {
    if (!animated || safeCount === 0 || !pointsRef.current) return;
    const dt = Math.min(0.05, delta);
    const t = clock.getElapsedTime();
    const attr = pointsRef.current.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const halfY = spread[1] / 2;

    for (let i = 0; i < safeCount; i++) {
      const phase = seeds[i * 2];
      const vel = seeds[i * 2 + 1] * speed;
      const idx = i * 3;

      if (style === 'shadow_embers' || style === 'golden_ash') {
        arr[idx + 1] += vel * 0.42 * dt;
        arr[idx] += Math.sin(t * 0.8 + phase) * 0.14 * dt;
        if (arr[idx + 1] > halfY) arr[idx + 1] = -halfY;
      } else if (style === 'cursed_energy') {
        arr[idx] += Math.cos(t * 1.1 + phase) * 0.24 * vel * dt;
        arr[idx + 1] += Math.sin(t * 1.3 + phase) * 0.22 * vel * dt;
        arr[idx + 2] += Math.sin(t * 0.9 + phase) * 0.18 * vel * dt;
      } else if (style === 'neon_data') {
        arr[idx + 1] += vel * 0.55 * dt;
        if (arr[idx + 1] > halfY) arr[idx + 1] = -halfY;
      } else {
        // calm_dust
        arr[idx + 1] += Math.sin(t * 0.45 + phase) * 0.08 * vel * dt;
        arr[idx] += Math.cos(t * 0.35 + phase) * 0.06 * vel * dt;
      }
    }
    attr.needsUpdate = true;
  });

  if (safeCount === 0) return null;

  return (
    <points ref={pointsRef} geometry={geo} position={position} name={`ambient_particles_${style}`}>
      <pointsMaterial
        size={size}
        vertexColors
        transparent
        opacity={opacity}
        sizeAttenuation
        depthWrite={false}
        blending={style === 'calm_dust' ? THREE.NormalBlending : THREE.AdditiveBlending}
      />
    </points>
  );
};
