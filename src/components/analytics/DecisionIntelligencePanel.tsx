import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Brain,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  ExternalLink,
  Info,
  Layers,
  Scale,
  Shield,
  Sparkles,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { DEFAULT_TIMEZONE } from '../../lib/dateTime.ts';
import type { DecisionEntry } from '../../types/features15.ts';
import {
  DECISION_CATEGORY_LABELS,
  OUTCOME_CLASSIFICATION_LABELS,
  buildDecisionInsights,
  buildDecisionTimeline,
  buildExpectedVsActualComparisons,
  computeCategoryIntelligence,
  computeConfidenceCalibration,
  computeDecisionOverview,
  sanitizeDecisionEntries,
  type DecisionCategory,
  type DecisionTimelineItem,
} from '../../lib/decisionIntelligenceEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';

interface DecisionIntelligencePanelProps {
  onOpenDecisionJournal?: (decisionId?: string) => void;
}

export const DecisionIntelligencePanel: React.FC<
  DecisionIntelligencePanelProps
> = ({ onOpenDecisionJournal }) => {
  const { user, settings } = useApp();
  const activeUid = user?.id || 'usr_guest';
  const storageKey = `focusflow_${activeUid}_decision_journal_v1`;
  const tz = settings?.timezone || DEFAULT_TIMEZONE;

  const [rawDecisions, setRawDecisions] = useState<DecisionEntry[]>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [loading, setLoading] = useState(true);
  const [maskPrivateDetails, setMaskPrivateDetails] = useState(true);
  const [timelineStatusFilter, setTimelineStatusFilter] = useState<
    'all' | 'pending' | 'due' | 'reviewed'
  >('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DecisionCategory>(
    'all'
  );
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [activeSubSection, setActiveSubSection] = useState<
    'overview' | 'calibration' | 'outcomes' | 'categories' | 'timeline'
  >('overview');

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setRawDecisions(parsed);
      }
    } catch {
      // ignore
    }

    api
      .getDecisionEntries()
      .then((remote) => {
        if (mounted && Array.isArray(remote)) {
          setRawDecisions(remote);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [storageKey]);

  const decisions = useMemo(
    () => sanitizeDecisionEntries(rawDecisions, activeUid, tz),
    [rawDecisions, activeUid, tz]
  );

  const overview = useMemo(
    () => computeDecisionOverview(decisions, tz),
    [decisions, tz]
  );

  const calibration = useMemo(
    () => computeConfidenceCalibration(decisions),
    [decisions]
  );

  const categoryIntel = useMemo(
    () => computeCategoryIntelligence(decisions),
    [decisions]
  );

  const comparisons = useMemo(
    () =>
      buildExpectedVsActualComparisons(decisions, {
        maskPrivateDetails,
      }).filter((item) =>
        categoryFilter === 'all' ? true : item.category === categoryFilter
      ),
    [decisions, maskPrivateDetails, categoryFilter]
  );

  const timelineItems = useMemo(() => {
    const all = buildDecisionTimeline(decisions, tz);
    return all.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false;
      }
      if (timelineStatusFilter === 'pending' && item.status !== 'pending_review') {
        return false;
      }
      if (
        timelineStatusFilter === 'due' &&
        item.reviewUrgency !== 'overdue' &&
        item.reviewUrgency !== 'due_today'
      ) {
        return false;
      }
      if (timelineStatusFilter === 'reviewed' && item.status !== 'reviewed') {
        return false;
      }
      if (dateFrom && item.createdDateKey < dateFrom) return false;
      if (dateTo && item.createdDateKey > dateTo) return false;
      return true;
    });
  }, [decisions, tz, categoryFilter, timelineStatusFilter, dateFrom, dateTo]);

  const pendingQueue = useMemo(
    () =>
      buildDecisionTimeline(decisions, tz).filter(
        (item) => item.status === 'pending_review'
      ),
    [decisions, tz]
  );

  const insights = useMemo(
    () => buildDecisionInsights(decisions, overview),
    [decisions, overview]
  );

  const handleOpenEntry = (decisionId?: string) => {
    if (decisionId) {
      try {
        sessionStorage.setItem('focusflow_selected_decision_id', decisionId);
      } catch {
        // ignore
      }
    }
    onOpenDecisionJournal?.(decisionId);
  };

  if (!loading && decisions.length === 0) {
    return (
      <ThemeCard className="p-8 text-center space-y-3">
        <Brain className="w-10 h-10 mx-auto text-indigo-400" />
        <h3 className="text-base font-bold text-[var(--ff-text-primary)]">
          No Recorded Decisions Yet
        </h3>
        <p className="text-xs text-[var(--ff-text-muted)] max-w-md mx-auto">
          Log strategic choices in your Decision Journal to unlock confidence calibration, expected-vs-actual outcome comparisons, and timeline intelligence.
        </p>
        {onOpenDecisionJournal && (
          <div className="pt-2">
            <ThemeButton
              variant="primary"
              size="sm"
              onClick={() => handleOpenEntry()}
            >
              Open Decision Journal
            </ThemeButton>
          </div>
        )}
      </ThemeCard>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Privacy Controls */}
      <ThemeCard className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-indigo-400" />
              <h3 className="text-base font-bold text-[var(--ff-text-primary)]">
                Decision Intelligence Center
              </h3>
              <ThemeBadge tone="accent">Zero-AI Deterministic</ThemeBadge>
            </div>
            <p className="text-xs text-[var(--ff-text-muted)]">
              Compare recorded expectations, subjective confidence (1–10), and verified retrospective outcomes from your Decision Journal.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ThemeButton
              variant={maskPrivateDetails ? 'secondary' : 'primary'}
              size="sm"
              onClick={() => setMaskPrivateDetails((v) => !v)}
            >
              {maskPrivateDetails ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Private Details Masked</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>Showing All Rationale</span>
                </>
              )}
            </ThemeButton>

            {onOpenDecisionJournal && (
              <ThemeButton
                variant="primary"
                size="sm"
                onClick={() => handleOpenEntry()}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Decision Journal</span>
              </ThemeButton>
            )}
          </div>
        </div>

        {/* Sub-navigation */}
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'overview', label: 'Overview & Insights' },
              { id: 'calibration', label: 'Confidence Calibration' },
              { id: 'outcomes', label: 'Expected vs Actual' },
              { id: 'categories', label: 'Category Intelligence' },
              { id: 'timeline', label: 'Decision Timeline' },
            ] as const
          ).map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => setActiveSubSection(sec.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium transition ${
                activeSubSection === sec.id
                  ? 'bg-[var(--ff-accent)] text-white'
                  : 'bg-[var(--ff-surface-muted)] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]'
              }`}
            >
              {sec.label}
            </button>
          ))}
        </div>
      </ThemeCard>

      {/* Executive Overview KPIs (always visible at top) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <ThemeCard className="p-3.5 space-y-1">
          <div className="text-[11px] text-[var(--ff-text-muted)]">Total Decisions</div>
          <div className="text-xl font-bold text-[var(--ff-text-primary)]">
            {overview.totalDecisions}
          </div>
          <div className="text-[10px] text-[var(--ff-text-muted)]">Verified records</div>
        </ThemeCard>

        <ThemeCard className="p-3.5 space-y-1">
          <div className="text-[11px] text-[var(--ff-text-muted)]">Reviewed</div>
          <div className="text-xl font-bold text-emerald-400">
            {overview.reviewedCount}
          </div>
          <div className="text-[10px] text-[var(--ff-text-muted)]">
            Completed retrospectives
          </div>
        </ThemeCard>

        <ThemeCard className="p-3.5 space-y-1">
          <div className="text-[11px] text-[var(--ff-text-muted)]">Pending Review</div>
          <div className="text-xl font-bold text-sky-400">
            {overview.pendingCount}
          </div>
          <div className="text-[10px] text-[var(--ff-text-muted)]">
            {overview.upcomingCount} upcoming
          </div>
        </ThemeCard>

        <ThemeCard className="p-3.5 space-y-1">
          <div className="text-[11px] text-[var(--ff-text-muted)]">Due / Overdue</div>
          <div className="text-xl font-bold text-amber-400">
            {overview.overdueCount + overview.dueTodayCount}
          </div>
          <div className="text-[10px] text-[var(--ff-text-muted)]">
            {overview.overdueCount} overdue · {overview.dueTodayCount} today
          </div>
        </ThemeCard>

        <ThemeCard className="p-3.5 space-y-1">
          <div className="text-[11px] text-[var(--ff-text-muted)]">
            Avg Confidence (1–10)
          </div>
          <div className="text-xl font-bold text-[var(--ff-text-primary)]">
            {overview.avgConfidence !== null ? `${overview.avgConfidence}/10` : '—'}
          </div>
          <div className="text-[10px] text-[var(--ff-text-muted)]">
            n = {overview.confidenceObservationCount}
          </div>
        </ThemeCard>

        <ThemeCard className="p-3.5 space-y-1">
          <div className="text-[11px] text-[var(--ff-text-muted)]">
            Avg Outcome (1–5)
          </div>
          <div className="text-xl font-bold text-[var(--ff-text-primary)]">
            {overview.avgSuccessRating !== null
              ? `${overview.avgSuccessRating}/5`
              : '—'}
          </div>
          <div className="text-[10px] text-[var(--ff-text-muted)]">
            n = {overview.ratingObservationCount} rated
          </div>
        </ThemeCard>
      </div>

      {/* Section: Overview & Insights + Pending Queue */}
      {activeSubSection === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ThemeCard className="space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-400" />
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Descriptive Decision Insights
              </h4>
            </div>
            {insights.length === 0 ? (
              <p className="text-xs text-[var(--ff-text-muted)]">
                No notable review backlogs or missing-rating gaps detected across your current records.
              </p>
            ) : (
              <div className="space-y-2.5">
                {insights.map((ins) => (
                  <div
                    key={ins.id}
                    className="p-3 rounded-xl border border-[var(--ff-border)] bg-[var(--ff-surface-muted)]/40 space-y-1 text-xs"
                  >
                    <div className="font-semibold text-[var(--ff-text-primary)]">
                      {ins.title}
                    </div>
                    <p className="text-[var(--ff-text-muted)]">{ins.description}</p>
                    <div className="text-[11px] text-[var(--ff-text-muted)]">
                      Evidence: {ins.evidence} · Limitation: {ins.limitation}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ThemeCard>

          <ThemeCard className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-400" />
                <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                  Pending Review Queue ({pendingQueue.length})
                </h4>
              </div>
            </div>
            {pendingQueue.length === 0 ? (
              <p className="text-xs text-[var(--ff-text-muted)]">
                All recorded decisions have been reviewed.
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {pendingQueue.slice(0, 8).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-[var(--ff-border)] bg-[var(--ff-surface-muted)]/40 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--ff-text-primary)] truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-[var(--ff-text-muted)]">
                        {DECISION_CATEGORY_LABELS[item.category]} · Target:{' '}
                        {item.expectedReviewDate || 'Unscheduled'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <ThemeBadge
                        tone={
                          item.reviewUrgency === 'overdue'
                            ? 'warning'
                            : item.reviewUrgency === 'due_today'
                            ? 'accent'
                            : 'neutral'
                        }
                      >
                        {item.reviewUrgency === 'overdue'
                          ? 'Overdue'
                          : item.reviewUrgency === 'due_today'
                          ? 'Due Today'
                          : 'Upcoming'}
                      </ThemeBadge>
                      {onOpenDecisionJournal && (
                        <button
                          type="button"
                          onClick={() => handleOpenEntry(item.id)}
                          className="text-indigo-400 hover:underline text-[11px] font-medium"
                        >
                          Review
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ThemeCard>
        </div>
      )}

      {/* Section: Confidence Calibration */}
      {activeSubSection === 'calibration' && (
        <ThemeCard className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Confidence Calibration &amp; Scale Comparison
              </h4>
              <p className="text-xs text-[var(--ff-text-muted)]">
                {calibration.methodologyNote}
              </p>
            </div>
            <ThemeBadge tone={calibration.eligible ? 'success' : 'warning'}>
              {calibration.validRatedReviewCount}/{calibration.minimumRequiredReviews}{' '}
              rated reviews
            </ThemeBadge>
          </div>

          {!calibration.eligible && calibration.insufficientReason && (
            <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 flex items-start gap-2.5 text-xs">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-[var(--ff-text-primary)]">
                  {calibration.insufficientReason}
                </div>
                <div className="text-[var(--ff-text-muted)] mt-0.5">
                  At least {calibration.minimumRequiredReviews} reviewed decisions with both a confidence score (1–10) and an outcome rating (1–5) are required.
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {calibration.buckets.map((bucket) => (
              <div
                key={bucket.id}
                className="p-3.5 rounded-xl border border-[var(--ff-border)] bg-[var(--ff-surface-muted)]/40 space-y-1.5 text-xs"
              >
                <div className="font-semibold text-[var(--ff-text-primary)]">
                  {bucket.label}
                </div>
                <div className="text-[11px] text-[var(--ff-text-muted)]">
                  Confidence {bucket.rangeLabel}
                </div>
                <div className="text-lg font-bold text-[var(--ff-text-primary)]">
                  {bucket.count} <span className="text-xs font-normal">decisions</span>
                </div>
                <div className="text-[11px] text-[var(--ff-text-muted)]">
                  Reviewed: {bucket.reviewedCount} · Avg Outcome:{' '}
                  {bucket.avgSuccessRating !== null
                    ? `${bucket.avgSuccessRating}/5 (n=${bucket.ratingCount})`
                    : 'No ratings yet'}
                </div>
              </div>
            ))}
          </div>

          {calibration.eligible && calibration.descriptiveObservations.length > 0 && (
            <div className="p-3.5 rounded-xl border border-[var(--ff-border)] bg-[var(--ff-surface-muted)]/30 space-y-1.5 text-xs">
              <div className="font-semibold text-[var(--ff-text-primary)]">
                Descriptive Observations
              </div>
              {calibration.descriptiveObservations.map((obs, idx) => (
                <div key={idx} className="text-[var(--ff-text-muted)]">
                  • {obs}
                </div>
              ))}
            </div>
          )}
        </ThemeCard>
      )}

      {/* Section: Expected vs Actual Outcomes */}
      {activeSubSection === 'outcomes' && (
        <ThemeCard className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Expected vs Actual Outcomes ({comparisons.length})
              </h4>
              <p className="text-xs text-[var(--ff-text-muted)]">
                Side-by-side comparison preserving your original rationale and expectation alongside retrospective review notes.
              </p>
            </div>
            <select
              aria-label="Filter outcomes by category"
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as 'all' | DecisionCategory)
              }
              className="h-9 rounded-lg px-2.5 text-xs ff-input border border-[var(--ff-border)] text-[var(--ff-text-primary)]"
            >
              <option value="all">All Categories</option>
              {Object.entries(DECISION_CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {comparisons.length === 0 ? (
            <p className="text-xs text-[var(--ff-text-muted)]">
              No reviewed decisions match this filter yet.
            </p>
          ) : (
            <div className="space-y-3">
              {comparisons.map((item) => (
                <div
                  key={item.id}
                  className="p-4 rounded-xl border border-[var(--ff-border)] bg-[var(--ff-surface-muted)]/30 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-[var(--ff-text-primary)]">
                        {item.title}
                      </span>
                      <ThemeBadge tone="accent">
                        {DECISION_CATEGORY_LABELS[item.category]}
                      </ThemeBadge>
                      {item.isPrivateDomain && (
                        <ThemeBadge tone="neutral">Private</ThemeBadge>
                      )}
                      {item.outcomeClassification && (
                        <ThemeBadge tone="success">
                          {OUTCOME_CLASSIFICATION_LABELS[item.outcomeClassification]}
                        </ThemeBadge>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--ff-text-muted)]">
                      Confidence:{' '}
                      {item.confidenceScore !== null
                        ? `${item.confidenceScore}/10`
                        : '—'}{' '}
                      · Outcome:{' '}
                      {item.successRating !== null
                        ? `${item.successRating}/5`
                        : 'Not rated'}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="p-3 rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface)] space-y-1">
                      <div className="text-[10px] font-bold uppercase text-[var(--ff-text-muted)]">
                        Original Decision ({item.createdDateKey})
                      </div>
                      <p className="text-[var(--ff-text-primary)]">
                        {item.rationale || 'No rationale recorded.'}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg border border-[var(--ff-border)] bg-[var(--ff-surface)] space-y-1">
                      <div className="text-[10px] font-bold uppercase text-[var(--ff-text-muted)]">
                        Original Expectation (Target {item.expectedReviewDate})
                      </div>
                      <p className="text-[var(--ff-text-primary)]">
                        {item.expectedOutcome || 'No expected outcome recorded.'}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg border border-emerald-500/25 bg-emerald-500/5 space-y-1">
                      <div className="text-[10px] font-bold uppercase text-emerald-400">
                        Actual Review ({item.reviewedDateKey || 'Reviewed'})
                      </div>
                      <p className="text-[var(--ff-text-primary)]">
                        {item.actualOutcome || 'No actual outcome text recorded.'}
                      </p>
                      {item.lessonsLearned && (
                        <p className="text-[11px] text-[var(--ff-text-muted)] pt-1">
                          <strong>Lesson:</strong> {item.lessonsLearned}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </ThemeCard>
      )}

      {/* Section: Category Intelligence */}
      {activeSubSection === 'categories' && (
        <ThemeCard className="space-y-4">
          <div className="flex items-start gap-2">
            <Layers className="w-4 h-4 text-indigo-400 mt-0.5" />
            <div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Category Intelligence
              </h4>
              <p className="text-xs text-[var(--ff-text-muted)]">
                Categories have distinct review horizons and goals and are not ranked as better or worse. Financial and Health records remain private.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {categoryIntel.map((cat) => (
              <div
                key={cat.category}
                className="p-4 rounded-xl border border-[var(--ff-border)] bg-[var(--ff-surface-muted)]/30 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-[var(--ff-text-primary)]">
                    {cat.label}
                  </span>
                  {cat.isPrivateDomain && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-amber-300">
                      <Shield className="w-3 h-3" /> Private
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2 text-center py-1">
                  <div>
                    <div className="text-base font-bold text-[var(--ff-text-primary)]">
                      {cat.totalCount}
                    </div>
                    <div className="text-[10px] text-[var(--ff-text-muted)]">Total</div>
                  </div>
                  <div>
                    <div className="text-base font-bold text-emerald-400">
                      {cat.reviewedCount}
                    </div>
                    <div className="text-[10px] text-[var(--ff-text-muted)]">Reviewed</div>
                  </div>
                  <div>
                    <div className="text-base font-bold text-sky-400">
                      {cat.pendingCount}
                    </div>
                    <div className="text-[10px] text-[var(--ff-text-muted)]">Pending</div>
                  </div>
                </div>
                <div className="text-[11px] text-[var(--ff-text-muted)]">
                  Avg Confidence:{' '}
                  {cat.avgConfidence !== null
                    ? `${cat.avgConfidence}/10 (n=${cat.confidenceCount})`
                    : '—'}
                </div>
                <div className="text-[11px] text-[var(--ff-text-muted)]">
                  Avg Outcome Rating:{' '}
                  {cat.avgSuccessRating !== null
                    ? `${cat.avgSuccessRating}/5 (n=${cat.ratingCount})`
                    : '—'}
                </div>
              </div>
            ))}
          </div>
        </ThemeCard>
      )}

      {/* Section: Decision Timeline */}
      {activeSubSection === 'timeline' && (
        <ThemeCard className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Decision Lifecycle Timeline ({timelineItems.length})
              </h4>
              <p className="text-xs text-[var(--ff-text-muted)]">
                Created → Expected Review → Reviewed → Lessons Recorded (timezone: {tz}).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                aria-label="Filter timeline status"
                value={timelineStatusFilter}
                onChange={(e) =>
                  setTimelineStatusFilter(
                    e.target.value as 'all' | 'pending' | 'due' | 'reviewed'
                  )
                }
                className="h-8 rounded-lg px-2 ff-input border border-[var(--ff-border)] text-[var(--ff-text-primary)]"
              >
                <option value="all">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="due">Due / Overdue</option>
                <option value="reviewed">Reviewed</option>
              </select>
              <select
                aria-label="Filter timeline category"
                value={categoryFilter}
                onChange={(e) =>
                  setCategoryFilter(e.target.value as 'all' | DecisionCategory)
                }
                className="h-8 rounded-lg px-2 ff-input border border-[var(--ff-border)] text-[var(--ff-text-primary)]"
              >
                <option value="all">All Categories</option>
                {Object.entries(DECISION_CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
              <input
                type="date"
                aria-label="Timeline start date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="h-8 rounded-lg px-2 ff-input border border-[var(--ff-border)] text-[var(--ff-text-primary)]"
              />
              <input
                type="date"
                aria-label="Timeline end date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="h-8 rounded-lg px-2 ff-input border border-[var(--ff-border)] text-[var(--ff-text-primary)]"
              />
            </div>
          </div>

          {timelineItems.length === 0 ? (
            <p className="text-xs text-[var(--ff-text-muted)]">
              No decisions match the selected timeline filters.
            </p>
          ) : (
            <div className="space-y-2.5">
              {timelineItems.map((item: DecisionTimelineItem) => (
                <div
                  key={item.id}
                  onClick={() => handleOpenEntry(item.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleOpenEntry(item.id);
                    }
                  }}
                  className="p-3.5 rounded-xl border border-[var(--ff-border)] bg-[var(--ff-surface-muted)]/30 hover:border-indigo-400/50 transition cursor-pointer flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--ff-text-primary)]">
                        {item.title}
                      </span>
                      <ThemeBadge tone="accent">
                        {DECISION_CATEGORY_LABELS[item.category]}
                      </ThemeBadge>
                      {item.outcomeClassification && (
                        <ThemeBadge tone="success">
                          {OUTCOME_CLASSIFICATION_LABELS[item.outcomeClassification]}
                        </ThemeBadge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--ff-text-muted)]">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3" /> Created: {item.createdDateKey}
                      </span>
                      <span>Target Review: {item.expectedReviewDate || '—'}</span>
                      {item.reviewedDateKey && (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 className="w-3 h-3" /> Reviewed:{' '}
                          {item.reviewedDateKey}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0 text-[11px] text-[var(--ff-text-muted)]">
                    <div>
                      Confidence:{' '}
                      {item.confidenceScore !== null
                        ? `${item.confidenceScore}/10`
                        : '—'}
                    </div>
                    <div className="capitalize text-indigo-300">
                      Stage: {item.stage.replace('_', ' ')}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </ThemeCard>
      )}

      <div className="flex items-start gap-2 rounded-xl border border-[var(--ff-border)] bg-[var(--ff-surface-muted)]/30 px-3.5 py-2.5 text-[11px] text-[var(--ff-text-muted)]">
        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <span>
          Decision Intelligence is purely descriptive and non-judgmental. Confidence scores represent subjective beliefs at decision time, not probabilities or psychological assessments.
        </span>
      </div>
    </div>
  );
};
