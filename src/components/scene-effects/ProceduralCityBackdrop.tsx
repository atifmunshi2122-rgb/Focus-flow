import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { CityPresetId } from '../../features/visual-effects/scenePresets.ts';

export interface ProceduralCityBackdropProps {
  preset: CityPresetId;
  seed?: number;
  maxBuildings?: number;
  position?: [number, number, number];
  rotation?: [number, number, number];
  spreadX?: number;
  depthZ?: number;
  baseScale?: number;
  animatedLights?: boolean;
  nightMode?: boolean;
}

function createSeededRng(seed: number): () => number {
  let state = (seed >>> 0) || 1337;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function createWindowAtlasTexture(preset: CityPresetId, nightMode: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const bgMap: Record<CityPresetId, string> = {
      cyberpunk: '#090d1f',
      modern: nightMode ? '#141c2e' : '#334155',
      fantasy: '#14101f',
      anime_modern: nightMode ? '#151a30' : '#475569',
    };
    const paletteMap: Record<CityPresetId, string[]> = {
      cyberpunk: ['#22d3ee', '#ec4899', '#facc15', '#38bdf8'],
      modern: ['#fef3c7', '#e0f2fe', '#fde68a', '#93c5fd'],
      fantasy: ['#f59e0b', '#fbbf24', '#c084fc', '#fde68a'],
      anime_modern: ['#fde68a', '#93c5fd', '#f9a8d4', '#fff7ed'],
    };

    ctx.fillStyle = bgMap[preset];
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const rng = createSeededRng(preset.length * 991 + (nightMode ? 17 : 3));
    const palette = paletteMap[preset];
    const cols = 8;
    const rows = 20;
    const cellW = canvas.width / cols;
    const cellH = canvas.height / rows;

    for (let r = 1; r < rows - 1; r++) {
      for (let c = 1; c < cols - 1; c++) {
        const litChance = preset === 'cyberpunk' ? 0.48 : nightMode ? 0.36 : 0.25;
        if (rng() < litChance) {
          ctx.fillStyle = palette[Math.floor(rng() * palette.length)];
          ctx.globalAlpha = preset === 'fantasy' ? 0.72 : 0.85;
          const w = preset === 'fantasy' ? cellW * 0.35 : cellW * 0.56;
          const h = preset === 'fantasy' ? cellH * 0.5 : cellH * 0.42;
          ctx.fillRect(c * cellW + (cellW - w) / 2, r * cellH + (cellH - h) / 2, w, h);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Deterministic seeded InstancedMesh procedural skyline supporting 4 presets:
 * cyberpunk, modern, fantasy, and anime_modern.
 * Zero per-frame mesh allocations; strict building count budget.
 */
export const ProceduralCityBackdrop: React.FC<ProceduralCityBackdropProps> = ({
  preset,
  seed = 2026,
  maxBuildings = 56,
  position = [0, -1.5, -14],
  rotation = [0, 0, 0],
  spreadX = 28,
  depthZ = 10,
  baseScale = 1,
  animatedLights = true,
  nightMode = true,
}) => {
  const safeCount = Math.max(8, Math.min(120, Math.floor(maxBuildings)));
  const bodiesRef = useRef<THREE.InstancedMesh>(null);
  const spiresRef = useRef<THREE.InstancedMesh>(null);
  const matRef = useRef<THREE.MeshStandardMaterial>(null);

  const windowTexture = useMemo(
    () => createWindowAtlasTexture(preset, nightMode),
    [preset, nightMode]
  );

  const layout = useMemo(() => {
    const rng = createSeededRng(seed + preset.charCodeAt(0) * 131);
    const items: Array<{
      x: number;
      z: number;
      w: number;
      h: number;
      d: number;
      hasSpire: boolean;
      spireH: number;
      shade: string;
    }> = [];

    const shades: Record<CityPresetId, string[]> = {
      cyberpunk: ['#0f172a', '#171133', '#0b1930', '#1e1b4b'],
      modern: ['#334155', '#475569', '#1e293b', '#3f4f63'],
      fantasy: ['#1e1b2e', '#2c2233', '#241e2e', '#322938'],
      anime_modern: ['#1f2937', '#27304d', '#312e54', '#1e293b'],
    };
    const palette = shades[preset];

    for (let i = 0; i < safeCount; i++) {
      const t = i / safeCount;
      const x = (t - 0.5) * spreadX + (rng() - 0.5) * 1.4;
      const z = -rng() * depthZ;
      const w = (0.75 + rng() * (preset === 'fantasy' ? 0.95 : 1.45)) * baseScale;
      const d = (0.75 + rng() * 1.35) * baseScale;
      const hBase =
        preset === 'cyberpunk'
          ? 3.2 + rng() * 7.5
          : preset === 'fantasy'
            ? 2.8 + rng() * 6.8
            : 2.2 + rng() * 5.6;
      const h = hBase * baseScale;
      const hasSpire =
        preset === 'fantasy' ? rng() > 0.25 : preset === 'cyberpunk' ? rng() > 0.45 : rng() > 0.72;
      items.push({
        x,
        z,
        w,
        h,
        d,
        hasSpire,
        spireH: (0.7 + rng() * 1.8) * baseScale,
        shade: palette[Math.floor(rng() * palette.length)],
      });
    }
    return items;
  }, [preset, seed, safeCount, spreadX, depthZ, baseScale]);

  const bodyGeo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const spireGeo = useMemo(
    () =>
      preset === 'fantasy'
        ? new THREE.ConeGeometry(0.45, 1, 6)
        : new THREE.CylinderGeometry(0.03, 0.08, 1, 6),
    [preset]
  );

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const bodies = bodiesRef.current;
    const spires = spiresRef.current;
    if (bodies) {
      layout.forEach((b, i) => {
        dummy.position.set(b.x, b.h / 2, b.z);
        dummy.scale.set(b.w, b.h, b.d);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        bodies.setMatrixAt(i, dummy.matrix);
        color.set(b.shade);
        bodies.setColorAt(i, color);
      });
      bodies.instanceMatrix.needsUpdate = true;
      if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
    }
    if (spires) {
      layout.forEach((b, i) => {
        dummy.position.set(b.x, b.h + b.spireH / 2, b.z);
        dummy.scale.set(b.hasSpire ? Math.min(b.w, b.d) * 0.65 : 0.0001, b.hasSpire ? b.spireH : 0.0001, b.hasSpire ? Math.min(b.w, b.d) * 0.65 : 0.0001);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        spires.setMatrixAt(i, dummy.matrix);
      });
      spires.instanceMatrix.needsUpdate = true;
    }
  }, [layout]);

  useEffect(() => {
    return () => {
      bodyGeo.dispose();
      spireGeo.dispose();
      windowTexture.dispose();
    };
  }, [bodyGeo, spireGeo, windowTexture]);

  useFrame(({ clock }) => {
    if (animatedLights && matRef.current) {
      const pulse = Math.sin(clock.getElapsedTime() * 1.1) * 0.08;
      matRef.current.emissiveIntensity =
        (preset === 'cyberpunk' ? 0.85 : nightMode ? 0.55 : 0.25) + pulse;
    }
  });

  const accentColor =
    preset === 'cyberpunk'
      ? '#22d3ee'
      : preset === 'fantasy'
        ? '#f59e0b'
        : '#93c5fd';

  return (
    <group position={position} rotation={rotation} name={`procedural_city_${preset}`}>
      <instancedMesh ref={bodiesRef} args={[bodyGeo, undefined, layout.length]} frustumCulled={false}>
        <meshStandardMaterial
          ref={matRef}
          map={windowTexture}
          emissiveMap={windowTexture}
          emissive={nightMode || preset === 'cyberpunk' ? '#ffffff' : '#94a3b8'}
          emissiveIntensity={preset === 'cyberpunk' ? 0.85 : nightMode ? 0.55 : 0.25}
          roughness={0.55}
          metalness={preset === 'cyberpunk' ? 0.48 : 0.22}
        />
      </instancedMesh>

      <instancedMesh ref={spiresRef} args={[spireGeo, undefined, layout.length]} frustumCulled={false}>
        <meshStandardMaterial
          color={preset === 'fantasy' ? '#2c2233' : accentColor}
          emissive={preset === 'cyberpunk' ? '#ec4899' : accentColor}
          emissiveIntensity={preset === 'cyberpunk' ? 0.75 : 0.18}
          roughness={0.4}
          metalness={0.65}
        />
      </instancedMesh>
    </group>
  );
};
