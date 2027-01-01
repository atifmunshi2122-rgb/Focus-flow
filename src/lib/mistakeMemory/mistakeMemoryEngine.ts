/**
 * Mistake Memory OS — Deterministic Engine (Zero AI)
 * - Evidence-based event capture (blocks system_error from becoming personal learning mistakes)
 * - Composite-key repeated mistake matching (never merges unrelated topics by fuzzy text)
 * - Structured automatic note generation ('Reason not recorded' when unknown)
 * - Contextual popup matcher & deduplicator + critical-state suppression
 * - Deterministic spaced review scheduling (1 -> 3 -> 7 -> 14 -> 30 days)
 */

import type {
  MistakeMemoryStore,
  MistakeRecord,
  MistakeSourceModule,
  NormalizedMistakeEvent,
  ReviewOutcome,
} from '../../types/mistakeMemory.ts';

const MISTAKE_STORAGE_PREFIX = 'ff_mistake_memory_v1_';
const REVIEW_LADDER_DAYS = [1, 3, 7, 14, 30];
export const MAX_MISTAKE_EVENT_IDS = 100;
export const MAX_MISTAKE_SOURCE_RECORD_IDS = 100;
export const MAX_MISTAKE_REVIEW_HISTORY = 50;
export const MAX_MISTAKE_PROCESSED_EVENT_IDS = 1000;
export const MAX_MISTAKE_RECORDS = 500;

export function defaultMistakeMemoryStore(): MistakeMemoryStore {
  return {
    records: [],
    processedEventIds: [],
    shownPopupKeys: [],
    settings: {
      captureStudyQuiz: true,
      captureExamSimulator: true,
      captureCodingAttempts: true,
      captureMissedCommitments: true,
      captureFinanceInput: false,
      contextualPopupsEnabled: true,
      popupFrequency: 'once_per_session',
      hiddenPreviewInNotifications: false,
      quietStartHour: 23,
      quietEndHour: 7,
    },
    schemaVersion: 1,
  };
}

function getMistakeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // ignore
  }
  try {
    if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
  } catch {
    // ignore
  }
  return null;
}

export function loadMistakeMemoryStore(uid?: string | null): MistakeMemoryStore {
  const storage = getMistakeStorage();
  if (!storage) return defaultMistakeMemoryStore();
  try {
    const raw = storage.getItem(`${MISTAKE_STORAGE_PREFIX}${uid || 'usr_guest'}`);
    if (!raw) return defaultMistakeMemoryStore();
    const parsed = JSON.parse(raw) as Partial<MistakeMemoryStore>;
    const defaults = defaultMistakeMemoryStore();
    return {
      records: Array.isArray(parsed.records) ? parsed.records : [],
      processedEventIds: Array.isArray(parsed.processedEventIds) ? parsed.processedEventIds : [],
      shownPopupKeys: Array.isArray(parsed.shownPopupKeys) ? parsed.shownPopupKeys : [],
      settings: { ...defaults.settings, ...(parsed.settings || {}) },
      schemaVersion: parsed.schemaVersion === 2 ? 2 : 1,
      ...(typeof parsed.userId === 'string' ? { userId: parsed.userId } : {}),
      ...(typeof parsed.updatedAt === 'string' ? { updatedAt: parsed.updatedAt } : {}),
      ...(typeof parsed.version === 'number' ? { version: parsed.version } : {}),
    };
  } catch {
    return defaultMistakeMemoryStore();
  }
}

export function saveMistakeMemoryStore(
  uid: string | null | undefined,
  store: MistakeMemoryStore
): void {
  const storage = getMistakeStorage();
  if (!storage) return;
  try {
    storage.setItem(
      `${MISTAKE_STORAGE_PREFIX}${uid || 'usr_guest'}`,
      JSON.stringify(store)
    );
  } catch {
    // ignore storage quota errors
  }
}

/** Strict deterministic composite key — only matches identical module + question/topic ID. */
export function buildCompositeKey(event: NormalizedMistakeEvent): string {
  const anchor = event.questionId
    ? `q:${event.questionId}`
    : event.topicId
    ? `t:${event.topicId}`
    : `rec:${event.sourceRecordId}`;
  return `${event.sourceModule}|${event.classification}|${anchor}`;
}

export function validateMistakeEvent(event: unknown): event is NormalizedMistakeEvent {
  if (!event || typeof event !== 'object') return false;
  const e = event as Record<string, unknown>;
  return (
    typeof e.eventId === 'string' &&
    e.eventId.trim().length > 0 &&
    typeof e.userId === 'string' &&
    e.userId.trim().length > 0 &&
    typeof e.sourceModule === 'string' &&
    typeof e.sourceRecordId === 'string' &&
    typeof e.title === 'string' &&
    e.title.trim().length > 0 &&
    typeof e.occurredAt === 'string'
  );
}

function addDaysToYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Pure deterministic event capture & repeated mistake detector.
 * - Rejects invalid events.
 * - Never records `system_error` as a personal learning mistake.
 * - Deduplicates strictly by `eventId`.
 * - Increments `occurrenceCount` when exact compositeKey matches.
 */
export function captureMistakeEvent(
  store: MistakeMemoryStore,
  event: NormalizedMistakeEvent,
  todayStr: string = (event?.occurredAt || new Date().toISOString()).slice(0, 10)
): {
  store: MistakeMemoryStore;
  action: 'ignored_invalid' | 'ignored_system_error' | 'ignored_duplicate' | 'created' | 'repeated';
  record: MistakeRecord | null;
} {
  if (!validateMistakeEvent(event)) {
    return { store, action: 'ignored_invalid', record: null };
  }
  if (event.classification === 'system_error') {
    return { store, action: 'ignored_system_error', record: null };
  }
  if (store.processedEventIds.includes(event.eventId)) {
    return { store, action: 'ignored_duplicate', record: null };
  }

  const compositeKey = buildCompositeKey(event);
  const existingIdx = store.records.findIndex(
    (r) => r.userId === event.userId && r.compositeKey === compositeKey && r.status !== 'archived'
  );
  const nowIso = new Date().toISOString();

  if (existingIdx >= 0) {
    const prev = store.records[existingIdx];
    const combinedEventIds = [...prev.eventIds, event.eventId];
    const overflowEvents = Math.max(0, combinedEventIds.length - MAX_MISTAKE_EVENT_IDS);
    const boundedEventIds = combinedEventIds.slice(-MAX_MISTAKE_EVENT_IDS);
    const boundedSourceIds = Array.from(new Set([...prev.sourceRecordIds, event.sourceRecordId])).slice(-MAX_MISTAKE_SOURCE_RECORD_IDS);
    const updated: MistakeRecord = {
      ...prev,
      occurrenceCount: prev.occurrenceCount + 1,
      lastOccurredAt: event.occurredAt,
      eventIds: boundedEventIds,
      archivedEventIdsCount: (prev.archivedEventIdsCount ?? 0) + overflowEvents,
      sourceRecordIds: boundedSourceIds,
      userAnswer: event.userAnswer ?? prev.userAnswer,
      correctAnswer: event.correctAnswer ?? prev.correctAnswer,
      status: 'repeated',
      reviewIntervalDays: 1,
      nextReviewAt: addDaysToYmd(todayStr, 1),
      updatedAt: nowIso,
    };
    const nextRecords = [...store.records];
    nextRecords[existingIdx] = updated;
    return {
      action: 'repeated',
      record: updated,
      store: {
        ...store,
        records: nextRecords,
        processedEventIds: [...store.processedEventIds, event.eventId].slice(-MAX_MISTAKE_PROCESSED_EVENT_IDS),
      },
    };
  }

  const newRecord: MistakeRecord = {
    id: `mm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    userId: event.userId,
    compositeKey,
    title: event.title.trim(),
    sourceModule: event.sourceModule,
    sourceRecordIds: [event.sourceRecordId],
    eventIds: [event.eventId],
    classification: event.classification,
    evidenceLevel: event.evidenceLevel,
    topicId: event.topicId,
    topicName: event.topicName,
    questionId: event.questionId,
    userAnswer: event.userAnswer,
    correctAnswer: event.correctAnswer,
    explanation: event.explanation,
    reason: 'Reason not recorded', // Never fabricated
    lesson: '',
    tags: [],
    occurrenceCount: 1,
    firstOccurredAt: event.occurredAt,
    lastOccurredAt: event.occurredAt,
    status: 'needs_review',
    reviewIntervalDays: 1,
    nextReviewAt: addDaysToYmd(todayStr, 1),
    reviewHistory: [],
    createdAt: nowIso,
    updatedAt: nowIso,
    schemaVersion: 1,
  };

  return {
    action: 'created',
    record: newRecord,
    store: {
      ...store,
      records: [newRecord, ...store.records].slice(0, 500),
      processedEventIds: [...store.processedEventIds, event.eventId].slice(-1000),
    },
  };
}

/** Deterministic spaced review scheduler. */
export function applyMistakeReview(
  store: MistakeMemoryStore,
  mistakeId: string,
  outcome: ReviewOutcome,
  todayStr: string
): MistakeMemoryStore {
  const nowIso = new Date().toISOString();
  return {
    ...store,
    records: store.records.map((r) => {
      if (r.id !== mistakeId) return r;

      let nextInterval = r.reviewIntervalDays;
      let nextStatus = r.status;
      let nextReviewAt: string | null = addDaysToYmd(todayStr, nextInterval);

      if (outcome === 'marked_learned') {
        nextStatus = 'learned';
        nextReviewAt = null;
      } else if (outcome === 'still_incorrect') {
        nextInterval = 1;
        nextStatus = 'needs_review';
        nextReviewAt = addDaysToYmd(todayStr, 1);
      } else if (outcome === 'partially_understood' || outcome === 'needs_practice') {
        nextInterval = Math.min(7, Math.max(1, r.reviewIntervalDays));
        nextStatus = 'reviewing';
        nextReviewAt = addDaysToYmd(todayStr, nextInterval);
      } else if (outcome === 'recalled_correctly') {
        const idx = REVIEW_LADDER_DAYS.findIndex((d) => d > r.reviewIntervalDays);
        nextInterval = idx === -1 ? 30 : REVIEW_LADDER_DAYS[idx];
        nextStatus = 'reviewing';
        nextReviewAt = addDaysToYmd(todayStr, nextInterval);
      }

      return {
        ...r,
        status: nextStatus,
        reviewIntervalDays: nextInterval,
        nextReviewAt,
        ...(() => {
          const nextHist = [
            ...r.reviewHistory,
            { id: `rev_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, outcome, reviewedAt: nowIso, nextReviewAt },
          ];
          const overflowRev = Math.max(0, nextHist.length - MAX_MISTAKE_REVIEW_HISTORY);
          return {
            reviewHistory: nextHist.slice(-MAX_MISTAKE_REVIEW_HISTORY),
            archivedReviewCount: (r.archivedReviewCount ?? 0) + overflowRev,
          };
        })(),
        updatedAt: nowIso,
      };
    }),
  };
}

