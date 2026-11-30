import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Coins,
  Copy,
  Repeat,
  Send,
  Split,
} from 'lucide-react';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import {
  computePaydaySplit,
  computeSpareChangeRoundUp,
  computeSubscriptionRenewalAlerts,
  detectDuplicateExpenses,
} from '../../lib/financePowerPack.ts';
import { buildUpiPayUri, isValidUpiVpa } from '../../lib/upiPayLink.ts';
import { formatCurrency } from '../../lib/currency.ts';
import { haptics } from '../../lib/haptics.ts';
import type { CurrencyCode, ExpenseTransaction, SubscriptionPlan } from '../../types/index.ts';

interface FinancePowerPackCardProps {
  expenses: ExpenseTransaction[];
  subscriptions: SubscriptionPlan[];
  todayStr: string;
  currency: CurrencyCode;
}

export const FinancePowerPackCard: React.FC<FinancePowerPackCardProps> = ({
  expenses,
  subscriptions,
  todayStr,
  currency,
}) => {
  const [tab, setTab] = useState<'split' | 'upi' | 'alerts'>('split');

  // Payday Auto-Splitter & Round-Up Jar state
  const [paydayAmount, setPaydayAmount] = useState('15000');
  const [needsPct, setNeedsPct] = useState(50);
  const [wantsPct, setWantsPct] = useState(30);
  const [savingsPct, setSavingsPct] = useState(20);
  const [roundStep, setRoundStep] = useState<10 | 50 | 100>(10);

  // 1-Tap UPI Settle state
  const [upiVpa, setUpiVpa] = useState('');
  const [upiName, setUpiName] = useState('');
  const [upiAmount, setUpiAmount] = useState('');
  const [upiNote, setUpiNote] = useState('Split Settlement');
  const [copiedUri, setCopiedUri] = useState(false);

  const monthPrefix = todayStr.slice(0, 7);

  const splitResult = useMemo(
    () =>
      computePaydaySplit(Number(paydayAmount) || 0, {
        needs: needsPct,
        wants: wantsPct,
        savings: savingsPct,
      }),
    [paydayAmount, needsPct, wantsPct, savingsPct]
  );

  const roundUpSummary = useMemo(
    () => computeSpareChangeRoundUp(expenses, roundStep, monthPrefix),
    [expenses, roundStep, monthPrefix]
  );

  const duplicateAlerts = useMemo(() => detectDuplicateExpenses(expenses), [expenses]);
  const renewalAlerts = useMemo(
    () => computeSubscriptionRenewalAlerts(subscriptions, todayStr, 5),
    [subscriptions, todayStr]
  );

  const totalAlerts = duplicateAlerts.length + renewalAlerts.length;

  const validUpi = isValidUpiVpa(upiVpa) && Number(upiAmount) > 0;
  const generatedUpiUri = validUpi
    ? buildUpiPayUri({
        vpa: upiVpa,
        payeeName: upiName || 'Friend',
        amountRupees: Number(upiAmount),
        note: upiNote,
      })
    : '';

  const copyTimerRef = React.useRef<number | null>(null);
  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyUpi = () => {
    if (!generatedUpiUri) return;
    haptics.tap();
    void navigator.clipboard
      ?.writeText(generatedUpiUri)
      .then(() => {
        setCopiedUri(true);
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => setCopiedUri(false), 2000);
      })
      .catch(() => {});
  };

  return (
    <ThemeCard className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--ff-border-color)]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="p-2 rounded-xl bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)] shrink-0">
            <Coins className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)] truncate">
              India Finance Power Pack
            </h3>
            <p className="text-[11px] text-[var(--ff-text-muted)] truncate">
              Payday splitter, spare-change round-up jar, 1-tap UPI settle &amp; leak detector
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] overflow-x-auto no-scrollbar max-w-full">
          {[
            { id: 'split' as const, label: 'Splitter & Jar', icon: Split },
            { id: 'upi' as const, label: 'UPI Settle', icon: Send },
            {
              id: 'alerts' as const,
              label: totalAlerts > 0 ? `Alerts (${totalAlerts})` : 'Alerts',
              icon: AlertTriangle,
            },
          ].map((item) => {
            const Icon = item.icon;
            const act = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  haptics.tap();
                  setTab(item.id);
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all ${
                  act
                    ? 'bg-[var(--ff-accent)] text-[var(--ff-accent-contrast)] shadow-xs'
                    : 'text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: Payday Auto-Splitter + Spare-Change Round-Up Jar */}
      {tab === 'split' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="ff-surface-subtle p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--ff-text-primary)]">
                Allowance / Payday Auto-Splitter
              </span>
              <ThemeBadge tone="accent">
                {needsPct}/{wantsPct}/{savingsPct}
              </ThemeBadge>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <label className="col-span-2 sm:col-span-1 space-y-1">
                <span className="text-[10px] font-semibold uppercase text-[var(--ff-text-muted)]">
                  Amount ({currency})
                </span>
                <input
                  type="number"
                  min={0}
                  value={paydayAmount}
                  onChange={(e) => setPaydayAmount(e.target.value)}
                  className="ff-input px-2.5 py-1.5 text-xs font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-semibold uppercase text-[var(--ff-text-muted)]">
                  Needs %
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={needsPct}
                  onChange={(e) => setNeedsPct(Number(e.target.value) || 0)}
                  className="ff-input px-2 py-1.5 text-xs font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-semibold uppercase text-[var(--ff-text-muted)]">
                  Wants %
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={wantsPct}
                  onChange={(e) => setWantsPct(Number(e.target.value) || 0)}
                  className="ff-input px-2 py-1.5 text-xs font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-semibold uppercase text-[var(--ff-text-muted)]">
                  Save %
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={savingsPct}
                  onChange={(e) => setSavingsPct(Number(e.target.value) || 0)}
                  className="ff-input px-2 py-1.5 text-xs font-mono"
                />
              </label>
            </div>

            {needsPct + wantsPct + savingsPct !== 100 && (
              <div className="text-[11px] font-semibold text-amber-400">
                Split sum is {needsPct + wantsPct + savingsPct}% (recommended: 100%).
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 pt-1">
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
                <div className="text-[10px] text-[var(--ff-text-muted)] font-semibold">Needs</div>
                <div className="text-sm font-black font-mono tabular-nums text-[var(--ff-text-primary)]">
                  {formatCurrency(Math.round(splitResult.needsRupees * 100), currency)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
                <div className="text-[10px] text-[var(--ff-text-muted)] font-semibold">Wants</div>
                <div className="text-sm font-black font-mono tabular-nums text-amber-400">
                  {formatCurrency(Math.round(splitResult.wantsRupees * 100), currency)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
                <div className="text-[10px] text-[var(--ff-text-muted)] font-semibold">Savings</div>
                <div className="text-sm font-black font-mono tabular-nums text-emerald-400">
                  {formatCurrency(Math.round(splitResult.savingsRupees * 100), currency)}
                </div>
              </div>
            </div>
          </div>

          <div className="ff-surface-subtle p-3.5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[var(--ff-text-primary)]">
                  Spare-Change Round-Up Jar
                </div>
                <div className="text-[11px] text-[var(--ff-text-muted)]">
                  Auto-computed from {roundUpSummary.eligibleCount} variable spends this month
                </div>
              </div>
              <div className="flex items-center gap-1">
                {([10, 50, 100] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setRoundStep(s)}
                    className={`px-2 py-1 rounded-md text-[11px] font-mono font-bold border transition-colors ${
                      roundStep === s
                        ? 'bg-[var(--ff-accent)] text-[var(--ff-accent-contrast)] border-transparent'
                        : 'border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]'
                    }`}
                  >
                    ₹{s}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[var(--ff-surface-card)] border border-emerald-500/25 flex items-center justify-between gap-3">
              <div>
                <div className="text-[10px] uppercase tracking-wider font-bold text-emerald-400">
                  Virtual Jar Balance ({monthPrefix})
                </div>
                <div className="text-2xl font-black font-mono tabular-nums text-[var(--ff-text-primary)] mt-0.5">
                  {formatCurrency(roundUpSummary.totalRoundUpPaise, currency)}
                </div>
              </div>
              <ThemeBadge tone="success">Nearest ₹{roundStep}</ThemeBadge>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: 1-Tap UPI Settle Deep-Link */}
      {tab === 'upi' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <input
              type="text"
              value={upiVpa}
              onChange={(e) => setUpiVpa(e.target.value)}
              placeholder="friend@okaxis"
              className="ff-input px-3 py-2 text-xs font-mono"
              aria-label="Payee UPI ID"
            />
            <input
              type="text"
              value={upiName}
              onChange={(e) => setUpiName(e.target.value)}
              placeholder="Friend's Name"
              className="ff-input px-3 py-2 text-xs"
              aria-label="Payee Name"
            />
            <input
              type="number"
              min={1}
              value={upiAmount}
              onChange={(e) => setUpiAmount(e.target.value)}
              placeholder="Amount (₹)"
              className="ff-input px-3 py-2 text-xs font-mono"
              aria-label="Amount in Rupees"
            />
            <input
              type="text"
              value={upiNote}
              onChange={(e) => setUpiNote(e.target.value)}
              placeholder="Note (e.g. Dinner split)"
              className="ff-input px-3 py-2 text-xs"
              aria-label="Payment note"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-[var(--ff-text-muted)]">
              {validUpi
                ? 'Ready — opens directly in GPay, PhonePe, Paytm, or BHIM on mobile.'
                : 'Enter a valid UPI ID (name@bank) and amount to generate a 1-tap settle link.'}
            </span>
            <div className="flex items-center gap-2">
              <ThemeButton
                variant="secondary"
                size="sm"
                disabled={!validUpi}
                onClick={handleCopyUpi}
              >
                {copiedUri ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedUri ? 'Copied URI' : 'Copy UPI Link'}</span>
              </ThemeButton>
              {validUpi && (
                <a
                  href={generatedUpiUri}
                  className="ff-btn ff-btn-primary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <span>Pay via UPI App</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Duplicate Spend Detector & Subscription Renewal Countdown */}
      {tab === 'alerts' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="ff-surface-subtle p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                <Repeat className="w-3.5 h-3.5 text-amber-400" />
                Renewals Due in 5 Days
              </span>
              <ThemeBadge tone={renewalAlerts.length > 0 ? 'warning' : 'success'}>
                {renewalAlerts.length}
              </ThemeBadge>
            </div>
            {renewalAlerts.length === 0 ? (
              <p className="text-xs text-[var(--ff-text-muted)]">
                No active subscriptions renewing within the next 5 days.
              </p>
            ) : (
              <div className="space-y-1.5">
                {renewalAlerts.map((sub) => (
                  <div
                    key={sub.id}
                    className="p-2 rounded-lg bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[var(--ff-text-primary)] truncate">
                        {sub.name}
                      </div>
                      <div className="text-[11px] text-[var(--ff-text-muted)]">
                        {sub.daysUntil === 0 ? 'Renews today' : `In ${sub.daysUntil}d`}
                        {sub.estimatedAnnualSwitchSavingsPaise > 0 &&
                          ` · Annual saves ~${formatCurrency(sub.estimatedAnnualSwitchSavingsPaise, currency)}/yr`}
                      </div>
                    </div>
                    <span className="font-mono font-bold shrink-0">
                      {formatCurrency(sub.amountPaise, currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="ff-surface-subtle p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                Possible Duplicate Spends (24h)
              </span>
              <ThemeBadge tone={duplicateAlerts.length > 0 ? 'danger' : 'success'}>
                {duplicateAlerts.length}
              </ThemeBadge>
            </div>
            {duplicateAlerts.length === 0 ? (
              <p className="text-xs text-[var(--ff-text-muted)]">
                Clean ledger — no duplicate same-merchant charges detected within 24 hours.
              </p>
            ) : (
              <div className="space-y-1.5">
                {duplicateAlerts.slice(0, 4).map((dup) => (
                  <div
                    key={dup.id}
                    className="p-2 rounded-lg bg-[var(--ff-surface-card)] border border-rose-500/25 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[var(--ff-text-primary)] truncate">
                        {dup.description}
                      </div>
                      <div className="text-[11px] text-[var(--ff-text-muted)] font-mono">
                        {dup.dateA} &amp; {dup.dateB}
                      </div>
                    </div>
                    <span className="font-mono font-bold text-rose-400 shrink-0">
                      {formatCurrency(dup.amountPaise, currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </ThemeCard>
  );
};
