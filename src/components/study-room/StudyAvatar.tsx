import React, { Component, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Group } from 'three';
import { Html, useAnimations, useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { SkeletonUtils } from 'three-stdlib';
import {
  EMOTE_META,
  type AvatarEmote,
  type AvatarEmoteEvent,
  type StudyActivity,
} from '../../features/study-room/types.ts';
import { useStudyAvatarAnimation } from '../../features/study-room/useStudyAvatarAnimation.ts';
import {
  applyHumanoidProceduralPose,
  inspectRigCapabilities,
  type ProceduralPoseActivity,
  type RigCapabilities,
} from '../../features/study-room/humanoidRigController.ts';
import {
  applyAvatarMaterialCustomization,
  disposeClonedAvatarMaterials,
  inferMaterialProfile,
} from '../../features/avatar/avatarMaterialService.ts';
import type { UserAvatarCustomization } from '../../features/avatar/avatar-catalog.ts';
import './StudyAvatar.css';

export type { StudyActivity };

type Vector3Tuple = [number, number, number];

export type StudyAvatarActivity = ProceduralPoseActivity;

export interface StudyAvatarProps {
  modelUrl: string;
  name: string;
  activity?: StudyAvatarActivity;
  position?: Vector3Tuple;
  rotation?: Vector3Tuple;
  scale?: number;
  modelPosition?: Vector3Tuple;
  nameplateHeight?: number;
  showNameplate?: boolean;
  poseMode?: 'standing' | 'seated' | 'sleeping';
  animationOverrides?: Partial<Record<StudyActivity, string>>;
  customization?: UserAvatarCustomization;
  isLive?: boolean;
  isSelected?: boolean;
  subtitle?: string;
  speechBubble?: string | null;
  moodBadge?: string | null;
  emoteEvent?: AvatarEmoteEvent | null;
  onSelect?: () => void;
  onRigInspected?: (capabilities: RigCapabilities) => void;
  onLoadError?: (errorMessage: string) => void;
}

interface AvatarErrorBoundaryProps {
  modelUrl: string;
  name: string;
  position: Vector3Tuple;
  nameplateHeight: number;
  isLive?: boolean;
  subtitle?: string;
  onLoadError?: (errorMessage: string) => void;
  children: React.ReactNode;
}

interface AvatarErrorBoundaryState {
  hasError: boolean;
}

class AvatarErrorBoundary extends Component<AvatarErrorBoundaryProps, AvatarErrorBoundaryState> {
  state: AvatarErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): AvatarErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('[StudyAvatar] Failed to load GLB model:', this.props.modelUrl, error, info);
    const message = error instanceof Error ? error.message : String(error || 'Failed to load GLB model');
    this.props.onLoadError?.(message);
  }

  render() {
    if (this.state.hasError) {
      return (
        <group position={this.props.position}>
          <Html position={[0, this.props.nameplateHeight * 0.55, 0]} center zIndexRange={[20, 0]}>
            <div className="flex flex-col items-center gap-1.5 pointer-events-none">
              <div className="avatar-fallback">{this.props.name.slice(0, 1).toUpperCase()}</div>
              <div className={`avatar-nameplate ${this.props.isLive ? 'avatar-nameplate--live' : ''}`}>
                <div className="avatar-nameplate-row">
                  <span
                    className={`avatar-online-dot ${
                      this.props.isLive ? 'avatar-online-dot--live' : 'avatar-online-dot--idle'
                    }`}
                  />
                  <span>{this.props.name}</span>
                </div>
                <span className="avatar-nameplate-sub text-amber-300">
                  {this.props.subtitle || '3D model unavailable'}
                </span>
              </div>
            </div>
          </Html>
        </group>
      );
    }
    return this.props.children;
  }
}

