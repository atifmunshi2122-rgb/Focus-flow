/**
 * Hunter Historical Academic Progress Import
 *
 * Dedicated, explicit, Hunter-only local import path for bringing genuinely completed
 * Study OS topics into Hunter Academic Progress WITHOUT:
 * - awarding Study RPG XP again
 * - querying Firestore automatically
 * - fabricating historical completion dates
 * - modifying Hunter combat stats (XP, level, rank, coins, pomodoros)
 *
 * Zero new Firestore collections or listeners (Firebase Spark compliant).
 */

import type { StudyTopic } from '../../types/study.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import {
  HUNTER_ACADEMIC_REWARDS,
  HUNTER_PROCESSED_EVENT_LIMIT,
  loadHunterState,
  saveHunterState,
  type HunterAcademicImportCheckpoint,
  type HunterAcademicMilestone,
  type HunterAcademicProgression,
  type HunterSystemState,
} from './hunterSystemEngine.ts';
import { resolveOwnerUid } from './gameMode/gameModeStore.ts';

export const HUNTER_ACADEMIC_IMPORT_VERSION = 1;

export type StudyTopicImportCandidate = Pick<
  StudyTopic,
  'id' | 'subjectCode' | 'topic' | 'subtopic' | 'theory' | 'practice' | 'createdAt' | 'updatedAt' | 'deletedAt'
> & {
  status?: string;
  completed?: boolean;
  completedAt?: string | null;
};

export interface HistoricalTopicImportItem {
  topicId: string;
  title: string;
  subjectCode: string;
  completedAt?: string;
  hasTrustworthyDate: boolean;
  alreadyImported: boolean;
}

export interface HistoricalAcademicImportPreview {
  uid: string;
  migrationVersion: number;
  totalTopicsReviewed: number;
  completedTopicsCount: number;
  alreadyImportedCount: number;
  eligibleCount: number;
  withTrustworthyDatesCount: number;
  withMissingDatesCount: number;
  expectedHunterAcademicXp: number;
  eligibleItems: HistoricalTopicImportItem[];
  skippedIncompleteCount: number;
  previousCheckpoint?: HunterAcademicImportCheckpoint;
}

export interface HistoricalAcademicImportResult {
  uid: string;
  migrationVersion: number;
  importedCount: number;
  skippedAlreadyImportedCount: number;
  awardedAcademicXp: number;
  withTrustworthyDatesCount: number;
  withMissingDatesCount: number;
  remainingCount: number;
  completed: boolean;
  importedAt: string;
  unlockedMilestones: HunterAcademicMilestone[];
  checkpoint: HunterAcademicImportCheckpoint;
  state: HunterSystemState;
}

/**
 * Matches the canonical Study OS / Study RPG topic mastery predicate.
 * Excludes soft-deleted topics from new historical imports so counts stay accurate.
 */
export function isTopicCompletedForHistoricalImport(
  topic: StudyTopicImportCandidate
): boolean {
  if (!topic || !topic.id || topic.deletedAt) return false;
  return (
    Boolean(topic.theory && topic.practice) ||
    topic.status === 'mastered' ||
    topic.status === 'completed' ||
    topic.completed === true
  );
}

/**
 * Returns a trustworthy ISO completion timestamp ONLY when the source record
 * explicitly carries `completedAt`. Never substitutes `updatedAt`, `createdAt`, or `Date.now()`.
 */
export function extractTrustworthyCompletedAt(
  topic: StudyTopicImportCandidate
): string | undefined {
  const raw = typeof topic.completedAt === 'string' ? topic.completedAt.trim() : '';
  if (!raw) return undefined;
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) return undefined;
  return new Date(parsed).toISOString();
}

export function buildHistoricalImportEventId(uid: string, topicId: string): string {
  return `historical_topic_${uid.trim() || 'usr_guest'}_${topicId.trim()}`;
}

export function buildLiveTopicEventId(uid: string, topicId: string): string {
  return `study_topic_completed_${uid.trim() || 'usr_guest'}_${topicId.trim()}`;
}

function getAlreadyImportedTopicSet(state: HunterSystemState, uid: string): Set<string> {
  const set = new Set<string>([
    ...(state.academic?.completedTopicIds || []),
    ...(state.academic?.importCheckpoint?.importedTopicIds || []),
  ]);
  const processed = state.academic?.processedAcademicEventIds || [];
  const histPrefix = `historical_topic_${uid}_`;
  const livePrefix = `study_topic_completed_${uid}_`;
  for (const evId of processed) {
    if (evId.startsWith(histPrefix)) {
      set.add(evId.slice(histPrefix.length));
    } else if (evId.startsWith(livePrefix)) {
      set.add(evId.slice(livePrefix.length));
    }
  }
  return set;
}

