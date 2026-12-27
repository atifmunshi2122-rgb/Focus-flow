import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';

export type PassportCameraTarget = {
  position: [number, number, number];
  lookAt: [number, number, number];
};

export interface Passport3DCameraControllerProps {
  /** Active target pose to smoothly interpolate toward when changed. */
  target?: PassportCameraTarget;
  /** Allow subtle pointer parallax when not dragging. */
  enableParallax?: boolean;
  /** Allow user drag/rotate via OrbitControls. */
  enableOrbit?: boolean;
  /** Enable zoom with safe min/max clamps. */
  enableZoom?: boolean;
  minDistance?: number;
  maxDistance?: number;
  maxPolarAngle?: number;
  minPolarAngle?: number;
  reducedMotion?: boolean;
  /** Increment to force a smooth reset back to target. */
  resetSeq?: number;
}

/**
 * Shared camera controller for all Achievement Passport 3D chambers.
 * Supports smooth focus transitions, pointer parallax, clamped orbit drag,
 * and reduced-motion instant snaps without hijacking page scroll.
 */
export const Passport3DCameraController: React.FC<Passport3DCameraControllerProps> = ({
  target,
  enableParallax = true,
  enableOrbit = true,
  enableZoom = false,
  minDistance = 2.6,
  maxDistance = 12,
  minPolarAngle = Math.PI * 0.22,
  maxPolarAngle = Math.PI * 0.56,
  reducedMotion = false,
  resetSeq = 0,
}) => {
  const { camera, pointer } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const desiredPos = useRef(new THREE.Vector3(0, 1.2, 6.2));
  const desiredLook = useRef(new THREE.Vector3(0, 0.3, 0));
  const transitioning = useRef(false);
  const isUserDragging = useRef(false);

  const tx = target?.position[0] ?? 0;
  const ty = target?.position[1] ?? 1.2;
  const tz = target?.position[2] ?? 6.2;
  const lx = target?.lookAt[0] ?? 0;
  const ly = target?.lookAt[1] ?? 0.3;
  const lz = target?.lookAt[2] ?? 0;

  useEffect(() => {
    desiredPos.current.set(tx, ty, tz);
    desiredLook.current.set(lx, ly, lz);

    if (reducedMotion) {
      camera.position.copy(desiredPos.current);
      if (controlsRef.current) {
        controlsRef.current.target.copy(desiredLook.current);
        controlsRef.current.update();
      } else {
        camera.lookAt(desiredLook.current);
      }
      transitioning.current = false;
      return;
    }

    transitioning.current = true;
  }, [tx, ty, tz, lx, ly, lz, resetSeq, reducedMotion, camera]);

  useFrame((_, delta) => {
    if (reducedMotion) return;
    const dt = Math.min(0.05, delta);
    const lerpAlpha = 1 - Math.exp(-dt * 4.2);

    if (transitioning.current && !isUserDragging.current) {
      camera.position.lerp(desiredPos.current, lerpAlpha);
      if (controlsRef.current) {
        controlsRef.current.target.lerp(desiredLook.current, lerpAlpha);
        controlsRef.current.update();
      } else {
        camera.lookAt(desiredLook.current);
      }

      if (camera.position.distanceTo(desiredPos.current) < 0.03) {
        transitioning.current = false;
      }
      return;
    }

    if (enableParallax && !isUserDragging.current && !enableOrbit) {
      const px = tx + pointer.x * 0.42;
      const py = ty + pointer.y * 0.22;
      camera.position.x = THREE.MathUtils.lerp(camera.position.x, px, dt * 2.4);
      camera.position.y = THREE.MathUtils.lerp(camera.position.y, py, dt * 2.4);
      camera.lookAt(desiredLook.current);
    }
  });

  if (!enableOrbit) {
    return null;
  }

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping={!reducedMotion}
      dampingFactor={0.06}
      enablePan={false}
      enableZoom={enableZoom}
      minDistance={minDistance}
      maxDistance={maxDistance}
      minPolarAngle={minPolarAngle}
      maxPolarAngle={maxPolarAngle}
      onStart={() => {
        isUserDragging.current = true;
        transitioning.current = false;
      }}
      onEnd={() => {
        isUserDragging.current = false;
      }}
    />
  );
};
