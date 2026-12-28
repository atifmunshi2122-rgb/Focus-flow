/**
 * Mistake Memory & Error Intelligence Engine
 *
 * Extends MistakeMemoryStore with:
 * - 15 Academic & Execution mistake categories
 * - Root-cause confidence distinction (confirmed vs probable vs unknown; never treats AI guess as verified)
 * - Repeated mistake pattern detection & trend tracking without merging unrelated concepts
 * - Correction strategy memory & 8-state resolution state machine
 * - Unified Memory Coordinator & Study OS concept-level integration
 * - Strictly advisory Mission Engine suggestions (zero duplicate tasks, zero XP/Coin/cursor side effects)
 * - Non-shaming Mistake Analytics & monotonic multi-device synchronization
 */

import type { StudyTopic } from '../../types/study.ts';
import type {
  CorrectionStrategyRecord,
  DetailedMistakeCategory,
  MistakeMemoryStore,
  MistakeRecord,
  MistakeResolutionState,
  MistakeSourceModule,
  RootCauseConfidence,
} from '../../types/mistakeMemory.ts';
import {
  recordEpisodicEvent,
  recordLearningRecallEvidence,
} from '../../features/unifiedMemory/engine/memoryCoordinator.ts';
import type { UnifiedMemoryStore } from '../../features/unifiedMemory/types/memoryIntelligence.types.ts';

/* ─── Types ────────────────────────────────────────────────────────────────── */

export interface DetailedMistakeEventInput {
  eventId: string;
  userId: string;
  sourceModule: MistakeSourceModule;
  sourceRecordId: string;
  occurrenceReference?: string;
  detailedCategory: DetailedMistakeCategory;
  subjectCode?: string;
  topicId?: string;
  topicName?: string;
  conceptName?: string;
  questionId?: string;
  title: string;
  observedIncorrectResult?: string;
  expectedCorrectResult?: string;
  context?: string;
  evidenceSummary?: string;
  rootCauseSummary?: string;
  rootCauseConfidence?: RootCauseConfidence;
  isAiGeneratedCause?: boolean;
  userConfirmedCause?: boolean;
  occurredAt?: string;
}

export interface MistakeMissionSuggestion {
  mistakeId: string;
  title: string;
  suggestionType:
    | 'targeted_revision'
    | 'additional_practice'
    | 'concept_review'
    | 'smaller_learning_task';
  topicId?: string;
  subjectCode?: string;
  conceptName?: string;
  recommendedCorrectionMethod?: string;
  reason: string;
  /** Strictly advisory invariants */
  canOverrideStudySequence: false;
  createsDuplicateTasks: false;
  canMutateRotationCursor: false;
  canMarkTaskComplete: false;
  canAwardXpOrCoins: false;
  penalizesUserRank: false;
}

export interface MistakeAnalyticsSummary {
  totalRecords: number;
  mostFrequent: MistakeRecord[];
  unresolved: MistakeRecord[];
  resolved: MistakeRecord[];
  recentlyReopened: MistakeRecord[];
  trendsBySubject: Array<{
    subjectKey: string;
    totalMistakes: number;
    unresolvedCount: number;
    resolvedCount: number;
  }>;
  successfulStrategies: Array<{
    mistakeId: string;
    title: string;
    methodText: string;
    workedCount: number;
  }>;
  improvementRatePct: number;
}

/* ─── Category & Verification Policies ─────────────────────────────────────── */

const MULTI_VERIFICATION_CATEGORIES = new Set<DetailedMistakeCategory>([
  'conceptual_misunderstanding',
  'knowledge_gap',
  'formula_misunderstanding',
  'incorrect_method_application',
  'repeated_exam_mistake',
]);

export function getRequiredVerificationsForCategory(
  category: DetailedMistakeCategory
): number {
  return MULTI_VERIFICATION_CATEGORIES.has(category) ? 2 : 1;
}

export function shouldClassifySkipAsMistake(input: {
  skipCountForTaskOrPattern: number;
  explicitlyFlaggedByUser?: boolean;
}): boolean {
  // Never automatically classify a single skipped task as a mistake
  if (input.explicitlyFlaggedByUser) return true;
  return input.skipCountForTaskOrPattern >= 3;
}

export function buildDetailedMistakeCompositeKey(input: {
  sourceModule: MistakeSourceModule;
  detailedCategory: DetailedMistakeCategory;
  subjectCode?: string;
  topicId?: string;
  conceptName?: string;
  errorSignature?: string;
}): string {
  const clean = (v?: string) =>
    (v || 'general')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .slice(0, 40) || 'general';

  // Include topicId + conceptName + category so similar but unrelated errors never merge
  return [
    input.sourceModule,
    input.detailedCategory,
    clean(input.subjectCode),
    clean(input.topicId),
    clean(input.conceptName),
    clean(input.errorSignature),
  ].join(':');
}

