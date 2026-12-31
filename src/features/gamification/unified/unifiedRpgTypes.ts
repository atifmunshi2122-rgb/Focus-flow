/**
 * FocusFlow Unified RPG — Core Domain Types (Phase 2A)
 *
 * Pure framework-neutral types implementing the approved Unified RPG Blueprint:
 * - One Overall XP balance & infinite Overall Level
 * - One canonical 7-tier × 3-stage Rank ladder (21 stages: E− -> Monarch III)
 * - Academic & Combat are connected branch counters, NOT separate XP wallets
 * - Theme universes map display labels/art to canonical IDs without changing state
 * - Zero Firestore writes/listeners (Firebase Spark compliant)
 */

export type UnifiedBranch = 'academic' | 'combat';

export type UnifiedRankTierId = 'E' | 'D' | 'C' | 'B' | 'A' | 'S' | 'MONARCH';

export type UnifiedRankStageId =
  | 'E_MINUS' | 'E' | 'E_PLUS'
  | 'D_MINUS' | 'D' | 'D_PLUS'
  | 'C_MINUS' | 'C' | 'C_PLUS'
  | 'B_MINUS' | 'B' | 'B_PLUS'
  | 'A_MINUS' | 'A' | 'A_PLUS'
  | 'S_MINUS' | 'S' | 'S_PLUS'
  | 'MONARCH_I' | 'MONARCH_II' | 'MONARCH_III';

export interface UnifiedRankStageSpec {
  id: UnifiedRankStageId;
  tierId: UnifiedRankTierId;
  stageOrder: number; // 1..21
  substage: 1 | 2 | 3;
  defaultLabel: string;
  minLevel: number;
  minAcademicCount: number;
  minCombatCount: number;
  trialRequired: boolean;
}

export type UnifiedActivityType =
  | 'STUDY_TOPIC_MASTERED'
  | 'STUDY_TOPIC_REOPENED'
  | 'STUDY_REVISION_COMPLETED'
  | 'STUDY_GOAL_COMPLETED'
  | 'VERIFIED_STUDY_SESSION_COMPLETED'
  | 'VERIFIED_FOCUS_SESSION_COMPLETED'
  | 'TASK_COMPLETED'
  | 'HABIT_COMPLETED'
  | 'STREAK_MILESTONE_REACHED'
  | 'ACHIEVEMENT_UNLOCKED';

export interface UnifiedActivityEvent {
  /** Deterministic unique ID for this exact real occurrence. */
  eventId: string;
  /** Canonical source identity used across live, retry, and historical import. */
  sourceKey: string;
  ownerUid: string;
  type: UnifiedActivityType;
  sourceRecordId: string;
  occurredAt: string; // ISO-8601
  verified: boolean;
  /** Server-assigned monotonic progression epoch; incremented on global progression reset. */
  progressionEpoch?: number;
  /** Optional metadata; never carries a client-trusted XP override. */
  metadata?: {
    durationMinutes?: number;
    streakDays?: number;
    habitDate?: string;
    title?: string;
    subjectCode?: string;
  };
}

export interface UnifiedActivityPolicy {
  overallXp: number;
  academicDelta: number;
  combatDelta: number;
  questProgressDelta: number;
  bossProgressDelta: number;
  /** If true, sourceKey is permanently recorded so reopen/import can never double-award. */
  lifetimeUnique: boolean;
}

export interface UnifiedBranchStats {
  academic: {
    topicsMastered: number;
    revisionsCompleted: number;
    goalsCompleted: number;
    studySessionsCompleted: number;
  };
  combat: {
    verifiedFocusSessions: number;
    verifiedFocusMinutes: number;
    tasksCompleted: number;
    habitsCompleted: number;
    streakMilestones: number;
  };
}

export type ProgressionModelVersion = 'legacy_v1' | 'c2_policy_c_v1';
export const C2_POLICY_C_MODEL_VERSION: ProgressionModelVersion = 'c2_policy_c_v1';

export interface UnifiedLevelProgress {
  overallXp: number;
  overallLevel: number;
  levelStartXp: number;
  nextLevelXp: number;
  levelXpRequired: number;
  currentLevelXp: number;
  remainingXp?: number;
  progressPercent: number;
  overallXpStr?: string;
  overallLevelStr?: string;
  currentLevelXpStr?: string;
  levelXpRequiredStr?: string;
  remainingXpStr?: string;
}

export interface UnifiedRankResolution {
  stage: UnifiedRankStageSpec;
  nextStage: UnifiedRankStageSpec | null;
  eligibleForNextTrial: boolean;
  isMaxRankStage: boolean;
  prestigeLevelOffset: number; // Levels gained past Monarch III threshold
}

