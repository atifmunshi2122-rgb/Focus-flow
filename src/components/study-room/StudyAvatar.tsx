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
  type ProceduralPoseActivity,
  type RigCapabilities,
} from '../../features/study-room/humanoidRigController.ts';
import {
  applyAvatarMaterialCustomization,
  disposeClonedAvatarMaterials,
  inferMaterialProfile,
} from '../../features/avatar/avatarMaterialService.ts';
import {
  applyAvatarAccessories,
  disposeAvatarAccessories,
} from '../../features/avatar/avatarAccessoryBuilder.ts';
import {
  inspectAvatarCapabilities,
  type AvatarModelCapabilities,
} from '../../features/avatar/avatarCapabilities.ts';
import {
  createExpressionRuntimeState,
  updateAvatarExpressionsAndGaze,
} from '../../features/avatar/avatarExpressionController.ts';
import type { UserAvatarCustomization } from '../../features/avatar/avatar-catalog.ts';
import type { VisualQualityId } from '../../features/visual-effects/qualityProfiles.ts';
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
  qualityId?: VisualQualityId;
  reducedMotion?: boolean;
  visible?: boolean;
  isLive?: boolean;
  isSelected?: boolean;
  subtitle?: string;
  speechBubble?: string | null;
  moodBadge?: string | null;
  emoteEvent?: AvatarEmoteEvent | null;
  onSelect?: () => void;
  onRigInspected?: (capabilities: RigCapabilities) => void;
  onCapabilitiesInspected?: (capabilities: AvatarModelCapabilities) => void;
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
  qualityId,
  reducedMotion = false,
  visible = true,
  isLive = false,
  isSelected = false,
  subtitle,
  speechBubble = null,
  moodBadge = null,
  emoteEvent = null,
  onSelect,
  onRigInspected,
  onCapabilitiesInspected,
}: StudyAvatarProps) {
  const rootRef = useRef<Group>(null!);
  const modelGroupRef = useRef<Group>(null!);
  const seenEmotesRef = useRef<Set<string>>(new Set());
  const exprStateRef = useRef(createExpressionRuntimeState());
  const [activeEmote, setActiveEmote] = useState<AvatarEmote | null>(null);

  const { scene, animations } = useGLTF(modelUrl);

  // Clone models safely so multiple users can share the same cached GLB without sharing skeleton or material state.
  const clonedScene = useMemo(() => SkeletonUtils.clone(scene) as THREE.Group, [scene]);
  const modelCapabilities = useMemo(
    () => inspectAvatarCapabilities(clonedScene, animations, modelUrl),
    [clonedScene, animations, modelUrl]
  );
  const rigCapabilities = modelCapabilities.rig;

  useEffect(() => {
    onRigInspected?.(rigCapabilities);
    onCapabilitiesInspected?.(modelCapabilities);
  }, [rigCapabilities, modelCapabilities, onRigInspected, onCapabilitiesInspected]);

  // Apply upgraded PBR/MeshPhysicalMaterial enhancements, user-specific colors & accessories onto cloned scene
  useEffect(() => {
    const profileId = inferMaterialProfile(modelUrl);
    applyAvatarMaterialCustomization(clonedScene, profileId, customization, { qualityId });
    applyAvatarAccessories(clonedScene, customization);

    return () => {
      disposeAvatarAccessories(clonedScene);
      disposeClonedAvatarMaterials(clonedScene);
    };
  }, [clonedScene, modelUrl, customization, qualityId]);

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
    enabled: !forceProceduralPose && !reducedMotion,
  });

  // Reusable rig-capability-aware animation + eye-tracking + expression controller
  useFrame(({ clock, camera }, delta) => {
    if (!modelGroupRef.current || !visible) return;
    const elapsedTime = clock.getElapsedTime();

    if (animationName && !forceProceduralPose && !reducedMotion) {
      modelGroupRef.current.position.y = modelPosition[1];
      modelGroupRef.current.rotation.x = 0;
      modelGroupRef.current.rotation.z = 0;
    } else {
      applyHumanoidProceduralPose({
        modelGroup: modelGroupRef.current,
        basePositionY: modelPosition[1],
        capabilities: rigCapabilities,
        activity,
        poseMode,
        activeEmote,
        elapsedTime,
        deltaSeconds: delta,
        reducedMotion,
        enableIK: modelCapabilities.supportsIK,
      });
    }

    updateAvatarExpressionsAndGaze({
      root: clonedScene,
      capabilities: modelCapabilities,
      state: exprStateRef.current,
      expression: customization?.expression ?? 'neutral',
      gazeMode: customization?.eyeGazeMode ?? 'camera',
      cameraPosition: camera.position,
      elapsedTime,
      deltaSeconds: delta,
      visible,
      reducedMotion,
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
