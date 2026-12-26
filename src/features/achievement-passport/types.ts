import type { GameThemeId } from '../gamification/gameMode/gameModeStore.ts';

export type PassportThemeId = GameThemeId;

export type PassportRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic' | 'divine';
export type MetricTrust = 'owner-published' | 'server-derived';

export interface PassportVisibility {
  displayName: boolean;
  avatar: boolean;
  theme: boolean;
  rank: boolean;
  levelAndXp: boolean;
  focusTotals: boolean;
  questTotals: boolean;
  studyAggregate: boolean;
  habitAggregate: boolean;
  achievements: boolean;
  timeline: boolean;
  // Passport 3.0 optional owner-controlled visibility categories (default OFF)
  rankShowcase?: boolean;
  rankHistory?: boolean;
  personalRecords?: boolean;
  academicArchive?: boolean;
  expandedStats?: boolean;
}

export const DEFAULT_PASSPORT_VISIBILITY: PassportVisibility = {
  displayName: true,
  avatar: true,
  theme: true,
  rank: true,
  levelAndXp: true,
  focusTotals: true,
  questTotals: true,
  studyAggregate: true,
  habitAggregate: true,
  achievements: true,
  timeline: true,
  rankShowcase: false,
  rankHistory: false,
  personalRecords: false,
  academicArchive: false,
  expandedStats: false,
};

export interface PublicMilestone {
  id: string;
  title: string;
  occurredAtMonth?: string; // YYYY-MM only, omitted when historical date was not recorded
  category?: 'academic' | 'focus' | 'hunter' | 'achievement' | 'consistency';
}

export interface PublicAchievement {
  id: string;
  title: string;
  description?: string;
  rarity: PassportRarity;
  unlockedAtMonth?: string; // YYYY-MM only, omitted when historical date was not recorded
  category?: 'hunter' | 'academic' | 'focus' | 'consistency' | 'quest' | 'milestone';
  source?: string;
}

export interface PublicRankHistoryEntry {
  id: string;
  fromRankCode?: string;
  toRankCode: string;
  toRankTitle?: string;
  promotedAtMonth?: string; // YYYY-MM only, omitted when not recorded
}

export interface PublicPersonalRecord {
  id: string;
  label: string;
  valueText: string;
  description?: string;
  recordedAtMonth?: string;
  category: 'focus' | 'academic' | 'consistency' | 'hunter' | 'achievement';
}

export interface AchievementPassportSnapshot {
  schemaVersion: 1;
  publishedAt: string;
  displayName?: string;
  avatarUrl?: string;
  themeId?: PassportThemeId;
  rankId?: string;
  rankCode?: string;
  rankTitle?: string;
  equippedTitle?: string;
  nextRankId?: string;
  nextRankCode?: string;
  nextRankTitle?: string;
  nextRankRequirementPomodoros?: number;
  currentRankBasePomodoros?: number;
  rankProgressPomodoros?: number;
  rankHistory?: PublicRankHistoryEntry[];
  level?: number;
  xp?: number;
  xpToNextLevel?: number;
  totalFocusSessions?: number;
  totalFocusMinutes?: number;
  longestFocusSessionMinutes?: number;
  bestDailyFocusMinutes?: number;
  completedQuestsCount?: number;
  todayVerifiedPomodoros?: number;
  clearedDungeonsCount?: number;
  completedStudyTopicsCount?: number;
  completedRevisionsCount?: number;
  completedGoalsCount?: number;
  verifiedStudySessionsCount?: number;
  academicLevel?: number;
  academicXp?: number;
  studyRpgLevel?: number;
  academicMilestones?: PublicMilestone[];
  habitConsistencyPct?: number;
  bestStreakDays?: number;
  personalRecords?: PublicPersonalRecord[];
  achievements?: PublicAchievement[];
  timeline?: PublicMilestone[];
  metricTrust: MetricTrust;
}

export interface PassportPublishResponse {
  token: string;
  shareUrl: string;
  snapshot: AchievementPassportSnapshot;
  rotated?: boolean;
}

export interface PassportUpdateResponse {
  updated: boolean;
  publishedAt: string;
  snapshot: AchievementPassportSnapshot;
}

export interface PassportRevokeResponse {
  revoked: boolean;
}

export interface PassportStatusResponse {
  active: boolean;
  publishedAt?: string;
  updatedAt?: string;
}
