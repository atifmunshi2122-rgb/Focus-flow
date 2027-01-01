/**
 * Fitness Passport & Activity Stamp Collection — Deterministic Engine (Zero AI)
 * Pure unlock evaluator, duplicate-proof idempotency, earliest unlock timestamp preservation,
 * privacy-safe export builder, and UID-scoped localStorage persistence.
 */

import type {
  ActivityStamp,
  ActivityStampDefinition,
  PassportActivityEntry,
  PassportCollection,
  PassportEvaluationResult,
  PassportProfile,
  StampCategory,
  StampRarity,
} from '../types/fitnessPassport.ts';

const PASSPORT_STORAGE_PREFIX = 'ff_fit_passport_v1_';

export const STAMP_CATALOG: ActivityStampDefinition[] = [
  // Walking
  { stampId: 'st_walk_1', title: 'First Walk', description: 'Logged your very first walking session.', category: 'walking', rarity: 'common', iconKey: 'walk', unlockCondition: 'Log 1 walking activity', targetCount: 1, requiredSportId: 'walking' },
  { stampId: 'st_walk_5', title: 'Walking Explorer', description: 'Built a gentle walking habit with 5 logged walks.', category: 'walking', rarity: 'uncommon', iconKey: 'walk', unlockCondition: 'Log 5 walking activities', targetCount: 5, requiredSportId: 'walking' },
  { stampId: 'st_walk_15', title: 'Walking Collection', description: 'Completed 15 recorded walks across your journey.', category: 'walking', rarity: 'rare', iconKey: 'walk', unlockCondition: 'Log 15 walking activities', targetCount: 15, requiredSportId: 'walking' },
  // Running
  { stampId: 'st_run_1', title: 'First Run', description: 'Logged your first running session.', category: 'running', rarity: 'common', iconKey: 'run', unlockCondition: 'Log 1 running activity', targetCount: 1, requiredSportId: 'running' },
  { stampId: 'st_run_5', title: 'Running Explorer', description: 'Completed 5 recorded runs at your own pace.', category: 'running', rarity: 'uncommon', iconKey: 'run', unlockCondition: 'Log 5 running activities', targetCount: 5, requiredSportId: 'running' },
  { stampId: 'st_run_15', title: 'Running Collection', description: 'Recorded 15 running sessions in your passport.', category: 'running', rarity: 'rare', iconKey: 'run', unlockCondition: 'Log 15 running activities', targetCount: 15, requiredSportId: 'running' },
  // Cycling
  { stampId: 'st_cycle_1', title: 'First Ride', description: 'Logged your first cycling session.', category: 'cycling', rarity: 'common', iconKey: 'cycle', unlockCondition: 'Log 1 cycling activity', targetCount: 1, requiredSportId: 'cycling' },
  { stampId: 'st_cycle_5', title: 'Road Explorer', description: 'Completed 5 cycling rides.', category: 'cycling', rarity: 'rare', iconKey: 'cycle', unlockCondition: 'Log 5 cycling activities', targetCount: 5, requiredSportId: 'cycling' },
  // Sports
  { stampId: 'st_football', title: 'Football Stamp', description: 'Recorded a football practice or match.', category: 'sports', rarity: 'uncommon', iconKey: 'football', unlockCondition: 'Log 1 football session', targetCount: 1, requiredSportId: 'football' },
  { stampId: 'st_cricket', title: 'Cricket Stamp', description: 'Recorded a cricket session.', category: 'sports', rarity: 'uncommon', iconKey: 'cricket', unlockCondition: 'Log 1 cricket session', targetCount: 1, requiredSportId: 'cricket' },
  { stampId: 'st_badminton', title: 'Badminton Stamp', description: 'Recorded a badminton rally or match.', category: 'sports', rarity: 'uncommon', iconKey: 'badminton', unlockCondition: 'Log 1 badminton session', targetCount: 1, requiredSportId: 'badminton' },
  { stampId: 'st_basketball', title: 'Basketball Stamp', description: 'Recorded a basketball session.', category: 'sports', rarity: 'uncommon', iconKey: 'basketball', unlockCondition: 'Log 1 basketball session', targetCount: 1, requiredSportId: 'basketball' },
  { stampId: 'st_volleyball', title: 'Volleyball Stamp', description: 'Recorded a volleyball session.', category: 'sports', rarity: 'uncommon', iconKey: 'volleyball', unlockCondition: 'Log 1 volleyball session', targetCount: 1, requiredSportId: 'volleyball' },
  { stampId: 'st_tt', title: 'Table Tennis Stamp', description: 'Recorded a table tennis match or practice.', category: 'sports', rarity: 'uncommon', iconKey: 'tt', unlockCondition: 'Log 1 table tennis session', targetCount: 1, requiredSportId: 'table_tennis' },
  // Water Sports
  { stampId: 'st_swim_1', title: 'Swimming Explorer', description: 'Logged your first swimming session.', category: 'water_sports', rarity: 'rare', iconKey: 'swim', unlockCondition: 'Log 1 swimming session', targetCount: 1, requiredSportId: 'swimming' },
  // Movement & Mobility
  { stampId: 'st_mob_1', title: 'First Mobility Session', description: 'Completed your first guided mobility or desk break.', category: 'movement', rarity: 'common', iconKey: 'mobility', unlockCondition: 'Complete 1 mobility session', targetCount: 1 },
  { stampId: 'st_mob_5', title: 'Stretching Explorer', description: 'Completed 5 mobility or stretching sessions.', category: 'movement', rarity: 'uncommon', iconKey: 'mobility', unlockCondition: 'Complete 5 mobility sessions', targetCount: 5 },
  { stampId: 'st_mob_10', title: 'Movement Explorer', description: 'Completed 10 mobility sessions.', category: 'movement', rarity: 'rare', iconKey: 'mobility', unlockCondition: 'Complete 10 mobility sessions', targetCount: 10 },
  // Home Workout
  { stampId: 'st_hw_1', title: 'First Workout', description: 'Completed your first guided or studio home workout.', category: 'home_workout', rarity: 'common', iconKey: 'workout', unlockCondition: 'Complete 1 home workout', targetCount: 1 },
  { stampId: 'st_hw_5', title: 'Home Workout Explorer', description: 'Completed 5 home workout sessions.', category: 'home_workout', rarity: 'uncommon', iconKey: 'workout', unlockCondition: 'Complete 5 home workouts', targetCount: 5 },
  { stampId: 'st_routine_creator', title: 'Routine Creator', description: 'Created your own custom home workout routine.', category: 'home_workout', rarity: 'rare', iconKey: 'creator', unlockCondition: 'Create 1 custom routine', targetCount: 1 },
  // Multi-Activity
  { stampId: 'st_multi_sport_3', title: 'Multi-Sport Explorer', description: 'Explored 3 distinct sports categories.', category: 'multi_activity', rarity: 'epic', iconKey: 'trophy', unlockCondition: 'Log 3 distinct sports', targetCount: 3, requiredDistinctSports: 3 },
  { stampId: 'st_all_round_5', title: 'All-Round Explorer', description: 'Collected activity logs across 5 distinct categories.', category: 'multi_activity', rarity: 'legendary', iconKey: 'compass', unlockCondition: 'Log 5 distinct activity categories', targetCount: 5, requiredDistinctCategories: 5 },
  // Special Edition
  { stampId: 'st_founding_explorer', title: 'Founding Explorer Edition', description: 'Special edition stamp for unlocking your first 3 passport stamps.', category: 'special_edition', rarity: 'special_edition', iconKey: 'star', unlockCondition: 'Unlock 3 other stamps', targetCount: 3 },
];

