/**
 * Study Quiz -> Mistake Memory -> Unified Memory -> Personal Memory Pipeline Bridge
 *
 * Canonical Ownership Contract:
 * - Mistake Memory Store is authoritative for detailed mistake records (answers, explanations, reviews).
 * - Unified Memory Store receives a compact idempotent reference & concept-level learning recall evidence.
 * - Personal Memory Store (when automaticMistakeCapture is enabled) stores a compact reference summary
 *   linking to the canonical Mistake Memory record rather than unnecessarily duplicating verbose full content.
 *
 * Guarantees:
 * - Captures ONLY answered, incorrect quiz questions (never blank/unanswered or correct questions).
 * - Uses deterministic idempotent event IDs so retrying the same attemptId never duplicates records.
 * - Awaits persistence across all target stores and reports per-store failures so failed cross-store
 *   operations can be recovered idempotently on retry.
 * - Zero duplicate Study OS tasks or XP/Coin mutations.
 */

import type { StudyQuiz } from '../../types/study.ts';
import type { NormalizedMistakeEvent } from '../../types/mistakeMemory.ts';
import { captureMistakeEvent } from './mistakeMemoryEngine.ts';
import { syncMistakeToUnifiedMemory } from './mistakeIntelligenceEngine.ts';
import {
  autoCaptureMemoryEvent,
  hydratePersonalMemoryStore,
  savePersonalMemoryStoreAsync,
} from '../../features/personal-memory/engine/personalMemoryEngine.ts';
import {
  hydrateMistakeMemoryStoreAsync,
  hydrateUnifiedMemoryStoreAsync,
  saveMistakeMemoryStoreAsync,
  saveUnifiedMemoryStoreAsync,
} from '../../features/unifiedMemory/engine/memoryPersistenceCoordinator.ts';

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
  unifiedMemorySynced: number;
  personalMemoryCaptured: number;
  skippedBlank: number;
  skippedCorrect: number;
  skippedDuplicate: number;
  mistakeSaveError?: string;
  unifiedMemorySaveError?: string;
  personalMemorySaveError?: string;
  recoverableFailures: Array<'mistake' | 'unified' | 'personal'>;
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
    unifiedMemorySynced: 0,
    personalMemoryCaptured: 0,
    skippedBlank: 0,
    skippedCorrect: 0,
    skippedDuplicate: 0,
    recoverableFailures: [],
  };

  if (!safeAttemptId || questions.length === 0) {
    return result;
  }

  const [mistakeHydrated, unifiedHydrated, pmStoreInitial] = await Promise.all([
    hydrateMistakeMemoryStoreAsync(uid),
    hydrateUnifiedMemoryStoreAsync(uid),
    hydratePersonalMemoryStore(uid),
  ]);

  let mistakeStore = mistakeHydrated.store;
  const canCaptureMistake = Boolean(mistakeStore.settings.captureStudyQuiz);

  let unifiedStore = unifiedHydrated.store;
  let pmStore = pmStoreInitial;
  const canCapturePersonalMemory =
    Boolean(pmStore.settings.automaticMemoryEnabled) &&
    Boolean(pmStore.settings.automaticMistakeCapture);

  let mistakeDirty = false;
  let unifiedDirty = false;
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

    let canonicalMistakeRecord = null;
    if (canCaptureMistake) {
      const cap = captureMistakeEvent(mistakeStore, event, todayStr);
      if (cap.action === 'created') {
        mistakeStore = cap.store;
        mistakeDirty = true;
        canonicalMistakeRecord = cap.record;
        result.mistakeCreated += 1;
      } else if (cap.action === 'repeated') {
        mistakeStore = cap.store;
        mistakeDirty = true;
        canonicalMistakeRecord = cap.record;
        result.mistakeRepeated += 1;
      } else if (cap.action === 'ignored_duplicate') {
        result.skippedDuplicate += 1;
        // Locate existing canonical mistake record so an earlier failed Unified/Personal sync can recover idempotently
        canonicalMistakeRecord =
          mistakeStore.records.find((r) => r.eventIds.includes(eventId)) ?? null;
      }
    }

    // Sync compact reference + learning recall evidence into Unified Memory (idempotent by canonicalEventId)
    if (canonicalMistakeRecord) {
      const prevVersion = unifiedStore.version;
      unifiedStore = syncMistakeToUnifiedMemory(canonicalMistakeRecord, unifiedStore, uid, {
        canonicalEventId: eventId,
      });
      if (unifiedStore.version !== prevVersion) {
        unifiedDirty = true;
        result.unifiedMemorySynced += 1;
      }
    }

    // Store compact reference in Personal Memory without duplicating verbose full explanations
    if (canCapturePersonalMemory) {
      const compactLines = [
        `Quiz: ${input.quiz.title}`,
        `Answer: ${userAnswerText} (Correct: ${correctAnswerText})`,
        ...(canonicalMistakeRecord ? [`Mistake Ref: ${canonicalMistakeRecord.id}`] : []),
      ];
      const pmRes = autoCaptureMemoryEvent(
        pmStore,
        uid,
        {
          category: 'Study Mistakes',
          title: event.title,
          content: compactLines.join('\n'),
          topicId: event.topicId,
          tags: [
            'study_quiz',
            ...(canonicalMistakeRecord ? [`mistake_ref:${canonicalMistakeRecord.id}`] : []),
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
    const saveRes = await saveMistakeMemoryStoreAsync(uid, mistakeStore);
    if (!saveRes.ok) {
      result.mistakeSaveError = saveRes.error;
      result.recoverableFailures.push('mistake');
    }
  }

  if (unifiedDirty) {
    const saveRes = await saveUnifiedMemoryStoreAsync(uid, unifiedStore);
    if (!saveRes.ok) {
      result.unifiedMemorySaveError = saveRes.error;
      result.recoverableFailures.push('unified');
    }
  }

  if (pmDirty) {
    const saveRes = await savePersonalMemoryStoreAsync(uid, pmStore);
    if (!saveRes.ok) {
      result.personalMemorySaveError = saveRes.error;
      result.recoverableFailures.push('personal');
    }
  }

  return result;
}
