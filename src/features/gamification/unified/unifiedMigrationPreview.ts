/**
 * FocusFlow Unified RPG — Read-Only Migration Preview (Phase 4)
 *
 * Strictly READ-ONLY: never writes to localStorage, IndexedDB, or Firestore.
 * Preserves the authoritative Study RPG Level/XP baseline and detects overlaps
 * across Study RPG, Hunter Combat, and Hunter Academic so balances are NEVER blindly summed.
 */

import type {
  UnifiedBranchStats,
  UnifiedMigrationPreview,
  UnifiedMigrationSourceSnapshot,
} from './unifiedRpgTypes.ts';
import {
  calculateUnifiedLevelProgress,
  computeRetroactiveSkillPoints,
  createDefaultUnifiedCharacterProgress,
  resolveUnifiedRankStage,
} from './unifiedRpgEngine.ts';

function uniqueStrings(list: string[]): Set<string> {
  return new Set(list.map((s) => s.trim()).filter(Boolean));
}

export function buildUnifiedMigrationPreview(
  snapshot: UnifiedMigrationSourceSnapshot,
  nowIso = new Date().toISOString()
): UnifiedMigrationPreview {
  const discrepancies: string[] = [];

  const studyTopics = uniqueStrings(snapshot.studyRpg.completedTopicIds);
  const hunterTopics = uniqueStrings(snapshot.hunterAcademic.completedTopicIds);
  const mergedTopics = new Set([...studyTopics, ...hunterTopics]);
  let overlappingTopicCount = 0;
  for (const id of studyTopics) {
    if (hunterTopics.has(id)) overlappingTopicCount += 1;
  }

  const studyGoals = uniqueStrings(snapshot.studyRpg.completedGoalIds);
  const hunterGoals = uniqueStrings(snapshot.hunterAcademic.completedGoalIds);
  const mergedGoals = new Set([...studyGoals, ...hunterGoals]);

  const studyFocusIds = uniqueStrings(snapshot.studyRpg.completedFocusSessionIds);
  const hunterFocusIds = uniqueStrings(snapshot.hunterCombat.completedFocusSessionIds);
  const mergedFocusIds = new Set([...studyFocusIds, ...hunterFocusIds]);
  let overlappingFocusSessionCount = 0;
  for (const id of studyFocusIds) {
    if (hunterFocusIds.has(id)) overlappingFocusSessionCount += 1;
  }

  const naiveSumXpWarning =
    Math.max(0, Math.round(snapshot.studyRpg.totalXp)) +
    Math.max(0, Math.round(snapshot.hunterCombat.exp)) +
    Math.max(0, Math.round(snapshot.hunterAcademic.academicXp));

  // Authoritative baseline = Study RPG totalXP (preserves Level 10 without double-counting)
  const authoritativeBaselineXp = Math.max(0, Math.round(snapshot.studyRpg.totalXp));
  const levelInfo = calculateUnifiedLevelProgress(authoritativeBaselineXp);
  const authoritativeBaselineLevel = levelInfo.overallLevel;
  const retroactiveSkillPoints = computeRetroactiveSkillPoints(authoritativeBaselineLevel);

  const studySessionIds = uniqueStrings(snapshot.studyRpg.studySessionIds ?? []);
  const habitCompletionIds = uniqueStrings(snapshot.studyRpg.habitCompletionIds ?? []);
  const streakMilestoneDays = new Set(snapshot.studyRpg.streakMilestoneDays ?? []);
  const archivedTopicIds = uniqueStrings(snapshot.studyRpg.archivedTopicIds ?? []);
  const undatedTopicIds = uniqueStrings(snapshot.studyRpg.undatedTopicIds ?? []);
  const unlockedAchievementIds = uniqueStrings(snapshot.studyRpg.unlockedAchievementIds ?? []);
  const unlockedTitleIds = uniqueStrings(snapshot.studyRpg.unlockedTitleIds ?? []);

  const proposedBranchStats: UnifiedBranchStats = {
    academic: {
      topicsMastered: mergedTopics.size,
      revisionsCompleted: Math.max(
        snapshot.studyRpg.revisionCount,
        snapshot.hunterAcademic.revisionsCompleted
      ),
      goalsCompleted: mergedGoals.size,
      studySessionsCompleted: Math.max(
        studySessionIds.size,
        snapshot.hunterAcademic.studySessionsCompleted ?? 0
      ),
    },
    combat: {
      // Do NOT blindly treat unverified legacy totalPomodoros as verified Unified focus sessions.
      verifiedFocusSessions: mergedFocusIds.size,
      verifiedFocusMinutes: Math.max(0, Math.round(snapshot.hunterCombat.verifiedFocusMinutes)),
      tasksCompleted: uniqueStrings(snapshot.studyRpg.completedTaskIds).size,
      habitsCompleted: habitCompletionIds.size,
      streakMilestones: streakMilestoneDays.size,
    },
  };

  if (snapshot.hunterCombat.totalPomodoros > mergedFocusIds.size) {
    discrepancies.push(
      `Legacy totalPomodoros (${snapshot.hunterCombat.totalPomodoros}) exceeds verified focus session IDs (${mergedFocusIds.size}) — unverified delta excluded.`
    );
  }

  if (archivedTopicIds.size > 0) {
    discrepancies.push(
      `Found ${archivedTopicIds.size} archived topic(s) — excluded from new completion awards while preserving historical credit.`
    );
  }
  if (undatedTopicIds.size > 0) {
    discrepancies.push(
      `Found ${undatedTopicIds.size} topic(s) without reliable completion timestamp — preserved as undated.`
    );
  }

  if (overlappingTopicCount > 0) {
    discrepancies.push(
      `Detected ${overlappingTopicCount} overlapping completed topic(s) between Study RPG and Hunter Academic — deduplicated.`
    );
  }
  if (overlappingFocusSessionCount > 0) {
    discrepancies.push(
      `Detected ${overlappingFocusSessionCount} overlapping focus session(s) between Study RPG and Hunter Combat — deduplicated.`
    );
  }
  if (snapshot.hunterCombat.exp > 0 || snapshot.hunterAcademic.academicXp > 0) {
    discrepancies.push(
      `Naive sum (${naiveSumXpWarning} XP) rejected to prevent double-counting. Preserving Study RPG baseline (${authoritativeBaselineXp} XP, Lv ${authoritativeBaselineLevel}).`
    );
  }
  if (snapshot.studyRpg.level !== authoritativeBaselineLevel) {
    discrepancies.push(
      `Reported Study RPG level (${snapshot.studyRpg.level}) differs from formula level (${authoritativeBaselineLevel}) at ${authoritativeBaselineXp} XP.`
    );
  }

  const draftState = {
    ...createDefaultUnifiedCharacterProgress(snapshot.ownerUid),
    overallXp: authoritativeBaselineXp,
    overallLevel: authoritativeBaselineLevel,
    skillPointsTotal: retroactiveSkillPoints,
    branchStats: proposedBranchStats,
  };
  const rankResolution = resolveUnifiedRankStage(draftState);

  return {
    ownerUid: snapshot.ownerUid,
    generatedAt: nowIso,
    authoritativeBaselineXp,
    authoritativeBaselineLevel,
    naiveSumXpWarning,
    overlappingTopicCount,
    overlappingFocusSessionCount,
    retroactiveSkillPoints,
    preservedLegacyCoins: Math.max(0, Math.floor(snapshot.hunterCombat.coins || 0)),
    preservedAchievementCount: unlockedAchievementIds.size,
    preservedTitleCount: unlockedTitleIds.size,
    equippedTitleId: snapshot.studyRpg.equippedTitleId ?? null,
    archivedTopicCount: archivedTopicIds.size,
    undatedTopicCount: undatedTopicIds.size,
    proposedBranchStats,
    proposedStageId: rankResolution.stage.id,
    discrepancies,
    requiresApproval: true,
    writePerformed: false,
  };
}