export function createEmptyPassport(userId: string): PassportCollection {
  const safeUid = userId || 'usr_guest';
  return {
    passportId: `pass_${safeUid.slice(0, 8)}`,
    userId: safeUid,
    unlockedStamps: {},
    activityHistory: [],
    customActivityEntries: [],
    favouriteStampIds: [],
    lastUpdatedAt: new Date().toISOString(),
    schemaVersion: 1,
  };
}

export function validatePassportRecord(entry: unknown): entry is PassportActivityEntry {
  if (!entry || typeof entry !== 'object') return false;
  const e = entry as Record<string, unknown>;
  return (
    typeof e.id === 'string' &&
    e.id.trim().length > 0 &&
    typeof e.title === 'string' &&
    e.title.trim().length > 0 &&
    typeof e.dateKey === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(e.dateKey) &&
    typeof e.category === 'string' &&
    typeof e.source === 'string' &&
    typeof e.recordedAt === 'string'
  );
}

export function getActivityCategoryCount(activities: PassportActivityEntry[]): number {
  return new Set(activities.map((a) => a.category)).size;
}

export function getDistinctSportsCount(activities: PassportActivityEntry[]): number {
  const sports = new Set<string>();
  for (const a of activities) {
    if (a.sportId) sports.add(a.sportId);
  }
  return sports.size;
}

