import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BellOff,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  Info,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import {
  detectPersonalAnomalies,
  syncDetectedAnomaliesWithLifecycle,
  transitionAnomalyLifecycle,
  type AnomalyDomain,
  type AnomalySeverity,
  type AnomalyWithLifecycle,
} from '../../lib/anomalyDetectionEngine.ts';
import type {
  ExpenseTransaction,
  FocusSession,
  Habit,
  IncomeTransaction,
  Task,
} from '../../types/index.ts';
import type {
  StudyExam,
  StudyRevision,
  StudyTopic,
} from '../../types/study.ts';

interface AnomalyCenterPanelProps {
  uid: string;
  sessions: FocusSession[];
  tasks: Task[];
  habits: Habit[];
  incomes: IncomeTransaction[];
  expenses: ExpenseTransaction[];
  studyTopics: StudyTopic[];
  studyRevisions: StudyRevision[];
  studyExams: StudyExam[];
  financeUnavailable?: boolean;
  monthlyBudgetConfigured?: boolean;
  onNavigateTab?: (tabId: string) => void;
}

const DOMAIN_OPTIONS: Array<{ id: 'all' | AnomalyDomain; label: string }> = [
  { id: 'all', label: 'All Domains' },
  { id: 'focus', label: 'Focus' },
  { id: 'study', label: 'Study' },
  { id: 'habits', label: 'Habits' },
  { id: 'finance', label: 'Finance' },
  { id: 'productivity', label: 'Productivity' },
];

const SEVERITY_BADGE: Record<AnomalySeverity, string> = {
  high: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  notable: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  info: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
};

