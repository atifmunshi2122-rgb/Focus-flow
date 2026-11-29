import type { ExpenseTransaction, SubscriptionPlan } from '../types/index.ts';

export interface PaydaySplitResult {
  totalRupees: number;
  needsRupees: number;
  wantsRupees: number;
  savingsRupees: number;
  ratios: { needs: number; wants: number; savings: number };
}

export function computePaydaySplit(
  amountRupees: number,
  ratios: { needs: number; wants: number; savings: number } = { needs: 50, wants: 30, savings: 20 }
): PaydaySplitResult {
  const safeAmt = Math.max(0, Number.isFinite(amountRupees) ? amountRupees : 0);
  const sum = Math.max(1, ratios.needs + ratios.wants + ratios.savings);
  const needsRupees = Math.round((safeAmt * ratios.needs) / sum);
  const wantsRupees = Math.round((safeAmt * ratios.wants) / sum);
  const savingsRupees = Math.max(0, Math.round(safeAmt) - needsRupees - wantsRupees);
  return {
    totalRupees: Math.round(safeAmt),
    needsRupees,
    wantsRupees,
    savingsRupees,
    ratios,
  };
}

export interface RoundUpJarSummary {
  stepRupees: number;
  eligibleCount: number;
  totalRoundUpPaise: number;
}

export function computeSpareChangeRoundUp(
  expenses: ExpenseTransaction[],
  stepRupees: 10 | 50 | 100 = 10,
  monthPrefix?: string
): RoundUpJarSummary {
  const stepPaise = stepRupees * 100;
  let eligibleCount = 0;
  let totalRoundUpPaise = 0;

  for (const e of expenses) {
    if (e.deletedAt || e.type !== 'variable') continue;
    if (monthPrefix && !(e.date || '').startsWith(monthPrefix)) continue;
    const amt = e.amountPaise || 0;
    if (amt <= 0) continue;
    const rem = amt % stepPaise;
    if (rem === 0) continue;
    totalRoundUpPaise += stepPaise - rem;
    eligibleCount++;
  }

  return { stepRupees, eligibleCount, totalRoundUpPaise };
}

export interface DuplicateSpendAlert {
  id: string;
  description: string;
  amountPaise: number;
  dateA: string;
  dateB: string;
}

export function detectDuplicateExpenses(expenses: ExpenseTransaction[]): DuplicateSpendAlert[] {
  const active = expenses
    .filter((e) => !e.deletedAt && (e.amountPaise || 0) > 0 && Boolean(e.date))
    .slice()
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  const alerts: DuplicateSpendAlert[] = [];
  const seenPairs = new Set<string>();

  for (let i = 0; i < active.length; i++) {
    const a = active[i];
    const timeA = new Date(`${a.date}T12:00:00Z`).getTime();
    if (!Number.isFinite(timeA)) continue;
    const normA = (a.description || '').trim().toLowerCase();
    for (let j = i + 1; j < active.length; j++) {
      const b = active[j];
      if (a.amountPaise !== b.amountPaise) continue;
      const timeB = new Date(`${b.date}T12:00:00Z`).getTime();
      if (!Number.isFinite(timeB)) continue;
      const diffDays = Math.abs(timeB - timeA) / (1000 * 60 * 60 * 24);
      if (diffDays > 1) continue;
      const normB = (b.description || '').trim().toLowerCase();
      if (normA && normB && (normA === normB || normA.includes(normB) || normB.includes(normA))) {
        const key = `${a.id}_${b.id}`;
        if (!seenPairs.has(key)) {
          seenPairs.add(key);
          alerts.push({
            id: key,
            description: a.description || b.description || 'Expense',
            amountPaise: a.amountPaise,
            dateA: a.date,
            dateB: b.date,
          });
        }
      }
    }
  }
  return alerts;
}

export interface UpcomingRenewalAlert {
  id: string;
  name: string;
  daysUntil: number;
  amountPaise: number;
  billingCycle: SubscriptionPlan['billingCycle'];
  estimatedAnnualSwitchSavingsPaise: number;
}

export function computeSubscriptionRenewalAlerts(
  subscriptions: SubscriptionPlan[],
  todayStr: string,
  withinDays = 5
): UpcomingRenewalAlert[] {
  const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
  const alerts: UpcomingRenewalAlert[] = [];

  for (const sub of subscriptions) {
    if (sub.status !== 'active' || !sub.nextRenewalDate) continue;
    const dueMs = new Date(`${sub.nextRenewalDate}T00:00:00`).getTime();
    if (!Number.isFinite(dueMs)) continue;
    const daysUntil = Math.ceil((dueMs - todayMs) / (1000 * 60 * 60 * 24));
    if (daysUntil < 0 || daysUntil > withinDays) continue;

    // Typical annual billing saves ~2 months (~16.7%) on monthly plans
    const estimatedAnnualSwitchSavingsPaise =
      sub.billingCycle === 'monthly' ? Math.round((sub.amountPaise || 0) * 2) : 0;

    alerts.push({
      id: sub.id,
      name: sub.name,
      daysUntil,
      amountPaise: sub.amountPaise || 0,
      billingCycle: sub.billingCycle,
      estimatedAnnualSwitchSavingsPaise,
    });
  }

  return alerts.sort((a, b) => a.daysUntil - b.daysUntil);
}
