import React, { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  Database,
  Download,
  Info,
  Printer,
  ShieldAlert,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import type {
  Bill,
  CurrencyCode,
  ExpenseTransaction,
  FinanceSummaryData,
  FocusSession,
  Habit,
  IncomeTransaction,
  SavingsGoal,
  Task,
} from '../../types/index.ts';
import { clientDataCache } from '../../lib/dataCache.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import {
  exportFinanceCsv,
  exportProductivityCsv,
  openPrintableReport,
} from '../../lib/exportReports.ts';
import {
  METRIC_DEFINITIONS,
  REPORT_TEMPLATES,
  buildCustomReportPreview,
  computeDomainDataCoverage,
  computePersonalBaselines,
  deleteTimelineAnnotation,
  loadTimelineAnnotations,
  saveTimelineAnnotation,
  type AnnotationCategory,
  type ReportDomainKey,
  type ReportTemplateId,
} from '../../lib/analyticsIntelligence2Engine.ts';
import {
  buildDecisionReportSummary,
  sanitizeDecisionEntries,
} from '../../lib/decisionIntelligenceEngine.ts';
import type { DecisionEntry } from '../../types/features15.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

interface PerformanceHistoryPanelProps {
  sessions: FocusSession[];
  tasks: Task[];
  habits: Habit[];
}

export const PerformanceHistoryPanel: React.FC<PerformanceHistoryPanelProps> = ({
  sessions,
  tasks,
  habits,
}) => {
  const { user, firebaseUser, settings, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const tz = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = getTodayDateString(tz);

  const baselines = useMemo(
    () => computePersonalBaselines({ todayStr, timezone: tz, sessions, tasks, habits }),
    [todayStr, tz, sessions, tasks, habits]
  );

  const [annotations, setAnnotations] = useState(() => loadTimelineAnnotations(uid));
  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState('');
  const [category, setCategory] = useState<AnnotationCategory>('Academic');
  const [description, setDescription] = useState('');
  const [catFilter, setCatFilter] = useState<'All' | AnnotationCategory>('All');

  const handleAddAnnotation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !startDate) {
      showToast('Enter an annotation title and start date', 'error');
      return;
    }
    const next = saveTimelineAnnotation(uid, {
      id: `ann_${Date.now()}`,
      title: title.trim(),
      startDate,
      endDate: endDate || undefined,
      category,
      description: description.trim() || undefined,
    });
    setAnnotations(next);
    setTitle('');
    setEndDate('');
    setDescription('');
    showToast('Timeline annotation saved privately', 'success');
  };

  const visibleAnnotations = annotations.filter(
    (a) => catFilter === 'All' || a.category === catFilter
  );

  return (
    <div className="space-y-5">
      {/* Personal Baselines */}
      <ThemeCard className="space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[var(--ff-accent-text)]" />
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Personal Performance Baselines (Self-Comparison Only)
            </h3>
          </div>
          <ThemeBadge tone="accent">Rolling Historical Average &amp; Best Week</ThemeBadge>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {baselines.map((b) => (
            <div
              key={b.id}
              className="p-3.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/40 space-y-1.5"
            >
              <div className="text-xs font-bold text-[var(--ff-text-muted)]">{b.label}</div>
              <div className="text-2xl font-mono font-bold text-[var(--ff-text-primary)]">
                {b.currentWeekValue} <span className="text-xs font-normal">{b.unit}</span>
              </div>
              <div className="text-[11px] text-[var(--ff-text-muted)] space-y-0.5">
                <div>
                  Historical avg:{' '}
                  <strong>{b.rollingWeeklyAverage !== null ? `${b.rollingWeeklyAverage} ${b.unit}` : 'Insufficient history'}</strong>
                </div>
                <div>
                  Best recorded:{' '}
                  <strong>
                    {b.bestWeekValue !== null ? `${b.bestWeekValue} ${b.unit}` : '—'}
                  </strong>
                  {b.bestWeekRange ? ` (${b.bestWeekRange})` : ''}
                </div>
                <div>Observed weeks: {b.weeksObserved}</div>
              </div>
            </div>
          ))}
        </div>
      </ThemeCard>

      {/* Private Timeline Annotations */}
      <ThemeCard className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
              <BookmarkPlus className="w-4 h-4 text-[var(--ff-accent)]" />
              <span>Private Timeline Annotations</span>
            </h3>
            <p className="text-xs text-[var(--ff-text-muted)]">
              Mark exam weeks, vacations, milestones, or project deadlines to contextualize charts without altering metrics.
            </p>
          </div>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value as 'All' | AnnotationCategory)}
            aria-label="Filter timeline annotations by category"
            className="h-9 rounded-lg px-2.5 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
          >
            <option value="All">All Categories</option>
            {(['Academic', 'Career', 'Personal', 'Health & Wellness', 'Finance', 'Project', 'Achievement', 'Rest & Vacation', 'Custom'] as const).map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>

        <form onSubmit={handleAddAnnotation} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-xs">
          <ThemeInput placeholder="Event title *" value={title} onChange={(e) => setTitle(e.target.value)} />
          <ThemeInput type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} aria-label="Start date" />
          <ThemeInput type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} aria-label="End date (optional)" />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as AnnotationCategory)}
            className="h-10 rounded-xl px-2.5 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
          >
            {(['Academic', 'Career', 'Personal', 'Health & Wellness', 'Finance', 'Project', 'Achievement', 'Rest & Vacation', 'Custom'] as const).map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <ThemeButton type="submit" variant="primary" size="sm">
            Add Annotation
          </ThemeButton>
        </form>

        {visibleAnnotations.length === 0 ? (
          <p className="text-xs text-[var(--ff-text-muted)]">No annotations recorded for this filter.</p>
        ) : (
          <div className="space-y-2">
            {visibleAnnotations.map((ann) => (
              <div
                key={ann.id}
                className="p-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/40 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-[var(--ff-text-primary)]">{ann.title}</span>
                    <ThemeBadge tone="neutral">{ann.category}</ThemeBadge>
                    <span className="font-mono text-[11px] text-[var(--ff-text-muted)]">
                      {ann.startDate}{ann.endDate ? ` → ${ann.endDate}` : ''}
                    </span>
                  </div>
                  {ann.description && <p className="text-[11px] text-[var(--ff-text-muted)] mt-0.5">{ann.description}</p>}
                </div>
                <ThemeButton
                  variant="secondary"
                  size="sm"
                  onClick={() => setAnnotations(deleteTimelineAnnotation(uid, ann.id))}
                  aria-label={`Delete annotation ${ann.title}`}
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                </ThemeButton>
              </div>
            ))}
          </div>
        )}
      </ThemeCard>
    </div>
  );
};

