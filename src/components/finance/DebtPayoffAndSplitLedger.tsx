import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, CheckCircle2, Plus, Trash2, Users, ArrowRightLeft } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { formatCurrency } from '../../lib/currency.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput, ThemeSelect } from '../ui/ThemePrimitives.tsx';

interface DebtItem {
  id: string;
  name: string;
  balancePaise: number;
  aprPercent: number;
  minMonthlyPaise: number;
}

interface SplitEntry {
  id: string;
  friendName: string;
  description: string;
  /** Positive = friend owes you; Negative = you owe friend */
  netPaise: number;
  date: string;
  settled: boolean;
}

interface PayoffResult {
  months: number;
  totalInterestPaise: number;
  payoffOrder: string[];
  capped: boolean;
}

function simulateDebtPayoff(
  debts: DebtItem[],
  extraMonthlyPaise: number,
  strategy: 'snowball' | 'avalanche'
): PayoffResult {
  if (debts.length === 0) {
    return { months: 0, totalInterestPaise: 0, payoffOrder: [], capped: false };
  }
  const working = debts.map((d) => ({
    ...d,
    remaining: Math.max(0, d.balancePaise),
  }));
  const payoffOrder: string[] = [];
  let totalInterest = 0;
  let months = 0;

  while (months < 360 && working.some((d) => d.remaining > 0)) {
    months++;
    // 1. Accrue monthly interest
    for (const d of working) {
      if (d.remaining <= 0) continue;
      const monthlyRate = Math.max(0, d.aprPercent) / 100 / 12;
      const interest = Math.round(d.remaining * monthlyRate);
      d.remaining += interest;
      totalInterest += interest;
    }

    // 2. Pay minimums + collect freed minimum payments from paid-off debts into snowball pool
    let extraPool = Math.max(0, extraMonthlyPaise);
    for (const d of working) {
      if (d.remaining <= 0) {
        extraPool += d.minMonthlyPaise;
        continue;
      }
      const pay = Math.min(d.remaining, Math.max(100, d.minMonthlyPaise));
      d.remaining -= pay;
      if (d.remaining <= 0 && !payoffOrder.includes(d.name)) {
        payoffOrder.push(d.name);
      }
    }

    // 3. Apply extra pool according to strategy
    while (extraPool > 0) {
      const candidates = working.filter((d) => d.remaining > 0);
      if (candidates.length === 0) break;
      candidates.sort((a, b) =>
        strategy === 'snowball'
          ? a.remaining - b.remaining
          : b.aprPercent - a.aprPercent || a.remaining - b.remaining
      );
      const target = candidates[0];
      const pay = Math.min(target.remaining, extraPool);
      target.remaining -= pay;
      extraPool -= pay;
      if (target.remaining <= 0 && !payoffOrder.includes(target.name)) {
        payoffOrder.push(target.name);
      }
    }
  }

  return {
    months,
    totalInterestPaise: totalInterest,
    payoffOrder,
    capped: working.some((d) => d.remaining > 0),
  };
}

