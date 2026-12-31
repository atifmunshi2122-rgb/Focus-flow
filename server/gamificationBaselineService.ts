/**
 * Part B — Server-Computed Gamification Baseline Preview & One-Time Seed
 *
 * Security & Integrity Guarantees:
 * - Zero trust: NEVER accepts client-submitted XP, levels, ranks, or achievement lists.
 * - Reads existing user subcollections directly via Firebase Admin (`users/{uid}/*`).
 * - Shares `computeGamificationFromRealData()` verbatim with the client (zero drift).
 * - Strictly one-time transactional seed: aborts with `already_seeded` if
 *   `users/{uid}/gamification/state` already exists — never overwrites persisted state.
 * - Never fabricates coins (Universal Wallet starts at 0).
 * - Zero UIDs, emails, tokens, or raw documents in preview/diagnostic responses.
 * - Firebase Spark compatible: on-demand reads only, no new collections, no listeners.
 */

import type { DatabaseSchema } from './db.js';
import type {
  Bill,
  FocusSession,
  Habit,
  SavingsGoal,
  StudySubject,
  StudyTopic,
  Task,
} from '../src/types/index.js';
import type { StudyGoal, StudyPlanTask, StudyRevision } from '../src/types/study.js';
import type { UserGamificationProfile } from '../src/features/gamification/types.js';
import { DEFAULT_TIMEZONE } from '../src/lib/dateTime.js';
import { computeGamificationFromRealData } from '../src/features/gamification/realDataGamificationCore.js';
import {
  calculateUnifiedLevelProgress,
  computeRetroactiveSkillPoints,
  createDefaultUnifiedCharacterProgress,
  resolveUnifiedRankStage,
} from '../src/features/gamification/unified/unifiedRpgEngine.js';
import {
  C2_POLICY_C_MODEL_VERSION,
  type UnifiedCharacterProgress,
  type UnifiedRankStageId,
  type UnifiedRankTierId,
} from '../src/features/gamification/unified/unifiedRpgTypes.js';
import { createDefaultCoinWallet } from '../src/features/gamification/unified/unifiedCoinWallet.js';
import { createDefaultInventoryState } from '../src/features/gamification/unified/unifiedSystemsEngine.js';
import { getAdminFirestore, hasServiceAccountCredentials } from './firebaseAdmin.js';
import {
  GamificationPersistenceError,
  isDurableFirebaseUserId,
} from './gamificationFirestoreStore.js';
import {
  cacheMemoryUnifiedState,
  createDefaultRpgExtendedState,
  normalizeUnifiedServerState,
  type UnifiedServerState,
} from './unifiedRpgServerService.js';

export interface BaselineSourceRecords {
  tasks: Task[];
  focusSessions: FocusSession[];
  subjects: StudySubject[];
  topics: StudyTopic[];
  studyPlanTasks: StudyPlanTask[];
  studyRevisions: StudyRevision[];
  studyGoals: StudyGoal[];
  habits: Habit[];
  bills: Bill[];
  savingsGoals: SavingsGoal[];
  timezone: string;
}

export interface ServerBaselineSourceCounts {
  completedTasks: number;
  completedPlanTasks: number;
  completedFocusSessions: number;
  verifiedFocusMinutes: number;
  masteredTopics: number;
  partialTopics: number;
  archivedXpTopics: number;
  completedRevisions: number;
  completedStudyGoals: number;
  habitCheckins: number;
  paidBills: number;
  savingsGoalsFunded: number;
  achievementsUnlocked: number;
  baselineSourceKeysCount: number;
}