export interface UnifiedCharacterProgress {
  ownerUid: string;
  /** Feature flag — defaults to false until side-by-side rollout is approved. */
  unifiedRpgEnabled: boolean;
  overallXp: number;
  overallLevel: number;
  currentLevelXp?: number;
  progressionModelVersion?: ProgressionModelVersion;
  overallXpStr?: string;
  overallLevelStr?: string;
  currentLevelXpStr?: string;
  currentStageId: UnifiedRankStageId;
  completedTrialStageIds: UnifiedRankStageId[];
  skillPointsTotal: number;
  skillPointsSpent: number;
  branchStats: UnifiedBranchStats;
  questProgress: number;
  bossProgress: number;
  /** Unbounded lifetime dedupe keys for non-repeatable completions (topics, goals, achievements). */
  lifetimeUniqueSourceKeys: string[];
  /** Rolling recent event IDs for retry/idempotency protection. */
  processedEventIds: string[];
  /** Last processed activity timestamp (ISO-8601). */
  lastEventAt: string | null;
  schemaVersion: 1;
}

export type UnifiedApplyStatus = 'applied' | 'duplicate' | 'ineligible';

export interface UnifiedApplyResult {
  status: UnifiedApplyStatus;
  reason?: string;
  xpAwarded: number;
  levelsGained: number;
  skillPointsAwarded: number;
  state: UnifiedCharacterProgress;
}

export interface UnifiedMigrationSourceSnapshot {
  ownerUid: string;
  studyRpg: {
    totalXp: number;
    level: number;
    completedTopicIds: string[];
    completedGoalIds: string[];
    completedTaskIds: string[];
    completedFocusSessionIds: string[];
    revisionCount: number;
    studySessionIds?: string[];
    habitCompletionIds?: string[];
    streakMilestoneDays?: number[];
    unlockedAchievementIds?: string[];
    unlockedTitleIds?: string[];
    equippedTitleId?: string | null;
    archivedTopicIds?: string[];
    undatedTopicIds?: string[];
  };
  hunterCombat: {
    exp: number;
    level: number;
    coins: number;
    totalPomodoros: number;
    verifiedFocusMinutes: number;
    completedFocusSessionIds: string[];
  };
  hunterAcademic: {
    academicXp: number;
    academicLevel: number;
    completedTopicIds: string[];
    completedGoalIds: string[];
    revisionsCompleted: number;
    studySessionsCompleted?: number;
  };
}

export interface UnifiedMigrationPreview {
  ownerUid: string;
  generatedAt: string;
  authoritativeBaselineXp: number;
  authoritativeBaselineLevel: number;
  naiveSumXpWarning: number;
  overlappingTopicCount: number;
  overlappingFocusSessionCount: number;
  retroactiveSkillPoints: number;
  preservedLegacyCoins: number;
  preservedAchievementCount: number;
  preservedTitleCount: number;
  equippedTitleId: string | null;
  archivedTopicCount: number;
  undatedTopicCount: number;
  proposedBranchStats: UnifiedBranchStats;
  proposedStageId: UnifiedRankStageId;
  discrepancies: string[];
  requiresApproval: true;
  writePerformed: false;
}

export type XpLedgerEntryType = 'award' | 'compensating_adjustment';

export interface XpLedgerEntry {
  entryId: string;
  eventId: string;
  userId: string;
  source: string;
  entryType: XpLedgerEntryType;
  baseXp: number;
  multiplierApplied: number;
  capDeduction: number;
  finalXp: number;
  adjustsEventId?: string;
  reason?: string;
  metadata?: Record<string, string | number | boolean>;
  createdAt: string;
}

export interface XpLedgerState {
  recentEntries: XpLedgerEntry[];
  processedEventIds: string[];
  totalEntriesCount: number;
}

export type GlobalSessionActivityType =
  | 'pomodoro'
  | 'study'
  | 'preset_workout'
  | 'custom_workout';

export type GlobalSessionLockStatus = 'running' | 'paused' | 'interrupted';

export type GlobalSessionLockAction =
  | 'pause'
  | 'resume'
  | 'interrupt'
  | 'complete'
  | 'abandon';

export interface GlobalActiveSessionLock {
  sessionId: string;
  userId: string;
  activityType: GlobalSessionActivityType;
  status: GlobalSessionLockStatus;
  deviceId?: string;
  startedAt: string;
  updatedAt: string;
  lastTransitionAt: string;
}

export type DoubleXpBoostStatus = 'IDLE' | 'READY' | 'ACTIVE';

export interface DoubleXpBoostState {
  status: DoubleXpBoostStatus;
  remainingActiveMinutes: number;
  activeChargeId?: string;
  activatedAt?: string;
}
