import type { DecisionEntry } from '../types/features15.ts';
import { DEFAULT_TIMEZONE, formatDateInTimezone, getTodayDateString } from './dateTime.ts';

export type DecisionCategory = DecisionEntry['category'];

export type OutcomeClassification =
  | 'better_than_expected'
  | 'as_expected'
  | 'worse_than_expected'
  | 'inconclusive'
  | 'not_applicable';

export interface StructuredReflectionPrompts {
  correctAssumptions?: string;
  incorrectAssumptions?: string;
  missingInformation?: string;
  externalFactors?: string;
  whatWouldChange?: string;
  hindsightCheck?: string;
}

export interface ParsedDecisionReflection {
  outcomeClassification?: OutcomeClassification;
  notes: string;
  prompts: StructuredReflectionPrompts;
  isStructured: boolean;
}

export interface SanitizedDecisionEntry extends DecisionEntry {
  validConfidenceScore: number | null;
  validSuccessRating: number | null;
  parsedReflection: ParsedDecisionReflection;
  createdDateKey: string;
  reviewedDateKey: string | null;
}

export interface DecisionOverviewMetrics {
  totalDecisions: number;
  reviewedCount: number;
  pendingCount: number;
  overdueCount: number;
  dueTodayCount: number;
  upcomingCount: number;
  avgConfidence: number | null;
  confidenceObservationCount: number;
  avgSuccessRating: number | null;
  ratingObservationCount: number;
  categoryCounts: Record<DecisionCategory, number>;
}

export interface ConfidenceBucket {
  id: 'low' | 'moderate' | 'high' | 'very_high';
  label: string;
  rangeLabel: string;
  count: number;
  reviewedCount: number;
  avgSuccessRating: number | null;
  ratingCount: number;
}

export interface ConfidenceCalibrationReport {
  eligible: boolean;
  minimumRequiredReviews: number;
  reviewedCount: number;
  validRatedReviewCount: number;
  avgConfidenceAll: number | null;
  avgConfidenceReviewed: number | null;
  avgSuccessRating: number | null;
  buckets: ConfidenceBucket[];
  insufficientReason: string | null;
  descriptiveObservations: string[];
  methodologyNote: string;
}

export interface CategoryIntelligenceItem {
  category: DecisionCategory;
  label: string;
  isPrivateDomain: boolean;
  totalCount: number;
  reviewedCount: number;
  pendingCount: number;
  avgConfidence: number | null;
  confidenceCount: number;
  avgSuccessRating: number | null;
  ratingCount: number;
  outcomeDistribution: Record<OutcomeClassification, number>;
  comparabilityNote: string;
}

export interface ExpectedVsActualItem {
  id: string;
  title: string;
  category: DecisionCategory;
  isPrivateDomain: boolean;
  createdAt: string;
  createdDateKey: string;
  rationale: string;
  expectedOutcome: string;
  confidenceScore: number | null;
  expectedReviewDate: string;
  actualOutcome: string;
  successRating: number | null;
  reviewedAt: string | null;
  reviewedDateKey: string | null;
  lessonsLearned: string;
  outcomeClassification: OutcomeClassification | null;
  reflectionNotes: string;
  prompts: StructuredReflectionPrompts;
}

export type DecisionLifecycleStage =
  | 'created'
  | 'expected_review'
  | 'reviewed'
  | 'lessons_recorded';

export interface DecisionTimelineItem {
  id: string;
  title: string;
  category: DecisionCategory;
  isPrivateDomain: boolean;
  status: 'pending_review' | 'reviewed';
  reviewUrgency: 'overdue' | 'due_today' | 'upcoming' | 'reviewed';
  stage: DecisionLifecycleStage;
  createdDateKey: string;
  expectedReviewDate: string;
  reviewedDateKey: string | null;
  confidenceScore: number | null;
  successRating: number | null;
  outcomeClassification: OutcomeClassification | null;
}

