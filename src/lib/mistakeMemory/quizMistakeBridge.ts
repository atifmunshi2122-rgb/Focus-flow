/**
 * Study Quiz -> Mistake Memory -> Personal Memory Pipeline Bridge
 *
 * Captures ONLY answered, incorrect quiz questions (never treats blank/unanswered
 * questions as mistakes). Uses deterministic idempotent event IDs so retrying
 * the same quiz submission never creates duplicate Mistake Memory or Personal
 * Memory records.
 */

import type { StudyQuiz } from '../../types/study.ts';
import type { NormalizedMistakeEvent } from '../../types/mistakeMemory.ts';
import {
  captureMistakeEvent,
  loadMistakeMemoryStore,
  saveMistakeMemoryStore,
} from './mistakeMemoryEngine.ts';
import {
  autoCaptureMemoryEvent,
  hydratePersonalMemoryStore,
  savePersonalMemoryStoreAsync,
} from '../../features/personal-memory/engine/personalMemoryEngine.ts';

export interface CaptureQuizMistakesInput {
  uid: string | null | undefined;
  quiz: StudyQuiz;
  attemptId: string;
  selectedAnswers: Record<number, number>;
  occurredAt?: string;
  todayStr?: string;
}

export interface CaptureQuizMistakesResult {
  mistakeCreated: number;
  mistakeRepeated: number;
  personalMemoryCaptured: number;
  skippedBlank: number;
  skippedCorrect: number;
  skippedDuplicate: number;
  personalMemorySaveError?: string;
}

export async function captureStudyQuizMistakesToMemories(
  input: CaptureQuizMistakesInput
): Promise<CaptureQuizMistakesResult> {
  const uid = input.uid?.trim() || 'usr_guest';
  const occurredAt = input.occurredAt || new Date().toISOString();
  const todayStr = input.todayStr || occurredAt.slice(0, 10);
  const questions = Array.isArray(input.quiz.questions) ? input.quiz.questions : [];
  const safeAttemptId = input.attemptId.trim();

  const result: CaptureQuizMistakesResult = {
    mistakeCreated: 0,
    mistakeRepeated: 0,
    personalMemoryCaptured: 0,
    skippedBlank: 0,
    skippedCorrect: 0,
    skippedDuplicate: 0,
  };

  if (!safeAttemptId || questions.length === 0) {
    return result;
  }

  let mistakeStore = loadMistakeMemoryStore(uid);
  const canCaptureMistake = Boolean(mistakeStore.settings.captureStudyQuiz);

  let pmStore = await hydratePersonalMemoryStore(uid);
  const canCapturePersonalMemory =
    Boolean(pmStore.settings.automaticMemoryEnabled) &&
    Boolean(pmStore.settings.automaticMistakeCapture);

  let mistakeDirty = false;
  let pmDirty = false;

  for (let idx = 0; idx < questions.length; idx++) {
    const q = questions[idx];
    const selectedIdx = input.selectedAnswers[idx];

    // Never treat unanswered/blank questions as mistakes
    if (selectedIdx === undefined || selectedIdx === null || !Number.isInteger(selectedIdx)) {
      result.skippedBlank += 1;
      continue;
    }

    if (selectedIdx === q.correctOptionIndex) {
      result.skippedCorrect += 1;
      continue;
    }

    const questionId = q.id?.trim() || `${input.quiz.id}_q_${idx}`;
    const eventId = `quiz_mistake_${safeAttemptId}_${questionId}`;
    const userAnswerText = q.options?.[selectedIdx] ?? String(selectedIdx);
    const correctAnswerText = q.options?.[q.correctOptionIndex] ?? String(q.correctOptionIndex);

    const event: NormalizedMistakeEvent = {
      eventId,
      userId: uid,
      sourceModule: 'study_quiz',
      sourceRecordId: input.quiz.id,
      questionId,
      topicId: input.quiz.topicId || undefined,
      title: q.prompt?.trim() || `${input.quiz.title} — Q${idx + 1}`,
      userAnswer: userAnswerText,
      correctAnswer: correctAnswerText,
      explanation: q.explanation || undefined,
      classification: 'learning_mistake',
      evidenceLevel: 'verified_source_event',
      occurredAt,
    };

    if (canCaptureMistake) {
      const cap = captureMistakeEvent(mistakeStore, event, todayStr);
      if (cap.action === 'created') {
        mistakeStore = cap.store;
        mistakeDirty = true;
        result.mistakeCreated += 1;
      } else if (cap.action === 'repeated') {
        mistakeStore = cap.store;
        mistakeDirty = true;
        result.mistakeRepeated += 1;
      } else if (cap.action === 'ignored_duplicate') {
        result.skippedDuplicate += 1;
      }
    }

    if (canCapturePersonalMemory) {
      const contentLines = [
        `Quiz: ${input.quiz.title}`,
        `Your answer: ${userAnswerText}`,
        `Correct answer: ${correctAnswerText}`,
        ...(q.explanation ? [`Explanation: ${q.explanation}`] : []),
      ];
      const pmRes = autoCaptureMemoryEvent(
        pmStore,
        uid,
        {
          category: 'Study Mistakes',
          title: event.title,
          content: contentLines.join('\n'),
          topicId: event.topicId,
          tags: [
            'study_quiz',
            ...(input.quiz.subjectId ? [input.quiz.subjectId] : []),
          ],
          importance: 'high',
          sourceEventId: eventId,
          dedupeKey: `mistake:study_quiz:${questionId}`,
          observationKind: 'observed',
        },
        todayStr
      );
      if (pmRes.captured) {
        pmStore = pmRes.store;
        pmDirty = true;
        result.personalMemoryCaptured += 1;
      } else if (pmRes.reason === 'duplicate_source_event') {
        result.skippedDuplicate += 1;
      }
    }
  }

  if (mistakeDirty) {
    saveMistakeMemoryStore(uid, mistakeStore);
  }

  if (pmDirty) {
    const saveRes = await savePersonalMemoryStoreAsync(uid, pmStore);
    if (!saveRes.ok) {
      result.personalMemorySaveError = saveRes.error;
    }
  }

  return result;
}
