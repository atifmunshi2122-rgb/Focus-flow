import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { GameThemeId } from '../../../../features/gamification/gameMode/gameModeStore.ts';
import { UNIFIED_RANK_STAGES } from '../../../../features/gamification/unified/unifiedRpgEngine.ts';
import { resolveWorldVisualPreset } from '../../../../features/visual-effects/scenePresets.ts';
import { resolveWorldMaterialPreset } from '../../../../features/visual-effects/materialPresets.ts';
import type { VisualQualityProfile } from '../../../../features/visual-effects/qualityProfiles.ts';
import { HDRILightingRig } from '../../../scene-effects/HDRILightingRig.tsx';
import { ReflectionSurface } from '../../../scene-effects/ReflectionSurface.tsx';
import { AmbientParticleSystem } from '../../../scene-effects/AmbientParticleSystem.tsx';
import { EnergyParticleField } from '../../../scene-effects/EnergyParticleField.tsx';
import { ScenePostProcessing } from '../../../scene-effects/ScenePostProcessing.tsx';
import { SCENE_POSTPROCESSING_CONFIGS } from '../../../../features/rendering/postprocessing/postProcessingConfig.ts';
import { Passport3DStage } from './Passport3DStage.tsx';
import {
  Passport3DCameraController,
  type PassportCameraTarget,
} from './Passport3DCameraController.tsx';

export interface PassportRankChamberProps {
  worldId: GameThemeId;
  currentStageOrder: number;
  reducedMotion: boolean;
  onSelectStage?: (stageOrder: number) => void;
  fallback?: React.ReactNode;
}

interface StageNodePos {
  stageOrder: number;
  id: string;
  label: string;
  minLevel: number;
  position: [number, number, number];
}

function buildSpiralPositions(): StageNodePos[] {
  const total = UNIFIED_RANK_STAGES.length;
  return UNIFIED_RANK_STAGES.map((stage, idx) => {
    const t = idx / Math.max(1, total - 1);
    const angle = -Math.PI * 0.85 + t * Math.PI * 1.7;
    const radius = 3.2 - t * 0.6;
    const x = Math.sin(angle) * radius;
    const z = Math.cos(angle) * radius * 0.65 - 0.8;
    const y = -0.35 + t * 2.25;
    return {
      stageOrder: stage.stageOrder,
      id: stage.id,
      label: stage.defaultLabel,
      minLevel: stage.minLevel,
      position: [x, y, z],
    };
  });
}