export interface DecisionInsight {
  id: string;
  title: string;
  description: string;
  evidence: string;
  observationCount: number;
  period: string;
  calculationBasis: string;
  limitation: string;
  tone: 'info' | 'attention' | 'neutral';
}

export interface DecisionReportSummary {
  totalDecisions: number;
  reviewedCount: number;
  pendingCount: number;
  overdueCount: number;
  avgConfidence: number | null;
  avgSuccessRating: number | null;
  categoryCounts: Record<DecisionCategory, number>;
  includedSensitiveDetails: boolean;
  lessonsLearnedSnippets: Array<{
    category: DecisionCategory;
    title: string;
    lessonsLearned: string;
  }>;
}

export const MIN_CALIBRATION_REVIEWS = 5;

export const DECISION_CATEGORY_LABELS: Record<DecisionCategory, string> = {
  academic: 'Academic',
  career: 'Career',
  financial: 'Financial',
  personal: 'Personal',
  health: 'Health',
};

export const PRIVATE_DECISION_CATEGORIES = new Set<DecisionCategory>([
  'financial',
  'health',
  'personal',
]);

export const OUTCOME_CLASSIFICATION_LABELS: Record<OutcomeClassification, string> = {
  better_than_expected: 'Better than expected',
  as_expected: 'As expected',
  worse_than_expected: 'Worse than expected',
  inconclusive: 'Inconclusive',
  not_applicable: 'Not applicable',
};

const STRUCTURED_REFLECTION_PREFIX = '__FF_DECISION_REVIEW_V1__:';
const VALID_CATEGORIES = new Set<DecisionCategory>([
  'career',
  'academic',
  'financial',
  'personal',
  'health',
]);
const VALID_OUTCOME_CLASSES = new Set<OutcomeClassification>([
  'better_than_expected',
  'as_expected',
  'worse_than_expected',
  'inconclusive',
  'not_applicable',
]);

function roundTo(value: number, decimals = 1): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function encodeStructuredReflection(input: {
  outcomeClassification?: OutcomeClassification;
  notes?: string;
  prompts?: StructuredReflectionPrompts;
}): string {
  const payload: {
    outcomeClassification?: OutcomeClassification;
    notes?: string;
    prompts?: StructuredReflectionPrompts;
  } = {};

  if (
    input.outcomeClassification &&
    VALID_OUTCOME_CLASSES.has(input.outcomeClassification)
  ) {
    payload.outcomeClassification = input.outcomeClassification;
  }
  const cleanNotes = typeof input.notes === 'string' ? input.notes.trim() : '';
  if (cleanNotes) {
    payload.notes = cleanNotes.slice(0, 700);
  }
  if (input.prompts) {
    const cleanPrompts: StructuredReflectionPrompts = {};
    const keys: Array<keyof StructuredReflectionPrompts> = [
      'correctAssumptions',
      'incorrectAssumptions',
      'missingInformation',
      'externalFactors',
      'whatWouldChange',
      'hindsightCheck',
    ];
    for (const k of keys) {
      const val = input.prompts[k];
      if (typeof val === 'string' && val.trim()) {
        cleanPrompts[k] = val.trim().slice(0, 220);
      }
    }
    if (Object.keys(cleanPrompts).length > 0) {
      payload.prompts = cleanPrompts;
    }
  }

  if (
    !payload.outcomeClassification &&
    !payload.prompts &&
    payload.notes
  ) {
    return payload.notes;
  }
  if (
    !payload.outcomeClassification &&
    !payload.prompts &&
    !payload.notes
  ) {
    return '';
  }

  const encoded = `${STRUCTURED_REFLECTION_PREFIX}${JSON.stringify(payload)}`;
  return encoded.slice(0, 2000);
}

