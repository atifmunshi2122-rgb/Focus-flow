/**
 * Deterministic Bill & Subscription Price-Hike Detector (Zero AI)
 * Flags any active subscription or recurring bill whose current amount
 * exceeds the trailing 3-month historical average by more than thresholdPct (default 10%).
 */

import type { ExpenseTransaction, SubscriptionPlan } from '../types/index.ts';

export interface PriceHikeAlert {
  id: string;
  name: string;
  currentAmountPaise: number;
  previousAvgPaise: number;
  deltaPaise: number;
  increasePct: number;
  annualizedExtraPaise: number;
  sampleCount: number;
  billingCycle: SubscriptionPlan['billingCycle'];
}

function normalizeLabel(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesSubscription(sub: SubscriptionPlan, exp: ExpenseTransaction): boolean {
  const subKey = normalizeLabel(sub.name);
  if (!subKey || subKey.length < 3) return false;
  const expText = normalizeLabel(`${exp.description || ''} ${exp.notes || ''}`);
  if (!expText) return false;
  return expText.includes(subKey);
}

function annualMultiplier(cycle: SubscriptionPlan['billingCycle']): number {
  if (cycle === 'yearly') return 1;
  if (cycle === 'quarterly') return 4;
  return 12;
}

function lookbackDaysForCycle(cycle: SubscriptionPlan['billingCycle'], defaultDays: number): number {
  if (cycle === 'yearly') return Math.max(defaultDays, 400);
  if (cycle === 'quarterly') return Math.max(defaultDays, 200);
  return defaultDays;
}

export function detectPriceHikes(
  subscriptions: SubscriptionPlan[],
  expenses: ExpenseTransaction[],
  todayStr: string,
  thresholdPct = 10,
  lookbackDays = 95
): PriceHikeAlert[] {
  const todayMs = new Date(`${todayStr}T12:00:00Z`).getTime();
  if (!Number.isFinite(todayMs)) return [];

  const datedExpenses = expenses
    .filter((e) => !e.deletedAt && Boolean(e.date) && e.amountPaise > 0)
    .map((e) => ({
      expense: e,
      ms: new Date(`${e.date.slice(0, 10)}T12:00:00Z`).getTime(),
    }))
    .filter((item) => Number.isFinite(item.ms) && item.ms <= todayMs);

  const alerts: PriceHikeAlert[] = [];

  for (const sub of subscriptions) {
    if (sub.deletedAt || sub.status !== 'active' || sub.amountPaise <= 0) continue;

    const cycleCutoffMs = todayMs - lookbackDaysForCycle(sub.billingCycle, lookbackDays) * 86400000;
    const matching = datedExpenses
      .filter((item) => item.ms >= cycleCutoffMs && matchesSubscription(sub, item.expense))
      .map((item) => item.expense);
    if (matching.length === 0) continue;

    const totalPaise = matching.reduce((sum, e) => sum + e.amountPaise, 0);
    const avgPaise = Math.round(totalPaise / matching.length);
    if (avgPaise <= 0) continue;

    const deltaPaise = sub.amountPaise - avgPaise;
    const increasePct = (deltaPaise / avgPaise) * 100;

    if (increasePct > thresholdPct) {
      alerts.push({
        id: sub.id,
        name: sub.name,
        currentAmountPaise: sub.amountPaise,
        previousAvgPaise: avgPaise,
        deltaPaise,
        increasePct: Math.round(increasePct * 10) / 10,
        annualizedExtraPaise: deltaPaise * annualMultiplier(sub.billingCycle),
        sampleCount: matching.length,
        billingCycle: sub.billingCycle,
      });
    }
  }

  return alerts.sort((a, b) => b.increasePct - a.increasePct);
}
