import type { GameThemeId } from '../gamification/gameMode/gameModeStore.ts';

export type PassportThemeId = GameThemeId;

export type PassportRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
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
};

export interface PublicMilestone {
  id: string;
  title: string;
  occurredAtMonth?: string; // YYYY-MM only, omitted when historical date was not recorded
}

export interface PublicAchievement {
  id: string;
  title: string;
  description?: string;
  rarity: PassportRarity;
  unlockedAtMonth?: string; // YYYY-MM only, omitted when historical date was not recorded
}

export interface AchievementPassportSnapshot {
  schemaVersion: 1;
  publishedAt: string;
  displayName?: string;
  avatarUrl?: string;
  themeId?: PassportThemeId;
  rankCode?: string;
  rankTitle?: string;
  level?: number;
  xp?: number;
  xpToNextLevel?: number;
  totalFocusSessions?: number;
  totalFocusMinutes?: number;
  completedQuestsCount?: number;
  todayVerifiedPomodoros?: number;
  clearedDungeonsCount?: number;
  completedStudyTopicsCount?: number;
  academicLevel?: number;
  academicMilestones?: PublicMilestone[];
  habitConsistencyPct?: number;
  bestStreakDays?: number;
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
