import crypto from 'node:crypto';
import type { CurrencyCode } from '../../src/types/index.js';
import type {
  FundingPlan,
  FundingReceipt,
  ReceiptMonthAllocation,
  SavingsMovement,
  StudentAllocationMode,
  StudentAuditEvent,
  StudentBudgetPeriod,
  StudentBudgetTransfer,
  StudentDashboardSummary,
  StudentExpense,
  StudentFundingCadence,
  StudentPaymentMethod,
  StudentProfile,
} from '../../src/types/studentBudget.js';
import {
  addMonthsToMonthKey,
  allocateReceiptToPeriods,
  computePeriodUnspent,
  computeSavingsBalance,
  computeStudentSummary,
  reconcilePeriod,
} from '../../src/lib/studentBudgetEngine.js';
import {
  StudentBudgetRepository,
  studentBudgetRepository,
  type StudentBudgetTxContext,
} from '../repositories/studentBudgetRepository.js';
import { StudentBudgetApiError } from '../validators/studentBudgetValidators.js';

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

function hashPayload(payload: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function getCurrentMonthKey(timezone = 'Asia/Kolkata'): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value || '2027';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    return `${y}-${m}`;
  } catch {
    return new Date().toISOString().slice(0, 7);
  }
}

export class StudentBudgetService {
  private readonly repo: StudentBudgetRepository;

  constructor(repo: StudentBudgetRepository = studentBudgetRepository) {
    this.repo = repo;
  }

