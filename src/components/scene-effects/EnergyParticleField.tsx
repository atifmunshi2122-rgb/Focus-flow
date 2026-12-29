import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  createParticleFieldBuffers,
  resolveParticleBudget,
  stepParticleFieldBuffers,
  type ParticleFieldMode,
} from '../../features/rendering/particles/particleSystem.ts';
import type { VisualQualityId } from '../../features/rendering/quality/renderingQuality.ts';

export interface EnergyParticleFieldProps {
  mode?: ParticleFieldMode;
  qualityId?: VisualQualityId;
  count?: number;
  radius?: number;
  color?: string;
  size?: number;
  opacity?: number;
  animated?: boolean;
  seed?: number;
  position?: [number, number, number];
}

export const EnergyParticleField: React.FC<EnergyParticleFieldProps> = ({
  mode = 'orbital',
  qualityId = 'balanced',
  count = 72,
  radius = 2.4,
  color = '#38bdf8',
  size = 0.055,
  opacity = 0.8,
  animated = true,
  seed = 1337,
  position = [0, 0, 0],
}) => {
  const pointsRef = useRef<THREE.Points>(null);
  const effectiveCount = resolveParticleBudget(count, qualityId);

  const buffers = useMemo(
    () => createParticleFieldBuffers(effectiveCount, mode, radius, seed),
    [effectiveCount, mode, radius, seed]
  );

  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3));
    return geo;
  }, [buffers]);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  useFrame(({ clock }, delta) => {
    if (!animated || !pointsRef.current || buffers.count === 0) return;
    stepParticleFieldBuffers(buffers, mode, clock.getElapsedTime(), delta, radius);
    const attr = pointsRef.current.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
  });

  if (buffers.count === 0) return null;

  return (
    <points ref={pointsRef} geometry={geometry} position={position}>
      <pointsMaterial
        color={color}
        size={size}
        transparent
        opacity={opacity}
        sizeAttenuation
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
};
