/**
 * FocusFlow — Living 3D World Feature Flags (Phases 19–28)
 *
 * All flags default strictly to `false` so existing FocusFlow behavior is 100% preserved
 * unless explicitly opted in. Local-only storage; zero Firestore traffic.
 */

export const EXPERIENCE_WORLD_ENABLED = false;
export const EXPERIENCE_AVATAR_SHOWCASE = false;
export const EXPERIENCE_AUDIO_AMBIENCE = false;

export interface ExperienceFeatureFlags {
  worldEnabled: boolean;
  avatarShowcaseEnabled: boolean;
  audioAmbienceEnabled: boolean;
  force2dFallback: boolean;
}

export const DEFAULT_EXPERIENCE_FLAGS: ExperienceFeatureFlags = {
  worldEnabled: EXPERIENCE_WORLD_ENABLED,
  avatarShowcaseEnabled: EXPERIENCE_AVATAR_SHOWCASE,
  audioAmbienceEnabled: EXPERIENCE_AUDIO_AMBIENCE,
  force2dFallback: false,
};

const FLAGS_STORAGE_PREFIX = 'ff_experience_flags_v1_';
const memoryFlagsFallback = new Map<string, Partial<ExperienceFeatureFlags>>();

function normalizeUid(uid: string | null | undefined): string {
  const clean = typeof uid === 'string' ? uid.trim() : '';
  return clean || 'usr_guest';
}

function getStorage(): Storage | null {
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  if (typeof localStorage !== 'undefined') return localStorage;
  return null;
}

export function loadExperienceFlags(
  uid: string | null | undefined,
  overrides?: Partial<ExperienceFeatureFlags>
): ExperienceFeatureFlags {
  const safeUid = normalizeUid(uid);
  const ls = getStorage();
  let stored: Partial<ExperienceFeatureFlags> = memoryFlagsFallback.get(safeUid) ?? {};
  if (ls) {
    try {
      const raw = ls.getItem(`${FLAGS_STORAGE_PREFIX}${safeUid}`);
      if (raw) {
        stored = JSON.parse(raw) as Partial<ExperienceFeatureFlags>;
      }
    } catch {
      stored = {};
    }
  }
  return {
    worldEnabled: overrides?.worldEnabled ?? stored.worldEnabled === true,
    avatarShowcaseEnabled: overrides?.avatarShowcaseEnabled ?? stored.avatarShowcaseEnabled === true,
    audioAmbienceEnabled: overrides?.audioAmbienceEnabled ?? stored.audioAmbienceEnabled === true,
    force2dFallback: overrides?.force2dFallback ?? stored.force2dFallback === true,
  };
}

export function saveExperienceFlags(
  uid: string | null | undefined,
  patch: Partial<ExperienceFeatureFlags>
): ExperienceFeatureFlags {
  const safeUid = normalizeUid(uid);
  const current = loadExperienceFlags(safeUid);
  const next: ExperienceFeatureFlags = {
    worldEnabled: patch.worldEnabled ?? current.worldEnabled,
    avatarShowcaseEnabled: patch.avatarShowcaseEnabled ?? current.avatarShowcaseEnabled,
    audioAmbienceEnabled: patch.audioAmbienceEnabled ?? current.audioAmbienceEnabled,
    force2dFallback: patch.force2dFallback ?? current.force2dFallback,
  };
  memoryFlagsFallback.set(safeUid, next);
  const ls = getStorage();
  if (ls) {
    try {
      ls.setItem(`${FLAGS_STORAGE_PREFIX}${safeUid}`, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }
  return next;
}