interface DataTrustAndMethodologyPanelProps {
  sessions: FocusSession[];
  tasks: Task[];
  habits: Habit[];
  incomes: IncomeTransaction[];
  expenses: ExpenseTransaction[];
  financeFailed: boolean;
}

export const DataTrustAndMethodologyPanel: React.FC<DataTrustAndMethodologyPanelProps> = ({
  sessions,
  tasks,
  habits,
  incomes,
  expenses,
  financeFailed,
}) => {
  const { settings } = useApp();
  const studyTopics = clientDataCache.getStudyTopics() || [];
  const studyRevisions = clientDataCache.getStudyRevisions() || [];
  const studyExams = clientDataCache.getStudyExams() || [];

  const coverage = useMemo(
    () =>
      computeDomainDataCoverage({
        sessions,
        tasks,
        habits,
        incomes,
        expenses,
        studyTopics,
        studyRevisions,
        studyExams,
        financeUnavailable: financeFailed,
        monthlyBudgetConfigured: (settings?.monthlyBudgetPaise || 0) > 0,
      }),
    [sessions, tasks, habits, incomes, expenses, studyTopics, studyRevisions, studyExams, financeFailed, settings?.monthlyBudgetPaise]
  );

  return (
    <div className="space-y-5">
      {/* Data Coverage */}
      <ThemeCard className="space-y-3">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-[var(--ff-accent-text)]" />
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
            Data Quality &amp; Domain Coverage
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {coverage.map((c) => (
            <div
              key={c.domain}
              className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/40 space-y-1.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[var(--ff-text-primary)]">{c.label}</span>
                <ThemeBadge
                  tone={
                    c.status === 'complete'
                      ? 'success'
                      : c.status === 'source_unavailable'
                      ? 'danger'
                      : 'warning'
                  }
                >
                  {c.status.replace(/_/g, ' ')}
                </ThemeBadge>
              </div>
              <div className="text-[11px] text-[var(--ff-text-secondary)]">
                Valid: {c.validRecords} / {c.inspectedRecords}
              </div>
              <div className="text-[11px] text-[var(--ff-text-muted)]">{c.scopeNote}</div>
            </div>
          ))}
        </div>
      </ThemeCard>

      {/* Metric Methodology */}
      <ThemeCard className="space-y-3">
        <div className="flex items-center gap-2">
          <Info className="w-4 h-4 text-[var(--ff-accent-text)]" />
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
            Metric Explanation &amp; Formula Registry
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {Object.values(METRIC_DEFINITIONS).map((m) => (
            <div
              key={m.id}
              className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/40 space-y-1 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[var(--ff-text-primary)]">{m.name}</span>
                <ThemeBadge tone="neutral">{m.valueNature}</ThemeBadge>
              </div>
              <p className="text-[11px] text-[var(--ff-text-secondary)]">{m.plainDefinition}</p>
              <div className="text-[11px] font-mono text-[var(--ff-accent-text)]">{m.formula}</div>
              <div className="text-[10px] text-[var(--ff-text-muted)]">
                Includes: {m.inclusionRules} • Excludes: {m.exclusionRules}
              </div>
              <div className="text-[10px] text-[var(--ff-text-muted)]">Note: {m.limitations}</div>
            </div>
          ))}
        </div>
      </ThemeCard>
    </div>
  );
};

