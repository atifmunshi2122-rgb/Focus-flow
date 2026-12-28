/**
 * FocusFlow — Memory Governance, Truth Validation & Temporal Intelligence
 *
 * Extends UnifiedMemoryCoordinator with:
 * - Strict 8-tier memory classification & evidence-based confidence formula
 * - Temporal preference validity (effectiveFromIso / effectiveUntilIso)
 * - Multi-source contradiction detection & safe resolution rules
 * - Correction propagation with summary invalidation & tombstone protection
 * - Negative & avoidance memory (never turns 1 failure into permanent judgement)
 * - Selective forgetting & deletion propagation (never deletes source OS records)
 * - Domain/category isolation & retrieval traceability
 * - Memory poisoning & untrusted-write protection + monotonic sync
 */

import type {
  MemoryClassification,
  MemoryContradictionReport,
  MemoryCorrectionRecord,
  MemoryGovernanceMetadata,
  MemoryLayerKind,
  MemoryPrivacyClass,
  MemoryRetrievalTraceEntry,
  NegativeAvoidanceMemory,
  SemanticPreferenceMemory,
  UnifiedMemoryStore,
} from '../types/memoryIntelligence.types.ts';
import {
  consolidateUnifiedMemory,
  deleteMemoryEntry,
  retrieveRelevantMemory,
} from './memoryCoordinator.ts';

/* ─── 1. Evidence-Based Confidence Formula ─────────────────────────────────── */

export function calculateEvidenceBasedConfidence(input: {
  classification: MemoryClassification;
  evidenceCount: number;
}): { confidence: number; formula: string } {
  const count = Math.max(0, Math.round(input.evidenceCount));
  switch (input.classification) {
    case 'explicit_user_fact':
    case 'user_confirmed_preference':
    case 'user_corrected_information':
      return {
        confidence: 1,
        formula: 'explicit_or_confirmed=1.00',
      };
    case 'verified_activity_record':
      return {
        confidence: 0.95,
        formula: 'verified_activity=0.95',
      };
    case 'observed_behaviour_pattern': {
      const score = Number(Math.min(0.88, 0.35 + count * 0.12).toFixed(2));
      return {
        confidence: score,
        formula: `min(0.88, 0.35 + 0.12 * ${count})`,
      };
    }
    case 'ai_inferred_hypothesis': {
      const score = Number(Math.min(0.75, 0.25 + count * 0.1).toFixed(2));
      return {
        confidence: score,
        formula: `min(0.75, 0.25 + 0.10 * ${count})`,
      };
    }
    case 'historical_fact':
      return {
        confidence: 0.9,
        formula: 'historical_provenance=0.90',
      };
    case 'temporary_context':
      return {
        confidence: 0.5,
        formula: 'temporary_context=0.50',
      };
  }
}

export function buildGovernanceMetadata(input: {
  classification: MemoryClassification;
  origin: string;
  createdAtIso: string;
  lastVerifiedAtIso?: string;
  evidenceCount: number;
  validFromIso?: string;
  validUntilIso?: string;
  relatedSourceRecordId?: string;
  privacyClass?: MemoryPrivacyClass;
  category: MemoryLayerKind;
}): MemoryGovernanceMetadata {
  const { formula } = calculateEvidenceBasedConfidence({
    classification: input.classification,
    evidenceCount: input.evidenceCount,
  });
  return {
    classification: input.classification,
    origin: input.origin,
    createdAtIso: input.createdAtIso,
    lastVerifiedAtIso: input.lastVerifiedAtIso ?? input.createdAtIso,
    confidenceFormula: formula,
    evidenceCount: input.evidenceCount,
    validFromIso: input.validFromIso,
    validUntilIso: input.validUntilIso,
    relatedSourceRecordId: input.relatedSourceRecordId,
    privacyClass: input.privacyClass ?? 'standard',
    category: input.category,
  };
}

/* ─── 2. Poisoning & Untrusted Write Guard ─────────────────────────────────── */

