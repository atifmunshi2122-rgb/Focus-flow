import { recordSuccessEvidence } from './contextualIntelligenceEngine.ts';
import { upsertProceduralMemory } from './extendedMemoryEngine.ts';
import { formatDateInTimezone } from '../../../lib/dateTime.ts';
import type {
  HistoricalComparisonMetric,
  HistoricalComparisonResult,
  PersonalLessonRecord,
  ReflectionActionDraft,
  ReflectionActionTarget,
  ReflectionInsight,
  ReflectionInsightStatus,
  ReflectionKind,
  ReflectionPrivacySettings,
  ReflectionRecallResponse,
  ReflectionRecord,
  UnifiedMemoryStore,
} from '../types/memoryIntelligence.types.ts';

const FORBIDDEN_JUDGMENT_TERMS = [
  'lazy',
  'procrastinator',
  'adhd',
  'depressed',
  'anxious',
  'neurotic',
  'disorder',
  'unmotivated',
];

function hashShort(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function ensureReflectionContainers(store: UnifiedMemoryStore): void {
  if (!store.reflections) store.reflections = {};
  if (!store.personalLessons) store.personalLessons = {};
  if (!store.reflectionActions) store.reflectionActions = {};
  if (!store.reflectionPrivacy) {
    store.reflectionPrivacy = {
      autoReflectionsEnabled: true,
      hideSensitiveDetailsInNotifications: true,
    };
  }
}

function bump(store: UnifiedMemoryStore, nowIso: string): void {
  store.version += 1;
  store.updatedAt = nowIso;
}

function sanitizeJudgmentFreeText(text: string): string {
  const lower = text.toLowerCase();
  if (FORBIDDEN_JUDGMENT_TERMS.some((term) => lower.includes(term))) {
    return 'Observed recurring execution timing variation in recorded events.';
  }
  return text;
}

/* -------------------------------------------------------------------------- */
/* 1. REFLECTION GENERATION                                                   */
/* -------------------------------------------------------------------------- */

export interface GenerateReflectionInput {
  kind: ReflectionKind;
  periodStartIso: string;
  periodEndIso: string;
  title?: string;
  targetGoalOrProjectId?: string;
  isAutomatic?: boolean;
}

/**
 * Generates a bounded, evidence-backed reflection for a given period/scope.
 * Separates recorded facts from AI interpretations and blocks unsupported insights.
 */
export function generateReflection(
  store: UnifiedMemoryStore,
  input: GenerateReflectionInput,
  nowIso = new Date().toISOString()
): ReflectionRecord | null {
  ensureReflectionContainers(store);

  if (input.isAutomatic && !store.reflectionPrivacy!.autoReflectionsEnabled) {
    return null;
  }

  const startMs = Date.parse(input.periodStartIso);
  const endMs = Date.parse(input.periodEndIso);

  const periodEvents = store.episodic.filter((ev) => {
    const t = Date.parse(ev.occurredAtIso);
    if (Number.isNaN(t) || t < startMs || t > endMs) return false;
    if (input.targetGoalOrProjectId && ev.sourceRecordId !== input.targetGoalOrProjectId) {
      // Keep events directly matching target when scoped, or general study/session completions
      return ev.sourceOs === 'study' || ev.sourceRecordId.includes(input.targetGoalOrProjectId);
    }
    return true;
  });

  const completedEvents = periodEvents.filter(
    (e) => e.eventType === 'task_completed' || e.eventType === 'study_session_completed'
  );
  const skippedOrPaused = periodEvents.filter(
    (e) => e.eventType === 'mission_skipped' || e.eventType === 'mission_paused'
  );

  const verifiedAchievements = completedEvents
    .slice(0, 8)
    .map((e) => `Completed ${e.sourceOs} activity (${e.sourceRecordId}) on ${e.occurredAtIso.slice(0, 10)}.`);

  const recurringChallenges =
    skippedOrPaused.length >= 2
      ? [`Observed ${skippedOrPaused.length} skipped or paused sessions in this period.`]
      : [];

  const fingerprints = Object.values(store.mistakeContexts?.fingerprints ?? {}).filter((fp) => {
    const seenMs = Date.parse(fp.lastSeenAt);
    return seenMs >= startMs && seenMs <= endMs && fp.occurrenceCount >= 1;
  });
  const repeatedMistakes = fingerprints
    .filter((fp) => fp.occurrenceCount >= 2 || fp.delayedVerificationStatus === 'failed')
    .slice(0, 6)
    .map((fp) => `${fp.errorNature} error in ${fp.topicId || 'general'}: ${fp.rootCause} (${fp.occurrenceCount}x).`);

  const repeatableSuccesses = Object.values(store.successMemories ?? {}).filter(
    (s) => s.active && s.maturity === 'repeatable_pattern'
  );
  const successfulStrategies = repeatableSuccesses
    .slice(0, 6)
    .map((s) => `${s.title} (${s.verifiedCount} verified sessions).`);

  const unfinishedCommitments = Object.values(store.prospectiveMemories ?? {})
    .filter((p) => p.ownerId === store.userId && (p.state === 'pending' || p.state === 'triggered'))
    .slice(0, 6)
    .map((p) => `${p.intention} (${p.triggerKind})`);

  const goalAndPreferenceChanges = Object.values(store.contextualPreferences ?? {})
    .filter((cp) => {
      const t = Date.parse(cp.lastVerifiedAt);
      return t >= startMs && t <= endMs;
    })
    .slice(0, 5)
    .map((cp) => `Preference "${cp.key}" set to ${String(cp.value)} (${cp.scope}, ${cp.origin}).`);

  const importantDecisions = Object.values(store.decisionMemories ?? {})
    .filter((d) => {
      const t = Date.parse(d.effectiveDate);
      return t >= startMs && t <= endMs;
    })
    .slice(0, 5)
    .map((d) => `${d.decision}${d.userRationale ? ` — Reason: ${d.userRationale}` : ''}`);

  const lessonsLearned = Object.values(store.personalLessons ?? {})
    .filter((l) => l.ownerId === store.userId)
    .slice(0, 5)
    .map((l) => l.lessonText);

  const insights: ReflectionInsight[] = [];

  for (const suc of repeatableSuccesses.slice(0, 3)) {
    if (suc.evidenceRefs.length === 0) continue;
    insights.push({
      insightId: `ins_suc_${suc.successId}`,
      category: 'successful_strategy',
      factStatement: sanitizeJudgmentFreeText(
        `"${suc.title}" succeeded in ${suc.verifiedCount} recorded outcomes.`
      ),
      interpretation: 'Correlated with higher completion consistency; confirm if you want to keep prioritizing it.',
      isCorrelationOnly: true,
      supportingMemoryIds: [suc.successId],
      supportingEventIds: [...suc.evidenceRefs],
      status: 'pending',
    });
  }

  for (const fp of fingerprints.filter((f) => f.occurrenceCount >= 2).slice(0, 3)) {
    insights.push({
      insightId: `ins_fp_${fp.fingerprintId}`,
      category: 'repeated_mistake',
      factStatement: sanitizeJudgmentFreeText(
        `Recorded ${fp.occurrenceCount} ${fp.errorNature} errors in ${fp.topicId || 'general'} (${fp.rootCause}).`
      ),
      interpretation: 'Scheduling an independent delayed practice check may help verify retention.',
      isCorrelationOnly: true,
      supportingMemoryIds: [fp.fingerprintId],
      supportingEventIds: fp.attemptRef ? [fp.attemptRef] : [fp.fingerprintId],
      status: 'pending',
    });
  }

  const potentialImprovements = insights
    .filter((i) => i.category === 'repeated_mistake')
    .map((i) => `Review: ${i.factStatement}`);

  const reflectionId = `refl_${input.kind}_${hashShort(
    `${store.userId}:${input.kind}:${input.periodStartIso}:${input.periodEndIso}:${input.targetGoalOrProjectId || ''}`
  )}`;

  const record: ReflectionRecord = {
    reflectionId,
    ownerId: store.userId,
    kind: input.kind,
    title:
      input.title?.trim() ||
      `${input.kind.replace(/_/g, ' ').toUpperCase()} Reflection (${input.periodStartIso.slice(0, 10)})`,
    periodStartIso: input.periodStartIso,
    periodEndIso: input.periodEndIso,
    targetGoalOrProjectId: input.targetGoalOrProjectId,
    verifiedAchievements,
    recurringChallenges,
    repeatedMistakes,
    successfulStrategies,
    unfinishedCommitments,
    goalAndPreferenceChanges,
    importantDecisions,
    lessonsLearned,
    potentialImprovements,
    insights,
    saved: false,
    deleted: false,
    createdAt: store.reflections![reflectionId]?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };

  store.reflections![reflectionId] = record;
  bump(store, nowIso);
  return record;
}

/**
 * Validates whether a candidate insight has concrete supporting evidence.
 * Unsupported insights or judgmental labels are rejected.
 */
export function validateReflectionInsightCandidate(candidate: {
  factStatement: string;
  supportingMemoryIds: string[];
  supportingEventIds: string[];
}): { valid: boolean; reason?: string } {
  if (candidate.supportingMemoryIds.length === 0 && candidate.supportingEventIds.length === 0) {
    return { valid: false, reason: 'Insight rejected: missing supporting memories or source events.' };
  }
  const lower = candidate.factStatement.toLowerCase();
  if (FORBIDDEN_JUDGMENT_TERMS.some((term) => lower.includes(term))) {
    return { valid: false, reason: 'Insight rejected: personality/psychological/medical judgments are disallowed.' };
  }
  return { valid: true };
}

/* -------------------------------------------------------------------------- */
/* 2. HISTORICAL COMPARISON                                                   */
/* -------------------------------------------------------------------------- */

export interface CompareHistoricalPeriodsInput {
  comparisonType: HistoricalComparisonResult['comparisonType'];
  previousStartIso: string;
  previousEndIso: string;
  currentStartIso: string;
  currentEndIso: string;
  previousLabel?: string;
  currentLabel?: string;
}

export function compareHistoricalPeriods(
  store: UnifiedMemoryStore,
  input: CompareHistoricalPeriodsInput
): HistoricalComparisonResult {
  const prevStart = Date.parse(input.previousStartIso);
  const prevEnd = Date.parse(input.previousEndIso);
  const currStart = Date.parse(input.currentStartIso);
  const currEnd = Date.parse(input.currentEndIso);

  const prevEvents = store.episodic.filter((e) => {
    const t = Date.parse(e.occurredAtIso);
    return t >= prevStart && t <= prevEnd;
  });
  const currEvents = store.episodic.filter((e) => {
    const t = Date.parse(e.occurredAtIso);
    return t >= currStart && t <= currEnd;
  });

  const prevCompleted = prevEvents.filter(
    (e) => e.eventType === 'task_completed' || e.eventType === 'study_session_completed'
  ).length;
  const currCompleted = currEvents.filter(
    (e) => e.eventType === 'task_completed' || e.eventType === 'study_session_completed'
  ).length;

  const hasBothPeriods = prevEvents.length > 0 && currEvents.length > 0;
  const metrics: HistoricalComparisonMetric[] = [
    {
      metricName: 'completed_activities',
      previousPeriodValue: prevCompleted,
      currentPeriodValue: currCompleted,
      delta: currCompleted - prevCompleted,
      comparable: hasBothPeriods,
      evidenceSummary: hasBothPeriods
        ? `Previous (${prevCompleted}) vs Current (${currCompleted}) from recorded episodic events.`
        : 'Insufficient recorded events in one or both periods for numerical comparison.',
    },
  ];

  const prevMistakes = Object.values(store.mistakeContexts?.fingerprints ?? {}).filter((m) => {
    const t = Date.parse(m.lastSeenAt);
    return t >= prevStart && t <= prevEnd;
  }).length;
  const currMistakes = Object.values(store.mistakeContexts?.fingerprints ?? {}).filter((m) => {
    const t = Date.parse(m.lastSeenAt);
    return t >= currStart && t <= currEnd;
  }).length;

  if (prevMistakes > 0 || currMistakes > 0) {
    metrics.push({
      metricName: 'recorded_mistake_patterns',
      previousPeriodValue: prevMistakes,
      currentPeriodValue: currMistakes,
      delta: currMistakes - prevMistakes,
      comparable: prevMistakes > 0 && currMistakes > 0,
      evidenceSummary: `Previous (${prevMistakes}) vs Current (${currMistakes}) mistake fingerprints.`,
    });
  }

  return {
    comparisonType: input.comparisonType,
    previousLabel: input.previousLabel ?? input.previousStartIso.slice(0, 10),
    currentLabel: input.currentLabel ?? input.currentStartIso.slice(0, 10),
    metrics,
    qualitativeNotes: hasBothPeriods
      ? [`Compared ${prevEvents.length} previous events against ${currEvents.length} current events.`]
      : ['Insufficient data in at least one period; avoiding unsupported numerical claims.'],
    insufficientEvidence: !hasBothPeriods,
  };
}

/* -------------------------------------------------------------------------- */
/* 3. REFLECTION VERIFICATION & CONSOLIDATION                                 */
/* -------------------------------------------------------------------------- */

export function verifyReflectionInsight(
  store: UnifiedMemoryStore,
  reflectionId: string,
  insightId: string,
  action: 'confirm' | 'correct' | 'reject',
  options: {
    correctedFact?: string;
    userContextNote?: string;
    promoteToPreferenceKey?: string;
    promoteToPreferenceValue?: string;
  } = {},
  nowIso = new Date().toISOString()
): ReflectionInsight | null {
  ensureReflectionContainers(store);
  const refl = store.reflections![reflectionId];
  if (!refl || refl.ownerId !== store.userId || refl.deleted) return null;

  const insight = refl.insights.find((i) => i.insightId === insightId);
  if (!insight) return null;

  const nextStatus: ReflectionInsightStatus =
    action === 'confirm' ? 'confirmed' : action === 'correct' ? 'corrected' : 'rejected';
  insight.status = nextStatus;

  if (action === 'correct' && options.correctedFact?.trim()) {
    insight.factStatement = options.correctedFact.trim();
  }
  if (options.userContextNote?.trim()) {
    insight.userContextNote = options.userContextNote.trim();
  }

  // Only explicit user confirmation can promote an insight into confirmed Personal Memory
  if (
    action === 'confirm' &&
    options.promoteToPreferenceKey?.trim() &&
    options.promoteToPreferenceValue?.trim()
  ) {
    const prefId = `sem_${hashShort(options.promoteToPreferenceKey.trim())}`;
    store.semantic[prefId] = {
      id: prefId,
      userId: store.userId,
      key: options.promoteToPreferenceKey.trim(),
      label: options.promoteToPreferenceKey.trim(),
      value: options.promoteToPreferenceValue.trim(),
      status: 'confirmed',
      confidence: 1,
      observedCount: 1,
      lastConfirmedAtIso: nowIso,
      effectiveFromIso: nowIso,
      classification: 'user_confirmed_preference',
      origin: `reflection:${reflectionId}`,
      sourceEvidenceIds: [...insight.supportingMemoryIds, ...insight.supportingEventIds],
      updatedAt: nowIso,
      version: 1,
    };
    insight.promotedToPreferenceId = prefId;
  }

  refl.updatedAt = nowIso;
  bump(store, nowIso);
  return insight;
}

export interface ConsolidateLessonInput {
  title: string;
  lessonText: string;
  targets: PersonalLessonRecord['consolidatedTargets'];
  sourceReflectionId?: string;
  supportingRefs: string[];
}

/**
 * Consolidates a confirmed important lesson into selected memory layers
 * while preventing duplicate lessons and preserving provenance.
 */
export function consolidateConfirmedLesson(
  store: UnifiedMemoryStore,
  input: ConsolidateLessonInput,
  nowIso = new Date().toISOString()
): { lesson: PersonalLessonRecord; duplicate: boolean } {
  ensureReflectionContainers(store);
  const dedupeKey = `${store.userId}|${input.title.trim().toLowerCase()}|${input.lessonText.trim().toLowerCase()}`;

  const existing = Object.values(store.personalLessons!).find(
    (l) => l.dedupeKey === dedupeKey
  );
  if (existing) {
    return { lesson: existing, duplicate: true };
  }

  const lessonId = `les_${hashShort(dedupeKey)}`;
  const lesson: PersonalLessonRecord = {
    lessonId,
    ownerId: store.userId,
    title: input.title.trim(),
    lessonText: input.lessonText.trim(),
    dedupeKey,
    consolidatedTargets: [...input.targets],
    sourceReflectionId: input.sourceReflectionId,
    supportingRefs: [...input.supportingRefs],
    confirmedAt: nowIso,
    updatedAt: nowIso,
  };
  store.personalLessons![lessonId] = lesson;

  for (const target of input.targets) {
    if (target === 'personal') {
      const semId = `sem_lesson_${lessonId}`;
      store.semantic[semId] = {
        id: semId,
        userId: store.userId,
        key: `lesson_${lessonId}`,
        label: lesson.title,
        value: lesson.lessonText,
        status: 'confirmed',
        confidence: 1,
        observedCount: 1,
        lastConfirmedAtIso: nowIso,
        effectiveFromIso: nowIso,
        classification: 'explicit_user_fact',
        origin: input.sourceReflectionId ? `reflection:${input.sourceReflectionId}` : 'reflection_lesson',
        sourceEvidenceIds: [...input.supportingRefs],
        updatedAt: nowIso,
        version: 1,
      };
    } else if (target === 'success') {
      recordSuccessEvidence(
        store,
        {
          category: 'study_method',
          title: lesson.title,
          strategyKey: `lesson_${lessonId}`,
          evidenceRef: input.supportingRefs[0] || lessonId,
          userApproved: true,
        },
        nowIso
      );
    } else if (target === 'procedural') {
      upsertProceduralMemory(
        store,
        {
          title: lesson.title,
          category: 'learning_process',
          origin: 'user_defined',
          steps: [lesson.lessonText],
          provenance: `reflection_lesson:${lessonId}`,
        },
        nowIso
      );
    } else if (target === 'long_term') {
      const ltId = `lt_${lessonId}`;
      store.longTerm[ltId] = {
        id: ltId,
        userId: store.userId,
        kind: 'verified_pattern',
        title: lesson.title,
        summaryText: lesson.lessonText,
        sourceEventIds: [...input.supportingRefs],
        createdAtIso: nowIso,
        refreshedAtIso: nowIso,
        version: 1,
      };
    }
  }

  bump(store, nowIso);
  return { lesson, duplicate: false };
}

/* -------------------------------------------------------------------------- */
/* 4. REFLECTION RECALL & REFLECTION-TO-ACTION                                */
/* -------------------------------------------------------------------------- */

export function recallReflections(
  store: UnifiedMemoryStore,
  query: string
): ReflectionRecallResponse {
  ensureReflectionContainers(store);
  const q = query.trim().toLowerCase();
  const ownedReflections = Object.values(store.reflections!).filter(
    (r) => r.ownerId === store.userId && !r.deleted
  );

  const supportingMemoryIds: string[] = [];
  const findings: string[] = [];

  if (q.includes('mistake') || q.includes('error')) {
    for (const fp of Object.values(store.mistakeContexts?.fingerprints ?? {})) {
      supportingMemoryIds.push(fp.fingerprintId);
      findings.push(`${fp.errorNature} in ${fp.topicId || 'general'}: ${fp.rootCause} (${fp.occurrenceCount}x)`);
    }
  }
  if (q.includes('study') || q.includes('method') || q.includes('worked')) {
    for (const suc of Object.values(store.successMemories ?? {})) {
      supportingMemoryIds.push(suc.successId);
      findings.push(`${suc.title} (${suc.verifiedCount}x, ${suc.maturity})`);
    }
  }
  if (q.includes('decision')) {
    for (const dec of Object.values(store.decisionMemories ?? {})) {
      supportingMemoryIds.push(dec.decisionId);
      findings.push(`${dec.decision}${dec.userRationale ? ` (${dec.userRationale})` : ''}`);
    }
  }
  if (q.includes('goal') || q.includes('unfinished')) {
    for (const pr of Object.values(store.prospectiveMemories ?? {})) {
      if (pr.ownerId === store.userId && (pr.state === 'pending' || pr.state === 'triggered')) {
        supportingMemoryIds.push(pr.prospectiveId);
        findings.push(pr.intention);
      }
    }
  }
  if (q.includes('learn') || q.includes('project') || q.includes('performance')) {
    for (const les of Object.values(store.personalLessons ?? {})) {
      if (les.ownerId === store.userId) {
        supportingMemoryIds.push(les.lessonId);
        findings.push(les.lessonText);
      }
    }
  }

  const matchingReflections = ownedReflections.filter(
    (r) =>
      r.title.toLowerCase().includes(q) ||
      r.lessonsLearned.some((l) => l.toLowerCase().includes(q)) ||
      r.repeatedMistakes.some((m) => m.toLowerCase().includes(q)) ||
      r.successfulStrategies.some((s) => s.toLowerCase().includes(q))
  );

  if (findings.length === 0 && matchingReflections.length === 0) {
    return {
      query,
      answered: false,
      summary: 'No verified evidence available in stored reflections or memories for this query.',
      matchingReflections: [],
      supportingMemoryIds: [],
      missingEvidenceNote: 'Evidence unavailable for this query.',
    };
  }

  return {
    query,
    answered: true,
    summary: findings.length > 0 ? findings.join(' | ') : matchingReflections.map((r) => r.title).join(' | '),
    matchingReflections,
    supportingMemoryIds: Array.from(new Set(supportingMemoryIds)),
  };
}

export interface ConvertInsightToActionInput {
  reflectionId: string;
  insightId: string;
  target: ReflectionActionTarget;
  title: string;
  description: string;
  createSourceTask?: (draft: ReflectionActionDraft) => void;
}

/**
 * Converts a confirmed/corrected reflection insight into a source OS action
 * without duplicating tasks or mutating goals, schedules, rewards, or cursors.
 */
export function convertInsightToAction(
  store: UnifiedMemoryStore,
  input: ConvertInsightToActionInput,
  nowIso = new Date().toISOString()
): { draft: ReflectionActionDraft | null; duplicate: boolean; reason?: string } {
  ensureReflectionContainers(store);
  const refl = store.reflections![input.reflectionId];
  if (!refl || refl.ownerId !== store.userId || refl.deleted) {
    return { draft: null, duplicate: false, reason: 'Reflection not found or unauthorized.' };
  }
  const insight = refl.insights.find((i) => i.insightId === input.insightId);
  if (!insight || (insight.status !== 'confirmed' && insight.status !== 'corrected')) {
    return {
      draft: null,
      duplicate: false,
      reason: 'Only user-confirmed or user-corrected insights can be converted into actions.',
    };
  }

  const dedupeKey = `${store.userId}|${input.insightId}|${input.target}|${input.title.trim().toLowerCase()}`;
  const existing = Object.values(store.reflectionActions!).find(
    (a) => a.dedupeKey === dedupeKey
  );
  if (existing) {
    return { draft: existing, duplicate: true };
  }

  const actionId = `ract_${hashShort(dedupeKey)}`;
  const draft: ReflectionActionDraft = {
    actionId,
    dedupeKey,
    sourceInsightId: input.insightId,
    target: input.target,
    title: input.title.trim(),
    description: input.description.trim(),
    createdViaSourceService: true,
    mutatesGoalsOrSchedules: false,
    mutatesRewardsOrCursors: false,
    createdAt: nowIso,
  };

  store.reflectionActions![actionId] = draft;
  if (input.createSourceTask) {
    input.createSourceTask(draft);
  }
  bump(store, nowIso);
  return { draft, duplicate: false };
}

/* -------------------------------------------------------------------------- */
/* 5. PRIVACY & LIFECYCLE CONTROLS                                            */
/* -------------------------------------------------------------------------- */

export function setReflectionPrivacy(
  store: UnifiedMemoryStore,
  patch: Partial<ReflectionPrivacySettings>,
  nowIso = new Date().toISOString()
): ReflectionPrivacySettings {
  ensureReflectionContainers(store);
  store.reflectionPrivacy = {
    ...store.reflectionPrivacy!,
    ...patch,
  };
  bump(store, nowIso);
  return store.reflectionPrivacy;
}

export function toggleSaveReflection(
  store: UnifiedMemoryStore,
  reflectionId: string,
  saved: boolean,
  nowIso = new Date().toISOString()
): ReflectionRecord | null {
  ensureReflectionContainers(store);
  const refl = store.reflections![reflectionId];
  if (!refl || refl.ownerId !== store.userId || refl.deleted) return null;
  refl.saved = saved;
  refl.updatedAt = nowIso;
  bump(store, nowIso);
  return refl;
}

export function deleteReflection(
  store: UnifiedMemoryStore,
  reflectionId: string,
  nowIso = new Date().toISOString()
): boolean {
  ensureReflectionContainers(store);
  const refl = store.reflections![reflectionId];
  if (!refl || refl.ownerId !== store.userId) return false;
  refl.deleted = true;
  refl.updatedAt = nowIso;
  if (!store.deletedTombstones) store.deletedTombstones = {};
  store.deletedTombstones[reflectionId] = nowIso;
  bump(store, nowIso);
  return true;
}

export function resolveReflectionTimezone(preferredTimezone?: string | null): string {
  const candidate = typeof preferredTimezone === 'string' ? preferredTimezone.trim() : '';
  if (candidate) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date());
      return candidate;
    } catch {
      // fall through to browser local timezone
    }
  }
  try {
    const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (localTz) return localTz;
  } catch {
    // ignore
  }
  return 'UTC';
}

