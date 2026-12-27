import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { PassportRarity, PublicAchievement } from '../../../../features/achievement-passport/types.ts';

export type TrophyFormKind =
  | 'medal'
  | 'crystal'
  | 'relic'
  | 'coin'
  | 'insignia';

export interface RarityMaterialSpec {
  color: string;
  emissive: string;
  emissiveIntensity: number;
  metalness: number;
  roughness: number;
  clearcoat: number;
  transmission: number;
  auraColor: string;
  ringColor: string;
}

/**
 * Maps every valid FocusFlow `PassportRarity` to a distinct PBR collectible material.
 */
export const TROPHY_RARITY_MATERIALS: Record<PassportRarity, RarityMaterialSpec> = {
  common: {
    color: '#94a3b8',
    emissive: '#475569',
    emissiveIntensity: 0.08,
    metalness: 0.78,
    roughness: 0.38,
    clearcoat: 0.2,
    transmission: 0,
    auraColor: '#94a3b8',
    ringColor: '#cbd5e1',
  },
  uncommon: {
    color: '#34d399',
    emissive: '#059669',
    emissiveIntensity: 0.22,
    metalness: 0.84,
    roughness: 0.28,
    clearcoat: 0.45,
    transmission: 0,
    auraColor: '#10b981',
    ringColor: '#6ee7b7',
  },
  rare: {
    color: '#38bdf8',
    emissive: '#0284c7',
    emissiveIntensity: 0.32,
    metalness: 0.35,
    roughness: 0.14,
    clearcoat: 0.9,
    transmission: 0.42,
    auraColor: '#38bdf8',
    ringColor: '#7dd3fc',
  },
  epic: {
    color: '#a78bfa',
    emissive: '#7c3aed',
    emissiveIntensity: 0.44,
    metalness: 0.62,
    roughness: 0.16,
    clearcoat: 1.0,
    transmission: 0.28,
    auraColor: '#8b5cf6',
    ringColor: '#c4b5fd',
  },
  legendary: {
    color: '#fbbf24',
    emissive: '#d97706',
    emissiveIntensity: 0.52,
    metalness: 0.96,
    roughness: 0.15,
    clearcoat: 0.95,
    transmission: 0,
    auraColor: '#f59e0b',
    ringColor: '#fde68a',
  },
  mythic: {
    color: '#fb7185',
    emissive: '#e11d48',
    emissiveIntensity: 0.64,
    metalness: 0.72,
    roughness: 0.12,
    clearcoat: 1.0,
    transmission: 0.22,
    auraColor: '#f43f5e',
    ringColor: '#fecdd3',
  },
  divine: {
    color: '#67e8f9',
    emissive: '#06b6d4',
    emissiveIntensity: 0.72,
    metalness: 0.55,
    roughness: 0.08,
    clearcoat: 1.0,
    transmission: 0.52,
    auraColor: '#22d3ee',
    ringColor: '#e0f2fe',
  },
};

export function resolveTrophyForm(
  category?: PublicAchievement['category']
): TrophyFormKind {
  switch (category) {
    case 'academic':
      return 'insignia';
    case 'focus':
      return 'crystal';
    case 'hunter':
      return 'relic';
    case 'consistency':
      return 'coin';
    case 'quest':
      return 'medal';
    case 'milestone':
    default:
      return 'crystal';
  }
}

export interface ProceduralTrophyMeshProps {
  form: TrophyFormKind;
  rarity: PassportRarity;
  selected?: boolean;
  hovered?: boolean;
  allowTransmission?: boolean;
}

/**
 * Reusable procedural 3D collectible geometry representing genuine achievements.
 * Properly disposes custom geometries on unmount.
 */
