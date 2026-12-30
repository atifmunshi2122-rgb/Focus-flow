import type { Task } from '../types/index.ts';
import type { StudySubject, StudyTopic } from '../types/study.ts';
import {
  syncStudyProgressFromTask,
  type ProgressUpdateResult,
  type SubjectSaverFn,
  type TopicSaverFn,
} from './study/studyTaskIntegration.ts';
import {
  dispatchPersistedTopicTransition,
  isStudyTopicMastered,
} from '../features/gamification/topicProgressionBridge.ts';

export type CompletionEntityType =
  | 'task'
  | 'study_topic'
  | 'study_subtopic'
  | 'mission'
  | 'focus_session'
  | 'habit';

export interface CanonicalCompletionIdentity {
  eventId: string;
  ownerUid: string;
  entityType: CompletionEntityType;
  entityId: string;
  occurrenceKey: string;
}

export interface CompensatingRewardResult {
  deducted: number;
  remainingBalance: number;
  unrecoveredDebt: number;
  ledgerNote: string;
}

export function buildCanonicalCompletionId(params: {
  uid: string;
  entityType: CompletionEntityType;
  entityId: string;
  occurrenceKey?: string | null;
}): CanonicalCompletionIdentity {
  const ownerUid = (params.uid || '').trim() || 'usr_guest';
  const entityId = (params.entityId || '').trim();
  const occurrenceKey = (params.occurrenceKey || '').trim() || 'single';
  return {
    eventId: `${ownerUid}|${params.entityType}|${entityId}|${occurrenceKey}`,
    ownerUid,
    entityType: params.entityType,
    entityId,
    occurrenceKey,
  };
}

export function resolveRecurringOccurrenceKey(
  task: Pick<Task, 'recurrence' | 'dueDate' | 'completedAt'>,
  fallbackIso?: string
): string | undefined {
  if (!task.recurrence || task.recurrence === 'none') {
    return undefined;
  }
  if (task.dueDate && task.dueDate.trim()) {
    return task.dueDate.trim().slice(0, 10);
  }
  const ref = fallbackIso || task.completedAt || new Date().toISOString();
  return ref.slice(0, 10);
}

/**
 * Coordinates idempotent completion/reopen operations across tabs and retries,
 * rejecting duplicate in-flight work and stale out-of-order snapshots.
 */
export class CrossModuleCompletionCoordinator {
  private readonly inFlight = new Set<string>();
  private readonly latestVersionByKey = new Map<
    string,
    { status: string; updatedAtMs: number }
  >();

  public async runExclusive<T>(params: {
    canonicalKey: string;
    targetStatus: string;
    updatedAtMs: number;
    executor: () => Promise<T>;
  }): Promise<
    | { outcome: 'executed'; result: T }
    | { outcome: 'duplicate' }
    | { outcome: 'stale' }
  > {
    if (this.inFlight.has(params.canonicalKey)) {
      return { outcome: 'duplicate' };
    }
    const prev = this.latestVersionByKey.get(params.canonicalKey);
    if (prev) {
      if (params.updatedAtMs < prev.updatedAtMs) {
        return { outcome: 'stale' };
      }
      if (
        params.updatedAtMs === prev.updatedAtMs &&
        params.targetStatus === prev.status
      ) {
        return { outcome: 'duplicate' };
      }
    }

    this.inFlight.add(params.canonicalKey);
    try {
      const result = await params.executor();
      this.latestVersionByKey.set(params.canonicalKey, {
        status: params.targetStatus,
        updatedAtMs: params.updatedAtMs,
      });
      return { outcome: 'executed', result };
    } finally {
      this.inFlight.delete(params.canonicalKey);
    }
  }

  public isInFlight(canonicalKey: string): boolean {
    return this.inFlight.has(canonicalKey);
  }

  public resetForTests(): void {
    this.inFlight.clear();
    this.latestVersionByKey.clear();
  }
}

export const crossModuleCompletionCoordinator =
  new CrossModuleCompletionCoordinator();

/**
 * Recomputes a StudySubject's completedSubtopics strictly from non-deleted
 * mastered topics so a Subject is never marked complete with incomplete subtopics.
 */
export function computeSubjectCompletedSubtopics(
  subjectCode: string,
  allTopics: StudyTopic[]
): number {
  const codeLower = subjectCode.trim().toLowerCase();
  return allTopics.filter(
    (t) =>
      !t.deletedAt &&
      t.subjectCode.trim().toLowerCase() === codeLower &&
      isStudyTopicMastered(t)
  ).length;
}

/**
 * Reconciles Study OS Topic & Subject progress when a Study-linked Task is
 * reopened/undone (status transitions away from 'completed').
 */
