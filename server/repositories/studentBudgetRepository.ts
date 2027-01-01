import { getAdminFirestore } from '../firebaseAdmin.js';
import type {
  FundingPlan,
  FundingReceipt,
  RecurringExpenseRule,
  SavingsMovement,
  StudentAllowanceLink,
  StudentAuditEvent,
  StudentBudgetPeriod,
  StudentBudgetTransfer,
  StudentExpense,
  StudentFixedCommitment,
  StudentProfile,
  StudentSavingsGoal,
} from '../../src/types/studentBudget.js';
import { StudentBudgetApiError } from '../validators/studentBudgetValidators.js';

export interface IdempotencyRecord {
  key: string;
  requestHash: string;
  statusCode: number;
  responseJson: string;
  createdAt: string;
}

export interface StudentBudgetTxContext {
  getProfile(ownerUid: string, studentId: string): Promise<StudentProfile | null>;
  saveProfile(profile: StudentProfile): Promise<void>;
  getPlan(ownerUid: string, studentId: string, planId: string): Promise<FundingPlan | null>;
  listPlans(ownerUid: string, studentId: string): Promise<FundingPlan[]>;
  savePlan(plan: FundingPlan): Promise<void>;
  getPeriod(ownerUid: string, studentId: string, monthKey: string): Promise<StudentBudgetPeriod | null>;
  listPeriods(ownerUid: string, studentId: string): Promise<StudentBudgetPeriod[]>;
  savePeriod(period: StudentBudgetPeriod): Promise<void>;
  saveReceipt(receipt: FundingReceipt): Promise<void>;
  listReceipts(ownerUid: string, studentId: string): Promise<FundingReceipt[]>;
  getExpense(ownerUid: string, studentId: string, expenseId: string): Promise<StudentExpense | null>;
  saveExpense(expense: StudentExpense): Promise<void>;
  listExpenses(ownerUid: string, studentId: string): Promise<StudentExpense[]>;
  saveTransfer(transfer: StudentBudgetTransfer): Promise<void>;
  listTransfers(ownerUid: string, studentId: string): Promise<StudentBudgetTransfer[]>;
  saveSavingsMovement(movement: SavingsMovement): Promise<void>;
  listSavingsMovements(ownerUid: string, studentId: string): Promise<SavingsMovement[]>;
  getRecurringRule(ownerUid: string, studentId: string, ruleId: string): Promise<RecurringExpenseRule | null>;
  listRecurringRules(ownerUid: string, studentId: string): Promise<RecurringExpenseRule[]>;
  saveRecurringRule(rule: RecurringExpenseRule): Promise<void>;
  getSavingsGoal(ownerUid: string, studentId: string, goalId: string): Promise<StudentSavingsGoal | null>;
  listSavingsGoals(ownerUid: string, studentId: string): Promise<StudentSavingsGoal[]>;
  saveSavingsGoal(goal: StudentSavingsGoal): Promise<void>;
  getAllowanceLink(ownerUid: string): Promise<StudentAllowanceLink | null>;
  saveAllowanceLink(link: StudentAllowanceLink): Promise<void>;
  getFixedCommitment(ownerUid: string, studentId: string, commitmentId: string): Promise<StudentFixedCommitment | null>;
  listFixedCommitments(ownerUid: string, studentId: string): Promise<StudentFixedCommitment[]>;
  saveFixedCommitment(commitment: StudentFixedCommitment): Promise<void>;
  deleteFixedCommitment(ownerUid: string, studentId: string, commitmentId: string): Promise<void>;
  saveAuditEvent(event: StudentAuditEvent): Promise<void>;
  listAuditEvents(ownerUid: string, studentId: string): Promise<StudentAuditEvent[]>;
  getIdempotency(ownerUid: string, key: string): Promise<IdempotencyRecord | null>;
  saveIdempotency(ownerUid: string, record: IdempotencyRecord): Promise<void>;
}