export function parseStructuredReflection(
  raw: string | undefined | null
): ParsedDecisionReflection {
  if (!raw || typeof raw !== 'string') {
    return { notes: '', prompts: {}, isStructured: false };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { notes: '', prompts: {}, isStructured: false };
  }
  if (trimmed.startsWith(STRUCTURED_REFLECTION_PREFIX)) {
    try {
      const json = trimmed.slice(STRUCTURED_REFLECTION_PREFIX.length);
      const parsed = JSON.parse(json) as {
        outcomeClassification?: OutcomeClassification;
        notes?: string;
        prompts?: StructuredReflectionPrompts;
      };
      return {
        outcomeClassification:
          parsed.outcomeClassification &&
          VALID_OUTCOME_CLASSES.has(parsed.outcomeClassification)
            ? parsed.outcomeClassification
            : undefined,
        notes: typeof parsed.notes === 'string' ? parsed.notes : '',
        prompts:
          parsed.prompts && typeof parsed.prompts === 'object'
            ? parsed.prompts
            : {},
        isStructured: true,
      };
    } catch {
      return { notes: trimmed, prompts: {}, isStructured: false };
    }
  }
  return { notes: trimmed, prompts: {}, isStructured: false };
}

function toSafeDateKey(
  raw: string | undefined | null,
  timezone: string
): string {
  if (!raw || typeof raw !== 'string') return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
    return raw.trim();
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '';
  return formatDateInTimezone(parsed, timezone);
}

export function sanitizeDecisionEntries(
  entries: Array<DecisionEntry & { deletedAt?: string | null; updatedAt?: string }>,
  uid?: string,
  timezone = DEFAULT_TIMEZONE
): SanitizedDecisionEntry[] {
  if (!Array.isArray(entries)) return [];
  const targetUid = typeof uid === 'string' && uid.trim() ? uid.trim() : null;
  const byId = new Map<string, DecisionEntry & { deletedAt?: string | null; updatedAt?: string }>();

  for (const item of entries) {
    if (!item || typeof item !== 'object') continue;
    if (!item.id || typeof item.id !== 'string') continue;
    if (!item.title || typeof item.title !== 'string' || !item.title.trim()) continue;
    if (item.deletedAt) continue;
    if (targetUid && item.userId && item.userId !== targetUid) continue;

    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, item);
    } else {
      const existingTs = existing.reviewedAt || existing.updatedAt || existing.createdAt || '';
      const nextTs = item.reviewedAt || item.updatedAt || item.createdAt || '';
      if (nextTs >= existingTs) {
        byId.set(item.id, item);
      }
    }
  }

  const sanitized: SanitizedDecisionEntry[] = [];
  for (const entry of byId.values()) {
    const category: DecisionCategory = VALID_CATEGORIES.has(entry.category)
      ? entry.category
      : 'personal';

    const rawConf = entry.confidenceScore;
    const validConfidenceScore =
      typeof rawConf === 'number' &&
      Number.isFinite(rawConf) &&
      rawConf >= 1 &&
      rawConf <= 10
        ? Math.round(rawConf * 10) / 10
        : null;

    const rawRating = entry.successRating;
    const validSuccessRating =
      typeof rawRating === 'number' &&
      Number.isFinite(rawRating) &&
      rawRating >= 1 &&
      rawRating <= 5
        ? Math.round(rawRating * 10) / 10
        : null;

    const status: 'pending_review' | 'reviewed' =
      entry.status === 'reviewed' ? 'reviewed' : 'pending_review';

    const createdDateKey =
      toSafeDateKey(entry.createdAt, timezone) || getTodayDateString(timezone);
    const reviewedDateKey =
      status === 'reviewed' && entry.reviewedAt
        ? toSafeDateKey(entry.reviewedAt, timezone) || null
        : null;

    sanitized.push({
      ...entry,
      category,
      status,
      validConfidenceScore,
      validSuccessRating,
      parsedReflection: parseStructuredReflection(entry.reflection),
      createdDateKey,
      reviewedDateKey,
    });
  }

  return sanitized.sort((a, b) =>
    (b.createdAt || '').localeCompare(a.createdAt || '')
  );
}

