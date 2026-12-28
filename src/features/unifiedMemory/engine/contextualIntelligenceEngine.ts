import type {
  BehaviourPatternRecord,
  ContextualPreference,
  CrossMemoryLink,
  CrossMemorySourceKind,
  DecisionContextRecord,
  ErrorFingerprintRecord,
  MistakeErrorNature,
  NearMissRecord,
  PersonalBoundary,
  PersonalBoundaryKind,
  PersonalChangeDetectionResult,
  PreferenceContextScope,
  SafeMemoryRecommendation,
  SuccessMemoryCategory,
  SuccessMemoryRecord,
  UnifiedMemoryStore,
} from '../types/memoryIntelligence.types.ts';

function nextId(prefix: string, seed: string): string {
  const clean = seed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return `${prefix}:${clean || 'item'}`;
}

function hashShort(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function ensureStoreExtensions(store: UnifiedMemoryStore): UnifiedMemoryStore {
  if (!store.contextualPreferences) store.contextualPreferences = {};
  if (!store.personalBoundaries) store.personalBoundaries = {};
  if (!store.decisionMemories) store.decisionMemories = {};
  if (!store.successMemories) store.successMemories = {};
  if (!store.behaviourPatterns) store.behaviourPatterns = {};
  if (!store.crossMemoryLinks) store.crossMemoryLinks = [];
  if (!store.mistakeContexts) {
    store.mistakeContexts = { fingerprints: {}, nearMisses: [] };
  }
  return store;
}

function bumpStore(store: UnifiedMemoryStore, nowIso: string): void {
  store.version += 1;
  store.updatedAt = nowIso;
}

/* -------------------------------------------------------------------------- */
/* 1. ADVANCED MISTAKE CONTEXT                                                */
/* -------------------------------------------------------------------------- */

export interface BuildErrorFingerprintInput {
  errorNature: MistakeErrorNature;
  subjectId?: string;
  topicId?: string;
  observedAnswer: string;
  rootCause: string;
  questionRef?: string;
  attemptRef?: string;
}

/**
 * Builds or updates a context-aware error fingerprint.
 * Similar incorrect answers with different root causes or error natures never auto-merge.
 */
export function buildErrorFingerprint(
  store: UnifiedMemoryStore,
  input: BuildErrorFingerprintInput,
  nowIso = new Date().toISOString()
): ErrorFingerprintRecord {
  ensureStoreExtensions(store);
  const answerKey = input.observedAnswer.trim().toLowerCase();
  const rootKey = input.rootCause.trim().toLowerCase();
  const scopeKey = `${input.subjectId || 'general'}:${input.topicId || 'general'}`;
  const fullSignature = `${scopeKey}|${input.errorNature}|${answerKey}|${rootKey}`;
  const fingerprintId = `fp_${hashShort(fullSignature)}`;

  const existing = store.mistakeContexts!.fingerprints[fingerprintId];
  if (existing) {
    existing.occurrenceCount += 1;
    existing.lastSeenAt = nowIso;
    if (input.questionRef) existing.questionRef = input.questionRef;
    if (input.attemptRef) existing.attemptRef = input.attemptRef;
    bumpStore(store, nowIso);
    return existing;
  }

  // Track collision-safe keys when another fingerprint shares the same observed answer
  const collisionKey = `${scopeKey}|${answerKey}`;
  const collisionSafeKeys = [collisionKey];
  for (const fp of Object.values(store.mistakeContexts!.fingerprints)) {
    if (fp.collisionSafeKeys.includes(collisionKey) && !fp.collisionSafeKeys.includes(fingerprintId)) {
      fp.collisionSafeKeys.push(fingerprintId);
      if (fp.collisionSafeKeys.length > 50) {
        fp.collisionSafeKeys = fp.collisionSafeKeys.slice(-50);
      }
    }
  }

  const created: ErrorFingerprintRecord = {
    fingerprintId,
    signature: fullSignature,
    errorNature: input.errorNature,
    subjectId: input.subjectId,
    topicId: input.topicId,
    rootCause: input.rootCause.trim(),
    questionRef: input.questionRef,
    attemptRef: input.attemptRef,
    occurrenceCount: 1,
    firstSeenAt: nowIso,
    lastSeenAt: nowIso,
    collisionSafeKeys,
    failedStrategyIds: [],
    delayedVerificationStatus: 'pending',
    independentPracticeCount: 0,
  };

  store.mistakeContexts!.fingerprints[fingerprintId] = created;
  bumpStore(store, nowIso);
  return created;
}

export interface RecordNearMissInput {
  topicId?: string;
  subjectId?: string;
  questionRef?: string;
  attemptRef?: string;
  selfCorrected: boolean;
  errorNature: MistakeErrorNature;
  note?: string;
}

/**
 * Records a near-miss or self-corrected attempt without creating a permanent negative classification.
 */
export function recordNearMissOrSelfCorrected(
  store: UnifiedMemoryStore,
  input: RecordNearMissInput,
  nowIso = new Date().toISOString()
): NearMissRecord {
  ensureStoreExtensions(store);
  const record: NearMissRecord = {
    nearMissId: `nm_${hashShort(`${input.topicId || 't'}_${input.questionRef || 'q'}_${nowIso}`)}`,
    topicId: input.topicId,
    subjectId: input.subjectId,
    questionRef: input.questionRef,
    attemptRef: input.attemptRef,
    selfCorrected: input.selfCorrected,
    errorNature: input.errorNature,
    note: input.note,
    recordedAt: nowIso,
  };
  store.mistakeContexts!.nearMisses.push(record);
  if (store.mistakeContexts!.nearMisses.length > 200) {
    store.mistakeContexts!.nearMisses = store.mistakeContexts!.nearMisses.slice(-200);
  }
  bumpStore(store, nowIso);
  return record;
}

/**
 * Schedules delayed verification for a mistake fingerprint.
 * Immediate correction alone does not count as long-term mastery.
 */
export function scheduleDelayedMistakeVerification(
  store: UnifiedMemoryStore,
  fingerprintId: string,
  delayHours = 48,
  nowIso = new Date().toISOString()
): ErrorFingerprintRecord | null {
  ensureStoreExtensions(store);
  const fp = store.mistakeContexts!.fingerprints[fingerprintId];
  if (!fp) return null;
  const dueMs = new Date(nowIso).getTime() + Math.max(1, delayHours) * 3600 * 1000;
  fp.delayedVerificationStatus = 'scheduled';
  fp.delayedVerificationDueAt = new Date(dueMs).toISOString();
  bumpStore(store, nowIso);
  return fp;
}

/**
 * Evaluates an independent practice attempt for delayed verification.
 * Attempts before `delayedVerificationDueAt` do not mark long-term mastery.
 */
export function recordDelayedVerificationPractice(
  store: UnifiedMemoryStore,
  fingerprintId: string,
  succeeded: boolean,
  isIndependentPractice: boolean,
  nowIso = new Date().toISOString()
): ErrorFingerprintRecord | null {
  ensureStoreExtensions(store);
  const fp = store.mistakeContexts!.fingerprints[fingerprintId];
  if (!fp) return null;

  if (!isIndependentPractice) {
    // Immediate/assisted correction cannot mark delayed mastery
    bumpStore(store, nowIso);
    return fp;
  }

  fp.independentPracticeCount += 1;
  const dueMs = fp.delayedVerificationDueAt ? new Date(fp.delayedVerificationDueAt).getTime() : 0;
  const nowMs = new Date(nowIso).getTime();

  if (!succeeded) {
    fp.delayedVerificationStatus = 'failed';
  } else if (nowMs >= dueMs) {
    fp.delayedVerificationStatus = 'passed';
  }
  bumpStore(store, nowIso);
  return fp;
}

/**
 * Tracks a correction strategy that failed for this error fingerprint so it is not blindly repeated.
 */
export function trackFailedCorrectionStrategy(
  store: UnifiedMemoryStore,
  fingerprintId: string,
  strategyId: string,
  nowIso = new Date().toISOString()
): ErrorFingerprintRecord | null {
  ensureStoreExtensions(store);
  const fp = store.mistakeContexts!.fingerprints[fingerprintId];
  if (!fp) return null;
  if (!fp.failedStrategyIds.includes(strategyId)) {
    fp.failedStrategyIds.push(strategyId);
    if (fp.failedStrategyIds.length > 50) {
      fp.failedStrategyIds = fp.failedStrategyIds.slice(-50);
    }
  }
  bumpStore(store, nowIso);
  return fp;
}

export interface BalancedMistakeRevisionItem {
  fingerprintId: string;
  topicId?: string;
  subjectId?: string;
  errorNature: MistakeErrorNature;
  priorityScore: number;
  avoidStrategyIds: string[];
  reason: string;
}

/**
 * Prioritizes mistakes by evidence and enforces per-topic and total caps
 * so no single mistake or topic can dominate Study OS revisions.
 */
export function scheduleBalancedMistakeRevisions(
  store: UnifiedMemoryStore,
  options: { maxTotal?: number; maxPerTopic?: number } = {}
): BalancedMistakeRevisionItem[] {
  ensureStoreExtensions(store);
  const maxTotal = Math.max(1, options.maxTotal ?? 5);
  const maxPerTopic = Math.max(1, options.maxPerTopic ?? 2);

  const natureWeight: Record<MistakeErrorNature, number> = {
    conceptual: 30,
    application: 25,
    calculation: 18,
    recall: 15,
    careless: 8,
  };

  const candidates = Object.values(store.mistakeContexts!.fingerprints)
    .filter((fp) => fp.delayedVerificationStatus !== 'passed')
    .map((fp) => {
      const recurrenceBoost = Math.min(40, fp.occurrenceCount * 10);
      const failureBoost = fp.failedStrategyIds.length * 6;
      const singleCarelessPenalty = fp.occurrenceCount === 1 && fp.errorNature === 'careless' ? -6 : 0;
      const priorityScore = Math.max(
        1,
        natureWeight[fp.errorNature] + recurrenceBoost + failureBoost + singleCarelessPenalty
      );
      return {
        fingerprintId: fp.fingerprintId,
        topicId: fp.topicId,
        subjectId: fp.subjectId,
        errorNature: fp.errorNature,
        priorityScore,
        avoidStrategyIds: [...fp.failedStrategyIds],
        reason: `${fp.errorNature} (${fp.occurrenceCount}x${fp.failedStrategyIds.length > 0 ? `, ${fp.failedStrategyIds.length} failed strategy` : ''})`,
      };
    })
    .sort((a, b) => b.priorityScore - a.priorityScore || a.fingerprintId.localeCompare(b.fingerprintId));

  const perTopicCount: Record<string, number> = {};
  const selected: BalancedMistakeRevisionItem[] = [];

  for (const item of candidates) {
    if (selected.length >= maxTotal) break;
    const topicKey = item.topicId || '__unscoped__';
    const count = perTopicCount[topicKey] || 0;
    if (count >= maxPerTopic) continue;
    perTopicCount[topicKey] = count + 1;
    selected.push(item);
  }

  return selected;
}

/* -------------------------------------------------------------------------- */
/* 2. CONTEXTUAL PERSONAL PREFERENCES                                         */
/* -------------------------------------------------------------------------- */

export interface SetContextualPreferenceInput {
  key: string;
  value: string | number | boolean;
  scope: PreferenceContextScope;
  origin: 'explicit' | 'inferred';
  confirmationStatus: 'confirmed' | 'unconfirmed' | 'rejected';
  priority?: number;
  effectiveFrom?: string;
  effectiveUntil?: string;
  globalPromotionJustified?: boolean;
}

/**
 * Sets a context-scoped personal preference.
 * Inferred or unconfirmed preferences cannot be promoted to `global` without explicit justification.
 */
export function setContextualPreference(
  store: UnifiedMemoryStore,
  input: SetContextualPreferenceInput,
  nowIso = new Date().toISOString()
): ContextualPreference {
  ensureStoreExtensions(store);
  const canBeGlobal =
    input.scope !== 'global' ||
    (input.origin === 'explicit' && input.confirmationStatus === 'confirmed') ||
    input.globalPromotionJustified === true;

  const effectiveScope: PreferenceContextScope = canBeGlobal ? input.scope : 'focus_mode';
  const preferenceId = `cp_${effectiveScope}_${nextId('k', input.key)}`;

  const record: ContextualPreference = {
    preferenceId,
    key: input.key,
    value: input.value,
    scope: effectiveScope,
    origin: input.origin,
    confirmationStatus: input.confirmationStatus,
    priority: input.priority ?? (input.origin === 'explicit' ? 80 : 40),
    effectiveFrom: input.effectiveFrom ?? nowIso,
    effectiveUntil: input.effectiveUntil,
    lastVerifiedAt: nowIso,
    globalPromotionJustified: canBeGlobal ? input.globalPromotionJustified : false,
  };

  store.contextualPreferences![preferenceId] = record;
  bumpStore(store, nowIso);
  return record;
}

/**
 * Resolves active preferences for a specific context scope without leaking other context scopes.
 */
export function resolveContextualPreferences(
  store: UnifiedMemoryStore,
  context: { scope: PreferenceContextScope; nowIso?: string }
): ContextualPreference[] {
  ensureStoreExtensions(store);
  const nowMs = new Date(context.nowIso ?? new Date().toISOString()).getTime();

  return Object.values(store.contextualPreferences!)
    .filter((pref) => {
      if (pref.confirmationStatus === 'rejected') return false;
      if (pref.scope !== context.scope && pref.scope !== 'global') return false;
      const fromMs = new Date(pref.effectiveFrom).getTime();
      if (nowMs < fromMs) return false;
      if (pref.effectiveUntil && nowMs > new Date(pref.effectiveUntil).getTime()) return false;
      return true;
    })
    .sort((a, b) => {
      // Scope-specific beats global, explicit beats inferred, confirmed beats unconfirmed
      const scopeMatchA = a.scope === context.scope ? 1 : 0;
      const scopeMatchB = b.scope === context.scope ? 1 : 0;
      if (scopeMatchA !== scopeMatchB) return scopeMatchB - scopeMatchA;
      if (a.origin !== b.origin) return a.origin === 'explicit' ? -1 : 1;
      if (a.confirmationStatus !== b.confirmationStatus) {
        return a.confirmationStatus === 'confirmed' ? -1 : 1;
      }
      return b.priority - a.priority;
    });
}

/* -------------------------------------------------------------------------- */
/* 3. PERSONAL BOUNDARIES                                                     */
/* -------------------------------------------------------------------------- */

export interface SetPersonalBoundaryInput {
  kind: PersonalBoundaryKind;
  label: string;
  rule: string;
  hardBoundary?: boolean;
  startHour?: number;
  endHour?: number;
  blockedValues?: string[];
}

export function setPersonalBoundary(
  store: UnifiedMemoryStore,
  input: SetPersonalBoundaryInput,
  nowIso = new Date().toISOString()
): PersonalBoundary {
  ensureStoreExtensions(store);
  const boundaryId = `bnd_${input.kind}_${hashShort(input.label + input.rule)}`;
  const boundary: PersonalBoundary = {
    boundaryId,
    kind: input.kind,
    label: input.label,
    rule: input.rule,
    hardBoundary: input.hardBoundary ?? true,
    active: true,
    startHour: input.startHour,
    endHour: input.endHour,
    blockedValues: input.blockedValues ? [...input.blockedValues] : undefined,
    createdAt: store.personalBoundaries![boundaryId]?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };
  store.personalBoundaries![boundaryId] = boundary;
  bumpStore(store, nowIso);
  return boundary;
}

export interface BoundaryEvaluationCandidate {
  hour?: number;
  notificationType?: string;
  recommendationStyle?: string;
  activityKey?: string;
  interactionCountToday?: number;
}

/**
 * Evaluates whether a candidate action or recommendation respects all active Personal Boundaries.
 * Hard boundaries cannot be overridden by inferred preferences or AI recommendations.
 */
export function enforcePersonalBoundaries(
  store: UnifiedMemoryStore,
  candidate: BoundaryEvaluationCandidate
): { allowed: boolean; violatedBoundaries: PersonalBoundary[]; respectedBoundaryIds: string[] } {
  ensureStoreExtensions(store);
  const violated: PersonalBoundary[] = [];
  const respectedIds: string[] = [];

  for (const boundary of Object.values(store.personalBoundaries!)) {
    if (!boundary.active) continue;
    let isViolated = false;

    if (
      boundary.kind === 'dnd_period' &&
      typeof candidate.hour === 'number' &&
      typeof boundary.startHour === 'number' &&
      typeof boundary.endHour === 'number'
    ) {
      if (boundary.startHour <= boundary.endHour) {
        isViolated = candidate.hour >= boundary.startHour && candidate.hour < boundary.endHour;
      } else {
        // Overnight window (e.g. 22 to 7)
        isViolated = candidate.hour >= boundary.startHour || candidate.hour < boundary.endHour;
      }
    } else if (
      boundary.kind === 'unwanted_notification' &&
      candidate.notificationType &&
      boundary.blockedValues?.includes(candidate.notificationType)
    ) {
      isViolated = true;
    } else if (
      boundary.kind === 'rejected_recommendation_style' &&
      candidate.recommendationStyle &&
      boundary.blockedValues?.includes(candidate.recommendationStyle)
    ) {
      isViolated = true;
    } else if (
      boundary.kind === 'excluded_activity' &&
      candidate.activityKey &&
      boundary.blockedValues?.includes(candidate.activityKey)
    ) {
      isViolated = true;
    } else if (
      boundary.kind === 'interaction_limit' &&
      typeof candidate.interactionCountToday === 'number' &&
      boundary.blockedValues?.[0]
    ) {
      const maxAllowed = Number(boundary.blockedValues[0]);
      if (Number.isFinite(maxAllowed) && candidate.interactionCountToday >= maxAllowed) {
        isViolated = true;
      }
    }

    if (isViolated) {
      violated.push(boundary);
    } else {
      respectedIds.push(boundary.boundaryId);
    }
  }

  return {
    allowed: violated.length === 0,
    violatedBoundaries: violated,
    respectedBoundaryIds: respectedIds,
  };
}

/* -------------------------------------------------------------------------- */
/* 4. DECISION CONTEXT MEMORY                                                 */
/* -------------------------------------------------------------------------- */

export interface RecordDecisionContextInput {
  decisionId?: string;
  decision: string;
  userRationale?: string;
  relatedGoalId?: string;
  effectiveDate?: string;
  historicalContext?: string;
}

/**
 * Records a user decision and its user-provided rationale. Never invents rationales.
 */
export function recordDecisionContext(
  store: UnifiedMemoryStore,
  input: RecordDecisionContextInput,
  nowIso = new Date().toISOString()
): DecisionContextRecord {
  ensureStoreExtensions(store);
  const decisionId = input.decisionId ?? `dec_${hashShort(input.decision + nowIso)}`;
  const record: DecisionContextRecord = {
    decisionId,
    decision: input.decision.trim(),
    userRationale: (input.userRationale ?? '').trim(),
    relatedGoalId: input.relatedGoalId,
    effectiveDate: input.effectiveDate ?? nowIso,
    status: 'active',
    historicalContext: input.historicalContext,
    changes: [],
  };
  store.decisionMemories![decisionId] = record;
  bumpStore(store, nowIso);
  return record;
}

export function updateDecisionStatus(
  store: UnifiedMemoryStore,
  decisionId: string,
  nextStatus: DecisionContextRecord['status'],
  userNote?: string,
  nowIso = new Date().toISOString()
): DecisionContextRecord | null {
  ensureStoreExtensions(store);
  const record = store.decisionMemories![decisionId];
  if (!record) return null;
  record.changes.push({
    changedAt: nowIso,
    previousStatus: record.status,
    nextStatus,
    userNote,
  });
  if (record.changes.length > 50) {
    record.changes = record.changes.slice(-50);
  }
  record.status = nextStatus;
  bumpStore(store, nowIso);
  return record;
}

/* -------------------------------------------------------------------------- */
/* 5. SUCCESS MEMORY                                                          */
/* -------------------------------------------------------------------------- */

export interface RecordSuccessEvidenceInput {
  category: SuccessMemoryCategory;
  title: string;
  strategyKey: string;
  evidenceRef: string;
  userApproved?: boolean;
}

/**
 * Records a verified success and distinguishes a one-time success from a repeatable pattern.
 */
export function recordSuccessEvidence(
  store: UnifiedMemoryStore,
  input: RecordSuccessEvidenceInput,
  nowIso = new Date().toISOString()
): SuccessMemoryRecord {
  ensureStoreExtensions(store);
  const successId = `suc_${input.category}_${nextId('s', input.strategyKey)}`;
  const existing = store.successMemories![successId];

  if (existing) {
    if (!existing.evidenceRefs.includes(input.evidenceRef)) {
      existing.evidenceRefs.push(input.evidenceRef);
      if (existing.evidenceRefs.length > 100) {
        existing.evidenceRefs = existing.evidenceRefs.slice(-100);
      }
      existing.verifiedCount += 1;
    }
    if (existing.verifiedCount >= 2) {
      existing.maturity = 'repeatable_pattern';
    }
    if (input.userApproved !== undefined) {
      existing.userApproved = input.userApproved;
    }
    existing.lastSucceededAt = nowIso;
    existing.active = true;
    bumpStore(store, nowIso);
    return existing;
  }

  const created: SuccessMemoryRecord = {
    successId,
    category: input.category,
    title: input.title,
    strategyKey: input.strategyKey,
    maturity: 'one_time_success',
    verifiedCount: 1,
    evidenceRefs: [input.evidenceRef],
    userApproved: input.userApproved ?? false,
    firstSucceededAt: nowIso,
    lastSucceededAt: nowIso,
    active: true,
  };
  store.successMemories![successId] = created;
  bumpStore(store, nowIso);
  return created;
}

/* -------------------------------------------------------------------------- */
/* 6. BEHAVIOUR PATTERN & PERSONAL CHANGE DETECTION                           */
/* -------------------------------------------------------------------------- */

const FORBIDDEN_PERSONALITY_LABELS = [
  'lazy',
  'procrastinator',
  'anxious',
  'unmotivated',
  'neurotic',
  'adhd',
  'depressed',
  'perfectionist',
  'impulsive',
];

export interface BehaviourObservationInput {
  patternKey: string;
  description: string;
  domain: BehaviourPatternRecord['domain'];
  eventRef: string;
  observedAt: string;
}

/**
 * Detects repeated behaviour patterns across sufficient history.
 * Marks correlationOnly=true, blocks personality/psychological labels, and flags stale patterns.
 */
export function detectBehaviourPatterns(
  store: UnifiedMemoryStore,
  observations: BehaviourObservationInput[],
  options: { minSampleSize?: number; staleAfterDays?: number } = {},
  nowIso = new Date().toISOString()
): BehaviourPatternRecord[] {
  ensureStoreExtensions(store);
  const minSampleSize = Math.max(2, options.minSampleSize ?? 3);
  const staleAfterMs = Math.max(1, options.staleAfterDays ?? 21) * 24 * 3600 * 1000;
  const nowMs = new Date(nowIso).getTime();

  const grouped = new Map<string, BehaviourObservationInput[]>();
  for (const obs of observations) {
    const list = grouped.get(obs.patternKey) ?? [];
    list.push(obs);
    grouped.set(obs.patternKey, list);
  }

  for (const [patternKey, group] of grouped.entries()) {
    const uniqueRefs = Array.from(new Set(group.map((g) => g.eventRef)));
    if (uniqueRefs.length < minSampleSize) continue;

    const patternId = `pat_${nextId('p', patternKey)}`;
    const existing = store.behaviourPatterns![patternId];
    if (existing && (existing.status === 'rejected' || existing.status === 'corrected')) {
      continue;
    }

    const rawDesc = group[group.length - 1].description;
    const lowered = rawDesc.toLowerCase();
    const containsLabel = FORBIDDEN_PERSONALITY_LABELS.some((label) => lowered.includes(label));
    const safeDesc = containsLabel
      ? `Observed activity timing/sequence pattern for ${group[0].domain}`
      : rawDesc;

    const sortedDates = group.map((g) => g.observedAt).sort();
    const lastObservedAt = sortedDates[sortedDates.length - 1];
    const isStale = nowMs - new Date(lastObservedAt).getTime() > staleAfterMs;
    const confidence = Math.min(0.95, Number((0.45 + uniqueRefs.length * 0.1).toFixed(2)));

    store.behaviourPatterns![patternId] = {
      patternId,
      description: safeDesc,
      domain: group[0].domain,
      supportingEventRefs: uniqueRefs,
      sampleSize: uniqueRefs.length,
      confidence,
      correlationOnly: true,
      status: isStale ? 'stale' : 'active',
      detectedAt: existing?.detectedAt ?? nowIso,
      lastObservedAt,
    };
  }

  // Also mark any existing active patterns stale if past window
  for (const pat of Object.values(store.behaviourPatterns!)) {
    if (pat.status === 'active' && nowMs - new Date(pat.lastObservedAt).getTime() > staleAfterMs) {
      pat.status = 'stale';
    }
  }

  bumpStore(store, nowIso);
  return Object.values(store.behaviourPatterns!);
}

export function respondToBehaviourPattern(
  store: UnifiedMemoryStore,
  patternId: string,
  action: 'reject' | 'correct',
  correctionNote?: string,
  nowIso = new Date().toISOString()
): BehaviourPatternRecord | null {
  ensureStoreExtensions(store);
  const pat = store.behaviourPatterns![patternId];
  if (!pat) return null;
  pat.status = action === 'reject' ? 'rejected' : 'corrected';
  if (correctionNote) {
    pat.userCorrectionNote = correctionNote.trim();
  }
  bumpStore(store, nowIso);
  return pat;
}

export interface PersonalChangeInput {
  fieldKey: string;
  previousValue: unknown;
  observedValue: unknown;
  explicitUserInstruction?: boolean;
  sampleCount?: number;
  conflictsWithExisting?: boolean;
}

/**
 * Evaluates a detected personal goal/preference change.
 * Ambiguous or conflicting changes require user confirmation and preserve history.
 */
export function detectPersonalChange(
  store: UnifiedMemoryStore,
  input: PersonalChangeInput,
  nowIso = new Date().toISOString()
): PersonalChangeDetectionResult {
  ensureStoreExtensions(store);
  const sampleCount = input.sampleCount ?? 1;
  const ambiguous =
    !input.explicitUserInstruction && (Boolean(input.conflictsWithExisting) || sampleCount < 3);

  const applied = !ambiguous;
  if (applied) {
    const prefId = `cp_change_${nextId('k', input.fieldKey)}`;
    store.contextualPreferences![prefId] = {
      preferenceId: prefId,
      key: input.fieldKey,
      value: input.observedValue as string | number | boolean,
      scope: 'global',
      origin: input.explicitUserInstruction ? 'explicit' : 'inferred',
      confirmationStatus: input.explicitUserInstruction ? 'confirmed' : 'unconfirmed',
      priority: input.explicitUserInstruction ? 90 : 50,
      effectiveFrom: nowIso,
      lastVerifiedAt: nowIso,
      globalPromotionJustified: Boolean(input.explicitUserInstruction),
    };
  }

  bumpStore(store, nowIso);
  return {
    changeId: `chg_${hashShort(`${input.fieldKey}_${nowIso}`)}`,
    fieldKey: input.fieldKey,
    previousValue: input.previousValue,
    observedValue: input.observedValue,
    ambiguous,
    requiresUserConfirmation: ambiguous,
    applied,
    reason: applied
      ? input.explicitUserInstruction
        ? 'Applied explicit user instruction'
        : 'Applied unambiguous sustained change'
      : 'Ambiguous or conflicting change requires explicit user confirmation',
    detectedAt: nowIso,
  };
}

/* -------------------------------------------------------------------------- */
/* 7. CROSS-MEMORY INTELLIGENCE & RECOMMENDATION SAFETY                       */
/* -------------------------------------------------------------------------- */

export interface LinkCrossMemoryInput {
  fromKind: CrossMemorySourceKind;
  fromId: string;
  toKind: CrossMemorySourceKind;
  toId: string;
  relationship: CrossMemoryLink['relationship'];
  provenanceNote: string;
}

export function linkCrossMemoryRecords(
  store: UnifiedMemoryStore,
  input: LinkCrossMemoryInput,
  nowIso = new Date().toISOString()
): CrossMemoryLink {
  ensureStoreExtensions(store);
  const link: CrossMemoryLink = {
    linkId: `link_${hashShort(`${input.fromKind}:${input.fromId}->${input.toKind}:${input.toId}:${input.relationship}`)}`,
    fromKind: input.fromKind,
    fromId: input.fromId,
    toKind: input.toKind,
    toId: input.toId,
    relationship: input.relationship,
    provenanceNote: input.provenanceNote,
    createdAt: nowIso,
  };
  const exists = store.crossMemoryLinks!.some((l) => l.linkId === link.linkId);
  if (!exists) {
    store.crossMemoryLinks!.push(link);
    if (store.crossMemoryLinks!.length > 500) {
      store.crossMemoryLinks = store.crossMemoryLinks!.slice(-500);
    }
  }
  bumpStore(store, nowIso);
  return link;
}

/**
 * Builds explainable, boundary-respecting, read-only memory recommendations.
 * Never mutates source OS completion, rotation cursors, or rewards.
 */
export function buildSafeMemoryRecommendations(
  store: UnifiedMemoryStore,
  context: {
    scope: PreferenceContextScope;
    hour?: number;
    topicId?: string;
    recommendationStyle?: string;
    nowIso?: string;
  }
): SafeMemoryRecommendation[] {
  ensureStoreExtensions(store);
  const boundaryCheck = enforcePersonalBoundaries(store, {
    hour: context.hour,
    recommendationStyle: context.recommendationStyle,
  });

  if (!boundaryCheck.allowed) {
    return [];
  }

  const recommendations: SafeMemoryRecommendation[] = [];

  // 1. Repeatable success patterns (verified_fact)
  for (const suc of Object.values(store.successMemories!)) {
    if (!suc.active || suc.maturity !== 'repeatable_pattern') continue;
    const activityBlocked = !enforcePersonalBoundaries(store, {
      activityKey: suc.strategyKey,
    }).allowed;
    if (activityBlocked) continue;

    recommendations.push({
      recommendationId: `rec_${suc.successId}`,
      title: `Reuse proven ${suc.category.replace(/_/g, ' ')}: ${suc.title}`,
      suggestion: `Consider applying "${suc.title}", which succeeded ${suc.verifiedCount} times.`,
      epistemicStatus: 'verified_fact',
      evidenceSummary: `Verified ${suc.verifiedCount} times across ${suc.evidenceRefs.length} recorded outcomes.`,
      evidenceRefs: [...suc.evidenceRefs],
      respectedBoundaryIds: boundaryCheck.respectedBoundaryIds,
      isSuggestionOnly: true,
      canMutateSourceCompletion: false,
      canMutateRotationCursor: false,
      canAwardRewards: false,
    });
  }

  // 2. Balanced mistake revisions (excluding failed strategies)
  const revisions = scheduleBalancedMistakeRevisions(store, { maxTotal: 3, maxPerTopic: 1 });
  for (const rev of revisions) {
    if (context.topicId && rev.topicId && rev.topicId !== context.topicId) continue;
    recommendations.push({
      recommendationId: `rec_${rev.fingerprintId}`,
      title: `Targeted revision for ${rev.errorNature} error`,
      suggestion: `Schedule a short independent practice check (${rev.reason}).${rev.avoidStrategyIds.length > 0 ? ` Avoid failed strategies: ${rev.avoidStrategyIds.join(', ')}.` : ''}`,
      epistemicStatus: 'observed_pattern',
      evidenceSummary: `Based on mistake fingerprint ${rev.fingerprintId} (${rev.reason}).`,
      evidenceRefs: [rev.fingerprintId],
      respectedBoundaryIds: boundaryCheck.respectedBoundaryIds,
      isSuggestionOnly: true,
      canMutateSourceCompletion: false,
      canMutateRotationCursor: false,
      canAwardRewards: false,
    });
  }

  // 3. Active behaviour patterns marked explicitly as correlation-only hypotheses
  for (const pat of Object.values(store.behaviourPatterns!)) {
    if (pat.status !== 'active') continue;
    recommendations.push({
      recommendationId: `rec_${pat.patternId}`,
      title: `Pattern note (${pat.domain})`,
      suggestion: `${pat.description} (correlation observed across ${pat.sampleSize} events; confirm if helpful).`,
      epistemicStatus: 'hypothesis',
      evidenceSummary: `Observed correlation in ${pat.sampleSize} events (confidence ${pat.confidence}).`,
      evidenceRefs: [...pat.supportingEventRefs],
      respectedBoundaryIds: boundaryCheck.respectedBoundaryIds,
      isSuggestionOnly: true,
      canMutateSourceCompletion: false,
      canMutateRotationCursor: false,
      canAwardRewards: false,
    });
  }

  return recommendations;
}