interface MemoryOwnerBucket {
  profiles: Map<string, StudentProfile>;
  plans: Map<string, FundingPlan>;
  receipts: Map<string, FundingReceipt>;
  periods: Map<string, StudentBudgetPeriod>;
  expenses: Map<string, StudentExpense>;
  transfers: Map<string, StudentBudgetTransfer>;
  savings: Map<string, SavingsMovement>;
  recurringRules: Map<string, RecurringExpenseRule>;
  savingsGoals: Map<string, StudentSavingsGoal>;
  fixedCommitments: Map<string, StudentFixedCommitment>;
  allowanceLink: StudentAllowanceLink | null;
  audits: Map<string, StudentAuditEvent>;
  idempotency: Map<string, IdempotencyRecord>;
}

const memoryBuckets = new Map<string, MemoryOwnerBucket>();
const memoryTxQueues = new Map<string, Promise<unknown>>();

function getMemoryBucket(ownerUid: string): MemoryOwnerBucket {
  let b = memoryBuckets.get(ownerUid);
  if (!b) {
    b = {
      profiles: new Map(),
      plans: new Map(),
      receipts: new Map(),
      periods: new Map(),
      expenses: new Map(),
      transfers: new Map(),
      savings: new Map(),
      recurringRules: new Map(),
      savingsGoals: new Map(),
      fixedCommitments: new Map(),
      allowanceLink: null,
      audits: new Map(),
      idempotency: new Map(),
    };
    memoryBuckets.set(ownerUid, b);
  }
  return b;
}