export function computeDecisionOverview(
  decisions: SanitizedDecisionEntry[],
  timezone = DEFAULT_TIMEZONE,
  now = new Date()
): DecisionOverviewMetrics {
  const todayStr = formatDateInTimezone(now, timezone);
  const categoryCounts: Record<DecisionCategory, number> = {
    academic: 0,
    career: 0,
    financial: 0,
    personal: 0,
    health: 0,
  };

  let reviewedCount = 0;
  let pendingCount = 0;
  let overdueCount = 0;
  let dueTodayCount = 0;
  let upcomingCount = 0;

  let confSum = 0;
  let confCount = 0;
  let ratingSum = 0;
  let ratingCount = 0;

  for (const d of decisions) {
    categoryCounts[d.category] += 1;
    if (d.validConfidenceScore !== null) {
      confSum += d.validConfidenceScore;
      confCount += 1;
    }

    if (d.status === 'reviewed') {
      reviewedCount += 1;
      if (d.validSuccessRating !== null) {
        ratingSum += d.validSuccessRating;
        ratingCount += 1;
      }
    } else {
      pendingCount += 1;
      if (d.expectedReviewDate) {
        if (d.expectedReviewDate < todayStr) {
          overdueCount += 1;
        } else if (d.expectedReviewDate === todayStr) {
          dueTodayCount += 1;
        } else {
          upcomingCount += 1;
        }
      } else {
        upcomingCount += 1;
      }
    }
  }

  return {
    totalDecisions: decisions.length,
    reviewedCount,
    pendingCount,
    overdueCount,
    dueTodayCount,
    upcomingCount,
    avgConfidence: confCount > 0 ? roundTo(confSum / confCount, 1) : null,
    confidenceObservationCount: confCount,
    avgSuccessRating: ratingCount > 0 ? roundTo(ratingSum / ratingCount, 1) : null,
    ratingObservationCount: ratingCount,
    categoryCounts,
  };
}

