import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PublicMilestone } from '../../../../features/achievement-passport/types.ts';
import type { GameThemeId } from '../../../../features/gamification/gameMode/gameModeStore.ts';
import { resolveWorldVisualPreset } from '../../../../features/visual-effects/scenePresets.ts';
import { resolveWorldMaterialPreset } from '../../../../features/visual-effects/materialPresets.ts';
import type { VisualQualityProfile } from '../../../../features/visual-effects/qualityProfiles.ts';
import { HDRILightingRig } from '../../../scene-effects/HDRILightingRig.tsx';
import { AmbientParticleSystem } from '../../../scene-effects/AmbientParticleSystem.tsx';
import { ScenePostProcessing } from '../../../scene-effects/ScenePostProcessing.tsx';
import { SCENE_POSTPROCESSING_CONFIGS } from '../../../../features/rendering/postprocessing/postProcessingConfig.ts';
import { Passport3DStage } from './Passport3DStage.tsx';
import {
  Passport3DCameraController,
  type PassportCameraTarget,
} from './Passport3DCameraController.tsx';

export interface PassportMilestoneSceneProps {
  worldId: GameThemeId;
  milestones: PublicMilestone[];
  reducedMotion: boolean;
  onSelectMilestone?: (milestone: PublicMilestone) => void;
  fallback?: React.ReactNode;
}

function categoryColor(cat?: PublicMilestone['category']): string {
  switch (cat) {
    case 'academic':
      return '#38bdf8';
    case 'focus':
      return '#34d399';
    case 'achievement':
      return '#fbbf24';
    case 'consistency':
      return '#fb7185';
    case 'hunter':
    default:
      return '#a78bfa';
  }
}

const MilestonePathwayContent: React.FC<{
  worldId: GameThemeId;
  items: PublicMilestone[];
  selectedId: string | null;
  onSelect: (m: PublicMilestone) => void;
  quality: VisualQualityProfile;
  visible: boolean;
  resetSeq: number;
}> = ({ worldId, items, selectedId, onSelect, quality, visible, resetSeq }) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const preset = useMemo(() => resolveWorldVisualPreset(worldId), [worldId]);
  const obsidianMat = useMemo(() => resolveWorldMaterialPreset('obsidian', worldId), [worldId]);
  const nodesRef = useRef<THREE.Group>(null);
  const animate = visible && quality.particlesAnimated;

  const nodePositions = useMemo<Array<[number, number, number]>>(() => {
    const count = items.length;
    if (count === 0) return [];
    if (count === 1) return [[0, 0.25, 0]];
    const width = Math.min(7.2, Math.max(3.4, (count - 1) * 1.1));
    return items.map((_, i) => {
      const t = i / (count - 1);
      const x = -width / 2 + t * width;
      const y = Math.sin(t * Math.PI * 1.5) * 0.35 + 0.15;
      const z = Math.cos(t * Math.PI) * 0.45 - 0.2;
      return [x, y, z];
    });
  }, [items]);

  const railGeometry = useMemo(() => {
    if (nodePositions.length < 2) return null;
    const curve = new THREE.CatmullRomCurve3(nodePositions.map((p) => new THREE.Vector3(...p)));
    return new THREE.TubeGeometry(curve, Math.max(24, nodePositions.length * 10), 0.032, 8, false);
  }, [nodePositions]);

  useEffect(() => {
    return () => {
      railGeometry?.dispose();
    };
  }, [railGeometry]);

  useFrame(({ clock }) => {
    if (!animate || !nodesRef.current) return;
    const t = clock.getElapsedTime();
    nodesRef.current.children.forEach((child, idx) => {
      const base = nodePositions[idx];
      if (!base) return;
      child.position.y = base[1] + Math.sin(t * 1.4 + idx * 0.7) * 0.045;
    });
  });

  const cameraTarget: PassportCameraTarget = useMemo(() => {
    if (selectedId) {
      const idx = items.findIndex((m) => m.id === selectedId);
      if (idx >= 0 && nodePositions[idx]) {
        const [x, y, z] = nodePositions[idx];
        return {
          position: [x, y + 0.75, z + 2.8],
          lookAt: [x, y, z],
        };
      }
    }
    return {
      position: [0, 1.15, 5.8],
      lookAt: [0, 0.18, -0.2],
    };
  }, [selectedId, items, nodePositions]);

  const particleCount = Math.round(36 * preset.particles.density * quality.particleMultiplier);

  return (
    <>
      <color attach="background" args={[preset.atmosphere.fogColor]} />
      <fog attach="fog" args={[preset.atmosphere.fogColor, 8, 22]} />

      <HDRILightingRig
        presetId={worldId}
        quality={quality}
        mountLights
        contactShadows={false}
      />

      {railGeometry && (
        <mesh geometry={railGeometry}>
          <meshStandardMaterial
            color={preset.particles.color}
            emissive={preset.particles.color}
            emissiveIntensity={0.62}
            metalness={0.5}
            roughness={0.25}
          />
        </mesh>
      )}

      <group ref={nodesRef}>
        {items.map((milestone, idx) => {
          const pos = nodePositions[idx] ?? [0, 0, 0];
          const color = categoryColor(milestone.category);
          const isSelected = selectedId === milestone.id;
          const isHovered = hoveredId === milestone.id;
          const isLatest = idx === 0;
          const scale = isSelected ? 1.38 : isHovered ? 1.24 : isLatest ? 1.18 : 1;

          return (
            <group
              key={milestone.id}
              position={pos}
              scale={scale}
              onPointerOver={(e) => {
                e.stopPropagation();
                setHoveredId(milestone.id);
                if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
              }}
              onPointerOut={() => {
                setHoveredId((prev) => (prev === milestone.id ? null : prev));
                if (typeof document !== 'undefined') document.body.style.cursor = 'auto';
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(milestone);
              }}
            >
              <mesh castShadow>
                <octahedronGeometry args={[0.2, 0]} />
                <meshPhysicalMaterial
                  color={color}
                  emissive={color}
                  emissiveIntensity={isSelected ? 0.95 : isLatest ? 0.68 : 0.42}
                  metalness={0.55}
                  roughness={0.18}
                  clearcoat={0.9}
                />
              </mesh>
              {(isSelected || isLatest || isHovered) && (
                <mesh rotation={[Math.PI / 2, 0, 0]}>
                  <torusGeometry args={[0.3, 0.016, 10, 32]} />
                  <meshStandardMaterial
                    color={color}
                    emissive={color}
                    emissiveIntensity={0.85}
                  />
                </mesh>
              )}
              <mesh position={[0, -0.35, 0]}>
                <cylinderGeometry args={[0.02, 0.04, 0.42, 10]} />
                <meshStandardMaterial color={obsidianMat.color} metalness={0.7} roughness={0.3} />
              </mesh>
            </group>
          );
        })}
      </group>

      {preset.particles.enabled && particleCount > 0 && (
        <AmbientParticleSystem
          style={preset.particles.style}
          color={preset.particles.color}
          secondaryColor={preset.particles.secondaryColor}
          count={particleCount}
          size={0.05}
          opacity={preset.particles.intensity * 0.55}
          speed={preset.particles.speed * 0.5}
          spread={[8, 2.8, 3.5]}
          position={[0, 0.5, -0.2]}
          animated={animate}
        />
      )}

      <Passport3DCameraController
        target={cameraTarget}
        enableOrbit
        enableZoom={false}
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
        bloomEnabled={SCENE_POSTPROCESSING_CONFIGS.achievement_passport.bloomEnabled}
        bloomStrength={SCENE_POSTPROCESSING_CONFIGS.achievement_passport.bloomStrength}
        bloomRadius={SCENE_POSTPROCESSING_CONFIGS.achievement_passport.bloomRadius}
        bloomThreshold={SCENE_POSTPROCESSING_CONFIGS.achievement_passport.bloomThreshold}
        vignetteStrength={SCENE_POSTPROCESSING_CONFIGS.achievement_passport.vignetteStrength}
      />
    </>
  );
};