  private async runIdempotent<T>(
    ownerUid: string,
    action: string,
    idempotencyKey: string,
    requestPayload: unknown,
    statusCode: number,
    fn: (tx: StudentBudgetTxContext) => Promise<T>
  ): Promise<{ result: T; replayed: boolean; statusCode: number }> {
    const scopedKey = `${action}:${idempotencyKey}`;
    const reqHash = hashPayload(requestPayload);

    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const existing = await tx.getIdempotency(ownerUid, scopedKey);
      if (existing) {
        if (existing.requestHash !== reqHash) {
          throw new StudentBudgetApiError(
            409,
            'IDEMPOTENCY_CONFLICT',
            'Idempotency key already used with different request payload.'
          );
        }
        return {
          result: JSON.parse(existing.responseJson) as T,
          replayed: true,
          statusCode: existing.statusCode,
        };
      }

      const result = await fn(tx);
      await tx.saveIdempotency(ownerUid, {
        key: scopedKey,
        requestHash: reqHash,
        statusCode,
        responseJson: JSON.stringify(result),
        createdAt: new Date().toISOString(),
      });
      return { result, replayed: false, statusCode };
    });
  }

  private async requireOwnedProfile(
    tx: StudentBudgetTxContext,
    ownerUid: string,
    studentId: string
  ): Promise<StudentProfile> {
    const profile = await tx.getProfile(ownerUid, studentId);
    if (!profile || profile.ownerUid !== ownerUid) {
      throw new StudentBudgetApiError(404, 'NOT_FOUND', 'Student profile not found.');
    }
    return profile;
  }

  private buildEmptyPeriod(
    ownerUid: string,
    studentId: string,
    monthKey: string,
    currencyCode: CurrencyCode,
    currentMonthKey: string
  ): StudentBudgetPeriod {
    return {
      id: monthKey,
      studentId,
      ownerUid,
      monthKey,
      currencyCode,
      fundedAllocationMinor: 0,
      plannedAllocationMinor: 0,
      beginningCarryForwardMinor: 0,
      approvedTransfersInMinor: 0,
      approvedTransfersOutMinor: 0,
      expensesTotalMinor: 0,
      savingsTransfersOutMinor: 0,
      endingUnspentMinor: 0,
      status: monthKey > currentMonthKey ? 'upcoming' : 'active',
      version: 1,
      updatedAt: new Date().toISOString(),
    };
  }

  private async appendAudit(
    tx: StudentBudgetTxContext,
    ownerUid: string,
    studentId: string,
    eventType: StudentAuditEvent['eventType'],
    entityId: string,
    summary: string
  ): Promise<void> {
    await tx.saveAuditEvent({
      id: makeId('aud'),
      studentId,
      ownerUid,
      eventType,
      entityId,
      actorUid: ownerUid,
      summary,
      createdAt: new Date().toISOString(),
    });
  }

  async listProfilesWithSummaries(ownerUid: string): Promise<StudentDashboardSummary[]> {
    const profiles = await this.repo.listProfiles(ownerUid);
    const summaries: StudentDashboardSummary[] = [];
    for (const p of profiles) {
      summaries.push(await this.getProfileSummary(ownerUid, p.id));
    }
    return summaries;
  }

  async getProfileSummary(ownerUid: string, studentId: string): Promise<StudentDashboardSummary> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const student = await this.requireOwnedProfile(tx, ownerUid, studentId);
      const [plans, receipts, periods, expenses, savingsMovements] = await Promise.all([
        tx.listPlans(ownerUid, studentId),
        tx.listReceipts(ownerUid, studentId),
        tx.listPeriods(ownerUid, studentId),
        tx.listExpenses(ownerUid, studentId),
        tx.listSavingsMovements(ownerUid, studentId),
      ]);
      const currentMonthKey = getCurrentMonthKey(student.timezone);
      return computeStudentSummary({
        student,
        plans,
        receipts,
        periods,
        expenses,
        savingsMovements,
        currentMonthKey,
      });
    });
  }

  async createProfile(
    ownerUid: string,
    idempotencyKey: string,
    input: {
      displayName: string;
      currencyCode: CurrencyCode;
      timezone: string;
      notes?: string;
    }
  ) {
    return await this.runIdempotent(ownerUid, 'create_profile', idempotencyKey, input, 201, async (tx) => {
      const now = new Date().toISOString();
      const profile: StudentProfile = {
        id: makeId('stu'),
        ownerUid,
        displayName: input.displayName,
        currencyCode: input.currencyCode,
        timezone: input.timezone,
        status: 'active',
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        schemaVersion: 1,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
      };
      await tx.saveProfile(profile);
      await this.appendAudit(tx, ownerUid, profile.id, 'profile_created', profile.id, `Created ${profile.displayName}`);
      return profile;
    });
  }

  async updateProfile(
    ownerUid: string,
    studentId: string,
    input: { displayName?: string; timezone?: string; notes?: string }
  ): Promise<StudentProfile> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const existing = await this.requireOwnedProfile(tx, ownerUid, studentId);
      const updated: StudentProfile = {
        ...existing,
        ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        updatedAt: new Date().toISOString(),
      };
      await tx.saveProfile(updated);
      await this.appendAudit(tx, ownerUid, studentId, 'profile_updated', studentId, `Updated ${updated.displayName}`);
      return updated;
    });
  }

  async archiveProfile(ownerUid: string, studentId: string): Promise<StudentProfile> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const existing = await this.requireOwnedProfile(tx, ownerUid, studentId);
      const now = new Date().toISOString();
      const updated: StudentProfile = {
        ...existing,
        status: 'archived',
        archivedAt: now,
        updatedAt: now,
      };
      await tx.saveProfile(updated);
      await this.appendAudit(tx, ownerUid, studentId, 'profile_archived', studentId, `Archived ${updated.displayName}`);
      return updated;
    });
  }

  async restoreProfile(ownerUid: string, studentId: string): Promise<StudentProfile> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const existing = await this.requireOwnedProfile(tx, ownerUid, studentId);
      const updated: StudentProfile = {
        ...existing,
        status: 'active',
        archivedAt: null,
        updatedAt: new Date().toISOString(),
      };
      await tx.saveProfile(updated);
      await this.appendAudit(tx, ownerUid, studentId, 'profile_restored', studentId, `Restored ${updated.displayName}`);
      return updated;
    });
  }

  async listPlans(ownerUid: string, studentId: string): Promise<FundingPlan[]> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      await this.requireOwnedProfile(tx, ownerUid, studentId);
      return await tx.listPlans(ownerUid, studentId);
    });
  }

  async createPlan(
    ownerUid: string,
    studentId: string,
    idempotencyKey: string,
    input: {
      cadence: StudentFundingCadence;
      coverageMonths: number;
      plannedMonthlyAmountMinor: number;
      currencyCode: CurrencyCode;
      effectiveFromMonth: string;
      expectedNextReceiptDate?: string | null;
      allocationMode: StudentAllocationMode;
    }
  ) {
    return await this.runIdempotent(ownerUid, `create_plan:${studentId}`, idempotencyKey, input, 201, async (tx) => {
      const student = await this.requireOwnedProfile(tx, ownerUid, studentId);
      if (input.currencyCode !== student.currencyCode) {
        throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'Plan currency must match student profile currency.');
      }
      const existingPlans = await tx.listPlans(ownerUid, studentId);
      const now = new Date().toISOString();
      for (const p of existingPlans) {
        if (p.status === 'active') {
          await tx.savePlan({ ...p, status: 'archived', updatedAt: now, version: p.version + 1 });
        }
      }
      const plan: FundingPlan = {
        id: makeId('pln'),
        studentId,
        ownerUid,
        cadence: input.cadence,
        coverageMonths: input.coverageMonths,
        plannedMonthlyAmountMinor: input.plannedMonthlyAmountMinor,
        currencyCode: input.currencyCode,
        effectiveFromMonth: input.effectiveFromMonth,
        expectedNextReceiptDate: input.expectedNextReceiptDate ?? null,
        allocationMode: input.allocationMode,
        status: 'active',
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      await tx.savePlan(plan);
      await this.appendAudit(tx, ownerUid, studentId, 'plan_created', plan.id, `Created ${plan.cadence} plan`);
      return plan;
    });
  }

  async updatePlan(
    ownerUid: string,
    studentId: string,
    planId: string,
    input: {
      plannedMonthlyAmountMinor?: number;
      expectedNextReceiptDate?: string | null;
      allocationMode?: StudentAllocationMode;
      status?: 'active' | 'paused' | 'archived';
    }
  ): Promise<FundingPlan> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      await this.requireOwnedProfile(tx, ownerUid, studentId);
      const existing = await tx.getPlan(ownerUid, studentId, planId);
      if (!existing) {
        throw new StudentBudgetApiError(404, 'NOT_FOUND', 'Funding plan not found.');
      }
      const updated: FundingPlan = {
        ...existing,
        ...(input.plannedMonthlyAmountMinor !== undefined ? { plannedMonthlyAmountMinor: input.plannedMonthlyAmountMinor } : {}),
        ...(input.expectedNextReceiptDate !== undefined ? { expectedNextReceiptDate: input.expectedNextReceiptDate } : {}),
        ...(input.allocationMode !== undefined ? { allocationMode: input.allocationMode } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        version: existing.version + 1,
        updatedAt: new Date().toISOString(),
      };
      await tx.savePlan(updated);
      await this.appendAudit(tx, ownerUid, studentId, 'plan_updated', planId, 'Updated funding plan');
      return updated;
    });
  }

  async recordReceipt(
    ownerUid: string,
    studentId: string,
    idempotencyKey: string,
    input: {
      planId?: string | null;
      receivedAmountMinor: number;
      currencyCode: CurrencyCode;
      receivedDate: string;
      coverageStartMonth: string;
      coverageMonths: number;
      allocationMode: StudentAllocationMode;
      customAllocations?: ReceiptMonthAllocation[];
      sourceLabel?: string;
      note?: string;
    }
  ) {
    return await this.runIdempotent(ownerUid, `receipt:${studentId}`, idempotencyKey, input, 201, async (tx) => {
      const student = await this.requireOwnedProfile(tx, ownerUid, studentId);
      if (student.status === 'archived') {
        throw new StudentBudgetApiError(422, 'PROFILE_ARCHIVED', 'Cannot record receipt for an archived student.');
      }
      if (input.currencyCode !== student.currencyCode) {
        throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'Receipt currency must match student profile currency.');
      }
      const { allocations, unallocatedAmountMinor } = allocateReceiptToPeriods({
        receivedAmountMinor: input.receivedAmountMinor,
        coverageStartMonth: input.coverageStartMonth,
        coverageMonths: input.coverageMonths,
        allocationMode: input.allocationMode,
        customAllocations: input.customAllocations,
      });

      const currentMonthKey = getCurrentMonthKey(student.timezone);
      const plans = await tx.listPlans(ownerUid, studentId);
      const activePlan = plans.find((p) => p.status === 'active') ?? null;

      // Read all covered periods before writing (Firestore transaction rule)
      const periodDocs = await Promise.all(
        allocations.map((a) => tx.getPeriod(ownerUid, studentId, a.monthKey))
      );

      for (let i = 0; i < allocations.length; i++) {
        const alloc = allocations[i];
        const existing = periodDocs[i];
        if (existing && existing.status === 'closed') {
          throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', `Period ${alloc.monthKey} is closed.`);
        }
        const base =
          existing ??
          this.buildEmptyPeriod(ownerUid, studentId, alloc.monthKey, student.currencyCode, currentMonthKey);
        const nextPeriod: StudentBudgetPeriod = {
          ...base,
          fundedAllocationMinor: base.fundedAllocationMinor + alloc.amountMinor,
          plannedAllocationMinor:
            base.plannedAllocationMinor > 0
              ? base.plannedAllocationMinor
              : activePlan?.plannedMonthlyAmountMinor ?? 0,
          version: base.version + 1,
          updatedAt: new Date().toISOString(),
        };
        nextPeriod.endingUnspentMinor = computePeriodUnspent(nextPeriod);
        await tx.savePeriod(nextPeriod);
      }

      const receipt: FundingReceipt = {
        id: makeId('rcpt'),
        studentId,
        ownerUid,
        planId: input.planId ?? activePlan?.id ?? null,
        receivedAmountMinor: input.receivedAmountMinor,
        currencyCode: input.currencyCode,
        receivedDate: input.receivedDate,
        coverageStartMonth: input.coverageStartMonth,
        coverageMonths: input.coverageMonths,
        allocationMode: input.allocationMode,
        allocations,
        unallocatedAmountMinor,
        ...(input.sourceLabel ? { sourceLabel: input.sourceLabel } : {}),
        ...(input.note ? { note: input.note } : {}),
        idempotencyKey,
        createdAt: new Date().toISOString(),
        reversedAt: null,
        reversalReason: null,
      };
      await tx.saveReceipt(receipt);
      await this.appendAudit(
        tx,
        ownerUid,
        studentId,
        'receipt_recorded',
        receipt.id,
        `Recorded receipt ${receipt.receivedAmountMinor} across ${receipt.coverageMonths} month(s)`
      );
      return receipt;
    });
  }

  async listPeriods(ownerUid: string, studentId: string): Promise<StudentBudgetPeriod[]> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      await this.requireOwnedProfile(tx, ownerUid, studentId);
      return await tx.listPeriods(ownerUid, studentId);
    });
  }

  async getPeriodDetails(ownerUid: string, studentId: string, monthKey: string) {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const student = await this.requireOwnedProfile(tx, ownerUid, studentId);
      const period = await tx.getPeriod(ownerUid, studentId, monthKey);
      const expenses = (await tx.listExpenses(ownerUid, studentId)).filter((e) => e.periodId === monthKey);
      return {
        period:
          period ??
          this.buildEmptyPeriod(
            ownerUid,
            studentId,
            monthKey,
            student.currencyCode,
            getCurrentMonthKey(student.timezone)
          ),
        expenses,
      };
    });
  }

  async recordExpense(
    ownerUid: string,
    studentId: string,
    monthKey: string,
    idempotencyKey: string,
    input: {
      date: string;
      amountMinorUnits: number;
      currencyCode: CurrencyCode;
      categoryId?: string | null;
      categoryName: string;
      description: string;
      paymentMethod?: StudentPaymentMethod;
      notes?: string;
    }
  ) {
    return await this.runIdempotent(ownerUid, `expense:${studentId}:${monthKey}`, idempotencyKey, input, 201, async (tx) => {
      const student = await this.requireOwnedProfile(tx, ownerUid, studentId);
      if (student.status === 'archived') {
        throw new StudentBudgetApiError(422, 'PROFILE_ARCHIVED', 'Cannot log expense for an archived student.');
      }
      if (input.currencyCode !== student.currencyCode) {
        throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'Expense currency must match student profile currency.');
      }
      const existingPeriod = await tx.getPeriod(ownerUid, studentId, monthKey);
      if (existingPeriod && existingPeriod.status === 'closed') {
        throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', `Period ${monthKey} is closed.`);
      }
      const base =
        existingPeriod ??
        this.buildEmptyPeriod(
          ownerUid,
          studentId,
          monthKey,
          student.currencyCode,
          getCurrentMonthKey(student.timezone)
        );
      const now = new Date().toISOString();
      const nextPeriod: StudentBudgetPeriod = {
        ...base,
        expensesTotalMinor: base.expensesTotalMinor + input.amountMinorUnits,
        version: base.version + 1,
        updatedAt: now,
      };
      nextPeriod.endingUnspentMinor = computePeriodUnspent(nextPeriod);
      await tx.savePeriod(nextPeriod);

      const expense: StudentExpense = {
        id: makeId('exp'),
        studentId,
        ownerUid,
        periodId: monthKey,
        date: input.date,
        amountMinorUnits: input.amountMinorUnits,
        currencyCode: input.currencyCode,
        categoryId: input.categoryId ?? null,
        categoryName: input.categoryName,
        description: input.description,
        ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
        ...(input.notes ? { notes: input.notes } : {}),
        idempotencyKey,
        createdAt: now,
        updatedAt: now,
        reversedAt: null,
        reversalReason: null,
      };
      await tx.saveExpense(expense);
      await this.appendAudit(tx, ownerUid, studentId, 'expense_recorded', expense.id, `Expense ${expense.description}`);
      return { expense, period: nextPeriod };
    });
  }

  async reverseExpense(
    ownerUid: string,
    studentId: string,
    expenseId: string,
    reason: string
  ) {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      await this.requireOwnedProfile(tx, ownerUid, studentId);
      const existing = await tx.getExpense(ownerUid, studentId, expenseId);
      if (!existing) {
        throw new StudentBudgetApiError(404, 'NOT_FOUND', 'Expense not found.');
      }
      if (existing.reversedAt) {
        return existing;
      }
      const period = await tx.getPeriod(ownerUid, studentId, existing.periodId);
      if (period && period.status === 'closed') {
        throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', `Period ${existing.periodId} is closed.`);
      }
      const now = new Date().toISOString();
      if (period) {
        const nextPeriod: StudentBudgetPeriod = {
          ...period,
          expensesTotalMinor: Math.max(0, period.expensesTotalMinor - existing.amountMinorUnits),
          version: period.version + 1,
          updatedAt: now,
        };
        nextPeriod.endingUnspentMinor = computePeriodUnspent(nextPeriod);
        await tx.savePeriod(nextPeriod);
      }
      const reversed: StudentExpense = {
        ...existing,
        reversedAt: now,
        reversalReason: reason,
        updatedAt: now,
      };
      await tx.saveExpense(reversed);
      await this.appendAudit(tx, ownerUid, studentId, 'expense_reversed', expenseId, `Reversed expense: ${reason}`);
      return reversed;
    });
  }

  async approveTransfer(
    ownerUid: string,
    studentId: string,
    idempotencyKey: string,
    input: {
      fromMonthKey: string;
      toMonthKey: string;
      amountMinorUnits: number;
      reason: string;
    }
  ) {
    if (input.fromMonthKey === input.toMonthKey) {
      throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'Source and destination months must differ.');
    }
    return await this.runIdempotent(ownerUid, `transfer:${studentId}`, idempotencyKey, input, 201, async (tx) => {
      const student = await this.requireOwnedProfile(tx, ownerUid, studentId);
      const [fromPeriod, toPeriod] = await Promise.all([
        tx.getPeriod(ownerUid, studentId, input.fromMonthKey),
        tx.getPeriod(ownerUid, studentId, input.toMonthKey),
      ]);
      if (!fromPeriod) {
        throw new StudentBudgetApiError(409, 'INSUFFICIENT_TRANSFERABLE_FUNDS', 'Source period has no funds.');
      }
      if (fromPeriod.status === 'closed' || toPeriod?.status === 'closed') {
        throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', 'Cannot transfer involving a closed period.');
      }
      const availableToTransfer = computePeriodUnspent(fromPeriod);
      if (availableToTransfer < input.amountMinorUnits) {
        throw new StudentBudgetApiError(
          409,
          'INSUFFICIENT_TRANSFERABLE_FUNDS',
          `Only ${availableToTransfer} minor units available in ${input.fromMonthKey}.`
        );
      }

      const now = new Date().toISOString();
      const currentMonthKey = getCurrentMonthKey(student.timezone);
      const destBase =
        toPeriod ??
        this.buildEmptyPeriod(ownerUid, studentId, input.toMonthKey, student.currencyCode, currentMonthKey);

      const nextFrom: StudentBudgetPeriod = {
        ...fromPeriod,
        approvedTransfersOutMinor: fromPeriod.approvedTransfersOutMinor + input.amountMinorUnits,
        version: fromPeriod.version + 1,
        updatedAt: now,
      };
      nextFrom.endingUnspentMinor = computePeriodUnspent(nextFrom);

      const nextTo: StudentBudgetPeriod = {
        ...destBase,
        approvedTransfersInMinor: destBase.approvedTransfersInMinor + input.amountMinorUnits,
        version: destBase.version + 1,
        updatedAt: now,
      };
      nextTo.endingUnspentMinor = computePeriodUnspent(nextTo);

      await tx.savePeriod(nextFrom);
      await tx.savePeriod(nextTo);

      const transfer: StudentBudgetTransfer = {
        id: makeId('trf'),
        studentId,
        ownerUid,
        fromMonthKey: input.fromMonthKey,
        toMonthKey: input.toMonthKey,
        amountMinorUnits: input.amountMinorUnits,
        currencyCode: student.currencyCode,
        reason: input.reason,
        approvedByUid: ownerUid,
        idempotencyKey,
        createdAt: now,
        reversedAt: null,
      };
      await tx.saveTransfer(transfer);
      await this.appendAudit(
        tx,
        ownerUid,
        studentId,
        'transfer_approved',
        transfer.id,
        `Transferred ${input.amountMinorUnits} from ${input.fromMonthKey} to ${input.toMonthKey}`
      );
      return { transfer, fromPeriod: nextFrom, toPeriod: nextTo };
    });
  }

  async recordSavingsMovement(
    ownerUid: string,
    studentId: string,
    idempotencyKey: string,
    input: {
      periodId?: string | null;
      type: 'deposit' | 'withdrawal';
      amountMinorUnits: number;
      date: string;
      note: string;
    }
  ) {
    return await this.runIdempotent(ownerUid, `savings:${studentId}`, idempotencyKey, input, 201, async (tx) => {
      const student = await this.requireOwnedProfile(tx, ownerUid, studentId);
      const movements = await tx.listSavingsMovements(ownerUid, studentId);
      const currentSavings = computeSavingsBalance(movements);

      if (input.type === 'withdrawal' && input.amountMinorUnits > currentSavings) {
        throw new StudentBudgetApiError(
          409,
          'INSUFFICIENT_SAVINGS_BALANCE',
          `Cannot withdraw ${input.amountMinorUnits}; savings balance is ${currentSavings}.`
        );
      }

      const now = new Date().toISOString();
      if (input.type === 'deposit' && input.periodId) {
        const period = await tx.getPeriod(ownerUid, studentId, input.periodId);
        if (!period) {
          throw new StudentBudgetApiError(404, 'NOT_FOUND', `Period ${input.periodId} not found.`);
        }
        if (period.status === 'closed') {
          throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', `Period ${input.periodId} is closed.`);
        }
        const unspent = computePeriodUnspent(period);
        if (unspent < input.amountMinorUnits) {
          throw new StudentBudgetApiError(
            409,
            'INSUFFICIENT_TRANSFERABLE_FUNDS',
            `Period ${input.periodId} only has ${unspent} unspent.`
          );
        }
        const nextPeriod: StudentBudgetPeriod = {
          ...period,
          savingsTransfersOutMinor: period.savingsTransfersOutMinor + input.amountMinorUnits,
          version: period.version + 1,
          updatedAt: now,
        };
        nextPeriod.endingUnspentMinor = computePeriodUnspent(nextPeriod);
        await tx.savePeriod(nextPeriod);
      }

      const movement: SavingsMovement = {
        id: makeId('sav'),
        studentId,
        ownerUid,
        periodId: input.periodId ?? null,
        type: input.type,
        amountMinorUnits: input.amountMinorUnits,
        currencyCode: student.currencyCode,
        date: input.date,
        note: input.note,
        idempotencyKey,
        createdAt: now,
        reversedAt: null,
      };
      await tx.saveSavingsMovement(movement);
      await this.appendAudit(
        tx,
        ownerUid,
        studentId,
        'savings_movement',
        movement.id,
        `Savings ${input.type} ${input.amountMinorUnits}`
      );
      return {
        movement,
        savingsBalanceMinor:
          input.type === 'deposit'
            ? currentSavings + input.amountMinorUnits
            : currentSavings - input.amountMinorUnits,
      };
    });
  }

  async closePeriod(
    ownerUid: string,
    studentId: string,
    monthKey: string,
    carryForwardUnspent: boolean
  ) {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const student = await this.requireOwnedProfile(tx, ownerUid, studentId);
      const period = await tx.getPeriod(ownerUid, studentId, monthKey);
      if (!period) {
        throw new StudentBudgetApiError(404, 'NOT_FOUND', `Period ${monthKey} not found.`);
      }
      if (period.status === 'closed') {
        throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', `Period ${monthKey} is already closed.`);
      }
      const unspent = computePeriodUnspent(period);
      period.endingUnspentMinor = unspent;
      const diff = reconcilePeriod(period);
      if (diff !== 0) {
        throw new StudentBudgetApiError(409, 'RECONCILIATION_MISMATCH', 'Period does not reconcile.');
      }

      const now = new Date().toISOString();
      let nextMonthPeriod: StudentBudgetPeriod | null = null;
      let closedPeriod: StudentBudgetPeriod = {
        ...period,
        status: 'closed',
        closedAt: now,
        updatedAt: now,
        version: period.version + 1,
      };

      if (carryForwardUnspent && unspent > 0) {
        const nextMonthKey = addMonthsToMonthKey(monthKey, 1);
        const existingNext = await tx.getPeriod(ownerUid, studentId, nextMonthKey);
        if (existingNext?.status === 'closed') {
          throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', `Next period ${nextMonthKey} is closed.`);
        }
        const nextBase =
          existingNext ??
          this.buildEmptyPeriod(
            ownerUid,
            studentId,
            nextMonthKey,
            student.currencyCode,
            getCurrentMonthKey(student.timezone)
          );
        closedPeriod = {
          ...closedPeriod,
          approvedTransfersOutMinor: closedPeriod.approvedTransfersOutMinor + unspent,
        };
        closedPeriod.endingUnspentMinor = computePeriodUnspent(closedPeriod);

        nextMonthPeriod = {
          ...nextBase,
          beginningCarryForwardMinor: nextBase.beginningCarryForwardMinor + unspent,
          version: nextBase.version + 1,
          updatedAt: now,
        };
        nextMonthPeriod.endingUnspentMinor = computePeriodUnspent(nextMonthPeriod);
        await tx.savePeriod(nextMonthPeriod);
      }

      await tx.savePeriod(closedPeriod);
      await this.appendAudit(
        tx,
        ownerUid,
        studentId,
        'period_closed',
        monthKey,
        carryForwardUnspent ? `Closed ${monthKey} with carry-forward` : `Closed ${monthKey}`
      );
      return { closedPeriod, nextMonthPeriod, reconciliationDiffMinor: 0 };
    });
  }

  async reopenPeriod(ownerUid: string, studentId: string, monthKey: string, reason: string) {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const student = await this.requireOwnedProfile(tx, ownerUid, studentId);
      const period = await tx.getPeriod(ownerUid, studentId, monthKey);
      if (!period) {
        throw new StudentBudgetApiError(404, 'NOT_FOUND', `Period ${monthKey} not found.`);
      }
      const currentMonthKey = getCurrentMonthKey(student.timezone);
      const reopened: StudentBudgetPeriod = {
        ...period,
        status: monthKey > currentMonthKey ? 'upcoming' : 'active',
        closedAt: null,
        version: period.version + 1,
        updatedAt: new Date().toISOString(),
      };
      await tx.savePeriod(reopened);
      await this.appendAudit(tx, ownerUid, studentId, 'period_reopened', monthKey, `Reopened ${monthKey}: ${reason}`);
      return reopened;
    });
  }

  async getStudentReport(ownerUid: string, studentId: string) {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const student = await this.requireOwnedProfile(tx, ownerUid, studentId);
      const [plans, receipts, periods, expenses, transfers, savingsMovements, auditEvents] =
        await Promise.all([
          tx.listPlans(ownerUid, studentId),
          tx.listReceipts(ownerUid, studentId),
          tx.listPeriods(ownerUid, studentId),
          tx.listExpenses(ownerUid, studentId),
          tx.listTransfers(ownerUid, studentId),
          tx.listSavingsMovements(ownerUid, studentId),
          tx.listAuditEvents(ownerUid, studentId),
        ]);
      const summary = computeStudentSummary({
        student,
        plans,
        receipts,
        periods,
        expenses,
        savingsMovements,
        currentMonthKey: getCurrentMonthKey(student.timezone),
      });
      return {
        summary,
        plans,
        receipts,
        periods,
        expenses,
        transfers,
        savingsMovements,
        auditEvents,
      };
    });
  }
}

export const studentBudgetService = new StudentBudgetService();
