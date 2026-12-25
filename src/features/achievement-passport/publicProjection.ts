import type {
  AchievementPassportSnapshot,
  MetricTrust,
  PassportRarity,
  PassportThemeId,
  PassportVisibility,
  PublicAchievement,
  PublicMilestone,
} from './types.ts';

export const ALLOWED_PASSPORT_THEMES = new Set<PassportThemeId>([
  'solo_leveling',
  'jujutsu_kaisen',
  'soulsborne',
  'cyberpunk',
  'minimal_rpg',
]);

export const MAX_PASSPORT_ACHIEVEMENTS = 40;
export const MAX_PASSPORT_MILESTONES = 20;
export const MAX_PASSPORT_NAME = 48;
export const MAX_PASSPORT_DESCRIPTION = 120;
export const MAX_PASSPORT_PAYLOAD_BYTES = 25 * 1024;

export interface PassportSourceInput {
  displayName?: unknown;
  avatarUrl?: unknown;
  themeId?: unknown;
  rankCode?: unknown;
  rankTitle?: unknown;
  level?: unknown;
  xp?: unknown;
  xpToNextLevel?: unknown;
  totalFocusSessions?: unknown;
  totalFocusMinutes?: unknown;
  completedQuestsCount?: unknown;
  todayVerifiedPomodoros?: unknown;
  clearedDungeonsCount?: unknown;
  completedStudyTopicsCount?: unknown;
  academicLevel?: unknown;
  academicMilestones?: unknown;
  habitConsistencyPct?: unknown;
  bestStreakDays?: unknown;
  achievements?: unknown;
  timeline?: unknown;
  metricTrust?: MetricTrust;
}

function safeText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

function safeCount(value: unknown, max = 2_000_000_000): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.max(0, Math.min(max, Math.floor(value)));
}

export function safePassportAvatarUrl(value: unknown): string | undefined {
  const candidate = safeText(value, 500);
  if (!candidate) return undefined;
  if (candidate.startsWith('/assets/') && !candidate.includes('..')) {
    return candidate;
  }
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function safePassportMonth(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}/.test(value)) return undefined;
  const month = value.slice(0, 7);
  const monthNumber = Number(month.slice(5, 7));
  return monthNumber >= 1 && monthNumber <= 12 ? month : undefined;
}

const VALID_RARITIES = new Set<PassportRarity>([
  'common',
  'uncommon',
  'rare',
  'epic',
  'legendary',
]);

function projectMilestone(value: unknown): PublicMilestone | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const item = value as Record<string, unknown>;
  const id = safeText(item.id, 64);
  const title = safeText(item.title, 64);
  const occurredAtMonth = safePassportMonth(item.occurredAt ?? item.occurredAtMonth);
  if (!id || !title || item.publishable !== true) return undefined;
  return {
    id,
    title,
    ...(occurredAtMonth ? { occurredAtMonth } : {}),
  };
}

function projectAchievement(value: unknown): PublicAchievement | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const item = value as Record<string, unknown>;
  const id = safeText(item.id, 64);
  const title = safeText(item.title, 64);
  const unlockedAtMonth = safePassportMonth(item.unlockedAt ?? item.unlockedAtMonth);
  const rarity = VALID_RARITIES.has(String(item.rarity) as PassportRarity)
    ? (String(item.rarity) as PassportRarity)
    : 'common';
  if (!id || !title || item.unlocked !== true) {
    return undefined;
  }
  const description = safeText(item.description, MAX_PASSPORT_DESCRIPTION);
  return {
    id,
    title,
    ...(description ? { description } : {}),
    rarity,
    ...(unlockedAtMonth ? { unlockedAtMonth } : {}),
  };
}

export function validateVisibilityOptions(value: unknown): PassportVisibility | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const keys: Array<keyof PassportVisibility> = [
    'displayName',
    'avatar',
    'theme',
    'rank',
    'levelAndXp',
    'focusTotals',
    'questTotals',
    'studyAggregate',
    'habitAggregate',
    'achievements',
    'timeline',
  ];
  const result = {} as PassportVisibility;
  for (const key of keys) {
    if (typeof v[key] !== 'boolean') return null;
    result[key] = v[key] as boolean;
  }
  return result;
}

/**
 * Strict allowlist projection for Public Achievement Passport snapshots.
 * Drops all unknown fields, enforces payload/array/string bounds, and never serializes private records.
 */
