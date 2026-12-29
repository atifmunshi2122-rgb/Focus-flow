import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_CALIBRATION_REVIEWS,
  buildDecisionInsights,
  buildDecisionReportSummary,
  buildDecisionTimeline,
  buildExpectedVsActualComparisons,
  computeCategoryIntelligence,
  computeConfidenceCalibration,
  computeDecisionOverview,
  encodeStructuredReflection,
  parseStructuredReflection,
  sanitizeDecisionEntries,
} from '../src/lib/decisionIntelligenceEngine.ts';
import type { DecisionEntry } from '../src/types/features15.ts';

function makeDecision(
  overrides: Partial<DecisionEntry> & { deletedAt?: string | null }
): DecisionEntry & { deletedAt?: string | null } {
  return {
    id: 'dec-1',
    userId: 'user-a',
    title: 'Adopt spaced repetition schedule',
    category: 'academic',
    rationale: 'Retention dropped after 2 weeks without review.',
    expectedOutcome: 'Higher recall after 30 days.',
    confidenceScore: 8,
    expectedReviewDate: '2026-12-20',
    reviewIntervalDays: 30,
    status: 'pending_review',
    createdAt: '2026-11-20T10:00:00.000Z',
    ...overrides,
  };
}

test('1. Data integrity: excludes deleted/cross-user/invalid records, deduplicates IDs, and never treats missing ratings as zero', () => {
  const raw = [
    makeDecision({ id: 'd1', userId: 'user-a', confidenceScore: 8 }),
    makeDecision({ id: 'd1', userId: 'user-a', confidenceScore: 9, status: 'reviewed', reviewedAt: '2026-12-25T10:00:00.000Z' }),
    makeDecision({ id: 'd2', userId: 'user-b', title: 'Other user secret' }),
    makeDecision({ id: 'd3', userId: 'user-a', deletedAt: '2026-12-22T00:00:00.000Z' }),
    makeDecision({ id: 'd4', userId: 'user-a', confidenceScore: 99, status: 'reviewed' }),
  ];

  const clean = sanitizeDecisionEntries(raw, 'user-a', 'Asia/Kolkata');
  assert.equal(clean.length, 2);
  const d1 = clean.find((d) => d.id === 'd1')!;
  assert.equal(d1.status, 'reviewed');
  assert.equal(d1.validConfidenceScore, 9);
  assert.equal(d1.validSuccessRating, null);

  const d4 = clean.find((d) => d.id === 'd4')!;
  assert.equal(d4.validConfidenceScore, null);
  assert.equal(d4.validSuccessRating, null);

  const overview = computeDecisionOverview(clean, 'Asia/Kolkata', new Date('2026-12-29T12:00:00Z'));
  assert.equal(overview.totalDecisions, 2);
  assert.equal(overview.reviewedCount, 2);
  assert.equal(overview.avgConfidence, 9);
  assert.equal(overview.confidenceObservationCount, 1);
  assert.equal(overview.avgSuccessRating, null);
  assert.equal(overview.ratingObservationCount, 0);
});

test('2. Confidence calibration suppresses patterns below minimum sample size and enables at threshold', () => {
  const smallSet = sanitizeDecisionEntries(
    [
      makeDecision({ id: '1', status: 'reviewed', confidenceScore: 8, successRating: 4 }),
      makeDecision({ id: '2', status: 'reviewed', confidenceScore: 9, successRating: 5 }),
      makeDecision({ id: '3', status: 'reviewed', confidenceScore: 6, successRating: 3 }),
      makeDecision({ id: '4', status: 'reviewed', confidenceScore: 7 }), // missing rating
    ],
    'user-a'
  );

  const smallCal = computeConfidenceCalibration(smallSet);
  assert.equal(smallCal.eligible, false);
  assert.equal(smallCal.validRatedReviewCount, 3);
  assert.equal(smallCal.minimumRequiredReviews, MIN_CALIBRATION_REVIEWS);
  assert.equal(
    smallCal.insufficientReason,
    'More reviewed decisions are needed before a meaningful calibration pattern can be shown.'
  );
  assert.equal(smallCal.descriptiveObservations.length, 0);

  const fullSet = sanitizeDecisionEntries(
    [
      makeDecision({ id: '1', status: 'reviewed', confidenceScore: 9, successRating: 2 }),
      makeDecision({ id: '2', status: 'reviewed', confidenceScore: 10, successRating: 2 }),
      makeDecision({ id: '3', status: 'reviewed', confidenceScore: 5, successRating: 4 }),
      makeDecision({ id: '4', status: 'reviewed', confidenceScore: 6, successRating: 4 }),
      makeDecision({ id: '5', status: 'reviewed', confidenceScore: 8, successRating: 5 }),
    ],
    'user-a'
  );

  const fullCal = computeConfidenceCalibration(fullSet);
  assert.equal(fullCal.eligible, true);
  assert.equal(fullCal.validRatedReviewCount, 5);
  assert.equal(fullCal.avgConfidenceReviewed, 7.6);
  assert.equal(fullCal.avgSuccessRating, 3.4);
  assert.ok(fullCal.descriptiveObservations.length >= 1);
});

