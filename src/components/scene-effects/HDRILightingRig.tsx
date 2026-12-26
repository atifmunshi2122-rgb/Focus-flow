import React, { Component } from 'react';
import { ContactShadows, Environment, Lightformer } from '@react-three/drei';
import {
  resolveEnvironmentPreset,
  type EnvironmentPresetId,
} from '../../features/visual-effects/environmentPresets.ts';
import type { VisualQualityProfile } from '../../features/visual-effects/qualityProfiles.ts';

class EnvErrorBoundary extends Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

export interface HDRILightingRigProps {
  presetId: EnvironmentPresetId;
  quality: VisualQualityProfile;
  /** Set false when reusing an existing RoomLightingController directional shadow light. */
  mountLights?: boolean;
  /** Mount ContactShadows grounding disc (Passport hero / showcase pedestal). */
  contactShadows?: boolean;
  contactShadowY?: number;
  contactShadowScale?: number;
  intensityMultiplier?: number;
  rotationYOffset?: number;
  showBackground?: boolean;
}

/**
 * Shared local procedural PMREM HDRI Lighting & Soft Shadow rig.
 * Bakes Lightformer studio panels once into GPU PMREM memory (0 KB network download)
 * and falls back gracefully to calibrated directional/hemisphere lights if unavailable.
 */
export const HDRILightingRig: React.FC<HDRILightingRigProps> = ({
  presetId,
  quality,
  mountLights = true,
  contactShadows = false,
  contactShadowY = -0.02,
  contactShadowScale = 8,
  intensityMultiplier = 1,
  rotationYOffset = 0,
  showBackground = false,
}) => {
  const preset = resolveEnvironmentPreset(presetId);
  const envRes = quality.hdriResolution;
  const envIntensity = preset.environmentIntensity * intensityMultiplier;

  const fallbackLights = (
    <>
      <ambientLight color={preset.ambientColor} intensity={preset.ambientIntensity * 1.45} />
      <hemisphereLight
        args={[preset.hemiSkyColor, preset.hemiGroundColor, preset.hemiIntensity * 1.3]}
      />
    </>
  );

  return (
    <group name={`hdri_rig_${preset.id}`}>
      {envRes > 0 ? (
        <EnvErrorBoundary fallback={fallbackLights}>
          <Environment
            resolution={envRes}
            frames={1}
            background={showBackground}
            environmentIntensity={envIntensity}
            environmentRotation={[0, preset.environmentRotationY + rotationYOffset, 0]}
          >
            {preset.lightformers.map((lf, idx) => (
              <Lightformer
                key={`${preset.id}_lf_${idx}`}
                form={lf.form}
                color={lf.color}
                intensity={lf.intensity}
                position={lf.position}
                rotation={lf.rotation}
                scale={lf.scale}
              />
            ))}
          </Environment>
        </EnvErrorBoundary>
      ) : (
        fallbackLights
      )}

      {mountLights && (
        <>
          <ambientLight
            color={preset.ambientColor}
            intensity={preset.ambientIntensity * intensityMultiplier}
          />
          <hemisphereLight
            args={[
              preset.hemiSkyColor,
              preset.hemiGroundColor,
              preset.hemiIntensity * intensityMultiplier,
            ]}
          />
          <directionalLight
            position={preset.keyLightPosition}
            color={preset.keyLightColor}
            intensity={preset.keyLightIntensity * intensityMultiplier}
            castShadow={quality.shadowMapSize > 0}
            shadow-mapSize-width={Math.max(512, quality.shadowMapSize || 512)}
            shadow-mapSize-height={Math.max(512, quality.shadowMapSize || 512)}
            shadow-radius={Math.max(1, quality.shadowRadius)}
            shadow-bias={-0.0004}
            shadow-normalBias={0.03}
            shadow-camera-near={0.5}
            shadow-camera-far={28}
            shadow-camera-left={-6}
            shadow-camera-right={6}
            shadow-camera-top={6}
            shadow-camera-bottom={-6}
          />
          <directionalLight
            position={preset.rimLightPosition}
            color={preset.rimLightColor}
            intensity={preset.rimLightIntensity * intensityMultiplier}
          />
        </>
      )}

      {contactShadows && quality.useContactShadows && (
        <ContactShadows
          position={[0, contactShadowY, 0]}
          opacity={0.52}
          scale={contactShadowScale}
          blur={2.2}
          far={4.5}
          resolution={quality.contactShadowResolution}
          frames={1}
          color="#020617"
        />
      )}
    </group>
  );
};
