import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { CharacterAuraPreset } from '../../features/avatar/avatar-catalog.ts';
import type { VisualQualityProfile } from '../../features/visual-effects/qualityProfiles.ts';

export interface AvatarAuraVFXProps {
  preset: CharacterAuraPreset;
  quality: VisualQualityProfile;
  position?: [number, number, number];
  animated?: boolean;
}

interface AuraTheme {
  primary: string;
  secondary: string;
  ringOpacity: number;
  ribbonCount: number;
  particleCount: number;
  speed: number;
}

const AURA_THEMES: Record<Exclude<CharacterAuraPreset, 'none'>, AuraTheme> = {
  minimal: {
    primary: '#94a3b8',
    secondary: '#e2e8f0',
    ringOpacity: 0.22,
    ribbonCount: 0,
    particleCount: 16,
    speed: 0.35,
  },
  shadow: {
    primary: '#38bdf8',
    secondary: '#6366f1',
    ringOpacity: 0.42,
    ribbonCount: 2,
    particleCount: 44,
    speed: 0.65,
  },
  arcane: {
    primary: '#a855f7',
    secondary: '#f43f5e',
    ringOpacity: 0.45,
    ribbonCount: 2,
    particleCount: 48,
    speed: 0.72,
  },
  frost: {
    primary: '#7dd3fc',
    secondary: '#e0f2fe',
    ringOpacity: 0.38,
    ribbonCount: 1,
    particleCount: 40,
    speed: 0.45,
  },
  flame: {
    primary: '#f97316',
    secondary: '#fde047',
    ringOpacity: 0.44,
    ribbonCount: 2,
    particleCount: 52,
    speed: 0.85,
  },
  nature: {
    primary: '#10b981',
    secondary: '#a7f3d0',
    ringOpacity: 0.35,
    ribbonCount: 1,
    particleCount: 36,
    speed: 0.42,
  },
  celestial: {
    primary: '#fbbf24',
    secondary: '#fef3c7',
    ringOpacity: 0.46,
    ribbonCount: 2,
    particleCount: 46,
    speed: 0.55,
  },
  cybernetic: {
    primary: '#22d3ee',
    secondary: '#ec4899',
    ringOpacity: 0.48,
    ribbonCount: 2,
    particleCount: 50,
    speed: 0.9,
  },
};

/**
 * Strictly cosmetic character aura & VFX layer.
 * Never alters rank, XP, achievements, or Firestore state; scales cleanly with
 * VisualQualityProfile and disposes all GPU buffers on unmount.
 */