/* ─── Capture, Pattern Detection & Reopening ───────────────────────────────── */

export function recordDetailedMistakeEvent(
  store: MistakeMemoryStore,
  input: DetailedMistakeEventInput,
  repeatedThreshold = 2
): {
  store: MistakeMemoryStore;
  record: MistakeRecord;
  duplicatePrevented: boolean;
  reopened: boolean;
  isRepeatedPattern: boolean;
} {
  const nowIso = input.occurredAt || new Date().toISOString();

  if (store.processedEventIds.includes(input.eventId)) {
    const existingByEvent = store.records.find((r) =>
      r.eventIds.includes(input.eventId)
    );
    if (existingByEvent) {
      return {
        store,
        record: existingByEvent,
        duplicatePrevented: true,
        reopened: false,
        isRepeatedPattern: existingByEvent.occurrenceCount >= repeatedThreshold,
      };
    }
  }

  const compositeKey = buildDetailedMistakeCompositeKey({
    sourceModule: input.sourceModule,
    detailedCategory: input.detailedCategory,
    subjectCode: input.subjectCode,
    topicId: input.topicId,
    conceptName: input.conceptName,
    errorSignature: input.questionId || input.title,
  });

  // Never treat AI-generated cause as confirmed without user confirmation or verified evidence
  const effectiveConfidence: RootCauseConfidence =
    input.isAiGeneratedCause && !input.userConfirmedCause
      ? input.rootCauseConfidence === 'confirmed_root_cause'
        ? 'probable_cause'
        : input.rootCauseConfidence ?? 'probable_cause'
      : input.userConfirmedCause
        ? 'confirmed_root_cause'
        : input.rootCauseConfidence ?? 'unknown_cause';

  const requiredVerifications = getRequiredVerificationsForCategory(
    input.detailedCategory
  );

  const existing = store.records.find((r) => r.compositeKey === compositeKey);
  if (existing) {
    const wasResolved = existing.resolutionState === 'resolved';
    const nextCount = existing.occurrenceCount + 1;
    const nextState: MistakeResolutionState = wasResolved
      ? 'reopened'
      : nextCount >= repeatedThreshold
        ? 'correction_pending'
        : existing.resolutionState ?? 'detected';

    const combinedEventIds = [...existing.eventIds, input.eventId];
    const overflowEventIds = Math.max(0, combinedEventIds.length - 100);
    const updated: MistakeRecord = {
      ...existing,
      sourceRecordIds: Array.from(
        new Set([...existing.sourceRecordIds, input.sourceRecordId])
      ).slice(-100),
      eventIds: combinedEventIds.slice(-100),
      archivedEventIdsCount: (existing.archivedEventIdsCount ?? 0) + overflowEventIds,
      userAnswer: input.observedIncorrectResult ?? existing.userAnswer,
      correctAnswer: input.expectedCorrectResult ?? existing.correctAnswer,
      explanation: input.evidenceSummary ?? existing.explanation,
      rootCauseSummary: input.rootCauseSummary ?? existing.rootCauseSummary,
      rootCauseConfidence:
        existing.rootCauseConfidence === 'confirmed_root_cause'
          ? 'confirmed_root_cause'
          : effectiveConfidence,
      occurrenceCount: nextCount,
      lastOccurredAt: nowIso,
      resolutionState: nextState,
      status: nextState === 'reopened' ? 'repeated' : 'repeated',
      reopenCount: (existing.reopenCount ?? 0) + (wasResolved ? 1 : 0),
      verificationSuccessCount: wasResolved
        ? 0
        : existing.verificationSuccessCount ?? 0,
      trend: 'increasing',
      updatedAt: nowIso,
    };

    return {
      store: {
        ...store,
        records: store.records.map((r) => (r.id === updated.id ? updated : r)),
        processedEventIds: [...store.processedEventIds, input.eventId].slice(-1000),
      },
      record: updated,
      duplicatePrevented: false,
      reopened: wasResolved,
      isRepeatedPattern: nextCount >= repeatedThreshold,
    };
  }

  const created: MistakeRecord = {
    id: `mst_${nowIso.slice(0, 10)}_${Math.random().toString(36).slice(2, 8)}`,
    userId: input.userId,
    compositeKey,
    title: input.title.trim(),
    sourceModule: input.sourceModule,
    sourceRecordIds: [input.sourceRecordId],
    eventIds: [input.eventId],
    classification: 'learning_mistake',
    evidenceLevel: input.userConfirmedCause
      ? 'user_confirmed'
      : 'verified_source_event',
    topicId: input.topicId,
    topicName: input.topicName,
    questionId: input.questionId,
    userAnswer: input.observedIncorrectResult,
    correctAnswer: input.expectedCorrectResult,
    explanation: input.evidenceSummary,
    reason: input.context || 'Reason not recorded',
    lesson: '',
    tags: [input.detailedCategory, ...(input.subjectCode ? [input.subjectCode] : [])],
    occurrenceCount: 1,
    firstOccurredAt: nowIso,
    lastOccurredAt: nowIso,
    status: 'new',
    reviewIntervalDays: 1,
    nextReviewAt: nowIso.slice(0, 10),
    reviewHistory: [],
    createdAt: nowIso,
    updatedAt: nowIso,
    detailedCategory: input.detailedCategory,
    subjectCode: input.subjectCode,
    conceptName: input.conceptName,
    occurrenceReference: input.occurrenceReference,
    rootCauseConfidence: effectiveConfidence,
    rootCauseSummary: input.rootCauseSummary,
    resolutionState: 'detected',
    verificationSuccessCount: 0,
    requiredVerifications,
    reopenCount: 0,
    trend: 'stable',
    schemaVersion: 1,
  };

  const combinedRecords = [created, ...store.records];
  const overflowRecords = Math.max(0, combinedRecords.length - 500);
  return {
    store: {
      ...store,
      records: combinedRecords.slice(0, 500),
      archivedRecordsCount: (store.archivedRecordsCount ?? 0) + overflowRecords,
      processedEventIds: [...store.processedEventIds, input.eventId].slice(-1000),
    },
    record: created,
    duplicatePrevented: false,
    reopened: false,
    isRepeatedPattern: false,
  };
}

