import * as THREE from 'three';

export type EnergyPresetId = 'blue_mana' | 'golden_sovereign' | 'purple_void' | 'red_crimson';

export interface EnergyShaderPreset {
  id: EnergyPresetId;
  primaryColor: string;
  secondaryColor: string;
  fresnelPower: number;
  scanlineDensity: number;
  pulseSpeed: number;
  glitchIntensity: number;
}

export const ENERGY_SHADER_PRESETS: Record<EnergyPresetId, EnergyShaderPreset> = {
  blue_mana: {
    id: 'blue_mana',
    primaryColor: '#38bdf8',
    secondaryColor: '#818cf8',
    fresnelPower: 2.2,
    scanlineDensity: 42,
    pulseSpeed: 1.6,
    glitchIntensity: 0.08,
  },
  golden_sovereign: {
    id: 'golden_sovereign',
    primaryColor: '#fbbf24',
    secondaryColor: '#fef08a',
    fresnelPower: 2.0,
    scanlineDensity: 36,
    pulseSpeed: 1.2,
    glitchIntensity: 0.04,
  },
  purple_void: {
    id: 'purple_void',
    primaryColor: '#a855f7',
    secondaryColor: '#ec4899',
    fresnelPower: 2.5,
    scanlineDensity: 54,
    pulseSpeed: 2.0,
    glitchIntensity: 0.14,
  },
  red_crimson: {
    id: 'red_crimson',
    primaryColor: '#f43f5e',
    secondaryColor: '#fb923c',
    fresnelPower: 2.3,
    scanlineDensity: 48,
    pulseSpeed: 2.2,
    glitchIntensity: 0.12,
  },
};

const HOLOGRAM_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uGlitchIntensity;
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vec3 pos = position;
    float glitchBand = step(0.92, sin(uTime * 7.0 + pos.y * 12.0));
    pos.x += glitchBand * uGlitchIntensity * 0.04 * sin(uTime * 43.0);

    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vWorldPos = worldPos.xyz;
    vec4 mvPos = viewMatrix * worldPos;
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const HOLOGRAM_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uPrimaryColor;
  uniform vec3 uSecondaryColor;
  uniform float uFresnelPower;
  uniform float uScanlineDensity;
  uniform float uPulseSpeed;
  uniform float uDissolveProgress;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    float fresnel = pow(1.0 - abs(dot(normalize(vNormalView), normalize(vViewDir))), uFresnelPower);
    float scanline = 0.5 + 0.5 * sin(vWorldPos.y * uScanlineDensity - uTime * 4.5);
    float sweep = smoothstep(0.0, 0.12, abs(fract(vWorldPos.y * 0.35 - uTime * 0.25) - 0.5));
    float iridescent = 0.5 + 0.5 * sin(uTime * uPulseSpeed + vUv.y * 6.2831);

    // Noise-based dissolve & activation edge glow
    float n = hash21(floor(vUv * 48.0));
    if (uDissolveProgress > 0.001 && n < uDissolveProgress) {
      discard;
    }
    float dissolveEdge = uDissolveProgress > 0.001
      ? smoothstep(uDissolveProgress + 0.08, uDissolveProgress, n)
      : 0.0;

    vec3 baseCol = mix(uPrimaryColor, uSecondaryColor, iridescent * 0.65 + (1.0 - sweep) * 0.35);
    vec3 finalCol = baseCol * (0.55 + fresnel * 1.45) + vec3(1.0, 0.95, 0.8) * dissolveEdge * 1.2;
    float alpha = clamp((fresnel * 0.78 + 0.18) * (0.72 + 0.28 * scanline) * uOpacity, 0.0, 0.95);

    gl_FragColor = vec4(finalCol, alpha);
  }
`;

export function createHologramShaderMaterial(
  presetId: EnergyPresetId = 'blue_mana',
  options?: { dissolveProgress?: number; opacity?: number }
): THREE.ShaderMaterial | null {
  try {
    const preset = ENERGY_SHADER_PRESETS[presetId] ?? ENERGY_SHADER_PRESETS.blue_mana;
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPrimaryColor: { value: new THREE.Color(preset.primaryColor) },
        uSecondaryColor: { value: new THREE.Color(preset.secondaryColor) },
        uFresnelPower: { value: preset.fresnelPower },
        uScanlineDensity: { value: preset.scanlineDensity },
        uPulseSpeed: { value: preset.pulseSpeed },
        uGlitchIntensity: { value: preset.glitchIntensity },
        uDissolveProgress: { value: Math.max(0, Math.min(1, options?.dissolveProgress ?? 0)) },
        uOpacity: { value: Math.max(0, Math.min(1, options?.opacity ?? 0.82)) },
      },
      vertexShader: HOLOGRAM_VERT,
      fragmentShader: HOLOGRAM_FRAG,
    });
  } catch {
    return null;
  }
}

export function updateShaderTimeAndDissolve(
  mat: THREE.ShaderMaterial | null | undefined,
  elapsedTime: number,
  dissolveProgress?: number
): void {
  if (!mat?.uniforms) return;
  if (mat.uniforms.uTime) mat.uniforms.uTime.value = elapsedTime;
  if (dissolveProgress !== undefined && mat.uniforms.uDissolveProgress) {
    mat.uniforms.uDissolveProgress.value = Math.max(0, Math.min(1, dissolveProgress));
  }
}
