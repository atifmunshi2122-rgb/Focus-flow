/**
 * 100% Deterministic No-Spend Day Challenge & Cashflow Runway Engine (Zero-AI)
 */

import type { Bill, ExpenseTransaction, SubscriptionPlan } from '../types/index.ts';
import { addDays } from './dateTime.ts';

export interface NoSpendDayCell {
  date: string;
  dayNum: number;
  variableSpendPaise: number;
  isNoSpend: boolean;
  isToday: boolean;
}

export interface NoSpendSummary {
  monthPrefix: string;
  days: NoSpendDayCell[];
  noSpendCount: number;
  elapsedDays: number;
  currentStreak: number;
  bestStreak: number;
}

export interface CashflowRunwaySummary {
  availableBalancePaise: number;
  avgDailyVariableBurnPaise: number;
  upcomingBillsPaise: number;
  monthlySubsPaise: number;
  effectiveDailyBurnPaise: number;
  runwayDays: number | null; // null = infinite/zero burn
  safeUntilDate: string | null; // YYYY-MM-DD
  safeUntilLabel: string;
  status: 'healthy' | 'caution' | 'critical';
}

export function computeNoSpendSummary(
  expenses: ExpenseTransaction[],
  todayStr: string
): NoSpendSummary {
  const monthPrefix = todayStr.slice(0, 7);
  const todayDayNum = Math.max(1, Math.min(31, Number(todayStr.slice(8, 10)) || 1));

  const dailySpend = new Map<string, number>();
  for (const e of expenses) {
    if (e.deletedAt) continue;
    // Count variable/discretionary spends against No-Spend challenge (fixed bills/rent excluded)
    if (e.type === 'fixed') continue;
    if (!e.date?.startsWith(monthPrefix)) continue;
    dailySpend.set(e.date, (dailySpend.get(e.date) || 0) + (e.amountPaise || 0));
  }

  const days: NoSpendDayCell[] = [];
  let noSpendCount = 0;
  let bestStreak = 0;
  let runningStreak = 0;

  for (let d = 1; d <= todayDayNum; d++) {
    const iso = `${monthPrefix}-${String(d).padStart(2, '0')}`;
    const spent = dailySpend.get(iso) || 0;
    const isNoSpend = spent === 0;
    if (isNoSpend) {
      noSpendCount++;
      runningStreak++;
      if (runningStreak > bestStreak) bestStreak = runningStreak;
    } else {
      runningStreak = 0;
    }
    days.push({
      date: iso,
      dayNum: d,
      variableSpendPaise: spent,
      isNoSpend,
      isToday: iso === todayStr,
    });
  }

  return {
    monthPrefix,
    days,
    noSpendCount,
    elapsedDays: todayDayNum,
    currentStreak: runningStreak,
    bestStreak,
  };
}

export function computeCashflowRunway(input: {
  availableBalancePaise: number;
  expenses: ExpenseTransaction[];
  bills: Bill[];
  subscriptions: SubscriptionPlan[];
  todayStr: string;
}): CashflowRunwaySummary {
  const { availableBalancePaise, expenses, bills, subscriptions, todayStr } = input;
  const cutoff30 = addDays(todayStr, -29);

  let last30VariablePaise = 0;
  for (const e of expenses) {
    if (e.deletedAt || e.type === 'fixed') continue;
    if (e.date >= cutoff30 && e.date <= todayStr) {
      last30VariablePaise += e.amountPaise || 0;
    }
  }
  const avgDailyVariableBurnPaise = Math.round(last30VariablePaise / 30);

  const upcomingBillsPaise = bills
    .filter((b) => !b.deletedAt && b.status !== 'PAID')
    .reduce((sum, b) => sum + (b.amountPaise || 0), 0);

  const monthlySubsPaise = subscriptions
    .filter((s) => !s.deletedAt && s.status === 'active')
    .reduce((sum, s) => {
      const amt = s.amountPaise || 0;
      if (s.billingCycle === 'yearly') return sum + Math.round(amt / 12);
      if (s.billingCycle === 'quarterly') return sum + Math.round(amt / 3);
      return sum + amt;
    }, 0);

  const effectiveDailyBurnPaise = avgDailyVariableBurnPaise + Math.round(monthlySubsPaise / 30);
  const netAfterUpcomingBills = availableBalancePaise - upcomingBillsPaise;

  if (netAfterUpcomingBills <= 0) {
    return {
      availableBalancePaise,
      avgDailyVariableBurnPaise,
      upcomingBillsPaise,
      monthlySubsPaise,
      effectiveDailyBurnPaise,
      runwayDays: 0,
      safeUntilDate: todayStr,
      safeUntilLabel: 'Action Needed Today',
      status: 'critical',
    };
  }

  if (effectiveDailyBurnPaise <= 0) {
    return {
      availableBalancePaise,
      avgDailyVariableBurnPaise,
      upcomingBillsPaise,
      monthlySubsPaise,
      effectiveDailyBurnPaise: 0,
      runwayDays: null,
      safeUntilDate: null,
      safeUntilLabel: '90+ days (Zero Burn)',
      status: 'healthy',
    };
  }

  const runwayDays = Math.min(365, Math.floor(netAfterUpcomingBills / effectiveDailyBurnPaise));
  const safeUntilDate = addDays(todayStr, runwayDays);
  const parsed = new Date(`${safeUntilDate}T12:00:00Z`);
  const safeUntilLabel = Number.isNaN(parsed.getTime())
    ? safeUntilDate
    : parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

  const status: CashflowRunwaySummary['status'] =
    runwayDays >= 30 ? 'healthy' : runwayDays >= 12 ? 'caution' : 'critical';

  return {
    availableBalancePaise,
    avgDailyVariableBurnPaise,
    upcomingBillsPaise,
    monthlySubsPaise,
    effectiveDailyBurnPaise,
    runwayDays,
    safeUntilDate,
    safeUntilLabel,
    status,
  };
}
