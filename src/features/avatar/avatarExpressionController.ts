/**
 * FocusFlow Avatar Studio — Facial Blendshapes, Eye Tracking & Hair Spring-Bone Controller
 *
 * Strictly capability-driven:
 * - Morph targets are driven ONLY from discovered `mesh.morphTargetDictionary` entries.
 * - Eye tracking applies anatomically clamped micro-offsets to separate eye meshes
 *   (EyeIris / EyePupil / EyeCatchlight) relative to cached rest positions so eyes never
 *   displace outside the sclera, and pauses completely when invisible or off.
 * - Hair spring-bone motion runs ONLY on actual hair bones if present in the GLB.
 */

import * as THREE from 'three';
import type { AvatarModelCapabilities } from './avatarCapabilities.ts';
import type { EyeGazeMode, FacialExpressionId } from './avatar-catalog.ts';

export interface ExpressionRuntimeState {
  blinkTimer: number;
  nextBlinkAt: number;
  gazeX: number;
  gazeY: number;
  prevHeadYaw: number;
  hairSpringVel: number;
  hairSpringAngle: number;
}

export function createExpressionRuntimeState(): ExpressionRuntimeState {
  return {
    blinkTimer: 0,
    nextBlinkAt: 2.8,
    gazeX: 0,
    gazeY: 0,
    prevHeadYaw: 0,
    hairSpringVel: 0,
    hairSpringAngle: 0,
  };
}

export interface AvatarExpressionUpdateInput {
  root: THREE.Object3D;
  capabilities: AvatarModelCapabilities;
  state: ExpressionRuntimeState;
  expression: FacialExpressionId;
  gazeMode: EyeGazeMode;
  cameraPosition?: THREE.Vector3;
  elapsedTime: number;
  deltaSeconds: number;
  visible?: boolean;
  reducedMotion?: boolean;
}

const MAX_EYE_OFFSET_X = 0.0032;
const MAX_EYE_OFFSET_Y = 0.0018;

/**
 * Updates morph targets (if supported), anatomically clamped eye tracking,
 * and hair spring bones (only if real hair bones exist).
 */
