import React from 'react';
import { MeshReflectorMaterial } from '@react-three/drei';
import type { VisualQualityProfile } from '../../features/visual-effects/qualityProfiles.ts';

export interface ReflectionSurfaceProps {
  quality: VisualQualityProfile;
  position?: [number, number, number];
  rotation?: [number, number, number];
  size: [number, number];
  color?: string;
  metalness?: number;
  roughness?: number;
  mirror?: number;
  mixStrength?: number;
  opacity?: number;
  shape?: 'plane' | 'circle';
  radius?: number;
  segments?: number;
  maxDistance?: number;
}

/**
 * Controlled planar reflection surface powered by Drei `<MeshReflectorMaterial>`.
 * Automatically falls back to lightweight PBR glossy material on low/balanced/mobile
 * tiers without allocating extra full-screen render passes.
 */
export const ReflectionSurface: React.FC<ReflectionSurfaceProps> = ({
  quality,
  position = [0, 0, 0],
  rotation = [-Math.PI / 2, 0, 0],
  size,
  color = '#0b1224',
  metalness = 0.55,
  roughness = 0.28,
  mirror = 0.52,
  mixStrength = 1.35,
  opacity = 1,
  shape = 'plane',
  radius = 2.4,
  segments = 48,
}) => {
  const usePlanar = quality.planarReflectionEnabled && quality.planarReflectionResolution >= 256;
  const isTransparent = opacity < 0.999;

  return (
    <mesh position={position} rotation={rotation} receiveShadow>
      {shape === 'circle' ? (
        <circleGeometry args={[radius, segments]} />
      ) : (
        <planeGeometry args={[size[0], size[1]]} />
      )}

      {usePlanar ? (
        <MeshReflectorMaterial
          resolution={quality.planarReflectionResolution}
          blur={[quality.planarReflectionBlur, Math.round(quality.planarReflectionBlur * 0.45)]}
          mixBlur={0.75}
          mixStrength={mixStrength}
          depthScale={0.45}
          minDepthThreshold={0.45}
          maxDepthThreshold={1.35}
          color={color}
          metalness={metalness}
          roughness={roughness}
          mirror={mirror}
          transparent={isTransparent}
          opacity={opacity}
        />
      ) : (
        <meshPhysicalMaterial
          color={color}
          metalness={metalness}
          roughness={roughness}
          clearcoat={0.75}
          clearcoatRoughness={0.18}
          envMapIntensity={1.25}
          transparent={isTransparent}
          opacity={opacity}
        />
      )}
    </mesh>
  );
};
