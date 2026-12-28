/**
 * FocusFlow — Unified Memory Coordinator
 *
 * Central coordinator for Working, Episodic, Semantic/Personal, Learning,
 * and Long-Term Memory across Study OS, Habit OS, Health OS, Daily Mission
 * Engine, Focus OS, and Unified RPG.
 *
 * Guarantees:
 * - Strict user ownership enforcement (zero cross-user retrieval/mutation).
 * - Secret/credential stripping (never stores passwords, tokens, or API keys).
 * - Idempotent episodic event recording preserving provenance & order.
 * - Bounded, context-relevant retrieval.
 * - Deterministic consolidation & decay without requiring external AI APIs.
 * - Strictly advisory integration with Mission Engine (never completes tasks,
 *   overrides prerequisites, mutates rotation cursors, or awards XP/Coins).
 */

import type {
  EpisodicEventType,
  EpisodicMemoryEvent,
  LearningConceptMemory,
  LongTermMemorySummary,
  LongTermSummaryKind,
  MemoryLayerKind,
  MemoryRetrievalContext,
  MemoryRetrievalResult,
  MemorySourceOs,
  MissionMemoryAdvisory,
  SemanticPreferenceMemory,
  UnifiedMemoryStore,
  WorkingMemoryRecord,
} from '../types/memoryIntelligence.types.ts';

const FORBIDDEN_SECRET_KEY_RE =
  /(password|passwd|secret|token|api[_-]?key|credential|private[_-]?key|auth)/i;

function sanitizeMetadata(
  meta?: Record<string, string | number | boolean>
): Record<string, string | number | boolean> | undefined {
  if (!meta) return undefined;
  const clean: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (FORBIDDEN_SECRET_KEY_RE.test(k)) continue;
    if (typeof v === 'string' && /sk-[a-z0-9]{10,}|AIza[a-z0-9_-]{10,}/i.test(v)) {
      continue;
    }
    clean[k] = v;
  }
  return clean;
}

function containsSecretPattern(text: string): boolean {
  return /(sk-[a-z0-9]{12,}|AIza[a-z0-9_-]{12,}|ghp_[a-z0-9]{12,}|-----BEGIN\s+PRIVATE\s+KEY-----)/i.test(
    text
  );
}

function assertOwner(store: UnifiedMemoryStore, actorUid: string): boolean {
  const cleanActor = (actorUid || '').trim();
  const cleanOwner = (store.userId || '').trim();
  return Boolean(cleanActor && cleanOwner && cleanActor === cleanOwner);
}

function isLayerWritable(store: UnifiedMemoryStore, layer: MemoryLayerKind): boolean {
  if (store.privacy.pausedLayers.includes(layer)) return false;
  return store.privacy.consentedLayers[layer] !== false;
}

export function createUnifiedMemoryStore(userId: string): UnifiedMemoryStore {
  return {
    userId: (userId || '').trim(),
    working: {},
    episodic: [],
    semantic: {},
    learning: {},
    longTerm: {},
    privacy: {
      pausedLayers: [],
      consentedLayers: {
        working: true,
        episodic: true,
        semantic: true,
        learning: true,
        long_term: true,
      },
      stalePreferenceAfterDays: 60,
    },
    version: 1,
    updatedAt: new Date(0).toISOString(),
  };
}

/* ─── A. Working Memory ────────────────────────────────────────────────────── */

