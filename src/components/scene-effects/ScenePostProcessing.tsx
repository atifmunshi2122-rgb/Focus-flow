import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SSRPass } from 'three/examples/jsm/postprocessing/SSRPass.js';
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
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = texel.rgb * uExposure;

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
}: ScenePostProcessingProps) {
  const { gl, scene, camera, size } = useThree();
  const gradePassRef = useRef<ShaderPass | null>(null);
  const composerActive = quality.postProcessingEnabled && quality.colorGradingEnabled;
  const ssrActive = Boolean(allowSsr && quality.ssrEnabled && composerActive);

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

      const gradePass = new ShaderPass(COLOR_GRADING_SHADER);
      gradePassRef.current = gradePass;
      comp.addPass(gradePass);
      comp.addPass(new OutputPass());
      return comp;
    } catch {
      return null;
    }
  }, [gl, scene, camera, composerActive, ssrActive]);

  useEffect(() => {
    if (!composer) return;
    composer.setPixelRatio(Math.min(gl.getPixelRatio(), quality.dpr[1]));
    composer.setSize(size.width, size.height);
  }, [composer, gl, size.width, size.height, quality.dpr]);

  useEffect(() => {
    const pass = gradePassRef.current;
    if (!pass) return;
    pass.uniforms.uExposure.value = exposure;
    pass.uniforms.uContrast.value = contrast;
    pass.uniforms.uSaturation.value = saturation;
    pass.uniforms.uTemperature.value = temperature;
    pass.uniforms.uTintColor.value.set(tintHex);
    pass.uniforms.uTintStrength.value = tintStrength;
  }, [exposure, contrast, saturation, temperature, tintHex, tintStrength, composer]);

  useEffect(() => {
    return () => {
      if (composer) {
        composer.dispose();
      }
      gradePassRef.current = null;
    };
  }, [composer]);

  useFrame(() => {
    if (composer) {
      composer.render();
    }
  }, composer ? 1 : 0);

  return null;
}
