import React, { useMemo, useState } from 'react';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../../ui/ThemePrimitives.tsx';
import { formatCurrency } from '../../../lib/currency.ts';
import {
  buildYearlyStudentReport,
  computePeriodSpendable,
  computePeriodUnspent,
} from '../../../lib/studentBudgetEngine.ts';
import type { CurrencyCode } from '../../../types/index.ts';
import type {
  FundingReceipt,
  SavingsMovement,
  StudentAuditEvent,
  StudentBudgetPeriod,
  StudentBudgetTransfer,
  StudentDashboardSummary,
  StudentExpense,
  StudentSavingsGoal,
} from '../../../types/studentBudget.ts';

interface Props {
  currencyCode: CurrencyCode;
  savingsBalanceMinor: number;
  isAllowanceLinked?: boolean;
  summary: StudentDashboardSummary;
  periods: StudentBudgetPeriod[];
  receipts: FundingReceipt[];
  expenses: StudentExpense[];
  transfers: StudentBudgetTransfer[];
  savingsGoals: StudentSavingsGoal[];
  categoryBreakdown: Array<{ categoryName: string; totalMinor: number; count: number; percent: number }>;
  movements: SavingsMovement[];
  auditEvents: StudentAuditEvent[];
  defaultMonthKey: string;
  defaultDate: string;
  onSavingsMovement: (payload: {
    periodId?: string | null;
    goalId?: string | null;
    type: 'deposit' | 'withdrawal';
    creditToMonthlyAllowance?: boolean;
    amountMinorUnits: number;
    date: string;
    note: string;
  }) => Promise<void>;
  onCreateGoal: (payload: { name: string; targetAmountMinor: number; currencyCode: CurrencyCode }) => Promise<void>;
  onArchiveGoal: (goalId: string) => Promise<void>;
  onExportCsv: () => void;
}

type ReportScope = 'overall' | 'monthly' | 'yearly';
type TxFilter = 'all' | 'receipt' | 'expense' | 'transfer' | 'savings';

