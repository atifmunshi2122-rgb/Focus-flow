import type {
  ConceptMetacognitiveStateRecord,
  ConfidenceAttemptRecord,
  ConfidenceCalibrationSummary,
  FalseMasteryPatternKind,
  FalseMasterySignal,
  KnowledgeGapKind,
  KnowledgeGapRecord,
  MetacognitiveKnowledgeState,
  MetacognitiveMemoryStoreSlice,
  MetacognitiveMissionAdvisory,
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

function ensureMetacognitiveSlice(store: UnifiedMemoryStore): MetacognitiveMemoryStoreSlice {
  if (!store.metacognitiveMemory) {
    store.metacognitiveMemory = {
      attempts: [],
      conceptStates: {},
      knowledgeGaps: {},
      falseMasterySignals: {},
    };
  }
  return store.metacognitiveMemory;
}

function bump(store: UnifiedMemoryStore, nowIso: string): void {
  store.version += 1;
  store.updatedAt = nowIso;
}

function normalizeConfidence(raw?: number): number | undefined {
  if (raw === undefined || Number.isNaN(raw)) return undefined;
  const scaled = raw > 1 ? raw / 100 : raw;
  return Math.max(0, Math.min(1, Number(scaled.toFixed(3))));
}

/* -------------------------------------------------------------------------- */
/* 1. CONFIDENCE MEMORY & KNOWLEDGE STATE TRACKING                            */
/* -------------------------------------------------------------------------- */

export interface RecordMetacognitiveAttemptInput {
  attemptId?: string;
  sourceTopicId: string;
  conceptName?: string;
  questionRef?: string;
  userConfidence?: number;
  perceivedDifficulty?: 'easy' | 'medium' | 'hard';
  expectedCorrectness?: boolean;
  actualCorrectness: boolean;
  attemptMode?: ConfidenceAttemptRecord['attemptMode'];
  errorCategory?: string;
  supportingEvidence: string;
}

/**
 * Records an attempt with optional confidence metadata and updates concept knowledge state.
 * Never forces confidence input and never marks mastery from a single successful answer.
 */
export function recordMetacognitiveAttempt(
  store: UnifiedMemoryStore,
  input: RecordMetacognitiveAttemptInput,
  nowIso = new Date().toISOString()
): {
  attempt: ConfidenceAttemptRecord;
  conceptState: ConceptMetacognitiveStateRecord;
  newFalseMasterySignals: FalseMasterySignal[];
} {
  const slice = ensureMetacognitiveSlice(store);
  const conf = normalizeConfidence(input.userConfidence);

  let confidenceVsResult: ConfidenceAttemptRecord['confidenceVsResult'] = 'unrated';
  if (conf !== undefined) {
    if (conf >= 0.7 && !input.actualCorrectness) {
      confidenceVsResult = 'overconfident';
    } else if (conf <= 0.4 && input.actualCorrectness) {
      confidenceVsResult = 'underconfident';
    } else {
      confidenceVsResult = 'calibrated';
    }
  }

  const attempt: ConfidenceAttemptRecord = {
    attemptId:
      input.attemptId ??
      `mc_att_${hashShort(`${input.sourceTopicId}:${input.questionRef || ''}:${nowIso}:${slice.attempts.length}`)}`,
    sourceTopicId: input.sourceTopicId,
    questionRef: input.questionRef,
    userConfidence: conf,
    perceivedDifficulty: input.perceivedDifficulty,
    expectedCorrectness: input.expectedCorrectness,
    actualCorrectness: input.actualCorrectness,
    attemptMode: input.attemptMode ?? 'standard',
    errorCategory: input.errorCategory,
    confidenceVsResult,
    supportingEvidence: input.supportingEvidence,
    recordedAt: nowIso,
  };

  slice.attempts.push(attempt);
  if (slice.attempts.length > 500) {
    slice.attempts = slice.attempts.slice(-500);
  }

  const existing = slice.conceptStates[input.sourceTopicId];
  const prevHistory = existing?.recentCorrectnessHistory ?? [];
  const nextHistory = [...prevHistory, input.actualCorrectness].slice(-10);
  const totalAttempts = (existing?.totalAttempts ?? 0) + 1;
  const independentRecallSuccesses =
    (existing?.independentRecallSuccesses ?? 0) +
    (attempt.attemptMode === 'independent_recall' && input.actualCorrectness ? 1 : 0);
  const delayedRecallSuccesses =
    (existing?.delayedRecallSuccesses ?? 0) +
    (attempt.attemptMode === 'delayed_recall' && input.actualCorrectness ? 1 : 0);

  const recentPassRate =
    nextHistory.filter(Boolean).length / Math.max(1, nextHistory.length);

  let nextState: MetacognitiveKnowledgeState;
  if (
    delayedRecallSuccesses >= 1 &&
    independentRecallSuccesses >= 2 &&
    recentPassRate >= 0.8 &&
    totalAttempts >= 3
  ) {
    nextState = 'mastery_sustained';
  } else if (
    independentRecallSuccesses >= 2 &&
    recentPassRate >= 0.75 &&
    totalAttempts >= 2
  ) {
    nextState = 'mastery_provisional';
  } else if (independentRecallSuccesses >= 1 && input.actualCorrectness) {
    nextState = 'recall_verified';
  } else if (
    totalAttempts >= 2 &&
    (recentPassRate < 0.5 ||
      (!nextHistory[nextHistory.length - 1] && !nextHistory[nextHistory.length - 2]))
  ) {
    nextState = 'uncertain';
  } else if (totalAttempts >= 2) {
    nextState = 'practicing';
  } else {
    nextState = 'learning';
  }

  const conceptState: ConceptMetacognitiveStateRecord = {
    sourceTopicId: input.sourceTopicId,
    conceptName: input.conceptName ?? existing?.conceptName ?? input.sourceTopicId,
    state: nextState,
    totalAttempts,
    independentRecallSuccesses,
    delayedRecallSuccesses,
    recentCorrectnessHistory: nextHistory,
    lastAttemptAt: nowIso,
    updatedAt: nowIso,
  };
  slice.conceptStates[input.sourceTopicId] = conceptState;

  const newFalseMasterySignals = detectFalseMasterySignals(store, input.sourceTopicId, nowIso);
  bump(store, nowIso);

  return {
    attempt,
    conceptState,
    newFalseMasterySignals,
  };
}

export function setConceptKnowledgeState(
  store: UnifiedMemoryStore,
  sourceTopicId: string,
  conceptName: string,
  state: Extract<MetacognitiveKnowledgeState, 'not_encountered' | 'introduced' | 'learning' | 'uncertain'>,
  nowIso = new Date().toISOString()
): ConceptMetacognitiveStateRecord {
  const slice = ensureMetacognitiveSlice(store);
  const existing = slice.conceptStates[sourceTopicId];
  const record: ConceptMetacognitiveStateRecord = {
    sourceTopicId,
    conceptName,
    state,
    totalAttempts: existing?.totalAttempts ?? 0,
    independentRecallSuccesses: existing?.independentRecallSuccesses ?? 0,
    delayedRecallSuccesses: existing?.delayedRecallSuccesses ?? 0,
    recentCorrectnessHistory: existing?.recentCorrectnessHistory ?? [],
    lastAttemptAt: existing?.lastAttemptAt,
    updatedAt: nowIso,
  };
  slice.conceptStates[sourceTopicId] = record;
  bump(store, nowIso);
  return record;
}

/* -------------------------------------------------------------------------- */
/* 2. CONFIDENCE CALIBRATION                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Evaluates self-reported confidence against objectively measured accuracy.
 * Requires sufficient rated attempts (default 3) before identifying a pattern.
 */
export function evaluateConfidenceCalibration(
  store: UnifiedMemoryStore,
  options: { sourceTopicId?: string; minSamples?: number } = {}
): ConfidenceCalibrationSummary {
  const slice = ensureMetacognitiveSlice(store);
  const minSamples = Math.max(2, options.minSamples ?? 3);

  const rated = slice.attempts.filter(
    (a) =>
      a.userConfidence !== undefined &&
      (!options.sourceTopicId || a.sourceTopicId === options.sourceTopicId)
  );

  if (rated.length < minSamples) {
    return {
      sampleCount: rated.length,
      averageUserConfidence: null,
      measuredAccuracy: null,
      calibrationStatus: 'insufficient_evidence',
      confidenceTrend: 'insufficient_evidence',
    };
  }

  const avgConf =
    rated.reduce((sum, a) => sum + (a.userConfidence ?? 0), 0) / rated.length;
  const accuracy =
    rated.filter((a) => a.actualCorrectness).length / rated.length;
  const delta = avgConf - accuracy;

  const calibrationStatus =
    delta >= 0.15
      ? 'overconfident'
      : delta <= -0.15
      ? 'underconfident'
      : 'accurate';

  const mid = Math.floor(rated.length / 2);
  const firstHalf = rated.slice(0, mid);
  const secondHalf = rated.slice(mid);
  const firstAvg =
    firstHalf.reduce((s, a) => s + (a.userConfidence ?? 0), 0) / Math.max(1, firstHalf.length);
  const secondAvg =
    secondHalf.reduce((s, a) => s + (a.userConfidence ?? 0), 0) / Math.max(1, secondHalf.length);
  const trendDelta = secondAvg - firstAvg;
  const confidenceTrend =
    trendDelta >= 0.1 ? 'rising' : trendDelta <= -0.1 ? 'falling' : 'stable';

  return {
    sampleCount: rated.length,
    averageUserConfidence: Number(avgConf.toFixed(3)),
    measuredAccuracy: Number(accuracy.toFixed(3)),
    calibrationStatus,
    confidenceTrend,
  };
}

/* -------------------------------------------------------------------------- */
/* 3. KNOWLEDGE GAP MEMORY                                                    */
/* -------------------------------------------------------------------------- */

export interface RecordKnowledgeGapInput {
  sourceTopicId: string;
  subjectId?: string;
  prerequisiteTopicId?: string;
  kind: KnowledgeGapKind;
  description: string;
  evidenceRef: string;
}

export function recordKnowledgeGap(
  store: UnifiedMemoryStore,
  input: RecordKnowledgeGapInput,
  nowIso = new Date().toISOString()
): KnowledgeGapRecord {
  const slice = ensureMetacognitiveSlice(store);
  const gapId = `gap_${hashShort(`${input.sourceTopicId}:${input.kind}:${input.description.toLowerCase()}`)}`;
  const existing = slice.knowledgeGaps[gapId];

  if (existing) {
    if (!existing.evidenceRefs.includes(input.evidenceRef)) {
      existing.evidenceRefs.push(input.evidenceRef);
    }
    existing.resolved = false;
    existing.updatedAt = nowIso;
    bump(store, nowIso);
    return existing;
  }

  const gap: KnowledgeGapRecord = {
    gapId,
    sourceTopicId: input.sourceTopicId,
    subjectId: input.subjectId,
    prerequisiteTopicId: input.prerequisiteTopicId,
    kind: input.kind,
    description: input.description.trim(),
    evidenceRefs: [input.evidenceRef],
    resolved: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  slice.knowledgeGaps[gapId] = gap;
  bump(store, nowIso);
  return gap;
}

export function resolveKnowledgeGap(
  store: UnifiedMemoryStore,
  gapId: string,
  nowIso = new Date().toISOString()
): KnowledgeGapRecord | null {
  const slice = ensureMetacognitiveSlice(store);
  const gap = slice.knowledgeGaps[gapId];
  if (!gap) return null;
  gap.resolved = true;
  gap.updatedAt = nowIso;
  bump(store, nowIso);
  return gap;
}

/* -------------------------------------------------------------------------- */
/* 4. FALSE MASTERY DETECTION                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Detects false mastery patterns for a topic without concluding forgetting from a single failure.
 */
export function detectFalseMasterySignals(
  store: UnifiedMemoryStore,
  sourceTopicId: string,
  nowIso = new Date().toISOString()
): FalseMasterySignal[] {
  const slice = ensureMetacognitiveSlice(store);
  const topicAttempts = slice.attempts.filter((a) => a.sourceTopicId === sourceTopicId);
  if (topicAttempts.length < 2) return [];

  const detected: FalseMasterySignal[] = [];

  const registerSignal = (
    patternKind: FalseMasteryPatternKind,
    explanation: string,
    evidenceRefs: string[]
  ) => {
    const signalId = `fm_${hashShort(`${sourceTopicId}:${patternKind}`)}`;
    const signal: FalseMasterySignal = {
      signalId,
      sourceTopicId,
      patternKind,
      explanation,
      evidenceRefs,
      detectedAt: nowIso,
    };
    slice.falseMasterySignals[signalId] = signal;
    detected.push(signal);
  };

  // 1. High confidence (>= 0.7) with repeated poor performance (>= 2 failures)
  const overconfidentFails = topicAttempts.filter(
    (a) => (a.userConfidence ?? 0) >= 0.7 && !a.actualCorrectness
  );
  if (overconfidentFails.length >= 2) {
    registerSignal(
      'high_confidence_poor_performance',
      `Reported high confidence on ${overconfidentFails.length} failed attempts in ${sourceTopicId}.`,
      overconfidentFails.map((a) => a.attemptId)
    );
  }

  // 2. Recognition strong, independent recall weak
  const recognitionPass = topicAttempts.filter(
    (a) => a.attemptMode === 'recognition' && a.actualCorrectness
  );
  const recallFail = topicAttempts.filter(
    (a) => a.attemptMode === 'independent_recall' && !a.actualCorrectness
  );
  if (recognitionPass.length >= 1 && recallFail.length >= 1) {
    registerSignal(
      'recognition_without_recall',
      `Recognition succeeded (${recognitionPass.length}x) while independent recall failed (${recallFail.length}x).`,
      [...recognitionPass, ...recallFail].map((a) => a.attemptId)
    );
  }

  // 3. Familiar examples solved, new variations fail
  const standardPass = topicAttempts.filter(
    (a) => a.attemptMode === 'standard' && a.actualCorrectness
  );
  const variationFail = topicAttempts.filter(
    (a) => a.attemptMode === 'variation' && !a.actualCorrectness
  );
  if (standardPass.length >= 1 && variationFail.length >= 1) {
    registerSignal(
      'familiar_only_fragility',
      `Familiar problems solved (${standardPass.length}x) but new variations failed (${variationFail.length}x).`,
      [...standardPass, ...variationFail].map((a) => a.attemptId)
    );
  }

  // 4. Immediate correctness weakens during delayed testing
  const immediatePass = topicAttempts.filter(
    (a) => (a.attemptMode === 'standard' || a.attemptMode === 'recognition') && a.actualCorrectness
  );
  const delayedFail = topicAttempts.filter(
    (a) => a.attemptMode === 'delayed_recall' && !a.actualCorrectness
  );
  if (immediatePass.length >= 1 && delayedFail.length >= 1) {
    registerSignal(
      'immediate_only_decay',
      `Immediate check passed (${immediatePass.length}x) but delayed recall failed (${delayedFail.length}x).`,
      [...immediatePass, ...delayedFail].map((a) => a.attemptId)
    );
  }

  return detected;
}

/* -------------------------------------------------------------------------- */
/* 5. MISSION ENGINE INTEGRATION & VISUALIZATION SUMMARY                      */
/* -------------------------------------------------------------------------- */

/**
 * Produces strictly read-only metacognitive mission advisories respecting Study OS eligibility.
 * Never marks topics complete, reduces rank, overrides sequence, or mutates cursors.
 */
export function buildMetacognitiveMissionAdvisories(
  store: UnifiedMemoryStore,
  options: { eligibleTopicIds?: string[] } = {}
): MetacognitiveMissionAdvisory[] {
  const slice = ensureMetacognitiveSlice(store);
  const eligibleSet = options.eligibleTopicIds ? new Set(options.eligibleTopicIds) : null;
  const advisories: MetacognitiveMissionAdvisory[] = [];

  const isEligible = (topicId: string) => !eligibleSet || eligibleSet.has(topicId);

  for (const sig of Object.values(slice.falseMasterySignals)) {
    if (!isEligible(sig.sourceTopicId)) continue;
    const actionType: MetacognitiveMissionAdvisory['actionType'] =
      sig.patternKind === 'recognition_without_recall'
        ? 'independent_recall'
        : sig.patternKind === 'familiar_only_fragility'
        ? 'variation_practice'
        : sig.patternKind === 'immediate_only_decay'
        ? 'delayed_verification'
        : 'targeted_revision';

    advisories.push({
      advisoryId: `adv_${sig.signalId}`,
      sourceTopicId: sig.sourceTopicId,
      actionType,
      reason: sig.explanation,
      evidenceRefs: [...sig.evidenceRefs],
      canMarkTopicComplete: false,
      canReduceUserRank: false,
      canMutateRotationCursor: false,
      canOverrideStudySequence: false,
    });
  }

  for (const gap of Object.values(slice.knowledgeGaps)) {
    if (gap.resolved || !isEligible(gap.sourceTopicId)) continue;
    const actionType: MetacognitiveMissionAdvisory['actionType'] =
      gap.kind === 'weak_prerequisite'
        ? 'prerequisite_review'
        : gap.kind === 'awaiting_verification'
        ? 'delayed_verification'
        : 'targeted_revision';

    advisories.push({
      advisoryId: `adv_${gap.gapId}`,
      sourceTopicId: gap.sourceTopicId,
      actionType,
      reason: gap.description,
      evidenceRefs: [...gap.evidenceRefs],
      canMarkTopicComplete: false,
      canReduceUserRank: false,
      canMutateRotationCursor: false,
      canOverrideStudySequence: false,
    });
  }

  return advisories;
}

export interface MetacognitiveDashboardSummary {
  calibration: ConfidenceCalibrationSummary;
  stateCounts: Record<MetacognitiveKnowledgeState, number>;
  uncertainConcepts: ConceptMetacognitiveStateRecord[];
  openKnowledgeGaps: KnowledgeGapRecord[];
  falseMasterySignals: FalseMasterySignal[];
  delayedRecallPassRate: number | null;
}

export function getMetacognitiveDashboardSummary(
  store: UnifiedMemoryStore
): MetacognitiveDashboardSummary {
  const slice = ensureMetacognitiveSlice(store);
  const stateCounts: Record<MetacognitiveKnowledgeState, number> = {
    not_encountered: 0,
    introduced: 0,
    learning: 0,
    practicing: 0,
    uncertain: 0,
    recall_verified: 0,
    mastery_provisional: 0,
    mastery_sustained: 0,
  };

  const uncertainConcepts: ConceptMetacognitiveStateRecord[] = [];
  for (const cs of Object.values(slice.conceptStates)) {
    stateCounts[cs.state] += 1;
    if (cs.state === 'uncertain') {
      uncertainConcepts.push(cs);
    }
  }

  const delayedAttempts = slice.attempts.filter((a) => a.attemptMode === 'delayed_recall');
  const delayedRecallPassRate =
    delayedAttempts.length > 0
      ? Number(
          (delayedAttempts.filter((a) => a.actualCorrectness).length / delayedAttempts.length).toFixed(
            3
          )
        )
      : null;

  return {
    calibration: evaluateConfidenceCalibration(store),
    stateCounts,
    uncertainConcepts,
    openKnowledgeGaps: Object.values(slice.knowledgeGaps).filter((g) => !g.resolved),
    falseMasterySignals: Object.values(slice.falseMasterySignals),
    delayedRecallPassRate,
  };
}
