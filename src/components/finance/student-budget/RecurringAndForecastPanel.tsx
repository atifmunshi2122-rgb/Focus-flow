import React, { useState } from 'react';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../../ui/ThemePrimitives.tsx';
import { formatCurrency } from '../../../lib/currency.ts';
import type { CurrencyCode } from '../../../types/index.ts';
import type {
  RecurringExpenseFrequency,
  RecurringExpenseRule,
  StudentDashboardSummary,
  StudentForecast,
} from '../../../types/studentBudget.ts';

interface Props {
  currencyCode: CurrencyCode;
  summary: StudentDashboardSummary;
  forecast: StudentForecast;
  recurringRules: RecurringExpenseRule[];
  defaultDate: string;
  onCreateRecurring: (payload: {
    title: string;
    categoryName: string;
    amountMinor: number;
    currencyCode: CurrencyCode;
    frequency: RecurringExpenseFrequency;
    intervalDays?: number;
    startDate: string;
    endDate?: string | null;
  }) => Promise<void>;
  onUpdateRecurring: (
    ruleId: string,
    payload: { status?: 'active' | 'paused'; amountMinor?: number }
  ) => Promise<void>;
  onConfirmRecurring: (
    ruleId: string,
    payload?: { dueDate?: string; useEmergencyReserve?: boolean }
  ) => Promise<void>;
  onSetEmergencyReserve: (amountMinor: number) => Promise<void>;
}

