import React, { useMemo, useState } from 'react';
import { ArrowDownLeft, CheckCircle2, Clock, Plus, RotateCcw, Trash2, AlertTriangle } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { useUidScopedState } from '../../lib/useUidScopedState.ts';
import { formatCurrency, toPaise } from '../../lib/currency.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

export type RefundIouType = 'refund' | 'cashback' | 'reimbursement' | 'iou';
export type RefundIouStatus = 'pending' | 'received';

export interface RefundIouEntry {
  id: string;
  title: string;
  counterparty: string;
  type: RefundIouType;
  amountPaise: number;
  expectedDate: string; // YYYY-MM-DD
  status: RefundIouStatus;
  notes?: string;
  receivedAt?: string | null;
  createdAt: string;
}

const TYPE_LABELS: Record<RefundIouType, string> = {
  refund: 'Return Refund',
  cashback: 'Cashback',
  reimbursement: 'Reimbursement',
  iou: 'Friend IOU',
};

const TYPE_TONES: Record<RefundIouType, 'info' | 'success' | 'warning' | 'accent'> = {
  refund: 'warning',
  cashback: 'success',
  reimbursement: 'info',
  iou: 'accent',
};

export const RefundIouTrackerCard: React.FC = () => {
  const { user, firebaseUser, currency, settings, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const todayStr = useMemo(
    () => getTodayDateString(settings?.timezone || DEFAULT_TIMEZONE),
    [settings?.timezone]
  );

  const [entries, setEntries] = useUidScopedState<RefundIouEntry[]>(
    'ff_refund_iou_tracker_v1_',
    uid,
    () => []
  );

  const [filter, setFilter] = useState<'all' | RefundIouStatus>('pending');
  const [title, setTitle] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [type, setType] = useState<RefundIouType>('refund');
  const [amount, setAmount] = useState('');
  const [expectedDate, setExpectedDate] = useState(todayStr);

  const summary = useMemo(() => {
    let pendingPaise = 0;
    let receivedPaise = 0;
    let overdueCount = 0;
    for (const item of entries) {
      if (item.status === 'pending') {
        pendingPaise += item.amountPaise;
        if (item.expectedDate && item.expectedDate < todayStr) overdueCount += 1;
      } else {
        receivedPaise += item.amountPaise;
      }
    }
    return { pendingPaise, receivedPaise, overdueCount };
  }, [entries, todayStr]);

  const visibleEntries = useMemo(() => {
    const filtered =
      filter === 'all' ? entries : entries.filter((item) => item.status === filter);
    return [...filtered].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
      return (a.expectedDate || '9999-12-31').localeCompare(b.expectedDate || '9999-12-31');
    });
  }, [entries, filter]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    const amtNum = Number(amount);
    if (!trimmedTitle || !Number.isFinite(amtNum) || amtNum <= 0) {
      showToast('Enter a title and valid positive amount', 'error');
      return;
    }

    const newItem: RefundIouEntry = {
      id: `iou_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: trimmedTitle,
      counterparty: counterparty.trim() || TYPE_LABELS[type],
      type,
      amountPaise: toPaise(amtNum),
      expectedDate: expectedDate || todayStr,
      status: 'pending',
      receivedAt: null,
      createdAt: new Date().toISOString(),
    };

    setEntries((prev) => [newItem, ...prev]);
    setTitle('');
    setCounterparty('');
    setAmount('');
    showToast(`${TYPE_LABELS[type]} added to Pending tracker`, 'success');
  };

  const handleToggleStatus = (id: string) => {
    setEntries((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextStatus: RefundIouStatus = item.status === 'pending' ? 'received' : 'pending';
        return {
          ...item,
          status: nextStatus,
          receivedAt: nextStatus === 'received' ? new Date().toISOString() : null,
        };
      })
    );
  };

  const handleDelete = (id: string) => {
    setEntries((prev) => prev.filter((item) => item.id !== id));
    showToast('Entry removed', 'info');
  };

  return (
    <ThemeCard className="p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
            <ArrowDownLeft className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Refund, Cashback &amp; Friend IOU Tracker
            </h3>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Track pending returns, college reimbursements, and money owed back to you.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-2.5 py-1 rounded-lg bg-amber-500/12 border border-amber-500/30 text-amber-700 dark:text-amber-300 font-mono font-semibold">
            Pending: {formatCurrency(summary.pendingPaise, currency)}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/12 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-mono font-semibold">
            Received: {formatCurrency(summary.receivedPaise, currency)}
          </span>
          {summary.overdueCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-700 dark:text-rose-300 font-semibold">
              <AlertTriangle className="w-3.5 h-3.5" />
              {summary.overdueCount} overdue
            </span>
          )}
        </div>
      </div>

      {/* Quick Add Form */}
      <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <ThemeInput
          placeholder="e.g. Amazon keyboard return"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="sm:col-span-2"
        />
        <ThemeInput
          placeholder="From (Friend / Store)"
          value={counterparty}
          onChange={(e) => setCounterparty(e.target.value)}
        />
        <select
          value={type}
          onChange={(e) => setType(e.target.value as RefundIouType)}
          className="h-10 rounded-xl px-3 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
          aria-label="Entry type"
        >
          <option value="refund">Return Refund</option>
          <option value="cashback">Cashback</option>
          <option value="reimbursement">Reimbursement</option>
          <option value="iou">Friend IOU</option>
        </select>
        <ThemeInput
          type="number"
          step="0.01"
          min="0.01"
          placeholder="Amount"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <ThemeInput
          type="date"
          value={expectedDate}
          onChange={(e) => setExpectedDate(e.target.value)}
          className="min-w-[140px]"
          aria-label="Expected date"
        />
        <ThemeButton type="submit" variant="primary" size="sm" className="sm:col-span-2">
          <Plus className="w-4 h-4" />
          <span>Add Pending Entry</span>
        </ThemeButton>
      </form>

      {/* Filter Pills */}
      <div className="flex items-center gap-2">
        {(['pending', 'received', 'all'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
              filter === tab
                ? 'bg-[var(--ff-accent)] text-white border-transparent'
                : 'bg-transparent text-[var(--ff-text-secondary)] border-[var(--ff-border-color)] hover:bg-[var(--ff-surface-muted)]'
            }`}
          >
            {tab === 'pending'
              ? `Pending (${entries.filter((x) => x.status === 'pending').length})`
              : tab === 'received'
              ? `Received (${entries.filter((x) => x.status === 'received').length})`
              : `All (${entries.length})`}
          </button>
        ))}
      </div>

      {/* Entry List */}
      {visibleEntries.length === 0 ? (
        <div className="p-6 rounded-xl border border-dashed border-[var(--ff-border-color)] text-center text-xs text-[var(--ff-text-muted)]">
          No {filter === 'all' ? '' : `${filter} `}refunds, cashbacks, or IOUs yet.
        </div>
      ) : (
        <div className="divide-y divide-[var(--ff-border-color)]/60 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/30">
          {visibleEntries.map((item) => {
            const isOverdue = item.status === 'pending' && Boolean(item.expectedDate) && item.expectedDate < todayStr;
            return (
              <div
                key={item.id}
                className="p-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`font-semibold truncate ${
                        item.status === 'received'
                          ? 'line-through text-[var(--ff-text-muted)]'
                          : 'text-[var(--ff-text-primary)]'
                      }`}
                    >
                      {item.title}
                    </span>
                    <ThemeBadge tone={TYPE_TONES[item.type]}>{TYPE_LABELS[item.type]}</ThemeBadge>
                    {isOverdue && (
                      <ThemeBadge tone="danger">Overdue</ThemeBadge>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-[var(--ff-text-muted)] font-mono">
                    <span>{item.counterparty}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {item.status === 'received' && item.receivedAt
                        ? `Received ${item.receivedAt.slice(0, 10)}`
                        : `Expected ${item.expectedDate}`}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`font-mono font-bold text-sm ${
                      item.status === 'received'
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-[var(--ff-text-primary)]'
                    }`}
                  >
                    {formatCurrency(item.amountPaise, currency)}
                  </span>
                  <ThemeButton
                    variant={item.status === 'pending' ? 'secondary' : 'ghost'}
                    size="sm"
                    onClick={() => handleToggleStatus(item.id)}
                    title={item.status === 'pending' ? 'Mark as received' : 'Move back to pending'}
                  >
                    {item.status === 'pending' ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" />
                        <span>Received</span>
                      </>
                    ) : (
                      <>
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reopen</span>
                      </>
                    )}
                  </ThemeButton>
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    className="p-1.5 rounded-lg text-[var(--ff-text-muted)] hover:text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 transition-colors"
                    aria-label={`Delete ${item.title}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </ThemeCard>
  );
};