export function previewHistoricalAcademicImport(
  rawUid: string | null | undefined,
  topics: ReadonlyArray<StudyTopicImportCandidate>,
  timezone: string = DEFAULT_TIMEZONE
): HistoricalAcademicImportPreview {
  const uid = resolveOwnerUid(rawUid, null);
  const todayStr = getTodayDateString(timezone);
  const state = loadHunterState(uid, todayStr);
  const alreadySet = getAlreadyImportedTopicSet(state, uid);

  const seenIds = new Set<string>();
  let totalTopicsReviewed = 0;
  let completedTopicsCount = 0;
  let alreadyImportedCount = 0;
  let skippedIncompleteCount = 0;
  const eligibleItems: HistoricalTopicImportItem[] = [];
  let withTrustworthyDatesCount = 0;
  let withMissingDatesCount = 0;

  for (const topic of topics) {
    if (!topic || typeof topic.id !== 'string' || !topic.id.trim()) continue;
    if (seenIds.has(topic.id)) continue;
    seenIds.add(topic.id);
    totalTopicsReviewed += 1;

    if (!isTopicCompletedForHistoricalImport(topic)) {
      skippedIncompleteCount += 1;
      continue;
    }

    completedTopicsCount += 1;
    const isImported = alreadySet.has(topic.id);
    if (isImported) {
      alreadyImportedCount += 1;
      continue;
    }

    const trustworthyDate = extractTrustworthyCompletedAt(topic);
    if (trustworthyDate) {
      withTrustworthyDatesCount += 1;
    } else {
      withMissingDatesCount += 1;
    }

    eligibleItems.push({
      topicId: topic.id,
      title: topic.subtopic || topic.topic || topic.subjectCode || 'Study Topic',
      subjectCode: topic.subjectCode || '',
      ...(trustworthyDate ? { completedAt: trustworthyDate } : {}),
      hasTrustworthyDate: Boolean(trustworthyDate),
      alreadyImported: false,
    });
  }

  return {
    uid,
    migrationVersion: HUNTER_ACADEMIC_IMPORT_VERSION,
    totalTopicsReviewed,
    completedTopicsCount,
    alreadyImportedCount,
    eligibleCount: eligibleItems.length,
    withTrustworthyDatesCount,
    withMissingDatesCount,
    expectedHunterAcademicXp: eligibleItems.length * HUNTER_ACADEMIC_REWARDS.topicCompleted,
    eligibleItems,
    skippedIncompleteCount,
    previousCheckpoint: state.academic?.importCheckpoint,
  };
}

/**
 * Applies an explicit, user-confirmed historical Study Topic import into Hunter Academic Progress.
 * - Never calls Study RPG `api.awardXP`.
 * - Never mutates combat progression (xp, level, coins, totalPomodoros, loot, soldiers).
 * - Never fabricates missing completion timestamps (milestones omit `unlockedAt` when unknown).
 * - Supports resumable batch execution via `options.maxBatchSize`.
 */