import type { HunterSystemState } from '../hunterSystemEngine.ts';
import { LEGACY_UNMAPPED_ITEMS, findCanonicalItem } from './canonicalCatalog.ts';

export const FIRESTORE_DOC_LIMIT_BYTES = 1_048_576;
export const UNIFIED_DOC_WARN_BYTES = 700_000;

export interface LegacyHunterAssetsPreview {
  ownerUid: string;
  generatedAt: string;
  soldiers: {
    totalCount: number;
    preservedIds: string[];
    sameNameCount: number;
  };
  items: {
    canonicalExact: Array<{ id: string; count: number; source: 'loot' | 'shopInventory' }>;
    unmappedLegacyOnly: Array<{ id: string; count: number; reason: string }>;
    xpMultiplierBlocked: Array<{ id: string; count: number; reason: string }>;
  };
  boss: {
    bossName: string;
    weekKey: string;
    status: string;
    damageDealtPomodoros: number;
    recommendedPomodoros: number;
  };
  dungeons: {
    totalCount: number;
    activeCount: number;
    clearedCount: number;
    preservedRunIds: string[];
  };
  discrepancies: string[];
  requiresApproval: true;
  writePerformed: false;
}

/**
 * Pure read-only migration preview for legacy Hunter Soldiers, Loot/Shop inventory,
 * Weekend Boss history, and Dungeons/Gates. Never writes or silently converts items.
 */