/**
 * Interactive 3D Chronological Milestone Pathway visualizing real milestones
 * as luminous category nodes along a connected light rail.
 */
export const PassportMilestoneScene: React.FC<PassportMilestoneSceneProps> = ({
  worldId,
  milestones,
  reducedMotion,
  onSelectMilestone,
  fallback = null,
}) => {
  const items = useMemo(() => milestones.slice(0, 10), [milestones]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  if (items.length === 0) return null;

  const selected =
    (selectedId ? items.find((m) => m.id === selectedId) : null) ?? items[0];

  const handleSelect = (m: PublicMilestone) => {
    setSelectedId(m.id);
    onSelectMilestone?.(m);
  };

  return (
    <div className="space-y-2">
      <Passport3DStage
        testId="passport-3d-milestone-scene"
        reducedMotion={reducedMotion}
        cameraPosition={[0, 1.15, 5.8]}
        fov={40}
        heightClassName="h-[200px] sm:h-[240px]"
        ariaLabel="Interactive 3D Milestone Chronicle Pathway"
        fallback={fallback}
        onResetView={() => setSelectedId(null)}
        extraControls={
          <span className="font-mono text-[10px] text-slate-300 px-1">
            {items.length} milestones · Click node
          </span>
        }
      >
        {({ quality, visible, resetSeq }) => (
          <MilestonePathwayContent
            worldId={worldId}
            items={items}
            selectedId={selectedId}
            onSelect={handleSelect}
            quality={quality}
            visible={visible}
            resetSeq={resetSeq}
          />
        )}
      </Passport3DStage>

      {selected && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/30 px-3.5 py-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: categoryColor(selected.category) }}
            />
            <span className="font-bold text-white truncate">{selected.title}</span>
          </div>
          <span className="font-mono text-[10px] text-slate-400 shrink-0">
            {selected.category || 'hunter'} · {selected.occurredAtMonth || 'Date not recorded'}
          </span>
        </div>
      )}
    </div>
  );
};

export default PassportMilestoneScene;