export async function reconcileStudyProgressOnTaskReopen(params: {
  task: Task;
  allTopics: StudyTopic[];
  allSubjects: StudySubject[];
  topicSaver: TopicSaverFn;
  subjectSaver?: SubjectSaverFn;
}): Promise<{ updatedTopicIds: string[]; updatedSubjectCodes: string[] }> {
  const { task, allTopics, allSubjects, topicSaver, subjectSaver } = params;
  const topicId = (task as Task & { topicId?: string }).topicId;
  if (!topicId) {
    return { updatedTopicIds: [], updatedSubjectCodes: [] };
  }

  const target = allTopics.find((t) => t.id === topicId && !t.deletedAt);
  if (!target) {
    return { updatedTopicIds: [], updatedSubjectCodes: [] };
  }

  const activity = (task as Task & { activityType?: string }).activityType;
  const nowIso = new Date().toISOString();
  let after: StudyTopic | null = null;

  if (activity === 'learning' && target.theory) {
    after = { ...target, theory: false, updatedAt: nowIso };
  } else if (activity === 'practice' && target.practice) {
    after = { ...target, practice: false, updatedAt: nowIso };
  } else if (activity === 'revision' && (target.revisionCount || 0) > 0) {
    after = {
      ...target,
      revisionCount: Math.max(0, (target.revisionCount || 0) - 1),
      updatedAt: nowIso,
    };
  } else if (!activity && (target.theory || target.practice)) {
    after = { ...target, theory: false, practice: false, updatedAt: nowIso };
  }

  if (!after) {
    return { updatedTopicIds: [], updatedSubjectCodes: [] };
  }

  const saved = await topicSaver(after);
  const nextTopics = allTopics.map((t) =>
    t.id === target.id ? (saved ?? after!) : t
  );
  const updatedSubjectCodes: string[] = [];

  if (subjectSaver) {
    const subj = allSubjects.find(
      (s) =>
        !s.deletedAt &&
        s.code.trim().toLowerCase() === target.subjectCode.trim().toLowerCase()
    );
    if (subj) {
      const recomputed = Math.min(
        subj.totalSubtopics,
        computeSubjectCompletedSubtopics(subj.code, nextTopics)
      );
      if (recomputed !== subj.completedSubtopics) {
        await subjectSaver({
          ...subj,
          completedSubtopics: recomputed,
          updatedAt: nowIso,
        });
        updatedSubjectCodes.push(subj.code);
      }
    }
  }

  return { updatedTopicIds: [target.id], updatedSubjectCodes };
}

/**
 * Bidirectional Study Topic -> Task sync for explicitly linked tasks (`task.topicId === topic.id`).
 * Uses a visited-ID guard to prevent infinite ping-pong loops.
 */
export async function syncLinkedTasksFromStudyTopic(params: {
  topic: StudyTopic;
  tasks: Task[];
  updateTaskFn: (taskId: string, patch: Partial<Task>) => Promise<Task | void>;
  visitedTaskIds?: Set<string>;
}): Promise<string[]> {
  const { topic, tasks, updateTaskFn } = params;
  if (topic.deletedAt) return [];
  const visited = params.visitedTaskIds ?? new Set<string>();
  const mastered = isStudyTopicMastered(topic);
  const updatedTaskIds: string[] = [];
  const nowIso = new Date().toISOString();

  for (const task of tasks) {
    if (task.deletedAt || visited.has(task.id)) continue;
    const taskTopicId = (task as Task & { topicId?: string }).topicId;
    if (taskTopicId !== topic.id) continue;

    if (mastered && task.status !== 'completed') {
      visited.add(task.id);
      await updateTaskFn(task.id, { status: 'completed', completedAt: nowIso });
      updatedTaskIds.push(task.id);
    } else if (!mastered && task.status === 'completed') {
      visited.add(task.id);
      await updateTaskFn(task.id, { status: 'todo', completedAt: null });
      updatedTaskIds.push(task.id);
    }
  }

  return updatedTaskIds;
}

/**
 * Full Task <-> Study OS + Progression synchronization helper for both
 * completion and reopen flows.
 */
export async function syncTaskAndStudyLifecycle(params: {
  uid: string;
  task: Task;
  previousStatus: Task['status'];
  allTopics: StudyTopic[];
  allSubjects: StudySubject[];
  topicSaver: TopicSaverFn;
  subjectSaver?: SubjectSaverFn;
  timezone?: string;
}): Promise<ProgressUpdateResult> {
  const { uid, task, previousStatus, allTopics, allSubjects, topicSaver, subjectSaver, timezone } = params;

  if (task.status === 'completed') {
    const res = await syncStudyProgressFromTask(
      task,
      allTopics,
      allSubjects,
      topicSaver,
      subjectSaver
    );
    for (const tr of res.transitions) {
      await dispatchPersistedTopicTransition({
        uid,
        before: tr.before,
        after: tr.after,
        sourceModule: 'study_os',
        occurredAt: tr.after.updatedAt,
        timezone,
      }).catch(() => undefined);
    }
    return res;
  }

  if (previousStatus === 'completed') {
    const res = await reconcileStudyProgressOnTaskReopen({
      task,
      allTopics,
      allSubjects,
      topicSaver,
      subjectSaver,
    });
    return {
      updatedTopicIds: res.updatedTopicIds,
      updatedSubjectCodes: res.updatedSubjectCodes,
      totalSubtopicsCompletedDelta: 0,
      transitions: [],
    };
  }

  return {
    updatedTopicIds: [],
    updatedSubjectCodes: [],
    totalSubtopicsCompletedDelta: 0,
    transitions: [],
  };
}

/**
 * Compensating reward deduction for undo/reopen: never creates negative balances
 * when part or all of a previously awarded reward has already been spent.
 */
export function computeSafeCompensatingRewardDelta(params: {
  currentBalance: number;
  originalAward: number;
}): CompensatingRewardResult {
  const current = Math.max(0, Math.floor(params.currentBalance || 0));
  const award = Math.max(0, Math.floor(params.originalAward || 0));
  const deducted = Math.min(current, award);
  const remainingBalance = Math.max(0, current - deducted);
  const unrecoveredDebt = Math.max(0, award - deducted);

  return {
    deducted,
    remainingBalance,
    unrecoveredDebt,
    ledgerNote:
      unrecoveredDebt > 0
        ? `Compensating undo clamped at 0 balance (deducted ${deducted}, unrecovered ${unrecoveredDebt}).`
        : `Reverted ${deducted} reward units cleanly.`,
  };
}