interface PersonalReportBuilderCardProps {
  periodLabel: string;
  sessions: FocusSession[];
  tasks: Task[];
  habits: Habit[];
  incomes: IncomeTransaction[];
  expenses: ExpenseTransaction[];
  bills: Bill[];
  goals: SavingsGoal[];
  financeSummary: FinanceSummaryData | null;
  financeFailed: boolean;
  currency: CurrencyCode;
}

export const PersonalReportBuilderCard: React.FC<PersonalReportBuilderCardProps> = ({
  periodLabel,
  sessions,
  tasks,
  habits,
  incomes,
  expenses,
  bills,
  goals,
  financeSummary,
  financeFailed,
  currency,
}) => {
  const { user, firebaseUser, settings, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const [templateId, setTemplateId] = useState<ReportTemplateId>('monthly_life');
  const [selectedDomains, setSelectedDomains] = useState<ReportDomainKey[]>(
    REPORT_TEMPLATES.monthly_life.domains
  );

  const studyTopics = clientDataCache.getStudyTopics() || [];
  const studyRevisions = clientDataCache.getStudyRevisions() || [];
  const studyExams = clientDataCache.getStudyExams() || [];
  const annotationsCount = loadTimelineAnnotations(uid).length;

  const coverage = useMemo(
    () =>
      computeDomainDataCoverage({
        sessions,
        tasks,
        habits,
        incomes,
        expenses,
        studyTopics,
        studyRevisions,
        studyExams,
        financeUnavailable: financeFailed,
        monthlyBudgetConfigured: (settings?.monthlyBudgetPaise || 0) > 0,
      }),
    [sessions, tasks, habits, incomes, expenses, studyTopics, studyRevisions, studyExams, financeFailed, settings?.monthlyBudgetPaise]
  );

  const [includeDecisions, setIncludeDecisions] = useState(false);
  const [includeSensitiveDecisions, setIncludeSensitiveDecisions] = useState(false);

  const decisionSummary = useMemo(() => {
    if (!includeDecisions) return null;
    try {
      const uid = user?.id || 'usr_guest';
      const raw = localStorage.getItem(`focusflow_${uid}_decision_journal_v1`);
      const parsed: DecisionEntry[] = raw ? JSON.parse(raw) : [];
      const sanitized = sanitizeDecisionEntries(
        Array.isArray(parsed) ? parsed : [],
        uid,
        settings?.timezone || DEFAULT_TIMEZONE
      );
      return buildDecisionReportSummary(sanitized, {
        includeSensitiveDetails: includeSensitiveDecisions,
        timezone: settings?.timezone || DEFAULT_TIMEZONE,
      });
    } catch {
      return null;
    }
  }, [includeDecisions, includeSensitiveDecisions, user?.id, settings?.timezone]);

  const preview = useMemo(
    () =>
      buildCustomReportPreview(
        {
          templateId,
          title: REPORT_TEMPLATES[templateId].title,
          domains: selectedDomains,
          includeBaseline: REPORT_TEMPLATES[templateId].includeBaseline,
          includeAnnotations: REPORT_TEMPLATES[templateId].includeAnnotations,
          includeCoverageStatement: true,
        },
        periodLabel,
        coverage,
        annotationsCount
      ),
    [templateId, selectedDomains, periodLabel, coverage, annotationsCount]
  );

  const toggleDomain = (d: ReportDomainKey) => {
    setSelectedDomains((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]
    );
  };

  const handleTemplateChange = (nextTpl: ReportTemplateId) => {
    setTemplateId(nextTpl);
    setSelectedDomains(REPORT_TEMPLATES[nextTpl].domains);
  };

  const handleExportPdf = () => {
    const completedWork = sessions.filter((s) => s.mode === 'work' && s.completed);
    const totalFocusMins = completedWork.reduce((s, x) => s + (x.durationMinutes || 0), 0);
    const ok = openPrintableReport({
      userName: user?.name || 'FocusFlow User',
      rangeLabel: `${preview.title} (${periodLabel})`,
      totalFocusMinutes: preview.includedDomains.includes('focus') ? totalFocusMins : 0,
      completedTasks: tasks.filter((t) => t.status === 'completed').length,
      pendingTasks: tasks.filter((t) => t.status !== 'completed').length,
      totalIncomePaise: preview.includedDomains.includes('finance') ? financeSummary?.totalIncomePaise || 0 : 0,
      totalExpensePaise: preview.includedDomains.includes('finance') ? financeSummary?.totalExpensePaise || 0 : 0,
      savingsGoals: preview.includedDomains.includes('finance') ? goals : [],
      topCategories: preview.includedDomains.includes('finance') ? financeSummary?.categoryBreakdown || [] : [],
      currency,
    });
    if (!ok) {
      showToast('Pop-up blocked — allow pop-ups to export PDF report.', 'error');
    } else {
      showToast('Printable report opened', 'success');
    }
  };

  return (
    <ThemeCard className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
            Personal Report Builder &amp; Preview
          </h3>
          <p className="text-xs text-[var(--ff-text-muted)]">
            Compose a custom report using verified FocusFlow exports without fabricating unavailable sources.
          </p>
        </div>
        <select
          value={templateId}
          onChange={(e) => handleTemplateChange(e.target.value as ReportTemplateId)}
          aria-label="Report template"
          className="h-9 rounded-lg px-2.5 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
        >
          {Object.entries(REPORT_TEMPLATES).map(([id, cfg]) => (
            <option key={id} value={id}>{cfg.title}</option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(['study', 'focus', 'habits', 'productivity', 'finance'] as const).map((dom) => (
          <ThemeButton
            key={dom}
            variant={selectedDomains.includes(dom) ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => toggleDomain(dom)}
          >
            {selectedDomains.includes(dom) && <CheckCircle2 className="w-3 h-3" />}
            <span className="capitalize">{dom}</span>
          </ThemeButton>
        ))}
        <ThemeButton
          variant={includeDecisions ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => setIncludeDecisions((v) => !v)}
        >
          {includeDecisions && <CheckCircle2 className="w-3 h-3" />}
          <span>Decisions</span>
        </ThemeButton>
      </div>

      {includeDecisions && (
        <label className="flex items-center gap-2 text-[11px] text-[var(--ff-text-muted)] cursor-pointer">
          <input
            type="checkbox"
            checked={includeSensitiveDecisions}
            onChange={(e) => setIncludeSensitiveDecisions(e.target.checked)}
          />
          <span>
            Explicitly include Financial, Health &amp; Personal decision lessons in report preview
          </span>
        </label>
      )}

      <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/40 text-xs space-y-1">
        <div className="font-bold text-[var(--ff-text-primary)]">Preview: {preview.title}</div>
        <div className="text-[var(--ff-text-muted)]">
          Period: {preview.periodLabel} • Included: {preview.includedDomains.join(', ') || 'None'} • Annotations: {preview.annotationsCount}
        </div>
        {decisionSummary && (
          <div className="text-[11px] text-[var(--ff-text-primary)] pt-1">
            Decisions: {decisionSummary.totalDecisions} total · {decisionSummary.reviewedCount} reviewed · {decisionSummary.pendingCount} pending ({decisionSummary.overdueCount} overdue) · Lessons shared: {decisionSummary.lessonsLearnedSnippets.length}
          </div>
        )}
        {preview.excludedDomains.map((ex) => (
          <div key={ex.domain} className="text-amber-400 flex items-center gap-1.5 text-[11px]">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>{ex.domain}: {ex.reason}</span>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <ThemeButton variant="primary" size="sm" onClick={handleExportPdf} disabled={preview.includedDomains.length === 0}>
          <Printer className="w-3.5 h-3.5" /> Export Printable PDF
        </ThemeButton>
        {preview.includedDomains.includes('finance') && (
          <ThemeButton variant="secondary" size="sm" onClick={() => exportFinanceCsv({ incomes, expenses, bills })}>
            <Download className="w-3.5 h-3.5" /> Finance CSV
          </ThemeButton>
        )}
        {preview.includedDomains.includes('productivity') && (
          <ThemeButton variant="secondary" size="sm" onClick={() => exportProductivityCsv({ tasks, sessions })}>
            <Download className="w-3.5 h-3.5" /> Productivity CSV
          </ThemeButton>
        )}
      </div>
    </ThemeCard>
  );
};