/* ─── Correction Strategy & 8-State Resolution Verification ────────────────── */

export function setMistakeCorrectionStrategy(
  store: MistakeMemoryStore,
  mistakeId: string,
  input: {
    methodText: string;
    linkedMaterialRefs?: string[];
    practiceSuggestion?: string;
    nowIso?: string;
  }
): MistakeMemoryStore {
  const nowIso = input.nowIso ?? new Date().toISOString();
  return {
    ...store,
    records: store.records.map((r) => {
      if (r.id !== mistakeId) return r;
      const strategy: CorrectionStrategyRecord = {
        id: r.correctionStrategy?.id ?? `strat_${r.id}`,
        methodText: input.methodText.trim(),
        linkedMaterialRefs: input.linkedMaterialRefs,
        practiceSuggestion: input.practiceSuggestion,
        workedCount: r.correctionStrategy?.workedCount ?? 0,
        failedCount: r.correctionStrategy?.failedCount ?? 0,
        lastUsedAt: nowIso,
      };
      return {
        ...r,
        lesson: input.methodText.trim(),
        correctionStrategy: strategy,
        resolutionState: 'practicing',
        updatedAt: nowIso,
      };
    }),
  };
}

export function verifyMistakeCorrectionAttempt(
  store: MistakeMemoryStore,
  mistakeId: string,
  input: {
    /** Reading an explanation alone NEVER resolves a mistake */
    readingExplanationOnly?: boolean;
    independentAttemptCorrect: boolean;
    nowIso?: string;
  }
): {
  store: MistakeMemoryStore;
  resolved: boolean;
  newState: MistakeResolutionState | null;
} {
  const nowIso = input.nowIso ?? new Date().toISOString();
  let resolved = false;
  let newState: MistakeResolutionState | null = null;

  const nextRecords = store.records.map((r) => {
    if (r.id !== mistakeId) return r;
    if (input.readingExplanationOnly) {
      newState = r.resolutionState ?? 'correction_pending';
      return r;
    }

    const req =
      r.requiredVerifications ??
      (r.detailedCategory
        ? getRequiredVerificationsForCategory(r.detailedCategory)
        : 1);

    if (input.independentAttemptCorrect) {
      const nextSuccess = (r.verificationSuccessCount ?? 0) + 1;
      resolved = nextSuccess >= req;
      newState = resolved ? 'resolved' : 'verification_pending';
      const nextStrategy = r.correctionStrategy
        ? {
            ...r.correctionStrategy,
            workedCount: r.correctionStrategy.workedCount + 1,
            lastUsedAt: nowIso,
          }
        : undefined;

      return {
        ...r,
        verificationSuccessCount: nextSuccess,
        resolutionState: newState,
        status: resolved ? ('learned' as const) : ('reviewing' as const),
        trend: 'decreasing' as const,
        correctionStrategy: nextStrategy,
        updatedAt: nowIso,
      };
    }

    newState = 'practicing';
    const nextStrategy = r.correctionStrategy
      ? {
          ...r.correctionStrategy,
          failedCount: r.correctionStrategy.failedCount + 1,
          lastUsedAt: nowIso,
        }
      : undefined;

    return {
      ...r,
      verificationSuccessCount: 0,
      resolutionState: newState,
      status: 'repeated' as const,
      trend: 'increasing' as const,
      correctionStrategy: nextStrategy,
      updatedAt: nowIso,
    };
  });

  return {
    store: { ...store, records: nextRecords },
    resolved,
    newState,
  };
}