function StudyAvatarMesh({
  modelUrl,
  name,
  activity = 'idle',
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = 1,
  modelPosition = [0, 0, 0],
  nameplateHeight = 1.65,
  showNameplate = true,
  poseMode = 'standing',
  animationOverrides,
  customization,
  isLive = false,
  isSelected = false,
  subtitle,
  speechBubble = null,
  moodBadge = null,
  emoteEvent = null,
  onSelect,
  onRigInspected,
}: StudyAvatarProps) {
  const rootRef = useRef<Group>(null!);
  const modelGroupRef = useRef<Group>(null!);
  const seenEmotesRef = useRef<Set<string>>(new Set());
  const [activeEmote, setActiveEmote] = useState<AvatarEmote | null>(null);

  const { scene, animations } = useGLTF(modelUrl);

  // Clone models safely so multiple users can share the same cached GLB without sharing skeleton or material state.
  const clonedScene = useMemo(() => SkeletonUtils.clone(scene) as THREE.Group, [scene]);
  const rigCapabilities = useMemo(() => inspectRigCapabilities(clonedScene), [clonedScene]);

  useEffect(() => {
    onRigInspected?.(rigCapabilities);
  }, [rigCapabilities, onRigInspected]);

  // Apply anime lighting material enhancements, user-specific colors & accessories onto cloned scene
  useEffect(() => {
    const profileId = inferMaterialProfile(modelUrl);
    applyAvatarMaterialCustomization(clonedScene, profileId, customization);

    // Attach optional 3D accessories onto Head (supports both Bone in rigged GLB and Mesh in unrigged GLB)
    const headObj = clonedScene.getObjectByName('Head');
    if (headObj) {
      const prevAcc = headObj.getObjectByName('CustomAccessories');
      if (prevAcc) headObj.remove(prevAcc);

      const accList = customization?.accessories || [];
      if (accList.length > 0) {
        const accGroup = new THREE.Group();
        accGroup.name = 'CustomAccessories';

        // Compute head anchor offset: for Mesh heads (unrigged), geometry vertices live in world space
        let anchorX = 0;
        let anchorY = 0.115;
        let anchorZ = 0.135;
        let headRadius = 0.155;
        if ((headObj as THREE.Mesh).isMesh) {
          const box = new THREE.Box3().setFromObject(headObj);
          const center = new THREE.Vector3();
          const size = new THREE.Vector3();
          box.getCenter(center);
          box.getSize(size);
          headObj.worldToLocal(center);
          anchorX = center.x;
          anchorY = center.y + size.y * 0.04;
          anchorZ = center.z + size.z * 0.46;
          headRadius = Math.max(0.12, size.x * 0.52);
        }

        if (accList.includes('glasses')) {
          const frameMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.7, roughness: 0.25 });
          [-0.046, 0.046].forEach((lx) => {
            const lens = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0038, 8, 18), frameMat);
            lens.position.set(anchorX + lx, anchorY, anchorZ);
            accGroup.add(lens);
          });
          const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.004, 0.004), frameMat);
          bridge.position.set(anchorX, anchorY, anchorZ + 0.003);
          accGroup.add(bridge);
        }

        if (accList.includes('headphones')) {
          const hpMat = new THREE.MeshStandardMaterial({ color: '#6366f1', metalness: 0.5, roughness: 0.3 });
          const band = new THREE.Mesh(new THREE.TorusGeometry(headRadius, 0.011, 10, 24, Math.PI), hpMat);
          band.position.set(anchorX, anchorY + 0.015, anchorZ - headRadius * 0.85);
          accGroup.add(band);
          [-headRadius, headRadius].forEach((ex) => {
            const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.022, 14), hpMat);
            cup.rotation.z = Math.PI / 2;
            cup.position.set(anchorX + ex, anchorY - 0.005, anchorZ - headRadius * 0.85);
            accGroup.add(cup);
          });
        }

        if (accList.includes('ribbon')) {
          const ribbonMat = new THREE.MeshStandardMaterial({ color: '#f43f5e', roughness: 0.4, metalness: 0.1 });
          const knot = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 10), ribbonMat);
          knot.position.set(anchorX + headRadius * 0.58, anchorY + headRadius * 0.72, anchorZ - headRadius * 0.55);
          accGroup.add(knot);
          [-1, 1].forEach((side) => {
            const wing = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.055, 8), ribbonMat);
            wing.rotation.z = side * 1.15;
            wing.position.set(
              anchorX + headRadius * 0.58 + side * 0.026,
              anchorY + headRadius * 0.72,
              anchorZ - headRadius * 0.55
            );
            accGroup.add(wing);
          });
        }

        if (accList.includes('cat_ears')) {
          const outerMat = new THREE.MeshStandardMaterial({
            color: customization?.hairColor || '#1e293b',
            roughness: 0.45,
          });
          const innerMat = new THREE.MeshStandardMaterial({ color: '#fda4af', roughness: 0.5 });
          [-1, 1].forEach((side) => {
            const ear = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.085, 4), outerMat);
            ear.position.set(anchorX + side * headRadius * 0.56, anchorY + headRadius * 0.92, anchorZ - headRadius * 0.65);
            ear.rotation.z = -side * 0.28;
            ear.rotation.y = side * 0.25;
            accGroup.add(ear);
            const inner = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.055, 4), innerMat);
            inner.position.set(anchorX + side * headRadius * 0.56, anchorY + headRadius * 0.91, anchorZ - headRadius * 0.61);
            inner.rotation.z = -side * 0.28;
            accGroup.add(inner);
          });
        }

        if (accList.includes('beanie')) {
          const beanieColor = customization?.outfitPrimary || customization?.outfitColor || '#334155';
          const beanieMat = new THREE.MeshStandardMaterial({ color: beanieColor, roughness: 0.82 });
          const dome = new THREE.Mesh(
            new THREE.SphereGeometry(headRadius * 1.04, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
            beanieMat
          );
          dome.position.set(anchorX, anchorY + 0.02, anchorZ - headRadius * 0.82);
          accGroup.add(dome);
          const cuff = new THREE.Mesh(new THREE.TorusGeometry(headRadius * 1.03, 0.02, 8, 24), beanieMat);
          cuff.rotation.x = Math.PI / 2;
          cuff.position.set(anchorX, anchorY + 0.025, anchorZ - headRadius * 0.82);
          accGroup.add(cuff);
        }

        if (accList.includes('halo')) {
          const haloMat = new THREE.MeshStandardMaterial({
            color: '#fbbf24',
            emissive: '#f59e0b',
            emissiveIntensity: 1.4,
            metalness: 0.6,
            roughness: 0.2,
          });
          const halo = new THREE.Mesh(new THREE.TorusGeometry(headRadius * 0.82, 0.011, 10, 32), haloMat);
          halo.rotation.x = Math.PI / 2;
          halo.position.set(anchorX, anchorY + headRadius * 1.38, anchorZ - headRadius * 0.8);
          accGroup.add(halo);
        }

        headObj.add(accGroup);
      }
    }

    return () => {
      disposeClonedAvatarMaterials(clonedScene);
    };
  }, [clonedScene, modelUrl, customization]);

  const { actions, names } = useAnimations(animations, rootRef);

  // One-time emote deduplication: never replay the same event ID on snapshot re-emits
  useEffect(() => {
    if (!emoteEvent || !emoteEvent.id) return;
    if (seenEmotesRef.current.has(emoteEvent.id)) return;
    seenEmotesRef.current.add(emoteEvent.id);

    setActiveEmote(emoteEvent.type);
    const timer = setTimeout(() => {
      setActiveEmote((curr) => (curr === emoteEvent.type ? null : curr));
    }, 3200);

    return () => clearTimeout(timer);
  }, [emoteEvent]);

  const clipActivity: StudyActivity =
    activity === 'walking' || activity === 'standing'
      ? 'idle'
      : activity === 'sleeping' || activity === 'eating' || activity === 'coffee' || activity === 'freshening_up'
      ? 'break'
      : activity;

  // Never let baked GLB sitting clips block procedural seated/sleeping/walking/home poses
  const forceProceduralPose =
    Boolean(activeEmote) ||
    poseMode === 'seated' ||
    poseMode === 'sleeping' ||
    activity === 'walking' ||
    activity === 'standing' ||
    activity === 'sleeping' ||
    activity === 'eating' ||
    activity === 'coffee' ||
    activity === 'freshening_up';

  const { animationName } = useStudyAvatarAnimation({
    actions,
    names,
    activity: clipActivity,
    preferredAnimation: animationOverrides?.[clipActivity],
    activeEmote,
    enabled: !forceProceduralPose,
  });

  // Reusable rig-capability-aware animation controller
  useFrame(({ clock }, delta) => {
    if (!modelGroupRef.current) return;
    if (animationName && !forceProceduralPose) {
      modelGroupRef.current.position.y = modelPosition[1];
      modelGroupRef.current.rotation.x = 0;
      modelGroupRef.current.rotation.z = 0;
      return;
    }
    applyHumanoidProceduralPose({
      modelGroup: modelGroupRef.current,
      basePositionY: modelPosition[1],
      capabilities: rigCapabilities,
      activity,
      poseMode,
      activeEmote,
      elapsedTime: clock.getElapsedTime(),
      deltaSeconds: delta,
    });
  });

  const emoteMeta = activeEmote ? EMOTE_META[activeEmote] : null;
  const isSleeping = poseMode === 'sleeping' || activity === 'sleeping';

  return (
    <group
      ref={rootRef}
      position={position}
      rotation={rotation}
      scale={scale}
      onClick={(e) => {
        if (onSelect) {
          e.stopPropagation();
          onSelect();
        }
      }}
    >
      <group ref={modelGroupRef} position={modelPosition}>
        <primitive object={clonedScene} />
      </group>

      {/* Subtle Luminous Focus Aura Ring beneath feet when actively focusing */}
      {isLive && poseMode !== 'sleeping' && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
          <ringGeometry args={[0.36, 0.44, 36]} />
          <meshBasicMaterial
            color={isSelected ? '#38bdf8' : '#818cf8'}
            transparent
            opacity={0.42}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}

      {showNameplate && (
        <Html position={[0, nameplateHeight, 0]} center zIndexRange={[20, 0]}>
          <div className="flex flex-col items-center pointer-events-none gap-1">
            {isSleeping && !emoteMeta && (
              <div className="avatar-sleeping-zzz">
                <span>💤</span>
                <span>Zzz...</span>
              </div>
            )}
            {emoteMeta && (
              <div className="avatar-emote-burst">
                <span>{emoteMeta.icon}</span>
                <span>{emoteMeta.label}</span>
              </div>
            )}
            {!emoteMeta && !isSleeping && (() => {
              const autoBubble =
                speechBubble ??
                (isLive
                  ? activity === 'typing'
                    ? 'Coding in flow 💻'
                    : activity === 'reading'
                    ? 'Deep reading 📖'
                    : activity === 'writing'
                    ? 'Taking notes ✍️'
                    : 'Locking in! 🎯'
                  : activity === 'coffee'
                  ? 'Coffee break ☕'
                  : activity === 'eating'
                  ? 'Refueling 🍱'
                  : null);
              if (!autoBubble) return null;
              return (
                <div className="px-2.5 py-0.5 rounded-full bg-slate-950/85 border border-indigo-400/40 text-[10px] font-semibold text-indigo-100 whitespace-nowrap shadow-md backdrop-blur-sm">
                  {autoBubble}
                </div>
              );
            })()}
            <div
              className={`avatar-nameplate ${isLive ? 'avatar-nameplate--live' : ''} ${
                isSelected ? 'avatar-nameplate--selected' : ''
              }`}
            >
              <div className="avatar-nameplate-row">
                <span
                  className={`avatar-online-dot ${
                    isLive ? 'avatar-online-dot--live' : 'avatar-online-dot--idle'
                  }`}
                />
                <span>{name}</span>
                {moodBadge && (
                  <span className="ml-1 px-1.5 py-0.2 rounded-full bg-indigo-500/25 text-indigo-200 text-[9px] font-bold">
                    {moodBadge}
                  </span>
                )}
              </div>
              {subtitle && (
                <span className={`avatar-nameplate-sub ${isLive ? 'avatar-nameplate-sub--live' : ''}`}>
                  {subtitle}
                </span>
              )}
            </div>
          </div>
        </Html>
      )}
    </group>
  );
}

export function preloadStudyAvatarModels(urls: string[]) {
  const unique = Array.from(new Set(urls.filter(Boolean)));
  for (const url of unique) {
    useGLTF.preload(url);
  }
}

export default function StudyAvatar(props: StudyAvatarProps) {
  const position = props.position ?? [0, 0, 0];
  const nameplateHeight = props.nameplateHeight ?? 1.65;

  return (
    <AvatarErrorBoundary
      modelUrl={props.modelUrl}
      name={props.name}
      position={position}
      nameplateHeight={nameplateHeight}
      isLive={props.isLive}
      subtitle={props.subtitle}
      onLoadError={props.onLoadError}
    >
      <Suspense fallback={null}>
        <StudyAvatarMesh {...props} />
      </Suspense>
    </AvatarErrorBoundary>
  );
}
