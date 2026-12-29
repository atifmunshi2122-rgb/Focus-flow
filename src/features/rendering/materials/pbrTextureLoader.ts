import { useEffect, useState } from 'react';
import * as THREE from 'three';

export type PbrTextureSetId =
  | 'interior_tiles'
  | 'walnut_wood'
  | 'brushed_metal'
  | 'marble';

export interface LoadedPbrTextureSet {
  id: PbrTextureSetId;
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
  aoMap: THREE.Texture | null;
}

const textureSetCache = new Map<string, Promise<LoadedPbrTextureSet | null>>();

function loadSingleTexture(
  loader: THREE.TextureLoader,
  url: string,
  isColor: boolean,
  repeat: [number, number]
): Promise<THREE.Texture | null> {
  return new Promise((resolve) => {
    loader.load(
      url,
      (tex) => {
        tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeat[0], repeat[1]);
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      () => resolve(null)
    );
  });
}

/**
 * Lazily loads a local CC0 Poly Haven 1K PBR texture set from `/textures/pbr/<id>/`
 * with safe null fallback if any map fails to load. Zero external CDN requests.
 */
export function loadPbrTextureSet(
  id: PbrTextureSetId,
  repeat: [number, number] = [1, 1]
): Promise<LoadedPbrTextureSet | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  const cacheKey = `${id}:${repeat[0]}x${repeat[1]}`;
  const existing = textureSetCache.get(cacheKey);
  if (existing) return existing;

  const base = `/textures/pbr/${id}`;
  const loader = new THREE.TextureLoader();
  const promise = Promise.all([
    loadSingleTexture(loader, `${base}/diffuse.jpg`, true, repeat),
    loadSingleTexture(loader, `${base}/normal.jpg`, false, repeat),
    loadSingleTexture(loader, `${base}/roughness.jpg`, false, repeat),
    loadSingleTexture(loader, `${base}/ao.jpg`, false, repeat),
  ])
    .then(([map, normalMap, roughnessMap, aoMap]) => {
      if (!map && !normalMap && !roughnessMap && !aoMap) return null;
      return { id, map, normalMap, roughnessMap, aoMap };
    })
    .catch(() => null);

  textureSetCache.set(cacheKey, promise);
  return promise;
}

/**
 * React hook for lazily attaching a local PBR texture set (`map`, `normalMap`, `roughnessMap`, `aoMap`)
 * to `<meshStandardMaterial>` or `<meshPhysicalMaterial>`.
 */
export function usePbrTextureSet(
  id: PbrTextureSetId | null,
  repeat: [number, number] = [1, 1]
): LoadedPbrTextureSet | null {
  const [set, setSet] = useState<LoadedPbrTextureSet | null>(null);
  const rx = repeat[0];
  const ry = repeat[1];

  useEffect(() => {
    if (!id) {
      setSet(null);
      return;
    }
    let active = true;
    void loadPbrTextureSet(id, [rx, ry]).then((loaded) => {
      if (active) setSet(loaded);
    });
    return () => {
      active = false;
    };
  }, [id, rx, ry]);

  return set;
}

export async function disposePbrTextureCache(): Promise<void> {
  const entries = Array.from(textureSetCache.values());
  textureSetCache.clear();
  for (const p of entries) {
    const loaded = await p.catch(() => null);
    if (!loaded) continue;
    loaded.map?.dispose();
    loaded.normalMap?.dispose();
    loaded.roughnessMap?.dispose();
    loaded.aoMap?.dispose();
  }
}