export function upsertWorkingMemory(
  store: UnifiedMemoryStore,
  actorUid: string,
  input: {
    id: string;
    activeMissionId?: string;
    activeStudySessionId?: string;
    currentTopicId?: string;
    currentSubtopic?: string;
    incompleteProgressPct?: number;
    temporaryContext?: string;
    currentTaskSequence?: string[];
    deviceId?: string;
    ttlMinutes?: number;
    now?: Date;
  }
): { ok: boolean; store: UnifiedMemoryStore; reason?: string } {
  if (!assertOwner(store, actorUid)) {
    return { ok: false, store, reason: 'Cross-user working memory write rejected.' };
  }
  if (!isLayerWritable(store, 'working')) {
    return { ok: false, store, reason: 'Working memory layer is paused or unconsented.' };
  }
  if (input.temporaryContext && containsSecretPattern(input.temporaryContext)) {
    return { ok: false, store, reason: 'Secrets or credentials cannot be stored in memory.' };
  }

  const now = input.now ?? new Date();
  const ttlMs = Math.max(1, input.ttlMinutes ?? 120) * 60_000;
  const nowIso = now.toISOString();
  const existing = store.working[input.id];

  const record: WorkingMemoryRecord = {
    id: input.id,
    userId: store.userId,
    activeMissionId: input.activeMissionId,
    activeStudySessionId: input.activeStudySessionId,
    currentTopicId: input.currentTopicId,
    currentSubtopic: input.currentSubtopic,
    incompleteProgressPct: input.incompleteProgressPct,
    temporaryContext: input.temporaryContext,
    currentTaskSequence: input.currentTaskSequence,
    deviceId: input.deviceId,
    authoritativeCompletion: false,
    expiresAtIso: new Date(now.getTime() + ttlMs).toISOString(),
    updatedAt: nowIso,
    version: (existing?.version ?? 0) + 1,
  };

  return {
    ok: true,
    store: {
      ...store,
      working: { ...store.working, [record.id]: record },
      version: store.version + 1,
      updatedAt: nowIso,
    },
  };
}

/* ─── B. Episodic Memory ───────────────────────────────────────────────────── */

export const MAX_UNIFIED_EPISODIC_WINDOW = 500;
export const MAX_SEEN_EPISODIC_KEYS = 2000;

export function recordEpisodicEvent(
  store: UnifiedMemoryStore,
  actorUid: string,
  input: {
    eventId: string;
    idempotencyKey: string;
    sourceOs: MemorySourceOs;
    sourceRecordId: string;
    occurrenceId?: string;
    eventType: EpisodicEventType;
    occurredAtIso: string;
    sourceVersion: number;
    metadata?: Record<string, string | number | boolean>;
    now?: Date;
  }
): {
  ok: boolean;
  duplicate: boolean;
  store: UnifiedMemoryStore;
  archivedOverflowEvents?: EpisodicMemoryEvent[];
  reason?: string;
} {
  if (!assertOwner(store, actorUid)) {
    return {
      ok: false,
      duplicate: false,
      store,
      reason: 'Cross-user episodic memory write rejected.',
    };
  }
  if (!isLayerWritable(store, 'episodic')) {
    return {
      ok: false,
      duplicate: false,
      store,
      reason: 'Episodic memory layer is paused or unconsented.',
    };
  }

  const resolvedEventId =
    input.eventId && input.eventId.trim()
      ? input.eventId.trim()
      : `ep_${input.idempotencyKey}`;

  // Idempotency check across active window AND archived key ledger
  const existing = store.episodic.find(
    (e) =>
      e.idempotencyKey === input.idempotencyKey ||
      e.eventId === resolvedEventId
  );
  const seenArchived =
    store.seenEpisodicIdempotencyKeys?.includes(input.idempotencyKey) ||
    store.seenEpisodicIdempotencyKeys?.includes(resolvedEventId);
  if (existing || seenArchived) {
    return { ok: true, duplicate: true, store };
  }

  const nowIso = (input.now ?? new Date()).toISOString();
  const nextEvent: EpisodicMemoryEvent = {
    eventId: resolvedEventId,
    idempotencyKey: input.idempotencyKey,
    userId: store.userId,
    sourceOs: input.sourceOs,
    sourceRecordId: input.sourceRecordId,
    occurrenceId: input.occurrenceId,
    eventType: input.eventType,
    occurredAtIso: input.occurredAtIso,
    sourceVersion: input.sourceVersion,
    metadata: sanitizeMetadata(input.metadata),
    recordedAtIso: nowIso,
  };

  // Preserve chronological order even for delayed/out-of-order events
  const sortedList = [...store.episodic, nextEvent].sort(
    (a, b) =>
      (Date.parse(a.occurredAtIso) || 0) - (Date.parse(b.occurredAtIso) || 0) ||
      a.eventId.localeCompare(b.eventId)
  );

  // Bounded recent-history window with safe archival into compact aggregate summary
  let boundedList = sortedList;
  let archivedOverflowEvents: EpisodicMemoryEvent[] | undefined;
  let nextArchiveSummary = store.episodicArchiveSummary;
  let nextSeenKeys = store.seenEpisodicIdempotencyKeys;

  if (sortedList.length > MAX_UNIFIED_EPISODIC_WINDOW) {
    const overflowCount = sortedList.length - MAX_UNIFIED_EPISODIC_WINDOW;
    archivedOverflowEvents = sortedList.slice(0, overflowCount);
    boundedList = sortedList.slice(overflowCount);

    const bySourceOs = { ...(nextArchiveSummary?.bySourceOs ?? {}) };
    const byEventType = { ...(nextArchiveSummary?.byEventType ?? {}) };
    const keySet = new Set(nextSeenKeys ?? []);

    for (const ev of archivedOverflowEvents) {
      bySourceOs[ev.sourceOs] = (bySourceOs[ev.sourceOs] ?? 0) + 1;
      byEventType[ev.eventType] = (byEventType[ev.eventType] ?? 0) + 1;
      keySet.add(ev.idempotencyKey);
      keySet.add(ev.eventId);
    }

    const oldestOverflow = archivedOverflowEvents[0]?.occurredAtIso;
    const newestOverflow =
      archivedOverflowEvents[archivedOverflowEvents.length - 1]?.occurredAtIso;

    nextArchiveSummary = {
      archivedCount: (nextArchiveSummary?.archivedCount ?? 0) + archivedOverflowEvents.length,
      bySourceOs,
      byEventType,
      oldestArchivedAtIso:
        nextArchiveSummary?.oldestArchivedAtIso &&
        oldestOverflow &&
        nextArchiveSummary.oldestArchivedAtIso < oldestOverflow
          ? nextArchiveSummary.oldestArchivedAtIso
          : oldestOverflow ?? nextArchiveSummary?.oldestArchivedAtIso,
      newestArchivedAtIso: newestOverflow ?? nextArchiveSummary?.newestArchivedAtIso,
      lastArchivedAtIso: nowIso,
      archiveChunkIds: [...(nextArchiveSummary?.archiveChunkIds ?? [])].slice(-100),
    };
    nextSeenKeys = Array.from(keySet).slice(-MAX_SEEN_EPISODIC_KEYS);
  }

  return {
    ok: true,
    duplicate: false,
    archivedOverflowEvents,
    store: {
      ...store,
      episodic: boundedList,
      episodicArchiveSummary: nextArchiveSummary,
      seenEpisodicIdempotencyKeys: nextSeenKeys,
      version: store.version + 1,
      updatedAt: nowIso,
    },
  };
}