export const SavingsAndHistoryPanel: React.FC<Props> = ({
  currencyCode,
  savingsBalanceMinor,
  isAllowanceLinked = false,
  summary,
  periods,
  receipts,
  expenses,
  transfers,
  savingsGoals,
  categoryBreakdown,
  movements,
  auditEvents,
  defaultMonthKey,
  defaultDate,
  onSavingsMovement,
  onCreateGoal,
  onArchiveGoal,
  onExportCsv,
}) => {
  const [type, setType] = useState<'deposit' | 'withdrawal'>('deposit');
  const [periodId, setPeriodId] = useState(defaultMonthKey);
  const [selectedGoalId, setSelectedGoalId] = useState<string>('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [goalName, setGoalName] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [pendingWithdrawal, setPendingWithdrawal] = useState<{
    amountMinorUnits: number;
    goalId: string | null;
    note: string;
  } | null>(null);
  const [reportScope, setReportScope] = useState<ReportScope>('overall');
  const [txFilter, setTxFilter] = useState<TxFilter>('all');

  const yearlyRows = useMemo(() => buildYearlyStudentReport(periods), [periods]);

  const timeline = useMemo(() => {
    const items: Array<{
      id: string;
      kind: Exclude<TxFilter, 'all'>;
      date: string;
      title: string;
      detail: string;
      amountMinor: number;
      tone: 'success' | 'danger' | 'accent' | 'warning' | 'neutral';
    }> = [];

    for (const r of receipts) {
      if (r.reversedAt) continue;
      items.push({
        id: `tx_r_${r.id}`,
        kind: 'receipt',
        date: r.receivedDate,
        title: `Funding Receipt (${r.sourceLabel || 'Funding'})`,
        detail: `Covers ${r.coverageStartMonth} (${r.coverageMonths}m)${(r.oneTimeExpensesMinor ?? 0) > 0 ? ` · One-time: ${formatCurrency(r.oneTimeExpensesMinor ?? 0, r.currencyCode)}` : ''}`,
        amountMinor: r.receivedAmountMinor,
        tone: 'success',
      });
    }
    for (const e of expenses) {
      items.push({
        id: `tx_e_${e.id}`,
        kind: 'expense',
        date: e.date,
        title: `${e.description} (${e.categoryName})`,
        detail: `Period ${e.periodId}${e.reversedAt ? ' · Reversed' : ''}`,
        amountMinor: e.amountMinorUnits,
        tone: e.reversedAt ? 'neutral' : 'danger',
      });
    }
    for (const t of transfers) {
      if (t.reversedAt) continue;
      items.push({
        id: `tx_t_${t.id}`,
        kind: 'transfer',
        date: t.createdAt.slice(0, 10),
        title: `Transfer ${t.fromMonthKey} → ${t.toMonthKey}`,
        detail: t.reason,
        amountMinor: t.amountMinorUnits,
        tone: 'accent',
      });
    }
    for (const m of movements) {
      if (m.reversedAt) continue;
      items.push({
        id: `tx_s_${m.id}`,
        kind: 'savings',
        date: m.date,
        title: m.type === 'deposit' ? 'Savings Deposit' : 'Savings Withdrawal',
        detail: m.note,
        amountMinor: m.amountMinorUnits,
        tone: m.type === 'deposit' ? 'success' : 'warning',
      });
    }

    return items
      .filter((it) => txFilter === 'all' || it.kind === txFilter)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [receipts, expenses, transfers, movements, txFilter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    const minor = Math.round(Number(amount) * 100);
    if (!Number.isSafeInteger(minor) || minor <= 0 || !note.trim()) {
      setErrMsg('Positive amount and note are required.');
      return;
    }
    if (type === 'withdrawal' && isAllowanceLinked) {
      if (minor > savingsBalanceMinor) {
        setErrMsg(`Insufficient savings balance (${formatCurrency(savingsBalanceMinor, currencyCode)} available).`);
        return;
      }
      setPendingWithdrawal({
        amountMinorUnits: minor,
        goalId: selectedGoalId || null,
        note: note.trim(),
      });
      return;
    }
    setBusy(true);
    try {
      await onSavingsMovement({
        periodId: type === 'deposit' ? periodId : null,
        goalId: selectedGoalId || null,
        type,
        amountMinorUnits: minor,
        date: defaultDate,
        note: note.trim(),
      });
      setAmount('');
      setNote('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Savings movement failed');
    } finally {
      setBusy(false);
    }
  };

  const executeSavingsWithdrawal = async (addToMonthlyAllowance: boolean) => {
    if (!pendingWithdrawal || busy) return;
    if (addToMonthlyAllowance && !periodId) {
      setErrMsg('No active monthly period available to credit Monthly Allowance.');
      return;
    }
    setBusy(true);
    setErrMsg(null);
    try {
      const taggedNote = addToMonthlyAllowance
        ? `${pendingWithdrawal.note} [Added to Monthly Allowance]`
        : `${pendingWithdrawal.note} [Withdrawn without adding to Monthly Allowance]`;
      await onSavingsMovement({
        periodId: addToMonthlyAllowance ? periodId : null,
        goalId: pendingWithdrawal.goalId,
        type: 'withdrawal',
        creditToMonthlyAllowance: addToMonthlyAllowance,
        amountMinorUnits: pendingWithdrawal.amountMinorUnits,
        date: defaultDate,
        note: taggedNote,
      });
      setPendingWithdrawal(null);
      setAmount('');
      setNote('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Savings withdrawal failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    const targetMinor = Math.round(Number(goalTarget) * 100);
    if (!goalName.trim() || !Number.isSafeInteger(targetMinor) || targetMinor <= 0) {
      setErrMsg('Goal name and positive target amount are required.');
      return;
    }
    setBusy(true);
    try {
      await onCreateGoal({ name: goalName.trim(), targetAmountMinor: targetMinor, currencyCode });
      setGoalName('');
      setGoalTarget('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to create savings goal');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {errMsg && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
          {errMsg}
        </div>
      )}

      <ThemeCard className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Savings Goals ({savingsGoals.filter((g) => g.status === 'active').length})</h4>
          <ThemeBadge tone="success">Real Accounting Ledger</ThemeBadge>
        </div>
        <form onSubmit={handleCreateGoal} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <ThemeInput
            placeholder="Goal name (e.g. Emergency laptop fund)"
            value={goalName}
            onChange={(e) => setGoalName(e.target.value)}
          />
          <ThemeInput
            type="number"
            step="0.01"
            placeholder={`Target (${currencyCode})`}
            value={goalTarget}
            onChange={(e) => setGoalTarget(e.target.value)}
          />
          <ThemeButton type="submit" variant="primary" size="sm" disabled={busy}>
            Add Savings Goal
          </ThemeButton>
        </form>
        {savingsGoals.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {savingsGoals.map((g) => {
              const pct = g.targetAmountMinor > 0 ? Math.min(100, Math.round((g.currentSavedMinor / g.targetAmountMinor) * 100)) : 0;
              const remaining = Math.max(0, g.targetAmountMinor - g.currentSavedMinor);
              return (
                <div key={g.id} className="p-3 rounded-lg bg-[var(--ff-surface-elevated)] space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[var(--ff-text-primary)]">
                      {g.name} {g.status === 'archived' ? '(Archived)' : ''}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <ThemeBadge tone="accent">{pct}%</ThemeBadge>
                      {g.status === 'active' && (
                        <ThemeButton size="sm" variant="secondary" onClick={() => void onArchiveGoal(g.id)}>
                          Archive
                        </ThemeButton>
                      )}
                    </div>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[var(--ff-surface-base)] overflow-hidden">
                    <div className="h-full bg-emerald-400" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex justify-between text-[var(--ff-text-secondary)]">
                    <span>Saved: {formatCurrency(g.currentSavedMinor, g.currencyCode)}</span>
                    <span>Target: {formatCurrency(g.targetAmountMinor, g.currencyCode)}</span>
                    <span>Left: {formatCurrency(remaining, g.currencyCode)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </ThemeCard>

      <ThemeCard className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Personal Savings (User-Controlled)</h4>
            <p className="text-xs text-[var(--ff-text-secondary)]">
              Carry Forward is NOT Savings. Unused budget stays available; Personal Savings only changes when you deliberately deposit or withdraw.
              {isAllowanceLinked ? ' Monthly Allowance Auto Savings Vault remains separate unless explicitly transferred.' : ''}
            </p>
          </div>
          <div className="text-lg font-extrabold text-emerald-400">
            {formatCurrency(savingsBalanceMinor, currencyCode)}
          </div>
        </div>

        {pendingWithdrawal && (
          <div
            role="dialog"
            aria-modal="true"
            className="p-3.5 rounded-xl bg-[var(--ff-surface-elevated)] border border-amber-500/40 space-y-2.5 text-xs"
          >
            <div className="flex items-center justify-between">
              <strong className="text-sm text-[var(--ff-text-primary)]">
                Withdraw {formatCurrency(pendingWithdrawal.amountMinorUnits, currencyCode)} from Personal Savings?
              </strong>
              <ThemeButton
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => setPendingWithdrawal(null)}
              >
                Close
              </ThemeButton>
            </div>
            <p className="text-[var(--ff-text-secondary)]">
              Would you like to add this withdrawn amount to Monthly Allowance?
            </p>
            <div className="flex flex-wrap gap-2">
              <ThemeButton
                type="button"
                size="sm"
                variant="primary"
                disabled={busy}
                onClick={() => void executeSavingsWithdrawal(true)}
              >
                YES — Add to Monthly Allowance
              </ThemeButton>
              <ThemeButton
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => void executeSavingsWithdrawal(false)}
              >
                NO — Withdraw Without Adding
              </ThemeButton>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
          <select
            value={type}
            onChange={(e) => setType(e.target.value as 'deposit' | 'withdrawal')}
            className="rounded-lg bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
          >
            <option value="deposit">Move Unspent → Savings</option>
            <option value="withdrawal">Withdraw from Savings</option>
          </select>
          {type === 'deposit' && (
            <select
              value={periodId}
              onChange={(e) => setPeriodId(e.target.value)}
              className="rounded-lg bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
            >
              {periods.map((p) => (
                <option key={p.monthKey} value={p.monthKey}>
                  From {p.monthKey}
                </option>
              ))}
            </select>
          )}
          <select
            value={selectedGoalId}
            onChange={(e) => setSelectedGoalId(e.target.value)}
            className="rounded-lg bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
          >
            <option value="">General Savings (No Goal)</option>
            {savingsGoals
              .filter((g) => g.status === 'active')
              .map((g) => (
                <option key={g.id} value={g.id}>
                  Goal: {g.name}
                </option>
              ))}
          </select>
          <ThemeInput
            type="number"
            step="0.01"
            placeholder={`Amount (${currencyCode})`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <ThemeInput placeholder="Reason / note" value={note} onChange={(e) => setNote(e.target.value)} />
          <ThemeButton type="submit" variant="primary" size="sm" disabled={busy}>
            {busy ? 'Saving...' : type === 'deposit' ? 'Deposit to Savings' : 'Withdraw Savings'}
          </ThemeButton>
        </form>

        {movements.length > 0 && (
          <div className="space-y-1 pt-2">
            {movements.map((m) => (
              <div key={m.id} className="flex items-center justify-between text-xs p-2 rounded bg-[var(--ff-surface-elevated)]">
                <span>
                  <ThemeBadge tone={m.type === 'deposit' ? 'success' : 'warning'}>{m.type}</ThemeBadge>{' '}
                  {formatCurrency(m.amountMinorUnits, m.currencyCode)} · {m.note}
                </span>
                <span className="text-[var(--ff-text-muted)]">{m.date}</span>
              </div>
            ))}
          </div>
        )}
      </ThemeCard>

      <ThemeCard className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Financial Reports</h4>
            <ThemeBadge tone={summary.reconciliationDiffMinor === 0 ? 'success' : 'danger'}>
              {summary.reconciliationDiffMinor === 0
                ? `Reconciled (${formatCurrency(0, currencyCode)} diff)`
                : `Diff: ${formatCurrency(summary.reconciliationDiffMinor, currencyCode)}`}
            </ThemeBadge>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['overall', 'monthly', 'yearly'] as ReportScope[]).map((scope) => (
              <ThemeButton
                key={scope}
                size="sm"
                variant={reportScope === scope ? 'primary' : 'secondary'}
                onClick={() => setReportScope(scope)}
              >
                {scope.charAt(0).toUpperCase() + scope.slice(1)}
              </ThemeButton>
            ))}
            <ThemeButton size="sm" variant="secondary" onClick={onExportCsv}>
              Export CSV
            </ThemeButton>
          </div>
        </div>

        {reportScope === 'overall' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
            <div className="p-3 rounded-lg bg-[var(--ff-surface-elevated)]">
              <div className="text-[var(--ff-text-secondary)]">Total Received</div>
              <div className="text-sm font-bold text-[var(--ff-text-primary)]">
                {formatCurrency(summary.totalReceivedMinor, currencyCode)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[var(--ff-surface-elevated)]">
              <div className="text-[var(--ff-text-secondary)]">One-Time Fees</div>
              <div className="text-sm font-bold text-[var(--ff-text-primary)]">
                {formatCurrency(summary.totalOneTimeExpensesMinor, currencyCode)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[var(--ff-surface-elevated)]">
              <div className="text-[var(--ff-text-secondary)]">Regular Expenses</div>
              <div className="text-sm font-bold text-rose-400">
                {formatCurrency(summary.totalRegularExpensesMinor, currencyCode)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[var(--ff-surface-elevated)]">
              <div className="text-[var(--ff-text-secondary)]">Savings Balance</div>
              <div className="text-sm font-bold text-emerald-400">
                {formatCurrency(summary.savingsBalanceMinor, currencyCode)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[var(--ff-surface-elevated)]">
              <div className="text-[var(--ff-text-secondary)]">Total Remaining</div>
              <div className="text-sm font-bold text-cyan-400">
                {formatCurrency(summary.totalRemainingMoneyMinor, currencyCode)}
              </div>
            </div>
          </div>
        )}

        {reportScope === 'monthly' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[var(--ff-text-secondary)] border-b border-[var(--ff-border-color)]">
                <tr>
                  <th className="py-2 pr-3">Month</th>
                  <th className="py-2 pr-3">Base</th>
                  <th className="py-2 pr-3">Carry Forward</th>
                  <th className="py-2 pr-3">Available</th>
                  <th className="py-2 pr-3">Expenses</th>
                  <th className="py-2 pr-3">Savings Out</th>
                  <th className="py-2">Remaining</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ff-border-color)]">
                {periods.map((p) => (
                  <tr key={p.monthKey}>
                    <td className="py-1.5 pr-3 font-semibold">{p.monthKey}</td>
                    <td className="py-1.5 pr-3">{formatCurrency(p.fundedAllocationMinor, currencyCode)}</td>
                    <td className="py-1.5 pr-3 text-cyan-400">+{formatCurrency(p.beginningCarryForwardMinor, currencyCode)}</td>
                    <td className="py-1.5 pr-3">{formatCurrency(computePeriodSpendable(p), currencyCode)}</td>
                    <td className="py-1.5 pr-3 text-rose-400">{formatCurrency(p.expensesTotalMinor, currencyCode)}</td>
                    <td className="py-1.5 pr-3">{formatCurrency(p.savingsTransfersOutMinor, currencyCode)}</td>
                    <td className="py-1.5 font-semibold text-emerald-400">
                      {formatCurrency(computePeriodUnspent(p), currencyCode)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {reportScope === 'yearly' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[var(--ff-text-secondary)] border-b border-[var(--ff-border-color)]">
                <tr>
                  <th className="py-2 pr-3">Year</th>
                  <th className="py-2 pr-3">Months</th>
                  <th className="py-2 pr-3">Total Funded</th>
                  <th className="py-2 pr-3">Total Expenses</th>
                  <th className="py-2 pr-3">Savings Out</th>
                  <th className="py-2">Net Remaining</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ff-border-color)]">
                {yearlyRows.map((y) => (
                  <tr key={y.year}>
                    <td className="py-1.5 pr-3 font-semibold">{y.year}</td>
                    <td className="py-1.5 pr-3">{y.monthCount}</td>
                    <td className="py-1.5 pr-3">{formatCurrency(y.fundedMinor, currencyCode)}</td>
                    <td className="py-1.5 pr-3 text-rose-400">{formatCurrency(y.expensesMinor, currencyCode)}</td>
                    <td className="py-1.5 pr-3">{formatCurrency(y.savingsOutMinor, currencyCode)}</td>
                    <td className="py-1.5 font-semibold text-emerald-400">
                      {formatCurrency(y.netRemainingMinor, currencyCode)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {categoryBreakdown.length > 0 && (
          <div className="pt-3 border-t border-[var(--ff-border-color)] space-y-2">
            <div className="text-xs font-bold text-[var(--ff-text-primary)]">Category-Wise Expense Breakdown</div>
            <div className="space-y-1.5">
              {categoryBreakdown.map((cat) => (
                <div key={cat.categoryName} className="space-y-0.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[var(--ff-text-primary)]">
                      {cat.categoryName} ({cat.count})
                    </span>
                    <span className="font-semibold text-[var(--ff-text-secondary)]">
                      {formatCurrency(cat.totalMinor, currencyCode)} ({cat.percent}%)
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[var(--ff-surface-elevated)] overflow-hidden">
                    <div className="h-full bg-cyan-400" style={{ width: `${cat.percent}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </ThemeCard>

      <ThemeCard className="p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
            Complete Transaction History ({timeline.length})
          </h4>
          <div className="flex flex-wrap gap-1">
            {(['all', 'receipt', 'expense', 'transfer', 'savings'] as TxFilter[]).map((f) => (
              <ThemeButton
                key={f}
                size="sm"
                variant={txFilter === f ? 'primary' : 'secondary'}
                onClick={() => setTxFilter(f)}
              >
                {f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1) + 's'}
              </ThemeButton>
            ))}
          </div>
        </div>
        {timeline.length === 0 ? (
          <p className="text-xs text-[var(--ff-text-muted)]">No transactions recorded for this filter.</p>
        ) : (
          <div className="space-y-1.5 max-h-64 overflow-y-auto">
            {timeline.map((tx) => (
              <div
                key={tx.id}
                className="flex flex-wrap items-center justify-between gap-2 text-xs p-2 rounded bg-[var(--ff-surface-elevated)]"
              >
                <div className="flex items-center gap-2">
                  <ThemeBadge tone={tx.tone}>{tx.kind}</ThemeBadge>
                  <span className="font-semibold text-[var(--ff-text-primary)]">{tx.title}</span>
                  <span className="text-[var(--ff-text-secondary)]">· {tx.detail}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-bold text-[var(--ff-text-primary)]">
                    {formatCurrency(tx.amountMinor, currencyCode)}
                  </span>
                  <span className="text-[var(--ff-text-muted)]">{tx.date}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </ThemeCard>

      <ThemeCard className="p-4 space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Audit History ({auditEvents.length})</h4>
        </div>
        <div className="space-y-1 max-h-52 overflow-y-auto">
          {auditEvents.length === 0 ? (
            <div className="text-xs text-[var(--ff-text-secondary)]">No audit events recorded yet.</div>
          ) : (
            auditEvents.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between gap-2 text-xs p-2 rounded bg-[var(--ff-surface-elevated)]">
                <span className="text-[var(--ff-text-primary)]">{ev.summary}</span>
                <span className="text-[var(--ff-text-muted)] shrink-0">{ev.createdAt.slice(0, 16).replace('T', ' ')}</span>
              </div>
            ))
          )}
        </div>
      </ThemeCard>
    </div>
  );
};