export const AvatarAuraVFX: React.FC<AvatarAuraVFXProps> = ({
  preset,
  quality,
  position = [0, -0.88, 0],
  animated = true,
}) => {
  const ringRef = useRef<THREE.Mesh>(null);
  const ribbonGroupRef = useRef<THREE.Group>(null);
  const pointsRef = useRef<THREE.Points>(null);

  const theme = preset === 'none' ? null : AURA_THEMES[preset];
  const isAnimated = animated && quality.particlesAnimated;
  const particleCount = theme
    ? Math.max(0, Math.round(theme.particleCount * quality.particleMultiplier))
    : 0;

  const { particleGeo, seeds } = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    if (!theme || particleCount === 0) {
      return { particleGeo: geo, seeds: new Float32Array(0) };
    }
    const pos = new Float32Array(particleCount * 3);
    const col = new Float32Array(particleCount * 3);
    const seedBuf = new Float32Array(particleCount * 3);

    const c1 = new THREE.Color(theme.primary);
    const c2 = new THREE.Color(theme.secondary);
    const tmp = new THREE.Color();

    let s = 1091 + preset.length * 73;
    const rng = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < particleCount; i++) {
      const angle = rng() * Math.PI * 2;
      const radius = 0.42 + rng() * 0.45;
      const y = rng() * 1.75;
      pos[i * 3] = Math.cos(angle) * radius;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = Math.sin(angle) * radius;

      seedBuf[i * 3] = angle;
      seedBuf[i * 3 + 1] = radius;
      seedBuf[i * 3 + 2] = 0.5 + rng() * 0.9;

      tmp.copy(rng() > 0.45 ? c1 : c2);
      col[i * 3] = tmp.r;
      col[i * 3 + 1] = tmp.g;
      col[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return { particleGeo: geo, seeds: seedBuf };
  }, [theme, particleCount, preset]);

  const ribbonGeo = useMemo(() => new THREE.TorusGeometry(0.62, 0.008, 8, 48), []);
  const ringGeo = useMemo(() => new THREE.RingGeometry(0.46, 0.58, 48), []);
  const innerRingGeo = useMemo(() => new THREE.RingGeometry(0.32, 0.35, 36), []);

  useEffect(() => {
    return () => {
      particleGeo.dispose();
      ribbonGeo.dispose();
      ringGeo.dispose();
      innerRingGeo.dispose();
    };
  }, [particleGeo, ribbonGeo, ringGeo, innerRingGeo]);

  useFrame(({ clock }, delta) => {
    if (!theme || !isAnimated) return;
    const dt = Math.min(0.05, delta);
    const t = clock.getElapsedTime();

    if (ringRef.current) {
      ringRef.current.rotation.z = t * 0.35 * theme.speed;
      const pulse = 1 + Math.sin(t * 2.2) * 0.03;
      ringRef.current.scale.set(pulse, pulse, 1);
    }

    if (ribbonGroupRef.current) {
      ribbonGroupRef.current.rotation.y = t * 0.55 * theme.speed;
    }

    if (pointsRef.current && particleCount > 0) {
      const attr = pointsRef.current.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < particleCount; i++) {
        const baseAngle = seeds[i * 3];
        const radius = seeds[i * 3 + 1];
        const vel = seeds[i * 3 + 2] * theme.speed;
        const idx = i * 3;
        const a = baseAngle + t * 0.45 * vel;
        arr[idx] = Math.cos(a) * radius;
        arr[idx + 2] = Math.sin(a) * radius;
        arr[idx + 1] += 0.28 * vel * dt;
        if (arr[idx + 1] > 1.85) arr[idx + 1] = 0.05;
      }
      attr.needsUpdate = true;
    }
  });

  if (!theme) return null;

  return (
    <group position={position} name={`avatar_aura_vfx_${preset}`}>
      {/* Ground Energy Ring */}
      <mesh ref={ringRef} geometry={ringGeo} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.018, 0]}>
        <meshBasicMaterial
          color={theme.primary}
          transparent
          opacity={theme.ringOpacity}
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <mesh geometry={innerRingGeo} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <meshBasicMaterial
          color={theme.secondary}
          transparent
          opacity={theme.ringOpacity * 0.65}
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* Orbiting Light Ribbons */}
      {theme.ribbonCount > 0 && quality.id !== 'low' && (
        <group ref={ribbonGroupRef} position={[0, 0.88, 0]}>
          <mesh geometry={ribbonGeo} rotation={[Math.PI / 2.6, 0.2, 0]}>
            <meshBasicMaterial
              color={theme.primary}
              transparent
              opacity={0.34}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
          {theme.ribbonCount > 1 && (
            <mesh geometry={ribbonGeo} rotation={[-Math.PI / 2.8, 0.6, 0.4]} scale={1.08}>
              <meshBasicMaterial
                color={theme.secondary}
                transparent
                opacity={0.26}
                depthWrite={false}
                blending={THREE.AdditiveBlending}
              />
            </mesh>
          )}
        </group>
      )}

      {/* Floating Elemental Particles */}
      {particleCount > 0 && (
        <points ref={pointsRef} geometry={particleGeo}>
          <pointsMaterial
            size={0.042}
            vertexColors
            transparent
            opacity={0.78}
            sizeAttenuation
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </points>
      )}
    </group>
  );
};
