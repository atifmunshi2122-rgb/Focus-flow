import React, { useMemo, useState } from 'react';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../../ui/ThemePrimitives.tsx';
import { formatCurrency } from '../../../lib/currency.ts';
import {
  computePeriodCommitmentBreakdown,
  computePeriodSpendable,
  computePeriodUnspent,
  evaluateBudgetThreshold,
} from '../../../lib/studentBudgetEngine.ts';
import type { CurrencyCode } from '../../../types/index.ts';
import type {
  StudentBudgetPeriod,
  StudentExpense,
  StudentFixedCommitment,
} from '../../../types/studentBudget.ts';

interface Props {
  currencyCode: CurrencyCode;
  periods: StudentBudgetPeriod[];
  expenses: StudentExpense[];
  commitments?: StudentFixedCommitment[];
  currentMonthKey: string;
  defaultDate: string;
  onRecordExpense: (
    monthKey: string,
    payload: {
      date: string;
      amountMinorUnits: number;
      currencyCode: CurrencyCode;
      categoryName: string;
      description: string;
      useEmergencyReserve?: boolean;
    }
  ) => Promise<void>;
  onUpdateExpense: (
    expenseId: string,
    payload: {
      amountMinorUnits?: number;
      categoryName?: string;
      description?: string;
      date?: string;
      notes?: string;
    }
  ) => Promise<void>;
  onReverseExpense: (expenseId: string, reason: string) => Promise<void>;
  onApproveTransfer: (payload: {
    fromMonthKey: string;
    toMonthKey: string;
    amountMinorUnits: number;
    reason: string;
  }) => Promise<void>;
  onClosePeriod: (monthKey: string, carryForwardUnspent: boolean) => Promise<void>;
  onReopenPeriod: (monthKey: string, reason: string) => Promise<void>;
}