export const ProceduralTrophyMesh: React.FC<ProceduralTrophyMeshProps> = ({
  form,
  rarity,
  selected = false,
  hovered = false,
  allowTransmission = false,
}) => {
  const spec = TROPHY_RARITY_MATERIALS[rarity] ?? TROPHY_RARITY_MATERIALS.common;
  const boost = selected ? 1.55 : hovered ? 1.25 : 1;

  const starGeometry = useMemo(() => {
    if (form !== 'insignia') return null;
    const shape = new THREE.Shape();
    const spikes = 6;
    const outerR = 0.38;
    const innerR = 0.2;
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    return new THREE.ExtrudeGeometry(shape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 2,
    });
  }, [form]);

  useEffect(() => {
    return () => {
      starGeometry?.dispose();
    };
  }, [starGeometry]);

  const transmission = allowTransmission ? spec.transmission : 0;

  return (
    <group>
      {form === 'crystal' && (
        <>
          <mesh castShadow>
            <octahedronGeometry args={[0.32, 0]} />
            <meshPhysicalMaterial
              color={spec.color}
              emissive={spec.emissive}
              emissiveIntensity={spec.emissiveIntensity * boost}
              metalness={spec.metalness}
              roughness={spec.roughness}
              clearcoat={spec.clearcoat}
              transmission={transmission}
              thickness={0.4}
              ior={1.55}
              envMapIntensity={1.45}
            />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]} scale={[1.15, 1.15, 1]}>
            <torusGeometry args={[0.38, 0.016, 10, 32]} />
            <meshStandardMaterial
              color={spec.ringColor}
              emissive={spec.auraColor}
              emissiveIntensity={0.45 * boost}
              metalness={0.9}
              roughness={0.2}
            />
          </mesh>
        </>
      )}

      {form === 'medal' && (
        <>
          <mesh castShadow rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.32, 0.32, 0.075, 24]} />
            <meshPhysicalMaterial
              color={spec.color}
              emissive={spec.emissive}
              emissiveIntensity={spec.emissiveIntensity * boost}
              metalness={spec.metalness}
              roughness={spec.roughness}
              clearcoat={spec.clearcoat}
              envMapIntensity={1.4}
            />
          </mesh>
          <mesh>
            <torusGeometry args={[0.33, 0.032, 12, 32]} />
            <meshStandardMaterial
              color={spec.ringColor}
              metalness={0.95}
              roughness={0.18}
              emissive={spec.emissive}
              emissiveIntensity={0.25 * boost}
            />
          </mesh>
        </>
      )}

      {form === 'coin' && (
        <>
          <mesh castShadow rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.3, 0.3, 0.06, 32]} />
            <meshPhysicalMaterial
              color={spec.color}
              emissive={spec.emissive}
              emissiveIntensity={spec.emissiveIntensity * boost}
              metalness={Math.max(0.85, spec.metalness)}
              roughness={Math.min(0.24, spec.roughness)}
              clearcoat={0.85}
              envMapIntensity={1.5}
            />
          </mesh>
          <mesh position={[0, 0, 0.035]}>
            <ringGeometry args={[0.16, 0.22, 6]} />
            <meshStandardMaterial
              color={spec.ringColor}
              emissive={spec.auraColor}
              emissiveIntensity={0.55 * boost}
              side={THREE.DoubleSide}
            />
          </mesh>
        </>
      )}

      {form === 'relic' && (
        <>
          <mesh castShadow>
            <dodecahedronGeometry args={[0.28, 0]} />
            <meshPhysicalMaterial
              color={spec.color}
              emissive={spec.emissive}
              emissiveIntensity={spec.emissiveIntensity * boost}
              metalness={spec.metalness}
              roughness={spec.roughness}
              clearcoat={spec.clearcoat}
              transmission={transmission}
              thickness={0.35}
              envMapIntensity={1.5}
            />
          </mesh>
          <mesh rotation={[Math.PI / 3, Math.PI / 4, 0]}>
            <torusGeometry args={[0.42, 0.015, 10, 36]} />
            <meshStandardMaterial
              color={spec.ringColor}
              emissive={spec.auraColor}
              emissiveIntensity={0.5 * boost}
              metalness={0.85}
              roughness={0.2}
            />
          </mesh>
          <mesh rotation={[-Math.PI / 3, Math.PI / 6, 0]}>
            <torusGeometry args={[0.36, 0.012, 8, 32]} />
            <meshStandardMaterial
              color={spec.color}
              emissive={spec.emissive}
              emissiveIntensity={0.35 * boost}
              metalness={0.9}
              roughness={0.18}
            />
          </mesh>
        </>
      )}

      {form === 'insignia' && starGeometry && (
        <mesh geometry={starGeometry} position={[0, 0, -0.04]} castShadow>
          <meshPhysicalMaterial
            color={spec.color}
            emissive={spec.emissive}
            emissiveIntensity={spec.emissiveIntensity * boost}
            metalness={spec.metalness}
            roughness={spec.roughness}
            clearcoat={spec.clearcoat}
            envMapIntensity={1.45}
          />
        </mesh>
      )}
    </group>
  );
};