export function computeConfidenceCalibration(
  decisions: SanitizedDecisionEntry[]
): ConfidenceCalibrationReport {
  const allWithConf = decisions.filter((d) => d.validConfidenceScore !== null);
  const reviewed = decisions.filter((d) => d.status === 'reviewed');
  const reviewedWithConf = reviewed.filter((d) => d.validConfidenceScore !== null);
  const reviewedWithBoth = reviewedWithConf.filter(
    (d) => d.validSuccessRating !== null
  );

  const avgConfidenceAll =
    allWithConf.length > 0
      ? roundTo(
          allWithConf.reduce((s, d) => s + (d.validConfidenceScore ?? 0), 0) /
            allWithConf.length,
          1
        )
      : null;

  const avgConfidenceReviewed =
    reviewedWithConf.length > 0
      ? roundTo(
          reviewedWithConf.reduce((s, d) => s + (d.validConfidenceScore ?? 0), 0) /
            reviewedWithConf.length,
          1
        )
      : null;

  const avgSuccessRating =
    reviewedWithBoth.length > 0
      ? roundTo(
          reviewedWithBoth.reduce((s, d) => s + (d.validSuccessRating ?? 0), 0) /
            reviewedWithBoth.length,
          1
        )
      : null;

  const bucketSpecs: Array<{
    id: ConfidenceBucket['id'];
    label: string;
    rangeLabel: string;
    min: number;
    max: number;
  }> = [
    { id: 'low', label: 'Low Confidence', rangeLabel: '1–3 / 10', min: 1, max: 3.99 },
    {
      id: 'moderate',
      label: 'Moderate Confidence',
      rangeLabel: '4–6 / 10',
      min: 4,
      max: 6.99,
    },
    { id: 'high', label: 'High Confidence', rangeLabel: '7–8 / 10', min: 7, max: 8.99 },
    {
      id: 'very_high',
      label: 'Very High Confidence',
      rangeLabel: '9–10 / 10',
      min: 9,
      max: 10.01,
    },
  ];

  const buckets: ConfidenceBucket[] = bucketSpecs.map((spec) => {
    const inBucket = allWithConf.filter(
      (d) =>
        (d.validConfidenceScore ?? 0) >= spec.min &&
        (d.validConfidenceScore ?? 0) <= spec.max
    );
    const revBucket = inBucket.filter((d) => d.status === 'reviewed');
    const ratedBucket = revBucket.filter((d) => d.validSuccessRating !== null);
    return {
      id: spec.id,
      label: spec.label,
      rangeLabel: spec.rangeLabel,
      count: inBucket.length,
      reviewedCount: revBucket.length,
      avgSuccessRating:
        ratedBucket.length > 0
          ? roundTo(
              ratedBucket.reduce((s, d) => s + (d.validSuccessRating ?? 0), 0) /
                ratedBucket.length,
              1
            )
          : null,
      ratingCount: ratedBucket.length,
    };
  });

  const eligible = reviewedWithBoth.length >= MIN_CALIBRATION_REVIEWS;
  const insufficientReason = eligible
    ? null
    : 'More reviewed decisions are needed before a meaningful calibration pattern can be shown.';

  const descriptiveObservations: string[] = [];
  if (eligible) {
    const veryHigh = buckets.find((b) => b.id === 'very_high');
    if (
      veryHigh &&
      veryHigh.ratingCount >= 2 &&
      veryHigh.avgSuccessRating !== null &&
      veryHigh.avgSuccessRating < 3.0
    ) {
      descriptiveObservations.push(
        `Very high confidence decisions (9–10/10, n=${veryHigh.ratingCount}) averaged ${veryHigh.avgSuccessRating}/5 outcome rating.`
      );
    }
    const moderate = buckets.find((b) => b.id === 'moderate');
    if (
      moderate &&
      moderate.ratingCount >= 2 &&
      moderate.avgSuccessRating !== null &&
      moderate.avgSuccessRating >= 3.8
    ) {
      descriptiveObservations.push(
        `Moderate confidence decisions (4–6/10, n=${moderate.ratingCount}) averaged ${moderate.avgSuccessRating}/5 outcome rating.`
      );
    }
    if (descriptiveObservations.length === 0 && avgConfidenceReviewed !== null && avgSuccessRating !== null) {
      descriptiveObservations.push(
        `Across ${reviewedWithBoth.length} rated reviews, average confidence was ${avgConfidenceReviewed}/10 and average outcome rating was ${avgSuccessRating}/5.`
      );
    }
  }

  return {
    eligible,
    minimumRequiredReviews: MIN_CALIBRATION_REVIEWS,
    reviewedCount: reviewed.length,
    validRatedReviewCount: reviewedWithBoth.length,
    avgConfidenceAll,
    avgConfidenceReviewed,
    avgSuccessRating,
    buckets,
    insufficientReason,
    descriptiveObservations,
    methodologyNote:
      'Confidence (1–10) is a subjective pre-decision belief, while Outcome Rating (1–5) is a post-review self-report. Scales are shown separately without equating confidence to probability.',
  };
}

export function buildExpectedVsActualComparisons(
  decisions: SanitizedDecisionEntry[],
  options?: { maskPrivateDetails?: boolean }
): ExpectedVsActualItem[] {
  const maskPrivate = Boolean(options?.maskPrivateDetails);
  return decisions
    .filter((d) => d.status === 'reviewed')
    .map((d) => {
      const isPrivate = PRIVATE_DECISION_CATEGORIES.has(d.category);
      const shouldMask = maskPrivate && isPrivate;
      return {
        id: d.id,
        title: d.title,
        category: d.category,
        isPrivateDomain: isPrivate,
        createdAt: d.createdAt,
        createdDateKey: d.createdDateKey,
        rationale: shouldMask
          ? 'Private rationale hidden while privacy mask is active.'
          : d.rationale || '',
        expectedOutcome: shouldMask
          ? 'Private expected outcome hidden while privacy mask is active.'
          : d.expectedOutcome || '',
        confidenceScore: d.validConfidenceScore,
        expectedReviewDate: d.expectedReviewDate,
        actualOutcome: shouldMask
          ? 'Private actual outcome hidden while privacy mask is active.'
          : d.actualOutcome || '',
        successRating: d.validSuccessRating,
        reviewedAt: d.reviewedAt || null,
        reviewedDateKey: d.reviewedDateKey,
        lessonsLearned: shouldMask
          ? 'Private lessons hidden while privacy mask is active.'
          : d.lessonsLearned || '',
        outcomeClassification: d.parsedReflection.outcomeClassification ?? null,
        reflectionNotes: shouldMask ? '' : d.parsedReflection.notes,
        prompts: shouldMask ? {} : d.parsedReflection.prompts,
      };
    });
}

