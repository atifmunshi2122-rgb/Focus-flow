import React, { useEffect, useState } from 'react';
import { Laptop, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { formatCurrency, toPaise } from '../../lib/currency.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

export interface GadgetWarrantyItem {
  id: string;
  name: string;
  pricePaise: number;
  purchaseDate: string;
  warrantyUntil: string;
  usesCount?: number;
}

export function computeGadgetMetrics(item: GadgetWarrantyItem, todayStr: string) {
  const startMs = new Date(`${item.purchaseDate}T12:00:00Z`).getTime();
  const todayMs = new Date(`${todayStr}T12:00:00Z`).getTime();
  const daysOwned = Math.max(1, Math.round((todayMs - startMs) / 86400000) + 1);
  const divisor = item.usesCount && item.usesCount > 0 ? item.usesCount : daysOwned;
  const costPerUsePaise = Math.round(item.pricePaise / divisor);

  const warrantyMs = item.warrantyUntil ? new Date(`${item.warrantyUntil}T12:00:00Z`).getTime() : NaN;
  const warrantyDaysLeft = Number.isFinite(warrantyMs) ? Math.round((warrantyMs - todayMs) / 86400000) : null;

  return { daysOwned, costPerUsePaise, warrantyDaysLeft };
}

export const GadgetWarrantyCard: React.FC = () => {
  const { user, firebaseUser, currency, settings, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const todayStr = getTodayDateString(settings?.timezone || DEFAULT_TIMEZONE);
  const storageKey = `ff_gadget_warranty_v1_${uid}`;

  const [gadgets, setGadgets] = useState<GadgetWarrantyItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayStr);
  const [warrantyUntil, setWarrantyUntil] = useState('');

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(gadgets));
    } catch {
      // ignore
    }
  }, [storageKey, gadgets]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const rupees = Number(price);
    if (!name.trim() || !Number.isFinite(rupees) || rupees <= 0) {
      showToast('Enter gadget name and valid purchase price', 'info');
      return;
    }
    setGadgets((prev) => [
      {
        id: `gad_${Date.now()}`,
        name: name.trim(),
        pricePaise: toPaise(rupees),
        purchaseDate: purchaseDate || todayStr,
        warrantyUntil: warrantyUntil || '',
      },
      ...prev,
    ]);
    setName('');
    setPrice('');
    setWarrantyUntil('');
    showToast('Added gadget to Cost-Per-Use & Warranty Tracker', 'success');
  };

  return (
    <ThemeCard className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
            <Laptop className="w-4 h-4 text-sky-400" />
            Gadget &amp; Warranty Cost-Per-Use Tracker
          </h3>
          <p className="text-xs text-[var(--ff-text-muted)]">
            Track daily Cost-Per-Use of your laptop, phone &amp; gear plus warranty expiry alerts
          </p>
        </div>
        <ThemeBadge tone="neutral">{gadgets.length} Items</ThemeBadge>
      </div>

      <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        <ThemeInput
          placeholder="Gadget (e.g., MacBook Air)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="text-xs"
        />
        <ThemeInput
          type="number"
          min="1"
          placeholder="Price (₹)"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          className="text-xs"
        />
        <ThemeInput
          type="date"
          value={purchaseDate}
          onChange={(e) => setPurchaseDate(e.target.value)}
          className="text-xs"
          title="Purchase date"
        />
        <ThemeInput
          type="date"
          value={warrantyUntil}
          onChange={(e) => setWarrantyUntil(e.target.value)}
          className="text-xs"
          title="Warranty expiry date"
        />
        <ThemeButton type="submit" variant="primary" size="sm" className="justify-center">
          <Plus className="w-3.5 h-3.5" /> Add Gear
        </ThemeButton>
      </form>

      {gadgets.length === 0 ? (
        <p className="text-xs text-[var(--ff-text-muted)] text-center py-3">
          Add your laptop, phone, or headphones to see daily cost-per-use and warranty alerts.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {gadgets.map((g) => {
            const m = computeGadgetMetrics(g, todayStr);
            const expiringSoon = m.warrantyDaysLeft !== null && m.warrantyDaysLeft >= 0 && m.warrantyDaysLeft <= 30;
            const expired = m.warrantyDaysLeft !== null && m.warrantyDaysLeft < 0;

            return (
              <div
                key={g.id}
                className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[var(--ff-text-primary)] truncate">{g.name}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs font-mono font-bold text-emerald-400">
                      {formatCurrency(m.costPerUsePaise, currency)}/day
                    </span>
                    <button
                      type="button"
                      onClick={() => setGadgets((prev) => prev.filter((x) => x.id !== g.id))}
                      className="p-1 text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)]"
                      aria-label={`Remove ${g.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="text-[11px] text-[var(--ff-text-muted)] flex flex-wrap items-center gap-2">
                  <span>Paid <span className="font-mono">{formatCurrency(g.pricePaise, currency)}</span></span>
                  <span>· Owned {m.daysOwned}d</span>
                  {m.warrantyDaysLeft !== null && (
                    <span className={expiringSoon || expired ? 'text-rose-400 font-semibold inline-flex items-center gap-1' : 'text-emerald-400'}>
                      {(expiringSoon || expired) && <ShieldAlert className="w-3 h-3" />}
                      {expired ? 'Warranty Expired' : `${m.warrantyDaysLeft}d warranty left`}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </ThemeCard>
  );
};

