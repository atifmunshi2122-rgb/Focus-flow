import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Flame, Hourglass, Plus, ShieldCheck, ShoppingBag, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { formatCurrency, toPaise } from '../../lib/currency.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

export interface CoolingWishlistItem {
  id: string;
  name: string;
  pricePaise: number;
  addedAtMs: number;
  status: 'cooling' | 'bought' | 'skipped';
}

const COOLING_HOURS_MS = 72 * 60 * 60 * 1000;

export function formatCoolingRemaining(remainingMs: number): string {
  if (remainingMs <= 0) return '72h Complete — Decide Now';
  const totalMin = Math.ceil(remainingMs / 60000);
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return `${hrs}h ${String(mins).padStart(2, '0')}m left`;
}

export const ImpulseCoolingWishlistCard: React.FC = () => {
  const { user, firebaseUser, currency, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const storageKey = `ff_impulse_wishlist_v1_${uid}`;
  const dailyBudgetKey = `ff_impulse_daily_budget_v1_${uid}`;

  const [items, setItems] = useState<CoolingWishlistItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [dailyBudgetRupees, setDailyBudgetRupees] = useState<string>(() => {
    try {
      return window.localStorage.getItem(dailyBudgetKey) || '500';
    } catch {
      return '500';
    }
  });
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(items));
    } catch {
      // ignore
    }
  }, [storageKey, items]);

  useEffect(() => {
    try {
      window.localStorage.setItem(dailyBudgetKey, dailyBudgetRupees);
    } catch {
      // ignore
    }
  }, [dailyBudgetKey, dailyBudgetRupees]);

  const dailyBudgetPaise = Math.max(100, toPaise(Number(dailyBudgetRupees) || 500));

  const savedTotalPaise = useMemo(
    () => items.filter((i) => i.status === 'skipped').reduce((sum, i) => sum + i.pricePaise, 0),
    [items]
  );

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const rupees = Number(price);
    if (!name.trim() || !Number.isFinite(rupees) || rupees <= 0) {
      showToast('Enter item name and valid price', 'info');
      return;
    }
    setItems((prev) => [
      {
        id: `imp_${Date.now()}`,
        name: name.trim(),
        pricePaise: toPaise(rupees),
        addedAtMs: Date.now(),
        status: 'cooling',
      },
      ...prev,
    ]);
    setName('');
    setPrice('');
    showToast('Added to 72h cooling-off wishlist!', 'success');
  };

  const activeItems = items.filter((i) => i.status === 'cooling');

  return (
    <ThemeCard className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
            <Hourglass className="w-4 h-4 text-amber-400" />
            72-Hour Impulse-Buy Cooling-Off Wishlist
          </h3>
          <p className="text-xs text-[var(--ff-text-muted)]">
            Wait 72 hours before buying non-essentials and see how many days of budget they cost
          </p>
        </div>
        <ThemeBadge tone="success">
          Saved: {formatCurrency(savedTotalPaise, currency)}
        </ThemeBadge>
      </div>

      <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
        <ThemeInput
          placeholder="Want to buy (e.g., Mechanical Keyboard)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="text-xs sm:col-span-2"
        />
        <ThemeInput
          type="number"
          min="1"
          placeholder="Price (₹)"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          className="text-xs"
        />
        <ThemeButton type="submit" variant="primary" size="sm" className="justify-center">
          <Plus className="w-3.5 h-3.5" /> Cool Off 72h
        </ThemeButton>
      </form>

      <div className="flex items-center gap-2 text-xs text-[var(--ff-text-muted)]">
        <span>Daily Variable Budget (₹):</span>
        <ThemeInput
          type="number"
          min="50"
          value={dailyBudgetRupees}
          onChange={(e) => setDailyBudgetRupees(e.target.value)}
          className="w-24 text-xs"
        />
      </div>

      {activeItems.length === 0 ? (
        <p className="text-xs text-[var(--ff-text-muted)] text-center py-3">
          No items cooling off right now. Park impulse buys here for 72h!
        </p>
      ) : (
        <div className="space-y-2">
          {activeItems.map((item) => {
            const elapsed = Math.max(0, nowMs - item.addedAtMs);
            const remaining = Math.max(0, COOLING_HOURS_MS - elapsed);
            const ready = remaining === 0;
            const daysCost = (item.pricePaise / dailyBudgetPaise).toFixed(1);

            return (
              <div
                key={item.id}
                className="p-2.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-[var(--ff-text-primary)] truncate">
                      {item.name}
                    </span>
                    <span className="text-xs font-mono font-bold text-amber-400">
                      {formatCurrency(item.pricePaise, currency)}
                    </span>
                    <ThemeBadge tone={ready ? 'success' : 'warning'}>
                      <Clock className="w-2.5 h-2.5 inline mr-1" />
                      {formatCoolingRemaining(remaining)}
                    </ThemeBadge>
                  </div>
                  <div className="text-[11px] text-[var(--ff-text-muted)] flex items-center gap-1.5">
                    <Flame className="w-3 h-3 text-rose-400" />
                    Costs <strong className="text-[var(--ff-text-primary)]">{daysCost} days</strong> of your daily budget
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <ThemeButton
                    variant="secondary"
                    size="xs"
                    onClick={() => {
                      setItems((prev) =>
                        prev.map((x) => (x.id === item.id ? { ...x, status: 'skipped' } : x))
                      );
                      showToast(`Skipped ${item.name} — saved ${formatCurrency(item.pricePaise, currency)}!`, 'success');
                    }}
                  >
                    <ShieldCheck className="w-3 h-3 text-emerald-400" /> Skip &amp; Save
                  </ThemeButton>
                  <ThemeButton
                    variant="secondary"
                    size="xs"
                    disabled={!ready}
                    onClick={() => {
                      setItems((prev) =>
                        prev.map((x) => (x.id === item.id ? { ...x, status: 'bought' } : x))
                      );
                    }}
                    title={ready ? '72h passed — mark bought' : 'Locked during 72h cooling period'}
                  >
                    <ShoppingBag className="w-3 h-3" /> Buy
                  </ThemeButton>
                  <button
                    type="button"
                    onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
                    className="p-1 text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)]"
                    aria-label={`Remove ${item.name}`}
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