export function validateGovernedMemoryWrite(input: {
  store: UnifiedMemoryStore;
  actorUid: string;
  sourceTrust: 'authenticated_user' | 'verified_os' | 'external_untrusted' | 'ai_inference';
  requestedClassification: MemoryClassification;
  payloadText: string;
}): { allowed: boolean; reason?: string } {
  if (!input.actorUid || input.actorUid !== input.store.userId) {
    return { allowed: false, reason: 'Unauthorized cross-user memory write rejected.' };
  }
  if (!input.payloadText || input.payloadText.length > 4000) {
    return { allowed: false, reason: 'Malformed or oversized memory payload rejected.' };
  }
  if (/(<script|javascript:|__proto__|constructor\.prototype)/i.test(input.payloadText)) {
    return { allowed: false, reason: 'Potentially malicious payload rejected.' };
  }
  if (
    input.sourceTrust === 'external_untrusted' &&
    (input.requestedClassification === 'explicit_user_fact' ||
      input.requestedClassification === 'user_confirmed_preference' ||
      input.requestedClassification === 'verified_activity_record')
  ) {
    return {
      allowed: false,
      reason: 'Untrusted external content cannot be stored as a user-confirmed fact.',
    };
  }
  if (
    input.sourceTrust === 'ai_inference' &&
    (input.requestedClassification === 'explicit_user_fact' ||
      input.requestedClassification === 'user_confirmed_preference')
  ) {
    return {
      allowed: false,
      reason: 'AI inference cannot masquerade as an explicit user-confirmed fact.',
    };
  }
  return { allowed: true };
}

/* ─── 3. Temporal Preference Management ────────────────────────────────────── */

export function setTemporalPreference(
  store: UnifiedMemoryStore,
  actorUid: string,
  input: {
    key: string;
    label: string;
    value: string;
    effectiveFromIso: string;
    effectiveUntilIso?: string;
    domain?: SemanticPreferenceMemory['domain'];
    privacyClass?: MemoryPrivacyClass;
    now?: Date;
  }
): { ok: boolean; store: UnifiedMemoryStore; reason?: string } {
  const guard = validateGovernedMemoryWrite({
    store,
    actorUid,
    sourceTrust: 'authenticated_user',
    requestedClassification: 'user_confirmed_preference',
    payloadText: `${input.key}:${input.value}`,
  });
  if (!guard.allowed) return { ok: false, store, reason: guard.reason };

  const nowIso = (input.now ?? new Date()).toISOString();
  const baseId = `sem_${input.key}`;
  const existing = store.semantic[baseId];
  const nextSemantic = { ...store.semantic };

  // Preserve previous preference as historical_fact bounded by new effectiveFromIso
  if (existing && existing.value !== input.value) {
    const histId = `${baseId}_hist_${existing.version}`;
    nextSemantic[histId] = {
      ...existing,
      id: histId,
      classification: 'historical_fact',
      effectiveUntilIso: input.effectiveFromIso,
      updatedAt: nowIso,
    };
  }

  nextSemantic[baseId] = {
    id: baseId,
    userId: store.userId,
    key: input.key,
    label: input.label,
    value: input.value,
    status: 'confirmed',
    classification: 'user_confirmed_preference',
    privacyClass: input.privacyClass ?? 'standard',
    domain: input.domain ?? 'personal',
    origin: 'user_settings',
    confidence: 1,
    observedCount: (existing?.observedCount ?? 0) + 1,
    lastConfirmedAtIso: nowIso,
    effectiveFromIso: input.effectiveFromIso,
    effectiveUntilIso: input.effectiveUntilIso,
    sourceEvidenceIds: existing?.sourceEvidenceIds ?? [],
    updatedAt: nowIso,
    version: (existing?.version ?? 0) + 1,
  };

  return {
    ok: true,
    store: {
      ...store,
      semantic: nextSemantic,
      version: store.version + 1,
      updatedAt: nowIso,
    },
  };
}