export const AnomalyCenterPanel: React.FC<AnomalyCenterPanelProps> = ({
  uid,
  sessions,
  tasks,
  habits,
  incomes,
  expenses,
  studyTopics,
  studyRevisions,
  studyExams,
  financeUnavailable,
  monthlyBudgetConfigured,
  onNavigateTab,
}) => {
  const [domainFilter, setDomainFilter] = useState<'all' | AnomalyDomain>('all');
  const [severityFilter, setSeverityFilter] = useState<'all' | AnomalySeverity>('all');
  const [bucketFilter, setBucketFilter] = useState<'active' | 'snoozed' | 'history'>('active');
  const [lifecycleTick, setLifecycleTick] = useState(0);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  const report = useMemo(
    () =>
      detectPersonalAnomalies({
        uid,
        sessions,
        tasks,
        habits,
        incomes,
        expenses,
        studyTopics,
        studyRevisions,
        studyExams,
        financeUnavailable,
        monthlyBudgetConfigured,
      }),
    [
      uid,
      sessions,
      tasks,
      habits,
      incomes,
      expenses,
      studyTopics,
      studyRevisions,
      studyExams,
      financeUnavailable,
      monthlyBudgetConfigured,
    ]
  );

  const buckets = useMemo(() => {
    void lifecycleTick;
    return syncDetectedAnomaliesWithLifecycle(uid, report.anomalies);
  }, [uid, report.anomalies, lifecycleTick]);

  const currentList: AnomalyWithLifecycle[] = useMemo(() => {
    const raw =
      bucketFilter === 'active'
        ? buckets.active
        : bucketFilter === 'snoozed'
        ? buckets.snoozed
        : buckets.resolvedOrDismissed;
    return raw.filter((item) => {
      if (domainFilter !== 'all' && item.domain !== domainFilter) return false;
      if (severityFilter !== 'all' && item.severity !== severityFilter) return false;
      return true;
    });
  }, [buckets, bucketFilter, domainFilter, severityFilter]);

  const handleLifecycleAction = (
    item: AnomalyWithLifecycle,
    action: 'review' | 'take_action' | 'dismiss' | 'snooze' | 'resolve' | 'reopen'
  ) => {
    transitionAnomalyLifecycle(uid, item, action, {
      note: noteDrafts[item.id] ?? item.lifecycle.note,
      snoozeDays: 7,
    });
    setLifecycleTick((t) => t + 1);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-card)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--ff-accent-text)]">
              <Activity className="h-4 w-4" />
              Personal Anomaly &amp; Change Detection Engine
            </div>
            <h3 className="mt-1 text-lg font-semibold text-[var(--ff-text-primary)]">
              Deterministic Pattern &amp; Baseline Drift Monitor
            </h3>
            <p className="mt-1 text-xs text-[var(--ff-text-muted)]">
              Uses median &amp; MAD robust baselines with minimum-evidence thresholds. No AI inference, no fabricated data, and no automatic edits to your records.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] px-3 py-1 text-[var(--ff-text-secondary)]">
              Active: <strong className="text-[var(--ff-text-primary)]">{buckets.active.length}</strong>
            </span>
            <span className="rounded-full border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] px-3 py-1 text-[var(--ff-text-secondary)]">
              Snoozed: <strong className="text-[var(--ff-text-primary)]">{buckets.snoozed.length}</strong>
            </span>
            <span className="rounded-full border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] px-3 py-1 text-[var(--ff-text-secondary)]">
              Reviewed/Resolved:{' '}
              <strong className="text-[var(--ff-text-primary)]">{buckets.resolvedOrDismissed.length}</strong>
            </span>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] p-1 text-xs">
            {(
              [
                { id: 'active', label: `Active (${buckets.active.length})` },
                { id: 'snoozed', label: `Snoozed (${buckets.snoozed.length})` },
                {
                  id: 'history',
                  label: `Resolved / Dismissed (${buckets.resolvedOrDismissed.length})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setBucketFilter(tab.id)}
                className={`rounded-lg px-3 py-1.5 font-medium transition ${
                  bucketFilter === tab.id
                    ? 'bg-[var(--ff-btn-primary-bg)] text-[var(--ff-btn-primary-contrast)]'
                    : 'text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter anomalies by domain"
            value={domainFilter}
            onChange={(e) => setDomainFilter(e.target.value as 'all' | AnomalyDomain)}
            className="rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] px-3 py-1.5 text-xs text-[var(--ff-text-primary)]"
          >
            {DOMAIN_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter anomalies by severity"
            value={severityFilter}
            onChange={(e) =>
              setSeverityFilter(e.target.value as 'all' | AnomalySeverity)
            }
            className="rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] px-3 py-1.5 text-xs text-[var(--ff-text-primary)]"
          >
            <option value="all">All Severities</option>
            <option value="high">High</option>
            <option value="notable">Notable</option>
            <option value="info">Info</option>
          </select>
        </div>
      </div>

      {currentList.length === 0 ? (
        <div className="rounded-2xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-card)] p-6 text-center">
          <ShieldCheck className="mx-auto h-8 w-8 text-[var(--ff-success)]" />
          <p className="mt-2 text-sm font-medium text-[var(--ff-text-primary)]">
            No {bucketFilter} anomalies or shifts matching current filters
          </p>
          <p className="mt-1 text-xs text-[var(--ff-text-muted)]">
            Your recorded metrics are within expected historical ranges or still accumulating sufficient baseline history.
          </p>
        </div>
      ) : (
        <div className="grid gap-4">
          {currentList.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-card)] p-5 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium uppercase ${SEVERITY_BADGE[item.severity]}`}
                    >
                      <AlertTriangle className="h-3 w-3" />
                      {item.severity}
                    </span>
                    <span className="rounded-full border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] px-2.5 py-0.5 text-[11px] text-[var(--ff-text-secondary)] capitalize">
                      {item.domain}
                    </span>
                    <span className="rounded-full border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] px-2.5 py-0.5 text-[11px] text-[var(--ff-text-secondary)]">
                      {item.evidenceQuality}
                    </span>
                    <span className="rounded-full border border-[var(--ff-accent-border)] bg-[var(--ff-accent-soft)] px-2.5 py-0.5 text-[11px] text-[var(--ff-accent-text)]">
                      {item.lifecycle.state}
                    </span>
                  </div>
                  <h4 className="text-base font-semibold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                    {item.direction === 'up' ? (
                      <ArrowUpRight className="h-4 w-4 text-[var(--ff-success)]" />
                    ) : (
                      <ArrowDownRight className="h-4 w-4 text-[var(--ff-warning)]" />
                    )}
                    {item.title}
                  </h4>
                  <p className="text-xs text-[var(--ff-text-muted)]">
                    {item.periodLabel} · {item.baselineWindowLabel} ·{' '}
                    {item.observationCount} observed days
                  </p>
                </div>

                <div className="text-right">
                  <div className="text-lg font-semibold text-[var(--ff-text-primary)]">
                    {item.currentValue} {item.unit}
                  </div>
                  <div className="text-xs text-[var(--ff-text-muted)]">
                    Baseline: {item.baselineValue} {item.unit}
                    {item.relativeChangePct !== null && (
                      <span className="ml-1.5 text-[var(--ff-text-secondary)]">
                        ({item.relativeChangePct > 0 ? '+' : ''}
                        {item.relativeChangePct}%)
                      </span>
                    )}
                  </div>
                  {item.robustZScore !== null && (
                    <div className="text-[11px] text-[var(--ff-text-muted)]">
                      Robust Z: {item.robustZScore}
                    </div>
                  )}
                </div>
              </div>

              <p className="text-sm text-[var(--ff-text-secondary)]">{item.explanation}</p>

              <div className="flex items-start gap-2 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] px-3 py-2 text-[11px] text-[var(--ff-text-muted)]">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ff-text-muted)]" />
                <span>{item.safeguardNote}</span>
              </div>

              {item.lifecycle.followUpOutcome && (
                <div className="text-xs text-[var(--ff-accent-text)]">
                  Follow-up status:{' '}
                  <strong className="capitalize">
                    {item.lifecycle.followUpOutcome.replace('_', ' ')}
                  </strong>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <input
                  type="text"
                  value={noteDrafts[item.id] ?? item.lifecycle.note ?? ''}
                  onChange={(e) =>
                    setNoteDrafts((prev) => ({
                      ...prev,
                      [item.id]: e.target.value,
                    }))
                  }
                  placeholder="Optional personal context note..."
                  className="min-w-[220px] flex-1 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] px-3 py-1.5 text-xs text-[var(--ff-text-primary)] placeholder:text-[var(--ff-text-muted)]"
                />

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {onNavigateTab && (
                    <button
                      type="button"
                      onClick={() => {
                        handleLifecycleAction(item, 'take_action');
                        onNavigateTab(item.recommendedAction.targetTab);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-[var(--ff-accent-soft)] px-3 py-1.5 font-medium text-[var(--ff-accent-text)] hover:opacity-90"
                    >
                      {item.recommendedAction.label}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                  )}

                  {bucketFilter !== 'history' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleLifecycleAction(item, 'review')}
                        className="inline-flex items-center gap-1 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] px-2.5 py-1.5 text-[var(--ff-text-primary)] hover:opacity-90"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Mark Reviewed
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLifecycleAction(item, 'snooze')}
                        className="inline-flex items-center gap-1 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] px-2.5 py-1.5 text-[var(--ff-text-primary)] hover:opacity-90"
                      >
                        <Clock className="h-3.5 w-3.5" />
                        Snooze 7d
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLifecycleAction(item, 'resolve')}
                        className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[var(--ff-success)] hover:bg-emerald-500/20"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Resolve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLifecycleAction(item, 'dismiss')}
                        className="inline-flex items-center gap-1 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] px-2.5 py-1.5 text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]"
                      >
                        <BellOff className="h-3.5 w-3.5" />
                        Dismiss
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleLifecycleAction(item, 'reopen')}
                      className="inline-flex items-center gap-1 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] px-2.5 py-1.5 text-[var(--ff-text-primary)] hover:opacity-90"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reopen
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {report.insufficientDomains.length > 0 && (
        <div className="rounded-2xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-card)] p-4">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--ff-text-muted)]">
            Domains Waiting for Stronger Baseline Coverage
          </h4>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {report.insufficientDomains.map((notice) => (
              <div
                key={notice.domain}
                className="rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] px-3 py-2 text-xs text-[var(--ff-text-secondary)]"
              >
                <span className="font-semibold text-[var(--ff-text-primary)]">
                  {notice.domainLabel}:
                </span>{' '}
                {notice.reason}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