const RankChamberSceneContent: React.FC<{
  worldId: GameThemeId;
  currentStageOrder: number;
  selectedOrder: number | null;
  onSelect: (order: number) => void;
  quality: VisualQualityProfile;
  visible: boolean;
  resetSeq: number;
  nodes: StageNodePos[];
}> = ({
  worldId,
  currentStageOrder,
  selectedOrder,
  onSelect,
  quality,
  visible,
  resetSeq,
  nodes,
}) => {
  const [hoveredOrder, setHoveredOrder] = useState<number | null>(null);
  const currentMeshRef = useRef<THREE.Mesh>(null);
  const currentRingRef = useRef<THREE.Mesh>(null);

  const preset = useMemo(() => resolveWorldVisualPreset(worldId), [worldId]);
  const obsidianMat = useMemo(() => resolveWorldMaterialPreset('obsidian', worldId), [worldId]);
  const relicMat = useMemo(() => resolveWorldMaterialPreset('fantasy_relic', worldId), [worldId]);
  const animate = visible && quality.particlesAnimated;

  const pathwayGeometry = useMemo(() => {
    const pts = nodes.map((n) => new THREE.Vector3(...n.position));
    const curve = new THREE.CatmullRomCurve3(pts);
    return new THREE.TubeGeometry(curve, 96, 0.035, 8, false);
  }, [nodes]);

  const unlockedPathGeometry = useMemo(() => {
    const unlockedPts = nodes
      .filter((n) => n.stageOrder <= Math.max(1, currentStageOrder))
      .map((n) => new THREE.Vector3(...n.position));
    if (unlockedPts.length < 2) return null;
    const curve = new THREE.CatmullRomCurve3(unlockedPts);
    return new THREE.TubeGeometry(curve, Math.max(16, unlockedPts.length * 6), 0.048, 8, false);
  }, [nodes, currentStageOrder]);

  useEffect(() => {
    return () => {
      pathwayGeometry.dispose();
      unlockedPathGeometry?.dispose();
    };
  }, [pathwayGeometry, unlockedPathGeometry]);

  useFrame(({ clock }, delta) => {
    if (!animate) return;
    const t = clock.getElapsedTime();
    const dt = Math.min(0.05, delta);
    if (currentMeshRef.current) {
      currentMeshRef.current.rotation.y += dt * 0.65;
    }
    if (currentRingRef.current) {
      currentRingRef.current.rotation.z -= dt * 0.4;
      const pulse = 1 + Math.sin(t * 2.2) * 0.06;
      currentRingRef.current.scale.set(pulse, pulse, pulse);
    }
  });

  const activeNode = useMemo(() => {
    if (selectedOrder !== null) {
      return nodes.find((n) => n.stageOrder === selectedOrder) ?? null;
    }
    return null;
  }, [selectedOrder, nodes]);

  const cameraTarget: PassportCameraTarget = useMemo(() => {
    if (activeNode) {
      const [x, y, z] = activeNode.position;
      return {
        position: [x * 0.85, y + 0.75, z + 3.1],
        lookAt: [x, y, z],
      };
    }
    return {
      position: [0, 1.9, 6.9],
      lookAt: [0, 0.75, -0.4],
    };
  }, [activeNode]);

  const particleCount = Math.round(52 * preset.particles.density * quality.particleMultiplier);

  return (
    <>
      <color attach="background" args={[preset.atmosphere.fogColor]} />
      <fog attach="fog" args={[preset.atmosphere.fogColor, 9, 24]} />

      <HDRILightingRig
        presetId={worldId}
        quality={quality}
        mountLights
        contactShadows
        contactShadowY={-0.88}
        contactShadowScale={10}
      />

      <ReflectionSurface
        quality={quality}
        shape="circle"
        radius={5.2}
        size={[10.4, 10.4]}
        position={[0, -0.9, -0.4]}
        color={obsidianMat.color}
        metalness={0.55}
        roughness={0.28}
        mirror={0.42}
        mixStrength={1.25}
      />

      {/* Base canonical pathway rail */}
      <mesh geometry={pathwayGeometry}>
        <meshStandardMaterial
          color="#334155"
          metalness={0.75}
          roughness={0.35}
          transparent
          opacity={0.55}
        />
      </mesh>

      {/* Luminous unlocked progression trail */}
      {unlockedPathGeometry && (
        <mesh geometry={unlockedPathGeometry}>
          <meshStandardMaterial
            color={preset.particles.color}
            emissive={preset.particles.color}
            emissiveIntensity={0.85}
            metalness={0.4}
            roughness={0.2}
          />
        </mesh>
      )}

      {/* 21 Canonical Rank Medallions */}
      {nodes.map((node) => {
        const isCurrent = node.stageOrder === currentStageOrder;
        const isUnlocked = node.stageOrder < currentStageOrder;
        const isSelected = node.stageOrder === selectedOrder;
        const isHovered = node.stageOrder === hoveredOrder;
        const scale = isCurrent ? 1.38 : isSelected ? 1.25 : isHovered ? 1.16 : 1;

        const color = isCurrent
          ? relicMat.color
          : isUnlocked
            ? preset.particles.color
            : '#475569';
        const emissive = isCurrent
          ? relicMat.emissive || preset.particles.color
          : isUnlocked
            ? preset.particles.secondaryColor
            : '#0f172a';
        const emissiveIntensity = isCurrent ? 0.72 : isSelected ? 0.58 : isUnlocked ? 0.34 : 0.05;

        return (
          <group
            key={node.id}
            position={node.position}
            scale={scale}
            onPointerOver={(e) => {
              e.stopPropagation();
              setHoveredOrder(node.stageOrder);
              if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
            }}
            onPointerOut={() => {
              setHoveredOrder((prev) => (prev === node.stageOrder ? null : prev));
              if (typeof document !== 'undefined') document.body.style.cursor = 'auto';
            }}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(node.stageOrder);
            }}
          >
            {/* Medallion Body */}
            <mesh
              ref={isCurrent ? currentMeshRef : undefined}
              castShadow={isCurrent || isUnlocked}
            >
              {isCurrent ? (
                <octahedronGeometry args={[0.26, 0]} />
              ) : (
                <cylinderGeometry args={[0.17, 0.17, 0.06, 8]} />
              )}
              <meshPhysicalMaterial
                color={color}
                emissive={emissive}
                emissiveIntensity={emissiveIntensity}
                metalness={isUnlocked || isCurrent ? 0.9 : 0.45}
                roughness={isCurrent ? 0.14 : isUnlocked ? 0.24 : 0.62}
                clearcoat={isCurrent ? 1 : isUnlocked ? 0.6 : 0.1}
                transparent={!isCurrent && !isUnlocked}
                opacity={isCurrent || isUnlocked ? 1 : 0.55}
              />
            </mesh>

            {/* Current Stage Halo Ring */}
            {isCurrent && (
              <mesh ref={currentRingRef} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.38, 0.022, 12, 48]} />
                <meshStandardMaterial
                  color={preset.particles.color}
                  emissive={preset.particles.color}
                  emissiveIntensity={0.95}
                  metalness={0.8}
                  roughness={0.18}
                />
              </mesh>
            )}

            {/* Selected / Hovered Focus Ring */}
            {(isSelected || isHovered) && !isCurrent && (
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.26, 0.014, 10, 32]} />
                <meshStandardMaterial
                  color={preset.particles.secondaryColor}
                  emissive={preset.particles.secondaryColor}
                  emissiveIntensity={0.75}
                />
              </mesh>
            )}

            {/* Vertical Pillar Light Anchor for Current Stage */}
            {isCurrent && (
              <mesh position={[0, -0.58, 0]}>
                <cylinderGeometry args={[0.06, 0.24, 0.72, 20]} />
                <meshPhysicalMaterial
                  color={obsidianMat.color}
                  metalness={0.75}
                  roughness={0.22}
                  clearcoat={0.8}
                />
              </mesh>
            )}
          </group>
        );
      })}

      {preset.particles.enabled && particleCount > 0 && (
        <>
          <AmbientParticleSystem
            style={preset.particles.style}
            color={preset.particles.color}
            secondaryColor={preset.particles.secondaryColor}
            count={particleCount}
            size={0.06}
            opacity={preset.particles.intensity * 0.75}
            speed={preset.particles.speed * 0.75}
            spread={[8, 3.8, 5]}
            position={[0, 0.9, -0.5]}
            animated={animate}
          />
          <EnergyParticleField
            mode="orbital"
            qualityId={quality.id}
            count={48}
            radius={2.8}
            color={preset.particles.color}
            animated={animate}
            position={[0, 0.65, -0.3]}
          />
        </>
      )}

      <Passport3DCameraController
        target={cameraTarget}
        enableOrbit
        enableZoom
        minDistance={2.8}
        maxDistance={11}
        reducedMotion={!quality.particlesAnimated}
        resetSeq={resetSeq}
      />

      <ScenePostProcessing
        quality={quality}
        exposure={preset.grading.exposure}
        contrast={preset.grading.contrast}
        saturation={preset.grading.saturation}
        temperature={preset.grading.temperature}
        tintHex={preset.grading.tintHex}
        tintStrength={preset.grading.tintStrength}
        allowSsr={false}
        bloomEnabled={SCENE_POSTPROCESSING_CONFIGS.hunter_portal.bloomEnabled}
        bloomStrength={SCENE_POSTPROCESSING_CONFIGS.hunter_portal.bloomStrength}
        bloomRadius={SCENE_POSTPROCESSING_CONFIGS.hunter_portal.bloomRadius}
        bloomThreshold={SCENE_POSTPROCESSING_CONFIGS.hunter_portal.bloomThreshold}
        vignetteStrength={SCENE_POSTPROCESSING_CONFIGS.hunter_portal.vignetteStrength}
        chromaticAberration={SCENE_POSTPROCESSING_CONFIGS.hunter_portal.chromaticAberration}
        filmGrain={SCENE_POSTPROCESSING_CONFIGS.hunter_portal.filmGrain}
      />
    </>
  );
};