export function resolveActiveTemporalPreferences(
  store: UnifiedMemoryStore,
  actorUid: string,
  now: Date = new Date()
): SemanticPreferenceMemory[] {
  if (!actorUid || actorUid !== store.userId) return [];
  const nowMs = now.getTime();
  return Object.values(store.semantic).filter((p) => {
    if (p.classification === 'historical_fact') return false;
    if (p.status !== 'confirmed') return false;
    if (p.effectiveFromIso && nowMs < Date.parse(p.effectiveFromIso)) return false;
    if (p.effectiveUntilIso && nowMs >= Date.parse(p.effectiveUntilIso)) return false;
    return true;
  });
}

/* ─── 4. Contradiction Detection ───────────────────────────────────────────── */

export function detectMemoryContradictions(
  store: UnifiedMemoryStore,
  actorUid: string
): MemoryContradictionReport[] {
  if (!actorUid || actorUid !== store.userId) return [];
  const reports: MemoryContradictionReport[] = [];

  const prefs = Object.values(store.semantic);
  const seenBaseIds = new Set<string>();
  for (const pref of prefs) {
    if (pref.status === 'conflicting') {
      const baseId = pref.id.replace(/_conflict$/, '');
      if (seenBaseIds.has(baseId)) continue;
      seenBaseIds.add(baseId);
      reports.push({
        id: `ctr_${baseId}`,
        kind:
          pref.classification === 'ai_inferred_hypothesis'
            ? 'inference_vs_explicit_fact'
            : 'preference_conflict',
        memoryAId: baseId,
        memoryBId: `${baseId}_conflict`,
        explanation: `Conflicting value "${pref.value}" for "${pref.label}" requires user confirmation.`,
        requiresUserResolution: true,
        resolved: false,
      });
    }
  }

  // Detect summary vs episodic source event count mismatch
  for (const sum of Object.values(store.longTerm)) {
    const missing = sum.sourceEventIds.filter(
      (eid) => !store.episodic.some((e) => e.eventId === eid)
    );
    if (missing.length > 0) {
      reports.push({
        id: `ctr_sum_${sum.id}`,
        kind: 'summary_source_mismatch',
        memoryAId: sum.id,
        memoryBId: missing[0],
        explanation: `Summary "${sum.title}" references ${missing.length} deleted/missing source event(s) and needs revalidation.`,
        requiresUserResolution: false,
        resolved: false,
      });
    }
  }

  return reports;
}

/* ─── 5. Correction & Deletion Propagation ─────────────────────────────────── */

export function correctMemoryWithPropagation(
  store: UnifiedMemoryStore,
  actorUid: string,
  input: {
    memoryId: string;
    correctedValue: string;
    reason?: string;
    now?: Date;
  }
): { ok: boolean; store: UnifiedMemoryStore; correction: MemoryCorrectionRecord | null } {
  if (!actorUid || actorUid !== store.userId) {
    return { ok: false, store, correction: null };
  }
  const existing = store.semantic[input.memoryId];
  if (!existing) {
    return { ok: false, store, correction: null };
  }

  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const invalidatedSummaryIds = Object.keys(store.longTerm);

  const nextStore: UnifiedMemoryStore = {
    ...store,
    semantic: {
      ...store.semantic,
      [input.memoryId]: {
        ...existing,
        value: input.correctedValue,
        status: 'confirmed',
        classification: 'user_corrected_information',
        confidence: 1,
        lastConfirmedAtIso: nowIso,
        updatedAt: nowIso,
        version: existing.version + 1,
      },
    },
    longTerm: {}, // Invalidate dependent derived summaries and re-consolidate
    version: store.version + 1,
    updatedAt: nowIso,
  };

  const consolidated = consolidateUnifiedMemory(nextStore, actorUid, now);
  const correction: MemoryCorrectionRecord = {
    id: `corr_${now.getTime().toString(36)}_${input.memoryId}`,
    targetMemoryId: input.memoryId,
    layer: 'semantic',
    previousValue: existing.value,
    correctedValue: input.correctedValue,
    correctedAtIso: nowIso,
    invalidatedSummaryIds,
    reason: input.reason,
  };

  return {
    ok: true,
    correction,
    store: {
      ...consolidated,
      correctionHistory: [...(store.correctionHistory ?? []), correction],
    },
  };
}