export const PeriodsAndExpensesPanel: React.FC<Props> = ({
  currencyCode,
  periods,
  expenses,
  commitments = [],
  currentMonthKey,
  defaultDate,
  onRecordExpense,
  onUpdateExpense,
  onReverseExpense,
  onApproveTransfer,
  onClosePeriod,
  onReopenPeriod,
}) => {
  const [expDate, setExpDate] = useState(defaultDate);
  const [expMonth, setExpMonth] = useState(defaultMonthFromDate(defaultDate, currentMonthKey));
  const [expAmount, setExpAmount] = useState('');
  const [expCat, setExpCat] = useState('Food & Groceries');
  const [customCategories, setCustomCategories] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('ff_student_custom_categories');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [showCustomCatInput, setShowCustomCatInput] = useState(false);
  const [newCustomCat, setNewCustomCat] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editCat, setEditCat] = useState('');
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [pendingEmergencyConfirm, setPendingEmergencyConfirm] = useState(false);

  const [trfFrom, setTrfFrom] = useState('');
  const [trfTo, setTrfTo] = useState(currentMonthKey);
  const [trfAmount, setTrfAmount] = useState('');
  const [trfReason, setTrfReason] = useState('');
  const [confirmTransferOpen, setConfirmTransferOpen] = useState(false);

  const availableCategories = useMemo(() => {
    const presets = [
      'Food & Groceries',
      'Hostel & Rent',
      'Books & Supplies',
      'Transport',
      'Utilities',
      'Health',
      'Entertainment',
      'Other',
    ];
    const fromExpenses = expenses.map((e) => e.categoryName).filter(Boolean);
    return Array.from(new Set([...presets, ...customCategories, ...fromExpenses, expCat].filter(Boolean)));
  }, [customCategories, expenses, expCat]);

  const targetPeriod = periods.find((p) => p.monthKey === expMonth) ?? null;
  const targetSpendable = targetPeriod ? computePeriodSpendable(targetPeriod) : 0;
  const targetSpent = targetPeriod?.expensesTotalMinor ?? 0;
  const targetUnspent = targetPeriod ? computePeriodUnspent(targetPeriod) : 0;
  const enteredMinor = Math.round(Number(expAmount) * 100);
  const projectedSpent = targetSpent + (Number.isFinite(enteredMinor) && enteredMinor > 0 ? enteredMinor : 0);
  const projectedThreshold = evaluateBudgetThreshold(targetSpendable, projectedSpent);
  const currentThreshold = evaluateBudgetThreshold(targetSpendable, targetSpent);
  const wouldOverspend =
    Number.isFinite(enteredMinor) && enteredMinor > 0 && targetUnspent - enteredMinor < 0;

  const futureFundedPeriods = useMemo(
    () => periods.filter((p) => p.monthKey > currentMonthKey && computePeriodUnspent(p) > 0 && p.status !== 'closed'),
    [periods, currentMonthKey]
  );

  const submitExpense = async (useEmergencyReserve = false) => {
    setErrMsg(null);
    if (!Number.isSafeInteger(enteredMinor) || enteredMinor <= 0) {
      setErrMsg('Expense amount must be positive.');
      return;
    }
    if (!expDesc.trim()) {
      setErrMsg('Description is required.');
      return;
    }
    setBusy(true);
    try {
      await onRecordExpense(expMonth, {
        date: expDate,
        amountMinorUnits: enteredMinor,
        currencyCode,
        categoryName: expCat.trim() || 'General',
        description: expDesc.trim(),
        ...(useEmergencyReserve ? { useEmergencyReserve: true } : {}),
      });
      setExpAmount('');
      setExpDesc('');
      setPendingEmergencyConfirm(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to log expense';
      if (msg.toLowerCase().includes('emergency reserve')) {
        setPendingEmergencyConfirm(true);
      } else {
        setErrMsg(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLogExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitExpense(false);
  };

  const handleTransfer = async () => {
    setErrMsg(null);
    const minor = Math.round(Number(trfAmount) * 100);
    if (!trfFrom || !trfTo || !Number.isSafeInteger(minor) || minor <= 0 || !trfReason.trim()) {
      setErrMsg('Source month, destination month, positive amount, and reason are required.');
      return;
    }
    setBusy(true);
    try {
      await onApproveTransfer({
        fromMonthKey: trfFrom,
        toMonthKey: trfTo,
        amountMinorUnits: minor,
        reason: trfReason.trim(),
      });
      setTrfAmount('');
      setTrfReason('');
      setConfirmTransferOpen(false);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Transfer failed');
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ThemeCard className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Log Student Expense</h4>
            <ThemeBadge tone="neutral">Separate from main Finance ledger</ThemeBadge>
          </div>
          <form onSubmit={handleLogExpense} className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-[var(--ff-text-secondary)]">
                Date
                <ThemeInput
                  type="date"
                  value={expDate}
                  onChange={(e) => {
                    setExpDate(e.target.value);
                    if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) {
                      setExpMonth(e.target.value.slice(0, 7));
                    }
                  }}
                />
              </label>
              <label className="text-xs text-[var(--ff-text-secondary)]">
                Period Month
                <ThemeInput
                  type="month"
                  value={expMonth}
                  onChange={(e) => setExpMonth(e.target.value)}
                />
              </label>
              <label className="text-xs text-[var(--ff-text-secondary)]">
                Amount ({currencyCode})
                <ThemeInput
                  type="number"
                  step="0.01"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                />
              </label>
              <label className="text-xs text-[var(--ff-text-secondary)]">
                Category
                <select
                  value={showCustomCatInput ? '__custom__' : expCat}
                  onChange={(e) => {
                    if (e.target.value === '__custom__') {
                      setShowCustomCatInput(true);
                    } else {
                      setShowCustomCatInput(false);
                      setExpCat(e.target.value);
                    }
                  }}
                  className="mt-1 w-full rounded-lg bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                >
                  {availableCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                  <option value="__custom__">+ Custom Category...</option>
                </select>
              </label>
            </div>
            {showCustomCatInput && (
              <div className="flex gap-2 items-center">
                <ThemeInput
                  placeholder="New category name (e.g. Lab Fees)"
                  value={newCustomCat}
                  onChange={(e) => setNewCustomCat(e.target.value)}
                />
                <ThemeButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const trimmed = newCustomCat.trim();
                    if (!trimmed) return;
                    const next = Array.from(new Set([...customCategories, trimmed]));
                    setCustomCategories(next);
                    try {
                      localStorage.setItem('ff_student_custom_categories', JSON.stringify(next));
                    } catch {
                      // ignore storage quota
                    }
                    setExpCat(trimmed);
                    setNewCustomCat('');
                    setShowCustomCatInput(false);
                  }}
                >
                  Add Category
                </ThemeButton>
              </div>
            )}
            <ThemeInput
              placeholder="Description (e.g. Weekly groceries)"
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
            />
            {currentThreshold.level === 'warning_80' && !wouldOverspend && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
                80% Budget Warning: {expMonth} is at {currentThreshold.usagePercent}% of its available budget.
              </div>
            )}
            {(wouldOverspend || projectedThreshold.level === 'overspent_100') && (
              <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                100% Overspending Alert: This expense exceeds {expMonth} available unspent balance (
                {formatCurrency(targetUnspent, currencyCode)}). Future-month allocations remain protected unless you approve a transfer.
              </div>
            )}
            {!wouldOverspend && projectedThreshold.level === 'warning_80' && currentThreshold.level === 'ok' && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
                80% Budget Warning: Logging this expense will bring {expMonth} to {projectedThreshold.usagePercent}% used.
              </div>
            )}
            <ThemeButton type="submit" variant="primary" size="sm" disabled={busy}>
              {busy ? 'Saving...' : 'Record Student Expense'}
            </ThemeButton>
            {pendingEmergencyConfirm && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-2 text-xs">
                <p className="text-amber-200">
                  This expense dips into your Emergency Reserve. Confirm using reserved funds?
                </p>
                <div className="flex gap-2">
                  <ThemeButton type="button" size="sm" variant="primary" disabled={busy} onClick={() => void submitExpense(true)}>
                    Confirm Emergency Use
                  </ThemeButton>
                  <ThemeButton type="button" size="sm" variant="secondary" onClick={() => setPendingEmergencyConfirm(false)}>
                    Cancel
                  </ThemeButton>
                </div>
              </div>
            )}
          </form>
        </ThemeCard>

        <ThemeCard className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Protected Future Funds Transfer</h4>
            <ThemeBadge tone="warning">Requires Explicit Approval</ThemeBadge>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-[var(--ff-text-secondary)]">
              From Protected Month
              <select
                value={trfFrom}
                onChange={(e) => setTrfFrom(e.target.value)}
                className="mt-1 w-full rounded-lg bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
              >
                <option value="">Select source month</option>
                {futureFundedPeriods.map((p) => (
                  <option key={p.monthKey} value={p.monthKey}>
                    {p.monthKey} ({formatCurrency(computePeriodUnspent(p), currencyCode)} avail)
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-[var(--ff-text-secondary)]">
              To Destination Month
              <ThemeInput type="month" value={trfTo} onChange={(e) => setTrfTo(e.target.value)} />
            </label>
            <label className="text-xs text-[var(--ff-text-secondary)]">
              Amount ({currencyCode})
              <ThemeInput type="number" step="0.01" value={trfAmount} onChange={(e) => setTrfAmount(e.target.value)} />
            </label>
            <label className="text-xs text-[var(--ff-text-secondary)]">
              Reason
              <ThemeInput placeholder="Why release protected funds?" value={trfReason} onChange={(e) => setTrfReason(e.target.value)} />
            </label>
          </div>

          {!confirmTransferOpen ? (
            <ThemeButton
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setConfirmTransferOpen(true)}
              disabled={!trfFrom || !trfAmount}
            >
              Review Cross-Period Transfer
            </ThemeButton>
          ) : (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-2 text-xs">
              <p className="text-amber-200">
                Confirm debiting <strong>{trfFrom}</strong> and crediting <strong>{trfTo}</strong> by{' '}
                <strong>{trfAmount} {currencyCode}</strong>?
              </p>
              <div className="flex gap-2">
                <ThemeButton size="sm" variant="primary" onClick={handleTransfer} disabled={busy}>
                  Confirm Transfer
                </ThemeButton>
                <ThemeButton size="sm" variant="secondary" onClick={() => setConfirmTransferOpen(false)}>
                  Cancel
                </ThemeButton>
              </div>
            </div>
          )}
        </ThemeCard>
      </div>

      <ThemeCard className="p-4 space-y-3">
        <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Monthly Periods & Reconciliation</h4>
        {periods.length === 0 ? (
          <p className="text-xs text-[var(--ff-text-muted)]">No funded periods yet. Record an actual receipt first.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[var(--ff-text-secondary)] border-b border-[var(--ff-border-color)]">
                <tr>
                  <th className="py-2 pr-3">Month</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Base Budget</th>
                  <th className="py-2 pr-3">Carry Forward</th>
                  <th className="py-2 pr-3">Available</th>
                  <th className="py-2 pr-3">Reserved</th>
                  <th className="py-2 pr-3">Expenses</th>
                  <th className="py-2 pr-3">Flexible</th>
                  <th className="py-2 pr-3">Savings Out</th>
                  <th className="py-2 pr-3">Remaining</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ff-border-color)]">
                {periods.map((p) => {
                  const breakdown = computePeriodCommitmentBreakdown({
                    period: p,
                    expenses,
                    commitments,
                  });
                  const available = breakdown.totalAvailableMinor;
                  const unspent = breakdown.remainingBalanceMinor;
                  const threshold = evaluateBudgetThreshold(available, p.expensesTotalMinor);
                  const isFuture = p.monthKey > currentMonthKey;
                  return (
                    <tr key={p.monthKey}>
                      <td className="py-2 pr-3 font-semibold">{p.monthKey}</td>
                      <td className="py-2 pr-3">
                        <div className="flex flex-wrap gap-1">
                          <ThemeBadge tone={p.status === 'closed' ? 'neutral' : isFuture ? 'accent' : 'success'}>
                            {p.status === 'closed' ? 'Closed' : isFuture ? 'Auto Carry-Forward' : 'Active'}
                          </ThemeBadge>
                          {threshold.level === 'overspent_100' && (
                            <ThemeBadge tone="danger">100%+ Overspent</ThemeBadge>
                          )}
                          {threshold.level === 'budget_100' && (
                            <ThemeBadge tone="warning">100% Used</ThemeBadge>
                          )}
                          {threshold.level === 'warning_80' && (
                            <ThemeBadge tone="warning">80%+ Used</ThemeBadge>
                          )}
                        </div>
                      </td>
                      <td className="py-2 pr-3">{formatCurrency(p.fundedAllocationMinor, currencyCode)}</td>
                      <td className="py-2 pr-3 text-cyan-400">+{formatCurrency(p.beginningCarryForwardMinor, currencyCode)}</td>
                      <td className="py-2 pr-3 font-semibold">{formatCurrency(available, currencyCode)}</td>
                      <td className="py-2 pr-3 text-amber-300">{formatCurrency(breakdown.unpaidCommitmentReserveMinor, currencyCode)}</td>
                      <td className="py-2 pr-3 text-rose-400">{formatCurrency(p.expensesTotalMinor, currencyCode)}</td>
                      <td className="py-2 pr-3 text-cyan-300">{formatCurrency(breakdown.flexibleSpendingAvailableMinor, currencyCode)}</td>
                      <td className="py-2 pr-3">{formatCurrency(p.savingsTransfersOutMinor, currencyCode)}</td>
                      <td className={`py-2 pr-3 font-semibold ${unspent < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {formatCurrency(unspent, currencyCode)}
                      </td>
                      <td className="py-2">
                        {p.status !== 'closed' ? (
                          <div className="flex gap-1">
                            <ThemeButton
                              size="sm"
                              variant="secondary"
                              onClick={() => void onClosePeriod(p.monthKey, unspent > 0)}
                            >
                              {unspent > 0 ? 'Close + Carry' : 'Close'}
                            </ThemeButton>
                          </div>
                        ) : (
                          <ThemeButton
                            size="sm"
                            variant="secondary"
                            onClick={() => void onReopenPeriod(p.monthKey, 'Owner requested adjustment')}
                          >
                            Reopen
                          </ThemeButton>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </ThemeCard>

      <ThemeCard className="p-4 space-y-2">
        <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Student Expenses ({expenses.length})</h4>
        {expenses.length === 0 ? (
          <p className="text-xs text-[var(--ff-text-muted)]">No expenses logged for this student yet.</p>
        ) : (
          <div className="space-y-1.5">
            {expenses.map((exp) => (
              <div
                key={exp.id}
                className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--ff-surface-elevated)] text-xs"
              >
                {editingExpenseId === exp.id ? (
                  <div className="flex flex-wrap items-center gap-2 w-full">
                    <ThemeInput
                      type="number"
                      step="0.01"
                      value={editAmount}
                      onChange={(e) => setEditAmount(e.target.value)}
                      className="w-28"
                    />
                    <ThemeInput
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      className="flex-1 min-w-[140px]"
                    />
                    <ThemeInput
                      value={editCat}
                      onChange={(e) => setEditCat(e.target.value)}
                      className="w-32"
                    />
                    <ThemeButton
                      size="sm"
                      variant="primary"
                      disabled={busy}
                      onClick={async () => {
                        const minor = Math.round(Number(editAmount) * 100);
                        if (!Number.isSafeInteger(minor) || minor <= 0 || !editDesc.trim()) {
                          setErrMsg('Valid amount and description are required.');
                          return;
                        }
                        setBusy(true);
                        try {
                          await onUpdateExpense(exp.id, {
                            amountMinorUnits: minor,
                            description: editDesc.trim(),
                            categoryName: editCat.trim() || exp.categoryName,
                          });
                          setEditingExpenseId(null);
                        } catch (err) {
                          setErrMsg(err instanceof Error ? err.message : 'Failed to update expense');
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Save
                    </ThemeButton>
                    <ThemeButton size="sm" variant="secondary" onClick={() => setEditingExpenseId(null)}>
                      Cancel
                    </ThemeButton>
                  </div>
                ) : (
                  <>
                    <div className={exp.reversedAt ? 'line-through opacity-60' : ''}>
                      <span className="font-semibold text-[var(--ff-text-primary)]">
                        {formatCurrency(exp.amountMinorUnits, exp.currencyCode)}
                      </span>{' '}
                      · {exp.description} ({exp.categoryName}) · {exp.date} [{exp.periodId}]
                    </div>
                    {!exp.reversedAt ? (
                      <div className="flex gap-1.5">
                        <ThemeButton
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setEditingExpenseId(exp.id);
                            setEditAmount(String(exp.amountMinorUnits / 100));
                            setEditDesc(exp.description);
                            setEditCat(exp.categoryName);
                          }}
                        >
                          Edit
                        </ThemeButton>
                        <ThemeButton
                          size="sm"
                          variant="secondary"
                          onClick={() => void onReverseExpense(exp.id, 'Owner reversal')}
                        >
                          Reverse
                        </ThemeButton>
                      </div>
                    ) : (
                      <ThemeBadge tone="neutral">Reversed</ThemeBadge>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </ThemeCard>
    </div>
  );
};

function defaultMonthFromDate(dateStr: string, fallback: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr.slice(0, 7) : fallback;
}
