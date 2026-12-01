/**
 * Virus — Monthly Allowance Persistence Service
 *
 * Uses Firestore user-private path `users/{userId}/settings/monthly_allowance`
 * (strictly protected by `isOwner(userId)` in firestore.rules) with atomic `runTransaction`
 * for race-free deposits and idempotent month closures, plus per-user localStorage cache/fallback.
 */

import { doc, getDoc, runTransaction, setDoc } from 'firebase/firestore';
import { db } from './firebase.ts';
import type { ExpenseTransaction } from '../types/index.ts';
import {
  appendDepositToLedger,
  createEmptyLedger,
  reconcileMonthlyRenewal,
  type AllowanceDeposit,
  type MonthlyAllowanceLedger,
} from './monthlyAllowanceEngine.ts';

function localKey(userId: string): string {
  return `focusflow_monthly_allowance_v1_${userId}`;
}

export function loadLocalAllowanceLedger(userId: string): MonthlyAllowanceLedger {
  try {
    const raw = localStorage.getItem(localKey(userId));
    if (!raw) return createEmptyLedger(userId);
    const parsed = JSON.parse(raw) as Partial<MonthlyAllowanceLedger>;
    if (!parsed || typeof parsed !== 'object') return createEmptyLedger(userId);
    return {
      schemaVersion: 1,
      userId,
      activeMonthKey: parsed.activeMonthKey || createEmptyLedger(userId).activeMonthKey,
      deposits: Array.isArray(parsed.deposits) ? parsed.deposits : [],
      closedMonths:
        parsed.closedMonths && typeof parsed.closedMonths === 'object' ? parsed.closedMonths : {},
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return createEmptyLedger(userId);
  }
}

export function saveLocalAllowanceLedger(userId: string, ledger: MonthlyAllowanceLedger): void {
  try {
    localStorage.setItem(localKey(userId), JSON.stringify(ledger));
  } catch {
    // ignore quota errors
  }
}

function normalizeRemoteLedger(userId: string, data: unknown): MonthlyAllowanceLedger {
  const base = createEmptyLedger(userId);
  if (!data || typeof data !== 'object') return base;
  const obj = data as Partial<MonthlyAllowanceLedger>;
  return {
    schemaVersion: 1,
    userId,
    activeMonthKey: typeof obj.activeMonthKey === 'string' && /^\d{4}-\d{2}$/.test(obj.activeMonthKey)
      ? obj.activeMonthKey
      : base.activeMonthKey,
    deposits: Array.isArray(obj.deposits) ? obj.deposits : [],
    closedMonths: obj.closedMonths && typeof obj.closedMonths === 'object' ? obj.closedMonths : {},
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : base.updatedAt,
  };
}

export const monthlyAllowanceService = {
  /**
   * Loads the user's private Monthly Allowance ledger and runs automatic Asia/Kolkata
   * month-renewal reconciliation. Persists closed month summaries once per month.
   */
  async loadAndReconcile(params: {
    userId: string;
    isFirebaseSignedIn: boolean;
    expenses: ExpenseTransaction[];
  }): Promise<{ ledger: MonthlyAllowanceLedger; newlyClosedMonths: string[] }> {
    const { userId, isFirebaseSignedIn, expenses } = params;
    let ledger = loadLocalAllowanceLedger(userId);

    if (isFirebaseSignedIn) {
      const ref = doc(db, `users/${userId}/settings/monthly_allowance`);
      try {
        const snap = await getDoc(ref);
        if (snap.exists()) {
          ledger = normalizeRemoteLedger(userId, snap.data());
        } else if (ledger.deposits.length > 0 || Object.keys(ledger.closedMonths).length > 0) {
          // Persist existing local ledger on first cloud sync without losing data
          await setDoc(ref, ledger, { merge: true });
        }
      } catch (err) {
        console.warn('[MonthlyAllowance] Cloud read fallback to local cache:', err);
      }
    }

    const reconciled = reconcileMonthlyRenewal({ ledger, expenses });
    saveLocalAllowanceLedger(userId, reconciled.ledger);

    if (isFirebaseSignedIn && reconciled.mutated) {
      const ref = doc(db, `users/${userId}/settings/monthly_allowance`);
      try {
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          const remote = snap.exists() ? normalizeRemoteLedger(userId, snap.data()) : reconciled.ledger;
          const merged = reconcileMonthlyRenewal({ ledger: remote, expenses });
          tx.set(ref, merged.ledger, { merge: true });
        });
      } catch (err) {
        console.warn('[MonthlyAllowance] Cloud reconciliation write deferred:', err);
      }
    }

    return {
      ledger: reconciled.ledger,
      newlyClosedMonths: reconciled.newlyClosedMonths,
    };
  },

  /**
   * Atomically records a manual allowance deposit using Firestore runTransaction
   * (when signed in) and updates the local mirror. Strictly prevents duplicate deposits.
   */
  async addDeposit(params: {
    userId: string;
    isFirebaseSignedIn: boolean;
    amountPaise: number;
    date: string;
    note?: string;
    idempotencyKey?: string;
    expenses: ExpenseTransaction[];
  }): Promise<{
    ok: boolean;
    duplicate?: boolean;
    error?: string;
    deposit?: AllowanceDeposit;
    ledger: MonthlyAllowanceLedger;
  }> {
    const { userId, isFirebaseSignedIn, amountPaise, date, note, idempotencyKey, expenses } = params;

    if (isFirebaseSignedIn) {
      const ref = doc(db, `users/${userId}/settings/monthly_allowance`);
      try {
        const txResult = await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          const base = snap.exists()
            ? normalizeRemoteLedger(userId, snap.data())
            : loadLocalAllowanceLedger(userId);
          const appended = appendDepositToLedger(base, {
            amountPaise,
            date,
            note,
            idempotencyKey,
          });
          if (!appended.ok) {
            return appended;
          }
          const reconciled = reconcileMonthlyRenewal({ ledger: appended.ledger, expenses });
          tx.set(ref, reconciled.ledger, { merge: true });
          return { ...appended, ledger: reconciled.ledger };
        });

        if (txResult.ok) {
          saveLocalAllowanceLedger(userId, txResult.ledger);
        }
        return txResult;
      } catch (err) {
        console.warn('[MonthlyAllowance] Firestore transaction failed, applying local fallback:', err);
      }
    }

    // Guest / offline fallback
    const base = loadLocalAllowanceLedger(userId);
    const appended = appendDepositToLedger(base, {
      amountPaise,
      date,
      note,
      idempotencyKey,
    });
    if (!appended.ok) return appended;
    const reconciled = reconcileMonthlyRenewal({ ledger: appended.ledger, expenses });
    saveLocalAllowanceLedger(userId, reconciled.ledger);
    return { ...appended, ledger: reconciled.ledger };
  },
};