export function deleteMemoryWithPropagation(
  store: UnifiedMemoryStore,
  actorUid: string,
  layer: MemoryLayerKind,
  id: string,
  now: Date = new Date()
): {
  store: UnifiedMemoryStore;
  deletedSourceOsRecords: false;
  invalidatedSummaryIds: string[];
} {
  if (!actorUid || actorUid !== store.userId) {
    return { store, deletedSourceOsRecords: false, invalidatedSummaryIds: [] };
  }
  const nowIso = now.toISOString();
  const afterDelete = deleteMemoryEntry(store, actorUid, layer, id);
  const invalidatedSummaryIds = Object.keys(afterDelete.longTerm);

  // Invalidate derived summaries referencing deleted episodic/semantic items and tombstone ID
  const nextLongTerm: typeof afterDelete.longTerm = {};
  for (const [sid, sum] of Object.entries(afterDelete.longTerm)) {
    if (!sum.sourceEventIds.includes(id)) {
      nextLongTerm[sid] = sum;
    }
  }

  return {
    deletedSourceOsRecords: false,
    invalidatedSummaryIds,
    store: {
      ...afterDelete,
      longTerm: nextLongTerm,
      deletedTombstones: {
        ...(afterDelete.deletedTombstones ?? {}),
        [id]: nowIso,
      },
      version: afterDelete.version + 1,
      updatedAt: nowIso,
    },
  };
}

/* ─── 6. Negative & Avoidance Memory ───────────────────────────────────────── */

export function recordNegativeAvoidanceMemory(
  store: UnifiedMemoryStore,
  actorUid: string,
  input: {
    kind: NegativeAvoidanceMemory['kind'];
    targetKey: string;
    label: string;
    reason: string;
    userApproved: boolean;
    now?: Date;
  }
): { ok: boolean; store: UnifiedMemoryStore; entry: NegativeAvoidanceMemory | null } {
  if (!actorUid || actorUid !== store.userId) {
    return { ok: false, store, entry: null };
  }
  const nowIso = (input.now ?? new Date()).toISOString();
  const id = `neg_${input.kind}_${input.targetKey}`;
  const existing = store.negativeMemories?.[id];
  const failureCount = (existing?.failureCount ?? 0) + 1;

  // Never turn ONE failed attempt into a permanent judgement unless explicitly approved by user
  const active = input.userApproved || failureCount >= 2;

  const entry: NegativeAvoidanceMemory = {
    id,
    userId: store.userId,
    kind: input.kind,
    targetKey: input.targetKey,
    label: input.label,
    reason: input.reason,
    failureCount,
    userApproved: input.userApproved || Boolean(existing?.userApproved),
    active,
    createdAtIso: existing?.createdAtIso ?? nowIso,
    updatedAtIso: nowIso,
    version: (existing?.version ?? 0) + 1,
  };

  return {
    ok: true,
    entry,
    store: {
      ...store,
      negativeMemories: {
        ...(store.negativeMemories ?? {}),
        [id]: entry,
      },
      version: store.version + 1,
      updatedAt: nowIso,
    },
  };
}

/* ─── 7. Domain-Isolated Retrieval & Traceability ──────────────────────────── */

