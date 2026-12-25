/**
 * Canonical Post-Persistence Study Topic Progression Bridge
 *
 * Ensures EVERY StudyTopic mutation path (StudyView, Google Sheets polling,
 * Sheet row checkbox, PomodoroTimer, AppContext, TaskManager) uses the
 * exact same mastery predicate and emits verified progression events ONLY
 * after the source write has succeeded.
 *
 * Zero new Firestore collections or listeners (Firebase Spark compliant).
 */

import type { StudyTopic } from '../../types/study.ts';
import { emitVerifiedProgressionEvent } from './progressionDispatcher.ts';
import type { ProgressionSourceModule } from './progressionEvents.ts';
import { clientDataCache } from '../../lib/dataCache.ts';
import { api } from '../../lib/api.ts';

export type TopicTransitionKind = 'completed' | 'reopened' | 'unchanged';

export type StudyTopicWithOptionalFlags = StudyTopic & {
  status?: string;
  completed?: boolean;
};

/**
 * Canonical Study OS / Study RPG mastery predicate.
 * Excludes soft-deleted topics so deleted records never trigger rewards.
 */
export function isStudyTopicMastered(
  topic: StudyTopicWithOptionalFlags | null | undefined
): boolean {
  if (!topic || !topic.id || topic.deletedAt) return false;
  return Boolean(
    (topic.theory && topic.practice) ||
      topic.status === 'mastered' ||
      topic.status === 'completed' ||
      topic.completed === true
  );
}

export function getTopicTransition(
  before: StudyTopicWithOptionalFlags | null | undefined,
  after: StudyTopicWithOptionalFlags
): TopicTransitionKind {
  const wasMastered = isStudyTopicMastered(before);
  const isMastered = isStudyTopicMastered(after);
  if (!wasMastered && isMastered) return 'completed';
  if (wasMastered && !isMastered) return 'reopened';
  return 'unchanged';
}

export async function dispatchPersistedTopicTransition(params: {
  uid: string;
  before: StudyTopicWithOptionalFlags | null | undefined;
  after: StudyTopicWithOptionalFlags;
  sourceModule: ProgressionSourceModule;
  occurredAt?: string;
  timezone?: string;
}) {
  const transition = getTopicTransition(params.before, params.after);
  if (transition === 'unchanged') {
    return { emitted: false as const, transition, report: null };
  }

  const occurredAt = params.occurredAt || params.after.updatedAt;
  if (!occurredAt || Number.isNaN(Date.parse(occurredAt))) {
    return {
      emitted: false as const,
      transition,
      report: null,
      reason: 'missing_or_invalid_source_timestamp' as const,
    };
  }

  const report = await emitVerifiedProgressionEvent({
    ownerUid: params.uid,
    eventType: transition === 'completed' ? 'STUDY_TOPIC_COMPLETED' : 'STUDY_TOPIC_REOPENED',
    sourceModule: params.sourceModule,
    sourceRecordId: params.after.id,
    occurredAt,
    evidence: {
      title: params.after.subtopic || params.after.topic,
      subjectCode: params.after.subjectCode,
      timezone: params.timezone,
      verified: true,
    },
  });

  return { emitted: true as const, transition, report };
}

export type PatchAndDispatchTopicFlagStatus =
  | 'dispatched'
  | 'unchanged'
  | 'missing_before_state'
  | 'save_failed'
  | 'invalid_topic';

export interface PatchAndDispatchTopicFlagResult {
  status: PatchAndDispatchTopicFlagStatus;
  transition?: TopicTransitionKind;
  error?: string;
}

/**
 * Safely persists a single topic flag (`theory` or `practice`) and dispatches
 * `STUDY_TOPIC_COMPLETED` ONLY if the persisted change genuinely transitioned
 * the topic from incomplete -> mastered.
 *
 * Returns an explicit status so callers never mistake a missing before-state
 * or save failure for a successful progression dispatch.
 */
export async function patchAndDispatchTopicFlag(params: {
  uid: string | null | undefined;
  topicId: string;
  flag: 'theory' | 'practice';
  before?: StudyTopic | null;
  timezone?: string;
}): Promise<PatchAndDispatchTopicFlagResult> {
  const topicId = typeof params.topicId === 'string' ? params.topicId.trim() : '';
  if (!topicId) {
    return { status: 'invalid_topic', error: 'Missing topicId.' };
  }

  const uid = params.uid?.trim() || 'usr_guest';
  let before: StudyTopic | undefined =
    params.before && params.before.id === topicId ? params.before : undefined;

  if (!before) {
    const cached = clientDataCache.getStudyTopics();
    before = Array.isArray(cached) ? cached.find((t) => t.id === topicId) : undefined;
  }

  if (!before) {
    try {
      const all = await api.getStudyTopics();
      if (Array.isArray(all)) {
        before = all.find((t) => t.id === topicId);
      }
    } catch {
      // Do not fabricate before-state if lookup fails
    }
  }

  const nowIso = new Date().toISOString();
  try {
    await api.saveStudyTopic({
      id: topicId,
      [params.flag]: true,
      updatedAt: nowIso,
    });
  } catch (err) {
    return {
      status: 'save_failed',
      error: err instanceof Error ? err.message : 'Failed to save study topic.',
    };
  }

  if (!before) {
    return { status: 'missing_before_state' };
  }
  if (before.deletedAt) {
    return { status: 'unchanged', transition: 'unchanged' };
  }

  const after: StudyTopic = {
    ...before,
    [params.flag]: true,
    updatedAt: nowIso,
  };
  const res = await dispatchPersistedTopicTransition({
    uid,
    before,
    after,
    sourceModule: 'study_os',
    occurredAt: nowIso,
    timezone: params.timezone,
  });

  if (!res.emitted) {
    return { status: 'unchanged', transition: res.transition };
  }
  return { status: 'dispatched', transition: res.transition };
}