export function getStampProgress(
  def: ActivityStampDefinition,
  activities: PassportActivityEntry[],
  unlockedCount = 0,
  customRoutineCount = 0
): number {
  if (def.stampId === 'st_routine_creator') {
    return customRoutineCount;
  }
  if (def.stampId === 'st_founding_explorer') {
    return unlockedCount;
  }
  if (def.requiredDistinctSports) {
    return getDistinctSportsCount(activities);
  }
  if (def.requiredDistinctCategories) {
    return getActivityCategoryCount(activities);
  }
  if (def.requiredSportId) {
    return activities.filter((a) => a.sportId === def.requiredSportId).length;
  }
  return activities.filter((a) => a.category === def.category).length;
}

/**
 * Pure deterministic unlock evaluator.
 * - Rejects invalid activities.
 * - Deduplicates activity history by id.
 * - Preserves earliest valid unlock timestamp.
 * - Never awards duplicate stamps.
 */
export function evaluateActivityStampUnlocks(
  collection: PassportCollection,
  incomingActivities: PassportActivityEntry[],
  customRoutineCount = 0
): PassportEvaluationResult {
  const seenIds = new Set(collection.activityHistory.map((a) => a.id));
  const mergedHistory = [...collection.activityHistory];

  for (const entry of incomingActivities) {
    if (!validatePassportRecord(entry)) continue;
    if (seenIds.has(entry.id)) continue;
    seenIds.add(entry.id);
    mergedHistory.push(entry);
  }

  mergedHistory.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  const chronological = [...mergedHistory].sort(
    (a, b) => a.recordedAt.localeCompare(b.recordedAt) || a.id.localeCompare(b.id)
  );

  const nextUnlocked: Record<string, ActivityStamp> = { ...collection.unlockedStamps };
  const newlyUnlocked: ActivityStamp[] = [];

  // Pass 1: all non-special-edition stamps
  for (const def of STAMP_CATALOG) {
    if (def.stampId === 'st_founding_explorer') continue;
    if (nextUnlocked[def.stampId]) continue; // Already unlocked — preserve earliest timestamp

    const progress = getStampProgress(def, mergedHistory, 0, customRoutineCount);
    if (progress >= def.targetCount) {
      let sourceEntry: PassportActivityEntry | null = null;
      if (def.requiredDistinctSports) {
        const seenSports = new Set<string>();
        for (const a of chronological) {
          if (a.sportId) {
            seenSports.add(a.sportId);
            if (seenSports.size >= def.targetCount) {
              sourceEntry = a;
              break;
            }
          }
        }
      } else if (def.requiredDistinctCategories) {
        const seenCats = new Set<string>();
        for (const a of chronological) {
          seenCats.add(a.category);
          if (seenCats.size >= def.targetCount) {
            sourceEntry = a;
            break;
          }
        }
      } else {
        const matching = chronological.filter((a) =>
          def.requiredSportId ? a.sportId === def.requiredSportId : a.category === def.category
        );
        sourceEntry = matching[def.targetCount - 1] || matching[matching.length - 1] || chronological[0] || null;
      }

      const unlockedStamp: ActivityStamp = {
        ...def,
        unlockedAt: sourceEntry?.recordedAt || new Date().toISOString(),
        sourceActivityId: sourceEntry?.id || (def.stampId === 'st_routine_creator' ? 'custom_routine' : null),
        sourceActivityType: sourceEntry?.source || (def.stampId === 'st_routine_creator' ? 'custom_routine' : null),
      };
      nextUnlocked[def.stampId] = unlockedStamp;
      newlyUnlocked.push(unlockedStamp);
    }
  }

  // Pass 2: Special edition stamp based on other unlocked stamps
  const specialDef = STAMP_CATALOG.find((d) => d.stampId === 'st_founding_explorer');
  if (specialDef && !nextUnlocked[specialDef.stampId]) {
    const otherUnlockedCount = Object.keys(nextUnlocked).length;
    if (otherUnlockedCount >= specialDef.targetCount) {
      const specialStamp: ActivityStamp = {
        ...specialDef,
        unlockedAt: new Date().toISOString(),
        sourceActivityId: 'milestone_3_stamps',
        sourceActivityType: null,
      };
      nextUnlocked[specialDef.stampId] = specialStamp;
      newlyUnlocked.push(specialStamp);
    }
  }

  return {
    collection: {
      ...collection,
      unlockedStamps: nextUnlocked,
      activityHistory: mergedHistory.slice(0, 500),
      lastUpdatedAt: new Date().toISOString(),
    },
    newlyUnlocked,
  };
}

export function getUnlockedStamps(collection: PassportCollection): ActivityStamp[] {
  return Object.values(collection.unlockedStamps).sort((a, b) =>
    (b.unlockedAt || '').localeCompare(a.unlockedAt || '')
  );
}