export interface ServerBaselinePreview {
  hasPersistedStateDoc: boolean;
  hasPersistedProfile: boolean;
  hasPersistedUnifiedState: boolean;
  canSeedBaseline: boolean;
  existingProfileTotalXP: number | null;
  existingUnifiedOverallXp: number | null;
  computedTotalXP: number;
  computedLevel: number;
  computedRankStageId: UnifiedRankStageId;
  computedRankTierId: UnifiedRankTierId;
  computedRankStageOrder: number;
  computedSkillPointsTotal: number;
  computedAchievementsUnlocked: number;
  computedCurrentStreak: number;
  computedLongestStreak: number;
  xpDeltaVsServerProfile: number;
  sourceCounts: ServerBaselineSourceCounts;
  excludesLocalMissions: true;
  fabricatesCoins: false;
  readOnly: true;
  checkedAt: string;
}

export interface SeededBaselineBundle {
  profile: UserGamificationProfile;
  recentEventIds: string[];
  recentSourceKeys: string[];
  unifiedState: UnifiedServerState;
  sourceCounts: ServerBaselineSourceCounts;
}

export type SeedBaselineResult =
  | {
      status: 'seeded';
      seeded: true;
      preview: ServerBaselinePreview;
      unifiedState: UnifiedServerState;
    }
  | {
      status: 'already_seeded';
      seeded: false;
      reason: string;
      preview: ServerBaselinePreview;
    }
  | {
      status: 'no_verified_activity';
      seeded: false;
      reason: string;
      preview: ServerBaselinePreview;
    };

function isProductionRuntime(): boolean {
  return process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
}

function isTopicMastered(t: StudyTopic): boolean {
  const anyT = t as StudyTopic & { status?: string; completed?: boolean };
  return Boolean(
    (t.theory && t.practice) ||
      anyT.status === 'mastered' ||
      anyT.status === 'completed' ||
      anyT.completed === true
  );
}

function filterTopicsForXp(rawTopics: StudyTopic[]): StudyTopic[] {
  return rawTopics.filter((t) => {
    if (!t.deletedAt) return true;
    const anyT = t as StudyTopic & { status?: string; completed?: boolean };
    return Boolean(
      t.theory ||
        t.practice ||
        t.pyq ||
        anyT.status === 'mastered' ||
        anyT.status === 'completed' ||
        anyT.completed === true
    );
  });
}