/* ─── C. Semantic / Personal Memory ────────────────────────────────────────── */

export function observeSemanticPreference(
  store: UnifiedMemoryStore,
  actorUid: string,
  input: {
    key: string;
    label: string;
    value: string;
    confirmedByUser: boolean;
    confidence?: number;
    evidenceEventId?: string;
    now?: Date;
  }
): {
  ok: boolean;
  conflictDetected: boolean;
  store: UnifiedMemoryStore;
  reason?: string;
} {
  if (!assertOwner(store, actorUid)) {
    return {
      ok: false,
      conflictDetected: false,
      store,
      reason: 'Cross-user semantic preference write rejected.',
    };
  }
  if (!isLayerWritable(store, 'semantic')) {
    return {
      ok: false,
      conflictDetected: false,
      store,
      reason: 'Semantic memory layer is paused or unconsented.',
    };
  }
  if (containsSecretPattern(input.value) || FORBIDDEN_SECRET_KEY_RE.test(input.key)) {
    return {
      ok: false,
      conflictDetected: false,
      store,
      reason: 'Secrets or credentials cannot be stored in semantic memory.',
    };
  }

  const nowIso = (input.now ?? new Date()).toISOString();
  const id = `sem_${input.key}`;
  const existing = store.semantic[id];
  const conflictDetected = Boolean(
    existing &&
      existing.status === 'confirmed' &&
      existing.value !== input.value &&
      !input.confirmedByUser
  );

  const evidence = Array.from(
    new Set([
      ...(existing?.sourceEvidenceIds ?? []),
      ...(input.evidenceEventId ? [input.evidenceEventId] : []),
    ])
  );

  // Do NOT convert temporary observations into confirmed facts automatically
  const nextRecord: SemanticPreferenceMemory = {
    id,
    userId: store.userId,
    key: input.key,
    label: input.label,
    value: conflictDetected ? existing!.value : input.value,
    status: input.confirmedByUser
      ? 'confirmed'
      : conflictDetected
        ? 'conflicting'
        : 'inferred_pending_confirmation',
    confidence: input.confirmedByUser
      ? 1
      : Math.min(0.9, Math.max(0.2, input.confidence ?? 0.6)),
    observedCount: (existing?.observedCount ?? 0) + 1,
    lastConfirmedAtIso: input.confirmedByUser
      ? nowIso
      : existing?.lastConfirmedAtIso,
    sourceEvidenceIds: evidence,
    updatedAt: nowIso,
    version: (existing?.version ?? 0) + 1,
  };

  // If conflicting observation arrived, also preserve conflicting candidate record
  const nextSemantic: Record<string, SemanticPreferenceMemory> = {
    ...store.semantic,
    [id]: nextRecord,
  };
  if (conflictDetected) {
    nextSemantic[`${id}_conflict`] = {
      id: `${id}_conflict`,
      userId: store.userId,
      key: input.key,
      label: `${input.label} (Conflicting Observation)`,
      value: input.value,
      status: 'conflicting',
      confidence: input.confidence ?? 0.5,
      observedCount: 1,
      sourceEvidenceIds: input.evidenceEventId ? [input.evidenceEventId] : [],
      updatedAt: nowIso,
      version: 1,
    };
  }

  return {
    ok: true,
    conflictDetected,
    store: {
      ...store,
      semantic: nextSemantic,
      version: store.version + 1,
      updatedAt: nowIso,
    },
  };
}