export function computeCategoryIntelligence(
  decisions: SanitizedDecisionEntry[]
): CategoryIntelligenceItem[] {
  const categories: DecisionCategory[] = [
    'academic',
    'career',
    'financial',
    'personal',
    'health',
  ];

  return categories.map((category) => {
    const items = decisions.filter((d) => d.category === category);
    const reviewed = items.filter((d) => d.status === 'reviewed');
    const pending = items.filter((d) => d.status === 'pending_review');
    const withConf = items.filter((d) => d.validConfidenceScore !== null);
    const withRating = reviewed.filter((d) => d.validSuccessRating !== null);

    const outcomeDistribution: Record<OutcomeClassification, number> = {
      better_than_expected: 0,
      as_expected: 0,
      worse_than_expected: 0,
      inconclusive: 0,
      not_applicable: 0,
    };
    for (const r of reviewed) {
      const cls = r.parsedReflection.outcomeClassification;
      if (cls) outcomeDistribution[cls] += 1;
    }

    return {
      category,
      label: DECISION_CATEGORY_LABELS[category],
      isPrivateDomain: PRIVATE_DECISION_CATEGORIES.has(category),
      totalCount: items.length,
      reviewedCount: reviewed.length,
      pendingCount: pending.length,
      avgConfidence:
        withConf.length > 0
          ? roundTo(
              withConf.reduce((s, d) => s + (d.validConfidenceScore ?? 0), 0) /
                withConf.length,
              1
            )
          : null,
      confidenceCount: withConf.length,
      avgSuccessRating:
        withRating.length > 0
          ? roundTo(
              withRating.reduce((s, d) => s + (d.validSuccessRating ?? 0), 0) /
                withRating.length,
              1
            )
          : null,
      ratingCount: withRating.length,
      outcomeDistribution,
      comparabilityNote:
        'Each category has distinct review horizons and goals; metrics are descriptive and not ranked across domains.',
    };
  });
}

export function buildDecisionTimeline(
  decisions: SanitizedDecisionEntry[],
  timezone = DEFAULT_TIMEZONE,
  now = new Date()
): DecisionTimelineItem[] {
  const todayStr = formatDateInTimezone(now, timezone);
  return decisions.map((d) => {
    let reviewUrgency: DecisionTimelineItem['reviewUrgency'] = 'upcoming';
    if (d.status === 'reviewed') {
      reviewUrgency = 'reviewed';
    } else if (d.expectedReviewDate && d.expectedReviewDate < todayStr) {
      reviewUrgency = 'overdue';
    } else if (d.expectedReviewDate && d.expectedReviewDate === todayStr) {
      reviewUrgency = 'due_today';
    }

    let stage: DecisionLifecycleStage = 'created';
    if (d.status === 'reviewed') {
      stage =
        d.lessonsLearned && d.lessonsLearned.trim().length > 0
          ? 'lessons_recorded'
          : 'reviewed';
    } else if (reviewUrgency === 'overdue' || reviewUrgency === 'due_today') {
      stage = 'expected_review';
    }

    return {
      id: d.id,
      title: d.title,
      category: d.category,
      isPrivateDomain: PRIVATE_DECISION_CATEGORIES.has(d.category),
      status: d.status,
      reviewUrgency,
      stage,
      createdDateKey: d.createdDateKey,
      expectedReviewDate: d.expectedReviewDate,
      reviewedDateKey: d.reviewedDateKey,
      confidenceScore: d.validConfidenceScore,
      successRating: d.validSuccessRating,
      outcomeClassification: d.parsedReflection.outcomeClassification ?? null,
    };
  });
}

