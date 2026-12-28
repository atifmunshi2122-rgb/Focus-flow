/**
 * FocusFlow Avatar Studio — Accessory, Iridescence/Clearcoat & Cosmetic Emblem Builder
 *
 * Builds per-instance 3D accessories (glasses, headphones, watch, ribbon, cat_ears,
 * beanie, halo) with selective MeshPhysicalMaterial clearcoat/iridescence finishes
 * and non-destructive embroidered/printed chest emblem decals.
 * Always disposes all generated geometries, materials, and textures on replacement/unmount.
 */

import * as THREE from 'three';
import type {
  AccessoryFinishPreset,
  EmblemDecalId,
  UserAvatarCustomization,
} from './avatar-catalog.ts';
import { disposeThreeObject } from '../visual-effects/performanceController.ts';

const ACCESSORY_GROUP_NAMES = [
  'CustomAccessories',
  'CustomWristAccessories',
  'CustomEmblemDecal',
] as const;

function createAccessoryMaterial(
  baseColor: string,
  finish: AccessoryFinishPreset,
  opts: {
    roughness?: number;
    metalness?: number;
    emissive?: string;
    emissiveIntensity?: number;
    transparent?: boolean;
    opacity?: number;
    isFabric?: boolean;
  } = {}
): THREE.MeshPhysicalMaterial {
  const isFabric = Boolean(opts.isFabric);
  const mat = new THREE.MeshPhysicalMaterial({
    color: baseColor,
    roughness: opts.roughness ?? 0.35,
    metalness: isFabric ? 0 : opts.metalness ?? 0.25,
    emissive: opts.emissive ? new THREE.Color(opts.emissive) : new THREE.Color('#000000'),
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
  });

  if (isFabric) {
    mat.sheen = 0.45;
    mat.sheenRoughness = 0.72;
    return mat;
  }

  if (finish === 'clearcoat') {
    mat.clearcoat = 0.9;
    mat.clearcoatRoughness = 0.1;
  } else if (finish === 'iridescent') {
    mat.clearcoat = 0.85;
    mat.clearcoatRoughness = 0.12;
    mat.iridescence = 0.9;
    mat.iridescenceIOR = 1.38;
    mat.iridescenceThicknessRange = [180, 460];
  } else if (finish === 'metallic') {
    mat.metalness = Math.min(0.88, (opts.metalness ?? 0.35) + 0.45);
    mat.roughness = Math.max(0.14, (opts.roughness ?? 0.32) - 0.1);
    mat.clearcoat = 0.35;
    mat.clearcoatRoughness = 0.2;
  } else {
    mat.clearcoat = 0.22;
    mat.clearcoatRoughness = 0.28;
  }

  return mat;
}

