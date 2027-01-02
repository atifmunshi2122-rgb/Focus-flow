import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';
import { formatCurrency } from '../../lib/currency.ts';
import { getTodayDateString } from '../../lib/dateTime.ts';
import {
  buildCombinedCurrencyOverview,
  evaluateBudgetThreshold,
} from '../../lib/studentBudgetEngine.ts';
import { studentBudgetApi, type StudentFullReport } from '../../lib/studentBudgetApi.ts';
import { api } from '../../lib/api.ts';
import { loadLocalAllowanceLedger } from '../../lib/monthlyAllowanceService.ts';
import {
  buildSyncedAllowanceOverlay,
  deriveAllowanceConnectionState,
  flushAllowanceSyncQueue,
  getAllowanceSyncQueueStatus,
  reconcileCrossModuleLedgers,
  runIntegrationConsistencyCheck,
  setLocalAllowanceLinkFlag,
} from '../../lib/studentBudgetAllowanceAdapter.ts';
import { auth } from '../../lib/firebase.ts';
import type { CurrencyCode, ExpenseTransaction } from '../../types/index.ts';
import type { StudentAllowanceLink, StudentBudgetMode, StudentDashboardSummary } from '../../types/studentBudget.ts';
import { FundingAndReceiptsPanel } from './student-budget/FundingAndReceiptsPanel.tsx';
import { PeriodsAndExpensesPanel } from './student-budget/PeriodsAndExpensesPanel.tsx';
import { RecurringAndForecastPanel } from './student-budget/RecurringAndForecastPanel.tsx';
import { SavingsAndHistoryPanel } from './student-budget/SavingsAndHistoryPanel.tsx';

type DetailTab = 'overview' | 'funding' | 'periods' | 'recurring' | 'savings';

