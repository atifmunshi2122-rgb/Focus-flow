import type {
  LearningHubStoreSnapshot,
  LearningLectureItem,
  LearningPlaylistItem,
  YouTubeApiPlaylistMetadataDto,
  YouTubeApiVideoMetadataDto,
} from './types.ts';
import { notifyMasterBackupDirty } from '../personal-memory/gatekeeper/backupChangeBus.ts';

const STORAGE_PREFIX = 'ff_learning_hub_v1_';
const IDB_NAME = 'focusflow_learning_hub_db';
const IDB_STORE = 'snapshots';

function normalizeUid(uid: string | null | undefined): string {
  const clean = typeof uid === 'string' ? uid.trim() : '';
  return clean || 'usr_guest';
}

export function createEmptyLearningHubSnapshot(uid: string | null | undefined): LearningHubStoreSnapshot {
  return {
    schemaVersion: 1,
    uid: normalizeUid(uid),
    playlists: [],
    updatedAt: new Date().toISOString(),
  };
}

function getLearningHubStorage(): Storage | null {
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  if (typeof localStorage !== 'undefined') return localStorage;
  return null;
}

export function loadLearningHubSnapshot(uid: string | null | undefined): LearningHubStoreSnapshot {
  const safeUid = normalizeUid(uid);
  const ls = getLearningHubStorage();
  if (!ls) {
    return createEmptyLearningHubSnapshot(safeUid);
  }
  try {
    const raw = ls.getItem(`${STORAGE_PREFIX}${safeUid}`);
    if (!raw) return createEmptyLearningHubSnapshot(safeUid);
    const parsed = JSON.parse(raw) as Partial<LearningHubStoreSnapshot>;
    if (!parsed || !Array.isArray(parsed.playlists)) {
      return createEmptyLearningHubSnapshot(safeUid);
    }
    return {
      schemaVersion: 1,
      uid: safeUid,
      playlists: parsed.playlists,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return createEmptyLearningHubSnapshot(safeUid);
  }
}

export function saveLearningHubSnapshot(
  snapshot: LearningHubStoreSnapshot,
  options?: { suppressBackupNotify?: boolean }
): LearningHubStoreSnapshot {
  const safeUid = normalizeUid(snapshot.uid);
  const next: LearningHubStoreSnapshot = {
    ...snapshot,
    schemaVersion: 1,
    uid: safeUid,
    updatedAt: new Date().toISOString(),
  };
  const ls = getLearningHubStorage();
  if (ls) {
    try {
      ls.setItem(`${STORAGE_PREFIX}${safeUid}`, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }
  void writeLearningHubSnapshotToIdb(next);
  if (!options?.suppressBackupNotify) {
    notifyMasterBackupDirty(safeUid, 'learningHub', next.updatedAt);
  }
  return next;
}

async function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'uid' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeLearningHubSnapshotToIdb(snapshot: LearningHubStoreSnapshot): Promise<boolean> {
  const db = await openIdb();
  if (!db) return false;
  try {
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(snapshot);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch {
    return false;
  } finally {
    db.close();
  }
}

export async function saveLearningHubSnapshotAsync(
  snapshot: LearningHubStoreSnapshot,
  options?: { suppressBackupNotify?: boolean }
): Promise<{ ok: boolean; snapshot: LearningHubStoreSnapshot }> {
  const safeUid = normalizeUid(snapshot.uid);
  const next: LearningHubStoreSnapshot = {
    ...snapshot,
    schemaVersion: 1,
    uid: safeUid,
    updatedAt: new Date().toISOString(),
  };
  const ls = getLearningHubStorage();
  if (ls) {
    try {
      ls.setItem(`${STORAGE_PREFIX}${safeUid}`, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }
  const idbOk = await writeLearningHubSnapshotToIdb(next);
  if (!options?.suppressBackupNotify) {
    notifyMasterBackupDirty(safeUid, 'learningHub', next.updatedAt);
  }
  return { ok: idbOk, snapshot: next };
}

export async function hydrateLearningHubSnapshotFromIdb(
  uid: string | null | undefined
): Promise<LearningHubStoreSnapshot> {
  const safeUid = normalizeUid(uid);
  const ls = getLearningHubStorage();
  let hasLocalEntry = false;
  if (ls) {
    try {
      hasLocalEntry = ls.getItem(`${STORAGE_PREFIX}${safeUid}`) !== null;
    } catch {
      hasLocalEntry = false;
    }
  }
  const local = loadLearningHubSnapshot(safeUid);
  const db = await openIdb();
  if (!db) return local;
  try {
    const idbSnap = await new Promise<LearningHubStoreSnapshot | null>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(safeUid);
      req.onsuccess = () => resolve((req.result as LearningHubStoreSnapshot | undefined) ?? null);
      req.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    });
    if (!idbSnap || !Array.isArray(idbSnap.playlists)) return local;
    if (!hasLocalEntry) {
      return idbSnap;
    }
    const localMs = Date.parse(local.updatedAt || '');
    const idbMs = Date.parse(idbSnap.updatedAt || '');
    if (Number.isFinite(idbMs) && idbMs > (Number.isFinite(localMs) ? localMs : 0)) {
      return idbSnap;
    }
    return local;
  } catch {
    return local;
  } finally {
    db.close();
  }
}

function createEmptyLecture(videoId: string, position: number): LearningLectureItem {
  return {
    videoId,
    title: `Lecture ${position + 1}`,
    position,
    thumbnailUrl: null,
    durationSeconds: 0,
    embedRestricted: false,
    actualPlaybackSeconds: 0,
    contentCoveredSeconds: 0,
    watchedSegments: [],
    lastPositionSeconds: 0,
    completionStatus: 'not_started',
  };
}

/**
 * Merges YouTube Data API v3 playlist metadata into an existing playlist item
 * WITHOUT overwriting user's custom-renamed title, watch progress, or Study OS links.
 */
export function mergeYouTubePlaylistMetadata(
  existing: LearningPlaylistItem,
  metadata: YouTubeApiPlaylistMetadataDto,
  options: { syncTitle?: boolean } = {}
): LearningPlaylistItem {
  const existingByVideoId = new Map(existing.lectures.map((l) => [l.videoId, l]));
  const mergedLectures: LearningLectureItem[] = metadata.videos.map((v, idx) => {
    const prev = existingByVideoId.get(v.videoId) ?? createEmptyLecture(v.videoId, idx);
    return {
      ...prev,
      videoId: v.videoId,
      title: v.title || prev.title,
      position: idx,
      thumbnailUrl: v.thumbnailUrl ?? prev.thumbnailUrl,
      durationSeconds: v.durationSeconds > 0 ? v.durationSeconds : prev.durationSeconds,
      embedRestricted: v.embeddable === false,
      privacyStatus: v.privacyStatus,
    };
  });

  // Preserve any extra manually-tracked lectures not in the API page (e.g., >200)
  for (const prev of existing.lectures) {
    if (!mergedLectures.some((l) => l.videoId === prev.videoId)) {
      mergedLectures.push(prev);
    }
  }

  const shouldOverwriteTitle = options.syncTitle === true || !existing.isCustomTitle;

  return {
    ...existing,
    title: shouldOverwriteTitle && metadata.title ? metadata.title : existing.title,
    channelTitle: metadata.channelTitle || existing.channelTitle,
    thumbnailUrl: metadata.thumbnailUrl ?? existing.thumbnailUrl,
    videoCount: Math.max(metadata.videoCount, mergedLectures.length),
    totalDurationSeconds: metadata.totalDurationSeconds,
    discoveredVideoIds: mergedLectures.map((l) => l.videoId),
    lectures: mergedLectures,
    metadataFetchedAt: metadata.fetchedAt,
    metadataSource: 'youtube_api_v3',
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Merges YouTube Data API v3 single-video metadata into an existing playlist item
 * WITHOUT overwriting user's custom-renamed title, watch progress, or Study OS links.
 */
export function mergeYouTubeVideoMetadata(
  existing: LearningPlaylistItem,
  metadata: YouTubeApiVideoMetadataDto,
  fetchedAt: string,
  options: { syncTitle?: boolean } = {}
): LearningPlaylistItem {
  const prev =
    existing.lectures.find((l) => l.videoId === metadata.videoId) ??
    createEmptyLecture(metadata.videoId, 0);

  const updatedLecture: LearningLectureItem = {
    ...prev,
    videoId: metadata.videoId,
    title: metadata.title || prev.title,
    position: 0,
    thumbnailUrl: metadata.thumbnailUrl ?? prev.thumbnailUrl,
    durationSeconds: metadata.durationSeconds > 0 ? metadata.durationSeconds : prev.durationSeconds,
    embedRestricted: metadata.embeddable === false,
    privacyStatus: metadata.privacyStatus,
  };

  const shouldOverwriteTitle = options.syncTitle === true || !existing.isCustomTitle;

  return {
    ...existing,
    title: shouldOverwriteTitle && metadata.title ? metadata.title : existing.title,
    channelTitle: metadata.channelTitle || existing.channelTitle,
    thumbnailUrl: metadata.thumbnailUrl ?? existing.thumbnailUrl,
    videoCount: 1,
    totalDurationSeconds: updatedLecture.durationSeconds,
    discoveredVideoIds: [metadata.videoId],
    lectures: [updatedLecture],
    metadataFetchedAt: fetchedAt,
    metadataSource: 'youtube_api_v3',
    updatedAt: new Date().toISOString(),
  };
}

export function formatDurationCompact(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  if (safe === 0) return '—';
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