export const DebtPayoffAndSplitLedger: React.FC = () => {
  const { firebaseUser, user, currency, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'guest';
  const debtKey = `ff_debt_simulator_v1_${uid}`;
  const splitKey = `ff_split_ledger_v1_${uid}`;

  // Debt State
  const [debts, setDebts] = useState<DebtItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(debtKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [extraMonthlyRupees, setExtraMonthlyRupees] = useState('2000');
  const [debtName, setDebtName] = useState('');
  const [debtBalance, setDebtBalance] = useState('');
  const [debtApr, setDebtApr] = useState('14');
  const [debtMinPay, setDebtMinPay] = useState('');

  // Split Ledger State
  const [splits, setSplits] = useState<SplitEntry[]>(() => {
    try {
      const raw = window.localStorage.getItem(splitKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [friendName, setFriendName] = useState('');
  const [splitDesc, setSplitDesc] = useState('');
  const [splitAmount, setSplitAmount] = useState('');
  const [splitDirection, setSplitDirection] = useState<'half_they_owe' | 'full_they_owe' | 'i_owe'>('half_they_owe');

  useEffect(() => {
    try {
      window.localStorage.setItem(debtKey, JSON.stringify(debts));
    } catch {
      // ignore
    }
  }, [debtKey, debts]);

  useEffect(() => {
    try {
      window.localStorage.setItem(splitKey, JSON.stringify(splits));
    } catch {
      // ignore
    }
  }, [splitKey, splits]);

  const handleAddDebt = (e: React.FormEvent) => {
    e.preventDefault();
    const bal = Number(debtBalance);
    const apr = Number(debtApr);
    const minPay = Number(debtMinPay);
    if (!debtName.trim() || !Number.isFinite(bal) || bal <= 0 || !Number.isFinite(minPay) || minPay <= 0) {
      showToast('Enter valid debt name, balance, and minimum payment', 'error');
      return;
    }
    setDebts((prev) => [
      ...prev,
      {
        id: `debt_${Date.now()}`,
        name: debtName.trim(),
        balancePaise: Math.round(bal * 100),
        aprPercent: Math.max(0, Number.isFinite(apr) ? apr : 0),
        minMonthlyPaise: Math.round(minPay * 100),
      },
    ]);
    setDebtName('');
    setDebtBalance('');
    setDebtMinPay('');
  };

  const extraPaise = Math.max(0, Math.round((Number(extraMonthlyRupees) || 0) * 100));
  const snowball = useMemo(() => simulateDebtPayoff(debts, extraPaise, 'snowball'), [debts, extraPaise]);
  const avalanche = useMemo(() => simulateDebtPayoff(debts, extraPaise, 'avalanche'), [debts, extraPaise]);
  const interestSavedByAvalanche = snowball.totalInterestPaise - avalanche.totalInterestPaise;

  const handleAddSplit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(splitAmount);
    if (!friendName.trim() || !Number.isFinite(amt) || amt <= 0) {
      showToast('Enter friend name and valid amount', 'error');
      return;
    }
    const basePaise = Math.round(amt * 100);
    const netPaise =
      splitDirection === 'half_they_owe'
        ? Math.round(basePaise / 2)
        : splitDirection === 'full_they_owe'
        ? basePaise
        : -basePaise;

    setSplits((prev) => [
      {
        id: `split_${Date.now()}`,
        friendName: friendName.trim(),
        description: splitDesc.trim() || 'Shared Expense',
        netPaise,
        date: new Date().toISOString().slice(0, 10),
        settled: false,
      },
      ...prev,
    ]);
    setFriendName('');
    setSplitDesc('');
    setSplitAmount('');
    showToast('Split entry recorded', 'success');
  };

  const friendBalances = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of splits) {
      if (s.settled) continue;
      map.set(s.friendName, (map.get(s.friendName) || 0) + s.netPaise);
    }
    return Array.from(map.entries())
      .map(([name, netPaise]) => ({ name, netPaise }))
      .sort((a, b) => Math.abs(b.netPaise) - Math.abs(a.netPaise));
  }, [splits]);

  const settleFriend = (name: string) => {
    setSplits((prev) => prev.map((s) => (s.friendName === name ? { ...s, settled: true } : s)));
    showToast(`Settled all open splits with ${name}`, 'success');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2" style={{ gap: 'var(--ff-section-gap)' }}>
      {/* 1. Snowball vs Avalanche Debt Payoff Simulator */}
      <ThemeCard className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
              <Calculator className="w-4 h-4 text-[var(--ff-accent-text)]" />
              Snowball vs. Avalanche Payoff Simulator
            </h3>
            <p className="text-xs text-[var(--ff-text-muted)]">
              Deterministic EMI &amp; loan payoff comparison
            </p>
          </div>
          <ThemeBadge tone="accent">{debts.length} Debt{debts.length === 1 ? '' : 's'}</ThemeBadge>
        </div>

        <form onSubmit={handleAddDebt} className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <ThemeInput
            placeholder="Loan / Card"
            value={debtName}
            onChange={(e) => setDebtName(e.target.value)}
            className="text-xs"
          />
          <ThemeInput
            type="number"
            min="1"
            placeholder="Balance"
            value={debtBalance}
            onChange={(e) => setDebtBalance(e.target.value)}
            className="text-xs"
          />
          <ThemeInput
            type="number"
            min="0"
            step="0.1"
            placeholder="APR %"
            value={debtApr}
            onChange={(e) => setDebtApr(e.target.value)}
            className="text-xs"
          />
          <div className="flex gap-1">
            <ThemeInput
              type="number"
              min="1"
              placeholder="Min/mo"
              value={debtMinPay}
              onChange={(e) => setDebtMinPay(e.target.value)}
              className="text-xs"
            />
            <ThemeButton type="submit" variant="primary" size="xs" aria-label="Add debt">
              <Plus className="w-3.5 h-3.5" />
            </ThemeButton>
          </div>
        </form>

        <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] text-xs">
          <span className="font-semibold text-[var(--ff-text-secondary)]">Extra Monthly Payment</span>
          <ThemeInput
            type="number"
            min="0"
            value={extraMonthlyRupees}
            onChange={(e) => setExtraMonthlyRupees(e.target.value)}
            className="w-28 text-xs font-mono"
          />
        </div>

        {debts.length > 0 && (
          <>
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
              {debts.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] text-xs"
                >
                  <div>
                    <span className="font-semibold text-[var(--ff-text-primary)]">{d.name}</span>
                    <span className="text-[11px] text-[var(--ff-text-muted)] ml-2 font-mono">
                      {formatCurrency(d.balancePaise, currency)} · {d.aprPercent}% APR · Min{' '}
                      {formatCurrency(d.minMonthlyPaise, currency)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDebts((prev) => prev.filter((x) => x.id !== d.id))}
                    className="text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] space-y-1">
                <span className="text-[11px] font-bold uppercase text-indigo-400 block">Snowball (Smallest First)</span>
                <div className="text-lg font-mono font-bold text-[var(--ff-text-primary)]">
                  {snowball.months} mo{snowball.capped ? '+' : ''}
                </div>
                <span className="text-[11px] text-[var(--ff-text-muted)] block">
                  Interest: {formatCurrency(snowball.totalInterestPaise, currency)}
                </span>
              </div>
              <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 space-y-1">
                <span className="text-[11px] font-bold uppercase text-emerald-500 block">Avalanche (Highest APR)</span>
                <div className="text-lg font-mono font-bold text-[var(--ff-text-primary)]">
                  {avalanche.months} mo{avalanche.capped ? '+' : ''}
                </div>
                <span className="text-[11px] text-[var(--ff-text-muted)] block">
                  Interest: {formatCurrency(avalanche.totalInterestPaise, currency)}
                </span>
              </div>
            </div>

            {interestSavedByAvalanche > 0 && (
              <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-500 font-semibold">
                Avalanche saves {formatCurrency(interestSavedByAvalanche, currency)} in total interest!
              </div>
            )}
          </>
        )}
      </ThemeCard>

      {/* 2. Friend Split-Bill Ledger */}
      <ThemeCard className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
              <Users className="w-4 h-4 text-emerald-500" />
              Friend Split-Bill Ledger
            </h3>
            <p className="text-xs text-[var(--ff-text-muted)]">
              Track who owes whom and settle balances in 1 click
            </p>
          </div>
          <ThemeBadge tone="neutral">{friendBalances.length} Open</ThemeBadge>
        </div>

        <form onSubmit={handleAddSplit} className="space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <ThemeInput
              placeholder="Friend name"
              value={friendName}
              onChange={(e) => setFriendName(e.target.value)}
              className="text-xs"
            />
            <ThemeInput
              placeholder="What for? (Dinner, Cab)"
              value={splitDesc}
              onChange={(e) => setSplitDesc(e.target.value)}
              className="text-xs"
            />
            <ThemeInput
              type="number"
              min="1"
              placeholder="Amount"
              value={splitAmount}
              onChange={(e) => setSplitAmount(e.target.value)}
              className="text-xs"
            />
          </div>
          <div className="flex items-center gap-2">
            <ThemeSelect
              value={splitDirection}
              onChange={(e) =>
                setSplitDirection(e.target.value as 'half_they_owe' | 'full_they_owe' | 'i_owe')
              }
              className="text-xs flex-1"
            >
              <option value="half_they_owe">I paid · Split 50/50 (They owe half)</option>
              <option value="full_they_owe">I paid for them (They owe full)</option>
              <option value="i_owe">They paid for me (I owe them)</option>
            </ThemeSelect>
            <ThemeButton type="submit" variant="primary" size="sm">
              <Plus className="w-3.5 h-3.5" /> Add
            </ThemeButton>
          </div>
        </form>

        {/* Per-friend net balances */}
        {friendBalances.length > 0 && (
          <div className="space-y-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)] flex items-center gap-1">
              <ArrowRightLeft className="w-3 h-3" /> Net Balances
            </span>
            {friendBalances.map((fb) => (
              <div
                key={fb.name}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] text-xs"
              >
                <div>
                  <span className="font-bold text-[var(--ff-text-primary)]">{fb.name}</span>
                  <span
                    className={`ml-2 font-mono font-semibold ${
                      fb.netPaise >= 0 ? 'text-emerald-500' : 'text-rose-400'
                    }`}
                  >
                    {fb.netPaise >= 0
                      ? `owes you ${formatCurrency(fb.netPaise, currency)}`
                      : `you owe ${formatCurrency(Math.abs(fb.netPaise), currency)}`}
                  </span>
                </div>
                <ThemeButton variant="secondary" size="xs" onClick={() => settleFriend(fb.name)}>
                  <CheckCircle2 className="w-3 h-3 text-emerald-500" /> Settle
                </ThemeButton>
              </div>
            ))}
          </div>
        )}

        {/* Recent split entries */}
        {splits.length > 0 && (
          <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1 pt-1 border-t border-[var(--ff-border-color)]">
            {splits.slice(0, 10).map((s) => (
              <div
                key={s.id}
                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs ${
                  s.settled ? 'opacity-50 line-through' : 'bg-[var(--ff-surface-subtle)]'
                }`}
              >
                <div className="truncate">
                  <span className="font-semibold text-[var(--ff-text-primary)]">{s.friendName}</span>
                  <span className="text-[var(--ff-text-muted)] ml-1.5">· {s.description}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`font-mono font-semibold ${
                      s.netPaise >= 0 ? 'text-emerald-500' : 'text-rose-400'
                    }`}
                  >
                    {s.netPaise >= 0 ? '+' : '-'}
                    {formatCurrency(Math.abs(s.netPaise), currency)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSplits((prev) => prev.filter((x) => x.id !== s.id))}
                    className="text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)]"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </ThemeCard>
    </div>
  );
};