/**
 * Contextual Popup Matcher with deduplication & critical-state suppression.
 */
export function findContextualPopup(
  store: MistakeMemoryStore,
  context: {
    topicId?: string;
    questionId?: string;
    isCriticalState?: boolean; // e.g. active exam submit, running workout timer
    sessionKey?: string;
  }
): MistakeRecord | null {
  if (!store.settings.contextualPopupsEnabled || store.settings.popupFrequency === 'disabled') {
    return null;
  }
  if (context.isCriticalState) return null;
  if (!context.topicId && !context.questionId) return null;

  const match = store.records.find((r) => {
    if (r.status === 'archived' || r.status === 'learned') return false;
    if (store.settings.popupFrequency === 'repeated_only' && r.occurrenceCount < 2) return false;
    const hitQuestion = Boolean(context.questionId && r.questionId === context.questionId);
    const hitTopic = Boolean(context.topicId && r.topicId === context.topicId);
    if (!hitQuestion && !hitTopic) return false;
    const popupKey = `${r.id}|${context.sessionKey || 'default'}`;
    return !store.shownPopupKeys.includes(popupKey);
  });

  return match || null;
}

export function computeMistakeAnalytics(
  records: MistakeRecord[],
  todayStr: string
) {
  const active = records.filter((r) => r.status !== 'archived');
  const byModule: Record<MistakeSourceModule, number> = {
    study_quiz: 0,
    exam_simulator: 0,
    study_revision: 0,
    career_coding: 0,
    tasks_planner: 0,
    finance_input: 0,
    manual: 0,
  };
  let repeatedCount = 0;
  let learnedCount = 0;
  let needsReviewCount = 0;
  let dueTodayCount = 0;
  let missedCommitmentsCount = 0;

  for (const r of active) {
    byModule[r.sourceModule] = (byModule[r.sourceModule] || 0) + 1;
    if (r.occurrenceCount >= 2 || r.status === 'repeated') repeatedCount += 1;
    if (r.status === 'learned') learnedCount += 1;
    if (r.status === 'needs_review' || r.status === 'new') needsReviewCount += 1;
    if (r.nextReviewAt && r.nextReviewAt <= todayStr && r.status !== 'learned') dueTodayCount += 1;
    if (r.classification === 'missed_commitment') missedCommitmentsCount += 1;
  }

  return {
    total: active.length,
    repeatedCount,
    learnedCount,
    needsReviewCount,
    dueTodayCount,
    missedCommitmentsCount,
    byModule,
  };
}
