import React, { useState } from 'react';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../../ui/ThemePrimitives.tsx';
import { formatCurrency } from '../../../lib/currency.ts';
import type { CurrencyCode } from '../../../types/index.ts';
import type { SavingsMovement, StudentAuditEvent, StudentBudgetPeriod } from '../../../types/studentBudget.ts';

interface Props {
  currencyCode: CurrencyCode;
  savingsBalanceMinor: number;
  periods: StudentBudgetPeriod[];
  movements: SavingsMovement[];
  auditEvents: StudentAuditEvent[];
  defaultMonthKey: string;
  defaultDate: string;
  onSavingsMovement: (payload: {
    periodId?: string | null;
    type: 'deposit' | 'withdrawal';
    amountMinorUnits: number;
    date: string;
    note: string;
  }) => Promise<void>;
  onExportCsv: () => void;
}

export const SavingsAndHistoryPanel: React.FC<Props> = ({
  currencyCode,
  savingsBalanceMinor,
  periods,
  movements,
  auditEvents,
  defaultMonthKey,
  defaultDate,
  onSavingsMovement,
  onExportCsv,
}) => {
  const [type, setType] = useState<'deposit' | 'withdrawal'>('deposit');
  const [periodId, setPeriodId] = useState(defaultMonthKey);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    const minor = Math.round(Number(amount) * 100);
    if (!Number.isSafeInteger(minor) || minor <= 0 || !note.trim()) {
      setErrMsg('Positive amount and note are required.');
      return;
    }
    setBusy(true);
    try {
      await onSavingsMovement({
        periodId: type === 'deposit' ? periodId : null,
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
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Explicit Student Savings</h4>
            <p className="text-xs text-[var(--ff-text-secondary)]">
              Unspent budget is never counted as savings until explicitly moved here.
            </p>
          </div>
          <div className="text-lg font-extrabold text-emerald-400">
            {formatCurrency(savingsBalanceMinor / 100, currencyCode)}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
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
                  {formatCurrency(m.amountMinorUnits / 100, m.currencyCode)} · {m.note}
                </span>
                <span className="text-[var(--ff-text-muted)]">{m.date}</span>
              </div>
            ))}
          </div>
        )}
      </ThemeCard>

      <ThemeCard className="p-4 space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Audit History ({auditEvents.length})</h4>
          <ThemeButton size="sm" variant="secondary" onClick={onExportCsv}>
            Export Student CSV
          </ThemeButton>
        </div>
        <div className="space-y-1 max-h-64 overflow-y-auto">
          {auditEvents.map((ev) => (
            <div key={ev.id} className="flex items-center justify-between gap-2 text-xs p-2 rounded bg-[var(--ff-surface-elevated)]">
              <span className="text-[var(--ff-text-primary)]">{ev.summary}</span>
              <span className="text-[var(--ff-text-muted)] shrink-0">{ev.createdAt.slice(0, 16).replace('T', ' ')}</span>
            </div>
          ))}
        </div>
      </ThemeCard>
    </div>
  );
};