export function reclassifyMistakeCategory(
  store: MistakeMemoryStore,
  mistakeId: string,
  detailedCategory: DetailedMistakeCategory,
  rootCauseSummary?: string
): MistakeMemoryStore {
  const nowIso = new Date().toISOString();
  return {
    ...store,
    records: store.records.map((r) =>
      r.id === mistakeId
        ? {
            ...r,
            detailedCategory,
            requiredVerifications: getRequiredVerificationsForCategory(detailedCategory),
            rootCauseSummary: rootCauseSummary ?? r.rootCauseSummary,
            rootCauseConfidence: 'confirmed_root_cause',
            updatedAt: nowIso,
          }
        : r
    ),
  };
}

/* ─── Unified Memory & Mission Engine Integration ──────────────────────────── */

export function syncMistakeToUnifiedMemory(
  mistake: MistakeRecord,
  unifiedStore: UnifiedMemoryStore,
  actorUid: string,
  options?: { canonicalEventId?: string }
): UnifiedMemoryStore {
  const canonicalEventId =
    options?.canonicalEventId?.trim() ||
    mistake.eventIds[mistake.eventIds.length - 1] ||
    `${mistake.id}_occ_${mistake.occurrenceCount}`;

  // Compact reference event — never duplicates full mistake answer/explanation payload
  const epRes = recordEpisodicEvent(unifiedStore, actorUid, {
    eventId: `ep_mst_${canonicalEventId}`,
    idempotencyKey: `idem_mst_${mistake.compositeKey}_${canonicalEventId}`,
    sourceOs: 'study',
    sourceRecordId: mistake.id,
    occurrenceId: mistake.occurrenceReference || canonicalEventId,
    eventType: 'learning_mistake_recorded',
    occurredAtIso: mistake.lastOccurredAt,
    sourceVersion: mistake.occurrenceCount,
    metadata: {
      mistakeId: mistake.id,
      compositeKey: mistake.compositeKey,
      sourceModule: mistake.sourceModule,
      category: mistake.detailedCategory || mistake.classification,
      occurrenceCount: mistake.occurrenceCount,
      ...(mistake.topicId ? { topicId: mistake.topicId } : {}),
    },
  });
  let next = epRes.store;

  // Strictly idempotent: only record learning recall evidence when this event is NOT a duplicate
  if (!epRes.duplicate && mistake.topicId) {
    next = recordLearningRecallEvidence(next, actorUid, {
      topicId: mistake.topicId,
      subjectCode: mistake.subjectCode || 'GENERAL',
      conceptName: mistake.conceptName || mistake.title,
      evidenceKind: 'quiz_recall',
      recalledCorrectly: mistake.resolutionState === 'resolved',
      now: new Date(mistake.lastOccurredAt),
    }).store;
  }

  return next;
}

export function buildMistakeMissionSuggestions(input: {
  store: MistakeMemoryStore;
  studyTopics?: readonly StudyTopic[];
}): MistakeMissionSuggestion[] {
  const activeMistakes = input.store.records
    .filter(
      (r) =>
        r.resolutionState !== 'resolved' &&
        r.resolutionState !== 'archived' &&
        r.status !== 'archived'
    )
    .sort((a, b) => b.occurrenceCount - a.occurrenceCount)
    .slice(0, 6);

  return activeMistakes.map((m) => {
    // Match successful strategy from any resolved mistake on the same subject/category
    const successfulPrior = input.store.records.find(
      (other) =>
        other.id !== m.id &&
        other.resolutionState === 'resolved' &&
        other.detailedCategory === m.detailedCategory &&
        (other.correctionStrategy?.workedCount ?? 0) > 0
    );

    const suggestionType: MistakeMissionSuggestion['suggestionType'] =
      m.detailedCategory === 'conceptual_misunderstanding'
        ? 'concept_review'
        : m.detailedCategory === 'incomplete_revision'
          ? 'targeted_revision'
          : m.occurrenceCount >= 2
            ? 'additional_practice'
            : 'smaller_learning_task';

    return {
      mistakeId: m.id,
      title: `Practice & Review: ${m.title}`,
      suggestionType,
      topicId: m.topicId,
      subjectCode: m.subjectCode,
      conceptName: m.conceptName,
      recommendedCorrectionMethod:
        m.correctionStrategy?.methodText ??
        successfulPrior?.correctionStrategy?.methodText,
      reason:
        m.resolutionState === 'reopened'
          ? `Reopened pattern (${m.occurrenceCount}x) — targeted review recommended.`
          : `Unresolved ${m.detailedCategory?.replace(/_/g, ' ') || 'mistake'} (${m.occurrenceCount}x).`,
      canOverrideStudySequence: false,
      createsDuplicateTasks: false,
      canMutateRotationCursor: false,
      canMarkTaskComplete: false,
      canAwardXpOrCoins: false,
      penalizesUserRank: false,
    };
  });
}