export function confirmSemanticPreference(
  store: UnifiedMemoryStore,
  actorUid: string,
  preferenceId: string,
  updatedValue?: string,
  now: Date = new Date()
): UnifiedMemoryStore {
  if (!assertOwner(store, actorUid)) return store;
  const existing = store.semantic[preferenceId];
  if (!existing) return store;
  const nowIso = now.toISOString();
  return {
    ...store,
    semantic: {
      ...store.semantic,
      [preferenceId]: {
        ...existing,
        value: updatedValue ?? existing.value,
        status: 'confirmed',
        confidence: 1,
        lastConfirmedAtIso: nowIso,
        updatedAt: nowIso,
        version: existing.version + 1,
      },
    },
    version: store.version + 1,
    updatedAt: nowIso,
  };
}

/* ─── D. Learning Memory (Evidence-Based Spaced Repetition) ────────────────── */

export function recordLearningRecallEvidence(
  store: UnifiedMemoryStore,
  actorUid: string,
  input: {
    topicId: string;
    subjectCode: string;
    conceptName: string;
    /** e.g. 'quiz_recall' | 'practice_problem' | 'revision' | 'chapter_opened' | 'task_completed' */
    evidenceKind:
      | 'quiz_recall'
      | 'practice_problem'
      | 'revision'
      | 'chapter_opened'
      | 'task_completed';
    recalledCorrectly?: boolean;
    now?: Date;
  }
): { ok: boolean; store: UnifiedMemoryStore; concept: LearningConceptMemory | null } {
  if (!assertOwner(store, actorUid)) {
    return { ok: false, store, concept: null };
  }
  if (!isLayerWritable(store, 'learning')) {
    return { ok: false, store, concept: null };
  }

  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const id = `lrn_${input.topicId}_${input.conceptName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
  const existing = store.learning[id] ?? {
    id,
    userId: store.userId,
    topicId: input.topicId,
    subjectCode: input.subjectCode,
    conceptName: input.conceptName,
    understandingScore: 50,
    recallAttempts: 0,
    correctRecalls: 0,
    mistakeCount: 0,
    isWeakConcept: false,
    masteryEvidenceCount: 0,
    intervalDays: 1,
    easeFactor: 2.5,
    nextReviewAtIso: nowIso,
    updatedAt: nowIso,
    version: 0,
  };

  // Opening a chapter or completing a task is NOT proof of mastery
  if (
    input.evidenceKind === 'chapter_opened' ||
    input.evidenceKind === 'task_completed'
  ) {
    return { ok: true, store, concept: existing };
  }

  const correct = Boolean(input.recalledCorrectly);
  const nextAttempts = existing.recallAttempts + 1;
  const nextCorrect = existing.correctRecalls + (correct ? 1 : 0);
  const nextMistakes = existing.mistakeCount + (correct ? 0 : 1);

  // One incorrect answer does NOT permanently lower mastery (bounded delta: -10, min 20)
  const delta = correct ? 15 : -10;
  const nextScore = Math.max(20, Math.min(100, existing.understandingScore + delta));
  const nextEase = Math.max(
    1.3,
    Math.min(2.8, existing.easeFactor + (correct ? 0.1 : -0.15))
  );
  const nextInterval = correct
    ? existing.intervalDays <= 1
      ? 2
      : Math.round(existing.intervalDays * nextEase)
    : 1;

  // Weak concept only after repeated mistakes (>= 2) or score < 45
  const isWeakConcept = nextMistakes >= 2 && nextScore < 65;

  const updated: LearningConceptMemory = {
    ...existing,
    understandingScore: nextScore,
    recallAttempts: nextAttempts,
    correctRecalls: nextCorrect,
    mistakeCount: nextMistakes,
    isWeakConcept,
    masteryEvidenceCount: existing.masteryEvidenceCount + (correct ? 1 : 0),
    intervalDays: nextInterval,
    easeFactor: Number(nextEase.toFixed(2)),
    nextReviewAtIso: new Date(
      now.getTime() + nextInterval * 86_400_000
    ).toISOString(),
    lastReviewedAtIso: nowIso,
    updatedAt: nowIso,
    version: existing.version + 1,
  };

  return {
    ok: true,
    concept: updated,
    store: {
      ...store,
      learning: { ...store.learning, [id]: updated },
      version: store.version + 1,
      updatedAt: nowIso,
    },
  };
}

/* ─── E. Long-Term Memory & Consolidation ──────────────────────────────────── */

export function consolidateUnifiedMemory(
  store: UnifiedMemoryStore,
  actorUid: string,
  now: Date = new Date()
): UnifiedMemoryStore {
  if (!assertOwner(store, actorUid)) return store;
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  // 1. Expire Working Memory entries
  const nextWorking: Record<string, WorkingMemoryRecord> = {};
  for (const [id, rec] of Object.entries(store.working)) {
    if (Date.parse(rec.expiresAtIso) > nowMs) {
      nextWorking[id] = rec;
    }
  }

  // 2. Mark stale Semantic Preferences without deleting
  const staleMs =
    Math.max(1, store.privacy.stalePreferenceAfterDays) * 86_400_000;
  const nextSemantic: Record<string, SemanticPreferenceMemory> = {};
  for (const [id, pref] of Object.entries(store.semantic)) {
    const refTime = Date.parse(pref.lastConfirmedAtIso || pref.updatedAt) || 0;
    if (
      pref.status === 'confirmed' &&
      nowMs - refTime > staleMs
    ) {
      nextSemantic[id] = { ...pref, status: 'stale' };
    } else {
      nextSemantic[id] = pref;
    }
  }

  // 3. Deterministic Long-Term summary consolidation from Episodic events (no external AI API)
  const nextLongTerm: Record<string, LongTermMemorySummary> = {
    ...store.longTerm,
  };
  if (isLayerWritable(store, 'long_term') && store.episodic.length > 0) {
    const completedCount = store.episodic.filter(
      (e) =>
        e.eventType === 'task_completed' ||
        e.eventType === 'study_session_completed' ||
        e.eventType === 'habit_occurrence_completed'
    ).length;
    const summaryId = `lt_progress_${store.userId}`;
    const existingSummary = nextLongTerm[summaryId];
    const kind: LongTermSummaryKind = 'progress_summary';
    nextLongTerm[summaryId] = {
      id: summaryId,
      userId: store.userId,
      kind,
      title: 'Verified Productivity & Study Progress',
      summaryText: `${completedCount} verified completion(s) recorded across ${store.episodic.length} total episodic events.`,
      sourceEventIds: store.episodic.slice(-50).map((e) => e.eventId),
      createdAtIso: existingSummary?.createdAtIso ?? nowIso,
      refreshedAtIso: nowIso,
      version: (existingSummary?.version ?? 0) + 1,
    };
  }

  return {
    ...store,
    working: nextWorking,
    semantic: nextSemantic,
    longTerm: nextLongTerm,
    version: store.version + 1,
    updatedAt: nowIso,
  };
}

/* ─── Bounded, Context-Relevant Retrieval ──────────────────────────────────── */

export function retrieveRelevantMemory(
  store: UnifiedMemoryStore,
  actorUid: string,
  input: {
    context: MemoryRetrievalContext;
    topicId?: string;
    limit?: number;
    now?: Date;
  }
): MemoryRetrievalResult {
  if (!assertOwner(store, actorUid)) {
    return {
      accessDenied: true,
      context: input.context,
      working: [],
      episodic: [],
      semantic: [],
      learning: [],
      longTerm: [],
      staleDetectedIds: [],
      totalReturned: 0,
    };
  }

  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const limit = Math.max(1, Math.min(25, input.limit ?? 8));
  const staleDetectedIds: string[] = [];

  const working = Object.values(store.working)
    .filter((w) => Date.parse(w.expiresAtIso) > nowMs)
    .slice(0, limit);

  let episodic: EpisodicMemoryEvent[] = [];
  if (input.context === 'study') {
    episodic = store.episodic
      .filter((e) => e.sourceOs === 'study' || e.sourceOs === 'focus')
      .slice(-limit);
  } else if (input.context === 'habit') {
    episodic = store.episodic
      .filter((e) => e.sourceOs === 'habit')
      .slice(-limit);
  } else if (input.context === 'health') {
    episodic = store.episodic
      .filter((e) => e.sourceOs === 'health')
      .slice(-limit);
  } else {
    episodic = store.episodic.slice(-limit);
  }

  const semantic = Object.values(store.semantic)
    .filter((s) => {
      if (s.status === 'stale') {
        staleDetectedIds.push(s.id);
        return false;
      }
      if (input.context === 'ai_assistance') {
        return s.status === 'confirmed';
      }
      return s.status === 'confirmed';
    })
    .slice(0, limit);

  const learning =
    input.context === 'study' || input.context === 'daily_mission'
      ? Object.values(store.learning)
          .filter((l) => !input.topicId || l.topicId === input.topicId)
          .sort((a, b) => Number(b.isWeakConcept) - Number(a.isWeakConcept))
          .slice(0, limit)
      : [];

  const longTerm = Object.values(store.longTerm).slice(0, limit);

  return {
    accessDenied: false,
    context: input.context,
    working,
    episodic,
    semantic,
    learning,
    longTerm,
    staleDetectedIds,
    totalReturned:
      working.length +
      episodic.length +
      semantic.length +
      learning.length +
      longTerm.length,
  };
}

/* ─── Mission Engine Advisory (Read-Only, Zero Side Effects) ───────────────── */

export function buildMissionMemoryAdvisory(
  store: UnifiedMemoryStore,
  actorUid: string,
  now: Date = new Date()
): MissionMemoryAdvisory {
  if (!assertOwner(store, actorUid)) {
    return {
      suggestedRevisionTopicIds: [],
      weakConceptNames: [],
      recommendedSessionMinutes: null,
      repeatedDeferralSourceIds: [],
      personalizedExplanationHint: null,
      canMarkTaskComplete: false,
      canOverridePrerequisites: false,
      canMutateRotationCursor: false,
      canAwardXpOrCoins: false,
    };
  }

  const nowMs = now.getTime();
  const dueOrWeak = Object.values(store.learning).filter(
    (c) => c.isWeakConcept || Date.parse(c.nextReviewAtIso) <= nowMs
  );

  const durationPref = Object.values(store.semantic).find(
    (s) => s.key === 'preferred_study_duration' && s.status === 'confirmed'
  );
  const parsedDuration = durationPref ? Number(durationPref.value) : NaN;

  const skipCounts = new Map<string, number>();
  for (const ev of store.episodic) {
    if (ev.eventType === 'mission_skipped') {
      skipCounts.set(ev.sourceRecordId, (skipCounts.get(ev.sourceRecordId) ?? 0) + 1);
    }
  }
  const repeatedDeferralSourceIds = Array.from(skipCounts.entries())
    .filter(([, count]) => count >= 2)
    .map(([id]) => id);

  return {
    suggestedRevisionTopicIds: Array.from(new Set(dueOrWeak.map((c) => c.topicId))),
    weakConceptNames: dueOrWeak.map((c) => c.conceptName),
    recommendedSessionMinutes: Number.isFinite(parsedDuration)
      ? parsedDuration
      : null,
    repeatedDeferralSourceIds,
    personalizedExplanationHint:
      dueOrWeak.length > 0
        ? `Memory highlights ${dueOrWeak.length} concept(s) ready for review.`
        : null,
    canMarkTaskComplete: false,
    canOverridePrerequisites: false,
    canMutateRotationCursor: false,
    canAwardXpOrCoins: false,
  };
}

/* ─── Management, Privacy, Export & Deletion ───────────────────────────────── */

export function toggleMemoryLayerPause(
  store: UnifiedMemoryStore,
  actorUid: string,
  layer: MemoryLayerKind
): UnifiedMemoryStore {
  if (!assertOwner(store, actorUid)) return store;
  const paused = store.privacy.pausedLayers.includes(layer);
  const nextPaused = paused
    ? store.privacy.pausedLayers.filter((l) => l !== layer)
    : [...store.privacy.pausedLayers, layer];
  return {
    ...store,
    privacy: { ...store.privacy, pausedLayers: nextPaused },
    version: store.version + 1,
    updatedAt: new Date().toISOString(),
  };
}

export function deleteMemoryEntry(
  store: UnifiedMemoryStore,
  actorUid: string,
  layer: MemoryLayerKind,
  id: string
): UnifiedMemoryStore {
  if (!assertOwner(store, actorUid)) return store;
  const nowIso = new Date().toISOString();
  if (layer === 'working') {
    const next = { ...store.working };
    delete next[id];
    return { ...store, working: next, version: store.version + 1, updatedAt: nowIso };
  }
  if (layer === 'semantic') {
    const next = { ...store.semantic };
    delete next[id];
    return { ...store, semantic: next, version: store.version + 1, updatedAt: nowIso };
  }
  if (layer === 'learning') {
    const next = { ...store.learning };
    delete next[id];
    return { ...store, learning: next, version: store.version + 1, updatedAt: nowIso };
  }
  if (layer === 'long_term') {
    const next = { ...store.longTerm };
    delete next[id];
    return { ...store, longTerm: next, version: store.version + 1, updatedAt: nowIso };
  }
  return {
    ...store,
    episodic: store.episodic.filter((e) => e.eventId !== id),
    version: store.version + 1,
    updatedAt: nowIso,
  };
}

export function exportPermittedMemories(
  store: UnifiedMemoryStore,
  actorUid: string
): { exportedAtIso: string; data: UnifiedMemoryStore } | null {
  if (!assertOwner(store, actorUid)) return null;
  return {
    exportedAtIso: new Date().toISOString(),
    data: store,
  };
}

export function deleteAccountMemories(
  store: UnifiedMemoryStore,
  actorUid: string
): UnifiedMemoryStore {
  if (!assertOwner(store, actorUid)) return store;
  return createUnifiedMemoryStore(store.userId);
}

/* ─── Persistence ──────────────────────────────────────────────────────────── */

const UNIFIED_MEMORY_PREFIX = 'focusflow:unified_memory_intel:';

export function loadUnifiedMemoryStore(uid: string): UnifiedMemoryStore {
  const cleanUid = (uid || 'guest').trim() || 'guest';
  if (typeof localStorage === 'undefined') {
    return createUnifiedMemoryStore(cleanUid);
  }
  try {
    const raw = localStorage.getItem(`${UNIFIED_MEMORY_PREFIX}${cleanUid}`);
    if (!raw) return createUnifiedMemoryStore(cleanUid);
    const parsed = JSON.parse(raw) as Partial<UnifiedMemoryStore>;
    const base = createUnifiedMemoryStore(cleanUid);
    return {
      ...base,
      ...parsed,
      userId: cleanUid,
      working: parsed.working ?? {},
      episodic: Array.isArray(parsed.episodic) ? parsed.episodic : [],
      semantic: parsed.semantic ?? {},
      learning: parsed.learning ?? {},
      longTerm: parsed.longTerm ?? {},
      privacy: {
        ...base.privacy,
        ...(parsed.privacy ?? {}),
      },
    };
  } catch {
    return createUnifiedMemoryStore(cleanUid);
  }
}

export function saveUnifiedMemoryStore(
  uid: string,
  store: UnifiedMemoryStore
): UnifiedMemoryStore {
  const cleanUid = (uid || store.userId || 'guest').trim() || 'guest';
  const normalized: UnifiedMemoryStore = { ...store, userId: cleanUid };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(
        `${UNIFIED_MEMORY_PREFIX}${cleanUid}`,
        JSON.stringify(normalized)
      );
    } catch {
      // Ignore quota errors
    }
  }
  return normalized;
}
