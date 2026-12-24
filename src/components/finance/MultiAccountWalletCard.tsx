import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, CreditCard, Landmark, Plus, Wallet } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { useUidScopedState } from '../../lib/useUidScopedState.ts';
import { formatCurrency, toPaise } from '../../lib/currency.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

export type WalletAccountType = 'bank' | 'cash' | 'credit_card';

export interface WalletAccount {
  id: string;
  name: string;
  type: WalletAccountType;
  balancePaise: number; // For credit_card, positive = amount owed (liability)
}

export interface InternalTransferRecord {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  amountPaise: number;
  note: string;
  createdAt: string;
}

const DEFAULT_ACCOUNTS: WalletAccount[] = [
  { id: 'acc_bank_a', name: 'Bank A (Primary)', type: 'bank', balancePaise: 0 },
  { id: 'acc_bank_b', name: 'Bank B (Savings)', type: 'bank', balancePaise: 0 },
  { id: 'acc_cash', name: 'Cash Wallet', type: 'cash', balancePaise: 0 },
  { id: 'acc_cc', name: 'Credit Card', type: 'credit_card', balancePaise: 0 },
];

export const MultiAccountWalletCard: React.FC = () => {
  const { user, firebaseUser, currency, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';

  const [accounts, setAccounts] = useUidScopedState<WalletAccount[]>(
    'ff_wallet_accounts_v1_',
    uid,
    () => DEFAULT_ACCOUNTS
  );
  const [transfers, setTransfers] = useUidScopedState<InternalTransferRecord[]>(
    'ff_wallet_transfers_v1_',
    uid,
    () => []
  );

  const [fromId, setFromId] = useState(accounts[0]?.id || 'acc_bank_a');
  const [toId, setToId] = useState(accounts[2]?.id || 'acc_cash');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferNote, setTransferNote] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');

  const netLiquidityPaise = useMemo(() => {
    let assets = 0;
    let liabilities = 0;
    for (const acc of accounts) {
      if (acc.type === 'credit_card') liabilities += acc.balancePaise;
      else assets += acc.balancePaise;
    }
    return assets - liabilities;
  }, [accounts]);

  const handleSaveBalance = (acc: WalletAccount) => {
    const val = Number(editValue);
    if (!Number.isFinite(val)) {
      showToast('Enter a valid number', 'error');
      return;
    }
    setAccounts((prev) =>
      prev.map((a) => (a.id === acc.id ? { ...a, balancePaise: toPaise(val) } : a))
    );
    setEditingId(null);
    showToast(`${acc.name} balance updated`, 'success');
  };

  const handleTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(transferAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast('Enter a positive transfer amount', 'error');
      return;
    }
    if (fromId === toId) {
      showToast('Select two different accounts', 'error');
      return;
    }
    const amountPaise = toPaise(amt);

    setAccounts((prev) =>
      prev.map((acc) => {
        if (acc.id === fromId) {
          // Paying from bank/cash decreases balance; spending on credit card increases debt
          return {
            ...acc,
            balancePaise:
              acc.type === 'credit_card' ? acc.balancePaise + amountPaise : acc.balancePaise - amountPaise,
          };
        }
        if (acc.id === toId) {
          // Paying INTO a credit card reduces credit card debt; receiving into bank/cash increases balance
          return {
            ...acc,
            balancePaise:
              acc.type === 'credit_card' ? Math.max(0, acc.balancePaise - amountPaise) : acc.balancePaise + amountPaise,
          };
        }
        return acc;
      })
    );

    setTransfers((prev) => [
      {
        id: `trf_${Date.now()}`,
        fromAccountId: fromId,
        toAccountId: toId,
        amountPaise,
        note: transferNote.trim() || 'Internal Transfer',
        createdAt: new Date().toISOString(),
      },
      ...prev.slice(0, 14),
    ]);

    setTransferAmount('');
    setTransferNote('');
    showToast('Internal transfer recorded (not counted as expense)', 'success');
  };

  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name || id;

  return (
    <ThemeCard className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-sky-500/15 text-sky-700 dark:text-sky-300">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Multi-Account &amp; Wallet Balance Ledger
            </h3>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Internal transfers never double-count as expenses. Click any balance to edit.
            </p>
          </div>
        </div>
        <span className="px-3 py-1 rounded-lg bg-sky-500/12 border border-sky-500/30 text-sky-700 dark:text-sky-300 font-mono text-xs font-bold">
          Net Liquid: {formatCurrency(netLiquidityPaise, currency)}
        </span>
      </div>

      {/* Accounts Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {accounts.map((acc) => {
          const isEditing = editingId === acc.id;
          const Icon =
            acc.type === 'credit_card' ? CreditCard : acc.type === 'cash' ? Wallet : Landmark;
          return (
            <div
              key={acc.id}
              className="p-3.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/40 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ff-text-secondary)]">
                  <Icon className="w-3.5 h-3.5" />
                  {acc.name}
                </span>
                <ThemeBadge tone={acc.type === 'credit_card' ? 'warning' : 'info'}>
                  {acc.type === 'credit_card' ? 'Due' : acc.type === 'cash' ? 'Cash' : 'Bank'}
                </ThemeBadge>
              </div>
              {isEditing ? (
                <div className="flex gap-1.5">
                  <ThemeInput
                    type="number"
                    step="0.01"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    className="h-8 text-xs font-mono"
                    autoFocus
                  />
                  <ThemeButton size="sm" variant="primary" onClick={() => handleSaveBalance(acc)}>
                    Save
                  </ThemeButton>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(acc.id);
                    setEditValue(String(acc.balancePaise / 100));
                  }}
                  className={`text-lg font-mono font-bold tabular-nums hover:underline ${
                    acc.type === 'credit_card' && acc.balancePaise > 0
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-[var(--ff-text-primary)]'
                  }`}
                >
                  {acc.type === 'credit_card' && acc.balancePaise > 0 ? '-' : ''}
                  {formatCurrency(acc.balancePaise, currency)}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Internal Transfer Form */}
      <form
        onSubmit={handleTransfer}
        className="p-3.5 rounded-xl border border-dashed border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-center"
      >
        <select
          value={fromId}
          onChange={(e) => setFromId(e.target.value)}
          className="h-9 rounded-xl px-2.5 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
          aria-label="From account"
        >
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              From: {a.name}
            </option>
          ))}
        </select>
        <select
          value={toId}
          onChange={(e) => setToId(e.target.value)}
          className="h-9 rounded-xl px-2.5 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
          aria-label="To account"
        >
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              To: {a.name}
            </option>
          ))}
        </select>
        <ThemeInput
          type="number"
          step="0.01"
          min="1"
          placeholder="Amount"
          value={transferAmount}
          onChange={(e) => setTransferAmount(e.target.value)}
          className="h-9"
        />
        <ThemeInput
          placeholder="Note (e.g. ATM withdrawal)"
          value={transferNote}
          onChange={(e) => setTransferNote(e.target.value)}
          className="h-9"
        />
        <ThemeButton type="submit" variant="primary" size="sm">
          <ArrowLeftRight className="w-3.5 h-3.5" />
          <span>Transfer</span>
        </ThemeButton>
      </form>

      {/* Recent Transfers */}
      {transfers.length > 0 && (
        <div className="space-y-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ff-text-muted)]">
            Recent Internal Transfers
          </span>
          <div className="divide-y divide-[var(--ff-border-color)]/50 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/20">
            {transfers.slice(0, 5).map((t) => (
              <div key={t.id} className="px-3 py-2 flex items-center justify-between text-xs gap-2">
                <span className="truncate text-[var(--ff-text-secondary)]">
                  <strong>{accountName(t.fromAccountId)}</strong> →{' '}
                  <strong>{accountName(t.toAccountId)}</strong> · {t.note}
                </span>
                <span className="font-mono font-semibold text-sky-700 dark:text-sky-300 shrink-0">
                  {formatCurrency(t.amountPaise, currency)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </ThemeCard>
  );
};
