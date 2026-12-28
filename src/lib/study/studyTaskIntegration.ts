/**
 * FocusFlow & Finance — Smart Syllabus Task Integration & Progress Tracker
 *
 * Orchestrates:
 * 1. Task creation in the task manager from TaskBlueprints.
 * 2. Bidirectional study progress tracking:
 *    When a task (or parent task subtask) linked to a syllabus topic is completed,
 *    automatically updates the corresponding StudyTopic (theory, practice) and
 *    recomputes StudySubject completion stats without double counting.
 */

import { Task, SubtaskItem } from '../../types/index.ts';
import { StudySubject, StudyTopic } from '../../types/study.ts';
import { TaskBlueprint } from './studyTaskBreakdown.ts';
import { isStudyTopicMastered } from '../../features/gamification/topicProgressionBridge.ts';

export interface TaskCreationResult {
  createdTasks: Task[];
  failedCount: number;
  errors: string[];
}

export type TaskCreatorFn = (taskData: Partial<Task>) => Promise<Task>;
export type TopicSaverFn = (topicData: Partial<StudyTopic>) => Promise<StudyTopic>;
export type SubjectSaverFn = (subjectData: Partial<StudySubject>) => Promise<StudySubject>;

/**
 * Creates tasks in the system from generated blueprints.
 */
export async function createSyllabusTasks(
  blueprints: TaskBlueprint[],
  taskCreator: TaskCreatorFn
): Promise<TaskCreationResult> {
  const createdTasks: Task[] = [];
  const errors: string[] = [];
  let failedCount = 0;

  for (const bp of blueprints) {
    try {
      const taskInput: Partial<Task> = {
        title: bp.title,
        description: bp.description,
        priority: bp.priority,
        status: bp.status,
        dueDate: bp.dueDate,
        estimatedPomodoros: bp.estimatedPomodoros,
        category: bp.category,
        subtasks: bp.subtasks,
        // Study linkage metadata
        subjectId: bp.subjectId,
        subjectCode: bp.subjectCode,
        topicId: bp.topicId,
        unit: bp.unit,
        subtopicTitle: bp.subtopicTitle,
      };

      const created = await taskCreator(taskInput);
      createdTasks.push(created);
    } catch (err: any) {
      failedCount++;
      errors.push(`Failed to create task "${bp.title}": ${err?.message || String(err)}`);
    }
  }

  return {
    createdTasks,
    failedCount,
    errors,
  };
}

export interface TopicTransitionRecord {
  before: StudyTopic;
  after: StudyTopic;
}

export interface ProgressUpdateResult {
  updatedTopicIds: string[];
  updatedSubjectCodes: string[];
  totalSubtopicsCompletedDelta: number;
  transitions: TopicTransitionRecord[];
}

/**
 * Evaluates a completed or updated task and syncs study syllabus progress.
 *
 * Called whenever:
 * - A task is marked status = 'completed'
 * - A parent task's subtasks are toggled
 */