/**
 * Resolves the local calendar day boundaries (00:00:00 in `timezone` -> `now`)
 * safely across timezones (including IST +05:30 and DST transitions).
 */
export function resolveLocalDayReflectionWindow(
  now: Date = new Date(),
  preferredTimezone?: string | null
): {
  timezone: string;
  localDateKey: string;
  periodStartIso: string;
  periodEndIso: string;
} {
  const timezone = resolveReflectionTimezone(preferredTimezone);
  const localDateKey = formatDateInTimezone(now, timezone);

  // Find the exact UTC instant corresponding to 00:00:00 of `localDateKey` in `timezone`.
  // Start with a 24h-bounded binary/hour scan around `now` so DST 23h/25h days are exact.
  const endMs = now.getTime();
  let startMs = endMs;
  for (let probeMs = endMs; probeMs >= endMs - 26 * 3600 * 1000; probeMs -= 15 * 60 * 1000) {
    if (formatDateInTimezone(probeMs, timezone) === localDateKey) {
      startMs = probeMs;
    } else if (startMs < endMs) {
      break;
    }
  }
  // Refine down to the minute boundary where localDateKey starts
  while (startMs > endMs - 26 * 3600 * 1000 && formatDateInTimezone(startMs - 60_000, timezone) === localDateKey) {
    startMs -= 60_000;
  }
  const startDate = new Date(startMs);
  startDate.setSeconds(0, 0);

  return {
    timezone,
    localDateKey,
    periodStartIso: startDate.toISOString(),
    periodEndIso: now.toISOString(),
  };
}

export function hasDailyReflectionForLocalDate(
  store: UnifiedMemoryStore,
  localDateKey: string,
  timezone: string
): boolean {
  return Object.values(store.reflections ?? {}).some(
    (r) =>
      !r.deleted &&
      r.ownerId === store.userId &&
      r.kind === 'daily' &&
      formatDateInTimezone(r.periodEndIso, timezone) === localDateKey
  );
}
