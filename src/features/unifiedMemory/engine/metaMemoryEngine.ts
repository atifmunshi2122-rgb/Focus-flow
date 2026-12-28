import type {
  MemoryLayerKind,
  MetaMemoryFeedbackKind,
  MetaMemoryIndexEntry,
  MetaMemoryPriority,
  MetaMemoryRecoveryReport,
  MetaMemorySlice,
  MetaMemoryUtilityDomain,
  MetaMemoryValidityState,
  UnifiedMemoryStore,
} from '../types/memoryIntelligence.types.ts';

function hashShort(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function emptyByLayer(): Record<MemoryLayerKind, string[]> {
  return {
    working: [],
    episodic: [],
    semantic: [],
    learning: [],
    long_term: [],
  };
}

function emptyByPriority(): Record<MetaMemoryPriority, string[]> {
  return {
    critical: [],
    high: [],
    normal: [],
    historical: [],
    temporary: [],
  };
}

function ensureMetaMemorySlice(store: UnifiedMemoryStore): MetaMemorySlice {
  if (!store.metaMemory) {
    store.metaMemory = {
      indexByMemoryId: {},
      byLayer: emptyByLayer(),
      byPriority: emptyByPriority(),
      indexChecksum: '',
      retrievalStats: {
        totalRequests: 0,
        successfulRetrievals: 0,
        failedSearches: 0,
        frequentlyNeededIds: {},
        lastFailedQueries: [],
      },
      feedbackHistory: [],
    };
  }
  return store.metaMemory;
}

function bump(store: UnifiedMemoryStore, nowIso: string): void {
  store.version += 1;
  store.updatedAt = nowIso;
}

function computeIndexChecksum(indexByMemoryId: Record<string, MetaMemoryIndexEntry>): string {
  const keys = Object.keys(indexByMemoryId).sort();
  return hashShort(
    keys.map((k) => `${k}:${indexByMemoryId[k].layer}:${indexByMemoryId[k].priority}`).join('|')
  );
}

/* -------------------------------------------------------------------------- */
/* 1. MEMORY IMPORTANCE & PRIORITY CLASSIFICATION                             */
/* -------------------------------------------------------------------------- */

export interface ClassifyImportanceInput {
  layer: MemoryLayerKind;
  userImportanceOverride?: MetaMemoryPriority;
  relevantToActiveGoal?: boolean;
  explicitlyConfirmed?: boolean;
  historicalSignificant?: boolean;
  expectedFutureUsefulness?: number; // 0..1
  /** Passed for telemetry only; never used to elevate permanent importance */
  accessCount?: number;
}

/**
 * Classifies memory priority and importance score.
 * Frequent access alone never grants permanent importance.
 */
export function classifyMemoryImportance(input: ClassifyImportanceInput): {
  priority: MetaMemoryPriority;
  importanceScore: number;
} {
  let score = 0.3;
  if (input.relevantToActiveGoal) score += 0.25;
  if (input.explicitlyConfirmed) score += 0.2;
  if (input.historicalSignificant) score += 0.15;
  if (typeof input.expectedFutureUsefulness === 'number') {
    score += Math.max(0, Math.min(1, input.expectedFutureUsefulness)) * 0.2;
  }

  const importanceScore = Number(Math.min(1, score).toFixed(3));

  if (input.userImportanceOverride) {
    return {
      priority: input.userImportanceOverride,
      importanceScore:
        input.userImportanceOverride === 'critical'
          ? Math.max(importanceScore, 0.95)
          : input.userImportanceOverride === 'high'
          ? Math.max(importanceScore, 0.75)
          : importanceScore,
    };
  }

  if (input.layer === 'working') {
    return { priority: 'temporary', importanceScore: Math.min(importanceScore, 0.45) };
  }
  if (input.layer === 'long_term' || input.historicalSignificant) {
    return {
      priority: importanceScore >= 0.8 ? 'high' : 'historical',
      importanceScore,
    };
  }
  if (importanceScore >= 0.85 && input.explicitlyConfirmed && input.relevantToActiveGoal) {
    return { priority: 'critical', importanceScore };
  }
  if (importanceScore >= 0.65) {
    return { priority: 'high', importanceScore };
  }
  return { priority: 'normal', importanceScore };
}

/* -------------------------------------------------------------------------- */
/* 2. RETRIEVAL INDEX RECONSTRUCTION & BOUNDED QUERYING                       */
/* -------------------------------------------------------------------------- */

/**
 * Rebuilds derived meta-memory indexes from authoritative store records,
 * respecting deletion tombstones and preserving utility/feedback metadata.
 */
export function rebuildMetaMemoryIndex(
  store: UnifiedMemoryStore,
  nowIso = new Date().toISOString()
): MetaMemorySlice {
  const slice = ensureMetaMemorySlice(store);
  const prevEntries = slice.indexByMemoryId;
  const tombstones = store.deletedTombstones ?? {};

  const nextIndex: Record<string, MetaMemoryIndexEntry> = {};
  const byLayer = emptyByLayer();
  const byPriority = emptyByPriority();

  const register = (
    memoryId: string,
    layer: MemoryLayerKind,
    classifyInput: ClassifyImportanceInput,
    sourceOs?: string,
    defaultValidity: MetaMemoryValidityState = 'valid'
  ) => {
    if (tombstones[memoryId]) return;
    const prev = prevEntries[memoryId];
    const effectiveInput: ClassifyImportanceInput = {
      ...classifyInput,
      userImportanceOverride: prev?.userImportanceOverride ?? classifyInput.userImportanceOverride,
    };
    const { priority, importanceScore } = classifyMemoryImportance(effectiveInput);

    const entry: MetaMemoryIndexEntry = {
      memoryId,
      layer,
      sourceOs,
      priority,
      importanceScore,
      validityState: prev?.validityState ?? defaultValidity,
      userImportanceOverride: prev?.userImportanceOverride,
      relevantToActiveGoal: Boolean(classifyInput.relevantToActiveGoal),
      explicitlyConfirmed: Boolean(classifyInput.explicitlyConfirmed),
      historicalSignificant: Boolean(classifyInput.historicalSignificant),
      accessCount: prev?.accessCount ?? 0,
      retrievedCount: prev?.retrievedCount ?? 0,
      helpedCount: prev?.helpedCount ?? 0,
      notHelpedCount: prev?.notHelpedCount ?? 0,
      utilityScore: prev?.utilityScore ?? 0,
      relevanceScore: prev?.relevanceScore ?? importanceScore,
      excludedPurposes: prev?.excludedPurposes ? [...prev.excludedPurposes] : [],
      updatedAt: nowIso,
    };

    nextIndex[memoryId] = entry;
    byLayer[layer].push(memoryId);
    byPriority[priority].push(memoryId);
  };

  for (const w of Object.values(store.working)) {
    register(w.id, 'working', {
      layer: 'working',
      relevantToActiveGoal: Boolean(w.activeMissionId),
      explicitlyConfirmed: false,
      expectedFutureUsefulness: 0.2,
    });
  }

  for (const ev of store.episodic) {
    register(
      ev.eventId,
      'episodic',
      {
        layer: 'episodic',
        explicitlyConfirmed: true,
        historicalSignificant: ev.eventType === 'goal_milestone_achieved',
        expectedFutureUsefulness: 0.5,
      },
      ev.sourceOs
    );
  }

  for (const sem of Object.values(store.semantic)) {
    const validity: MetaMemoryValidityState =
      sem.status === 'stale'
        ? 'stale'
        : sem.status === 'conflicting'
        ? 'permanently_invalid'
        : 'valid';
    register(
      sem.id,
      'semantic',
      {
        layer: 'semantic',
        explicitlyConfirmed: sem.status === 'confirmed',
        relevantToActiveGoal: sem.status === 'confirmed',
        expectedFutureUsefulness: sem.status === 'confirmed' ? 0.85 : 0.35,
      },
      sem.domain,
      validity
    );
  }

  for (const l of Object.values(store.learning)) {
    register(
      l.id,
      'learning',
      {
        layer: 'learning',
        explicitlyConfirmed: l.masteryEvidenceCount >= 1,
        relevantToActiveGoal: l.isWeakConcept,
        expectedFutureUsefulness: l.isWeakConcept ? 0.9 : 0.6,
      },
      'study'
    );
  }

  for (const lt of Object.values(store.longTerm)) {
    register(
      lt.id,
      'long_term',
      {
        layer: 'long_term',
        explicitlyConfirmed: true,
        historicalSignificant: true,
        expectedFutureUsefulness: 0.7,
      },
      undefined,
      'historical_preserved'
    );
  }

  slice.indexByMemoryId = nextIndex;
  slice.byLayer = byLayer;
  slice.byPriority = byPriority;
  slice.indexChecksum = computeIndexChecksum(nextIndex);
  bump(store, nowIso);
  return slice;
}

export interface MetaMemoryQuery {
  layer?: MemoryLayerKind;
  sourceOs?: string;
  priority?: MetaMemoryPriority;
  fromIso?: string;
  toIso?: string;
  purposeTag?: string;
  relatedMemoryId?: string;
  limit?: number;
  nowIso?: string;
}

const PRIORITY_WEIGHT: Record<MetaMemoryPriority, number> = {
  critical: 5,
  high: 4,
  normal: 3,
  historical: 2,
  temporary: 1,
};

/**
 * Queries memories using derived indexes with strict privacy, deletion,
 * cross-user isolation, and bounded result limits.
 * Note: retrieval increments `retrievedCount` only, never `utilityScore`.
 */
export function queryMetaMemory(
  store: UnifiedMemoryStore,
  actorUid: string,
  query: MetaMemoryQuery = {}
): { accessDenied: boolean; entries: MetaMemoryIndexEntry[] } {
  if (actorUid !== store.userId) {
    return { accessDenied: true, entries: [] };
  }

  const slice = ensureMetaMemorySlice(store);
  const nowIso = query.nowIso ?? new Date().toISOString();
  if (!slice.indexChecksum || Object.keys(slice.indexByMemoryId).length === 0) {
    rebuildMetaMemoryIndex(store, nowIso);
  }

  const limit = Math.max(1, Math.min(25, query.limit ?? 10));
  const candidateIds = query.layer
    ? slice.byLayer[query.layer]
    : query.priority
    ? slice.byPriority[query.priority]
    : Object.keys(slice.indexByMemoryId);

  const tombstones = store.deletedTombstones ?? {};
  const paused = new Set(store.privacy.pausedLayers);
  const relatedTargets = new Set<string>();
  if (query.relatedMemoryId) {
    for (const rel of Object.values(store.relationshipMemories ?? {})) {
      if (rel.status === 'active') {
        if (rel.sourceMemoryId === query.relatedMemoryId) relatedTargets.add(rel.targetMemoryId);
        if (rel.targetMemoryId === query.relatedMemoryId) relatedTargets.add(rel.sourceMemoryId);
      }
    }
  }

  const fromMs = query.fromIso ? Date.parse(query.fromIso) : null;
  const toMs = query.toIso ? Date.parse(query.toIso) : null;

  const filtered = candidateIds
    .map((id) => slice.indexByMemoryId[id])
    .filter((entry): entry is MetaMemoryIndexEntry => {
      if (!entry) return false;
      if (tombstones[entry.memoryId]) return false;
      if (paused.has(entry.layer) || !store.privacy.consentedLayers[entry.layer]) return false;
      if (entry.validityState === 'permanently_invalid') return false;
      if (query.layer && entry.layer !== query.layer) return false;
      if (query.priority && entry.priority !== query.priority) return false;
      if (query.sourceOs && entry.sourceOs !== query.sourceOs) return false;
      if (query.purposeTag && entry.excludedPurposes.includes(query.purposeTag)) return false;
      if (query.relatedMemoryId && !relatedTargets.has(entry.memoryId)) return false;
      const updatedMs = Date.parse(entry.updatedAt);
      if (fromMs !== null && updatedMs < fromMs) return false;
      if (toMs !== null && updatedMs > toMs) return false;
      return true;
    })
    .sort((a, b) => {
      const pDiff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
      if (pDiff !== 0) return pDiff;
      const scoreA = a.importanceScore * 0.5 + a.utilityScore * 0.3 + a.relevanceScore * 0.2;
      const scoreB = b.importanceScore * 0.5 + b.utilityScore * 0.3 + b.relevanceScore * 0.2;
      return scoreB - scoreA;
    })
    .slice(0, limit);

  slice.retrievalStats.totalRequests += 1;
  if (filtered.length > 0) {
    slice.retrievalStats.successfulRetrievals += 1;
    for (const entry of filtered) {
      entry.retrievedCount += 1;
      entry.accessCount += 1;
      slice.retrievalStats.frequentlyNeededIds[entry.memoryId] =
        (slice.retrievalStats.frequentlyNeededIds[entry.memoryId] ?? 0) + 1;
    }
  } else {
    slice.retrievalStats.failedSearches += 1;
    slice.retrievalStats.lastFailedQueries.push(
      `${query.layer || 'all'}:${query.sourceOs || 'any'}:${query.purposeTag || 'general'}`
    );
    if (slice.retrievalStats.lastFailedQueries.length > 25) {
      slice.retrievalStats.lastFailedQueries = slice.retrievalStats.lastFailedQueries.slice(-25);
    }
  }

  return { accessDenied: false, entries: filtered };
}

/* -------------------------------------------------------------------------- */
/* 3. MEMORY UTILITY, RELEVANCE DECAY & USER FEEDBACK                         */
/* -------------------------------------------------------------------------- */

/**
 * Records whether a retrieved memory actually helped a downstream decision.
 */
export function recordMemoryUtilityOutcome(
  store: UnifiedMemoryStore,
  memoryId: string,
  _domain: MetaMemoryUtilityDomain,
  helped: boolean,
  nowIso = new Date().toISOString()
): MetaMemoryIndexEntry | null {
  const slice = ensureMetaMemorySlice(store);
  const entry = slice.indexByMemoryId[memoryId];
  if (!entry) return null;

  if (helped) {
    entry.helpedCount += 1;
  } else {
    entry.notHelpedCount += 1;
  }
  const totalOutcomes = entry.helpedCount + entry.notHelpedCount;
  entry.utilityScore =
    totalOutcomes > 0 ? Number((entry.helpedCount / totalOutcomes).toFixed(3)) : 0;
  entry.updatedAt = nowIso;
  bump(store, nowIso);
  return entry;
}

/**
 * Evaluates relevance decay without ever deleting critical/high/historical memories
 * based solely on age or low access frequency.
 */
export function evaluateMemoryRelevanceDecay(
  store: UnifiedMemoryStore,
  options: { staleAfterDays?: number; nowIso?: string } = {}
): { staleIds: string[]; preservedHistoricalIds: string[] } {
  const slice = ensureMetaMemorySlice(store);
  const nowIso = options.nowIso ?? new Date().toISOString();
  const staleAfterMs =
    Math.max(1, options.staleAfterDays ?? store.privacy.stalePreferenceAfterDays) * 24 * 3600 * 1000;
  const nowMs = Date.parse(nowIso);

  const staleIds: string[] = [];
  const preservedHistoricalIds: string[] = [];

  for (const entry of Object.values(slice.indexByMemoryId)) {
    if (entry.validityState === 'permanently_invalid') continue;

    if (entry.priority === 'historical' || entry.historicalSignificant) {
      entry.validityState = 'historical_preserved';
      preservedHistoricalIds.push(entry.memoryId);
      continue;
    }

    const sourceSem = store.semantic[entry.memoryId];
    if (sourceSem) {
      const refMs = Date.parse(sourceSem.lastConfirmedAtIso || sourceSem.updatedAt);
      if (sourceSem.status === 'stale' || (!entry.explicitlyConfirmed && nowMs - refMs > staleAfterMs)) {
        entry.validityState = 'stale';
        entry.relevanceScore = Number(Math.max(0.1, entry.relevanceScore * 0.5).toFixed(3));
        staleIds.push(entry.memoryId);
      }
    }
  }

  bump(store, nowIso);
  return { staleIds, preservedHistoricalIds };
}

export function applyMetaMemoryFeedback(
  store: UnifiedMemoryStore,
  memoryId: string,
  kind: MetaMemoryFeedbackKind,
  options: { purposeTag?: string; note?: string } = {},
  nowIso = new Date().toISOString()
): MetaMemoryIndexEntry | null {
  const slice = ensureMetaMemorySlice(store);
  const entry = slice.indexByMemoryId[memoryId];
  if (!entry) return null;

  slice.feedbackHistory.push({
    feedbackId: `mmf_${hashShort(`${memoryId}:${kind}:${nowIso}`)}`,
    memoryId,
    kind,
    purposeTag: options.purposeTag,
    note: options.note,
    recordedAt: nowIso,
  });

  if (kind === 'useful') {
    entry.helpedCount += 1;
    const total = entry.helpedCount + entry.notHelpedCount;
    entry.utilityScore = Number((entry.helpedCount / total).toFixed(3));
    entry.relevanceScore = Math.min(1, Number((entry.relevanceScore + 0.1).toFixed(3)));
  } else if (kind === 'not_relevant') {
    entry.notHelpedCount += 1;
    const total = entry.helpedCount + entry.notHelpedCount;
    entry.utilityScore = Number((entry.helpedCount / total).toFixed(3));
    entry.relevanceScore = Math.max(0.05, Number((entry.relevanceScore - 0.2).toFixed(3)));
  } else if (kind === 'incorrect') {
    entry.validityState = 'permanently_invalid';
    entry.relevanceScore = 0;
  } else if (kind === 'outdated') {
    entry.validityState = 'stale';
    entry.relevanceScore = Math.max(0.1, Number((entry.relevanceScore * 0.4).toFixed(3)));
  } else if (kind === 'important') {
    entry.userImportanceOverride = 'high';
    entry.priority = 'high';
    entry.importanceScore = Math.max(entry.importanceScore, 0.8);
  } else if (kind === 'do_not_use_for_purpose' && options.purposeTag) {
    if (!entry.excludedPurposes.includes(options.purposeTag)) {
      entry.excludedPurposes.push(options.purposeTag);
    }
  }

  entry.updatedAt = nowIso;
  bump(store, nowIso);
  return entry;
}

/* -------------------------------------------------------------------------- */
/* 4. MEMORY RECOVERY                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Detects corrupted/missing derived indexes and corrupted long-term summaries.
 * Rebuilds indexes from authoritative records and recovers summaries ONLY when
 * sufficient episodic source evidence exists (never invents missing historical facts).
 */
export function detectAndRecoverMetaMemory(
  store: UnifiedMemoryStore,
  nowIso = new Date().toISOString()
): MetaMemoryRecoveryReport {
  const slice = ensureMetaMemorySlice(store);
  const expectedChecksum = computeIndexChecksum(slice.indexByMemoryId);
  const corruptedIndexesDetected =
    !slice.indexChecksum ||
    slice.indexChecksum !== expectedChecksum ||
    Object.keys(slice.indexByMemoryId).length === 0;

  if (corruptedIndexesDetected) {
    rebuildMetaMemoryIndex(store, nowIso);
  }

  const corruptedSummaryIds: string[] = [];
  const recoveredSummaryIds: string[] = [];
  const unrecoverableSummaryIds: string[] = [];

  for (const lt of Object.values(store.longTerm)) {
    const isCorrupted =
      !lt.summaryText.trim() || lt.summaryText.includes('[CORRUPTED]');
    if (!isCorrupted) continue;

    corruptedSummaryIds.push(lt.id);
    const matchingEvents = store.episodic.filter((ev) =>
      lt.sourceEventIds.includes(ev.eventId)
    );

    if (matchingEvents.length >= 2) {
      lt.summaryText = `Recovered summary from ${matchingEvents.length} verified events: ${matchingEvents
        .map((e) => `${e.sourceOs}:${e.eventType}(${e.sourceRecordId})`)
        .join(', ')}.`;
      lt.refreshedAtIso = nowIso;
      lt.version += 1;
      recoveredSummaryIds.push(lt.id);
    } else {
      unrecoverableSummaryIds.push(lt.id);
    }
  }

  const report: MetaMemoryRecoveryReport = {
    corruptedIndexesDetected,
    rebuiltIndexCount: Object.keys(slice.indexByMemoryId).length,
    corruptedSummaryIds,
    recoveredSummaryIds,
    unrecoverableSummaryIds,
    recoveredAt: nowIso,
  };
  slice.lastRecoveryReport = report;
  bump(store, nowIso);
  return report;
}
