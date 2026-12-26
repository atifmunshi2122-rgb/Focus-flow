import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export interface VolumetricAtmosphereProps {
  color: string;
  secondaryColor?: string;
  density?: number;
  height?: number;
  radius?: number;
  position?: [number, number, number];
  animated?: boolean;
}

const VERT_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform vec3 uSecondaryColor;
  uniform float uDensity;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    // Soft radial disc attenuation + multi-layered height mist
    vec2 centered = vUv * 2.0 - 1.0;
    float radial = 1.0 - smoothstep(0.15, 1.0, length(centered));
    vec2 flowUv = vWorldPos.xz * 0.22 + vec2(uTime * 0.035, -uTime * 0.02);
    float n1 = noise(flowUv);
    float n2 = noise(flowUv * 2.3 - vec2(uTime * 0.02, uTime * 0.03));
    float mist = (n1 * 0.65 + n2 * 0.35);

    vec3 col = mix(uColor, uSecondaryColor, smoothstep(0.25, 0.85, n2));
    float alpha = radial * mist * uDensity;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.55));
  }
`;

/**
 * True shader-based layered height-attenuated atmospheric fog volume.
 * Distinct from linear Three.js `<fog>` — renders drifting translucent scattering
 * strata with radial fade and zero hard plane edges.
 */
export const VolumetricAtmosphere: React.FC<VolumetricAtmosphereProps> = ({
  color,
  secondaryColor,
  density = 0.32,
  height = 0.45,
  radius = 8.5,
  position = [0, 0.12, 0],
  animated = true,
}) => {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uSecondaryColor: { value: new THREE.Color(secondaryColor || color) },
      uDensity: { value: density },
    }),
    []
  );

  useEffect(() => {
    uniforms.uColor.value.set(color);
    uniforms.uSecondaryColor.value.set(secondaryColor || color);
    uniforms.uDensity.value = density;
  }, [color, secondaryColor, density, uniforms]);

  const geo = useMemo(() => new THREE.PlaneGeometry(radius * 2, radius * 2, 1, 1), [radius]);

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

  const layers = [0, 0.5, 1.0];

  return (
    <group position={position} name="volumetric_atmosphere">
      {layers.map((layerIdx) => (
        <mesh
          key={layerIdx}
          geometry={geo}
          rotation={[-Math.PI / 2, 0, layerIdx * 1.1]}
          position={[0, layerIdx * height, 0]}
          renderOrder={2}
        >
          <shaderMaterial
            ref={layerIdx === 0 ? matRef : undefined}
            vertexShader={VERT_SHADER}
            fragmentShader={FRAG_SHADER}
            uniforms={uniforms}
            transparent
            depthWrite={false}
            blending={THREE.NormalBlending}
          />
        </mesh>
      ))}
    </group>
  );
};