export function buildLegacyHunterAssetsPreview(
  hunter: HunterSystemState,
  nowIso = new Date().toISOString()
): LegacyHunterAssetsPreview {
  const discrepancies: string[] = [];

  const soldiers = Array.isArray(hunter.soldiers) ? hunter.soldiers : [];
  const nameCounts = new Map<string, number>();
  for (const s of soldiers) {
    const key = s.name.trim().toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
  }
  const sameNameCount = Array.from(nameCounts.values()).filter((n) => n > 1).length;
  if (sameNameCount > 0) {
    discrepancies.push(
      `${sameNameCount} ally name(s) appear multiple times with distinct IDs — all IDs preserved separately.`
    );
  }

  const canonicalExact: LegacyHunterAssetsPreview['items']['canonicalExact'] = [];
  const unmappedLegacyOnly: LegacyHunterAssetsPreview['items']['unmappedLegacyOnly'] = [];
  const xpMultiplierBlocked: LegacyHunterAssetsPreview['items']['xpMultiplierBlocked'] = [];

  const classify = (id: string, count: number, source: 'loot' | 'shopInventory') => {
    if (!count || count <= 0) return;
    const canonical = findCanonicalItem(id);
    if (canonical) {
      canonicalExact.push({ id: canonical.id, count, source });
      return;
    }
    const notice = LEGACY_UNMAPPED_ITEMS.find((u) => u.legacyId === id);
    if (notice?.reason === 'xp_multiplier_blocked') {
      xpMultiplierBlocked.push({ id, count, reason: notice.note });
      discrepancies.push(`Blocked XP-multiplier legacy item "${id}" (x${count}) — preserved read-only.`);
    } else {
      unmappedLegacyOnly.push({
        id,
        count,
        reason: notice?.note || 'No canonical server equivalent; preserved read-only.',
      });
      discrepancies.push(`Unmapped legacy item "${id}" (x${count}) — not auto-aliased.`);
    }
  };

  for (const [id, count] of Object.entries(hunter.loot || {})) {
    classify(id, Number(count || 0), 'loot');
  }
  for (const [id, count] of Object.entries(hunter.shopInventory || {})) {
    classify(id, Number(count || 0), 'shopInventory');
  }

  const dungeons = Array.isArray(hunter.dungeons) ? hunter.dungeons : [];
  const activeCount = dungeons.filter((d) => d.status === 'active').length;
  const clearedCount = dungeons.filter((d) => d.status === 'cleared').length;
  if (activeCount > 1) {
    discrepancies.push(
      `Found ${activeCount} simultaneous active Gates — server dungeonRuns supports up to 25 preserved runs.`
    );
  }

  return {
    ownerUid: hunter.uid,
    generatedAt: nowIso,
    soldiers: {
      totalCount: soldiers.length,
      preservedIds: soldiers.map((s) => s.id),
      sameNameCount,
    },
    items: {
      canonicalExact,
      unmappedLegacyOnly,
      xpMultiplierBlocked,
    },
    boss: {
      bossName: hunter.weekendBoss.bossName,
      weekKey: hunter.weekendBoss.weekKey,
      status: hunter.weekendBoss.status,
      damageDealtPomodoros: hunter.weekendBoss.damageDealtPomodoros,
      recommendedPomodoros: hunter.weekendBoss.recommendedPomodoros,
    },
    dungeons: {
      totalCount: dungeons.length,
      activeCount,
      clearedCount,
      preservedRunIds: dungeons.map((d) => d.id),
    },
    discrepancies,
    requiresApproval: true,
    writePerformed: false,
  };
}

/**
 * Pure serialized byte-size estimator for Spark/Firestore 1 MiB document limit safety.
 */
export function measureUnifiedStateBytes(state: unknown): {
  bytes: number;
  limitBytes: number;
  warnBytes: number;
  status: 'safe' | 'warning' | 'over_limit';
  percentOfLimit: number;
} {
  const json = JSON.stringify(state) || '';
  const bytes = new TextEncoder().encode(json).length;
  const percentOfLimit = Math.round((bytes / FIRESTORE_DOC_LIMIT_BYTES) * 1000) / 10;
  const status =
    bytes >= FIRESTORE_DOC_LIMIT_BYTES
      ? 'over_limit'
      : bytes >= UNIFIED_DOC_WARN_BYTES
      ? 'warning'
      : 'safe';
  return {
    bytes,
    limitBytes: FIRESTORE_DOC_LIMIT_BYTES,
    warnBytes: UNIFIED_DOC_WARN_BYTES,
    status,
    percentOfLimit,
  };
}
