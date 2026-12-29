import type { LivingWorldRoomId } from './worldCatalog.ts';

export interface StreamedAssetHandle {
  readonly assetId: string;
  readonly roomId: LivingWorldRoomId;
  readonly kind: 'procedural_placeholder' | 'pbr_texture' | 'glb_mesh';
  readonly estimatedBytes: number;
  dispose: () => void;
}

export interface AssetStreamSupport {
  glbSupported: boolean;
  ktx2Supported: boolean;
}

export function detectAssetStreamSupport(webglAvailable: boolean): AssetStreamSupport {
  return {
    glbSupported: webglAvailable,
    ktx2Supported: webglAvailable && typeof WebAssembly !== 'undefined',
  };
}

export class SceneAssetStreamer {
  private readonly cache = new Map<string, StreamedAssetHandle>();

  async loadRoomAssets(
    roomId: LivingWorldRoomId,
    loader: () => Promise<StreamedAssetHandle[]>
  ): Promise<StreamedAssetHandle[]> {
    const existing = Array.from(this.cache.values()).filter((a) => a.roomId === roomId);
    if (existing.length > 0) return existing;
    const loaded = await loader();
    for (const handle of loaded) {
      this.cache.set(handle.assetId, handle);
    }
    return loaded;
  }

  releaseRoomAssets(roomId: LivingWorldRoomId): number {
    let disposed = 0;
    for (const [id, handle] of this.cache.entries()) {
      if (handle.roomId === roomId) {
        try {
          handle.dispose();
        } catch {
          // ignore disposal error
        }
        this.cache.delete(id);
        disposed += 1;
      }
    }
    return disposed;
  }

  disposeAll(): void {
    for (const handle of this.cache.values()) {
      try {
        handle.dispose();
      } catch {
        // ignore
      }
    }
    this.cache.clear();
  }

  getActiveCount(): number {
    return this.cache.size;
  }

  getTotalEstimatedBytes(): number {
    let total = 0;
    for (const h of this.cache.values()) {
      total += Math.max(0, h.estimatedBytes);
    }
    return total;
  }
}
