import React, { useMemo, useState } from 'react';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../../ui/ThemePrimitives.tsx';
import { formatCurrency } from '../../../lib/currency.ts';
import { computePeriodSpendable, computePeriodUnspent } from '../../../lib/studentBudgetEngine.ts';
import type { CurrencyCode } from '../../../types/index.ts';
import type { StudentBudgetPeriod, StudentExpense } from '../../../types/studentBudget.ts';

interface Props {
  currencyCode: CurrencyCode;
  periods: StudentBudgetPeriod[];
  expenses: StudentExpense[];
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
  currentMonthKey,
  defaultDate,
  onRecordExpense,
  onReverseExpense,
  onApproveTransfer,
  onClosePeriod,
  onReopenPeriod,
}) => {
  const [expDate, setExpDate] = useState(defaultDate);
  const [expMonth, setExpMonth] = useState(defaultMonthFromDate(defaultDate, currentMonthKey));
  const [expAmount, setExpAmount] = useState('');
  const [expCat, setExpCat] = useState('Food & Groceries');
  const [expDesc, setExpDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const [trfFrom, setTrfFrom] = useState('');
  const [trfTo, setTrfTo] = useState(currentMonthKey);
  const [trfAmount, setTrfAmount] = useState('');
  const [trfReason, setTrfReason] = useState('');
  const [confirmTransferOpen, setConfirmTransferOpen] = useState(false);

  const targetPeriod = periods.find((p) => p.monthKey === expMonth) ?? null;
  const targetUnspent = targetPeriod ? computePeriodUnspent(targetPeriod) : 0;
  const enteredMinor = Math.round(Number(expAmount) * 100);
  const wouldOverspend =
    Number.isFinite(enteredMinor) && enteredMinor > 0 && targetUnspent - enteredMinor < 0;

  const futureFundedPeriods = useMemo(
    () => periods.filter((p) => p.monthKey > currentMonthKey && computePeriodUnspent(p) > 0 && p.status !== 'closed'),
    [periods, currentMonthKey]
  );

  const handleLogExpense = async (e: React.FormEvent) => {
    e.preventDefault();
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
      });
      setExpAmount('');
      setExpDesc('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to log expense');
    } finally {
      setBusy(false);
    }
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
                <ThemeInput value={expCat} onChange={(e) => setExpCat(e.target.value)} />
              </label>
            </div>
            <ThemeInput
              placeholder="Description (e.g. Weekly groceries)"
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
            />
            {wouldOverspend && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
                Warning: This expense exceeds {expMonth} available unspent balance (
                {formatCurrency(targetUnspent / 100, currencyCode)}). Future-month allocations remain protected unless you approve a transfer.
              </div>
            )}
            <ThemeButton type="submit" variant="primary" size="sm" disabled={busy}>
              {busy ? 'Saving...' : 'Record Student Expense'}
            </ThemeButton>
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
                    {p.monthKey} ({formatCurrency(computePeriodUnspent(p) / 100, currencyCode)} avail)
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
                  <th className="py-2 pr-3">Funded</th>
                  <th className="py-2 pr-3">Carry-In</th>
                  <th className="py-2 pr-3">Transfers</th>
                  <th className="py-2 pr-3">Spent</th>
                  <th className="py-2 pr-3">Savings Out</th>
                  <th className="py-2 pr-3">Unspent</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ff-border-color)]">
                {periods.map((p) => {
                  const unspent = computePeriodUnspent(p);
                  const isFuture = p.monthKey > currentMonthKey;
                  return (
                    <tr key={p.monthKey}>
                      <td className="py-2 pr-3 font-semibold">{p.monthKey}</td>
                      <td className="py-2 pr-3">
                        <ThemeBadge tone={p.status === 'closed' ? 'neutral' : isFuture ? 'accent' : 'success'}>
                          {p.status === 'closed' ? 'Closed' : isFuture ? 'Protected Future' : 'Active'}
                        </ThemeBadge>
                      </td>
                      <td className="py-2 pr-3">{formatCurrency(p.fundedAllocationMinor / 100, currencyCode)}</td>
                      <td className="py-2 pr-3">{formatCurrency(p.beginningCarryForwardMinor / 100, currencyCode)}</td>
                      <td className="py-2 pr-3">
                        +{formatCurrency(p.approvedTransfersInMinor / 100, currencyCode)} / -
                        {formatCurrency(p.approvedTransfersOutMinor / 100, currencyCode)}
                      </td>
                      <td className="py-2 pr-3">{formatCurrency(p.expensesTotalMinor / 100, currencyCode)}</td>
                      <td className="py-2 pr-3">{formatCurrency(p.savingsTransfersOutMinor / 100, currencyCode)}</td>
                      <td className={`py-2 pr-3 font-semibold ${unspent < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {formatCurrency(unspent / 100, currencyCode)}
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
                className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--ff-surface-elevated)] text-xs"
              >
                <div className={exp.reversedAt ? 'line-through opacity-60' : ''}>
                  <span className="font-semibold text-[var(--ff-text-primary)]">
                    {formatCurrency(exp.amountMinorUnits / 100, exp.currencyCode)}
                  </span>{' '}
                  · {exp.description} ({exp.categoryName}) · {exp.date} [{exp.periodId}]
                </div>
                {!exp.reversedAt ? (
                  <ThemeButton
                    size="sm"
                    variant="secondary"
                    onClick={() => void onReverseExpense(exp.id, 'Owner reversal')}
                  >
                    Reverse
                  </ThemeButton>
                ) : (
                  <ThemeBadge tone="neutral">Reversed</ThemeBadge>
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