export function buildDecisionInsights(
  decisions: SanitizedDecisionEntry[],
  overview: DecisionOverviewMetrics
): DecisionInsight[] {
  if (overview.totalDecisions === 0) return [];
  const insights: DecisionInsight[] = [];

  if (overview.overdueCount > 0) {
    insights.push({
      id: 'overdue_reviews',
      title: 'Decisions past expected review date',
      description: `${overview.overdueCount} pending decision${
        overview.overdueCount > 1 ? 's have' : ' has'
      } passed the scheduled review date without a completed retrospective.`,
      evidence: `${overview.overdueCount} overdue out of ${overview.pendingCount} pending decisions.`,
      observationCount: overview.overdueCount,
      period: 'All recorded pending decisions',
      calculationBasis: 'status === "pending_review" and expectedReviewDate < today',
      limitation: 'Does not imply poor outcome; review may simply be deferred.',
      tone: 'attention',
    });
  }

  if (
    overview.totalDecisions >= 3 &&
    overview.pendingCount / overview.totalDecisions >= 0.6
  ) {
    const pct = Math.round((overview.pendingCount / overview.totalDecisions) * 100);
    insights.push({
      id: 'high_unreviewed_ratio',
      title: 'Most recorded decisions are still awaiting review',
      description: `${pct}% of recorded decisions (${overview.pendingCount}/${overview.totalDecisions}) remain unreviewed, limiting outcome feedback.`,
      evidence: `${overview.pendingCount} pending vs ${overview.reviewedCount} reviewed.`,
      observationCount: overview.totalDecisions,
      period: 'Full Decision Journal history',
      calculationBasis: 'pendingCount / totalDecisions >= 0.60',
      limitation: 'Long-horizon decisions (90–180 days) naturally remain pending until due.',
      tone: 'info',
    });
  }

  if (
    overview.reviewedCount >= 2 &&
    overview.ratingObservationCount < overview.reviewedCount
  ) {
    const missing = overview.reviewedCount - overview.ratingObservationCount;
    insights.push({
      id: 'missing_outcome_ratings',
      title: 'Outcome ratings missing on some reviewed decisions',
      description: `${missing} reviewed decision${
        missing > 1 ? 's do' : ' does'
      } not include a 1–5 outcome rating.`,
      evidence: `${overview.ratingObservationCount} rated out of ${overview.reviewedCount} reviewed entries.`,
      observationCount: overview.reviewedCount,
      period: 'Reviewed decisions',
      calculationBasis: 'reviewed entries lacking valid 1–5 successRating',
      limitation: 'Missing ratings are excluded from averages rather than treated as zero.',
      tone: 'neutral',
    });
  }

  return insights;
}

export function buildDecisionReportSummary(
  decisions: SanitizedDecisionEntry[],
  options?: { includeSensitiveDetails?: boolean; timezone?: string }
): DecisionReportSummary {
  const includeSensitiveDetails = Boolean(options?.includeSensitiveDetails);
  const overview = computeDecisionOverview(
    decisions,
    options?.timezone || DEFAULT_TIMEZONE
  );

  const lessonsLearnedSnippets = decisions
    .filter((d) => d.status === 'reviewed' && d.lessonsLearned && d.lessonsLearned.trim())
    .filter(
      (d) =>
        includeSensitiveDetails || !PRIVATE_DECISION_CATEGORIES.has(d.category)
    )
    .slice(0, 10)
    .map((d) => ({
      category: d.category,
      title: d.title,
      lessonsLearned: d.lessonsLearned!.trim(),
    }));

  return {
    totalDecisions: overview.totalDecisions,
    reviewedCount: overview.reviewedCount,
    pendingCount: overview.pendingCount,
    overdueCount: overview.overdueCount,
    avgConfidence: overview.avgConfidence,
    avgSuccessRating: overview.avgSuccessRating,
    categoryCounts: overview.categoryCounts,
    includedSensitiveDetails: includeSensitiveDetails,
    lessonsLearnedSnippets,
  };
}
