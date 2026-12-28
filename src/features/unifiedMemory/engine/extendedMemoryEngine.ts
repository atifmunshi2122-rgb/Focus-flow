import { enforcePersonalBoundaries } from './contextualIntelligenceEngine.ts';
import type {
  DecisionContextRecord,
  EpisodicMemoryEvent,
  ErrorFingerprintRecord,
  ExtendedMemoryLifecycleStatus,
  LearningConceptMemory,
  ProceduralMemoryRecord,
  ProceduralOrigin,
  ProspectiveMemoryRecord,
  ProspectiveMemoryState,
  ProspectiveTriggerKind,
  ReferenceMemoryRecord,
  ReferenceResourceType,
  RelationshipMemoryRecord,
  SemanticPreferenceMemory,
  SuccessMemoryRecord,
  TypedRelationshipKind,
  UnifiedMemoryStore,
  UnifiedSessionRetrievalResult,
} from '../types/memoryIntelligence.types.ts';

const MAX_RELATIONSHIPS = 250;
export const MAX_PROCEDURAL_VERSION_HISTORY = 25;
export const MAX_SUCCESSFUL_EXECUTION_REFS = 100;

function hashShort(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function ensureExtendedContainers(store: UnifiedMemoryStore): void {
  if (!store.proceduralMemories) store.proceduralMemories = {};
  if (!store.prospectiveMemories) store.prospectiveMemories = {};
  if (!store.relationshipMemories) store.relationshipMemories = {};
  if (!store.referenceMemories) store.referenceMemories = {};
  if (!store.deletedTombstones) store.deletedTombstones = {};
}

function bump(store: UnifiedMemoryStore, nowIso: string): void {
  store.version += 1;
  store.updatedAt = nowIso;
}

/* -------------------------------------------------------------------------- */
/* 1. PROCEDURAL MEMORY                                                       */
/* -------------------------------------------------------------------------- */

export interface UpsertProceduralMemoryInput {
  procedureId?: string;
  title: string;
  category: ProceduralMemoryRecord['category'];
  origin: ProceduralOrigin;
  steps: string[];
  preferredMethod?: string;
  relatedTopicOrProject?: string;
  provenance: string;
  changeNote?: string;
}

/**
 * Creates or updates a procedural workflow while preserving version history
 * and distinguishing user-defined from inferred procedures.
 */
export function upsertProceduralMemory(
  store: UnifiedMemoryStore,
  input: UpsertProceduralMemoryInput,
  nowIso = new Date().toISOString()
): ProceduralMemoryRecord {
  ensureExtendedContainers(store);
  const cleanSteps = input.steps.map((s) => s.trim()).filter(Boolean);
  if (cleanSteps.length === 0) {
    throw new Error('Procedural memory requires at least one step.');
  }

  const procedureId =
    input.procedureId ??
    `proc_${hashShort(`${store.userId}:${input.category}:${input.title.toLowerCase().trim()}`)}`;
  const existing = store.proceduralMemories![procedureId];

  if (existing) {
    if (existing.ownerId !== store.userId) {
      throw new Error('Cross-user access denied for procedural memory.');
    }
    const nextVersion = existing.currentVersion + 1;
    existing.versionHistory.push({
      version: nextVersion,
      steps: [...cleanSteps],
      preferredMethod: input.preferredMethod,
      updatedAt: nowIso,
      changeNote: input.changeNote ?? 'Updated procedure',
    });
    if (existing.versionHistory.length > MAX_PROCEDURAL_VERSION_HISTORY) {
      existing.versionHistory = existing.versionHistory.slice(-MAX_PROCEDURAL_VERSION_HISTORY);
    }
    existing.title = input.title.trim();
    existing.steps = [...cleanSteps];
    existing.preferredMethod = input.preferredMethod;
    existing.relatedTopicOrProject = input.relatedTopicOrProject ?? existing.relatedTopicOrProject;
    existing.origin = input.origin;
    existing.currentVersion = nextVersion;
    existing.updatedAt = nowIso;
    if (existing.status === 'archived') existing.status = 'active';
    bump(store, nowIso);
    return existing;
  }

  const created: ProceduralMemoryRecord = {
    procedureId,
    ownerId: store.userId,
    title: input.title.trim(),
    category: input.category,
    origin: input.origin,
    steps: [...cleanSteps],
    preferredMethod: input.preferredMethod,
    relatedTopicOrProject: input.relatedTopicOrProject,
    currentVersion: 1,
    versionHistory: [
      {
        version: 1,
        steps: [...cleanSteps],
        preferredMethod: input.preferredMethod,
        updatedAt: nowIso,
        changeNote: 'Initial version',
      },
    ],
    successfulExecutionRefs: [],
    effectivenessStatus: 'unverified',
    status: 'active',
    provenance: input.provenance,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.proceduralMemories![procedureId] = created;
  bump(store, nowIso);
  return created;
}

/**
 * Records evidence of successful execution.
 * One successful attempt marks 'single_success' — never 'proven_effective'.
 */
export function recordProcedureExecutionSuccess(
  store: UnifiedMemoryStore,
  procedureId: string,
  executionRef: string,
  nowIso = new Date().toISOString()
): ProceduralMemoryRecord | null {
  ensureExtendedContainers(store);
  const proc = store.proceduralMemories![procedureId];
  if (!proc || proc.ownerId !== store.userId || proc.status === 'deleted') return null;

  if (!proc.successfulExecutionRefs.includes(executionRef)) {
    proc.successfulExecutionRefs.push(executionRef);
    if (proc.successfulExecutionRefs.length > MAX_SUCCESSFUL_EXECUTION_REFS) {
      proc.successfulExecutionRefs = proc.successfulExecutionRefs.slice(-MAX_SUCCESSFUL_EXECUTION_REFS);
    }
  }
  const count = proc.successfulExecutionRefs.length;
  proc.effectivenessStatus =
    count >= 2 ? 'proven_effective' : count === 1 ? 'single_success' : 'unverified';
  proc.updatedAt = nowIso;
  bump(store, nowIso);
  return proc;
}

export function lifecycleProceduralMemory(
  store: UnifiedMemoryStore,
  procedureId: string,
  action: 'archive' | 'delete' | 'restore',
  nowIso = new Date().toISOString()
): ProceduralMemoryRecord | null {
  ensureExtendedContainers(store);
  const proc = store.proceduralMemories![procedureId];
  if (!proc || proc.ownerId !== store.userId) return null;
  proc.status = action === 'archive' ? 'archived' : action === 'delete' ? 'deleted' : 'active';
  if (action === 'delete') {
    store.deletedTombstones![procedureId] = nowIso;
  }
  proc.updatedAt = nowIso;
  bump(store, nowIso);
  return proc;
}

/* -------------------------------------------------------------------------- */
/* 2. PROSPECTIVE MEMORY                                                      */
/* -------------------------------------------------------------------------- */

export interface CreateProspectiveMemoryInput {
  intention: string;
  triggerKind: ProspectiveTriggerKind;
  triggerCondition: string;
  dueAtIso?: string;
  reviewPolicy?: string;
  sourceTaskId?: string;
  calendarEventId?: string;
  respectAvailability?: boolean;
  respectNotificationSettings?: boolean;
  expiresAtIso?: string;
  provenance: string;
}

/**
 * Creates a prospective memory with required trigger/review policy and duplicate suppression.
 * Preserves original Task OS / Calendar identity without duplicating task records.
 */
export function createProspectiveMemory(
  store: UnifiedMemoryStore,
  input: CreateProspectiveMemoryInput,
  nowIso = new Date().toISOString()
): ProspectiveMemoryRecord {
  ensureExtendedContainers(store);
  if (!input.triggerCondition.trim() && !input.reviewPolicy?.trim()) {
    throw new Error('Prospective memory requires a triggerCondition or reviewPolicy.');
  }

  const dedupeKey = `${store.userId}|${input.triggerKind}|${input.sourceTaskId || ''}|${input.intention.trim().toLowerCase()}|${input.triggerCondition.trim().toLowerCase()}`;

  const existing = Object.values(store.prospectiveMemories!).find(
    (p) => p.dedupeKey === dedupeKey && (p.state === 'pending' || p.state === 'triggered')
  );
  if (existing) {
    return existing;
  }

  const prospectiveId = `prosp_${hashShort(`${dedupeKey}:${nowIso}`)}`;
  const record: ProspectiveMemoryRecord = {
    prospectiveId,
    ownerId: store.userId,
    intention: input.intention.trim(),
    triggerKind: input.triggerKind,
    triggerCondition: input.triggerCondition.trim(),
    dueAtIso: input.dueAtIso,
    reviewPolicy: input.reviewPolicy,
    state: 'pending',
    sourceTaskId: input.sourceTaskId,
    calendarEventId: input.calendarEventId,
    respectAvailability: input.respectAvailability ?? true,
    respectNotificationSettings: input.respectNotificationSettings ?? true,
    dedupeKey,
    provenance: input.provenance,
    createdAt: nowIso,
    updatedAt: nowIso,
    expiresAtIso: input.expiresAtIso,
  };

  store.prospectiveMemories![prospectiveId] = record;
  bump(store, nowIso);
  return record;
}

export interface EvaluateProspectiveContext {
  nowIso?: string;
  eventKey?: string;
  conditionKey?: string;
  hour?: number;
  notificationType?: string;
}

/**
 * Evaluates pending prospective memories, applying expiration policies and respecting
 * user availability and notification boundaries.
 */
export function evaluateProspectiveTriggers(
  store: UnifiedMemoryStore,
  context: EvaluateProspectiveContext = {}
): ProspectiveMemoryRecord[] {
  ensureExtendedContainers(store);
  const nowIso = context.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const triggered: ProspectiveMemoryRecord[] = [];

  for (const item of Object.values(store.prospectiveMemories!)) {
    if (item.ownerId !== store.userId || item.state !== 'pending') continue;

    if (item.expiresAtIso && Date.parse(item.expiresAtIso) <= nowMs) {
      item.state = 'expired';
      item.updatedAt = nowIso;
      continue;
    }

    if (item.respectAvailability || item.respectNotificationSettings) {
      const boundaryCheck = enforcePersonalBoundaries(store, {
        hour: item.respectAvailability ? context.hour : undefined,
        notificationType: item.respectNotificationSettings ? context.notificationType : undefined,
      });
      if (!boundaryCheck.allowed) {
        continue;
      }
    }

    const timeMatches =
      (item.triggerKind === 'time_based' ||
        item.triggerKind === 'review_date' ||
        item.triggerKind === 'follow_up') &&
      Boolean(item.dueAtIso) &&
      Date.parse(item.dueAtIso!) <= nowMs;

    const eventMatches =
      item.triggerKind === 'event_triggered' &&
      Boolean(context.eventKey) &&
      item.triggerCondition.toLowerCase() === context.eventKey!.toLowerCase();

    const conditionMatches =
      item.triggerKind === 'condition_based' &&
      Boolean(context.conditionKey) &&
      item.triggerCondition.toLowerCase() === context.conditionKey!.toLowerCase();

    if (timeMatches || eventMatches || conditionMatches) {
      item.state = 'triggered';
      item.updatedAt = nowIso;
      triggered.push(item);
    }
  }

  bump(store, nowIso);
  return triggered;
}

export function transitionProspectiveState(
  store: UnifiedMemoryStore,
  prospectiveId: string,
  nextState: Exclude<ProspectiveMemoryState, 'pending'>,
  nowIso = new Date().toISOString()
): ProspectiveMemoryRecord | null {
  ensureExtendedContainers(store);
  const item = store.prospectiveMemories![prospectiveId];
  if (!item || item.ownerId !== store.userId) return null;
  item.state = nextState;
  item.updatedAt = nowIso;
  bump(store, nowIso);
  return item;
}

/* -------------------------------------------------------------------------- */
/* 3. CONTEXT & RELATIONSHIP MEMORY                                           */
/* -------------------------------------------------------------------------- */

export interface CreateTypedRelationshipInput {
  sourceMemoryId: string;
  targetMemoryId: string;
  relationshipType: TypedRelationshipKind;
  sourceEvidence: string;
  confidence?: number;
  effectiveFrom?: string;
  expiresAt?: string;
  provenance: string;
  /** Guard flag: relationships based only on similar titles are rejected. */
  titleSimilarityOnly?: boolean;
}

export interface RelationshipCreationResult {
  relationship?: RelationshipMemoryRecord;
  duplicate: boolean;
  contradictionDetected: boolean;
  reason?: string;
}

/**
 * Creates a typed relationship with provenance, duplicate/contradiction checks,
 * title-similarity rejection, and bounded graph expansion.
 */
export function createTypedRelationship(
  store: UnifiedMemoryStore,
  input: CreateTypedRelationshipInput,
  nowIso = new Date().toISOString()
): RelationshipCreationResult {
  ensureExtendedContainers(store);

  if (input.titleSimilarityOnly || !input.sourceEvidence.trim()) {
    return {
      duplicate: false,
      contradictionDetected: false,
      reason: 'Relationships require concrete evidence and cannot rely solely on title similarity.',
    };
  }

  const allRels = Object.values(store.relationshipMemories!);
  const existingDuplicate = allRels.find(
    (r) =>
      r.status === 'active' &&
      r.sourceMemoryId === input.sourceMemoryId &&
      r.targetMemoryId === input.targetMemoryId &&
      r.relationshipType === input.relationshipType
  );
  if (existingDuplicate) {
    return {
      relationship: existingDuplicate,
      duplicate: true,
      contradictionDetected: false,
    };
  }

  // Detect contradictory relationship between the exact same pair
  const contradictory = allRels.find(
    (r) =>
      r.status === 'active' &&
      r.sourceMemoryId === input.sourceMemoryId &&
      r.targetMemoryId === input.targetMemoryId &&
      r.relationshipType !== input.relationshipType
  );
  if (contradictory) {
    return {
      duplicate: false,
      contradictionDetected: true,
      reason: `Contradicts existing active relationship (${contradictory.relationshipType}).`,
    };
  }

  // Bound graph expansion: archive expired or oldest active relationships if at cap
  const activeRels = allRels.filter((r) => r.status === 'active');
  if (activeRels.length >= MAX_RELATIONSHIPS) {
    const nowMs = Date.parse(nowIso);
    for (const r of activeRels) {
      if (r.expiresAt && Date.parse(r.expiresAt) <= nowMs) {
        r.status = 'expired';
      }
    }
    const stillActive = Object.values(store.relationshipMemories!)
      .filter((r) => r.status === 'active')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    while (stillActive.length >= MAX_RELATIONSHIPS) {
      const oldest = stillActive.shift();
      if (oldest) oldest.status = 'archived';
    }
  }

  const relationshipId = `rel_${hashShort(
    `${input.sourceMemoryId}->${input.targetMemoryId}:${input.relationshipType}`
  )}`;
  const record: RelationshipMemoryRecord = {
    relationshipId,
    ownerId: store.userId,
    sourceMemoryId: input.sourceMemoryId,
    targetMemoryId: input.targetMemoryId,
    relationshipType: input.relationshipType,
    sourceEvidence: input.sourceEvidence.trim(),
    confidence: input.confidence,
    effectiveFrom: input.effectiveFrom ?? nowIso,
    expiresAt: input.expiresAt,
    status: 'active',
    provenance: input.provenance,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.relationshipMemories![relationshipId] = record;
  bump(store, nowIso);
  return {
    relationship: record,
    duplicate: false,
    contradictionDetected: false,
  };
}

export function updateTypedRelationship(
  store: UnifiedMemoryStore,
  relationshipId: string,
  patch: Partial<Pick<RelationshipMemoryRecord, 'sourceEvidence' | 'confidence' | 'expiresAt' | 'status'>>,
  nowIso = new Date().toISOString()
): RelationshipMemoryRecord | null {
  ensureExtendedContainers(store);
  const rel = store.relationshipMemories![relationshipId];
  if (!rel || rel.ownerId !== store.userId) return null;
  if (patch.sourceEvidence !== undefined) rel.sourceEvidence = patch.sourceEvidence;
  if (patch.confidence !== undefined) rel.confidence = patch.confidence;
  if (patch.expiresAt !== undefined) rel.expiresAt = patch.expiresAt;
  if (patch.status !== undefined) rel.status = patch.status;
  rel.updatedAt = nowIso;
  bump(store, nowIso);
  return rel;
}

export function deleteTypedRelationship(
  store: UnifiedMemoryStore,
  relationshipId: string,
  nowIso = new Date().toISOString()
): boolean {
  ensureExtendedContainers(store);
  const rel = store.relationshipMemories![relationshipId];
  if (!rel || rel.ownerId !== store.userId) return false;
  rel.status = 'deleted';
  rel.updatedAt = nowIso;
  store.deletedTombstones![relationshipId] = nowIso;
  bump(store, nowIso);
  return true;
}

/* -------------------------------------------------------------------------- */
/* 4. REFERENCE MEMORY                                                        */
/* -------------------------------------------------------------------------- */

export interface RegisterReferenceMemoryInput {
  ownerId: string;
  title: string;
  sourceRefOrUrl: string;
  resourceType: ReferenceResourceType;
  relatedTopicOrProject?: string;
  tags?: string[];
  userAnnotation?: string;
  attribution: string;
  usefulnessScore?: number;
  visibility?: 'private' | 'shared';
}

function normalizeResourceRef(ref: string): string {
  return ref.trim().replace(/\/+$/, '').toLowerCase();
}

/**
 * Registers a reference memory item. Prefers lightweight links/references over file duplication,
 * validates ownership, preserves attribution, and deduplicates identical links.
 */
export function registerReferenceMemory(
  store: UnifiedMemoryStore,
  input: RegisterReferenceMemoryInput,
  nowIso = new Date().toISOString()
): { record: ReferenceMemoryRecord; duplicate: boolean } {
  ensureExtendedContainers(store);
  if (input.ownerId !== store.userId) {
    throw new Error('Unauthorized: cannot register reference memory for another user.');
  }

  const normRef = normalizeResourceRef(input.sourceRefOrUrl);
  const existing = Object.values(store.referenceMemories!).find(
    (r) =>
      r.status !== 'deleted' &&
      normalizeResourceRef(r.sourceRefOrUrl) === normRef
  );

  if (existing) {
    existing.lastAccessedAt = nowIso;
    existing.updatedAt = nowIso;
    if (input.tags?.length) {
      existing.tags = Array.from(new Set([...existing.tags, ...input.tags]));
    }
    bump(store, nowIso);
    return { record: existing, duplicate: true };
  }

  const resourceId = `ref_${hashShort(`${store.userId}:${normRef}`)}`;
  const record: ReferenceMemoryRecord = {
    resourceId,
    ownerId: store.userId,
    title: input.title.trim(),
    sourceRefOrUrl: input.sourceRefOrUrl.trim(),
    resourceType: input.resourceType,
    relatedTopicOrProject: input.relatedTopicOrProject,
    tags: input.tags ? [...input.tags] : [],
    userAnnotation: input.userAnnotation,
    attribution: input.attribution,
    lastAccessedAt: nowIso,
    usefulnessScore: input.usefulnessScore,
    isAvailable: true,
    lastVerifiedAt: nowIso,
    visibility: input.visibility ?? 'private',
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.referenceMemories![resourceId] = record;
  bump(store, nowIso);
  return { record, duplicate: false };
}

/**
 * Updates availability status after checking a reference (never assumes prior links remain live).
 */
export function verifyReferenceAvailability(
  store: UnifiedMemoryStore,
  resourceId: string,
  isAvailable: boolean,
  nowIso = new Date().toISOString()
): ReferenceMemoryRecord | null {
  ensureExtendedContainers(store);
  const ref = store.referenceMemories![resourceId];
  if (!ref || ref.ownerId !== store.userId) return null;
  ref.isAvailable = isAvailable;
  ref.lastVerifiedAt = nowIso;
  ref.updatedAt = nowIso;
  bump(store, nowIso);
  return ref;
}

export function updateReferenceMemory(
  store: UnifiedMemoryStore,
  resourceId: string,
  patch: {
    userAnnotation?: string;
    usefulnessScore?: number;
    status?: ExtendedMemoryLifecycleStatus;
  },
  nowIso = new Date().toISOString()
): ReferenceMemoryRecord | null {
  ensureExtendedContainers(store);
  const ref = store.referenceMemories![resourceId];
  if (!ref || ref.ownerId !== store.userId) return null;
  if (patch.userAnnotation !== undefined) ref.userAnnotation = patch.userAnnotation;
  if (patch.usefulnessScore !== undefined) ref.usefulnessScore = patch.usefulnessScore;
  if (patch.status !== undefined) {
    ref.status = patch.status;
    if (patch.status === 'deleted') {
      store.deletedTombstones![resourceId] = nowIso;
    }
  }
  ref.updatedAt = nowIso;
  bump(store, nowIso);
  return ref;
}

/* -------------------------------------------------------------------------- */
/* 5. UNIFIED RETRIEVAL INTEGRATION                                           */
/* -------------------------------------------------------------------------- */

export interface UnifiedSessionQuery {
  sessionKind: 'study_session' | 'project_session' | 'future_reminder';
  topicOrProject?: string;
  limit?: number;
  hour?: number;
  nowIso?: string;
}

/**
 * Retrieves a bounded, relevance-filtered combination of memories tailored to
 * Study sessions, Project sessions, or Future reminders.
 */
export function retrieveUnifiedSessionContext(
  store: UnifiedMemoryStore,
  query: UnifiedSessionQuery
): UnifiedSessionRetrievalResult {
  ensureExtendedContainers(store);
  const boundedLimit = Math.max(1, Math.min(15, query.limit ?? 5));
  const needle = query.topicOrProject?.trim().toLowerCase();
  const boundaryCheck = enforcePersonalBoundaries(store, { hour: query.hour });

  const matchesNeedle = (text?: string): boolean =>
    !needle || (text ? text.toLowerCase().includes(needle) : false);

  const learning: LearningConceptMemory[] =
    query.sessionKind === 'study_session'
      ? Object.values(store.learning)
          .filter((l) => !needle || matchesNeedle(l.conceptName) || matchesNeedle(l.subjectCode))
          .slice(0, boundedLimit)
      : [];

  const mistakes: ErrorFingerprintRecord[] =
    query.sessionKind === 'study_session'
      ? Object.values(store.mistakeContexts?.fingerprints ?? {})
          .filter(
            (m) =>
              m.delayedVerificationStatus !== 'passed' &&
              (!needle || matchesNeedle(m.topicId) || matchesNeedle(m.subjectId) || matchesNeedle(m.rootCause))
          )
          .slice(0, boundedLimit)
      : [];

  const successes: SuccessMemoryRecord[] =
    query.sessionKind === 'study_session'
      ? Object.values(store.successMemories ?? {})
          .filter((s) => s.active && (!needle || matchesNeedle(s.title) || matchesNeedle(s.strategyKey)))
          .slice(0, boundedLimit)
      : [];

  const procedural: ProceduralMemoryRecord[] =
    query.sessionKind === 'study_session' || query.sessionKind === 'project_session'
      ? Object.values(store.proceduralMemories!)
          .filter(
            (p) =>
              p.ownerId === store.userId &&
              p.status === 'active' &&
              (!needle || matchesNeedle(p.relatedTopicOrProject) || matchesNeedle(p.title))
          )
          .slice(0, boundedLimit)
      : [];

  const references: ReferenceMemoryRecord[] =
    query.sessionKind === 'study_session' || query.sessionKind === 'project_session'
      ? Object.values(store.referenceMemories!)
          .filter(
            (r) =>
              r.ownerId === store.userId &&
              r.status === 'active' &&
              r.isAvailable &&
              (!needle ||
                matchesNeedle(r.relatedTopicOrProject) ||
                matchesNeedle(r.title) ||
                r.tags.some((t) => t.toLowerCase().includes(needle)))
          )
          .slice(0, boundedLimit)
      : [];

  const personal: SemanticPreferenceMemory[] =
    query.sessionKind === 'project_session' || query.sessionKind === 'future_reminder'
      ? Object.values(store.semantic)
          .filter((s) => s.status === 'confirmed')
          .slice(0, boundedLimit)
      : [];

  const decisions: DecisionContextRecord[] =
    query.sessionKind === 'project_session'
      ? Object.values(store.decisionMemories ?? {})
          .filter(
            (d) =>
              d.status === 'active' &&
              (!needle || matchesNeedle(d.relatedGoalId) || matchesNeedle(d.decision))
          )
          .slice(0, boundedLimit)
      : [];

  const episodic: EpisodicMemoryEvent[] =
    query.sessionKind === 'project_session'
      ? [...store.episodic]
          .reverse()
          .filter((e) => !needle || matchesNeedle(e.sourceRecordId) || matchesNeedle(e.eventType))
          .slice(0, boundedLimit)
      : [];

  const prospective: ProspectiveMemoryRecord[] =
    query.sessionKind === 'future_reminder'
      ? Object.values(store.prospectiveMemories!)
          .filter(
            (pr) =>
              pr.ownerId === store.userId &&
              (pr.state === 'pending' || pr.state === 'triggered') &&
              (!needle || matchesNeedle(pr.intention) || matchesNeedle(pr.sourceTaskId))
          )
          .slice(0, boundedLimit)
      : [];

  return {
    sessionKind: query.sessionKind,
    boundedLimit,
    learning,
    mistakes,
    successes,
    procedural,
    references,
    personal,
    decisions,
    episodic,
    prospective,
    respectedBoundaryIds: boundaryCheck.respectedBoundaryIds,
  };
}
