import type { CustomExerciseProfile } from './customMovementRecognizer.ts';

const DB_NAME = 'ff_custom_camera_exercises_v1';
const STORE_NAME = 'profiles_by_uid';

// In-memory fallback for SSR / Node unit tests where window.indexedDB is unavailable
const memoryFallbackByUid = new Map<string, CustomExerciseProfile[]>();

function scopeUid(uid?: string | null): string {
  return uid && uid.trim() ? uid.trim() : 'usr_guest';
}

function openCustomExerciseDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

export async function loadCustomExerciseProfilesAsync(
  uid?: string | null
): Promise<CustomExerciseProfile[]> {
  const key = scopeUid(uid);
  try {
    const db = await openCustomExerciseDb();
    return await new Promise<CustomExerciseProfile[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as CustomExerciseProfile[]) : [];
        memoryFallbackByUid.set(key, list);
        resolve(list);
      };
      req.onerror = () => reject(req.error || new Error('IndexedDB read failed'));
    });
  } catch {
    return memoryFallbackByUid.get(key) ?? [];
  }
}

export async function saveCustomExerciseProfilesAsync(
  uid: string | null | undefined,
  profiles: CustomExerciseProfile[]
): Promise<void> {
  const key = scopeUid(uid);
  const cloned = profiles.map((p) => ({
    ...p,
    templates: p.templates.map((t) => ({
      ...t,
      featureVectors: t.featureVectors.map((row) => [...row]),
      normalizedFrames: t.normalizedFrames.map((f) => f.map((pt) => [...pt])),
    })),
  }));
  memoryFallbackByUid.set(key, cloned);
  try {
    const db = await openCustomExerciseDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(cloned, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error('IndexedDB write failed'));
    });
  } catch {
    // Fallback already persisted in memoryFallbackByUid
  }
}

export async function upsertCustomExerciseProfileAsync(
  uid: string | null | undefined,
  profile: CustomExerciseProfile
): Promise<CustomExerciseProfile[]> {
  const existing = await loadCustomExerciseProfilesAsync(uid);
  const idx = existing.findIndex((p) => p.id === profile.id);
  const next =
    idx >= 0
      ? existing.map((p, i) => (i === idx ? profile : p))
      : [profile, ...existing];
  await saveCustomExerciseProfilesAsync(uid, next);
  return next;
}

export async function deleteCustomExerciseProfileAsync(
  uid: string | null | undefined,
  profileId: string
): Promise<CustomExerciseProfile[]> {
  const existing = await loadCustomExerciseProfilesAsync(uid);
  const next = existing.filter((p) => p.id !== profileId);
  await saveCustomExerciseProfilesAsync(uid, next);
  return next;
}

export function clearMemoryCustomExerciseStoreForTest(uid?: string | null): void {
  if (uid) {
    memoryFallbackByUid.delete(scopeUid(uid));
  } else {
    memoryFallbackByUid.clear();
  }
}