export function applyHistoricalAcademicImport(
  rawUid: string | null | undefined,
  topics: ReadonlyArray<StudyTopicImportCandidate>,
  options?: {
    timezone?: string;
    maxBatchSize?: number;
    importedAt?: string;
  }
): HistoricalAcademicImportResult {
  const uid = resolveOwnerUid(rawUid, null);
  const timezone = options?.timezone || DEFAULT_TIMEZONE;
  const todayStr = getTodayDateString(timezone);
  const importedAt = options?.importedAt || new Date().toISOString();

  const preview = previewHistoricalAcademicImport(uid, topics, timezone);
  let state = loadHunterState(uid, todayStr);

  if (state.uid !== uid) {
    throw new Error('Historical import owner UID mismatch.');
  }

  const prevAcademic: HunterAcademicProgression = {
    academicXp: state.academic?.academicXp ?? 0,
    academicLevel: state.academic?.academicLevel ?? 1,
    completedTopicsCount: state.academic?.completedTopicsCount ?? 0,
    completedRevisionsCount: state.academic?.completedRevisionsCount ?? 0,
    completedGoalsCount: state.academic?.completedGoalsCount ?? 0,
    studySessionsCount: state.academic?.studySessionsCount ?? 0,
    completedTopicQuestsToday: state.academic?.completedTopicQuestsToday ?? 0,
    completedTopicQuestsDateStr: state.academic?.completedTopicQuestsDateStr ?? todayStr,
    unlockedMilestones: [...(state.academic?.unlockedMilestones ?? [])],
    processedAcademicEventIds: [...(state.academic?.processedAcademicEventIds ?? [])],
    ...(state.academic?.importCheckpoint
      ? { importCheckpoint: { ...state.academic.importCheckpoint } }
      : {}),
  };

  const batchLimit =
    typeof options?.maxBatchSize === 'number' && options.maxBatchSize > 0
      ? Math.floor(options.maxBatchSize)
      : preview.eligibleItems.length;
  const batch = preview.eligibleItems.slice(0, batchLimit);
  const remainingCount = Math.max(0, preview.eligibleItems.length - batch.length);

  const importedIdSet = new Set<string>([
    ...(prevAcademic.completedTopicIds || []),
    ...(prevAcademic.importCheckpoint?.importedTopicIds || []),
  ]);
  const processedSet = new Set<string>(prevAcademic.processedAcademicEventIds);
  const newMilestones: HunterAcademicMilestone[] = [];
  const nextMilestones = [...prevAcademic.unlockedMilestones];
  let topicsCount = prevAcademic.completedTopicsCount;
  let academicXp = prevAcademic.academicXp;
  let awardedAcademicXp = 0;
  let withDates = 0;
  let withoutDates = 0;

  for (const item of batch) {
    const histEventId = buildHistoricalImportEventId(uid, item.topicId);
    const liveEventId = buildLiveTopicEventId(uid, item.topicId);
    if (
      importedIdSet.has(item.topicId) ||
      processedSet.has(histEventId) ||
      processedSet.has(liveEventId)
    ) {
      continue;
    }

    importedIdSet.add(item.topicId);
    processedSet.add(histEventId);
    prevAcademic.processedAcademicEventIds.unshift(histEventId);
    topicsCount += 1;
    academicXp += HUNTER_ACADEMIC_REWARDS.topicCompleted;
    awardedAcademicXp += HUNTER_ACADEMIC_REWARDS.topicCompleted;

    if (item.hasTrustworthyDate) {
      withDates += 1;
    } else {
      withoutDates += 1;
    }

    if ([1, 5, 10, 25, 50, 100].includes(topicsCount)) {
      const milestoneId = `acad_topics_${topicsCount}`;
      if (!nextMilestones.some((m) => m.id === milestoneId)) {
        const milestone: HunterAcademicMilestone = {
          id: milestoneId,
          title: `Mastered ${topicsCount} Study Topic${topicsCount > 1 ? 's' : ''}`,
          source: 'study_os',
          sourceId: item.topicId,
          evidenceEventId: histEventId,
          // Strictly omit unlockedAt when historical completion date is missing
          ...(item.completedAt ? { unlockedAt: item.completedAt } : {}),
        };
        nextMilestones.unshift(milestone);
        newMilestones.push(milestone);
      }
    }
  }

  const nextCheckpoint: HunterAcademicImportCheckpoint = {
    version: HUNTER_ACADEMIC_IMPORT_VERSION,
    importedTopicIds: Array.from(importedIdSet),
    importedWithDatesCount: (prevAcademic.importCheckpoint?.importedWithDatesCount ?? 0) + withDates,
    importedWithoutDatesCount:
      (prevAcademic.importCheckpoint?.importedWithoutDatesCount ?? 0) + withoutDates,
    importedAt,
    lastResumeIndex: (prevAcademic.importCheckpoint?.lastResumeIndex ?? 0) + batch.length,
    completed: remainingCount === 0,
  };

  const nextAcademicLevel = Math.max(
    1,
    1 + Math.floor(academicXp / HUNTER_ACADEMIC_REWARDS.academicLevelStepXp)
  );

  const nextAcademic: HunterAcademicProgression = {
    ...prevAcademic,
    academicXp,
    academicLevel: nextAcademicLevel,
    completedTopicsCount: topicsCount,
    unlockedMilestones: nextMilestones.slice(0, 100),
    processedAcademicEventIds: prevAcademic.processedAcademicEventIds.slice(
      0,
      HUNTER_PROCESSED_EVENT_LIMIT
    ),
    completedTopicIds: Array.from(importedIdSet),
    importCheckpoint: nextCheckpoint,
  };

  state = {
    ...state,
    academic: nextAcademic,
    updatedAt: importedAt,
  };
  saveHunterState(state);

  return {
    uid,
    migrationVersion: HUNTER_ACADEMIC_IMPORT_VERSION,
    importedCount: batch.length,
    skippedAlreadyImportedCount: preview.alreadyImportedCount,
    awardedAcademicXp,
    withTrustworthyDatesCount: withDates,
    withMissingDatesCount: withoutDates,
    remainingCount,
    completed: remainingCount === 0,
    importedAt,
    unlockedMilestones: newMilestones,
    checkpoint: nextCheckpoint,
    state,
  };
}