export function getLockedStamps(collection: PassportCollection): ActivityStampDefinition[] {
  return STAMP_CATALOG.filter((d) => !collection.unlockedStamps[d.stampId]);
}

export function getPassportCompletionPercentage(collection: PassportCollection): number {
  if (STAMP_CATALOG.length === 0) return 0;
  return Math.min(
    100,
    Math.round((Object.keys(collection.unlockedStamps).length / STAMP_CATALOG.length) * 100)
  );
}

export function getPassportProfile(collection: PassportCollection): PassportProfile {
  return {
    userId: collection.userId,
    passportId: collection.passportId,
    createdAt: collection.activityHistory[collection.activityHistory.length - 1]?.recordedAt || collection.lastUpdatedAt,
    updatedAt: collection.lastUpdatedAt,
    totalUniqueStamps: Object.keys(collection.unlockedStamps).length,
    totalAvailableStamps: STAMP_CATALOG.length,
  };
}

/** Toggle favourite stamp — strictly rejects locked stamps so they can never be showcased. */
export function toggleFavouriteStamp(
  collection: PassportCollection,
  stampId: string
): PassportCollection {
  if (!collection.unlockedStamps[stampId]) return collection;
  const exists = collection.favouriteStampIds.includes(stampId);
  return {
    ...collection,
    favouriteStampIds: exists
      ? collection.favouriteStampIds.filter((id) => id !== stampId)
      : [...collection.favouriteStampIds, stampId].slice(0, 6),
    lastUpdatedAt: new Date().toISOString(),
  };
}

/** Privacy-safe export object (strips internal userId and private notes). */
export function buildPrivacySafePassportExport(
  collection: PassportCollection,
  ownerDisplayName: string
): Record<string, unknown> {
  return {
    format: 'focusflow-fitness-passport-v1',
    exportedAt: new Date().toISOString(),
    ownerDisplayName: ownerDisplayName || 'FocusFlow Explorer',
    totalUnlocked: Object.keys(collection.unlockedStamps).length,
    totalAvailable: STAMP_CATALOG.length,
    completionPct: getPassportCompletionPercentage(collection),
    unlockedStamps: getUnlockedStamps(collection).map((s) => ({
      stampId: s.stampId,
      title: s.title,
      category: s.category,
      rarity: s.rarity,
      unlockedAt: s.unlockedAt,
    })),
    lockedCount: getLockedStamps(collection).length,
  };
}

export function getRarityDistribution(
  collection: PassportCollection
): Record<StampRarity, number> {
  const dist: Record<StampRarity, number> = {
    common: 0,
    uncommon: 0,
    rare: 0,
    epic: 0,
    legendary: 0,
    special_edition: 0,
  };
  for (const s of Object.values(collection.unlockedStamps)) {
    dist[s.rarity] = (dist[s.rarity] || 0) + 1;
  }
  return dist;
}

export function getPassportCollection(uid?: string | null): PassportCollection {
  const safeUid = uid || 'usr_guest';
  if (typeof window === 'undefined') return createEmptyPassport(safeUid);
  try {
    const raw = window.localStorage.getItem(`${PASSPORT_STORAGE_PREFIX}${safeUid}`);
    if (!raw) return createEmptyPassport(safeUid);
    const parsed = JSON.parse(raw) as Partial<PassportCollection>;
    const base = createEmptyPassport(safeUid);
    return {
      ...base,
      ...parsed,
      userId: safeUid,
      unlockedStamps:
        parsed.unlockedStamps && typeof parsed.unlockedStamps === 'object'
          ? parsed.unlockedStamps
          : {},
      activityHistory: Array.isArray(parsed.activityHistory) ? parsed.activityHistory : [],
      customActivityEntries: Array.isArray(parsed.customActivityEntries)
        ? parsed.customActivityEntries
        : [],
      favouriteStampIds: Array.isArray(parsed.favouriteStampIds)
        ? parsed.favouriteStampIds.filter((id) => Boolean(parsed.unlockedStamps?.[id]))
        : [],
      schemaVersion: 1,
    };
  } catch {
    return createEmptyPassport(safeUid);
  }
}

export function savePassportCollection(
  uid: string | null | undefined,
  collection: PassportCollection
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${PASSPORT_STORAGE_PREFIX}${uid || 'usr_guest'}`,
      JSON.stringify(collection)
    );
  } catch {
    // ignore storage errors
  }
}

export function mapSportToStampCategory(sportId: string): StampCategory {
  if (sportId === 'walking') return 'walking';
  if (sportId === 'running') return 'running';
  if (sportId === 'cycling') return 'cycling';
  if (sportId === 'swimming') return 'water_sports';
  if (sportId === 'dancing') return 'movement';
  return 'sports';
}