/**
 * Interactive 3D Rank Evolution Chamber displaying all 21 canonical stages
 * along an ascending holographic spiral pathway.
 */
export const PassportRankChamber: React.FC<PassportRankChamberProps> = ({
  worldId,
  currentStageOrder,
  reducedMotion,
  onSelectStage,
  fallback = null,
}) => {
  const nodes = useMemo(() => buildSpiralPositions(), []);
  const clampedCurrent = Math.max(1, Math.min(21, currentStageOrder || 1));
  const [selectedOrder, setSelectedOrder] = useState<number | null>(null);

  const inspectedNode = useMemo(() => {
    const targetOrder = selectedOrder ?? clampedCurrent;
    return nodes.find((n) => n.stageOrder === targetOrder) ?? nodes[0];
  }, [selectedOrder, clampedCurrent, nodes]);

  const inspectedStatus =
    inspectedNode.stageOrder === clampedCurrent
      ? 'Current Stage'
      : inspectedNode.stageOrder < clampedCurrent
        ? 'Unlocked'
        : 'Locked';

  const handleSelect = (order: number) => {
    setSelectedOrder(order);
    onSelectStage?.(order);
  };

  return (
    <div className="space-y-2.5">
      <Passport3DStage
        testId="passport-3d-rank-chamber"
        reducedMotion={reducedMotion}
        cameraPosition={[0, 1.9, 6.9]}
        fov={40}
        heightClassName="h-[260px] sm:h-[320px]"
        ariaLabel="Interactive 3D 21-Stage Rank Evolution Chamber"
        fallback={fallback}
        onResetView={() => setSelectedOrder(null)}
        extraControls={
          <span className="font-mono text-[10px] text-slate-300 px-1">
            Drag to orbit · Click node to inspect
          </span>
        }
      >
        {({ quality, visible, resetSeq }) => (
          <RankChamberSceneContent
            worldId={worldId}
            currentStageOrder={clampedCurrent}
            selectedOrder={selectedOrder}
            onSelect={handleSelect}
            quality={quality}
            visible={visible}
            resetSeq={resetSeq}
            nodes={nodes}
          />
        )}
      </Passport3DStage>

      {/* Accessible DOM Inspector for Selected Rank Stage */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/35 px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
            Stage {inspectedNode.stageOrder} / 21
          </span>
          <span className="font-bold text-white">{inspectedNode.label}</span>
          <span className="rounded-full border border-white/12 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-slate-300">
            Min Lv.{inspectedNode.minLevel}
          </span>
          <span
            className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
              inspectedStatus === 'Current Stage'
                ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                : inspectedStatus === 'Unlocked'
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/15 bg-white/5 text-slate-400'
            }`}
          >
            {inspectedStatus}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={inspectedNode.stageOrder <= 1}
            onClick={() => handleSelect(Math.max(1, inspectedNode.stageOrder - 1))}
            className="cursor-pointer rounded-lg border border-white/12 bg-white/5 px-2.5 py-1 font-mono text-[10px] text-slate-200 hover:bg-white/10 disabled:opacity-40"
          >
            Prev
          </button>
          <button
            type="button"
            disabled={inspectedNode.stageOrder >= 21}
            onClick={() => handleSelect(Math.min(21, inspectedNode.stageOrder + 1))}
            className="cursor-pointer rounded-lg border border-white/12 bg-white/5 px-2.5 py-1 font-mono text-[10px] text-slate-200 hover:bg-white/10 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
};

export default PassportRankChamber;