export function retrieveGovernedMemory(
  store: UnifiedMemoryStore,
  actorUid: string,
  input: {
    domain: 'study' | 'habit' | 'health' | 'project' | 'personal';
    healthAuthorized?: boolean;
    topicId?: string;
    now?: Date;
  }
): {
  accessDenied: boolean;
  preferences: SemanticPreferenceMemory[];
  traces: MemoryRetrievalTraceEntry[];
  learningIds: string[];
  episodicIds: string[];
} {
  if (!actorUid || actorUid !== store.userId) {
    return {
      accessDenied: true,
      preferences: [],
      traces: [],
      learningIds: [],
      episodicIds: [],
    };
  }

  const now = input.now ?? new Date();
  const traces: MemoryRetrievalTraceEntry[] = [];

  // Health-restricted data requires explicit authorization
  const activePrefs = resolveActiveTemporalPreferences(store, actorUid, now).filter(
    (p) => {
      if (p.privacyClass === 'health_restricted' && !input.healthAuthorized) {
        return false;
      }
      if (input.domain === 'project') {
        return p.domain === 'project';
      }
      return !p.domain || p.domain === input.domain || p.domain === 'personal';
    }
  );

  for (const p of activePrefs) {
    traces.push({
      memoryId: p.id,
      layer: 'semantic',
      classification: p.classification ?? 'user_confirmed_preference',
      whyRetrieved: `Matched active ${input.domain} preference "${p.label}"`,
      confirmationStatus: p.status,
      freshness: 'fresh',
      materiallyAffected: true,
    });
  }

  const contextMap = {
    study: 'study',
    habit: 'habit',
    health: 'health',
    project: 'daily_mission',
    personal: 'ai_assistance',
  } as const;

  const base = retrieveRelevantMemory(store, actorUid, {
    context: contextMap[input.domain],
    topicId: input.topicId,
    now,
  });

  for (const l of base.learning) {
    traces.push({
      memoryId: l.id,
      layer: 'learning',
      classification: 'verified_activity_record',
      whyRetrieved: `Concept "${l.conceptName}" linked to Study OS topic ${l.topicId}`,
      confirmationStatus: 'verified',
      freshness: l.isWeakConcept ? 'aging' : 'fresh',
      materiallyAffected: l.isWeakConcept,
    });
  }

  return {
    accessDenied: false,
    preferences: activePrefs,
    traces,
    learningIds: base.learning.map((l) => l.id),
    episodicIds: base.episodic.map((e) => e.eventId),
  };
}

/* ─── 8. Stale-Cache-Safe Multi-Device Merge ───────────────────────────────── */

export function mergeUnifiedMemoryStores(
  local: UnifiedMemoryStore,
  incoming: UnifiedMemoryStore
): UnifiedMemoryStore {
  if (local.userId !== incoming.userId) return local;
  const tombstones: Record<string, string> = {
    ...(local.deletedTombstones ?? {}),
    ...(incoming.deletedTombstones ?? {}),
  };

  const mergedSemantic: Record<string, SemanticPreferenceMemory> = {
    ...local.semantic,
  };
  for (const [id, inc] of Object.entries(incoming.semantic)) {
    if (tombstones[id]) {
      delete mergedSemantic[id];
      continue;
    }
    const cur = mergedSemantic[id];
    if (
      !cur ||
      inc.version > cur.version ||
      (inc.version === cur.version &&
        (Date.parse(inc.updatedAt) || 0) >= (Date.parse(cur.updatedAt) || 0))
    ) {
      mergedSemantic[id] = inc;
    }
  }
  for (const tid of Object.keys(tombstones)) {
    delete mergedSemantic[tid];
  }

  return {
    ...local,
    semantic: mergedSemantic,
    deletedTombstones: tombstones,
    correctionHistory: [
      ...(local.correctionHistory ?? []),
      ...(incoming.correctionHistory ?? []).filter(
        (c) => !(local.correctionHistory ?? []).some((lc) => lc.id === c.id)
      ),
    ],
    version: Math.max(local.version, incoming.version),
    updatedAt:
      (Date.parse(incoming.updatedAt) || 0) >= (Date.parse(local.updatedAt) || 0)
        ? incoming.updatedAt
        : local.updatedAt,
  };
}