export const RecurringAndForecastPanel: React.FC<Props> = ({
  currencyCode,
  summary,
  forecast,
  recurringRules,
  defaultDate,
  onCreateRecurring,
  onUpdateRecurring,
  onConfirmRecurring,
  onSetEmergencyReserve,
}) => {
  const [title, setTitle] = useState('');
  const [categoryName, setCategoryName] = useState('Hostel & Rent');
  const [amount, setAmount] = useState('');
  const [frequency, setFrequency] = useState<RecurringExpenseFrequency>('monthly');
  const [intervalDays, setIntervalDays] = useState('30');
  const [startDate, setStartDate] = useState(defaultDate);
  const [endDate, setEndDate] = useState('');
  const [reserveInput, setReserveInput] = useState(String((summary.emergencyReserveMinor ?? 0) / 100));
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [pendingReserveConfirmRuleId, setPendingReserveConfirmRuleId] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    const minor = Math.round(Number(amount) * 100);
    if (!title.trim() || !Number.isSafeInteger(minor) || minor <= 0) {
      setErrMsg('Title and positive amount are required.');
      return;
    }
    setBusy(true);
    try {
      await onCreateRecurring({
        title: title.trim(),
        categoryName: categoryName.trim() || 'Other',
        amountMinor: minor,
        currencyCode,
        frequency,
        ...(frequency === 'custom' ? { intervalDays: Math.max(1, Number(intervalDays) || 30) } : {}),
        startDate,
        endDate: endDate.trim() || null,
      });
      setTitle('');
      setAmount('');
      setEndDate('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to create recurring rule');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveReserve = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    const minor = Math.round(Number(reserveInput) * 100);
    if (!Number.isSafeInteger(minor) || minor < 0) {
      setErrMsg('Emergency reserve must be zero or positive.');
      return;
    }
    setBusy(true);
    try {
      await onSetEmergencyReserve(minor);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to update emergency reserve');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async (rule: RecurringExpenseRule, useEmergencyReserve = false) => {
    setErrMsg(null);
    setBusy(true);
    try {
      await onConfirmRecurring(rule.id, {
        dueDate: rule.nextDueDate,
        ...(useEmergencyReserve ? { useEmergencyReserve: true } : {}),
      });
      setPendingReserveConfirmRuleId(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to confirm recurring expense';
      if (msg.toLowerCase().includes('emergency reserve')) {
        setPendingReserveConfirmRuleId(rule.id);
      } else {
        setErrMsg(msg);
      }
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
          <div>
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Money Forecast (Estimate Only)</h4>
            <p className="text-xs text-[var(--ff-text-secondary)]">
              {forecast.confidenceReason}
            </p>
          </div>
          <ThemeBadge tone={forecast.hasSufficientHistory ? 'info' : 'warning'}>
            {forecast.hasSufficientHistory
              ? `${forecast.confidence.toUpperCase()} CONFIDENCE`
              : 'Insufficient History'}
          </ThemeBadge>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          <div className="p-3 rounded-lg bg-[var(--ff-surface-elevated)]">
            <div className="text-[var(--ff-text-secondary)]">Avg Daily Variable Spend</div>
            <div className="text-sm font-bold text-[var(--ff-text-primary)]">
              {formatCurrency(forecast.averageDailySpendingMinor, currencyCode)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--ff-surface-elevated)]">
            <div className="text-[var(--ff-text-secondary)]">
              {forecast.hasSufficientHistory ? 'Projected Monthly Spend' : 'Spent So Far'}
            </div>
            <div className="text-sm font-bold text-[var(--ff-text-primary)]">
              {formatCurrency(forecast.averageMonthlySpendingMinor, currencyCode)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--ff-surface-elevated)]">
            <div className="text-[var(--ff-text-secondary)]">Overall Student Budget Runway</div>
            <div className="text-sm font-bold text-cyan-400">
              {!forecast.hasSufficientHistory
                ? 'Insufficient history'
                : forecast.estimatedRemainingDays === null
                  ? 'No variable spend'
                  : `${forecast.estimatedRemainingDays} days`}
            </div>
            <div className="text-[10px] text-[var(--ff-text-muted)] mt-0.5">
              Uses overall spendable Student Budget ({formatCurrency(forecast.activeSpendableTotalMinor, currencyCode)}).
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--ff-surface-elevated)]">
            <div className="text-[var(--ff-text-secondary)]">Projected Month-End</div>
            <div className={`text-sm font-bold ${forecast.projectedEndOfMonthBalanceMinor < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
              {formatCurrency(forecast.projectedEndOfMonthBalanceMinor, currencyCode)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--ff-surface-elevated)]">
            <div className="text-[var(--ff-text-secondary)]">Projected Duration End</div>
            <div className={`text-sm font-bold ${forecast.projectedFullDurationRemainingMinor < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
              {formatCurrency(forecast.projectedFullDurationRemainingMinor, currencyCode)}
            </div>
          </div>
        </div>
      </ThemeCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ThemeCard className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Emergency Reserve</h4>
            <ThemeBadge tone="warning">Part of Existing Cash</ThemeBadge>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="p-2.5 rounded-lg bg-[var(--ff-surface-elevated)]">
              <div className="text-[var(--ff-text-secondary)]">Total Available</div>
              <div className="font-bold text-[var(--ff-text-primary)]">
                {formatCurrency(summary.totalRemainingMoneyMinor, currencyCode)}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--ff-surface-elevated)]">
              <div className="text-[var(--ff-text-secondary)]">Reserved</div>
              <div className="font-bold text-amber-400">
                {formatCurrency(summary.emergencyReserveMinor, currencyCode)}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--ff-surface-elevated)]">
              <div className="text-[var(--ff-text-secondary)]">Spendable</div>
              <div className={`font-bold ${summary.spendableAfterReserveMinor < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {formatCurrency(summary.spendableAfterReserveMinor, currencyCode)}
              </div>
            </div>
          </div>
          <form onSubmit={handleSaveReserve} className="flex flex-wrap gap-2 items-end">
            <label className="text-xs text-[var(--ff-text-secondary)] flex-1 min-w-[140px]">
              Emergency Reserve Target ({currencyCode})
              <ThemeInput
                type="number"
                step="0.01"
                value={reserveInput}
                onChange={(e) => setReserveInput(e.target.value)}
              />
            </label>
            <ThemeButton type="submit" variant="primary" size="sm" disabled={busy}>
              Save Reserve
            </ThemeButton>
          </form>
        </ThemeCard>

        <ThemeCard className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">New Recurring Expense Rule</h4>
            <ThemeBadge tone="accent">Requires Confirmation</ThemeBadge>
          </div>
          <form onSubmit={handleCreate} className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <ThemeInput
                placeholder="Bill name (e.g. Wi-Fi, Rent)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <select
                value={categoryName}
                onChange={(e) => setCategoryName(e.target.value)}
                className="rounded-lg bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
              >
                <option value="Hostel & Rent">Hostel & Rent</option>
                <option value="Utilities">Utilities</option>
                <option value="Food & Groceries">Food & Groceries</option>
                <option value="Transport">Transport</option>
                <option value="Other">Other</option>
              </select>
              <ThemeInput
                type="number"
                step="0.01"
                placeholder={`Amount (${currencyCode})`}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <select
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as RecurringExpenseFrequency)}
                className="rounded-lg bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
              >
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="custom">Custom Days</option>
              </select>
              {frequency === 'custom' && (
                <ThemeInput
                  type="number"
                  min={1}
                  max={365}
                  placeholder="Interval days"
                  value={intervalDays}
                  onChange={(e) => setIntervalDays(e.target.value)}
                />
              )}
              <ThemeInput type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              <ThemeInput
                type="date"
                placeholder="Optional end date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
            <ThemeButton type="submit" variant="primary" size="sm" disabled={busy}>
              Create Recurring Rule
            </ThemeButton>
          </form>
        </ThemeCard>
      </div>

      <ThemeCard className="p-4 space-y-2.5">
        <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
          Recurring Expense Rules ({recurringRules.length})
        </h4>
        {recurringRules.length === 0 ? (
          <p className="text-xs text-[var(--ff-text-muted)]">
            No recurring bills configured yet. Rules generate reminders and only deduct money when confirmed.
          </p>
        ) : (
          <div className="space-y-2">
            {recurringRules.map((rule) => (
              <div
                key={rule.id}
                className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--ff-surface-elevated)] text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[var(--ff-text-primary)]">{rule.title}</span>
                    <ThemeBadge tone={rule.status === 'active' ? 'success' : 'neutral'}>{rule.status}</ThemeBadge>
                    <ThemeBadge tone="neutral">{rule.frequency}</ThemeBadge>
                  </div>
                  <div className="text-[var(--ff-text-secondary)]">
                    {formatCurrency(rule.amountMinor, rule.currencyCode)} · {rule.categoryName} · Next Due:{' '}
                    <strong>{rule.nextDueDate}</strong>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {rule.status === 'active' && (
                    <ThemeButton
                      size="sm"
                      variant="primary"
                      disabled={busy}
                      onClick={() => void handleConfirm(rule, false)}
                    >
                      Confirm Payment
                    </ThemeButton>
                  )}
                  <ThemeButton
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      void onUpdateRecurring(rule.id, { status: rule.status === 'active' ? 'paused' : 'active' })
                    }
                  >
                    {rule.status === 'active' ? 'Pause' : 'Resume'}
                  </ThemeButton>
                </div>
                {pendingReserveConfirmRuleId === rule.id && (
                  <div className="w-full p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-amber-200">
                      This payment dips into your Emergency Reserve. Authorize emergency reserve usage?
                    </span>
                    <div className="flex gap-1.5">
                      <ThemeButton size="sm" variant="primary" onClick={() => void handleConfirm(rule, true)}>
                        Authorize Emergency Use
                      </ThemeButton>
                      <ThemeButton size="sm" variant="secondary" onClick={() => setPendingReserveConfirmRuleId(null)}>
                        Cancel
                      </ThemeButton>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </ThemeCard>
    </div>
  );
};