/* ─── Non-Shaming Analytics & Multi-Device Sync ────────────────────────────── */

export function computeMistakeAnalytics(
  store: MistakeMemoryStore
): MistakeAnalyticsSummary {
  const active = store.records.filter((r) => r.resolutionState !== 'archived');
  const unresolved = active.filter((r) => r.resolutionState !== 'resolved');
  const resolved = active.filter((r) => r.resolutionState === 'resolved');
  const recentlyReopened = active.filter((r) => r.resolutionState === 'reopened');
  const mostFrequent = [...active]
    .sort((a, b) => b.occurrenceCount - a.occurrenceCount)
    .slice(0, 5);

  const bySubject = new Map<
    string,
    { subjectKey: string; totalMistakes: number; unresolvedCount: number; resolvedCount: number }
  >();
  for (const r of active) {
    const key = r.subjectCode || r.topicName || 'General';
    const cur = bySubject.get(key) ?? {
      subjectKey: key,
      totalMistakes: 0,
      unresolvedCount: 0,
      resolvedCount: 0,
    };
    cur.totalMistakes += 1;
    if (r.resolutionState === 'resolved') cur.resolvedCount += 1;
    else cur.unresolvedCount += 1;
    bySubject.set(key, cur);
  }

  const successfulStrategies = active
    .filter((r) => (r.correctionStrategy?.workedCount ?? 0) > 0)
    .map((r) => ({
      mistakeId: r.id,
      title: r.title,
      methodText: r.correctionStrategy!.methodText,
      workedCount: r.correctionStrategy!.workedCount,
    }))
    .sort((a, b) => b.workedCount - a.workedCount);

  const improvementRatePct =
    active.length > 0 ? Math.round((resolved.length / active.length) * 100) : 0;

  return {
    totalRecords: active.length,
    mostFrequent,
    unresolved,
    resolved,
    recentlyReopened,
    trendsBySubject: Array.from(bySubject.values()),
    successfulStrategies,
    improvementRatePct,
  };
}

export function mergeMistakeMemoryStores(
  local: MistakeMemoryStore,
  incoming: MistakeMemoryStore
): MistakeMemoryStore {
  const byKey = new Map<string, MistakeRecord>();
  for (const r of local.records) byKey.set(r.compositeKey, r);
  for (const inc of incoming.records) {
    const cur = byKey.get(inc.compositeKey);
    if (!cur) {
      byKey.set(inc.compositeKey, inc);
      continue;
    }
    const useIncoming =
      (Date.parse(inc.updatedAt) || 0) >= (Date.parse(cur.updatedAt) || 0);
    const primary = useIncoming ? inc : cur;
    const secondary = useIncoming ? cur : inc;
    byKey.set(inc.compositeKey, {
      ...primary,
      eventIds: Array.from(new Set([...cur.eventIds, ...inc.eventIds])),
      sourceRecordIds: Array.from(
        new Set([...cur.sourceRecordIds, ...inc.sourceRecordIds])
      ),
      occurrenceCount: Math.max(cur.occurrenceCount, inc.occurrenceCount),
      reopenCount: Math.max(cur.reopenCount ?? 0, inc.reopenCount ?? 0),
      correctionStrategy:
        primary.correctionStrategy ?? secondary.correctionStrategy,
    });
  }

  return {
    ...local,
    records: Array.from(byKey.values()),
    processedEventIds: Array.from(
      new Set([...local.processedEventIds, ...incoming.processedEventIds])
    ),
    shownPopupKeys: Array.from(
      new Set([...local.shownPopupKeys, ...incoming.shownPopupKeys])
    ),
  };
}
