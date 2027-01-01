import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';
import { formatCurrency } from '../../lib/currency.ts';
import { getTodayDateString } from '../../lib/dateTime.ts';
import { buildCombinedCurrencyOverview } from '../../lib/studentBudgetEngine.ts';
import { studentBudgetApi, type StudentFullReport } from '../../lib/studentBudgetApi.ts';
import type { CurrencyCode } from '../../types/index.ts';
import type { StudentDashboardSummary } from '../../types/studentBudget.ts';
import { FundingAndReceiptsPanel } from './student-budget/FundingAndReceiptsPanel.tsx';
import { PeriodsAndExpensesPanel } from './student-budget/PeriodsAndExpensesPanel.tsx';
import { SavingsAndHistoryPanel } from './student-budget/SavingsAndHistoryPanel.tsx';

type DetailTab = 'overview' | 'funding' | 'periods' | 'savings';

export const StudentBudgetManagerView: React.FC = () => {
  const today = getTodayDateString();
  const currentMonth = today.slice(0, 7);

  const [profiles, setProfiles] = useState<StudentDashboardSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [report, setReport] = useState<StudentFullReport | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');
  const [loading, setLoading] = useState(true);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCurrency, setNewCurrency] = useState<CurrencyCode>('INR');
  const [newNotes, setNewNotes] = useState('');
  const [creating, setCreating] = useState(false);

  const loadProfiles = useCallback(async (keepId?: string | null) => {
    setLoading(true);
    setErrMsg(null);
    try {
      const res = await studentBudgetApi.listProfiles();
      setProfiles(res.profiles);
      const nextId =
        keepId && res.profiles.some((p) => p.student.id === keepId)
          ? keepId
          : res.profiles[0]?.student.id ?? null;
      setSelectedId(nextId);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to load student budgets');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadReport = useCallback(async (studentId: string | null) => {
    if (!studentId) {
      setReport(null);
      return;
    }
    try {
      const r = await studentBudgetApi.getReport(studentId);
      setReport(r);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to load student report');
    }
  }, []);

  useEffect(() => {
    void loadProfiles();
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

  const refreshSelected = async () => {
    await loadProfiles(selectedId);
    await loadReport(selectedId);
  };

  const handleExportCsv = () => {
    if (!report) return;
    const rows = [
      ['Student', 'Currency', 'Type', 'Date', 'Period', 'Description', 'AmountMinor'],
      ...report.receipts.map((r) => [
        report.summary.student.displayName,
        r.currencyCode,
        'RECEIPT',
        r.receivedDate,
        r.coverageStartMonth,
        r.sourceLabel || 'Receipt',
        String(r.receivedAmountMinor),
      ]),
      ...report.expenses.map((e) => [
        report.summary.student.displayName,
        e.currencyCode,
        e.reversedAt ? 'EXPENSE_REVERSED' : 'EXPENSE',
        e.date,
        e.periodId,
        e.description,
        String(e.amountMinorUnits),
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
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
            <ThemeBadge tone="accent">Separate Ledger</ThemeBadge>
          </div>
          <p className="text-xs text-[var(--ff-text-secondary)]">
            Manage multiple students with distinct payment cycles (monthly, quarterly, custom). Student Budget Manager records are separate from your main Finance transactions.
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
          <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">New Student Profile</h4>
          <form onSubmit={handleAddStudent} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <ThemeInput
              placeholder="Student name (e.g. Student A)"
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
            <ThemeInput
              placeholder="Optional education note"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
            />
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
                Received: <strong>{formatCurrency(g.totalReceivedMinor / 100, g.currencyCode)}</strong>
              </div>
              <div className="text-xs text-[var(--ff-text-secondary)]">
                Protected Future: <strong>{formatCurrency(g.totalProtectedFutureMinor / 100, g.currencyCode)}</strong>
              </div>
              <div className="text-xs text-emerald-400">
                Savings: <strong>{formatCurrency(g.totalSavingsBalanceMinor / 100, g.currencyCode)}</strong>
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
                {report.summary.student.status === 'active' ? (
                  <ThemeButton
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      await studentBudgetApi.archiveProfile(report.summary.student.id);
                      await refreshSelected();
                    }}
                  >
                    Archive Student
                  </ThemeButton>
                ) : (
                  <ThemeButton
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      await studentBudgetApi.restoreProfile(report.summary.student.id);
                      await refreshSelected();
                    }}
                  >
                    Restore Student
                  </ThemeButton>
                )}
              </div>

              {detailTab === 'overview' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <ThemeCard className="p-3.5">
                    <div className="text-[11px] text-[var(--ff-text-secondary)]">Available This Month ({report.summary.currentMonthKey})</div>
                    <div className="text-lg font-extrabold text-[var(--ff-text-primary)]">
                      {formatCurrency(report.summary.currentMonthUnspentMinor / 100, report.summary.student.currencyCode)}
                    </div>
                    <div className="text-[11px] text-[var(--ff-text-muted)]">
                      Funded: {formatCurrency(report.summary.currentMonthFundedMinor / 100, report.summary.student.currencyCode)}
                    </div>
                  </ThemeCard>
                  <ThemeCard className="p-3.5">
                    <div className="text-[11px] text-[var(--ff-text-secondary)]">Protected Future Allocation</div>
                    <div className="text-lg font-extrabold text-cyan-400">
                      {formatCurrency(report.summary.protectedFutureFundsMinor / 100, report.summary.student.currencyCode)}
                    </div>
                    <div className="text-[11px] text-[var(--ff-text-muted)]">Virtual budget protection</div>
                  </ThemeCard>
                  <ThemeCard className="p-3.5">
                    <div className="text-[11px] text-[var(--ff-text-secondary)]">Spent ({report.summary.currentMonthKey})</div>
                    <div className="text-lg font-extrabold text-rose-400">
                      {formatCurrency(report.summary.currentMonthExpensesMinor / 100, report.summary.student.currencyCode)}
                    </div>
                    <div className="text-[11px] text-[var(--ff-text-muted)]">
                      Total Received: {formatCurrency(report.summary.totalReceivedMinor / 100, report.summary.student.currencyCode)}
                    </div>
                  </ThemeCard>
                  <ThemeCard className="p-3.5">
                    <div className="text-[11px] text-[var(--ff-text-secondary)]">Explicit Savings & Forecast</div>
                    <div className="text-lg font-extrabold text-emerald-400">
                      {formatCurrency(report.summary.savingsBalanceMinor / 100, report.summary.student.currencyCode)}
                    </div>
                    <div className="text-[11px] text-[var(--ff-text-muted)]">
                      Expected receipt:{' '}
                      {report.summary.expectedNextReceiptDate
                        ? `${report.summary.expectedNextReceiptDate} (${formatCurrency(report.summary.expectedNextReceiptAmountMinor / 100, report.summary.student.currencyCode)})`
                        : 'Not scheduled'}
                    </div>
                  </ThemeCard>
                </div>
              )}

              {detailTab === 'funding' && (
                <FundingAndReceiptsPanel
                  studentId={report.summary.student.id}
                  currencyCode={report.summary.student.currencyCode}
                  activePlan={report.summary.activePlan}
                  receipts={report.receipts}
                  defaultMonthKey={currentMonth}
                  defaultDate={today}
                  onCreatePlan={async (payload) => {
                    await studentBudgetApi.createPlan(report.summary.student.id, payload);
                    await refreshSelected();
                  }}
                  onRecordReceipt={async (payload) => {
                    await studentBudgetApi.recordReceipt(report.summary.student.id, payload);
                    await refreshSelected();
                  }}
                />
              )}

              {detailTab === 'periods' && (
                <PeriodsAndExpensesPanel
                  currencyCode={report.summary.student.currencyCode}
                  periods={report.periods}
                  expenses={report.expenses}
                  currentMonthKey={currentMonth}
                  defaultDate={today}
                  onRecordExpense={async (monthKey, payload) => {
                    await studentBudgetApi.recordExpense(report.summary.student.id, monthKey, payload);
                    await refreshSelected();
                  }}
                  onReverseExpense={async (expenseId, reason) => {
                    await studentBudgetApi.reverseExpense(report.summary.student.id, expenseId, reason);
                    await refreshSelected();
                  }}
                  onApproveTransfer={async (payload) => {
                    await studentBudgetApi.approveTransfer(report.summary.student.id, payload);
                    await refreshSelected();
                  }}
                  onClosePeriod={async (monthKey, carryForward) => {
                    await studentBudgetApi.closePeriod(report.summary.student.id, monthKey, carryForward);
                    await refreshSelected();
                  }}
                  onReopenPeriod={async (monthKey, reason) => {
                    await studentBudgetApi.reopenPeriod(report.summary.student.id, monthKey, reason);
                    await refreshSelected();
                  }}
                />
              )}

              {detailTab === 'savings' && (
                <SavingsAndHistoryPanel
                  currencyCode={report.summary.student.currencyCode}
                  savingsBalanceMinor={report.summary.savingsBalanceMinor}
                  periods={report.periods}
                  movements={report.savingsMovements}
                  auditEvents={report.auditEvents}
                  defaultMonthKey={currentMonth}
                  defaultDate={today}
                  onSavingsMovement={async (payload) => {
                    await studentBudgetApi.recordSavingsMovement(report.summary.student.id, payload);
                    await refreshSelected();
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