test('3. Structured reflection codec preserves legacy plain text and supports outcome classifications', () => {
  const legacy = parseStructuredReflection('Legacy plain text reflection');
  assert.equal(legacy.isStructured, false);
  assert.equal(legacy.notes, 'Legacy plain text reflection');
  assert.equal(legacy.outcomeClassification, undefined);

  const encoded = encodeStructuredReflection({
    outcomeClassification: 'inconclusive',
    notes: 'Mixed early signals',
    prompts: {
      externalFactors: 'Midterm schedule shifted',
      whatWouldChange: 'Use a 60-day horizon',
    },
  });
  const decoded = parseStructuredReflection(encoded);
  assert.equal(decoded.isStructured, true);
  assert.equal(decoded.outcomeClassification, 'inconclusive');
  assert.equal(decoded.notes, 'Mixed early signals');
  assert.equal(decoded.prompts.externalFactors, 'Midterm schedule shifted');
});

test('4. Timeline & overview distinguish overdue, due today, upcoming, and reviewed without auto-marking reviewed', () => {
  const now = new Date('2026-12-29T10:00:00Z'); // Asia/Kolkata = 2026-12-29
  const entries = sanitizeDecisionEntries(
    [
      makeDecision({ id: 'overdue', status: 'pending_review', expectedReviewDate: '2026-12-20' }),
      makeDecision({ id: 'today', status: 'pending_review', expectedReviewDate: '2026-12-29' }),
      makeDecision({ id: 'upcoming', status: 'pending_review', expectedReviewDate: '2027-01-15' }),
      makeDecision({
        id: 'done',
        status: 'reviewed',
        expectedReviewDate: '2026-12-10',
        reviewedAt: '2026-12-12T08:00:00.000Z',
        lessonsLearned: 'Validated.',
      }),
    ],
    'user-a',
    'Asia/Kolkata'
  );

  const overview = computeDecisionOverview(entries, 'Asia/Kolkata', now);
  assert.equal(overview.overdueCount, 1);
  assert.equal(overview.dueTodayCount, 1);
  assert.equal(overview.upcomingCount, 1);
  assert.equal(overview.reviewedCount, 1);

  const timeline = buildDecisionTimeline(entries, 'Asia/Kolkata', now);
  assert.equal(timeline.find((t) => t.id === 'overdue')?.reviewUrgency, 'overdue');
  assert.equal(timeline.find((t) => t.id === 'today')?.reviewUrgency, 'due_today');
  assert.equal(timeline.find((t) => t.id === 'upcoming')?.reviewUrgency, 'upcoming');
  assert.equal(timeline.find((t) => t.id === 'done')?.stage, 'lessons_recorded');

  const insights = buildDecisionInsights(entries, overview);
  assert.ok(insights.some((i) => i.id === 'overdue_reviews'));
});

test('5. Privacy gating masks Financial, Health, and Personal details unless explicitly opted in', () => {
  const entries = sanitizeDecisionEntries(
    [
      makeDecision({
        id: 'fin-1',
        category: 'financial',
        status: 'reviewed',
        rationale: 'Private portfolio allocation',
        actualOutcome: 'Saved 20%',
        lessonsLearned: 'Automate SIP',
      }),
      makeDecision({
        id: 'acad-1',
        category: 'academic',
        status: 'reviewed',
        rationale: 'Study OS order',
        actualOutcome: 'Passed exam',
        lessonsLearned: 'Revise weekly',
      }),
    ],
    'user-a'
  );

  const masked = buildExpectedVsActualComparisons(entries, { maskPrivateDetails: true });
  const finComp = masked.find((c) => c.id === 'fin-1')!;
  assert.equal(finComp.isPrivateDomain, true);
  assert.match(finComp.rationale, /Private rationale hidden/);
  assert.match(finComp.lessonsLearned, /Private lessons hidden/);

  const defaultReport = buildDecisionReportSummary(entries);
  assert.equal(defaultReport.includedSensitiveDetails, false);
  assert.equal(defaultReport.lessonsLearnedSnippets.length, 1);
  assert.equal(defaultReport.lessonsLearnedSnippets[0].category, 'academic');

  const optedInReport = buildDecisionReportSummary(entries, {
    includeSensitiveDetails: true,
  });
  assert.equal(optedInReport.lessonsLearnedSnippets.length, 2);

  const catIntel = computeCategoryIntelligence(entries);
  assert.equal(catIntel.find((c) => c.category === 'financial')?.isPrivateDomain, true);
  assert.equal(catIntel.find((c) => c.category === 'health')?.isPrivateDomain, true);
});
