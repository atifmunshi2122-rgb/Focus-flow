/**
 * Deterministic Duplicate & Micro-Leak Transaction Scanner (Zero AI)
 * - Flags possible duplicate expenses (same amountPaise + category within 24h / 1 day)
 * - Aggregates monthly micro-leaks (< ₹100 / 10,000 paise)
 */

export interface ScannableTransaction {
  id: string;
  type: 'income' | 'fixed' | 'variable';
  name: string;
  category: string;
  amountPaise: number;
  date: string; // YYYY-MM-DD
}

export interface DuplicateGroup {
  key: string;
  category: string;
  amountPaise: number;
  dates: string[];
  ids: string[];
  names: string[];
}

export interface TransactionScanReport {
  duplicates: DuplicateGroup[];
  microLeakCount: number;
  microLeakTotalPaise: number;
  microLeakItems: ScannableTransaction[];
  thresholdPaise: number;
}

export function scanTransactions(
  transactions: ScannableTransaction[],
  monthKey: string,
  microLeakThresholdPaise = 10_000 // ₹100
): TransactionScanReport {
  const expenses = transactions.filter(
    (t) => t.type !== 'income' && t.amountPaise > 0 && Boolean(t.date)
  );

  // 1. Duplicate detection: same amountPaise + normalized category within 1 day (24h)
  const sorted = [...expenses].sort((a, b) => a.date.localeCompare(b.date));
  const usedPairs = new Set<string>();
  const duplicates: DuplicateGroup[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    const aMs = new Date(`${a.date.slice(0, 10)}T12:00:00Z`).getTime();
    if (!Number.isFinite(aMs)) continue;

    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      const bMs = new Date(`${b.date.slice(0, 10)}T12:00:00Z`).getTime();
      if (!Number.isFinite(bMs)) continue;
      if (bMs - aMs > 86_400_000) break; // sorted by date, no more within 24h

      const catA = (a.category || '').trim().toLowerCase();
      const catB = (b.category || '').trim().toLowerCase();
      if (a.amountPaise === b.amountPaise && catA === catB) {
        const key = `${a.id}|${b.id}`;
        if (!usedPairs.has(key)) {
          usedPairs.add(key);
          duplicates.push({
            key,
            category: a.category || 'Uncategorized',
            amountPaise: a.amountPaise,
            dates: [a.date.slice(0, 10), b.date.slice(0, 10)],
            ids: [a.id, b.id],
            names: [a.name, b.name],
          });
        }
      }
    }
  }

  // 2. Micro-leak detection for the given month (strictly < thresholdPaise)
  const microLeakItems = expenses.filter(
    (e) => e.date.startsWith(monthKey) && e.amountPaise < microLeakThresholdPaise
  );
  const microLeakTotalPaise = microLeakItems.reduce((sum, e) => sum + e.amountPaise, 0);

  return {
    duplicates,
    microLeakCount: microLeakItems.length,
    microLeakTotalPaise,
    microLeakItems,
    thresholdPaise: microLeakThresholdPaise,
  };
}
