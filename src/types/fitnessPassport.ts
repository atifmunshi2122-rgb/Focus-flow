/**
 * Fitness Passport & Activity Stamp Collection System — Types
 * 100% deterministic, zero AI, cosmetic rarity based on activity exploration (never body/weight/calories).
 */

export type StampCategory =
  | 'walking'
  | 'running'
  | 'cycling'
  | 'sports'
  | 'water_sports'
  | 'movement'
  | 'home_workout'
  | 'multi_activity'
  | 'special_edition';

export type StampRarity =
  | 'common'
  | 'uncommon'
  | 'rare'
  | 'epic'
  | 'legendary'
  | 'special_edition';

export type PassportActivitySource =
  | 'home_workout'
  | 'studio_session'
  | 'sports_session'
  | 'mobility_session'
  | 'custom_routine'
  | 'custom_activity';

export interface PassportActivityEntry {
  id: string;
  title: string;
  category: StampCategory;
  sportId?: string;
  dateKey: string; // YYYY-MM-DD
  durationMinutes?: number;
  source: PassportActivitySource;
  notes?: string;
  recordedAt: string; // ISO
}

export interface ActivityStampDefinition {
  stampId: string;
  title: string;
  description: string;
  category: StampCategory;
  rarity: StampRarity;
  iconKey: string;
  unlockCondition: string;
  targetCount: number;
  requiredSportId?: string;
  requiredDistinctCategories?: number;
  requiredDistinctSports?: number;
}

export interface ActivityStamp extends ActivityStampDefinition {
  unlockedAt: string | null;
  sourceActivityId: string | null;
  sourceActivityType: PassportActivitySource | null;
}

export interface PassportProfile {
  userId: string;
  passportId: string;
  createdAt: string;
  updatedAt: string;
  totalUniqueStamps: number;
  totalAvailableStamps: number;
}

export interface PassportCollection {
  passportId: string;
  userId: string;
  unlockedStamps: Record<string, ActivityStamp>;
  activityHistory: PassportActivityEntry[];
  customActivityEntries: PassportActivityEntry[];
  favouriteStampIds: string[];
  lastUpdatedAt: string;
  schemaVersion: 1;
}

export interface PassportEvaluationResult {
  collection: PassportCollection;
  newlyUnlocked: ActivityStamp[];
}
