import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export interface GodRayControllerProps {
  color: string;
  intensity?: number;
  position?: [number, number, number];
  rotation?: [number, number, number];
  length?: number;
  topRadius?: number;
  bottomRadius?: number;
  samples?: number;
  animated?: boolean;
}

const RAY_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const RAY_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uIntensity;
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;

  void main() {
    // Axial decay from top light emitter to soft fade at base
    float axial = pow(clamp(vUv.y, 0.0, 1.0), 1.65) * smoothstep(0.0, 0.25, vUv.y);
    // Soft Fresnel edge fade so cone never looks hard-edged
    float edge = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 2.1);
    float shimmer = 0.85 + 0.15 * sin(vUv.x * 18.84 + uTime * 0.45);
    float alpha = axial * edge * shimmer * uIntensity;
    gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.42));
  }
`;

/**
 * Reusable GLSL volumetric God Rays light-shaft controller.
 * Works cleanly alongside existing Three.js lighting without stacking heavy
 * full-screen occlusion passes or causing brightness blowouts.
 */
export const GodRayController: React.FC<GodRayControllerProps> = ({
  color,
  intensity = 0.35,
  position = [0, 3.2, -1.5],
  rotation = [0, 0, 0],
  length = 6.2,
  topRadius = 0.45,
  bottomRadius = 2.6,
  samples = 2,
  animated = true,
}) => {
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const count = Math.max(0, Math.min(3, Math.floor(samples)));

  const geo = useMemo(
    () => new THREE.CylinderGeometry(topRadius, bottomRadius, length, 24, 1, true),
    [topRadius, bottomRadius, length]
  );

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uIntensity: { value: intensity },
    }),
    []
  );

  useEffect(() => {
    uniforms.uColor.value.set(color);
    uniforms.uIntensity.value = intensity;
  }, [color, intensity, uniforms]);

  useEffect(() => {
    return () => {
      geo.dispose();
      matRef.current?.dispose();
    };
  }, [geo]);

  useFrame((_, delta) => {
    if (animated && matRef.current) {
      matRef.current.uniforms.uTime.value += Math.min(0.05, delta);
    }
  });

  if (count === 0) return null;

  const offsets = count === 1 ? [0] : count === 2 ? [-0.28, 0.28] : [-0.42, 0, 0.42];

  return (
    <group position={position} rotation={rotation} name="god_ray_controller">
      {offsets.map((offset, idx) => (
        <mesh
          key={idx}
          geometry={geo}
          position={[offset * 1.15, -length * 0.35, idx * -0.15]}
          rotation={[0, idx * 0.4, offset * 0.24]}
          renderOrder={4}
        >
          <shaderMaterial
            ref={idx === 0 ? matRef : undefined}
            vertexShader={RAY_VERT}
            fragmentShader={RAY_FRAG}
            uniforms={uniforms}
            transparent
            depthWrite={false}
            side={THREE.DoubleSide}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      ))}
    </group>
  );
};
