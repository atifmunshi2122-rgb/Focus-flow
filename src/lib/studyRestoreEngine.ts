import type {
  StudyExam,
  StudyExportPayload,
  StudyFlashcard,
  StudyGoal,
  StudyMistake,
  StudyNote,
  StudyPlan,
  StudyPlanTask,
  StudyQuiz,
  StudyResource,
  StudyRevision,
  StudySubject,
  StudyTopic,
} from '../types/study.ts';

export type StudyRestoreCollection =
  | 'subjects'
  | 'topics'
  | 'revisions'
  | 'mistakes'
  | 'goals'
  | 'plans'
  | 'planTasks'
  | 'resources'
  | 'exams'
  | 'notes'
  | 'flashcards'
  | 'quizzes';

export interface StudyRestoreSavers {
  saveStudySubject: (s: StudySubject) => Promise<unknown>;
  saveStudyTopic: (t: StudyTopic) => Promise<unknown>;
  saveStudyRevision: (r: StudyRevision) => Promise<unknown>;
  saveStudyMistake: (m: StudyMistake) => Promise<unknown>;
  saveStudyGoal: (g: StudyGoal) => Promise<unknown>;
  saveStudyPlan: (p: StudyPlan) => Promise<unknown>;
  saveStudyPlanTask: (pt: StudyPlanTask) => Promise<unknown>;
  saveStudyResource: (res: StudyResource) => Promise<unknown>;
  saveStudyExam: (ex: StudyExam) => Promise<unknown>;
  saveStudyNote: (n: StudyNote) => Promise<unknown>;
  saveStudyFlashcard: (fc: StudyFlashcard) => Promise<unknown>;
  saveStudyQuiz: (q: StudyQuiz) => Promise<unknown>;
}

export interface StudyRestoreProgress {
  completedCount: number;
  totalCount: number;
  currentCollection: StudyRestoreCollection | null;
}

export interface StudyRestoreResult {
  ok: boolean;
  completedCount: number;
  totalCount: number;
  completedKeys: Set<string>;
  failedCollection?: StudyRestoreCollection;
  failedItemId?: string;
  errorMessage?: string;
}

export async function restoreStudyWorkspaceWithCheckpoint(params: {
  payload: StudyExportPayload;
  savers: StudyRestoreSavers;
  completedKeys?: Iterable<string>;
  onProgress?: (progress: StudyRestoreProgress) => void;
}): Promise<StudyRestoreResult> {
  const { payload, savers, onProgress } = params;
  const completedKeys = new Set<string>(params.completedKeys ?? []);

  const queue: Array<{
    key: string;
    collection: StudyRestoreCollection;
    itemId: string;
    run: () => Promise<unknown>;
  }> = [];

  const enqueue = <T extends { id: string }>(
    collection: StudyRestoreCollection,
    items: readonly T[],
    saver: (item: T) => Promise<unknown>
  ) => {
    for (const item of items) {
      queue.push({
        key: `${collection}:${item.id}`,
        collection,
        itemId: item.id,
        run: () => saver(item),
      });
    }
  };

  enqueue('subjects', payload.subjects, savers.saveStudySubject);
  enqueue('topics', payload.topics, savers.saveStudyTopic);
  enqueue('revisions', payload.revisions, savers.saveStudyRevision);
  enqueue('mistakes', payload.mistakes, savers.saveStudyMistake);
  enqueue('goals', payload.goals, savers.saveStudyGoal);
  enqueue('plans', payload.plans, savers.saveStudyPlan);
  enqueue('planTasks', payload.planTasks, savers.saveStudyPlanTask);
  enqueue('resources', payload.resources, savers.saveStudyResource);
  enqueue('exams', payload.exams, savers.saveStudyExam);
  enqueue('notes', payload.notes, savers.saveStudyNote);
  enqueue('flashcards', payload.flashcards, savers.saveStudyFlashcard);
  enqueue('quizzes', payload.quizzes, savers.saveStudyQuiz);

  const totalCount = queue.length;
  let completedCount = queue.filter((step) => completedKeys.has(step.key)).length;
  onProgress?.({ completedCount, totalCount, currentCollection: null });

  for (const step of queue) {
    if (completedKeys.has(step.key)) continue;
    onProgress?.({ completedCount, totalCount, currentCollection: step.collection });
    try {
      await step.run();
      completedKeys.add(step.key);
      completedCount += 1;
      onProgress?.({ completedCount, totalCount, currentCollection: step.collection });
    } catch (err) {
      return {
        ok: false,
        completedCount,
        totalCount,
        completedKeys,
        failedCollection: step.collection,
        failedItemId: step.itemId,
        errorMessage: err instanceof Error ? err.message : 'Failed to restore workspace item',
      };
    }
  }

  return {
    ok: true,
    completedCount,
    totalCount,
    completedKeys,
  };
}
