import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SSRPass } from 'three/examples/jsm/postprocessing/SSRPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { VisualQualityProfile } from '../../features/visual-effects/qualityProfiles.ts';

export interface ScenePostProcessingProps {
  quality: VisualQualityProfile;
  exposure: number;
  contrast: number;
  saturation: number;
  temperature: number;
  tintHex?: string;
  tintStrength?: number;
  /** Opt-in real Three.js SSRPass when quality.ssrEnabled && WebGL2 capable */
  allowSsr?: boolean;
  /** Opt-in selective UnrealBloomPass when quality.postProcessingEnabled */
  bloomEnabled?: boolean;
  bloomStrength?: number;
  bloomRadius?: number;
  bloomThreshold?: number;
  vignetteStrength?: number;
  chromaticAberration?: number;
  filmGrain?: number;
}

const COLOR_GRADING_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uExposure: { value: 1.0 },
    uContrast: { value: 1.0 },
    uSaturation: { value: 1.0 },
    uTemperature: { value: 0.0 },
    uTintColor: { value: new THREE.Color('#ffffff') },
    uTintStrength: { value: 0.0 },
    uVignetteStrength: { value: 0.0 },
    uChromaticAberration: { value: 0.0 },
    uFilmGrain: { value: 0.0 },
    uTime: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uExposure;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uTemperature;
    uniform vec3 uTintColor;
    uniform float uTintStrength;
    uniform float uVignetteStrength;
    uniform float uChromaticAberration;
    uniform float uFilmGrain;
    uniform float uTime;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - 0.5;
      vec3 col;
      vec4 texel = texture2D(tDiffuse, vUv);
      if (uChromaticAberration > 0.0001) {
        vec2 offset = centered * uChromaticAberration;
        col.r = texture2D(tDiffuse, vUv + offset).r;
        col.g = texel.g;
        col.b = texture2D(tDiffuse, vUv - offset).b;
      } else {
        col = texel.rgb;
      }
      col *= uExposure;

      // Temperature balance (warm/cool split without touching global page CSS/text)
      col.r *= (1.0 + uTemperature * 0.12);
      col.b *= (1.0 - uTemperature * 0.12);

      // Contrast around mid-gray
      col = (col - 0.5) * uContrast + 0.5;

      // Saturation luminance mix
      float luma = dot(max(col, vec3(0.0)), vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);

      // Subtle world accent grading tint
      col = mix(col, col * uTintColor * 1.15, clamp(uTintStrength, 0.0, 0.25));

      // Optional subtle vignette
      if (uVignetteStrength > 0.001) {
        float dist = length(centered);
        float vig = smoothstep(0.35, 0.9, dist);
        col *= (1.0 - vig * clamp(uVignetteStrength, 0.0, 0.5));
      }

      // Optional subtle film grain
      if (uFilmGrain > 0.001) {
        float noise = fract(sin(dot(vUv * 100.0 + uTime, vec2(12.9898, 78.233))) * 43758.5453);
        col += (noise - 0.5) * clamp(uFilmGrain, 0.0, 0.05);
      }

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), texel.a);
    }
  `,
};

/**
 * Strictly 3D-scoped Colour Grading + optional genuine Three.js `SSRPass` pipeline.
 * Never applies global CSS filters to text, QR codes, or UI chrome.
 * Gracefully falls back to native R3F rendering on low/balanced/reduced-motion tiers
 * or if EffectComposer/SSRPass initialization fails on constrained GPUs.
 */
export function ScenePostProcessing({
  quality,
  exposure,
  contrast,
  saturation,
  temperature,
  tintHex = '#ffffff',
  tintStrength = 0,
  allowSsr = false,
  bloomEnabled = false,
  bloomStrength = 0.3,
  bloomRadius = 0.45,
  bloomThreshold = 0.85,
  vignetteStrength = 0,
  chromaticAberration = 0,
  filmGrain = 0,
}: ScenePostProcessingProps) {
  const { gl, scene, camera, size } = useThree();
  const gradePassRef = useRef<ShaderPass | null>(null);
  const bloomPassRef = useRef<UnrealBloomPass | null>(null);
  const composerActive = quality.postProcessingEnabled && quality.colorGradingEnabled;
  const ssrActive = Boolean(allowSsr && quality.ssrEnabled && composerActive);
  const bloomActive = Boolean(bloomEnabled && composerActive);

  const composer = useMemo(() => {
    if (!composerActive) return null;
    try {
      const comp = new EffectComposer(gl);
      comp.addPass(new RenderPass(scene, camera));

      if (ssrActive) {
        try {
          const ssrPass = new SSRPass({
            renderer: gl,
            scene,
            camera,
            width: Math.max(1, Math.floor(size.width * 0.5)),
            height: Math.max(1, Math.floor(size.height * 0.5)),
            groundReflector: null,
            selects: null,
          });
          ssrPass.opacity = 0.28;
          ssrPass.maxDistance = 6;
          ssrPass.thickness = 0.08;
          ssrPass.resolutionScale = 0.5;
          comp.addPass(ssrPass);
        } catch {
          // Safe fallback: skip SSRPass cleanly and retain planar reflection + grading
        }
      }

      if (bloomActive) {
        try {
          const bloomPass = new UnrealBloomPass(
            new THREE.Vector2(Math.max(1, size.width), Math.max(1, size.height)),
            bloomStrength,
            bloomRadius,
            bloomThreshold
          );
          bloomPassRef.current = bloomPass;
          comp.addPass(bloomPass);
        } catch {
          bloomPassRef.current = null;
        }
      } else {
        bloomPassRef.current = null;
      }

      const gradePass = new ShaderPass(COLOR_GRADING_SHADER);
      gradePassRef.current = gradePass;
      comp.addPass(gradePass);
      comp.addPass(new OutputPass());
      return comp;
    } catch {
      return null;
    }
  }, [gl, scene, camera, composerActive, ssrActive, bloomActive]);

  useEffect(() => {
    if (!composer) return;
    composer.setPixelRatio(Math.min(gl.getPixelRatio(), quality.dpr[1]));
    composer.setSize(size.width, size.height);
    if (bloomPassRef.current) {
      bloomPassRef.current.strength = bloomStrength;
      bloomPassRef.current.radius = bloomRadius;
      bloomPassRef.current.threshold = bloomThreshold;
    }
  }, [composer, gl, size.width, size.height, quality.dpr, bloomStrength, bloomRadius, bloomThreshold]);

  useEffect(() => {
    const pass = gradePassRef.current;
    if (!pass) return;
    pass.uniforms.uExposure.value = exposure;
    pass.uniforms.uContrast.value = contrast;
    pass.uniforms.uSaturation.value = saturation;
    pass.uniforms.uTemperature.value = temperature;
    pass.uniforms.uTintColor.value.set(tintHex);
    pass.uniforms.uTintStrength.value = tintStrength;
    pass.uniforms.uVignetteStrength.value = vignetteStrength;
    pass.uniforms.uChromaticAberration.value = chromaticAberration;
    pass.uniforms.uFilmGrain.value = filmGrain;
  }, [
    exposure,
    contrast,
    saturation,
    temperature,
    tintHex,
    tintStrength,
    vignetteStrength,
    chromaticAberration,
    filmGrain,
    composer,
  ]);

  useEffect(() => {
    return () => {
      if (bloomPassRef.current) {
        bloomPassRef.current.dispose();
        bloomPassRef.current = null;
      }
      if (composer) {
        composer.dispose();
      }
      gradePassRef.current = null;
    };
  }, [composer]);

  useFrame((state) => {
    if (gradePassRef.current) {
      gradePassRef.current.uniforms.uTime.value = state.clock.elapsedTime;
    }
    if (composer) {
      composer.render();
    }
  }, composer ? 1 : 0);

  return null;
}