export async function syncStudyProgressFromTask(
  task: Task,
  allTopics: StudyTopic[],
  allSubjects: StudySubject[],
  topicSaver: TopicSaverFn,
  subjectSaver?: SubjectSaverFn
): Promise<ProgressUpdateResult> {
  const updatedTopicIds: string[] = [];
  const transitions: TopicTransitionRecord[] = [];
  const processedTopicIds = new Set<string>();
  const latestTopicById = new Map<string, StudyTopic>();
  const subjectDeltaMap = new Map<string, number>();

  // Infer activity dimension from explicit metadata or title/subtask suffix
  const inferActivityType = (label?: string): 'learning' | 'practice' | 'revision' | 'all' => {
    const raw = (label || '').trim().toLowerCase();
    if (/^(?:\[[^\]]+\]\s*)?revise\b|\(revision\)\s*$/i.test(raw)) return 'revision';
    if (/^(?:\[[^\]]+\]\s*)?practice\b|\(practice\)\s*$/i.test(raw)) return 'practice';
    if (/^(?:\[[^\]]+\]\s*)?learn\b|\(theory\)\s*$|\(learning\)\s*$/i.test(raw)) return 'learning';
    return 'all';
  };

  // Helper to update a single topic dimension safely and idempotently
  const applyDimensionUpdate = async (
    rawTopic: StudyTopic,
    activityType: 'learning' | 'practice' | 'revision' | 'all'
  ) => {
    const topic = latestTopicById.get(rawTopic.id) ?? rawTopic;
    if (topic.deletedAt || processedTopicIds.has(`${topic.id}:${activityType}`)) {
      return;
    }
    processedTopicIds.add(`${topic.id}:${activityType}`);

    const before: StudyTopic = { ...topic };
    let after: StudyTopic | null = null;
    let countsAsMasteryDelta = false;

    if (activityType === 'learning') {
      if (topic.theory) return;
      after = { ...topic, theory: true, updatedAt: new Date().toISOString() };
      countsAsMasteryDelta = Boolean(topic.practice);
    } else if (activityType === 'practice') {
      if (topic.practice) return;
      after = { ...topic, practice: true, updatedAt: new Date().toISOString() };
      countsAsMasteryDelta = Boolean(topic.theory);
    } else if (activityType === 'revision') {
      after = {
        ...topic,
        revisionCount: (topic.revisionCount || 0) + 1,
        updatedAt: new Date().toISOString(),
      };
      countsAsMasteryDelta = false;
    } else {
      // Legacy untagged task: preserve existing full-topic mastery behavior
      if (isStudyTopicMastered(topic)) return;
      after = {
        ...topic,
        theory: true,
        practice: true,
        updatedAt: new Date().toISOString(),
      };
      countsAsMasteryDelta = true;
    }

    if (!after) return;
    const saved = await topicSaver(after);
    latestTopicById.set(topic.id, saved ?? after);
    if (!updatedTopicIds.includes(topic.id)) {
      updatedTopicIds.push(topic.id);
    }
    transitions.push({ before, after });

    if (countsAsMasteryDelta) {
      const sCode = topic.subjectCode;
      const currentDelta = subjectDeltaMap.get(sCode) || 0;
      subjectDeltaMap.set(sCode, currentDelta + 1);
    }
  };

  const explicitActivity = (task as any).activityType as
    | 'learning'
    | 'practice'
    | 'revision'
    | 'mistake_review'
    | undefined;
  const resolvedTaskActivity: 'learning' | 'practice' | 'revision' | 'all' =
    explicitActivity === 'learning' ||
    explicitActivity === 'practice' ||
    explicitActivity === 'revision'
      ? explicitActivity
      : explicitActivity === 'mistake_review'
        ? 'revision'
        : inferActivityType(task.title);

  // Case 1: Individual task with direct topicId (strictly reject soft-deleted topics)
  if (task.status === 'completed' && (task as any).topicId) {
    const topicId = (task as any).topicId as string;
    const targetTopic = allTopics.find((t) => t.id === topicId && !t.deletedAt);
    if (targetTopic) {
      await applyDimensionUpdate(targetTopic, resolvedTaskActivity);
    }
  }

  // Case 2: Parent task with subtasks
  if (task.subtasks && task.subtasks.length > 0) {
    const isParentCompleted = task.status === 'completed';
    const taskSubjectCode = ((task as any).subjectCode || '').toLowerCase();

    for (const sub of task.subtasks) {
      // If parent is marked completed or this specific subtask is done
      if (isParentCompleted || sub.done) {
        const subActivity = inferActivityType(sub.title);
        const cleanSubTitle = sub.title
          .replace(/\s*\((?:Practice|Theory|Learning|Revision)\)\s*$/i, '')
          .trim()
          .toLowerCase();

        // Find matching topic in allTopics
        const matched = allTopics.find((t) => {
          if (t.deletedAt) return false;
          if (taskSubjectCode && t.subjectCode.toLowerCase() !== taskSubjectCode) {
            return false;
          }
          return t.subtopic.trim().toLowerCase() === cleanSubTitle;
        });

        if (matched) {
          await applyDimensionUpdate(matched, subActivity);
        }
      }
    }
  }

  // Case 3: Title fallback if topicId is not set, but task is completed and has subjectCode
  if (task.status === 'completed' && !(task as any).topicId && (task as any).subjectCode) {
    const subjectCode = ((task as any).subjectCode as string).toLowerCase();
    const subtopicTitle = ((task as any).subtopicTitle || '').trim().toLowerCase();

    if (subtopicTitle) {
      const matched = allTopics.find(
        (t) =>
          !t.deletedAt &&
          t.subjectCode.toLowerCase() === subjectCode &&
          t.subtopic.trim().toLowerCase() === subtopicTitle
      );
      if (matched) {
        await applyDimensionUpdate(matched, resolvedTaskActivity);
      }
    }
  }

  // Update subjects if delta > 0 and subjectSaver is provided
  const updatedSubjectCodes: string[] = [];
  let totalDelta = 0;

  if (subjectSaver && subjectDeltaMap.size > 0) {
    for (const [sCode, delta] of subjectDeltaMap.entries()) {
      if (delta <= 0) continue;
      totalDelta += delta;

      const subject = allSubjects.find(
        (s) => s.code.toLowerCase() === sCode.toLowerCase() && !s.deletedAt
      );

      if (subject) {
        const newCompleted = Math.min(
          subject.totalSubtopics,
          (subject.completedSubtopics || 0) + delta
        );

        await subjectSaver({
          ...subject,
          completedSubtopics: newCompleted,
          updatedAt: new Date().toISOString(),
        });
        updatedSubjectCodes.push(subject.code);
      }
    }
  }

  return {
    updatedTopicIds,
    updatedSubjectCodes,
    totalSubtopicsCompletedDelta: totalDelta,
    transitions,
  };
}
