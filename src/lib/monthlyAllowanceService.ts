/**
 * Virus — Smart Daily Allowance & Auto Savings Persistence Service
 *
 * Uses Firestore user-private path `users/{userId}/settings/monthly_allowance`
 * (strictly protected by `isOwner(userId)` in firestore.rules) with atomic `runTransaction`
 * for race-free deposits, daily allocations, savings vault sweeps/withdrawals, and month closures,
 * plus per-user localStorage cache/fallback.
 */

import { doc, getDoc, runTransaction, setDoc } from 'firebase/firestore';
import { db } from './firebase.ts';
import type { ExpenseTransaction } from '../types/index.ts';
import {
  appendDepositToLedger,
  createEmptyLedger,
  normalizeLedger,
  reconcileMonthlyRenewal,
  recordSavingsVaultTransaction,
  updateBudgetConfigInLedger,
  updateSavingsGoalInLedger,
  type AllowanceBudgetConfig,
  type AllowanceDeposit,
  type MonthlyAllowanceLedger,
  type SavingsTransaction,
} from './monthlyAllowanceEngine.ts';

function localKey(userId: string): string {
  return `focusflow_monthly_allowance_v1_${userId}`;
}

export function loadLocalAllowanceLedger(userId: string): MonthlyAllowanceLedger {
  try {
    const raw = localStorage.getItem(localKey(userId));
    if (!raw) return createEmptyLedger(userId);
    const parsed = JSON.parse(raw) as Partial<MonthlyAllowanceLedger>;
    return normalizeLedger(userId, parsed);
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

export const monthlyAllowanceService = {
  /**
   * Loads the user's private Monthly Allowance ledger and runs automatic Asia/Kolkata
   * daily allocation/sweep + month-renewal reconciliation.
   * Returns the merged cloud transaction result (never pre-transaction stale state).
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
          ledger = normalizeLedger(userId, snap.data() as Partial<MonthlyAllowanceLedger>);
        } else if (
          ledger.deposits.length > 0 ||
          Object.keys(ledger.closedMonths).length > 0 ||
          (ledger.savingsVault?.transactions.length || 0) > 0
        ) {
          await setDoc(ref, ledger, { merge: true });
        }
      } catch (err) {
        console.warn('[MonthlyAllowance] Cloud read fallback to local cache:', err);
      }
    }

    const reconciled = reconcileMonthlyRenewal({ ledger, expenses });
    let finalLedger = reconciled.ledger;
    let newlyClosedMonths = reconciled.newlyClosedMonths;

    if (isFirebaseSignedIn && reconciled.mutated) {
      const ref = doc(db, `users/${userId}/settings/monthly_allowance`);
      try {
        const mergedResult = await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          const remote = snap.exists()
            ? normalizeLedger(userId, snap.data() as Partial<MonthlyAllowanceLedger>)
            : reconciled.ledger;
          const merged = reconcileMonthlyRenewal({ ledger: remote, expenses });
          tx.set(ref, merged.ledger, { merge: true });
          return merged;
        });
        finalLedger = mergedResult.ledger;
        if (mergedResult.newlyClosedMonths.length > 0) {
          newlyClosedMonths = mergedResult.newlyClosedMonths;
        }
      } catch (err) {
        console.warn('[MonthlyAllowance] Cloud reconciliation write deferred:', err);
      }
    }

    saveLocalAllowanceLedger(userId, finalLedger);
    return {
      ledger: finalLedger,
      newlyClosedMonths,
    };
  },

  /**
   * Atomically records a manual allowance deposit using Firestore runTransaction
   * (when signed in) and updates the local mirror.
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
    pendingSync?: boolean;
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
            ? normalizeLedger(userId, snap.data() as Partial<MonthlyAllowanceLedger>)
            : loadLocalAllowanceLedger(userId);
          const appended = appendDepositToLedger(base, {
            amountPaise,
            date,
            note,
            idempotencyKey,
          });
          if (!appended.ok) return appended;
          const reconciled = reconcileMonthlyRenewal({ ledger: appended.ledger, expenses });
          tx.set(ref, reconciled.ledger, { merge: true });
          return { ...appended, ledger: reconciled.ledger };
        });

        if (txResult.ok) {
          saveLocalAllowanceLedger(userId, txResult.ledger);
        }
        return txResult;
      } catch (err) {
        console.warn('[MonthlyAllowance] Firestore deposit transaction failed, saved locally:', err);
        const base = loadLocalAllowanceLedger(userId);
        const appended = appendDepositToLedger(base, { amountPaise, date, note, idempotencyKey });
        if (!appended.ok) return appended;
        const reconciled = reconcileMonthlyRenewal({ ledger: appended.ledger, expenses });
        saveLocalAllowanceLedger(userId, reconciled.ledger);
        return { ...appended, ledger: reconciled.ledger, pendingSync: true };
      }
    }

    const base = loadLocalAllowanceLedger(userId);
    const appended = appendDepositToLedger(base, { amountPaise, date, note, idempotencyKey });
    if (!appended.ok) return appended;
    const reconciled = reconcileMonthlyRenewal({ ledger: appended.ledger, expenses });
    saveLocalAllowanceLedger(userId, reconciled.ledger);
    return { ...appended, ledger: reconciled.ledger };
  },

  /**
   * Atomically updates Daily Budget config (Fixed vs Smart mode, daily target, overspend carryover, reserved bills).
   */
  async updateBudgetConfig(params: {
    userId: string;
    isFirebaseSignedIn: boolean;
    patch: Partial<AllowanceBudgetConfig>;
    expenses: ExpenseTransaction[];
  }): Promise<{ ok: boolean; pendingSync?: boolean; error?: string; ledger: MonthlyAllowanceLedger }> {
    const { userId, isFirebaseSignedIn, patch, expenses } = params;

    if (isFirebaseSignedIn) {
      const ref = doc(db, `users/${userId}/settings/monthly_allowance`);
      try {
        const txResult = await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          const base = snap.exists()
            ? normalizeLedger(userId, snap.data() as Partial<MonthlyAllowanceLedger>)
            : loadLocalAllowanceLedger(userId);
          const updated = updateBudgetConfigInLedger(base, patch, expenses);
          if (!updated.ok) return updated;
          tx.set(ref, updated.ledger, { merge: true });
          return updated;
        });
        if (txResult.ok) saveLocalAllowanceLedger(userId, txResult.ledger);
        return txResult;
      } catch (err) {
        console.warn('[MonthlyAllowance] Firestore budget config transaction failed, saved locally:', err);
        const base = loadLocalAllowanceLedger(userId);
        const updated = updateBudgetConfigInLedger(base, patch, expenses);
        if (updated.ok) saveLocalAllowanceLedger(userId, updated.ledger);
        return { ...updated, pendingSync: true };
      }
    }

    const base = loadLocalAllowanceLedger(userId);
    const updated = updateBudgetConfigInLedger(base, patch, expenses);
    if (updated.ok) saveLocalAllowanceLedger(userId, updated.ledger);
    return updated;
  },

  /**
   * Atomically records a manual Savings Vault deposit or withdrawal.
   */
  async recordSavingsTransaction(params: {
    userId: string;
    isFirebaseSignedIn: boolean;
    type: 'manual_deposit' | 'withdrawal';
    amountPaise: number;
    date?: string;
    note?: string;
    creditToMonthlyAllowance?: boolean;
    idempotencyKey?: string;
    expenses: ExpenseTransaction[];
  }): Promise<{
    ok: boolean;
    duplicate?: boolean;
    pendingSync?: boolean;
    error?: string;
    transaction?: SavingsTransaction;
    ledger: MonthlyAllowanceLedger;
  }> {
    const {
      userId,
      isFirebaseSignedIn,
      type,
      amountPaise,
      date,
      note,
      creditToMonthlyAllowance,
      idempotencyKey,
      expenses,
    } = params;

    if (isFirebaseSignedIn) {
      const ref = doc(db, `users/${userId}/settings/monthly_allowance`);
      try {
        const txResult = await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          const base = snap.exists()
            ? normalizeLedger(userId, snap.data() as Partial<MonthlyAllowanceLedger>)
            : loadLocalAllowanceLedger(userId);
          const recorded = recordSavingsVaultTransaction(base, {
            type,
            amountPaise,
            date,
            note,
            creditToMonthlyAllowance,
            idempotencyKey,
          });
          if (!recorded.ok) return recorded;
          const reconciled = reconcileMonthlyRenewal({ ledger: recorded.ledger, expenses });
          tx.set(ref, reconciled.ledger, { merge: true });
          return { ...recorded, ledger: reconciled.ledger };
        });
        if (txResult.ok) saveLocalAllowanceLedger(userId, txResult.ledger);
        return txResult;
      } catch (err) {
        console.warn('[MonthlyAllowance] Firestore savings transaction failed, saved locally:', err);
        const base = loadLocalAllowanceLedger(userId);
        const recorded = recordSavingsVaultTransaction(base, {
          type,
          amountPaise,
          date,
          note,
          creditToMonthlyAllowance,
          idempotencyKey,
        });
        if (!recorded.ok) return recorded;
        const reconciled = reconcileMonthlyRenewal({ ledger: recorded.ledger, expenses });
        saveLocalAllowanceLedger(userId, reconciled.ledger);
        return { ...recorded, ledger: reconciled.ledger, pendingSync: true };
      }
    }

    const base = loadLocalAllowanceLedger(userId);
    const recorded = recordSavingsVaultTransaction(base, {
      type,
      amountPaise,
      date,
      note,
      creditToMonthlyAllowance,
      idempotencyKey,
    });
    if (!recorded.ok) return recorded;
    const reconciled = reconcileMonthlyRenewal({ ledger: recorded.ledger, expenses });
    saveLocalAllowanceLedger(userId, reconciled.ledger);
    return { ...recorded, ledger: reconciled.ledger };
  },

  /**
   * Atomically updates the Savings Vault goal target & title.
   */
  async updateSavingsGoal(params: {
    userId: string;
    isFirebaseSignedIn: boolean;
    goalPaise: number;
    goalTitle?: string;
  }): Promise<{ ok: boolean; pendingSync?: boolean; ledger: MonthlyAllowanceLedger }> {
    const { userId, isFirebaseSignedIn, goalPaise, goalTitle } = params;

    if (isFirebaseSignedIn) {
      const ref = doc(db, `users/${userId}/settings/monthly_allowance`);
      try {
        const nextLedger = await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          const base = snap.exists()
            ? normalizeLedger(userId, snap.data() as Partial<MonthlyAllowanceLedger>)
            : loadLocalAllowanceLedger(userId);
          const updated = updateSavingsGoalInLedger(base, { goalPaise, goalTitle });
          tx.set(ref, updated, { merge: true });
          return updated;
        });
        saveLocalAllowanceLedger(userId, nextLedger);
        return { ok: true, ledger: nextLedger };
      } catch (err) {
        console.warn('[MonthlyAllowance] Firestore goal update failed, saved locally:', err);
        const base = loadLocalAllowanceLedger(userId);
        const updated = updateSavingsGoalInLedger(base, { goalPaise, goalTitle });
        saveLocalAllowanceLedger(userId, updated);
        return { ok: true, pendingSync: true, ledger: updated };
      }
    }

    const base = loadLocalAllowanceLedger(userId);
    const updated = updateSavingsGoalInLedger(base, { goalPaise, goalTitle });
    saveLocalAllowanceLedger(userId, updated);
    return { ok: true, ledger: updated };
  },
};
