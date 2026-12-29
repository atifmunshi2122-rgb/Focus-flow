/**
 * Read-only presentation adapters connecting authoritative FocusFlow state
 * to the optional Living 3D World layer. Never writes XP, coins, ranks, or tasks.
 */

export interface ExperienceStudySummary {
  readonly sessionCompleted: boolean;
  readonly subjectName: string;
  readonly durationMinutes: number;
  readonly rewardXp: number;
}

export interface ExperienceAchievementSummary {
  readonly id: string;
  readonly title: string;
  readonly category: string;
  readonly rarity: string;
  readonly unlocked: boolean;
  readonly unlockedAtIso: string | null;
}

export interface ExperienceAvatarSummary {
  readonly ownerUid: string;
  readonly overallLevel: number;
  readonly rankStageId: string;
  readonly rankTitle: string;
  readonly unlockedCosmeticIds: readonly string[];
}

export interface ExperienceFocusSummary {
  readonly timerActive: boolean;
  readonly mode: 'focus' | 'break' | 'idle';
  readonly remainingSeconds: number;
  readonly questCompletedRecently: boolean;
}

export interface ExperienceActionCallbacks {
  onOpenRoute: (routeTab: string) => void;
  onOpenStudyDetails?: () => void;
  onInspectAchievement?: (achievementId: string) => void;
  onSelectCosmeticPreview?: (cosmeticId: string) => void;
}

export function buildExperienceStudySummary(input: {
  completed?: boolean;
  subjectName?: string | null;
  durationMinutes?: number;
  rewardXp?: number;
}): ExperienceStudySummary {
  return Object.freeze({
    sessionCompleted: Boolean(input.completed),
    subjectName: input.subjectName?.trim() || 'Study Session',
    durationMinutes: Math.max(0, Math.floor(input.durationMinutes ?? 0)),
    rewardXp: Math.max(0, Math.floor(input.rewardXp ?? 0)),
  });
}

export function buildExperienceAchievementSummary(input: {
  id: string;
  title: string;
  category?: string;
  rarity?: string;
  unlocked?: boolean;
  unlockedAtIso?: string | null;
}): ExperienceAchievementSummary {
  return Object.freeze({
    id: input.id,
    title: input.title,
    category: input.category || 'milestone',
    rarity: input.rarity || 'common',
    unlocked: Boolean(input.unlocked),
    unlockedAtIso: input.unlockedAtIso ?? null,
  });
}

export function buildExperienceAvatarSummary(input: {
  ownerUid: string;
  overallLevel: number;
  rankStageId: string;
  rankTitle: string;
  unlockedCosmeticIds?: string[];
}): ExperienceAvatarSummary {
  return Object.freeze({
    ownerUid: input.ownerUid,
    overallLevel: Math.max(1, Math.floor(input.overallLevel)),
    rankStageId: input.rankStageId,
    rankTitle: input.rankTitle,
    unlockedCosmeticIds: Object.freeze([...(input.unlockedCosmeticIds ?? [])]),
  });
}

export function buildExperienceFocusSummary(input: {
  timerActive?: boolean;
  mode?: 'focus' | 'break' | 'idle';
  remainingSeconds?: number;
  questCompletedRecently?: boolean;
}): ExperienceFocusSummary {
  return Object.freeze({
    timerActive: Boolean(input.timerActive),
    mode: input.mode ?? (input.timerActive ? 'focus' : 'idle'),
    remainingSeconds: Math.max(0, Math.floor(input.remainingSeconds ?? 0)),
    questCompletedRecently: Boolean(input.questCompletedRecently),
  });
}
