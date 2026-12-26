import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export interface RaymarchedVapourProps {
  mode: 'off' | 'layered' | 'volume';
  color: string;
  density?: number;
  steps?: number;
  size?: [number, number, number];
  position?: [number, number, number];
  flowSpeed?: number;
  animated?: boolean;
}

const VAPOUR_VERT = /* glsl */ `
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;
  void main() {
    vLocalPos = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const VAPOUR_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uDensity;
  uniform float uSteps;
  uniform vec3 uBoxHalf;
  uniform float uFlowSpeed;
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;

  float hash31(vec3 p) {
    p = fract(p * vec3(443.897, 441.423, 437.195));
    p += dot(p, p.yzx + 19.19);
    return fract((p.x + p.y) * p.z);
  }

  float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i);
    float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
    return mix(
      mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
      mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
      f.z
    );
  }

  float fbm(vec3 p) {
    float val = 0.0;
    float amp = 0.52;
    for (int i = 0; i < 3; i++) {
      val += amp * noise3(p);
      p *= 2.05;
      amp *= 0.48;
    }
    return val;
  }

  void main() {
    vec3 rayDir = normalize(vWorldPos - cameraPosition);
    float stepLen = (min(uBoxHalf.x, uBoxHalf.z) * 1.8) / max(4.0, uSteps);
    vec3 pos = vWorldPos;
    float transmittance = 1.0;
    vec3 accum = vec3(0.0);

    for (int i = 0; i < 16; i++) {
      if (float(i) >= uSteps) break;
      vec3 q = pos * 0.55 + vec3(uTime * uFlowSpeed * 0.25, -uTime * uFlowSpeed * 0.14, uTime * uFlowSpeed * 0.1);
      float n = fbm(q);
      // Soft radial box envelope so vapour never reveals hard bounding cube edges
      float fade = 1.0 - smoothstep(0.35, 1.0, length(vLocalPos / max(vec3(0.01), uBoxHalf)));
      float dens = max(0.0, n - 0.34) * uDensity * fade;
      float alphaStep = 1.0 - exp(-dens * stepLen * 1.35);
      accum += transmittance * uColor * alphaStep * 1.25;
      transmittance *= (1.0 - alphaStep);
      pos += rayDir * stepLen;
      if (transmittance < 0.08) break;
    }

    float finalAlpha = clamp(1.0 - transmittance, 0.0, 0.58);
    gl_FragColor = vec4(accum, finalAlpha);
  }
`;

const LAYERED_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uDensity;
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;
  void main() {
    float edge = 1.0 - smoothstep(0.1, 1.0, length(vLocalPos.xy) * 0.55);
    float wave = 0.55 + 0.45 * sin(vWorldPos.x * 0.7 + uTime * 0.3) * cos(vWorldPos.z * 0.6 - uTime * 0.2);
    gl_FragColor = vec4(uColor, clamp(edge * wave * uDensity * 0.28, 0.0, 0.32));
  }
`;

/**
 * Isolated bounded-volume GLSL raymarched vapour effect.
 * Never executes expensive full-screen raymarching; falls back cleanly to a
 * lightweight layered atmospheric shader on balanced/low/mobile profiles.
 */
export const RaymarchedVapour: React.FC<RaymarchedVapourProps> = ({
  mode,
  color,
  density = 0.5,
  steps = 10,
  size = [5.2, 2.2, 3.2],
  position = [0, 0.9, -1.6],
  flowSpeed = 1.0,
  animated = true,
}) => {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const geo = useMemo(() => new THREE.BoxGeometry(size[0], size[1], size[2]), [size[0], size[1], size[2]]);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uDensity: { value: density },
      uSteps: { value: Math.max(4, Math.min(16, steps)) },
      uBoxHalf: { value: new THREE.Vector3(size[0] / 2, size[1] / 2, size[2] / 2) },
      uFlowSpeed: { value: flowSpeed },
    }),
    []
  );

  useEffect(() => {
    uniforms.uColor.value.set(color);
    uniforms.uDensity.value = density;
    uniforms.uSteps.value = Math.max(4, Math.min(16, steps));
    uniforms.uBoxHalf.value.set(size[0] / 2, size[1] / 2, size[2] / 2);
    uniforms.uFlowSpeed.value = flowSpeed;
  }, [color, density, steps, size, flowSpeed, uniforms]);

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

  if (mode === 'off') return null;

  return (
    <mesh geometry={geo} position={position} renderOrder={3} name={`raymarched_vapour_${mode}`}>
      <shaderMaterial
        ref={matRef}
        vertexShader={VAPOUR_VERT}
        fragmentShader={mode === 'volume' ? VAPOUR_FRAG : LAYERED_FRAG}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        side={mode === 'volume' ? THREE.BackSide : THREE.FrontSide}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
};