export function buildPublicPassportProjection(
  source: PassportSourceInput,
  visibility: PassportVisibility,
  publishedAt = new Date().toISOString(),
  forcedTrust: MetricTrust = 'owner-published'
): AchievementPassportSnapshot {
  const snapshot: AchievementPassportSnapshot = {
    schemaVersion: 1,
    publishedAt,
    metricTrust: forcedTrust,
  };

  if (visibility.displayName) {
    const name = safeText(source.displayName, MAX_PASSPORT_NAME);
    if (name) snapshot.displayName = name;
  }
  if (visibility.avatar) {
    const avatar = safePassportAvatarUrl(source.avatarUrl);
    if (avatar) snapshot.avatarUrl = avatar;
  }
  if (
    visibility.theme &&
    typeof source.themeId === 'string' &&
    ALLOWED_PASSPORT_THEMES.has(source.themeId as PassportThemeId)
  ) {
    snapshot.themeId = source.themeId as PassportThemeId;
  }
  if (visibility.rank) {
    const rankCode = safeText(source.rankCode, 20);
    const rankTitle = safeText(source.rankTitle, 64);
    if (rankCode) snapshot.rankCode = rankCode;
    if (rankTitle) snapshot.rankTitle = rankTitle;
  }
  if (visibility.levelAndXp) {
    const level = safeCount(source.level, 100_000);
    const xp = safeCount(source.xp);
    const xpToNext = safeCount(source.xpToNextLevel);
    if (level !== undefined) snapshot.level = level;
    if (xp !== undefined) snapshot.xp = xp;
    if (xpToNext !== undefined) snapshot.xpToNextLevel = xpToNext;
  }
  if (visibility.focusTotals) {
    const sessions = safeCount(source.totalFocusSessions);
    const minutes = safeCount(source.totalFocusMinutes);
    if (sessions !== undefined) snapshot.totalFocusSessions = sessions;
    if (minutes !== undefined) snapshot.totalFocusMinutes = minutes;
  }
  if (visibility.questTotals) {
    const quests = safeCount(source.completedQuestsCount);
    const todayPomos = safeCount(source.todayVerifiedPomodoros, 500);
    const dungeons = safeCount(source.clearedDungeonsCount);
    if (quests !== undefined) snapshot.completedQuestsCount = quests;
    if (todayPomos !== undefined) snapshot.todayVerifiedPomodoros = todayPomos;
    if (dungeons !== undefined) snapshot.clearedDungeonsCount = dungeons;
  }
  if (visibility.studyAggregate) {
    const topics = safeCount(source.completedStudyTopicsCount);
    const acadLevel = safeCount(source.academicLevel, 100_000);
    if (topics !== undefined) snapshot.completedStudyTopicsCount = topics;
    if (acadLevel !== undefined) snapshot.academicLevel = acadLevel;
    if (Array.isArray(source.academicMilestones)) {
      snapshot.academicMilestones = source.academicMilestones
        .slice(0, MAX_PASSPORT_MILESTONES)
        .map(projectMilestone)
        .filter((value): value is PublicMilestone => Boolean(value));
    }
  }
  if (visibility.habitAggregate) {
    const consistency = safeCount(source.habitConsistencyPct, 100);
    const streak = safeCount(source.bestStreakDays, 100_000);
    if (consistency !== undefined) snapshot.habitConsistencyPct = consistency;
    if (streak !== undefined) snapshot.bestStreakDays = streak;
  }
  if (visibility.achievements && Array.isArray(source.achievements)) {
    snapshot.achievements = source.achievements
      .slice(0, MAX_PASSPORT_ACHIEVEMENTS)
      .map(projectAchievement)
      .filter((value): value is PublicAchievement => Boolean(value));
  }
  if (visibility.timeline && Array.isArray(source.timeline)) {
    snapshot.timeline = source.timeline
      .slice(0, MAX_PASSPORT_MILESTONES)
      .map(projectMilestone)
      .filter((value): value is PublicMilestone => Boolean(value));
  }

  const payloadSize = new TextEncoder().encode(JSON.stringify(snapshot)).byteLength;
  if (payloadSize > MAX_PASSPORT_PAYLOAD_BYTES) {
    throw new Error('Achievement Passport snapshot exceeds the 25 KB limit.');
  }
  return snapshot;
}
