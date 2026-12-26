import type {
  AchievementPassportSnapshot,
  MetricTrust,
  PassportRarity,
  PassportThemeId,
  PassportVisibility,
  PublicAchievement,
  PublicCosmeticBadge,
  PublicMilestone,
  PublicPersonalRecord,
  PublicRankHistoryEntry,
  PublicSkillBadge,
  PublicTitle,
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
  rankId?: unknown;
  rankStageId?: unknown;
  rankStageOrder?: unknown;
  rankCode?: unknown;
  rankTitle?: unknown;
  equippedTitle?: unknown;
  previousRankStageId?: unknown;
  previousRankCode?: unknown;
  nextRankId?: unknown;
  nextRankStageId?: unknown;
  nextRankCode?: unknown;
  nextRankTitle?: unknown;
  rankProgressCurrent?: unknown;
  rankProgressTarget?: unknown;
  rankProgressPercent?: unknown;
  rankRemainingRequirement?: unknown;
  nextRankRequirementPomodoros?: unknown;
  currentRankBasePomodoros?: unknown;
  rankProgressPomodoros?: unknown;
  rankHistory?: unknown;
  level?: unknown;
  overallXp?: unknown;
  xp?: unknown;
  xpToNextLevel?: unknown;
  totalFocusSessions?: unknown;
  totalFocusMinutes?: unknown;
  longestFocusSessionMinutes?: unknown;
  bestDailyFocusMinutes?: unknown;
  completedQuestsCount?: unknown;
  todayVerifiedPomodoros?: unknown;
  clearedDungeonsCount?: unknown;
  completedStudyTopicsCount?: unknown;
  completedRevisionsCount?: unknown;
  completedGoalsCount?: unknown;
  verifiedStudySessionsCount?: unknown;
  academicLevel?: unknown;
  academicXp?: unknown;
  studyRpgLevel?: unknown;
  studyRpgXp?: unknown;
  academicMilestones?: unknown;
  habitConsistencyPct?: unknown;
  bestStreakDays?: unknown;
  personalRecords?: unknown;
  achievements?: unknown;
  titles?: unknown;
  unlockedSkills?: unknown;
  ownedCosmetics?: unknown;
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
  'mythic',
  'divine',
]);

const VALID_MILESTONE_CATEGORIES = new Set<NonNullable<PublicMilestone['category']>>([
  'academic',
  'focus',
  'hunter',
  'achievement',
  'consistency',
]);

const VALID_ACHIEVEMENT_CATEGORIES = new Set<NonNullable<PublicAchievement['category']>>([
  'hunter',
  'academic',
  'focus',
  'consistency',
  'quest',
  'milestone',
]);

function projectMilestone(value: unknown): PublicMilestone | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const item = value as Record<string, unknown>;
  const id = safeText(item.id, 64);
  const title = safeText(item.title, 64);
  const occurredAtMonth = safePassportMonth(item.occurredAt ?? item.occurredAtMonth);
  const category = VALID_MILESTONE_CATEGORIES.has(item.category as NonNullable<PublicMilestone['category']>)
    ? (item.category as NonNullable<PublicMilestone['category']>)
    : undefined;
  if (!id || !title || item.publishable !== true) return undefined;
  return {
    id,
    title,
    ...(occurredAtMonth ? { occurredAtMonth } : {}),
    ...(category ? { category } : {}),
  };
}

function projectRankHistoryEntry(value: unknown): PublicRankHistoryEntry | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const item = value as Record<string, unknown>;
  const id = safeText(item.id, 64);
  const toRankCode = safeText(item.toRankCode, 32);
  if (!id || !toRankCode) return undefined;
  const fromRankCode = safeText(item.fromRankCode, 32);
  const toRankTitle = safeText(item.toRankTitle, 64);
  const promotedAtMonth = safePassportMonth(item.promotedAt ?? item.promotedAtMonth);
  return {
    id,
    ...(fromRankCode ? { fromRankCode } : {}),
    toRankCode,
    ...(toRankTitle ? { toRankTitle } : {}),
    ...(promotedAtMonth ? { promotedAtMonth } : {}),
  };
}