export function updateAvatarExpressionsAndGaze({
  root,
  capabilities,
  state,
  expression,
  gazeMode,
  cameraPosition,
  elapsedTime: t,
  deltaSeconds,
  visible = true,
  reducedMotion = false,
}: AvatarExpressionUpdateInput): void {
  if (!visible) return;

  const dt = Math.min(0.05, Math.max(0.001, deltaSeconds));
  const lerpAlpha = Math.min(1, dt * 8);

  // 1. Facial Blendshapes (ONLY when the GLB actually contains morph targets)
  if (capabilities.morphTargets.supported) {
    state.blinkTimer += dt;
    let blinkWeight = 0;
    if (!reducedMotion && state.blinkTimer >= state.nextBlinkAt) {
      const phase = (state.blinkTimer - state.nextBlinkAt) / 0.16;
      if (phase >= 1) {
        state.blinkTimer = 0;
        state.nextBlinkAt = 2.6 + ((Math.sin(t * 13.7) + 1) * 1.4);
      } else {
        blinkWeight = Math.sin(phase * Math.PI);
      }
    }

    const exprMap = capabilities.morphTargets.expressions;
    const activeMorphName = expression === 'neutral' ? undefined : exprMap[expression];
    const blinkMorphName = exprMap.blink;

    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.morphTargetDictionary || !mesh.morphTargetInfluences) return;
      for (const [name, idx] of Object.entries(mesh.morphTargetDictionary)) {
        let target = 0;
        if (name === blinkMorphName) {
          target = blinkWeight;
        } else if (name === activeMorphName) {
          target =
            expression === 'talking' && !reducedMotion
              ? 0.25 + Math.abs(Math.sin(t * 7.5)) * 0.45
              : 0.72;
        }
        mesh.morphTargetInfluences[idx] = THREE.MathUtils.lerp(
          mesh.morphTargetInfluences[idx] ?? 0,
          target,
          lerpAlpha
        );
      }
    });
  }

  // 2. Eye Tracking (anatomically clamped micro-offset on separate iris/pupil/catchlight meshes)
  if (capabilities.supportsEyeTracking === 'eye_meshes') {
    let targetGazeX = 0;
    let targetGazeY = 0;

    if (gazeMode === 'off' || reducedMotion) {
      targetGazeX = 0;
      targetGazeY = 0;
    } else if (gazeMode === 'camera' && cameraPosition) {
      // Smooth subtle camera gaze clamped to anatomical range
      targetGazeX = THREE.MathUtils.clamp(cameraPosition.x * 0.0012, -MAX_EYE_OFFSET_X, MAX_EYE_OFFSET_X);
      targetGazeY = THREE.MathUtils.clamp((cameraPosition.y - 0.3) * 0.0009, -MAX_EYE_OFFSET_Y, MAX_EYE_OFFSET_Y);
    } else if (gazeMode === 'study') {
      targetGazeX = Math.sin(t * 0.7) * (MAX_EYE_OFFSET_X * 0.45);
      targetGazeY = -MAX_EYE_OFFSET_Y * 0.65;
    } else {
      // 'idle' natural slow gaze variation (no rapid jitter)
      targetGazeX = Math.sin(t * 0.42) * (MAX_EYE_OFFSET_X * 0.55);
      targetGazeY = Math.cos(t * 0.31) * (MAX_EYE_OFFSET_Y * 0.4);
    }

    state.gazeX = THREE.MathUtils.lerp(state.gazeX, targetGazeX, lerpAlpha * 0.7);
    state.gazeY = THREE.MathUtils.lerp(state.gazeY, targetGazeY, lerpAlpha * 0.7);

    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const role = mesh.userData.__ffMaterialRole as string | undefined;
      if (role !== 'eye_iris' && role !== 'eye_iris_inner' && role !== 'eye_pupil' && role !== 'eye_catchlight') {
        return;
      }
      if (!mesh.userData.__ffRestPosition) {
        mesh.userData.__ffRestPosition = mesh.position.clone();
      }
      const rest = mesh.userData.__ffRestPosition as THREE.Vector3;
      const catchFactor = role === 'eye_catchlight' ? 0.65 : 1;
      mesh.position.x = rest.x + state.gazeX * catchFactor;
      mesh.position.y = rest.y + state.gazeY * catchFactor;
    });
  }

  // 3. Hair Spring-Bone Physics (ONLY if actual hair bones exist in the GLB)
  if (capabilities.hasHairBones && !reducedMotion) {
    const headYaw = capabilities.rig.bones.head?.rotation.y ?? 0;
    const headVel = (headYaw - state.prevHeadYaw) / dt;
    state.prevHeadYaw = headYaw;

    // Damped spring equation
    const stiffness = 26;
    const damping = 6.5;
    const idleBreeze = Math.sin(t * 1.6) * 0.03;
    const targetAngle = THREE.MathUtils.clamp(-headVel * 0.08 + idleBreeze, -0.22, 0.22);
    const accel = (targetAngle - state.hairSpringAngle) * stiffness - state.hairSpringVel * damping;
    state.hairSpringVel += accel * dt;
    state.hairSpringAngle = THREE.MathUtils.clamp(
      state.hairSpringAngle + state.hairSpringVel * dt,
      -0.26,
      0.26
    );

    for (const boneName of capabilities.hairBoneNames) {
      const hairBone = root.getObjectByName(boneName);
      if (hairBone) {
        hairBone.rotation.z = THREE.MathUtils.lerp(hairBone.rotation.z, state.hairSpringAngle, lerpAlpha);
        hairBone.rotation.x = THREE.MathUtils.lerp(
          hairBone.rotation.x,
          Math.abs(state.hairSpringAngle) * 0.35,
          lerpAlpha
        );
      }
    }
  }
}
