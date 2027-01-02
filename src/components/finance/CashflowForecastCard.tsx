import React, { useMemo } from 'react';
import { CalendarClock, TrendingDown, Repeat, CreditCard } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { formatCurrency } from '../../lib/currency.ts';
import { DEFAULT_TIMEZONE, addDays, getTodayDateString } from '../../lib/dateTime.ts';
import { computeHistoryAwareDailyBurn } from '../../lib/loanClassificationEngine.ts';
import type { Bill, ExpenseTransaction, SubscriptionPlan } from '../../types/index.ts';
import { ThemeCard, ThemeBadge } from '../ui/ThemePrimitives.tsx';

interface CashflowForecastCardProps {
  expenses: ExpenseTransaction[];
  bills: Bill[];
  subscriptions: SubscriptionPlan[];
}

export const CashflowForecastCard: React.FC<CashflowForecastCardProps> = ({
  expenses,
  bills,
  subscriptions,
}) => {
  const { currency, settings } = useApp();
  const tz = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = getTodayDateString(tz);
  const horizon30 = addDays(todayStr, 30);
  const past30 = addDays(todayStr, -30);

  const forecast = useMemo(() => {
    const activeBills = bills.filter(
      (b) => !b.deletedAt && b.status !== 'PAID' && b.dueDate >= todayStr && b.dueDate <= horizon30
    );
    const upcomingBillsPaise = activeBills.reduce((s, b) => s + b.amountPaise, 0);

    const activeSubs = subscriptions.filter(
      (s) => !s.deletedAt && s.status === 'active' && s.nextRenewalDate >= todayStr && s.nextRenewalDate <= horizon30
    );
    const upcomingSubsPaise = activeSubs.reduce((s, sub) => s + sub.amountPaise, 0);

    const burn = computeHistoryAwareDailyBurn(expenses, todayStr, past30, 30);
    const avgDailyVarPaise = burn.avgDailyVariableBurnPaise;
    const projectedVar30Paise = avgDailyVarPaise * 30;

    const totalProjectedOutflowPaise = upcomingBillsPaise + upcomingSubsPaise + projectedVar30Paise;
    const monthlyBudgetPaise = settings?.monthlyBudgetPaise || 0;
    const projectedHeadroomPaise = monthlyBudgetPaise > 0 ? monthlyBudgetPaise - totalProjectedOutflowPaise : null;

    return {
      upcomingBillsCount: activeBills.length,
      upcomingBillsPaise,
      upcomingSubsCount: activeSubs.length,
      upcomingSubsPaise,
      avgDailyVarPaise,
      projectedVar30Paise,
      totalProjectedOutflowPaise,
      projectedHeadroomPaise,
      observedSpanDays: burn.observedSpanDays,
      historyConfidence: burn.confidence,
    };
  }, [bills, subscriptions, expenses, todayStr, horizon30, past30, settings?.monthlyBudgetPaise]);

  return (
    <ThemeCard className="p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-[var(--ff-accent-text)]" />
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
            30-Day Cashflow Forecast
          </h3>
          <ThemeBadge tone="accent">Deterministic</ThemeBadge>
        </div>
        <span className="text-xs font-mono font-bold text-[var(--ff-danger)]">
          Projected Outflow: {formatCurrency(forecast.totalProjectedOutflowPaise, currency)}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <div className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
          <div className="flex items-center justify-between text-[var(--ff-text-muted)] mb-1">
            <span>Upcoming Bills (30d)</span>
            <CreditCard className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="text-sm font-mono font-bold text-[var(--ff-text-primary)]">
            {formatCurrency(forecast.upcomingBillsPaise, currency)}
          </div>
          <span className="text-[10px] text-[var(--ff-text-muted)]">
            {forecast.upcomingBillsCount} pending bill{forecast.upcomingBillsCount === 1 ? '' : 's'}
          </span>
        </div>

        <div className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
          <div className="flex items-center justify-between text-[var(--ff-text-muted)] mb-1">
            <span>Renewing Subs (30d)</span>
            <Repeat className="w-3.5 h-3.5 text-indigo-400" />
          </div>
          <div className="text-sm font-mono font-bold text-[var(--ff-text-primary)]">
            {formatCurrency(forecast.upcomingSubsPaise, currency)}
          </div>
          <span className="text-[10px] text-[var(--ff-text-muted)]">
            {forecast.upcomingSubsCount} active renewal{forecast.upcomingSubsCount === 1 ? '' : 's'}
          </span>
        </div>

        <div className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
          <div className="flex items-center justify-between text-[var(--ff-text-muted)] mb-1">
            <span>Variable Run-Rate (30d)</span>
            <TrendingDown className="w-3.5 h-3.5 text-rose-400" />
          </div>
          <div className="text-sm font-mono font-bold text-[var(--ff-text-primary)]">
            {formatCurrency(forecast.projectedVar30Paise, currency)}
          </div>
          <span className="text-[10px] text-[var(--ff-text-muted)]">
            ~{formatCurrency(forecast.avgDailyVarPaise, currency)}/day avg ({forecast.observedSpanDays > 0 ? `${forecast.observedSpanDays}d history` : 'no spend history'}{forecast.historyConfidence === 'insufficient' || forecast.historyConfidence === 'low' ? ' · low confidence' : ''})
          </span>
        </div>
      </div>

      {forecast.projectedHeadroomPaise !== null && (
        <div
          className={`px-3 py-2 rounded-xl text-xs font-medium border ${
            forecast.projectedHeadroomPaise >= 0
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400'
              : 'bg-rose-500/10 border-rose-500/25 text-rose-400'
          }`}
        >
          {forecast.projectedHeadroomPaise >= 0
            ? `30-day rolling projection is ${formatCurrency(forecast.projectedHeadroomPaise, currency)} below your calendar-month budget ceiling.`
            : `30-day rolling projection exceeds your calendar-month budget ceiling by ${formatCurrency(Math.abs(forecast.projectedHeadroomPaise), currency)} at current pace.`}
        </div>
      )}
    </ThemeCard>
  );
};