function projectPersonalRecord(value: unknown): PublicPersonalRecord | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const item = value as Record<string, unknown>;
  const id = safeText(item.id, 64);
  const label = safeText(item.label, 64);
  const valueText = safeText(item.valueText, 48);
  const cat = String(item.category || '');
  if (!id || !label || !valueText) return undefined;
  if (!['focus', 'academic', 'consistency', 'hunter', 'achievement'].includes(cat)) {
    return undefined;
  }
  const description = safeText(item.description, 100);
  const recordedAtMonth = safePassportMonth(item.recordedAt ?? item.recordedAtMonth);
  return {
    id,
    label,
    valueText,
    ...(description ? { description } : {}),
    ...(recordedAtMonth ? { recordedAtMonth } : {}),
    category: cat as PublicPersonalRecord['category'],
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
  const category = VALID_ACHIEVEMENT_CATEGORIES.has(item.category as NonNullable<PublicAchievement['category']>)
    ? (item.category as NonNullable<PublicAchievement['category']>)
    : undefined;
  const source = safeText(item.source, 32);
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
    ...(category ? { category } : {}),
    ...(source ? { source } : {}),
  };
}

function projectTitle(value: unknown): PublicTitle | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const item = value as Record<string, unknown>;
  const id = safeText(item.id, 64);
  const label = safeText(item.label, 64);
  if (!id || !label) return undefined;
  const rarity = VALID_RARITIES.has(String(item.rarity) as PassportRarity)
    ? (String(item.rarity) as PassportRarity)
    : 'common';
  const requirement = safeText(item.requirement, 100);
  const unlockedAtMonth = safePassportMonth(item.unlockedAt ?? item.unlockedAtMonth);
  return {
    id,
    label,
    ...(requirement ? { requirement } : {}),
    rarity,
    ...(item.equipped === true ? { equipped: true } : {}),
    ...(unlockedAtMonth ? { unlockedAtMonth } : {}),
  };
}

function projectSkill(value: unknown): PublicSkillBadge | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const item = value as Record<string, unknown>;
  const id = safeText(item.id, 64);
  const name = safeText(item.name, 64);
  const branch = String(item.branch || '');
  const rarity = safeText(item.rarity, 24) || 'common';
  if (!id || !name) return undefined;
  if (branch !== 'academic' && branch !== 'combat' && branch !== 'universal') return undefined;
  return { id, name, branch, rarity };
}