function createEmblemTexture(emblem: EmblemDecalId, accentHex: string): THREE.CanvasTexture | null {
  if (emblem === 'none' || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, 128, 128);
  ctx.save();
  ctx.translate(64, 64);

  // Subtle embroidered backing shield
  ctx.beginPath();
  ctx.arc(0, 0, 50, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = accentHex;
  ctx.stroke();

  // Inner stitching ring
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.arc(0, 0, 41, 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 4;

  if (emblem === 'focus_crest') {
    // Stylized diamond + focus ring
    ctx.beginPath();
    ctx.moveTo(0, -28);
    ctx.lineTo(22, 0);
    ctx.lineTo(0, 28);
    ctx.lineTo(-22, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (emblem === 'monarch_sigil') {
    // 3-point crown sigil
    ctx.beginPath();
    ctx.moveTo(-24, 16);
    ctx.lineTo(-28, -14);
    ctx.lineTo(-10, 0);
    ctx.lineTo(0, -24);
    ctx.lineTo(10, 0);
    ctx.lineTo(28, -14);
    ctx.lineTo(24, 16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (emblem === 'cyber_node') {
    // Hexagonal circuit node
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 6;
      const x = Math.cos(a) * 24;
      const y = Math.sin(a) * 24;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fill();
  } else if (emblem === 'scholar_star') {
    // 4-point star emblem
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? 28 : 10;
      const a = (i * Math.PI) / 4;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Safely removes and disposes all generated accessory & emblem meshes attached to an avatar.
 */
export function disposeAvatarAccessories(clonedScene: THREE.Object3D): void {
  const toRemove: THREE.Object3D[] = [];
  clonedScene.traverse((obj) => {
    if ((ACCESSORY_GROUP_NAMES as readonly string[]).includes(obj.name)) {
      toRemove.push(obj);
    }
  });
  for (const grp of toRemove) {
    grp.parent?.remove(grp);
    disposeThreeObject(grp);
  }
}

/**
 * Attaches customized 3D accessories & optional embroidered chest emblem cleanly onto
 * the cloned avatar scene graph, disposing any previous attachments first.
 */
export function applyAvatarAccessories(
  clonedScene: THREE.Object3D,
  customization?: UserAvatarCustomization | null
): void {
  disposeAvatarAccessories(clonedScene);
  if (!customization) return;

  const accList = customization.accessories || [];
  const finish: AccessoryFinishPreset = customization.accessoryFinish || 'clearcoat';
  const accentHex = customization.irisColor || customization.eyeColor || '#6366f1';

  // 1. Head-mounted accessories
  const headObj = clonedScene.getObjectByName('Head');
  if (headObj && accList.some((a) => a !== 'watch')) {
    const accGroup = new THREE.Group();
    accGroup.name = 'CustomAccessories';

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
      const frameMat = createAccessoryMaterial('#1e293b', finish, {
        metalness: 0.65,
        roughness: 0.22,
      });
      const lensMat = new THREE.MeshPhysicalMaterial({
        color: '#e0f2fe',
        roughness: 0.06,
        metalness: 0,
        transparent: true,
        opacity: 0.22,
        clearcoat: 1,
        clearcoatRoughness: 0.04,
        iridescence: finish === 'iridescent' ? 0.65 : 0.18,
      });
      [-0.046, 0.046].forEach((lx) => {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0036, 10, 22), frameMat);
        rim.position.set(anchorX + lx, anchorY, anchorZ);
        accGroup.add(rim);

        const glass = new THREE.Mesh(new THREE.CircleGeometry(0.022, 18), lensMat);
        glass.position.set(anchorX + lx, anchorY, anchorZ + 0.001);
        accGroup.add(glass);
      });
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.004, 0.004), frameMat);
      bridge.position.set(anchorX, anchorY, anchorZ + 0.003);
      accGroup.add(bridge);
    }

    if (accList.includes('headphones')) {
      const shellMat = createAccessoryMaterial(accentHex, finish, {
        metalness: 0.42,
        roughness: 0.26,
      });
      const cushionMat = createAccessoryMaterial('#1e293b', 'standard', {
        roughness: 0.72,
        isFabric: true,
      });
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(headRadius, 0.011, 10, 24, Math.PI),
        shellMat
      );
      band.position.set(anchorX, anchorY + 0.015, anchorZ - headRadius * 0.85);
      accGroup.add(band);
      [-headRadius, headRadius].forEach((ex) => {
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.02, 16), shellMat);
        cup.rotation.z = Math.PI / 2;
        cup.position.set(anchorX + ex, anchorY - 0.005, anchorZ - headRadius * 0.85);
        accGroup.add(cup);

        const pad = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.007, 8, 16), cushionMat);
        pad.rotation.y = Math.PI / 2;
        pad.position.set(
          anchorX + ex * 0.92,
          anchorY - 0.005,
          anchorZ - headRadius * 0.85
        );
        accGroup.add(pad);
      });
    }

    if (accList.includes('ribbon')) {
      const ribbonMat = createAccessoryMaterial('#f43f5e', 'standard', {
        roughness: 0.42,
        isFabric: true,
      });
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 10), ribbonMat);
      knot.position.set(
        anchorX + headRadius * 0.58,
        anchorY + headRadius * 0.72,
        anchorZ - headRadius * 0.55
      );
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
      const outerMat = createAccessoryMaterial(
        customization.hairColor || '#1e293b',
        'standard',
        { roughness: 0.48, isFabric: true }
      );
      const innerMat = createAccessoryMaterial('#fda4af', 'standard', {
        roughness: 0.52,
        isFabric: true,
      });
      [-1, 1].forEach((side) => {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.085, 4), outerMat);
        ear.position.set(
          anchorX + side * headRadius * 0.56,
          anchorY + headRadius * 0.92,
          anchorZ - headRadius * 0.65
        );
        ear.rotation.z = -side * 0.28;
        ear.rotation.y = side * 0.25;
        accGroup.add(ear);
        const inner = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.055, 4), innerMat);
        inner.position.set(
          anchorX + side * headRadius * 0.56,
          anchorY + headRadius * 0.91,
          anchorZ - headRadius * 0.61
        );
        inner.rotation.z = -side * 0.28;
        accGroup.add(inner);
      });
    }

    if (accList.includes('beanie')) {
      const beanieColor = customization.outfitPrimary || customization.outfitColor || '#334155';
      const beanieMat = createAccessoryMaterial(beanieColor, 'standard', {
        roughness: 0.84,
        isFabric: true,
      });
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
      const haloMat = createAccessoryMaterial('#fbbf24', finish, {
        emissive: '#f59e0b',
        emissiveIntensity: 1.25,
        metalness: 0.55,
        roughness: 0.18,
      });
      const halo = new THREE.Mesh(new THREE.TorusGeometry(headRadius * 0.82, 0.011, 10, 32), haloMat);
      halo.rotation.x = Math.PI / 2;
      halo.position.set(anchorX, anchorY + headRadius * 1.38, anchorZ - headRadius * 0.8);
      accGroup.add(halo);
    }

    headObj.add(accGroup);
  }

  // 2. Wrist watch accessory (attached to LeftLowerArm / Hand.L if present)
  if (accList.includes('watch')) {
    const wristAnchor =
      clonedScene.getObjectByName('LeftHand') ||
      clonedScene.getObjectByName('Hand.L') ||
      clonedScene.getObjectByName('LeftLowerArm') ||
      clonedScene.getObjectByName('LowerArm.L');
    if (wristAnchor) {
      const watchGroup = new THREE.Group();
      watchGroup.name = 'CustomWristAccessories';
      const strapMat = createAccessoryMaterial('#1e293b', 'standard', {
        roughness: 0.52,
        metalness: 0.15,
      });
      const bezelMat = createAccessoryMaterial('#e2e8f0', finish, {
        metalness: 0.72,
        roughness: 0.18,
      });
      const dialMat = createAccessoryMaterial('#0f172a', 'clearcoat', {
        emissive: accentHex,
        emissiveIntensity: 0.45,
        roughness: 0.08,
      });
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.008, 8, 18), strapMat);
      strap.rotation.x = Math.PI / 2;
      strap.position.set(0, 0.035, 0);
      watchGroup.add(strap);

      const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.008, 16), bezelMat);
      bezel.rotation.x = Math.PI / 2;
      bezel.position.set(0, 0.035, 0.038);
      watchGroup.add(bezel);

      const dial = new THREE.Mesh(new THREE.CircleGeometry(0.014, 16), dialMat);
      dial.position.set(0, 0.035, 0.043);
      watchGroup.add(dial);

      wristAnchor.add(watchGroup);
    }
  }

  // 3. Non-destructive Cosmetic Emblem / Embroidery Decal on Chest
  const emblem = customization.emblemDecal;
  if (emblem && emblem !== 'none') {
    const chestAnchor = clonedScene.getObjectByName('Chest') || clonedScene.getObjectByName('Spine');
    const emblemTex = createEmblemTexture(emblem, accentHex);
    if (chestAnchor && emblemTex) {
      const decalGroup = new THREE.Group();
      decalGroup.name = 'CustomEmblemDecal';
      const patchMat = new THREE.MeshPhysicalMaterial({
        map: emblemTex,
        transparent: true,
        roughness: 0.55,
        metalness: 0.12,
        sheen: 0.4,
        clearcoat: finish === 'clearcoat' || finish === 'iridescent' ? 0.5 : 0.1,
        iridescence: finish === 'iridescent' ? 0.55 : 0,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const patch = new THREE.Mesh(new THREE.CircleGeometry(0.042, 24), patchMat);
      // Positioned over left chest lapel area cleanly outside garment surface
      patch.position.set(0.068, 0.085, 0.132);
      patch.rotation.y = 0.16;
      decalGroup.add(patch);
      chestAnchor.add(decalGroup);
    }
  }
}
