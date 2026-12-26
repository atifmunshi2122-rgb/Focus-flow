import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export interface OceanWaveSurfaceProps {
  mode: 'simple' | 'gerstner' | 'spectral';
  segments?: number;
  size?: [number, number];
  position?: [number, number, number];
  deepColor?: string;
  shallowColor?: string;
  skyColor?: string;
  sunDirection?: [number, number, number];
  waveAmplitude?: number;
  animated?: boolean;
}

const OCEAN_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uAmp;
  uniform int uMode; // 0 = simple, 1 = gerstner, 2 = spectral dispersion
  varying vec3 vWorldPos;
  varying vec3 vNormalDir;
  varying float vFoam;

  vec3 computeWave(vec2 xz, float t, out vec3 tangent, out vec3 binormal, out float crest) {
    vec3 p = vec3(xz.x, 0.0, xz.y);
    tangent = vec3(1.0, 0.0, 0.0);
    binormal = vec3(0.0, 0.0, 1.0);
    crest = 0.0;

    if (uMode == 0) {
      float h = sin(xz.x * 0.45 + t * 0.8) * 0.18 * uAmp + cos(xz.y * 0.55 - t * 0.6) * 0.14 * uAmp;
      p.y += h;
      float dx = cos(xz.x * 0.45 + t * 0.8) * 0.45 * 0.18 * uAmp;
      float dz = -sin(xz.y * 0.55 - t * 0.6) * 0.55 * 0.14 * uAmp;
      tangent = normalize(vec3(1.0, dx, 0.0));
      binormal = normalize(vec3(0.0, dz, 1.0));
      crest = smoothstep(0.12, 0.3, h);
      return p;
    }

    int count = (uMode == 2) ? 6 : 4;
    // Deterministic directional k-space wave table (deep-water dispersion omega = sqrt(g*|k|))
    vec4 waves[6];
    waves[0] = vec4(1.0, 0.35, 0.18, 0.42);
    waves[1] = vec4(-0.4, 0.92, 0.14, 0.68);
    waves[2] = vec4(0.75, -0.66, 0.09, 1.15);
    waves[3] = vec4(-0.88, -0.45, 0.06, 1.65);
    waves[4] = vec4(0.25, -0.97, 0.045, 2.35);
    waves[5] = vec4(0.92, 0.38, 0.03, 3.2);

    float accum = 0.0;
    for (int i = 0; i < 6; i++) {
      if (i >= count) break;
      vec2 dir = normalize(waves[i].xy);
      float amp = waves[i].z * uAmp;
      float k = waves[i].w;
      float omega = (uMode == 2) ? sqrt(9.81 * k) * 0.55 : k * 1.15;
      float phase = dot(dir, xz) * k + t * omega;
      float s = sin(phase);
      float c = cos(phase);
      float steep = (uMode == 2) ? 0.55 : 0.38;
      p.x += dir.x * (steep * amp * c);
      p.z += dir.y * (steep * amp * c);
      p.y += amp * s;
      accum += max(0.0, s) * amp;

      tangent += vec3(
        -dir.x * dir.x * (steep * k * amp * s),
        dir.x * (k * amp * c),
        -dir.x * dir.y * (steep * k * amp * s)
      );
      binormal += vec3(
        -dir.x * dir.y * (steep * k * amp * s),
        dir.y * (k * amp * c),
        -dir.y * dir.y * (steep * k * amp * s)
      );
    }
    crest = smoothstep(0.18 * uAmp, 0.48 * uAmp, accum);
    return p;
  }

  void main() {
    vec3 tangent;
    vec3 binormal;
    float crest;
    vec3 displaced = computeWave(position.xz, uTime, tangent, binormal, crest);
    vNormalDir = normalize(cross(binormal, tangent));
    vec4 wp = modelMatrix * vec4(displaced, 1.0);
    vWorldPos = wp.xyz;
    vFoam = crest;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAG = /* glsl */ `
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uSkyColor;
  uniform vec3 uSunDir;
  varying vec3 vWorldPos;
  varying vec3 vNormalDir;
  varying float vFoam;

  void main() {
    vec3 N = normalize(vNormalDir);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(L + V);

    float ndv = max(dot(N, V), 0.0);
    float fresnel = pow(1.0 - ndv, 4.0);
    float diff = max(dot(N, L), 0.0);
    float spec = pow(max(dot(N, H), 0.0), 72.0);

    vec3 baseWater = mix(uDeepColor, uShallowColor, diff * 0.55 + vFoam * 0.35);
    vec3 reflected = mix(baseWater, uSkyColor, clamp(fresnel * 0.85, 0.0, 0.85));
    vec3 finalCol = reflected + vec3(1.0, 0.96, 0.86) * spec * 1.15;
    finalCol = mix(finalCol, vec3(0.86, 0.95, 1.0), clamp(vFoam * 0.52, 0.0, 0.65));

    // Soft horizon distance fade
    float dist = length(vWorldPos.xz);
    float alpha = 1.0 - smoothstep(14.0, 26.0, dist);
    gl_FragColor = vec4(finalCol, clamp(alpha * 0.92, 0.0, 0.95));
  }
`;

/**
 * Dual-mode animated Ocean Wave Spectrum surface:
 * - Phase 1 (`gerstner`): 4 directional Gerstner waves + Fresnel + specular + crest foam
 * - Phase 2 (`spectral`): 6-wave deep-water dispersion spectrum (omega = sqrt(g*|k|))
 * - Fallback (`simple`): Low-cost sinusoidal ripple for balanced/reduced-motion tiers
 */
export const OceanWaveSurface: React.FC<OceanWaveSurfaceProps> = ({
  mode = 'gerstner',
  segments = 64,
  size = [36, 36],
  position = [0, -1.2, -10],
  deepColor = '#041c32',
  shallowColor = '#0e7490',
  skyColor = '#38bdf8',
  sunDirection = [-0.45, 0.65, -0.6],
  waveAmplitude = 1.0,
  animated = true,
}) => {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(size[0], size[1], segments, segments);
    g.rotateX(-Math.PI / 2);
    return g;
  }, [size[0], size[1], segments]);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uAmp: { value: waveAmplitude },
      uMode: { value: mode === 'spectral' ? 2 : mode === 'gerstner' ? 1 : 0 },
      uDeepColor: { value: new THREE.Color(deepColor) },
      uShallowColor: { value: new THREE.Color(shallowColor) },
      uSkyColor: { value: new THREE.Color(skyColor) },
      uSunDir: { value: new THREE.Vector3(...sunDirection).normalize() },
    }),
    []
  );

  useEffect(() => {
    uniforms.uAmp.value = waveAmplitude;
    uniforms.uMode.value = mode === 'spectral' ? 2 : mode === 'gerstner' ? 1 : 0;
    uniforms.uDeepColor.value.set(deepColor);
    uniforms.uShallowColor.value.set(shallowColor);
    uniforms.uSkyColor.value.set(skyColor);
    uniforms.uSunDir.value.set(...sunDirection).normalize();
  }, [mode, waveAmplitude, deepColor, shallowColor, skyColor, sunDirection, uniforms]);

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

  return (
    <mesh geometry={geo} position={position} name={`ocean_wave_${mode}`}>
      <shaderMaterial
        ref={matRef}
        vertexShader={OCEAN_VERT}
        fragmentShader={OCEAN_FRAG}
        uniforms={uniforms}
        transparent
      />
    </mesh>
  );
};