function projectCosmetic(value: unknown): PublicCosmeticBadge | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const item = value as Record<string, unknown>;
  const id = safeText(item.id, 64);
  const name = safeText(item.name, 64);
  const slot = safeText(item.slot, 32);
  if (!id || !name || !slot) return undefined;
  return { id, name, slot, ...(item.equipped === true ? { equipped: true } : {}) };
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
  const optionalKeys: Array<keyof PassportVisibility> = [
    'rankShowcase',
    'rankHistory',
    'personalRecords',
    'academicArchive',
    'expandedStats',
    'titles',
    'loadoutShowcase',
  ];
  for (const key of optionalKeys) {
    if (v[key] !== undefined) {
      if (typeof v[key] !== 'boolean') return null;
      result[key] = v[key] as boolean;
    }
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
    const rankId = safeText(source.rankId, 24);
    const rankStageId = safeText(source.rankStageId, 24);
    const rankStageOrder = safeCount(source.rankStageOrder, 21);
    const rankCode = safeText(source.rankCode, 32);
    const rankTitle = safeText(source.rankTitle, 64);
    const equippedTitle = safeText(source.equippedTitle, 64);
    if (rankId) snapshot.rankId = rankId;
    if (rankStageId) snapshot.rankStageId = rankStageId;
    if (rankStageOrder !== undefined && rankStageOrder >= 1) snapshot.rankStageOrder = rankStageOrder;
    if (rankCode) snapshot.rankCode = rankCode;
    if (rankTitle) snapshot.rankTitle = rankTitle;
    if (equippedTitle) snapshot.equippedTitle = equippedTitle;
  }
  if (visibility.rankShowcase === true) {
    const previousRankStageId = safeText(source.previousRankStageId, 24);
    const previousRankCode = safeText(source.previousRankCode, 32);
    const nextRankId = safeText(source.nextRankId, 24);
    const nextRankStageId = safeText(source.nextRankStageId, 24);
    const nextRankCode = safeText(source.nextRankCode, 32);
    const nextRankTitle = safeText(source.nextRankTitle, 96);
    const rpCurrent = safeCount(source.rankProgressCurrent);
    const rpTarget = safeCount(source.rankProgressTarget);
    const rpPercent = safeCount(source.rankProgressPercent, 100);
    const rpRemaining = safeCount(source.rankRemainingRequirement);
    const reqPomos = safeCount(source.nextRankRequirementPomodoros);
    const basePomos = safeCount(source.currentRankBasePomodoros);
    const progressPomos = safeCount(source.rankProgressPomodoros);
    if (previousRankStageId) snapshot.previousRankStageId = previousRankStageId;
    if (previousRankCode) snapshot.previousRankCode = previousRankCode;
    if (nextRankId) snapshot.nextRankId = nextRankId;
    if (nextRankStageId) snapshot.nextRankStageId = nextRankStageId;
    if (nextRankCode) snapshot.nextRankCode = nextRankCode;
    if (nextRankTitle) snapshot.nextRankTitle = nextRankTitle;
    if (rpCurrent !== undefined) snapshot.rankProgressCurrent = rpCurrent;
    if (rpTarget !== undefined) snapshot.rankProgressTarget = rpTarget;
    if (rpPercent !== undefined) snapshot.rankProgressPercent = rpPercent;
    if (rpRemaining !== undefined) snapshot.rankRemainingRequirement = rpRemaining;
    if (reqPomos !== undefined) snapshot.nextRankRequirementPomodoros = reqPomos;
    if (basePomos !== undefined) snapshot.currentRankBasePomodoros = basePomos;
    if (progressPomos !== undefined) snapshot.rankProgressPomodoros = progressPomos;
  }
  if (visibility.rankHistory === true && Array.isArray(source.rankHistory)) {
    snapshot.rankHistory = source.rankHistory
      .slice(0, 21)
      .map(projectRankHistoryEntry)
      .filter((value): value is PublicRankHistoryEntry => Boolean(value));
  }
  if (visibility.levelAndXp) {
    const level = safeCount(source.level, 100_000);
    const overallXp = safeCount(source.overallXp);
    const xp = safeCount(source.xp);
    const xpToNext = safeCount(source.xpToNextLevel);
    if (level !== undefined) snapshot.level = level;
    if (overallXp !== undefined) snapshot.overallXp = overallXp;
    if (xp !== undefined) snapshot.xp = xp;
    if (xpToNext !== undefined) snapshot.xpToNextLevel = xpToNext;
  }
  if (visibility.focusTotals) {
    const sessions = safeCount(source.totalFocusSessions);
    const minutes = safeCount(source.totalFocusMinutes);
    if (sessions !== undefined) snapshot.totalFocusSessions = sessions;
    if (minutes !== undefined) snapshot.totalFocusMinutes = minutes;
  }
  if (visibility.expandedStats === true) {
    const longest = safeCount(source.longestFocusSessionMinutes, 10_000);
    const bestDaily = safeCount(source.bestDailyFocusMinutes, 1_440);
    if (longest !== undefined) snapshot.longestFocusSessionMinutes = longest;
    if (bestDaily !== undefined) snapshot.bestDailyFocusMinutes = bestDaily;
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
  if (visibility.academicArchive === true) {
    const acadXp = safeCount(source.academicXp);
    const studyRpgLevel = safeCount(source.studyRpgLevel, 100_000);
    const studyRpgXp = safeCount(source.studyRpgXp);
    const revCount = safeCount(source.completedRevisionsCount);
    const goalCount = safeCount(source.completedGoalsCount);
    const studySessCount = safeCount(source.verifiedStudySessionsCount);
    if (acadXp !== undefined) snapshot.academicXp = acadXp;
    if (studyRpgLevel !== undefined) snapshot.studyRpgLevel = studyRpgLevel;
    if (studyRpgXp !== undefined) snapshot.studyRpgXp = studyRpgXp;
    if (revCount !== undefined) snapshot.completedRevisionsCount = revCount;
    if (goalCount !== undefined) snapshot.completedGoalsCount = goalCount;
    if (studySessCount !== undefined) snapshot.verifiedStudySessionsCount = studySessCount;
  }
  if (visibility.personalRecords === true && Array.isArray(source.personalRecords)) {
    snapshot.personalRecords = source.personalRecords
      .slice(0, 12)
      .map(projectPersonalRecord)
      .filter((value): value is PublicPersonalRecord => Boolean(value));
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
  if (visibility.titles === true && Array.isArray(source.titles)) {
    snapshot.titles = source.titles
      .slice(0, 30)
      .map(projectTitle)
      .filter((value): value is PublicTitle => Boolean(value));
  }
  if (visibility.loadoutShowcase === true) {
    if (Array.isArray(source.unlockedSkills)) {
      snapshot.unlockedSkills = source.unlockedSkills
        .slice(0, 20)
        .map(projectSkill)
        .filter((value): value is PublicSkillBadge => Boolean(value));
    }
    if (Array.isArray(source.ownedCosmetics)) {
      snapshot.ownedCosmetics = source.ownedCosmetics
        .slice(0, 24)
        .map(projectCosmetic)
        .filter((value): value is PublicCosmeticBadge => Boolean(value));
    }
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