function toFiniteNum(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function mapDocs<T extends { id: string }>(
  docs: Array<{ id: string; data: () => Record<string, unknown> | undefined }>
): T[] {
  return docs.map((d) => {
    const raw = d.data() || {};
    return { ...(raw as unknown as T), id: typeof raw.id === 'string' && raw.id ? raw.id : d.id };
  });
}

export async function loadUserBaselineSourceRecordsFromFirestore(
  userId: string
): Promise<{ records: BaselineSourceRecords; existingRawDoc: Record<string, unknown> | null }> {
  if (!isDurableFirebaseUserId(userId) || !hasServiceAccountCredentials()) {
    throw new GamificationPersistenceError(
      isProductionRuntime()
        ? 'Firebase Admin credentials missing in production; cannot inspect Firestore baseline.'
        : 'Firebase Admin credentials are not configured in this environment.'
    );
  }

  const adminDb = getAdminFirestore();
  const userRef = adminDb.collection('users').doc(userId);

  try {
    const [
      stateSnap,
      settingsSnap,
      tasksSnap,
      focusSnap,
      subjectsSnap,
      topicsSnap,
      planTasksSnap,
      revisionsSnap,
      studyGoalsSnap,
      habitsSnap,
      billsSnap,
      savingsGoalsSnap,
    ] = await Promise.all([
      userRef.collection('gamification').doc('state').get(),
      userRef.collection('settings').doc('default').get(),
      userRef.collection('tasks').get(),
      userRef.collection('focus_sessions').get(),
      userRef.collection('study_subjects').get(),
      userRef.collection('study_topics').get(),
      userRef.collection('study_plan_tasks').get(),
      userRef.collection('study_revisions').get(),
      userRef.collection('study_goals').get(),
      userRef.collection('habits').get(),
      userRef.collection('bills').get(),
      userRef.collection('settings').doc('savings_goals').get(),
    ]);

    const settingsData = settingsSnap.exists
      ? (settingsSnap.data() as { timezone?: string } | undefined)
      : undefined;
    const timezone = settingsData?.timezone?.trim() || DEFAULT_TIMEZONE;

    const savingsData = savingsGoalsSnap.exists
      ? (savingsGoalsSnap.data() as { items?: SavingsGoal[] } | undefined)
      : undefined;

    const allTopics = mapDocs<StudyTopic>(topicsSnap.docs);
    const records: BaselineSourceRecords = {
      tasks: mapDocs<Task>(tasksSnap.docs).filter((t) => !t.deletedAt),
      focusSessions: mapDocs<FocusSession>(focusSnap.docs),
      subjects: mapDocs<StudySubject>(subjectsSnap.docs).filter((s) => !s.deletedAt),
      topics: filterTopicsForXp(allTopics),
      studyPlanTasks: mapDocs<StudyPlanTask>(planTasksSnap.docs).filter((t) => !t.deletedAt),
      studyRevisions: mapDocs<StudyRevision>(revisionsSnap.docs).filter((r) => !r.deletedAt),
      studyGoals: mapDocs<StudyGoal>(studyGoalsSnap.docs).filter((g) => !g.deletedAt),
      habits: mapDocs<Habit>(habitsSnap.docs).filter((h) => !h.deletedAt),
      bills: mapDocs<Bill>(billsSnap.docs).filter((b) => !b.deletedAt),
      savingsGoals: Array.isArray(savingsData?.items) ? savingsData.items : [],
      timezone,
    };

    return {
      records,
      existingRawDoc: stateSnap.exists
        ? ((stateSnap.data() as Record<string, unknown> | undefined) ?? {})
        : null,
    };
  } catch (err) {
    if (err instanceof GamificationPersistenceError) throw err;
    throw new GamificationPersistenceError(
      `Failed to read Firestore baseline records: ${err instanceof Error ? err.message : 'unknown error'}`
    );
  }
}

export function buildSeededBaselineBundle(
  userId: string,
  records: BaselineSourceRecords,
  now = new Date()
): { bundle: SeededBaselineBundle; character: UnifiedCharacterProgress } {
  const nowIso = now.toISOString();
  const timezone = records.timezone || DEFAULT_TIMEZONE;
  const computed = computeGamificationFromRealData({
    userId,
    tasks: records.tasks,
    focusSessions: records.focusSessions,
    subjects: records.subjects,
    topics: records.topics,
    studyPlanTasks: records.studyPlanTasks,
    studyRevisions: records.studyRevisions,
    studyGoals: records.studyGoals,
    habits: records.habits,
    bills: records.bills,
    savingsGoals: records.savingsGoals,
    timezone,
    now,
  });

  const completedTasks = records.tasks.filter(
    (t) => !t.deletedAt && (t.status === 'completed' || (t as Task & { completed?: boolean }).completed === true)
  );
  const completedPlanTasks = records.studyPlanTasks.filter((pt) => {
    const anyPt = pt as StudyPlanTask & { status?: string; completed?: boolean };
    return !anyPt.deletedAt && (anyPt.completed === true || anyPt.status === 'completed');
  });
  const completedSessions = records.focusSessions.filter((s) => {
    const anyS = s as FocusSession & { completed?: boolean; deletedAt?: unknown };
    return (
      !anyS.deletedAt &&
      (anyS.mode === 'work' || !anyS.mode) &&
      (anyS.status === 'completed' || anyS.completed === true)
    );
  });
  const verifiedFocusMinutes = completedSessions.reduce((acc, s) => {
    const mins = s.durationMinutes || Math.max(1, Math.round((s.durationSeconds || 1500) / 60));
    return acc + Math.max(0, mins);
  }, 0);

  const seenTopicIds = new Set<string>();
  const masteredTopicIds: string[] = [];
  let partialTopics = 0;
  let archivedXpTopics = 0;
  for (const t of records.topics) {
    if (seenTopicIds.has(t.id)) continue;
    const mastered = isTopicMastered(t);
    const partial = !mastered && Boolean(t.theory || t.practice || t.pyq);
    if (mastered) {
      seenTopicIds.add(t.id);
      masteredTopicIds.push(t.id);
      if (t.deletedAt) archivedXpTopics += 1;
    } else if (partial) {
      seenTopicIds.add(t.id);
      partialTopics += 1;
      if (t.deletedAt) archivedXpTopics += 1;
    }
  }
  for (const subj of records.subjects) {
    const embedded = (subj as StudySubject & { topics?: Array<{ id?: string; status?: string; completed?: boolean }> }).topics;
    if (!Array.isArray(embedded)) continue;
    for (const et of embedded) {
      if (!et?.id || seenTopicIds.has(et.id)) continue;
      if (et.status === 'mastered' || et.status === 'completed' || et.completed === true) {
        seenTopicIds.add(et.id);
        masteredTopicIds.push(et.id);
      }
    }
  }

  const completedRevisions = records.studyRevisions.filter((r) => {
    const anyR = r as StudyRevision & { status?: string; repetition?: number };
    const statusStr = String(anyR.status || '');
    return (
      !anyR.deletedAt &&
      (statusStr === 'mastered' || statusStr === 'completed' || (anyR.repetition ?? 0) > 0)
    );
  });
  const completedStudyGoals = records.studyGoals.filter(
    (g) =>
      !g.deletedAt &&
      (g.status === 'completed' ||
        (typeof g.targetValue === 'number' && g.targetValue > 0 && (g.currentValue ?? 0) >= g.targetValue))
  );
  const habitSourceKeys: string[] = [];
  for (const h of records.habits) {
    if (h.deletedAt || !Array.isArray(h.completedDates)) continue;
    for (const d of h.completedDates) {
      if (d) habitSourceKeys.push(`habit:${h.id}:${d.slice(0, 10)}`);
    }
  }
  const paidBills = records.bills.filter((b) => !b.deletedAt && b.status === 'PAID');
  const savingsGoalsFunded = records.savingsGoals.filter((g) => g.savedPaise > 0);

  // Seed lifetimeUniqueSourceKeys with every already-counted verified source record so
  // subsequent live events NEVER double-mint XP or double-count branch stats.
  const baselineSourceKeys = Array.from(
    new Set([
      ...masteredTopicIds.map((id) => `topic:${id}`),
      ...completedSessions.map((s) => `focus:${s.id}`),
      ...completedTasks.map((t) => `task:${t.id}`),
      ...completedPlanTasks.map((pt) => `plan:${pt.id}`),
      ...completedRevisions.map((r) => `revision:${r.id}`),
      ...completedStudyGoals.map((g) => `goal:${g.id}`),
      ...habitSourceKeys,
    ])
  );

  const overallXp = Math.max(0, Math.floor(computed.profile.totalXP));
  const levelInfo = calculateUnifiedLevelProgress(overallXp);
  const baseChar = createDefaultUnifiedCharacterProgress(userId, { unifiedRpgEnabled: true });
  const character: UnifiedCharacterProgress = {
    ...baseChar,
    overallXp,
    overallLevel: levelInfo.overallLevel,
    skillPointsTotal: computeRetroactiveSkillPoints(levelInfo.overallLevel),
    lifetimeUniqueSourceKeys: baselineSourceKeys,
    branchStats: {
      academic: {
        topicsMastered: masteredTopicIds.length,
        revisionsCompleted: completedRevisions.length,
        goalsCompleted: completedStudyGoals.length,
        studySessionsCompleted: 0,
      },
      combat: {
        verifiedFocusSessions: completedSessions.length,
        verifiedFocusMinutes,
        tasksCompleted: completedTasks.length + completedPlanTasks.length,
        habitsCompleted: habitSourceKeys.length,
        streakMilestones: computed.transactions.filter((tx) => tx.source === 'streak').length,
      },
    },
  };
  const rankRes = resolveUnifiedRankStage(character);
  character.currentStageId = rankRes.stage.id;

  const unifiedState: UnifiedServerState = {
    ownerUid: userId,
    character,
    wallet: createDefaultCoinWallet(userId),
    quests: {},
    inventory: createDefaultInventoryState([]),
    rpgState: createDefaultRpgExtendedState(),
    updatedAt: nowIso,
    schemaVersion: 1,
  };

  const recentEventIds = Array.from(new Set(computed.transactions.map((tx) => tx.id))).slice(0, 250);
  const recentSourceKeys = Array.from(
    new Set(computed.transactions.map((tx) => `${tx.source}:${tx.sourceId}`))
  ).slice(0, 250);

  const sourceCounts: ServerBaselineSourceCounts = {
    completedTasks: completedTasks.length,
    completedPlanTasks: completedPlanTasks.length,
    completedFocusSessions: completedSessions.length,
    verifiedFocusMinutes,
    masteredTopics: masteredTopicIds.length,
    partialTopics,
    archivedXpTopics,
    completedRevisions: completedRevisions.length,
    completedStudyGoals: completedStudyGoals.length,
    habitCheckins: habitSourceKeys.length,
    paidBills: paidBills.length,
    savingsGoalsFunded: savingsGoalsFunded.length,
    achievementsUnlocked: (computed.profile.unlockedAchievementIds || []).length,
    baselineSourceKeysCount: baselineSourceKeys.length,
  };

  return {
    bundle: {
      profile: computed.profile,
      recentEventIds,
      recentSourceKeys,
      unifiedState,
      sourceCounts,
    },
    character,
  };
}

export function computeServerBaselinePreview(input: {
  userId: string;
  records: BaselineSourceRecords;
  existingRawDoc: Record<string, unknown> | null;
  now?: Date;
}): ServerBaselinePreview {
  const now = input.now || new Date();
  const { bundle, character } = buildSeededBaselineBundle(input.userId, input.records, now);
  const rankRes = resolveUnifiedRankStage(character);

  const rawProfile =
    input.existingRawDoc?.profile && typeof input.existingRawDoc.profile === 'object'
      ? (input.existingRawDoc.profile as Record<string, unknown>)
      : null;
  const rawUnified =
    input.existingRawDoc?.unifiedState && typeof input.existingRawDoc.unifiedState === 'object'
      ? (input.existingRawDoc.unifiedState as Record<string, unknown>)
      : null;
  const rawChar =
    rawUnified?.character && typeof rawUnified.character === 'object'
      ? (rawUnified.character as Record<string, unknown>)
      : null;

  const hasPersistedStateDoc = input.existingRawDoc !== null;
  const existingProfileTotalXP = rawProfile ? toFiniteNum(rawProfile.totalXP) : null;
  const existingUnifiedOverallXp = rawChar ? toFiniteNum(rawChar.overallXp) : null;
  const computedTotalXP = bundle.profile.totalXP;

  return {
    hasPersistedStateDoc,
    hasPersistedProfile: rawProfile !== null,
    hasPersistedUnifiedState: rawUnified !== null,
    canSeedBaseline: !hasPersistedStateDoc,
    existingProfileTotalXP,
    existingUnifiedOverallXp,
    computedTotalXP,
    computedLevel: character.overallLevel,
    computedRankStageId: rankRes.stage.id,
    computedRankTierId: rankRes.stage.tierId,
    computedRankStageOrder: rankRes.stage.stageOrder,
    computedSkillPointsTotal: character.skillPointsTotal,
    computedAchievementsUnlocked: bundle.sourceCounts.achievementsUnlocked,
    computedCurrentStreak: bundle.profile.currentStreak,
    computedLongestStreak: bundle.profile.longestStreak,
    xpDeltaVsServerProfile: computedTotalXP - (existingProfileTotalXP ?? 0),
    sourceCounts: bundle.sourceCounts,
    excludesLocalMissions: true,
    fabricatesCoins: false,
    readOnly: true,
    checkedAt: now.toISOString(),
  };
}

export async function getServerBaselinePreview(userId: string): Promise<ServerBaselinePreview> {
  const { records, existingRawDoc } = await loadUserBaselineSourceRecordsFromFirestore(userId);
  return computeServerBaselinePreview({ userId, records, existingRawDoc });
}

export async function seedBaselineGamificationStateOnce(
  db: DatabaseSchema,
  userId: string,
  confirmed: boolean
): Promise<SeedBaselineResult> {
  if (!confirmed) {
    throw new Error('Explicit confirmation (confirm: true) is required to seed the baseline.');
  }
  if (!isDurableFirebaseUserId(userId) || !hasServiceAccountCredentials()) {
    throw new GamificationPersistenceError(
      isProductionRuntime()
        ? 'Firebase Admin credentials missing in production; refusing ephemeral baseline seed.'
        : 'Firebase Admin credentials are not configured in this environment.'
    );
  }

  // Compute strictly from persisted Firestore source records (zero client XP accepted).
  const { records } = await loadUserBaselineSourceRecordsFromFirestore(userId);
  const adminDb = getAdminFirestore();
  const stateRef = adminDb.collection('users').doc(userId).collection('gamification').doc('state');

  try {
    let committedBundle: SeededBaselineBundle | null = null;
    const txResult = await adminDb.runTransaction(async (tx) => {
      committedBundle = null;
      const snap = await tx.get(stateRef);
      const now = new Date();
      const nowIso = now.toISOString();

      if (snap.exists) {
        const existingRawDoc = (snap.data() as Record<string, unknown> | undefined) ?? {};
        const preview = computeServerBaselinePreview({ userId, records, existingRawDoc, now });
        return {
          status: 'already_seeded' as const,
          seeded: false as const,
          reason:
            'Persisted gamification state document already exists. Refusing to overwrite existing server data.',
          preview,
        };
      }

      const preview = computeServerBaselinePreview({ userId, records, existingRawDoc: null, now });
      if (preview.computedTotalXP <= 0) {
        return {
          status: 'no_verified_activity' as const,
          seeded: false as const,
          reason: 'No verified Firestore activity produced positive XP; nothing was written.',
          preview,
        };
      }

      const { bundle } = buildSeededBaselineBundle(userId, records, now);

      tx.set(stateRef, {
        profile: bundle.profile,
        recentEventIds: bundle.recentEventIds,
        recentSourceKeys: bundle.recentSourceKeys,
        unifiedState: bundle.unifiedState,
        baselineSeededAt: nowIso,
        baselineSeedSource: 'firestore_reconciliation_v1',
        updatedAt: nowIso,
      });
      committedBundle = bundle;

      return {
        status: 'seeded' as const,
        seeded: true as const,
        preview: {
          ...preview,
          hasPersistedStateDoc: true,
          hasPersistedProfile: true,
          hasPersistedUnifiedState: true,
          canSeedBaseline: false,
          existingProfileTotalXP: bundle.profile.totalXP,
          existingUnifiedOverallXp: bundle.unifiedState.character.overallXp,
          xpDeltaVsServerProfile: 0,
        },
        unifiedState: bundle.unifiedState,
      };
    });

    // Update in-process caches STRICTLY after Firestore transaction commits successfully
    if (txResult.status === 'seeded' && committedBundle) {
      const seededBundle: SeededBaselineBundle = committedBundle;
      db.gamificationProfiles = db.gamificationProfiles || [];
      const idx = db.gamificationProfiles.findIndex((p) => p.userId === userId);
      if (idx >= 0) db.gamificationProfiles[idx] = seededBundle.profile;
      else db.gamificationProfiles.push(seededBundle.profile);
      cacheMemoryUnifiedState(userId, seededBundle.unifiedState);
    }

    return txResult;
  } catch (err) {
    if (err instanceof GamificationPersistenceError) throw err;
    throw new GamificationPersistenceError(
      `Atomic baseline seed transaction failed: ${err instanceof Error ? err.message : 'unknown error'}`
    );
  }
}

export interface BaselineReconciliationResult {
  reconciled: boolean;
  xpDelta: number;
  previousOverallXp: number;
  currentOverallXp: number;
  authoritativeBaselineXp: number;
  nextUnifiedState: UnifiedServerState | null;
  nextProfile: UserGamificationProfile | null;
}

/**
 * Pure monotonic reconciliation of persisted Unified RPG state & Study RPG profile
 * against the server-computed authoritative baseline from Firestore source records.
 * - Never subtracts or resets earned XP, coins, quests, or rank history.
 * - Never mints fake coins.
 * - Idempotent: repeated calls with identical inputs produce reconciled=false, xpDelta=0.
 */
export function computeMonotonicBaselineReconciliation(params: {
  userId: string;
  records: BaselineSourceRecords;
  existingUnifiedState: UnifiedServerState | null;
  existingProfile: UserGamificationProfile | null;
  now?: Date;
}): BaselineReconciliationResult {
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const prevUnifiedXp = Math.max(
    0,
    Math.floor(params.existingUnifiedState?.character?.overallXp ?? 0)
  );
  const hasProgressionReset =
    params.existingUnifiedState?.character?.progressionModelVersion === C2_POLICY_C_MODEL_VERSION ||
    (Array.isArray(params.existingUnifiedState?.xpLedger?.processedEventIds) &&
      params.existingUnifiedState!.xpLedger!.processedEventIds.some(
        (id) => typeof id === 'string' && id.startsWith('progression_reset:')
      ));

  if (hasProgressionReset) {
    return {
      reconciled: false,
      xpDelta: 0,
      previousOverallXp: prevUnifiedXp,
      currentOverallXp: prevUnifiedXp,
      authoritativeBaselineXp: prevUnifiedXp,
      nextUnifiedState: params.existingUnifiedState,
      nextProfile: params.existingProfile,
    };
  }

  const computed = computeGamificationFromRealData({
    userId: params.userId,
    tasks: params.records.tasks,
    focusSessions: params.records.focusSessions,
    subjects: params.records.subjects,
    topics: params.records.topics,
    studyPlanTasks: params.records.studyPlanTasks,
    studyRevisions: params.records.studyRevisions,
    studyGoals: params.records.studyGoals,
    habits: params.records.habits,
    bills: params.records.bills,
    savingsGoals: params.records.savingsGoals,
    timezone: params.records.timezone || DEFAULT_TIMEZONE,
    now,
  });

  const authoritativeBaselineXp = Math.max(0, Math.floor(computed.profile.totalXP));
  const prevProfileXp = Math.max(0, Math.floor(params.existingProfile?.totalXP ?? 0));
  const targetXp = Math.max(prevUnifiedXp, prevProfileXp, authoritativeBaselineXp);

  const xpDelta = targetXp - prevUnifiedXp;
  if (xpDelta <= 0 && prevProfileXp >= targetXp) {
    return {
      reconciled: false,
      xpDelta: 0,
      previousOverallXp: prevUnifiedXp,
      currentOverallXp: prevUnifiedXp,
      authoritativeBaselineXp,
      nextUnifiedState: params.existingUnifiedState,
      nextProfile: params.existingProfile,
    };
  }

  const levelInfo = calculateUnifiedLevelProgress(targetXp);
  const baseUnified = params.existingUnifiedState ?? buildSeededBaselineBundle(params.userId, params.records, now).bundle.unifiedState;
  const nextChar: UnifiedCharacterProgress = {
    ...baseUnified.character,
    overallXp: targetXp,
    overallLevel: levelInfo.overallLevel,
    skillPointsTotal: Math.max(
      baseUnified.character.skillPointsTotal,
      computeRetroactiveSkillPoints(levelInfo.overallLevel)
    ),
  };
  nextChar.currentStageId = resolveUnifiedRankStage(nextChar).stage.id;

  const nextUnifiedState: UnifiedServerState = {
    ...baseUnified,
    character: nextChar,
    updatedAt: nowIso,
  };

  const baseProfile = params.existingProfile ?? computed.profile;
  const nextProfile: UserGamificationProfile = {
    ...baseProfile,
    totalXP: Math.max(baseProfile.totalXP, targetXp),
    level: Math.max(baseProfile.level, levelInfo.overallLevel),
  };

  return {
    reconciled: true,
    xpDelta,
    previousOverallXp: prevUnifiedXp,
    currentOverallXp: targetXp,
    authoritativeBaselineXp,
    nextUnifiedState,
    nextProfile,
  };
}

export async function reconcileServerUnifiedXpWithBaseline(
  db: DatabaseSchema,
  userId: string
): Promise<BaselineReconciliationResult> {
  if (!isDurableFirebaseUserId(userId)) {
    throw new GamificationPersistenceError(
      'Authenticated user ID is required to reconcile server baseline.'
    );
  }
  if (!hasServiceAccountCredentials()) {
    throw new GamificationPersistenceError(
      isProductionRuntime()
        ? 'Firebase Admin credentials missing in production; cannot reconcile server baseline.'
        : 'Firebase Admin credentials are not configured in this environment.'
    );
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const { records } = await loadUserBaselineSourceRecordsFromFirestore(userId);
  const adminDb = getAdminFirestore();
  const stateRef = adminDb.collection('users').doc(userId).collection('gamification').doc('state');

  let txResult: BaselineReconciliationResult;
  try {
    txResult = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(stateRef);
      const rawDoc = snap.exists ? (snap.data() as Record<string, unknown>) : null;
      const rawUnified =
        rawDoc?.unifiedState && typeof rawDoc.unifiedState === 'object'
          ? (rawDoc.unifiedState as Partial<UnifiedServerState>)
          : null;
      if (rawUnified?.ownerUid && rawUnified.ownerUid !== userId) {
        throw new GamificationPersistenceError(
          'Cross-user gamification state ownership mismatch detected.'
        );
      }
      const existingProfile =
        rawDoc?.profile && typeof rawDoc.profile === 'object'
          ? (rawDoc.profile as UserGamificationProfile)
          : null;

      const baselineState = buildSeededBaselineBundle(userId, records, now).bundle.unifiedState;
      const existingUnifiedState = rawUnified
        ? normalizeUnifiedServerState(rawUnified, baselineState, records.timezone || DEFAULT_TIMEZONE)
        : null;

      const rec = computeMonotonicBaselineReconciliation({
        userId,
        records,
        existingUnifiedState,
        existingProfile,
        now,
      });

      if (rec.reconciled && rec.nextUnifiedState && rec.nextProfile) {
        tx.set(
          stateRef,
          {
            profile: rec.nextProfile,
            unifiedState: rec.nextUnifiedState,
            lastBaselineReconciledAt: nowIso,
            updatedAt: nowIso,
          },
          { merge: true }
        );
      }

      return rec;
    });
  } catch (err) {
    if (err instanceof GamificationPersistenceError) throw err;
    const msg = err instanceof Error ? err.message : 'unknown transaction error';
    throw new GamificationPersistenceError(`Reconciliation transaction failed: ${msg}`);
  }

  if (txResult.reconciled && txResult.nextUnifiedState && txResult.nextProfile) {
    db.gamificationProfiles = db.gamificationProfiles || [];
    const idx = db.gamificationProfiles.findIndex((p) => p.userId === userId);
    if (idx >= 0) db.gamificationProfiles[idx] = txResult.nextProfile;
    else db.gamificationProfiles.push(txResult.nextProfile);
    cacheMemoryUnifiedState(userId, txResult.nextUnifiedState);
  }

  return txResult;
}