export function clearMemoryStudentBudgetStore(): void {
  memoryBuckets.clear();
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

function createMemoryTxContext(bucket: MemoryOwnerBucket): StudentBudgetTxContext {
  return {
    async getProfile(_ownerUid, studentId) {
      const p = bucket.profiles.get(studentId);
      return p ? clone(p) : null;
    },
    async saveProfile(profile) {
      bucket.profiles.set(profile.id, clone(profile));
    },
    async getPlan(_ownerUid, studentId, planId) {
      const p = bucket.plans.get(`${studentId}:${planId}`);
      return p ? clone(p) : null;
    },
    async listPlans(_ownerUid, studentId) {
      return Array.from(bucket.plans.values())
        .filter((p) => p.studentId === studentId)
        .map(clone);
    },
    async savePlan(plan) {
      bucket.plans.set(`${plan.studentId}:${plan.id}`, clone(plan));
    },
    async getPeriod(_ownerUid, studentId, monthKey) {
      const p = bucket.periods.get(`${studentId}:${monthKey}`);
      return p ? clone(p) : null;
    },
    async listPeriods(_ownerUid, studentId) {
      return Array.from(bucket.periods.values())
        .filter((p) => p.studentId === studentId)
        .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
        .map(clone);
    },
    async savePeriod(period) {
      bucket.periods.set(`${period.studentId}:${period.monthKey}`, clone(period));
    },
    async saveReceipt(receipt) {
      bucket.receipts.set(`${receipt.studentId}:${receipt.id}`, clone(receipt));
    },
    async listReceipts(_ownerUid, studentId) {
      return Array.from(bucket.receipts.values())
        .filter((r) => r.studentId === studentId)
        .map(clone);
    },
    async getExpense(_ownerUid, studentId, expenseId) {
      const e = bucket.expenses.get(`${studentId}:${expenseId}`);
      return e ? clone(e) : null;
    },
    async saveExpense(expense) {
      bucket.expenses.set(`${expense.studentId}:${expense.id}`, clone(expense));
    },
    async listExpenses(_ownerUid, studentId) {
      return Array.from(bucket.expenses.values())
        .filter((e) => e.studentId === studentId)
        .map(clone);
    },
    async saveTransfer(transfer) {
      bucket.transfers.set(`${transfer.studentId}:${transfer.id}`, clone(transfer));
    },
    async listTransfers(_ownerUid, studentId) {
      return Array.from(bucket.transfers.values())
        .filter((t) => t.studentId === studentId)
        .map(clone);
    },
    async saveSavingsMovement(movement) {
      bucket.savings.set(`${movement.studentId}:${movement.id}`, clone(movement));
    },
    async listSavingsMovements(_ownerUid, studentId) {
      return Array.from(bucket.savings.values())
        .filter((m) => m.studentId === studentId)
        .map(clone);
    },
    async getRecurringRule(_ownerUid, studentId, ruleId) {
      const r = bucket.recurringRules.get(`${studentId}:${ruleId}`);
      return r ? clone(r) : null;
    },
    async listRecurringRules(_ownerUid, studentId) {
      return Array.from(bucket.recurringRules.values())
        .filter((r) => r.studentId === studentId)
        .map(clone);
    },
    async saveRecurringRule(rule) {
      bucket.recurringRules.set(`${rule.studentId}:${rule.id}`, clone(rule));
    },
    async getSavingsGoal(_ownerUid, studentId, goalId) {
      const g = bucket.savingsGoals.get(`${studentId}:${goalId}`);
      return g ? clone(g) : null;
    },
    async listSavingsGoals(_ownerUid, studentId) {
      return Array.from(bucket.savingsGoals.values())
        .filter((g) => g.studentId === studentId)
        .map(clone);
    },
    async saveSavingsGoal(goal) {
      bucket.savingsGoals.set(`${goal.studentId}:${goal.id}`, clone(goal));
    },
    async getAllowanceLink() {
      return bucket.allowanceLink ? clone(bucket.allowanceLink) : null;
    },
    async saveAllowanceLink(link) {
      bucket.allowanceLink = clone(link);
    },
    async getFixedCommitment(_ownerUid, studentId, commitmentId) {
      const c = bucket.fixedCommitments.get(`${studentId}:${commitmentId}`);
      return c ? clone(c) : null;
    },
    async listFixedCommitments(_ownerUid, studentId) {
      return Array.from(bucket.fixedCommitments.values())
        .filter((c) => c.studentId === studentId)
        .map(clone);
    },
    async saveFixedCommitment(commitment) {
      bucket.fixedCommitments.set(`${commitment.studentId}:${commitment.id}`, clone(commitment));
    },
    async deleteFixedCommitment(_ownerUid, studentId, commitmentId) {
      bucket.fixedCommitments.delete(`${studentId}:${commitmentId}`);
    },
    async saveAuditEvent(event) {
      bucket.audits.set(`${event.studentId}:${event.id}`, clone(event));
    },
    async listAuditEvents(_ownerUid, studentId) {
      return Array.from(bucket.audits.values())
        .filter((a) => a.studentId === studentId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(clone);
    },
    async getIdempotency(_ownerUid, key) {
      const rec = bucket.idempotency.get(key);
      return rec ? clone(rec) : null;
    },
    async saveIdempotency(_ownerUid, record) {
      bucket.idempotency.set(record.key, clone(record));
    },
  };
}

export class StudentBudgetRepository {
  private readonly forceMemory: boolean;

  constructor(options?: { forceMemory?: boolean }) {
    this.forceMemory = options?.forceMemory === true;
  }

  private getFirestoreOrThrowIfProd() {
    if (this.forceMemory) return null;
    const db = getAdminFirestore();
    if (!db && process.env.NODE_ENV === 'production') {
      throw new StudentBudgetApiError(
        503,
        'PERSISTENCE_UNAVAILABLE',
        'Durable Firestore persistence is unavailable.'
      );
    }
    return db;
  }

  async listProfiles(ownerUid: string): Promise<StudentProfile[]> {
    const db = this.getFirestoreOrThrowIfProd();
    if (!db) {
      return Array.from(getMemoryBucket(ownerUid).profiles.values()).map(clone);
    }
    const snap = await db
      .collection('users')
      .doc(ownerUid)
      .collection('student_budget_profiles')
      .get();
    return snap.docs.map((d) => d.data() as StudentProfile);
  }

  async runTransaction<T>(
    ownerUid: string,
    fn: (txCtx: StudentBudgetTxContext) => Promise<T>
  ): Promise<T> {
    const db = this.getFirestoreOrThrowIfProd();
    if (!db) {
      const prev = memoryTxQueues.get(ownerUid) ?? Promise.resolve();
      const next = prev
        .catch(() => {})
        .then(async () => {
          const bucket = getMemoryBucket(ownerUid);
          // Snapshot for rollback on error
          const snapshot: MemoryOwnerBucket = {
            profiles: new Map(Array.from(bucket.profiles.entries()).map(([k, v]) => [k, clone(v)])),
            plans: new Map(Array.from(bucket.plans.entries()).map(([k, v]) => [k, clone(v)])),
            receipts: new Map(Array.from(bucket.receipts.entries()).map(([k, v]) => [k, clone(v)])),
            periods: new Map(Array.from(bucket.periods.entries()).map(([k, v]) => [k, clone(v)])),
            expenses: new Map(Array.from(bucket.expenses.entries()).map(([k, v]) => [k, clone(v)])),
            transfers: new Map(Array.from(bucket.transfers.entries()).map(([k, v]) => [k, clone(v)])),
            savings: new Map(Array.from(bucket.savings.entries()).map(([k, v]) => [k, clone(v)])),
            recurringRules: new Map(Array.from(bucket.recurringRules.entries()).map(([k, v]) => [k, clone(v)])),
            savingsGoals: new Map(Array.from(bucket.savingsGoals.entries()).map(([k, v]) => [k, clone(v)])),
            fixedCommitments: new Map(Array.from(bucket.fixedCommitments.entries()).map(([k, v]) => [k, clone(v)])),
            allowanceLink: bucket.allowanceLink ? clone(bucket.allowanceLink) : null,
            audits: new Map(Array.from(bucket.audits.entries()).map(([k, v]) => [k, clone(v)])),
            idempotency: new Map(Array.from(bucket.idempotency.entries()).map(([k, v]) => [k, clone(v)])),
          };
          try {
            return await fn(createMemoryTxContext(bucket));
          } catch (err) {
            memoryBuckets.set(ownerUid, snapshot);
            throw err;
          }
        });
      memoryTxQueues.set(ownerUid, next);
      return await next;
    }

    return await db.runTransaction(async (tx) => {
      const userRef = db.collection('users').doc(ownerUid);
      const profileCol = userRef.collection('student_budget_profiles');
      const idempCol = userRef.collection('student_budget_idempotency');

      const txCtx: StudentBudgetTxContext = {
        async getProfile(_uid, studentId) {
          const snap = await tx.get(profileCol.doc(studentId));
          return snap.exists ? (snap.data() as StudentProfile) : null;
        },
        async saveProfile(profile) {
          tx.set(profileCol.doc(profile.id), profile);
        },
        async getPlan(_uid, studentId, planId) {
          const snap = await tx.get(profileCol.doc(studentId).collection('funding_plans').doc(planId));
          return snap.exists ? (snap.data() as FundingPlan) : null;
        },
        async listPlans(_uid, studentId) {
          const snap = await tx.get(profileCol.doc(studentId).collection('funding_plans'));
          return snap.docs.map((d) => d.data() as FundingPlan);
        },
        async savePlan(plan) {
          tx.set(profileCol.doc(plan.studentId).collection('funding_plans').doc(plan.id), plan);
        },
        async getPeriod(_uid, studentId, monthKey) {
          const snap = await tx.get(profileCol.doc(studentId).collection('periods').doc(monthKey));
          return snap.exists ? (snap.data() as StudentBudgetPeriod) : null;
        },
        async listPeriods(_uid, studentId) {
          const snap = await tx.get(profileCol.doc(studentId).collection('periods'));
          return snap.docs
            .map((d) => d.data() as StudentBudgetPeriod)
            .sort((a, b) => a.monthKey.localeCompare(b.monthKey));
        },
        async savePeriod(period) {
          tx.set(profileCol.doc(period.studentId).collection('periods').doc(period.monthKey), period);
        },
        async saveReceipt(receipt) {
          tx.set(profileCol.doc(receipt.studentId).collection('receipts').doc(receipt.id), receipt);
        },
        async listReceipts(_uid, studentId) {
          const snap = await tx.get(profileCol.doc(studentId).collection('receipts'));
          return snap.docs.map((d) => d.data() as FundingReceipt);
        },
        async getExpense(_uid, studentId, expenseId) {
          const snap = await tx.get(profileCol.doc(studentId).collection('expenses').doc(expenseId));
          return snap.exists ? (snap.data() as StudentExpense) : null;
        },
        async saveExpense(expense) {
          tx.set(profileCol.doc(expense.studentId).collection('expenses').doc(expense.id), expense);
        },
        async listExpenses(_uid, studentId) {
          const snap = await tx.get(profileCol.doc(studentId).collection('expenses'));
          return snap.docs.map((d) => d.data() as StudentExpense);
        },
        async saveTransfer(transfer) {
          tx.set(profileCol.doc(transfer.studentId).collection('transfers').doc(transfer.id), transfer);
        },
        async listTransfers(_uid, studentId) {
          const snap = await tx.get(profileCol.doc(studentId).collection('transfers'));
          return snap.docs.map((d) => d.data() as StudentBudgetTransfer);
        },
        async saveSavingsMovement(movement) {
          tx.set(
            profileCol.doc(movement.studentId).collection('savings_movements').doc(movement.id),
            movement
          );
        },
        async listSavingsMovements(_uid, studentId) {
          const snap = await tx.get(profileCol.doc(studentId).collection('savings_movements'));
          return snap.docs.map((d) => d.data() as SavingsMovement);
        },
        async getRecurringRule(_uid, studentId, ruleId) {
          const snap = await tx.get(profileCol.doc(studentId).collection('recurring_rules').doc(ruleId));
          return snap.exists ? (snap.data() as RecurringExpenseRule) : null;
        },
        async listRecurringRules(_uid, studentId) {
          const snap = await tx.get(profileCol.doc(studentId).collection('recurring_rules'));
          return snap.docs.map((d) => d.data() as RecurringExpenseRule);
        },
        async saveRecurringRule(rule) {
          tx.set(profileCol.doc(rule.studentId).collection('recurring_rules').doc(rule.id), rule);
        },
        async getSavingsGoal(_uid, studentId, goalId) {
          const snap = await tx.get(profileCol.doc(studentId).collection('savings_goals').doc(goalId));
          return snap.exists ? (snap.data() as StudentSavingsGoal) : null;
        },
        async listSavingsGoals(_uid, studentId) {
          const snap = await tx.get(profileCol.doc(studentId).collection('savings_goals'));
          return snap.docs.map((d) => d.data() as StudentSavingsGoal);
        },
        async saveSavingsGoal(goal) {
          tx.set(profileCol.doc(goal.studentId).collection('savings_goals').doc(goal.id), goal);
        },
        async getAllowanceLink() {
          const snap = await tx.get(userRef.collection('student_budget_settings').doc('allowance_link'));
          return snap.exists ? (snap.data() as StudentAllowanceLink) : null;
        },
        async saveAllowanceLink(link) {
          tx.set(userRef.collection('student_budget_settings').doc('allowance_link'), link);
        },
        async getFixedCommitment(_uid, studentId, commitmentId) {
          const snap = await tx.get(profileCol.doc(studentId).collection('fixed_commitments').doc(commitmentId));
          return snap.exists ? (snap.data() as StudentFixedCommitment) : null;
        },
        async listFixedCommitments(_uid, studentId) {
          const snap = await tx.get(profileCol.doc(studentId).collection('fixed_commitments'));
          return snap.docs.map((d) => d.data() as StudentFixedCommitment);
        },
        async saveFixedCommitment(commitment) {
          tx.set(profileCol.doc(commitment.studentId).collection('fixed_commitments').doc(commitment.id), commitment);
        },
        async deleteFixedCommitment(_uid, studentId, commitmentId) {
          tx.delete(profileCol.doc(studentId).collection('fixed_commitments').doc(commitmentId));
        },
        async saveAuditEvent(event) {
          tx.set(profileCol.doc(event.studentId).collection('audit_events').doc(event.id), event);
        },
        async listAuditEvents(_uid, studentId) {
          const snap = await tx.get(profileCol.doc(studentId).collection('audit_events'));
          return snap.docs
            .map((d) => d.data() as StudentAuditEvent)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        },
        async getIdempotency(_uid, key) {
          const safeKey = Buffer.from(key).toString('base64url');
          const snap = await tx.get(idempCol.doc(safeKey));
          return snap.exists ? (snap.data() as IdempotencyRecord) : null;
        },
        async saveIdempotency(_uid, record) {
          const safeKey = Buffer.from(record.key).toString('base64url');
          tx.set(idempCol.doc(safeKey), record);
        },
      };
      return await fn(txCtx);
    });
  }
}

export const studentBudgetRepository = new StudentBudgetRepository();
