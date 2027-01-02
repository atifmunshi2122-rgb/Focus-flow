import React, { useMemo } from 'react';
import { CalendarCheck2, Flame, ShieldAlert, ShieldCheck, Wallet } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { formatCurrency } from '../../lib/currency.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import {
  computeCashflowRunway,
  computeNoSpendSummary,
} from '../../lib/noSpendAndRunwayEngine.ts';
import type { Bill, ExpenseTransaction, SubscriptionPlan } from '../../types/index.ts';
import { ThemeBadge, ThemeCard } from '../ui/ThemePrimitives.tsx';

interface NoSpendAndRunwayCardProps {
  availableBalancePaise: number;
  expenses: ExpenseTransaction[];
  bills: Bill[];
  subscriptions: SubscriptionPlan[];
}

export const NoSpendAndRunwayCard: React.FC<NoSpendAndRunwayCardProps> = ({
  availableBalancePaise,
  expenses,
  bills,
  subscriptions,
}) => {
  const { currency, settings } = useApp();
  const todayStr = useMemo(
    () => getTodayDateString(settings?.timezone || DEFAULT_TIMEZONE),
    [settings?.timezone]
  );

  const noSpend = useMemo(
    () => computeNoSpendSummary(expenses, todayStr),
    [expenses, todayStr]
  );

  const runway = useMemo(
    () =>
      computeCashflowRunway({
        availableBalancePaise,
        expenses,
        bills,
        subscriptions,
        todayStr,
      }),
    [availableBalancePaise, expenses, bills, subscriptions, todayStr]
  );

  const isZeroDataOnboarding =
    runway.availableBalancePaise === 0 &&
    runway.upcomingBillsPaise === 0 &&
    runway.effectiveDailyBurnPaise === 0;

  const runwayTone = isZeroDataOnboarding
    ? 'neutral'
    : runway.status === 'healthy'
    ? 'success'
    : runway.status === 'caution'
    ? 'warning'
    : 'danger';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* 1. No-Spend Day Challenge */}
      <ThemeCard className="p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
              <CalendarCheck2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
                No-Spend Day Challenge
              </h3>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Days this month with ₹0 variable/discretionary spending
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <ThemeBadge tone="success">
              {noSpend.noSpendCount}/{noSpend.elapsedDays} days
            </ThemeBadge>
            <ThemeBadge tone={noSpend.currentStreak > 0 ? 'warning' : 'neutral'}>
              <Flame className="w-3 h-3 mr-0.5 inline" />
              {noSpend.currentStreak}d streak
            </ThemeBadge>
          </div>
        </div>

        {/* Month Day Cells */}
        <div className="grid grid-cols-7 sm:grid-cols-10 gap-1.5">
          {noSpend.days.map((d) => (
            <div
              key={d.date}
              title={
                d.isNoSpend
                  ? `${d.date}: No-Spend Day! (₹0 variable)`
                  : `${d.date}: Spent ${formatCurrency(d.variableSpendPaise, currency)}`
              }
              className={`h-8 rounded-lg border flex flex-col items-center justify-center text-[10px] font-mono font-bold transition-transform ${
                d.isNoSpend
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                  : 'bg-[var(--ff-surface-subtle)] border-[var(--ff-border-color)] text-[var(--ff-text-muted)]'
              } ${d.isToday ? 'ring-1 ring-[var(--ff-accent)]' : ''}`}
            >
              <span>{d.dayNum}</span>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between text-[11px] text-[var(--ff-text-muted)] pt-1 border-t border-[var(--ff-border-color)]">
          <span>Best No-Spend Streak: <strong className="text-[var(--ff-text-primary)] font-mono">{noSpend.bestStreak}d</strong></span>
          <span className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500/30 border border-emerald-500/50" /> ₹0 Spend
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]" /> Spent
            </span>
          </span>
        </div>
      </ThemeCard>

      {/* 2. Cashflow Runway ("Safe until DD MMM") */}
      <ThemeCard className="p-4 sm:p-5 flex flex-col justify-between gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                isZeroDataOnboarding
                  ? 'bg-[var(--ff-surface-subtle)] text-[var(--ff-accent-text)]'
                  : runway.status === 'healthy'
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : runway.status === 'caution'
                  ? 'bg-amber-500/15 text-amber-400'
                  : 'bg-rose-500/15 text-rose-400'
              }`}
            >
              {!isZeroDataOnboarding && runway.status === 'critical' ? (
                <ShieldAlert className="w-4 h-4" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Cashflow Runway Forecast
              </h3>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Recorded net cash minus 30d unpaid bills vs burn &amp; subscriptions (excl. unrecorded bank balances)
              </p>
            </div>
          </div>

          <ThemeBadge tone={runwayTone}>
            {isZeroDataOnboarding
              ? 'Setup Needed'
              : runway.runwayDays === null
              ? 'Safe 90+ days'
              : `${runway.runwayDays} days left`}
          </ThemeBadge>
        </div>

        {isZeroDataOnboarding ? (
          <div className="p-4 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] space-y-1.5">
            <span className="text-xs font-bold text-[var(--ff-text-primary)] block">
              Add a starting balance or recurring bill to forecast runway
            </span>
            <p className="text-[11px] text-[var(--ff-text-muted)] leading-relaxed">
              Once you log an income/allowance or recurring bill, FocusFlow will calculate your daily burn rate and safe-until date automatically.
            </p>
          </div>
        ) : (
        <div className="p-3.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)] block">
              Safe Until
            </span>
            <span className="text-lg sm:text-xl font-black font-mono text-[var(--ff-text-primary)]">
              {runway.safeUntilLabel}
            </span>
          </div>
          <div className="text-right">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)] block">
              Daily Burn Rate
            </span>
            <span className="text-sm font-bold font-mono text-amber-400">
              {formatCurrency(runway.effectiveDailyBurnPaise, currency)}/day
            </span>
          </div>
        </div>
        )}

        <div className="grid grid-cols-3 gap-2 text-[11px]">
          <div className="p-2.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
            <span className="text-[10px] text-[var(--ff-text-muted)] block">Net Balance</span>
            <span className="font-mono font-bold text-[var(--ff-text-primary)] flex items-center gap-1 mt-0.5">
              <Wallet className="w-3 h-3 text-[var(--ff-accent-text)] shrink-0" />
              {formatCurrency(runway.availableBalancePaise, currency, { compact: true })}
            </span>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
            <span className="text-[10px] text-[var(--ff-text-muted)] block">Unpaid Bills</span>
            <span className="font-mono font-bold text-rose-400 block mt-0.5">
              {formatCurrency(runway.upcomingBillsPaise, currency, { compact: true })}
            </span>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
            <span className="text-[10px] text-[var(--ff-text-muted)] block">Subs / Mo</span>
            <span className="font-mono font-bold text-[var(--ff-text-secondary)] block mt-0.5">
              {formatCurrency(runway.monthlySubsPaise, currency, { compact: true })}
            </span>
          </div>
        </div>
      </ThemeCard>
    </div>
  );
};
