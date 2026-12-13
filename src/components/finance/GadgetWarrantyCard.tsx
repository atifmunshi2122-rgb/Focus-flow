import React, { useState } from 'react';
import { Camera, Eye, Laptop, Plus, ShieldAlert, Trash2, X } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { formatCurrency, toPaise } from '../../lib/currency.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import { useUidScopedState } from '../../lib/useUidScopedState.ts';
import { compressReceiptImage } from '../../lib/receiptPhotoHelper.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

export interface GadgetWarrantyItem {
  id: string;
  name: string;
  pricePaise: number;
  purchaseDate: string;
  warrantyUntil: string;
  usesCount?: number;
  receiptDataUrl?: string;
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

  const [gadgets, setGadgets] = useUidScopedState<GadgetWarrantyItem[]>(
    'ff_gadget_warranty_v1_',
    uid,
    () => []
  );
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayStr);
  const [warrantyUntil, setWarrantyUntil] = useState('');
  const [receiptDataUrl, setReceiptDataUrl] = useState<string | undefined>(undefined);
  const [previewReceipt, setPreviewReceipt] = useState<{ name: string; url: string } | null>(null);

  const handleReceiptPick = async (e: React.ChangeEvent<HTMLInputElement>, targetGadgetId?: string) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressReceiptImage(file);
      if (targetGadgetId) {
        setGadgets((prev) =>
          prev.map((x) => (x.id === targetGadgetId ? { ...x, receiptDataUrl: dataUrl } : x))
        );
        showToast('Receipt photo attached', 'success');
      } else {
        setReceiptDataUrl(dataUrl);
        showToast('Receipt photo ready to attach', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not attach receipt', 'error');
    }
  };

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
        receiptDataUrl,
      },
      ...prev,
    ]);
    setName('');
    setPrice('');
    setWarrantyUntil('');
    setReceiptDataUrl(undefined);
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

      <div className="flex items-center gap-2 text-[11px] text-[var(--ff-text-muted)]">
        <label className="cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--ff-border-color)] hover:bg-[var(--ff-surface-hover)] text-[var(--ff-text-secondary)]">
          <Camera className="w-3.5 h-3.5" />
          {receiptDataUrl ? 'Receipt Attached (Replace)' : 'Attach Bill / Receipt Photo'}
          <input type="file" accept="image/*" className="hidden" onChange={(e) => void handleReceiptPick(e)} />
        </label>
        {receiptDataUrl && (
          <button
            type="button"
            onClick={() => setReceiptDataUrl(undefined)}
            className="text-rose-400 hover:underline cursor-pointer"
          >
            Clear photo
          </button>
        )}
      </div>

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
                  {g.receiptDataUrl ? (
                    <button
                      type="button"
                      onClick={() => setPreviewReceipt({ name: g.name, url: g.receiptDataUrl! })}
                      className="cursor-pointer inline-flex items-center gap-1 text-sky-400 hover:underline font-medium"
                    >
                      <Eye className="w-3 h-3" /> View Bill
                    </button>
                  ) : (
                    <label className="cursor-pointer inline-flex items-center gap-1 text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]">
                      <Camera className="w-3 h-3" /> Attach Bill
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => void handleReceiptPick(e, g.id)} />
                    </label>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {previewReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4" onClick={() => setPreviewReceipt(null)}>
          <div className="bg-[var(--ff-surface-elevated)] border border-[var(--ff-border-color)] rounded-2xl p-4 max-w-lg w-full space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Receipt — {previewReceipt.name}</h4>
              <button type="button" onClick={() => setPreviewReceipt(null)} className="cursor-pointer p-1 text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <img src={previewReceipt.url} alt={`Receipt for ${previewReceipt.name}`} className="w-full max-h-[65vh] object-contain rounded-xl bg-black/20" />
          </div>
        </div>
      )}
    </ThemeCard>
  );
};