export const StudentBudgetManagerView: React.FC = () => {
  const today = getTodayDateString();
  const currentMonth = today.slice(0, 7);

  const [profiles, setProfiles] = useState<StudentDashboardSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = React.useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const [report, setReport] = useState<StudentFullReport | null>(null);
  const [maExpenses, setMaExpenses] = useState<ExpenseTransaction[]>([]);
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');
  const [allowanceLink, setAllowanceLink] = useState<StudentAllowanceLink | null>(null);
  const [linkingAllowance, setLinkingAllowance] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingReport, setLoadingReport] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCurrency, setNewCurrency] = useState<CurrencyCode>('INR');
  const [newBudgetMode, setNewBudgetMode] = useState<StudentBudgetMode>('monthly_allocation');
  const [newDurationMonths, setNewDurationMonths] = useState<number>(3);
  const [newNotes, setNewNotes] = useState('');
  const [pendingModeSwitch, setPendingModeSwitch] = useState<StudentBudgetMode | null>(null);
  const [creating, setCreating] = useState(false);

  const loadProfiles = useCallback(async (keepId?: string | null, silent = false) => {
    if (!silent) setLoading(true);
    setErrMsg(null);
    try {
      const res = await studentBudgetApi.listProfiles();
      const loadedProfiles = Array.isArray(res?.profiles) ? res.profiles : [];
      setProfiles(loadedProfiles);
      const currentId = selectedIdRef.current;
      const preferredId = keepId ?? currentId;
      const nextId =
        preferredId && loadedProfiles.some((p) => p.student.id === preferredId)
          ? preferredId
          : loadedProfiles[0]?.student.id ?? null;
      if (!silent || !currentId || !loadedProfiles.some((p) => p.student.id === currentId)) {
        setSelectedId(nextId);
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to load student budgets');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const loadReport = useCallback(async (studentId: string | null) => {
    if (!studentId) {
      setReport(null);
      setLoadingReport(false);
      return;
    }
    setLoadingReport(true);
    setReport((prev) => (prev?.summary.student.id === studentId ? prev : null));
    try {
      const [r, maRes] = await Promise.all([
        studentBudgetApi.getReport(studentId),
        api.getExpenses().catch(() => [] as ExpenseTransaction[]),
      ]);
      if (selectedIdRef.current === studentId) {
        setReport(r);
        setMaExpenses(Array.isArray(maRes) ? maRes : []);
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to load student report');
    } finally {
      if (selectedIdRef.current === studentId) {
        setLoadingReport(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadProfiles();
    void studentBudgetApi
      .getAllowanceLink()
      .then(({ link }) => {
        setAllowanceLink(link);
        setLocalAllowanceLinkFlag(
          Boolean(link?.connected),
          link?.currencyCode,
          auth.currentUser?.uid,
          link?.studentId ?? null
        );
      })
      .catch(() => {
        // non-fatal
      });
  }, [loadProfiles]);

  useEffect(() => {
    void loadReport(selectedId);
  }, [selectedId, loadReport]);

  const currencyGroups = useMemo(() => buildCombinedCurrencyOverview(profiles), [profiles]);

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setErrMsg(null);
    try {
      const created = await studentBudgetApi.createProfile({
        displayName: newName.trim(),
        currencyCode: newCurrency,
        timezone: 'Asia/Kolkata',
        budgetMode: newBudgetMode,
        planningDurationMonths: newDurationMonths,
        planningStartMonth: currentMonth,
        notes: newNotes.trim() || undefined,
      });
      setNewName('');
      setNewNotes('');
      setShowAddForm(false);
      await loadProfiles(created.id);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to create student profile');
    } finally {
      setCreating(false);
    }
  };

  const refreshSelected = async (targetId?: string) => {
    const id = targetId ?? selectedId;
    await Promise.all([loadProfiles(id, true), loadReport(id)]);
  };

  const handleExportJsonBackup = () => {
    if (!report) return;
    const backup = {
      exportedAt: new Date().toISOString(),
      allowanceLink,
      ...report,
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `student-budget-backup-${report.summary.student.displayName.toLowerCase().replace(/\s+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    if (!report) return;
    const studentName = report.summary.student.displayName;
    const rows: string[][] = [
      ['RecordType', 'Id', 'Student', 'Currency', 'Date', 'Period', 'Category', 'Status', 'Description', 'AmountMinor', 'Notes'],
      ...report.receipts.map((r) => [
        r.reversedAt ? 'RECEIPT_REVERSED' : 'RECEIPT',
        r.id,
        studentName,
        r.currencyCode,
        r.receivedDate,
        r.coverageStartMonth,
        'Funding',
        r.reversedAt ? 'reversed' : 'active',
        r.sourceLabel || 'Receipt',
        String(r.receivedAmountMinor),
        r.note || '',
      ]),
      ...report.receipts
        .filter((r) => !r.reversedAt && (r.oneTimeExpensesMinor ?? 0) > 0)
        .map((r) => [
          'ONE_TIME_EXPENSE',
          `${r.id}:one_time`,
          studentName,
          r.currencyCode,
          r.receivedDate,
          r.coverageStartMonth,
          'One-Time Deduction',
          'deducted',
          r.sourceLabel ? `${r.sourceLabel} (One-Time)` : 'One-Time Expense',
          String(r.oneTimeExpensesMinor ?? 0),
          r.oneTimeItems?.map((i) => `${i.description}: ${i.amountMinor}`).join('; ') || '',
        ]),
      ...report.expenses.map((e) => [
        e.reversedAt ? 'EXPENSE_REVERSED' : 'EXPENSE',
        e.id,
        studentName,
        e.currencyCode,
        e.date,
        e.periodId,
        e.categoryName || 'General',
        e.reversedAt ? 'reversed' : (e.expenseKind || 'variable'),
        e.description,
        String(e.amountMinorUnits),
        e.notes || '',
      ]),
      ...report.savingsMovements.map((m) => [
        m.reversedAt ? 'SAVINGS_REVERSED' : `SAVINGS_${m.type.toUpperCase()}`,
        m.id,
        studentName,
        m.currencyCode,
        m.date,
        m.periodId || m.date.slice(0, 7),
        m.goalName || 'Personal Savings',
        m.reversedAt ? 'reversed' : m.type,
        m.creditToMonthlyAllowance ? 'Added to Monthly Allowance' : m.type,
        String(m.amountMinorUnits),
        m.note || '',
      ]),
      ...report.transfers.map((t) => [
        t.reversedAt ? 'TRANSFER_REVERSED' : 'PERIOD_TRANSFER',
        t.id,
        studentName,
        t.currencyCode,
        t.createdAt.slice(0, 10),
        `${t.fromMonthKey}->${t.toMonthKey}`,
        'Budget Transfer',
        t.reversedAt ? 'reversed' : 'approved',
        t.reason || 'Period Transfer',
        String(t.amountMinorUnits),
        '',
      ]),
      ...report.commitments.map((c) => [
        'FIXED_COMMITMENT',
        c.id,
        studentName,
        c.currencyCode,
        c.paidDate || c.dueDate,
        (c.paidDate || c.dueDate).slice(0, 7),
        c.categoryName,
        c.status,
        c.title,
        String(c.amountMinor),
        c.kind,
      ]),
      ...report.recurringRules.map((rr) => [
        'RECURRING_RULE',
        rr.id,
        studentName,
        rr.currencyCode,
        rr.nextDueDate,
        rr.nextDueDate.slice(0, 7),
        rr.categoryName,
        rr.status,
        rr.title,
        String(rr.amountMinor),
        rr.frequency,
      ]),
    ];
    const escapeCsvCell = (val: unknown) => `"${String(val ?? '').replace(/\r?\n/g, ' ').replace(/"/g, '""')}"`;
    const csv = rows.map((r) => r.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `student-budget-${report.summary.student.displayName.toLowerCase().replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <ThemeCard className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base font-extrabold text-[var(--ff-text-primary)]">Student Budget Manager</h3>
            <ThemeBadge tone="accent">Personal Financial Plan</ThemeBadge>
          </div>
          <p className="text-xs text-[var(--ff-text-secondary)]">
            Manage money received, college fees &amp; fixed commitments, monthly/daily spending limits, carry-forward, and personal savings.
          </p>
        </div>
        <ThemeButton variant="primary" size="sm" onClick={() => setShowAddForm((v) => !v)}>
          {showAddForm ? 'Close' : '+ Add Student'}
        </ThemeButton>
      </ThemeCard>

      {errMsg && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
          {errMsg}
        </div>
      )}

      {showAddForm && (
        <ThemeCard className="p-4 space-y-3">
          <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Create Financial Plan</h4>
          <form onSubmit={handleAddStudent} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            <ThemeInput
              placeholder="Student name (e.g. My Plan or Student A)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <select
              value={newCurrency}
              onChange={(e) => setNewCurrency(e.target.value as CurrencyCode)}
              className="rounded-lg bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
            >
              <option value="INR">INR (₹)</option>
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
            </select>
            <select
              value={newBudgetMode}
              onChange={(e) => setNewBudgetMode(e.target.value as StudentBudgetMode)}
              className="rounded-lg bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
            >
              <option value="monthly_allocation">Mode B: Monthly Allocation</option>
              <option value="full_balance">Mode A: Full Balance Tracking</option>
            </select>
            <select
              value={newDurationMonths}
              onChange={(e) => setNewDurationMonths(Number(e.target.value))}
              className="rounded-lg bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
            >
              <option value={3}>3 Months</option>
              <option value={6}>6 Months</option>
              <option value={9}>9 Months</option>
              <option value={12}>12 Months</option>
            </select>
            <ThemeButton type="submit" variant="primary" size="sm" disabled={creating}>
              {creating ? 'Creating...' : 'Create Student'}
            </ThemeButton>
          </form>
        </ThemeCard>
      )}

      {currencyGroups.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {currencyGroups.map((g) => (
            <ThemeCard key={g.currencyCode} className="p-3 space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[var(--ff-text-primary)]">{g.currencyCode} Combined Overview</span>
                <ThemeBadge tone="neutral">{g.studentCount} student(s)</ThemeBadge>
              </div>
              <div className="text-xs text-[var(--ff-text-secondary)]">
                Received: <strong>{formatCurrency(g.totalReceivedMinor, g.currencyCode)}</strong>
              </div>
              <div className="text-xs text-[var(--ff-text-secondary)]">
                Protected Future: <strong>{formatCurrency(g.totalProtectedFutureMinor, g.currencyCode)}</strong>
              </div>
              <div className="text-xs text-emerald-400">
                Savings: <strong>{formatCurrency(g.totalSavingsBalanceMinor, g.currencyCode)}</strong>
              </div>
            </ThemeCard>
          ))}
        </div>
      )}

      {loading ? (
        <ThemeCard className="p-6 text-xs text-[var(--ff-text-muted)]">Loading student profiles...</ThemeCard>
      ) : profiles.length === 0 ? (
        <ThemeCard className="p-6 text-center space-y-2">
          <p className="text-sm font-semibold text-[var(--ff-text-primary)]">No student profiles yet</p>
          <p className="text-xs text-[var(--ff-text-secondary)]">
            Add Student A (e.g. ₹30,000 every 3 months) and Student B (e.g. ₹8,000 every month) to track allocations and protect future months separately.
          </p>
          <ThemeButton size="sm" variant="primary" onClick={() => setShowAddForm(true)}>
            Add First Student
          </ThemeButton>
        </ThemeCard>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {profiles.map((p) => (
              <ThemeButton
                key={p.student.id}
                size="sm"
                variant={selectedId === p.student.id ? 'primary' : 'secondary'}
                onClick={() => setSelectedId(p.student.id)}
              >
                {p.student.displayName} ({p.student.currencyCode})
                {p.student.status === 'archived' ? ' [Archived]' : ''}
              </ThemeButton>
            ))}
          </div>

          {report && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'overview', label: 'Overview' },
                      { id: 'funding', label: 'Funding & Receipts' },
                      { id: 'periods', label: 'Monthly Plan & Expenses' },
                      { id: 'recurring', label: 'Recurring, Reserve & Forecast' },
                      { id: 'savings', label: 'Savings & History' },
                    ] as Array<{ id: DetailTab; label: string }>
                  ).map((t) => (
                    <ThemeButton
                      key={t.id}
                      size="sm"
                      variant={detailTab === t.id ? 'primary' : 'secondary'}
                      onClick={() => setDetailTab(t.id)}
                    >
                      {t.label}
                    </ThemeButton>
                  ))}
                </div>
              </div>

              {loadingReport && !report && (
                <ThemeCard className="p-4 text-xs text-[var(--ff-text-secondary)]">
                  Loading student financial report...
                </ThemeCard>
              )}

              {detailTab === 'overview' && (() => {
                const threshold = evaluateBudgetThreshold(
                  report.summary.currentMonthSpendableMinor,
                  report.summary.currentMonthExpensesMinor
                );
                const maSpentMinor = report.expenses
                  .filter(
                    (e) =>
                      !e.reversedAt &&
                      e.periodId === report.summary.currentMonthKey &&
                      e.sourceModule === 'monthly_allowance'
                  )
                  .reduce((s, e) => s + e.amountMinorUnits, 0);
                const isThisStudentConnected =
                  Boolean(allowanceLink?.connected) &&
                  allowanceLink?.studentId === report.summary.student.id;
                const queueStatus = getAllowanceSyncQueueStatus(auth.currentUser?.uid);
                const consistency = runIntegrationConsistencyCheck({
                  link: allowanceLink,
                  summary: report.summary,
                  studentExpenses: report.expenses,
                  maExpenses,
                  pendingQueueCount: queueStatus.pendingCount,
                });
                const previewOverlay = isThisStudentConnected
                  ? buildSyncedAllowanceOverlay({
                      link: allowanceLink,
                      summary: report.summary,
                      currentPeriod: report.summary.currentPeriod ?? null,
                      studentExpenses: report.expenses,
                      commitments: report.commitments,
                      planningMetrics: report.planningMetrics,
                      fundingSource: 'Student Budget Manager',
                      baseLedger: loadLocalAllowanceLedger(auth.currentUser?.uid || 'usr_guest'),
                      baseExpenses: maExpenses,
                    })
                  : null;
                const crossModuleReconciliation = reconcileCrossModuleLedgers({
                  monthKey: report.summary.currentMonthKey,
                  period: report.summary.currentPeriod ?? null,
                  studentExpenses: report.expenses,
                  commitments: report.commitments,
                  allowanceContext: previewOverlay?.context ?? null,
                  allowanceExpenses: previewOverlay?.effectiveExpenses ?? maExpenses,
                  financeOverviewExpenses: maExpenses,
                });
                const totalIssueCount =
                  consistency.issues.length + crossModuleReconciliation.diffs.length;
                const connectionStatus = deriveAllowanceConnectionState({
                  link: allowanceLink,
                  connecting: linkingAllowance,
                  pendingCount: queueStatus.pendingCount,
                  quarantinedCount: queueStatus.quarantinedCount,
                  consistency: isThisStudentConnected ? consistency : null,
                });
                const planStatusLabel =
                  report.planningMetrics.planStatus === 'expired'
                    ? 'Period ended — historical summary preserved'
                    : report.planningMetrics.planStatus === 'upcoming'
                      ? `Starts in future · ${report.planningMetrics.remainingDaysInPlan} days in plan`
                      : report.planningMetrics.planStatus === 'ending_today'
                        ? 'Ends today'
                        : `${report.planningMetrics.remainingDaysInPlan} days left`;
                return (
                <div className="space-y-4">
                  <ThemeCard className="p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-[var(--ff-text-primary)]">Planning Mode:</span>
                        <ThemeBadge tone="accent">
                          {report.planningMetrics.budgetMode === 'full_balance'
                            ? 'Mode A — Full Balance Tracking'
                            : 'Mode B — Monthly Allocation'}
                        </ThemeBadge>
                        <span className="text-[var(--ff-text-secondary)]">
                          {report.planningMetrics.planningDurationMonths}m · Ends {report.planningMetrics.planningEndDate} ({planStatusLabel})
                        </span>
                      </div>
                      <ThemeButton
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          setPendingModeSwitch(
                            report.planningMetrics.budgetMode === 'full_balance'
                              ? 'monthly_allocation'
                              : 'full_balance'
                          )
                        }
                      >
                        Switch to{' '}
                        {report.planningMetrics.budgetMode === 'full_balance'
                          ? 'Monthly Allocation'
                          : 'Full Balance Tracking'}
                      </ThemeButton>
                    </div>
                    {pendingModeSwitch && (
                      <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs space-y-2">
                        <p className="text-amber-200">
                          Confirm switching to{' '}
                          <strong>
                            {pendingModeSwitch === 'full_balance'
                              ? 'Full Balance Tracking (Mode A)'
                              : 'Monthly Allocation (Mode B)'}
                          </strong>
                          ? All historical expenses, receipts, savings, and closed periods remain intact; only future spending guidance updates.
                        </p>
                        <div className="flex gap-2">
                          <ThemeButton
                            size="sm"
                            variant="primary"
                            onClick={async () => {
                              await studentBudgetApi.setBudgetMode(report.summary.student.id, {
                                budgetMode: pendingModeSwitch,
                              });
                              setPendingModeSwitch(null);
                              await refreshSelected(report.summary.student.id);
                            }}
                          >
                            Confirm Mode Switch
                          </ThemeButton>
                          <ThemeButton size="sm" variant="secondary" onClick={() => setPendingModeSwitch(null)}>
                            Cancel
                          </ThemeButton>
                        </div>
                      </div>
                    )}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1">
                      <div>
                        <span className="text-[var(--ff-text-secondary)]">Available Discretionary: </span>
                        <strong className="text-emerald-400">
                          {formatCurrency(report.planningMetrics.availableDiscretionaryMinor, report.summary.student.currencyCode)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-[var(--ff-text-secondary)]">Unpaid Commitments: </span>
                        <strong className="text-amber-300">
                          {formatCurrency(report.planningMetrics.unpaidCommitmentsMinor, report.summary.student.currencyCode)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-[var(--ff-text-secondary)]">Recommended Monthly: </span>
                        <strong className="text-cyan-400">
                          {formatCurrency(report.planningMetrics.recommendedMonthlyMinor, report.summary.student.currencyCode)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-[var(--ff-text-secondary)]">Recommended Daily: </span>
                        <strong className="text-cyan-400">
                          {formatCurrency(report.planningMetrics.recommendedDailyMinor, report.summary.student.currencyCode)}/day
                        </strong>
                      </div>
                    </div>
                  </ThemeCard>

                  <ThemeCard className="p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-[var(--ff-text-primary)]">
                          Monthly Allowance Integration
                        </span>
                        <ThemeBadge tone={connectionStatus.tone}>
                          {connectionStatus.label}
                        </ThemeBadge>
                        {isThisStudentConnected && (
                          <ThemeBadge tone={consistency.healthy && crossModuleReconciliation.reconciled ? 'success' : 'warning'}>
                            {consistency.healthy && crossModuleReconciliation.reconciled
                              ? 'Consistent & Reconciled'
                              : `${totalIssueCount} Sync Issue(s)`}
                          </ThemeBadge>
                        )}
                        {allowanceLink?.connected && !isThisStudentConnected && (
                          <ThemeBadge tone="warning">
                            Linked to {allowanceLink.studentName}
                          </ThemeBadge>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {queueStatus.pendingCount > 0 && (
                          <ThemeButton
                            size="sm"
                            variant="secondary"
                            onClick={async () => {
                              setErrMsg(null);
                              try {
                                await flushAllowanceSyncQueue(
                                  auth.currentUser?.uid,
                                  allowanceLink?.studentId || report.summary.student.id
                                );
                                await refreshSelected(report.summary.student.id);
                              } catch (err) {
                                setErrMsg(err instanceof Error ? err.message : 'Failed to flush offline sync queue');
                              }
                            }}
                          >
                            Retry Offline Queue ({queueStatus.pendingCount})
                          </ThemeButton>
                        )}
                        <ThemeButton size="sm" variant="secondary" onClick={handleExportJsonBackup}>
                          Backup JSON
                        </ThemeButton>
                        {report.summary.student.status === 'archived' ? (
                          <ThemeButton
                            size="sm"
                            variant="secondary"
                            onClick={async () => {
                              setErrMsg(null);
                              try {
                                await studentBudgetApi.restoreProfile(report.summary.student.id);
                                await loadProfiles(report.summary.student.id);
                              } catch (err) {
                                setErrMsg(err instanceof Error ? err.message : 'Failed to restore profile');
                              }
                            }}
                          >
                            Restore Profile
                          </ThemeButton>
                        ) : (
                          <ThemeButton
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              if (!window.confirm(`Archive "${report.summary.student.displayName}"? Historical records will be preserved.`)) {
                                return;
                              }
                              setErrMsg(null);
                              try {
                                await studentBudgetApi.archiveProfile(report.summary.student.id);
                                await loadProfiles(report.summary.student.id);
                              } catch (err) {
                                setErrMsg(err instanceof Error ? err.message : 'Failed to archive profile');
                              }
                            }}
                          >
                            Archive Profile
                          </ThemeButton>
                        )}
                        {isThisStudentConnected ? (
                          <ThemeButton
                            size="sm"
                            variant="secondary"
                            disabled={linkingAllowance}
                            onClick={async () => {
                              setLinkingAllowance(true);
                              setErrMsg(null);
                              try {
                                const { link } = await studentBudgetApi.disconnectAllowanceLink();
                                setAllowanceLink(link);
                                setLocalAllowanceLinkFlag(false, null, auth.currentUser?.uid, null);
                              } catch (err) {
                                setErrMsg(err instanceof Error ? err.message : 'Failed to disconnect Monthly Allowance');
                              } finally {
                                setLinkingAllowance(false);
                              }
                            }}
                          >
                            Disconnect Monthly Allowance
                          </ThemeButton>
                        ) : (
                          <ThemeButton
                            size="sm"
                            variant="primary"
                            disabled={linkingAllowance || report.summary.student.status === 'archived'}
                            onClick={async () => {
                              setLinkingAllowance(true);
                              setErrMsg(null);
                              try {
                                const { link } = await studentBudgetApi.connectAllowanceLink(report.summary.student.id);
                                setAllowanceLink(link);
                                setLocalAllowanceLinkFlag(true, link.currencyCode, auth.currentUser?.uid, link.studentId);
                              } catch (err) {
                                setErrMsg(err instanceof Error ? err.message : 'Failed to connect Monthly Allowance');
                              } finally {
                                setLinkingAllowance(false);
                              }
                            }}
                          >
                            Connect to Monthly Allowance
                          </ThemeButton>
                        )}
                      </div>
                    </div>
                    {isThisStudentConnected && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1">
                        <div>
                          <span className="text-[var(--ff-text-secondary)]">Linked Profile: </span>
                          <strong>{allowanceLink?.studentName}</strong>
                        </div>
                        <div>
                          <span className="text-[var(--ff-text-secondary)]">Synced Budget: </span>
                          <strong>{formatCurrency(report.summary.currentMonthSpendableMinor, report.summary.student.currencyCode)}</strong>
                        </div>
                        <div>
                          <span className="text-[var(--ff-text-secondary)]">MA Spending: </span>
                          <strong className="text-rose-400">{formatCurrency(maSpentMinor, report.summary.student.currencyCode)}</strong>
                        </div>
                        <div>
                          <span className="text-[var(--ff-text-secondary)]">Carry-Forward: </span>
                          <strong className="text-cyan-400">+{formatCurrency(report.summary.currentMonthCarryForwardMinor, report.summary.student.currencyCode)}</strong>
                        </div>
                        <div className="col-span-2 sm:col-span-4 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--ff-text-muted)]">
                          <span>
                            Last Synced:{' '}
                            {allowanceLink?.lastSyncedAt
                              ? allowanceLink.lastSyncedAt.slice(0, 19).replace('T', ' ')
                              : 'Never'}
                          </span>
                          <span>
                            Synced Transactions: {consistency.syncedCount}
                            {consistency.maActiveCount > 0 ? ` / ${consistency.maActiveCount}` : ''}
                          </span>
                          <span>Duplicates Detected: {consistency.duplicateCount}</span>
                          <span>
                            Ledger Diff:{' '}
                            {formatCurrency(
                              consistency.studentBudgetReconciliationDiffMinor,
                              report.summary.student.currencyCode
                            )}
                          </span>
                        </div>
                      </div>
                    )}
                    {allowanceLink?.lastSyncError && (
                      <div className="text-xs text-rose-400">Sync Error: {allowanceLink.lastSyncError}</div>
                    )}
                    {!isThisStudentConnected && (
                      <div className="text-[11px] text-[var(--ff-text-secondary)]">{connectionStatus.summary}</div>
                    )}
                    {queueStatus.quarantinedCount > 0 && (
                      <div className="text-[11px] text-amber-300">
                        {queueStatus.quarantinedCount} queued sync item(s) belong to another student profile and are quarantined to prevent cross-profile corruption.
                      </div>
                    )}
                    {isThisStudentConnected && consistency.issues.length > 0 && (
                      <ul className="text-[11px] text-amber-300 list-disc pl-4 space-y-0.5">
                        {consistency.issues.map((issue, idx) => (
                          <li key={idx}>{issue}</li>
                        ))}
                      </ul>
                    )}
                  </ThemeCard>
                  {report.alerts.map((al) => (
                    <div
                      key={al.id}
                      className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                        al.severity === 'danger'
                          ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                          : al.severity === 'warning'
                          ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                          : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-200'
                      }`}
                    >
                      <span>
                        <strong>{al.title}:</strong> {al.message}
                      </span>
                      <ThemeBadge tone={al.severity === 'danger' ? 'danger' : al.severity === 'warning' ? 'warning' : 'info'}>
                        {al.kind}
                      </ThemeBadge>
                    </div>
                  ))}
                  {threshold.level === 'warning_80' && report.alerts.length === 0 && (
                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex items-center justify-between gap-2">
                      <span>
                        80% Budget Warning: {report.summary.currentMonthKey} spending has reached {threshold.usagePercent}% of your available monthly budget.
                      </span>
                      <ThemeBadge tone="warning">{threshold.usagePercent}% Used</ThemeBadge>
                    </div>
                  )}
                  {threshold.level === 'overspent_100' && (
                    <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center justify-between gap-2">
                      <span>
                        100% Overspending Alert: {report.summary.currentMonthKey} spending ({threshold.usagePercent}%) exceeded your available monthly budget. Future months remain protected.
                      </span>
                      <ThemeBadge tone="danger">Overspent</ThemeBadge>
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <ThemeCard className="p-3.5">
                      <div className="text-[11px] text-[var(--ff-text-secondary)]">Total Received</div>
                      <div className="text-lg font-extrabold text-[var(--ff-text-primary)]">
                        {formatCurrency(report.summary.totalReceivedMinor, report.summary.student.currencyCode)}
                      </div>
                      <div className="text-[11px] text-[var(--ff-text-muted)]">
                        One-time fees: {formatCurrency(report.summary.totalOneTimeExpensesMinor, report.summary.student.currencyCode)}
                      </div>
                    </ThemeCard>
                    <ThemeCard className="p-3.5">
                      <div className="text-[11px] text-[var(--ff-text-secondary)]">Total Regular Expenses</div>
                      <div className="text-lg font-extrabold text-rose-400">
                        {formatCurrency(report.summary.totalRegularExpensesMinor, report.summary.student.currencyCode)}
                      </div>
                      <div className="text-[11px] text-[var(--ff-text-muted)]">
                        Remaining total: {formatCurrency(report.summary.totalRemainingMoneyMinor, report.summary.student.currencyCode)} · Spendable after reserve:{' '}
                        {formatCurrency(report.summary.spendableAfterReserveMinor, report.summary.student.currencyCode)}
                      </div>
                    </ThemeCard>
                    <ThemeCard className="p-3.5">
                      <div className="text-[11px] text-[var(--ff-text-secondary)]">
                        {report.summary.currentMonthKey} Base + Carry Forward
                      </div>
                      <div className="text-lg font-extrabold text-[var(--ff-text-primary)]">
                        {formatCurrency(
                          report.summary.currentMonthFundedMinor + report.summary.currentMonthCarryForwardMinor,
                          report.summary.student.currencyCode
                        )}
                      </div>
                      <div className="text-[11px] text-cyan-400">
                        Base: {formatCurrency(report.summary.currentMonthFundedMinor, report.summary.student.currencyCode)} · Carry: +{formatCurrency(report.summary.currentMonthCarryForwardMinor, report.summary.student.currencyCode)}
                      </div>
                    </ThemeCard>
                    <ThemeCard className="p-3.5">
                      <div className="text-[11px] text-[var(--ff-text-secondary)]">
                        {report.summary.currentMonthKey} Unspent Balance
                      </div>
                      <div className="text-lg font-extrabold text-emerald-400">
                        {formatCurrency(report.summary.currentMonthUnspentMinor, report.summary.student.currencyCode)}
                      </div>
                      <div className="text-[11px] text-[var(--ff-text-muted)]">
                        Spendable: {formatCurrency(report.summary.currentMonthSpendableMinor, report.summary.student.currencyCode)} · Spent: {formatCurrency(report.summary.currentMonthExpensesMinor, report.summary.student.currencyCode)}
                      </div>
                    </ThemeCard>
                    <ThemeCard className="p-3.5">
                      <div className="text-[11px] text-[var(--ff-text-secondary)]">Next Month Projected</div>
                      <div className="text-lg font-extrabold text-cyan-400">
                        {formatCurrency(report.summary.nextMonthProjectedBudgetMinor, report.summary.student.currencyCode)}
                      </div>
                      <div className="text-[11px] text-[var(--ff-text-muted)]">
                        Reserve: {formatCurrency(report.summary.emergencyReserveMinor, report.summary.student.currencyCode)} · Future: {formatCurrency(report.summary.protectedFutureFundsMinor, report.summary.student.currencyCode)} · Savings: {formatCurrency(report.summary.savingsBalanceMinor, report.summary.student.currencyCode)}
                      </div>
                    </ThemeCard>
                  </div>
                </div>
                );
              })()}

              {detailTab === 'funding' && (
                <FundingAndReceiptsPanel
                  key={report.summary.student.id}
                  studentId={report.summary.student.id}
                  currencyCode={report.summary.student.currencyCode}
                  activePlan={report.summary.activePlan}
                  receipts={report.receipts}
                  commitments={report.commitments}
                  defaultMonthKey={currentMonth}
                  defaultDate={today}
                  onCreatePlan={async (payload) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.createPlan(id, payload);
                    await refreshSelected(id);
                  }}
                  onRecordReceipt={async (payload) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.recordReceipt(id, payload);
                    await refreshSelected(id);
                  }}
                  onReverseReceipt={async (receiptId, reason) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.reverseReceipt(id, receiptId, reason);
                    await refreshSelected(id);
                  }}
                  onCreateCommitment={async (payload) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.createCommitment(id, payload);
                    await refreshSelected(id);
                  }}
                  onPayCommitment={async (commitmentId, paidDate) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.payCommitment(id, commitmentId, paidDate);
                    await refreshSelected(id);
                  }}
                  onDeleteCommitment={async (commitmentId, scope = 'single') => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.deleteCommitment(id, commitmentId, scope);
                    await refreshSelected(id);
                  }}
                />
              )}

              {detailTab === 'periods' && (
                <PeriodsAndExpensesPanel
                  key={report.summary.student.id}
                  currencyCode={report.summary.student.currencyCode}
                  periods={report.periods}
                  expenses={report.expenses}
                  commitments={report.commitments}
                  currentMonthKey={currentMonth}
                  defaultDate={today}
                  onRecordExpense={async (monthKey, payload) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.recordExpense(id, monthKey, payload);
                    await refreshSelected(id);
                  }}
                  onUpdateExpense={async (expenseId, payload) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.updateExpense(id, expenseId, payload);
                    await refreshSelected(id);
                  }}
                  onReverseExpense={async (expenseId, reason) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.reverseExpense(id, expenseId, reason);
                    await refreshSelected(id);
                  }}
                  onApproveTransfer={async (payload) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.approveTransfer(id, payload);
                    await refreshSelected(id);
                  }}
                  onClosePeriod={async (monthKey, carryForward) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.closePeriod(id, monthKey, carryForward);
                    await refreshSelected(id);
                  }}
                  onReopenPeriod={async (monthKey, reason) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.reopenPeriod(id, monthKey, reason);
                    await refreshSelected(id);
                  }}
                />
              )}

              {detailTab === 'recurring' && (
                <RecurringAndForecastPanel
                  key={report.summary.student.id}
                  currencyCode={report.summary.student.currencyCode}
                  summary={report.summary}
                  forecast={report.forecast}
                  recurringRules={report.recurringRules}
                  defaultDate={today}
                  onCreateRecurring={async (payload) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.createRecurringRule(id, payload);
                    await refreshSelected(id);
                  }}
                  onUpdateRecurring={async (ruleId, payload) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.updateRecurringRule(id, ruleId, payload);
                    await refreshSelected(id);
                  }}
                  onConfirmRecurring={async (ruleId, payload) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.confirmRecurringExpense(id, ruleId, payload);
                    await refreshSelected(id);
                  }}
                  onSetEmergencyReserve={async (amountMinor) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.setEmergencyReserve(id, amountMinor);
                    await refreshSelected(id);
                  }}
                />
              )}

              {detailTab === 'savings' && (
                <SavingsAndHistoryPanel
                  key={report.summary.student.id}
                  currencyCode={report.summary.student.currencyCode}
                  savingsBalanceMinor={report.summary.savingsBalanceMinor}
                  isAllowanceLinked={Boolean(allowanceLink?.connected && allowanceLink.studentId === report.summary.student.id)}
                  summary={report.summary}
                  periods={report.periods}
                  receipts={report.receipts}
                  expenses={report.expenses}
                  transfers={report.transfers}
                  savingsGoals={report.savingsGoals}
                  categoryBreakdown={report.categoryBreakdown}
                  movements={report.savingsMovements}
                  auditEvents={report.auditEvents}
                  defaultMonthKey={currentMonth}
                  defaultDate={today}
                  onSavingsMovement={async (payload) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.recordSavingsMovement(id, payload);
                    await refreshSelected(id);
                  }}
                  onCreateGoal={async (payload) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.createSavingsGoal(id, payload);
                    await refreshSelected(id);
                  }}
                  onArchiveGoal={async (goalId) => {
                    const id = report.summary.student.id;
                    await studentBudgetApi.archiveSavingsGoal(id, goalId);
                    await refreshSelected(id);
                  }}
                  onExportCsv={handleExportCsv}
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
