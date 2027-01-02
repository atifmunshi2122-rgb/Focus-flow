import crypto from 'node:crypto';
import type { CurrencyCode } from '../../src/types/index.js';
import { smartNotificationService } from './smartNotificationService.js';
import type {
  FundingPlan,
  FundingReceipt,
  OneTimeExpenseItem,
  ReceiptMonthAllocation,
  RecurringExpenseFrequency,
  RecurringExpenseRule,
  SavingsMovement,
  StudentAllowanceLink,
  StudentAllocationMode,
  StudentAuditEvent,
  StudentBudgetPeriod,
  StudentBudgetTransfer,
  StudentDashboardSummary,
  StudentExpense,
  StudentFixedCommitment,
  StudentFundingCadence,
  StudentPaymentMethod,
  StudentProfile,
  StudentSavingsGoal,
} from '../../src/types/studentBudget.js';
import {
  addMonthsToMonthKey,
  advanceRecurringDueDate,
  allocateReceiptToPeriods,
  computeCategoryBreakdown,
  computePeriodUnspent,
  computeSavingsBalance,
  computeStudentAlerts,
  computeStudentForecast,
  computeStudentPlanningMetrics,
  computeStudentSummary,
  enumerateCoverageMonths,
  selectSingleActivePlan,
  evaluateBudgetThreshold,
  recomputePeriodsWithAutoCarryForward,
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

function getCurrentDateString(timezone = 'Asia/Kolkata'): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value || '2027';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}-${m}-${d}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function getCurrentMonthKey(timezone = 'Asia/Kolkata'): string {
  return getCurrentDateString(timezone).slice(0, 7);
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

  private async requireMutableProfile(
    tx: StudentBudgetTxContext,
    ownerUid: string,
    studentId: string
  ): Promise<StudentProfile> {
    const profile = await this.requireOwnedProfile(tx, ownerUid, studentId);
    if (profile.status === 'archived') {
      throw new StudentBudgetApiError(
        422,
        'PROFILE_ARCHIVED',
        'Cannot modify an archived student profile. Restore the profile first.'
      );
    }
    return profile;
  }

  private async assertEmergencyReserveSafe(
    tx: StudentBudgetTxContext,
    ownerUid: string,
    student: StudentProfile,
    proposedDeductionMinor: number,
    useEmergencyReserve?: boolean
  ): Promise<void> {
    const reserveMinor = student.emergencyReserveMinor ?? 0;
    if (reserveMinor <= 0 || proposedDeductionMinor <= 0) return;

    const [receipts, expenses, savingsMovements] = await Promise.all([
      tx.listReceipts(ownerUid, student.id),
      tx.listExpenses(ownerUid, student.id),
      tx.listSavingsMovements(ownerUid, student.id),
    ]);
    const totalReceived = receipts
      .filter((r) => !r.reversedAt)
      .reduce((s, r) => s + r.receivedAmountMinor, 0);
    const totalOneTime = receipts
      .filter((r) => !r.reversedAt)
      .reduce((s, r) => s + (r.oneTimeExpensesMinor ?? 0), 0);
    const totalRegular = expenses
      .filter((e) => !e.reversedAt)
      .reduce((s, e) => s + e.amountMinorUnits, 0);
    const savingsBal = computeSavingsBalance(savingsMovements);
    const externalSavingsWithdrawals = savingsMovements
      .filter((m) => !m.reversedAt && m.type === 'withdrawal' && !m.periodId)
      .reduce((s, m) => s + m.amountMinorUnits, 0);
    const availableBeforeDeductionMinor =
      totalReceived - totalOneTime - totalRegular - savingsBal - externalSavingsWithdrawals;
    const resultingBalanceMinor = availableBeforeDeductionMinor - proposedDeductionMinor;

    if (resultingBalanceMinor < reserveMinor && !useEmergencyReserve) {
      const shortfallMinor = reserveMinor - resultingBalanceMinor;
      throw new StudentBudgetApiError(
        409,
        'EMERGENCY_RESERVE_CONFIRMATION_REQUIRED',
        'This operation dips into your Emergency Reserve. Confirm emergency reserve usage to proceed.',
        {
          availableBeforeDeductionMinor,
          proposedDeductionMinor,
          resultingBalanceMinor,
          reserveMinor,
          shortfallMinor,
        }
      );
    }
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
      budgetMode?: 'full_balance' | 'monthly_allocation';
      planningDurationMonths?: number;
      planningStartMonth?: string;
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
        budgetMode: input.budgetMode ?? 'monthly_allocation',
        ...(input.planningDurationMonths !== undefined ? { planningDurationMonths: input.planningDurationMonths } : {}),
        ...(input.planningStartMonth !== undefined ? { planningStartMonth: input.planningStartMonth } : {}),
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
      const existing = await this.requireMutableProfile(tx, ownerUid, studentId);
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
      const student = await this.requireMutableProfile(tx, ownerUid, studentId);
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
      await this.requireMutableProfile(tx, ownerUid, studentId);
      const existing = await tx.getPlan(ownerUid, studentId, planId);
      if (!existing) {
        throw new StudentBudgetApiError(404, 'NOT_FOUND', 'Funding plan not found.');
      }
      const now = new Date().toISOString();
      if (input.status === 'active') {
        const allPlans = await tx.listPlans(ownerUid, studentId);
        for (const p of allPlans) {
          if (p.id !== planId && p.status === 'active') {
            await tx.savePlan({ ...p, status: 'archived', updatedAt: now, version: p.version + 1 });
          }
        }
      }
      const updated: FundingPlan = {
        ...existing,
        ...(input.plannedMonthlyAmountMinor !== undefined ? { plannedMonthlyAmountMinor: input.plannedMonthlyAmountMinor } : {}),
        ...(input.expectedNextReceiptDate !== undefined ? { expectedNextReceiptDate: input.expectedNextReceiptDate } : {}),
        ...(input.allocationMode !== undefined ? { allocationMode: input.allocationMode } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        version: existing.version + 1,
        updatedAt: now,
      };
      await tx.savePlan(updated);
      await this.appendAudit(tx, ownerUid, studentId, 'plan_updated', planId, 'Updated funding plan');
      return updated;
    });
  }

  private async syncPeriodsCarryForward(
    tx: StudentBudgetTxContext,
    existingPeriods: StudentBudgetPeriod[],
    updatedPeriods: StudentBudgetPeriod[] = []
  ): Promise<StudentBudgetPeriod[]> {
    const byMonth = new Map<string, StudentBudgetPeriod>();
    for (const p of existingPeriods) byMonth.set(p.monthKey, p);
    for (const p of updatedPeriods) byMonth.set(p.monthKey, p);
    const merged = Array.from(byMonth.values());
    const recomputed = recomputePeriodsWithAutoCarryForward(merged);
    const now = new Date().toISOString();
    for (const p of recomputed) {
      const prev = byMonth.get(p.monthKey);
      if (
        prev &&
        (prev.beginningCarryForwardMinor !== p.beginningCarryForwardMinor ||
          prev.endingUnspentMinor !== p.endingUnspentMinor)
      ) {
        await tx.savePeriod({
          ...p,
          updatedAt: now,
        });
      }
    }
    return recomputed;
  }

  async recordReceipt(
    ownerUid: string,
    studentId: string,
    idempotencyKey: string,
    input: {
      planId?: string | null;
      receivedAmountMinor: number;
      oneTimeExpensesMinor?: number;
      oneTimeItems?: OneTimeExpenseItem[];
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
      const student = await this.requireMutableProfile(tx, ownerUid, studentId);
      if (student.status === 'archived') {
        throw new StudentBudgetApiError(422, 'PROFILE_ARCHIVED', 'Cannot record receipt for an archived student.');
      }
      if (input.currencyCode !== student.currencyCode) {
        throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'Receipt currency must match student profile currency.');
      }
      const oneTimeExpensesMinor =
        input.oneTimeItems && input.oneTimeItems.length > 0
          ? input.oneTimeItems.reduce((sum, item) => sum + item.amountMinor, 0)
          : input.oneTimeExpensesMinor ?? 0;

      const { allocations, unallocatedAmountMinor, availableBudgetMinor } = allocateReceiptToPeriods({
        receivedAmountMinor: input.receivedAmountMinor,
        oneTimeExpensesMinor,
        coverageStartMonth: input.coverageStartMonth,
        coverageMonths: input.coverageMonths,
        allocationMode: input.allocationMode,
        customAllocations: input.customAllocations,
      });

      const currentMonthKey = getCurrentMonthKey(student.timezone);
      const plans = await tx.listPlans(ownerUid, studentId);
      const activePlan = selectSingleActivePlan(plans, studentId);

      // Read all covered periods before writing (Firestore transaction rule)
      const [existingPeriods, periodDocs] = await Promise.all([
        tx.listPeriods(ownerUid, studentId),
        Promise.all(allocations.map((a) => tx.getPeriod(ownerUid, studentId, a.monthKey))),
      ]);

      const savedPeriods: StudentBudgetPeriod[] = [];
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
        savedPeriods.push(nextPeriod);
      }

      await this.syncPeriodsCarryForward(tx, existingPeriods, savedPeriods);

      const receipt: FundingReceipt = {
        id: makeId('rcpt'),
        studentId,
        ownerUid,
        planId: input.planId ?? activePlan?.id ?? null,
        receivedAmountMinor: input.receivedAmountMinor,
        oneTimeExpensesMinor,
        ...(input.oneTimeItems && input.oneTimeItems.length > 0 ? { oneTimeItems: input.oneTimeItems } : {}),
        availableBudgetMinor,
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
        `Recorded receipt ${receipt.receivedAmountMinor} (one-time ${oneTimeExpensesMinor}, available ${availableBudgetMinor}) across ${receipt.coverageMonths} month(s)`
      );
      return receipt;
    });
  }

  async listPeriods(ownerUid: string, studentId: string): Promise<StudentBudgetPeriod[]> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      await this.requireOwnedProfile(tx, ownerUid, studentId);
      return recomputePeriodsWithAutoCarryForward(await tx.listPeriods(ownerUid, studentId));
    });
  }

  async getPeriodDetails(ownerUid: string, studentId: string, monthKey: string) {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const student = await this.requireOwnedProfile(tx, ownerUid, studentId);
      const allPeriods = recomputePeriodsWithAutoCarryForward(await tx.listPeriods(ownerUid, studentId));
      const period = allPeriods.find((p) => p.monthKey === monthKey) ?? null;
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
      useEmergencyReserve?: boolean;
      notes?: string;
    }
  ) {
    return await this.runIdempotent(ownerUid, `expense:${studentId}:${monthKey}`, idempotencyKey, input, 201, async (tx) => {
      const student = await this.requireMutableProfile(tx, ownerUid, studentId);
      if (input.currencyCode !== student.currencyCode) {
        throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'Expense currency must match student profile currency.');
      }
      const [existingPeriod, existingPeriods] = await Promise.all([
        tx.getPeriod(ownerUid, studentId, monthKey),
        tx.listPeriods(ownerUid, studentId),
      ]);
      if (existingPeriod && existingPeriod.status === 'closed') {
        throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', `Period ${monthKey} is closed.`);
      }
      await this.assertEmergencyReserveSafe(
        tx,
        ownerUid,
        student,
        input.amountMinorUnits,
        input.useEmergencyReserve
      );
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
        ...(input.useEmergencyReserve ? { isEmergencyUse: true } : {}),
        ...(input.notes ? { notes: input.notes } : {}),
        idempotencyKey,
        createdAt: now,
        updatedAt: now,
        reversedAt: null,
        reversalReason: null,
      };
      await tx.saveExpense(expense);
      const synced = await this.syncPeriodsCarryForward(tx, existingPeriods, [nextPeriod]);
      await this.appendAudit(tx, ownerUid, studentId, 'expense_recorded', expense.id, `Expense ${expense.description}`);
      if (input.useEmergencyReserve) {
        await this.appendAudit(
          tx,
          ownerUid,
          studentId,
          'emergency_reserve_used',
          expense.id,
          `Authorized emergency reserve usage for ${expense.description} (${expense.amountMinorUnits})`
        );
      }
      return { expense, period: synced.find((p) => p.monthKey === monthKey) ?? nextPeriod };
    }).then((res) => {
      if (!res.replayed && res.statusCode === 201 && res.result?.period) {
        const p = res.result.period;
        const spendable =
          p.fundedAllocationMinor +
          p.beginningCarryForwardMinor +
          p.approvedTransfersInMinor -
          p.approvedTransfersOutMinor -
          p.savingsTransfersOutMinor;
        const threshold = evaluateBudgetThreshold(spendable, p.expensesTotalMinor);
        if (threshold.level === 'warning_80' || threshold.level === 'overspent_100') {
          const isCritical = threshold.level !== 'warning_80';
          void smartNotificationService
            .dispatchNotification({
              ownerUid,
              category: 'finance',
              eventType: isCritical ? 'budget_100' : 'budget_80',
              priority: isCritical ? 'high' : 'normal',
              title: isCritical ? 'Monthly Budget Limit Reached' : '80% Monthly Budget Used',
              body: `You have used ${threshold.usagePercent}% of your ${monthKey} Student Budget.`,
              severity: isCritical ? 'danger' : 'warning',
              targetTab: 'finance',
              targetSubId: studentId,
              idempotencyKey: `budget_thresh:${studentId}:${monthKey}:${threshold.level}`,
              bypassSelfGuard: true,
            })
            .catch(() => {});
        }
      }
      return res;
    });
  }

  async updateExpense(
    ownerUid: string,
    studentId: string,
    expenseId: string,
    input: {
      amountMinorUnits?: number;
      categoryName?: string;
      description?: string;
      date?: string;
      periodId?: string;
      useEmergencyReserve?: boolean;
      notes?: string;
    }
  ): Promise<StudentExpense> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const student = await this.requireMutableProfile(tx, ownerUid, studentId);
      const existing = await tx.getExpense(ownerUid, studentId, expenseId);
      if (!existing) {
        throw new StudentBudgetApiError(404, 'NOT_FOUND', 'Expense not found.');
      }
      if (existing.reversedAt) {
        throw new StudentBudgetApiError(422, 'EXPENSE_REVERSED', 'Cannot edit a reversed expense.');
      }
      const nextDate = input.date ?? existing.date;
      const targetPeriodId =
        input.periodId ??
        (input.date !== undefined ? input.date.slice(0, 7) : existing.periodId);

      const [sourcePeriod, destPeriod, existingPeriods] = await Promise.all([
        tx.getPeriod(ownerUid, studentId, existing.periodId),
        targetPeriodId !== existing.periodId
          ? tx.getPeriod(ownerUid, studentId, targetPeriodId)
          : Promise.resolve(null),
        tx.listPeriods(ownerUid, studentId),
      ]);
      if (sourcePeriod && sourcePeriod.status === 'closed') {
        throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', `Period ${existing.periodId} is closed.`);
      }
      if (targetPeriodId !== existing.periodId && destPeriod && destPeriod.status === 'closed') {
        throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', `Period ${targetPeriodId} is closed.`);
      }
      const now = new Date().toISOString();
      const nextAmount = input.amountMinorUnits ?? existing.amountMinorUnits;
      const delta = nextAmount - existing.amountMinorUnits;

      if (delta > 0) {
        await this.assertEmergencyReserveSafe(
          tx,
          ownerUid,
          student,
          delta,
          input.useEmergencyReserve
        );
      }

      const updated: StudentExpense = {
        ...existing,
        periodId: targetPeriodId,
        amountMinorUnits: nextAmount,
        ...(input.categoryName !== undefined ? { categoryName: input.categoryName } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.date !== undefined ? { date: nextDate } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        updatedAt: now,
      };
      await tx.saveExpense(updated);

      if (targetPeriodId !== existing.periodId) {
        const changedPeriods: StudentBudgetPeriod[] = [];
        if (sourcePeriod) {
          const nextSource: StudentBudgetPeriod = {
            ...sourcePeriod,
            expensesTotalMinor: Math.max(0, sourcePeriod.expensesTotalMinor - existing.amountMinorUnits),
            version: sourcePeriod.version + 1,
            updatedAt: now,
          };
          nextSource.endingUnspentMinor = computePeriodUnspent(nextSource);
          await tx.savePeriod(nextSource);
          changedPeriods.push(nextSource);
        }
        const destBase =
          destPeriod ??
          this.buildEmptyPeriod(
            ownerUid,
            studentId,
            targetPeriodId,
            student.currencyCode,
            getCurrentMonthKey(student.timezone)
          );
        const nextDest: StudentBudgetPeriod = {
          ...destBase,
          expensesTotalMinor: destBase.expensesTotalMinor + nextAmount,
          version: destBase.version + 1,
          updatedAt: now,
        };
        nextDest.endingUnspentMinor = computePeriodUnspent(nextDest);
        await tx.savePeriod(nextDest);
        changedPeriods.push(nextDest);
        await this.syncPeriodsCarryForward(tx, existingPeriods, changedPeriods);
      } else if (sourcePeriod && delta !== 0) {
        const nextPeriod: StudentBudgetPeriod = {
          ...sourcePeriod,
          expensesTotalMinor: Math.max(0, sourcePeriod.expensesTotalMinor + delta),
          version: sourcePeriod.version + 1,
          updatedAt: now,
        };
        nextPeriod.endingUnspentMinor = computePeriodUnspent(nextPeriod);
        await tx.savePeriod(nextPeriod);
        await this.syncPeriodsCarryForward(tx, existingPeriods, [nextPeriod]);
      }

      await this.appendAudit(
        tx,
        ownerUid,
        studentId,
        'expense_updated',
        expenseId,
        `Updated expense ${updated.description} (${updated.amountMinorUnits})`
      );
      return updated;
    });
  }

  async reverseExpense(
    ownerUid: string,
    studentId: string,
    expenseId: string,
    reason: string
  ) {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      await this.requireMutableProfile(tx, ownerUid, studentId);
      const existing = await tx.getExpense(ownerUid, studentId, expenseId);
      if (!existing) {
        throw new StudentBudgetApiError(404, 'NOT_FOUND', 'Expense not found.');
      }
      if (existing.reversedAt) {
        return existing;
      }
      const [period, existingPeriods] = await Promise.all([
        tx.getPeriod(ownerUid, studentId, existing.periodId),
        tx.listPeriods(ownerUid, studentId),
      ]);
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
        await this.syncPeriodsCarryForward(tx, existingPeriods, [nextPeriod]);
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

  async reverseReceipt(
    ownerUid: string,
    studentId: string,
    receiptId: string,
    reason: string
  ): Promise<FundingReceipt> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      await this.requireMutableProfile(tx, ownerUid, studentId);
      const [receipts, existingPeriods] = await Promise.all([
        tx.listReceipts(ownerUid, studentId),
        tx.listPeriods(ownerUid, studentId),
      ]);
      const existing = receipts.find((r) => r.id === receiptId);
      if (!existing) {
        throw new StudentBudgetApiError(404, 'NOT_FOUND', 'Funding receipt not found.');
      }
      if (existing.reversedAt) {
        return existing;
      }

      const periodByMonth = new Map(existingPeriods.map((p) => [p.monthKey, p]));
      for (const alloc of existing.allocations) {
        const period = periodByMonth.get(alloc.monthKey);
        if (period && period.status === 'closed') {
          throw new StudentBudgetApiError(
            422,
            'PERIOD_CLOSED',
            `Period ${alloc.monthKey} is closed; reopen it before reversing this receipt.`
          );
        }
      }

      const now = new Date().toISOString();
      const updatedPeriods: StudentBudgetPeriod[] = [];
      for (const alloc of existing.allocations) {
        const period = periodByMonth.get(alloc.monthKey);
        if (!period) continue;
        const nextPeriod: StudentBudgetPeriod = {
          ...period,
          fundedAllocationMinor: Math.max(0, period.fundedAllocationMinor - alloc.amountMinor),
          version: period.version + 1,
          updatedAt: now,
        };
        nextPeriod.endingUnspentMinor = computePeriodUnspent(nextPeriod);
        await tx.savePeriod(nextPeriod);
        updatedPeriods.push(nextPeriod);
      }

      if (updatedPeriods.length > 0) {
        await this.syncPeriodsCarryForward(tx, existingPeriods, updatedPeriods);
      }

      const reversed: FundingReceipt = {
        ...existing,
        reversedAt: now,
        reversalReason: reason,
      };
      await tx.saveReceipt(reversed);
      await this.appendAudit(tx, ownerUid, studentId, 'receipt_reversed', receiptId, `Reversed receipt: ${reason}`);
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
      const student = await this.requireMutableProfile(tx, ownerUid, studentId);
      const [fromPeriod, toPeriod, existingPeriods] = await Promise.all([
        tx.getPeriod(ownerUid, studentId, input.fromMonthKey),
        tx.getPeriod(ownerUid, studentId, input.toMonthKey),
        tx.listPeriods(ownerUid, studentId),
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
      const synced = await this.syncPeriodsCarryForward(tx, existingPeriods, [nextFrom, nextTo]);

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
      return {
        transfer,
        fromPeriod: synced.find((p) => p.monthKey === input.fromMonthKey) ?? nextFrom,
        toPeriod: synced.find((p) => p.monthKey === input.toMonthKey) ?? nextTo,
      };
    });
  }

  async recordSavingsMovement(
    ownerUid: string,
    studentId: string,
    idempotencyKey: string,
    input: {
      periodId?: string | null;
      goalId?: string | null;
      type: 'deposit' | 'withdrawal';
      creditToMonthlyAllowance?: boolean;
      amountMinorUnits: number;
      date: string;
      note: string;
      useEmergencyReserve?: boolean;
    }
  ) {
    return await this.runIdempotent(ownerUid, `savings:${studentId}`, idempotencyKey, input, 201, async (tx) => {
      const student = await this.requireMutableProfile(tx, ownerUid, studentId);
      const needsPeriod = Boolean(
        input.periodId && (input.type === 'deposit' || (input.type === 'withdrawal' && input.creditToMonthlyAllowance))
      );
      const [movements, goal, period, existingPeriods] = await Promise.all([
        tx.listSavingsMovements(ownerUid, studentId),
        input.goalId ? tx.getSavingsGoal(ownerUid, studentId, input.goalId) : Promise.resolve(null),
        needsPeriod && input.periodId
          ? tx.getPeriod(ownerUid, studentId, input.periodId)
          : Promise.resolve(null),
        needsPeriod && input.periodId
          ? tx.listPeriods(ownerUid, studentId)
          : Promise.resolve([]),
      ]);
      const currentSavings = computeSavingsBalance(movements);

      if (input.goalId && !goal) {
        throw new StudentBudgetApiError(404, 'NOT_FOUND', 'Savings goal not found.');
      }
      if (goal && input.type === 'deposit' && goal.status === 'archived') {
        throw new StudentBudgetApiError(422, 'GOAL_ARCHIVED', 'Cannot deposit to an archived savings goal.');
      }
      if (goal && input.type === 'withdrawal' && input.amountMinorUnits > goal.currentSavedMinor) {
        throw new StudentBudgetApiError(
          409,
          'INSUFFICIENT_GOAL_BALANCE',
          `Cannot withdraw ${input.amountMinorUnits}; goal balance is ${goal.currentSavedMinor}.`
        );
      }
      if (input.type === 'withdrawal' && input.amountMinorUnits > currentSavings) {
        throw new StudentBudgetApiError(
          409,
          'INSUFFICIENT_SAVINGS_BALANCE',
          `Cannot withdraw ${input.amountMinorUnits}; savings balance is ${currentSavings}.`
        );
      }

      const now = new Date().toISOString();
      if (input.type === 'deposit' && input.periodId) {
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
        await this.syncPeriodsCarryForward(tx, existingPeriods, [nextPeriod]);
      } else if (input.type === 'withdrawal' && input.creditToMonthlyAllowance) {
        if (!input.periodId) {
          throw new StudentBudgetApiError(
            422,
            'PERIOD_REQUIRED',
            'A target monthly period is required to credit Monthly Allowance.'
          );
        }
        if (!period) {
          throw new StudentBudgetApiError(404, 'NOT_FOUND', `Period ${input.periodId} not found.`);
        }
        if (period.status === 'closed') {
          throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', `Period ${input.periodId} is closed.`);
        }
        const nextPeriod: StudentBudgetPeriod = {
          ...period,
          approvedTransfersInMinor: period.approvedTransfersInMinor + input.amountMinorUnits,
          version: period.version + 1,
          updatedAt: now,
        };
        nextPeriod.endingUnspentMinor = computePeriodUnspent(nextPeriod);
        await tx.savePeriod(nextPeriod);
        await this.syncPeriodsCarryForward(tx, existingPeriods, [nextPeriod]);
      }

      if (goal) {
        const updatedGoal: StudentSavingsGoal = {
          ...goal,
          currentSavedMinor:
            input.type === 'deposit'
              ? goal.currentSavedMinor + input.amountMinorUnits
              : goal.currentSavedMinor - input.amountMinorUnits,
          updatedAt: now,
        };
        await tx.saveSavingsGoal(updatedGoal);
      }

      const movement: SavingsMovement = {
        id: makeId('sav'),
        studentId,
        ownerUid,
        periodId:
          input.type === 'deposit' || input.creditToMonthlyAllowance ? (input.periodId ?? null) : null,
        ...(goal ? { goalId: goal.id, goalName: goal.name } : {}),
        type: input.type,
        ...(input.type === 'withdrawal' ? { creditToMonthlyAllowance: Boolean(input.creditToMonthlyAllowance) } : {}),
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
        `Savings ${input.type} ${input.amountMinorUnits}${goal ? ` (${goal.name})` : ''}`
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

  async createRecurringRule(
    ownerUid: string,
    studentId: string,
    idempotencyKey: string,
    input: {
      title: string;
      categoryName: string;
      amountMinor: number;
      currencyCode: CurrencyCode;
      frequency: RecurringExpenseFrequency;
      intervalDays?: number;
      startDate: string;
      endDate?: string | null;
    }
  ) {
    return await this.runIdempotent(ownerUid, `create_recurring:${studentId}`, idempotencyKey, input, 201, async (tx) => {
      const student = await this.requireMutableProfile(tx, ownerUid, studentId);
      if (input.currencyCode !== student.currencyCode) {
        throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'Currency must match student profile currency.');
      }
      const now = new Date().toISOString();
      const rule: RecurringExpenseRule = {
        id: makeId('rec'),
        studentId,
        ownerUid,
        title: input.title,
        categoryName: input.categoryName,
        amountMinor: input.amountMinor,
        currencyCode: input.currencyCode,
        frequency: input.frequency,
        ...(input.intervalDays !== undefined ? { intervalDays: input.intervalDays } : {}),
        startDate: input.startDate,
        endDate: input.endDate ?? null,
        nextDueDate: input.startDate,
        status: 'active',
        lastConfirmedDueDate: null,
        createdAt: now,
        updatedAt: now,
      };
      await tx.saveRecurringRule(rule);
      await this.appendAudit(tx, ownerUid, studentId, 'recurring_created', rule.id, `Created recurring rule ${rule.title}`);
      return rule;
    });
  }

  async updateRecurringRule(
    ownerUid: string,
    studentId: string,
    ruleId: string,
    input: {
      title?: string;
      categoryName?: string;
      amountMinor?: number;
      frequency?: RecurringExpenseFrequency;
      intervalDays?: number;
      endDate?: string | null;
      status?: 'active' | 'paused';
    }
  ): Promise<RecurringExpenseRule> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      await this.requireMutableProfile(tx, ownerUid, studentId);
      const existing = await tx.getRecurringRule(ownerUid, studentId, ruleId);
      if (!existing) {
        throw new StudentBudgetApiError(404, 'NOT_FOUND', 'Recurring rule not found.');
      }
      const updated: RecurringExpenseRule = {
        ...existing,
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.categoryName !== undefined ? { categoryName: input.categoryName } : {}),
        ...(input.amountMinor !== undefined ? { amountMinor: input.amountMinor } : {}),
        ...(input.frequency !== undefined ? { frequency: input.frequency } : {}),
        ...(input.intervalDays !== undefined ? { intervalDays: input.intervalDays } : {}),
        ...(input.endDate !== undefined ? { endDate: input.endDate } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        updatedAt: new Date().toISOString(),
      };
      await tx.saveRecurringRule(updated);
      await this.appendAudit(tx, ownerUid, studentId, 'recurring_updated', ruleId, `Updated recurring rule ${updated.title}`);
      return updated;
    });
  }

  async confirmRecurringExpense(
    ownerUid: string,
    studentId: string,
    ruleId: string,
    idempotencyKey: string,
    input?: { dueDate?: string; useEmergencyReserve?: boolean }
  ) {
    return await this.runIdempotent(ownerUid, `confirm_recurring:${studentId}:${ruleId}`, idempotencyKey, input ?? {}, 201, async (tx) => {
      const student = await this.requireMutableProfile(tx, ownerUid, studentId);
      const rule = await tx.getRecurringRule(ownerUid, studentId, ruleId);
      if (!rule) {
        throw new StudentBudgetApiError(404, 'NOT_FOUND', 'Recurring rule not found.');
      }
      if (rule.status !== 'active') {
        throw new StudentBudgetApiError(422, 'RECURRING_PAUSED', 'Recurring rule is paused.');
      }
      const dueDate = rule.nextDueDate;
      if (input?.dueDate && input.dueDate !== dueDate) {
        throw new StudentBudgetApiError(409, 'STALE_RECURRING_DUE_DATE', `Expected due date ${dueDate}.`);
      }
      if (rule.lastConfirmedDueDate === dueDate) {
        throw new StudentBudgetApiError(409, 'DUPLICATE_RECURRING_CONFIRMATION', `Due date ${dueDate} already confirmed.`);
      }
      if (rule.endDate && dueDate > rule.endDate) {
        throw new StudentBudgetApiError(422, 'RECURRING_ENDED', 'Recurring rule has passed its end date.');
      }

      const monthKey = dueDate.slice(0, 7);
      const [existingPeriod, existingPeriods] = await Promise.all([
        tx.getPeriod(ownerUid, studentId, monthKey),
        tx.listPeriods(ownerUid, studentId),
      ]);
      if (existingPeriod && existingPeriod.status === 'closed') {
        throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', `Period ${monthKey} is closed.`);
      }

      await this.assertEmergencyReserveSafe(
        tx,
        ownerUid,
        student,
        rule.amountMinor,
        input?.useEmergencyReserve
      );

      const now = new Date().toISOString();
      const base =
        existingPeriod ??
        this.buildEmptyPeriod(ownerUid, studentId, monthKey, student.currencyCode, getCurrentMonthKey(student.timezone));
      const nextPeriod: StudentBudgetPeriod = {
        ...base,
        expensesTotalMinor: base.expensesTotalMinor + rule.amountMinor,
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
        date: dueDate,
        amountMinorUnits: rule.amountMinor,
        currencyCode: rule.currencyCode,
        categoryName: rule.categoryName,
        description: `${rule.title} (Recurring)`,
        expenseKind: 'recurring',
        ...(input?.useEmergencyReserve ? { isEmergencyUse: true } : {}),
        idempotencyKey,
        createdAt: now,
        updatedAt: now,
        reversedAt: null,
        reversalReason: null,
      };
      await tx.saveExpense(expense);

      const nextDueDate = advanceRecurringDueDate(dueDate, rule.frequency, rule.intervalDays);
      const updatedRule: RecurringExpenseRule = {
        ...rule,
        lastConfirmedDueDate: dueDate,
        nextDueDate,
        updatedAt: now,
      };
      await tx.saveRecurringRule(updatedRule);
      await this.syncPeriodsCarryForward(tx, existingPeriods, [nextPeriod]);
      await this.appendAudit(
        tx,
        ownerUid,
        studentId,
        'recurring_confirmed',
        expense.id,
        `Confirmed recurring expense ${rule.title} for ${dueDate}`
      );
      return { expense, rule: updatedRule };
    });
  }

  async createSavingsGoal(
    ownerUid: string,
    studentId: string,
    idempotencyKey: string,
    input: { name: string; targetAmountMinor: number; currencyCode: CurrencyCode }
  ) {
    return await this.runIdempotent(ownerUid, `create_goal:${studentId}`, idempotencyKey, input, 201, async (tx) => {
      const student = await this.requireMutableProfile(tx, ownerUid, studentId);
      if (input.currencyCode !== student.currencyCode) {
        throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'Goal currency must match student profile currency.');
      }
      const now = new Date().toISOString();
      const goal: StudentSavingsGoal = {
        id: makeId('gol'),
        studentId,
        ownerUid,
        name: input.name,
        targetAmountMinor: input.targetAmountMinor,
        currentSavedMinor: 0,
        currencyCode: input.currencyCode,
        status: 'active',
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
      };
      await tx.saveSavingsGoal(goal);
      await this.appendAudit(tx, ownerUid, studentId, 'savings_goal_created', goal.id, `Created savings goal ${goal.name}`);
      return goal;
    });
  }

  async updateSavingsGoal(
    ownerUid: string,
    studentId: string,
    goalId: string,
    input: { name?: string; targetAmountMinor?: number }
  ): Promise<StudentSavingsGoal> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      await this.requireMutableProfile(tx, ownerUid, studentId);
      const existing = await tx.getSavingsGoal(ownerUid, studentId, goalId);
      if (!existing) {
        throw new StudentBudgetApiError(404, 'NOT_FOUND', 'Savings goal not found.');
      }
      const updated: StudentSavingsGoal = {
        ...existing,
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.targetAmountMinor !== undefined ? { targetAmountMinor: input.targetAmountMinor } : {}),
        updatedAt: new Date().toISOString(),
      };
      await tx.saveSavingsGoal(updated);
      await this.appendAudit(tx, ownerUid, studentId, 'savings_goal_updated', goalId, `Updated savings goal ${updated.name}`);
      return updated;
    });
  }

  async archiveSavingsGoal(ownerUid: string, studentId: string, goalId: string): Promise<StudentSavingsGoal> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      await this.requireMutableProfile(tx, ownerUid, studentId);
      const existing = await tx.getSavingsGoal(ownerUid, studentId, goalId);
      if (!existing) {
        throw new StudentBudgetApiError(404, 'NOT_FOUND', 'Savings goal not found.');
      }
      const now = new Date().toISOString();
      const updated: StudentSavingsGoal = {
        ...existing,
        status: 'archived',
        archivedAt: now,
        updatedAt: now,
      };
      await tx.saveSavingsGoal(updated);
      await this.appendAudit(tx, ownerUid, studentId, 'savings_goal_archived', goalId, `Archived savings goal ${updated.name}`);
      return updated;
    });
  }

  async setBudgetMode(
    ownerUid: string,
    studentId: string,
    input: {
      budgetMode: 'full_balance' | 'monthly_allocation';
      planningDurationMonths?: number;
      planningStartMonth?: string;
    }
  ): Promise<StudentProfile> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const existing = await this.requireMutableProfile(tx, ownerUid, studentId);
      const updated: StudentProfile = {
        ...existing,
        budgetMode: input.budgetMode,
        ...(input.planningDurationMonths !== undefined ? { planningDurationMonths: input.planningDurationMonths } : {}),
        ...(input.planningStartMonth !== undefined ? { planningStartMonth: input.planningStartMonth } : {}),
        updatedAt: new Date().toISOString(),
      };
      await tx.saveProfile(updated);
      await this.appendAudit(
        tx,
        ownerUid,
        studentId,
        'budget_mode_updated',
        studentId,
        `Switched budget mode to ${input.budgetMode}${input.planningDurationMonths ? ` (${input.planningDurationMonths}m)` : ''}`
      );
      return updated;
    });
  }

  async createFixedCommitment(
    ownerUid: string,
    studentId: string,
    idempotencyKey: string,
    input: {
      title: string;
      categoryName: string;
      amountMinor: number;
      currencyCode: CurrencyCode;
      kind: 'one_time' | 'recurring';
      dueDate: string;
    }
  ) {
    return await this.runIdempotent(ownerUid, `create_commitment:${studentId}`, idempotencyKey, input, 201, async (tx) => {
      const student = await this.requireMutableProfile(tx, ownerUid, studentId);
      if (input.currencyCode !== student.currencyCode) {
        throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'Commitment currency must match student profile currency.');
      }
      const now = new Date().toISOString();
      const rootId = makeId('cmt');
      const startMonth = input.dueDate.slice(0, 7);
      const dayPart = Math.min(28, Math.max(1, Number(input.dueDate.slice(8, 10)) || 1));

      let targetMonths = [startMonth];
      if (input.kind === 'recurring') {
        const [periods, plans] = await Promise.all([
          tx.listPeriods(ownerUid, studentId),
          tx.listPlans(ownerUid, studentId),
        ]);
        const activePlan = selectSingleActivePlan(plans, studentId);
        const periodMonths = periods
          .filter((p) => p.monthKey >= startMonth && p.status !== 'closed')
          .map((p) => p.monthKey)
          .sort((a, b) => a.localeCompare(b));
        if (periodMonths.length > 0) {
          targetMonths = periodMonths.includes(startMonth)
            ? periodMonths
            : [startMonth, ...periodMonths];
        } else {
          const fallbackDuration = Math.max(
            1,
            student.planningDurationMonths ?? activePlan?.coverageMonths ?? 3
          );
          targetMonths = enumerateCoverageMonths(startMonth, fallbackDuration);
        }
      }

      const commitment: StudentFixedCommitment = {
        id: rootId,
        studentId,
        ownerUid,
        title: input.title,
        categoryName: input.categoryName,
        amountMinor: input.amountMinor,
        currencyCode: input.currencyCode,
        kind: input.kind,
        ...(input.kind === 'recurring' ? { recurringGroupId: rootId } : {}),
        dueDate: input.dueDate,
        status: 'unpaid',
        paidDate: null,
        paidExpenseId: null,
        createdAt: now,
        updatedAt: now,
      };
      await tx.saveFixedCommitment(commitment);

      for (const monthKey of targetMonths) {
        if (monthKey === startMonth) continue;
        const occId = `cmt_rec_${rootId}_${monthKey}`;
        await tx.saveFixedCommitment({
          id: occId,
          studentId,
          ownerUid,
          title: input.title,
          categoryName: input.categoryName,
          amountMinor: input.amountMinor,
          currencyCode: input.currencyCode,
          kind: 'recurring',
          recurringGroupId: rootId,
          dueDate: `${monthKey}-${String(dayPart).padStart(2, '0')}`,
          status: 'unpaid',
          paidDate: null,
          paidExpenseId: null,
          createdAt: now,
          updatedAt: now,
        });
      }

      await this.appendAudit(
        tx,
        ownerUid,
        studentId,
        'commitment_created',
        commitment.id,
        `Added fixed commitment ${commitment.title} (${commitment.amountMinor})${targetMonths.length > 1 ? ` across ${targetMonths.length} months` : ''}`
      );
      return commitment;
    });
  }

  async payFixedCommitment(
    ownerUid: string,
    studentId: string,
    commitmentId: string,
    idempotencyKey: string,
    input: { paidDate: string; useEmergencyReserve?: boolean }
  ) {
    return await this.runIdempotent(ownerUid, `pay_commitment:${studentId}:${commitmentId}`, idempotencyKey, input, 200, async (tx) => {
      const student = await this.requireMutableProfile(tx, ownerUid, studentId);
      const commitment = await tx.getFixedCommitment(ownerUid, studentId, commitmentId);
      if (!commitment) {
        throw new StudentBudgetApiError(404, 'NOT_FOUND', 'Fixed commitment not found.');
      }
      if (commitment.status === 'paid') {
        throw new StudentBudgetApiError(409, 'COMMITMENT_ALREADY_PAID', 'This fixed commitment has already been paid.');
      }
      await this.assertEmergencyReserveSafe(
        tx,
        ownerUid,
        student,
        commitment.amountMinor,
        input.useEmergencyReserve
      );
      const monthKey = input.paidDate.slice(0, 7);
      const nextMonthKey =
        commitment.kind === 'recurring' ? addMonthsToMonthKey(commitment.dueDate.slice(0, 7), 1) : '';
      const dayPart =
        commitment.kind === 'recurring' ? Math.min(28, Math.max(1, Number(commitment.dueDate.slice(8, 10)) || 1)) : 1;
      const nextDueDate =
        commitment.kind === 'recurring' ? `${nextMonthKey}-${String(dayPart).padStart(2, '0')}` : '';
      const groupId = commitment.recurringGroupId || commitment.id;
      const nextCommitmentId =
        commitment.kind === 'recurring' ? `cmt_rec_${groupId}_${nextMonthKey}` : '';

      // Firestore transactions require all reads before any write.
      const [existingPeriod, existingPeriods, existingNext] = await Promise.all([
        tx.getPeriod(ownerUid, studentId, monthKey),
        tx.listPeriods(ownerUid, studentId),
        commitment.kind === 'recurring'
          ? tx.getFixedCommitment(ownerUid, studentId, nextCommitmentId)
          : Promise.resolve(null),
      ]);
      if (existingPeriod && existingPeriod.status === 'closed') {
        throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', `Period ${monthKey} is closed.`);
      }
      const now = new Date().toISOString();
      const base =
        existingPeriod ??
        this.buildEmptyPeriod(ownerUid, studentId, monthKey, student.currencyCode, getCurrentMonthKey(student.timezone));
      const nextPeriod: StudentBudgetPeriod = {
        ...base,
        expensesTotalMinor: base.expensesTotalMinor + commitment.amountMinor,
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
        date: input.paidDate,
        amountMinorUnits: commitment.amountMinor,
        currencyCode: commitment.currencyCode,
        categoryName: commitment.categoryName,
        description: `${commitment.title} (Fixed Commitment)`,
        expenseKind: 'fixed_commitment',
        idempotencyKey,
        createdAt: now,
        updatedAt: now,
        reversedAt: null,
        reversalReason: null,
      };
      await tx.saveExpense(expense);

      const paidCommitment: StudentFixedCommitment = {
        ...commitment,
        status: 'paid',
        paidDate: input.paidDate,
        paidExpenseId: expense.id,
        updatedAt: now,
      };
      await tx.saveFixedCommitment(paidCommitment);

      if (commitment.kind === 'recurring' && !existingNext) {
        await tx.saveFixedCommitment({
          id: nextCommitmentId,
          studentId,
          ownerUid,
          title: commitment.title,
          categoryName: commitment.categoryName,
          amountMinor: commitment.amountMinor,
          currencyCode: commitment.currencyCode,
          kind: 'recurring',
          recurringGroupId: groupId,
          dueDate: nextDueDate,
          status: 'unpaid',
          createdAt: now,
          updatedAt: now,
        });
      }

      await this.syncPeriodsCarryForward(tx, existingPeriods, [nextPeriod]);
      await this.appendAudit(
        tx,
        ownerUid,
        studentId,
        'commitment_paid',
        commitment.id,
        `Paid fixed commitment ${commitment.title} (${commitment.amountMinor})`
      );
      return { commitment: paidCommitment, expense };
    });
  }

  async deleteFixedCommitment(
    ownerUid: string,
    studentId: string,
    commitmentId: string,
    scope: 'single' | 'series' = 'single'
  ): Promise<{ deleted: boolean; deletedCount: number; deletedIds: string[] }> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      await this.requireMutableProfile(tx, ownerUid, studentId);
      const existing = await tx.getFixedCommitment(ownerUid, studentId, commitmentId);
      if (!existing) {
        throw new StudentBudgetApiError(404, 'NOT_FOUND', 'Fixed commitment not found.');
      }

      if (scope === 'series') {
        const groupId = existing.recurringGroupId || existing.id;
        const existingMonth = existing.dueDate.slice(0, 7);
        const allCommitments = await tx.listFixedCommitments(ownerUid, studentId);
        const targets = allCommitments.filter(
          (c) =>
            (c.recurringGroupId || c.id) === groupId &&
            c.status === 'unpaid' &&
            c.dueDate.slice(0, 7) >= existingMonth
        );
        if (targets.length === 0) {
          throw new StudentBudgetApiError(
            422,
            'COMMITMENT_ALREADY_PAID',
            'Cannot delete a paid commitment; reverse its expense instead.'
          );
        }
        const deletedIds: string[] = [];
        for (const target of targets) {
          await tx.deleteFixedCommitment(ownerUid, studentId, target.id);
          deletedIds.push(target.id);
        }
        await this.appendAudit(
          tx,
          ownerUid,
          studentId,
          'commitment_deleted',
          groupId,
          `Stopped recurring commitment ${existing.title} from ${existingMonth} (${deletedIds.length} unpaid occurrences removed)`
        );
        return { deleted: true, deletedCount: deletedIds.length, deletedIds };
      }

      if (existing.status === 'paid') {
        throw new StudentBudgetApiError(422, 'COMMITMENT_ALREADY_PAID', 'Cannot delete a paid commitment; reverse its expense instead.');
      }
      await tx.deleteFixedCommitment(ownerUid, studentId, commitmentId);
      await this.appendAudit(tx, ownerUid, studentId, 'commitment_deleted', commitmentId, `Removed unpaid commitment ${existing.title}`);
      return { deleted: true, deletedCount: 1, deletedIds: [commitmentId] };
    });
  }

  async reallocatePlanDuration(
    ownerUid: string,
    studentId: string,
    input: { coverageMonths: number; startMonth?: string }
  ): Promise<StudentBudgetPeriod[]> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const student = await this.requireMutableProfile(tx, ownerUid, studentId);
      const existingPeriods = await tx.listPeriods(ownerUid, studentId);
      const currentMonthKey = getCurrentMonthKey(student.timezone);
      const anchorMonth = input.startMonth || currentMonthKey;

      const openTargetPeriods = existingPeriods.filter(
        (p) => p.monthKey >= anchorMonth && p.status !== 'closed'
      );
      const totalOpenFunded = openTargetPeriods.reduce((s, p) => s + p.fundedAllocationMinor, 0);
      const newMonths: string[] = [];
      for (let i = 0; i < input.coverageMonths; i++) {
        newMonths.push(addMonthsToMonthKey(anchorMonth, i));
      }
      for (const mk of newMonths) {
        const ex = existingPeriods.find((p) => p.monthKey === mk);
        if (ex?.status === 'closed') {
          throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', `Period ${mk} is closed and cannot be reallocated.`);
        }
      }

      // Put any rounding remainder in the final month so base*(n-1) + final === totalOpenFunded
      const basePerMonth = Math.floor(totalOpenFunded / newMonths.length);
      const remainder = totalOpenFunded - basePerMonth * newMonths.length;
      const now = new Date().toISOString();
      const byMonth = new Map(existingPeriods.map((p) => [p.monthKey, p]));
      const updatedPeriods: StudentBudgetPeriod[] = [];

      // Clear fundedAllocationMinor on open periods outside the new range and close empty ones
      for (const p of openTargetPeriods) {
        if (!newMonths.includes(p.monthKey)) {
          const isEmpty =
            p.expensesTotalMinor === 0 &&
            p.approvedTransfersInMinor === 0 &&
            p.approvedTransfersOutMinor === 0 &&
            p.savingsTransfersOutMinor === 0;
          const cleared: StudentBudgetPeriod = {
            ...p,
            fundedAllocationMinor: 0,
            ...(isEmpty ? { status: 'closed' as const, closedAt: now } : {}),
            version: p.version + 1,
            updatedAt: now,
          };
          cleared.endingUnspentMinor = computePeriodUnspent(cleared);
          await tx.savePeriod(cleared);
          updatedPeriods.push(cleared);
        }
      }

      for (let i = 0; i < newMonths.length; i++) {
        const mk = newMonths[i];
        const allocated = i === newMonths.length - 1 ? basePerMonth + remainder : basePerMonth;
        const base =
          byMonth.get(mk) ??
          this.buildEmptyPeriod(ownerUid, studentId, mk, student.currencyCode, currentMonthKey);
        const nextP: StudentBudgetPeriod = {
          ...base,
          fundedAllocationMinor: allocated,
          version: base.version + 1,
          updatedAt: now,
        };
        nextP.endingUnspentMinor = computePeriodUnspent(nextP);
        await tx.savePeriod(nextP);
        updatedPeriods.push(nextP);
      }

      await tx.saveProfile({
        ...student,
        planningDurationMonths: input.coverageMonths,
        planningStartMonth: anchorMonth,
        updatedAt: now,
      });
      const synced = await this.syncPeriodsCarryForward(tx, existingPeriods, updatedPeriods);
      await this.appendAudit(
        tx,
        ownerUid,
        studentId,
        'plan_reallocated',
        studentId,
        `Reallocated ${totalOpenFunded} across ${input.coverageMonths} month(s) from ${anchorMonth}`
      );
      return synced;
    });
  }

  async setEmergencyReserve(
    ownerUid: string,
    studentId: string,
    amountMinor: number
  ): Promise<StudentProfile> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const existing = await this.requireMutableProfile(tx, ownerUid, studentId);
      const updated: StudentProfile = {
        ...existing,
        emergencyReserveMinor: amountMinor,
        updatedAt: new Date().toISOString(),
      };
      await tx.saveProfile(updated);
      await this.appendAudit(
        tx,
        ownerUid,
        studentId,
        'emergency_reserve_updated',
        studentId,
        `Updated emergency reserve to ${amountMinor}`
      );
      return updated;
    });
  }

  async getAllowanceLink(ownerUid: string): Promise<StudentAllowanceLink | null> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      return await tx.getAllowanceLink(ownerUid);
    });
  }

  async connectAllowanceLink(ownerUid: string, studentId: string): Promise<StudentAllowanceLink> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const student = await this.requireOwnedProfile(tx, ownerUid, studentId);
      if (student.status === 'archived') {
        throw new StudentBudgetApiError(422, 'PROFILE_ARCHIVED', 'Cannot link an archived student profile.');
      }
      if (student.currencyCode !== 'INR') {
        throw new StudentBudgetApiError(
          422,
          'CURRENCY_UNSUPPORTED_FOR_ALLOWANCE',
          `Monthly Allowance currently supports INR profiles only (selected profile uses ${student.currencyCode}).`
        );
      }
      const now = new Date().toISOString();
      const link: StudentAllowanceLink = {
        ownerUid,
        studentId: student.id,
        studentName: student.displayName,
        currencyCode: student.currencyCode,
        connected: true,
        connectedAt: now,
        disconnectedAt: null,
        lastSyncedAt: now,
        lastSyncError: null,
      };
      await tx.saveAllowanceLink(link);
      await this.appendAudit(
        tx,
        ownerUid,
        student.id,
        'allowance_connected',
        student.id,
        `Connected ${student.displayName} to Monthly Allowance`
      );
      return link;
    });
  }

  async disconnectAllowanceLink(ownerUid: string): Promise<StudentAllowanceLink | null> {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const existing = await tx.getAllowanceLink(ownerUid);
      if (!existing) return null;
      const now = new Date().toISOString();
      const updated: StudentAllowanceLink = {
        ...existing,
        connected: false,
        disconnectedAt: now,
      };
      await tx.saveAllowanceLink(updated);
      await this.appendAudit(
        tx,
        ownerUid,
        existing.studentId,
        'allowance_disconnected',
        existing.studentId,
        `Disconnected ${existing.studentName} from Monthly Allowance (history preserved)`
      );
      return updated;
    });
  }

  async syncAllowanceExpense(
    ownerUid: string,
    idempotencyKey: string,
    input: {
      externalExpenseId: string;
      action: 'upsert' | 'delete';
      expectedStudentId?: string;
      revision?: number;
      date?: string;
      amountMinorUnits?: number;
      currencyCode: CurrencyCode;
      categoryName?: string;
      description?: string;
      expectedUpdatedAt?: string | null;
      notes?: string;
    }
  ) {
    return await this.runIdempotent(ownerUid, 'allowance_sync_expense', idempotencyKey, input, 200, async (tx) => {
      const link = await tx.getAllowanceLink(ownerUid);
      if (!link || !link.connected) {
        return { synced: false as const, reason: 'NOT_CONNECTED' as const };
      }
      if (input.expectedStudentId && input.expectedStudentId !== link.studentId) {
        throw new StudentBudgetApiError(
          409,
          'STUDENT_PROFILE_MISMATCH',
          `Queued sync belongs to student ${input.expectedStudentId}, but ${link.studentId} is currently connected.`
        );
      }
      const student = await this.requireMutableProfile(tx, ownerUid, link.studentId);
      if (input.currencyCode !== student.currencyCode) {
        await tx.saveAllowanceLink({
          ...link,
          lastSyncError: `Currency mismatch: received ${input.currencyCode}, expected ${student.currencyCode}.`,
        });
        return { synced: false as const, reason: 'CURRENCY_MISMATCH' as const };
      }

      const canonicalExtId = `ma_exp:${input.externalExpenseId}`;
      const existingExpenses = await tx.listExpenses(ownerUid, student.id);
      const match = existingExpenses.find((e) => e.externalSourceId === canonicalExtId) ?? null;

      const resolvedDate = input.date || match?.date || getCurrentDateString(student.timezone);
      const monthKey = resolvedDate.slice(0, 7);
      const [existingPeriods, existingPeriod] = await Promise.all([
        tx.listPeriods(ownerUid, student.id),
        tx.getPeriod(ownerUid, student.id, monthKey),
      ]);
      const now = new Date().toISOString();

      if (input.action === 'delete') {
        if (!match || match.reversedAt) {
          return { synced: true as const, action: 'noop' as const };
        }
        const targetPeriod = existingPeriods.find((p) => p.monthKey === match.periodId);
        if (targetPeriod && targetPeriod.status === 'closed') {
          throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', `Period ${match.periodId} is closed.`);
        }
        if (targetPeriod) {
          const nextPeriod: StudentBudgetPeriod = {
            ...targetPeriod,
            expensesTotalMinor: Math.max(0, targetPeriod.expensesTotalMinor - match.amountMinorUnits),
            version: targetPeriod.version + 1,
            updatedAt: now,
          };
          nextPeriod.endingUnspentMinor = computePeriodUnspent(nextPeriod);
          await tx.savePeriod(nextPeriod);
          await this.syncPeriodsCarryForward(tx, existingPeriods, [nextPeriod]);
        }
        await tx.saveExpense({
          ...match,
          reversedAt: now,
          reversalReason: 'Deleted in Monthly Allowance',
          updatedAt: now,
        });
        await tx.saveAllowanceLink({ ...link, lastSyncedAt: now, lastSyncError: null });
        await this.appendAudit(
          tx,
          ownerUid,
          student.id,
          'allowance_expense_synced',
          match.id,
          `Reversed synced Monthly Allowance expense: ${match.description}`
        );
        return { synced: true as const, action: 'reversed' as const, expenseId: match.id };
      }

      // action === 'upsert'
      if (match && !match.reversedAt) {
        if (
          typeof input.revision === 'number' &&
          typeof match.syncRevision === 'number' &&
          input.revision < match.syncRevision
        ) {
          throw new StudentBudgetApiError(
            409,
            'STALE_SYNC_REVISION',
            `Stale sync revision ${input.revision} (current is ${match.syncRevision}).`
          );
        }
        if (input.expectedUpdatedAt && match.updatedAt > input.expectedUpdatedAt) {
          await tx.saveAllowanceLink({
            ...link,
            lastSyncError: `Conflict on ${match.description}: modified concurrently.`,
          });
          throw new StudentBudgetApiError(
            409,
            'SYNC_CONFLICT',
            'Simultaneous edit conflict detected on this transaction.'
          );
        }
        const nextAmount = input.amountMinorUnits ?? match.amountMinorUnits;
        if (match.periodId !== monthKey) {
          // Date moved across months: reverse old period and add to new period
          const oldPeriod = existingPeriods.find((p) => p.monthKey === match.periodId);
          if (oldPeriod?.status === 'closed' || existingPeriod?.status === 'closed') {
            throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', 'Cannot move synced expense across closed period.');
          }
          const changedPeriods: StudentBudgetPeriod[] = [];
          if (oldPeriod) {
            const pOld: StudentBudgetPeriod = {
              ...oldPeriod,
              expensesTotalMinor: Math.max(0, oldPeriod.expensesTotalMinor - match.amountMinorUnits),
              version: oldPeriod.version + 1,
              updatedAt: now,
            };
            pOld.endingUnspentMinor = computePeriodUnspent(pOld);
            await tx.savePeriod(pOld);
            changedPeriods.push(pOld);
          }
          const baseNew =
            existingPeriod ??
            this.buildEmptyPeriod(ownerUid, student.id, monthKey, student.currencyCode, getCurrentMonthKey(student.timezone));
          const pNew: StudentBudgetPeriod = {
            ...baseNew,
            expensesTotalMinor: baseNew.expensesTotalMinor + nextAmount,
            version: baseNew.version + 1,
            updatedAt: now,
          };
          pNew.endingUnspentMinor = computePeriodUnspent(pNew);
          await tx.savePeriod(pNew);
          changedPeriods.push(pNew);
          await this.syncPeriodsCarryForward(tx, existingPeriods, changedPeriods);
        } else {
          const delta = nextAmount - match.amountMinorUnits;
          if (delta !== 0) {
            const p = existingPeriods.find((x) => x.monthKey === monthKey);
            if (p && p.status === 'closed') {
              throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', `Period ${monthKey} is closed.`);
            }
            if (p) {
              const nextP: StudentBudgetPeriod = {
                ...p,
                expensesTotalMinor: Math.max(0, p.expensesTotalMinor + delta),
                version: p.version + 1,
                updatedAt: now,
              };
              nextP.endingUnspentMinor = computePeriodUnspent(nextP);
              await tx.savePeriod(nextP);
              await this.syncPeriodsCarryForward(tx, existingPeriods, [nextP]);
            }
          }
        }
        const updatedExp: StudentExpense = {
          ...match,
          periodId: monthKey,
          date: resolvedDate,
          amountMinorUnits: nextAmount,
          categoryName: input.categoryName ?? match.categoryName,
          description: input.description ?? match.description,
          syncRevision:
            typeof input.revision === 'number'
              ? input.revision
              : (match.syncRevision ?? 1) + 1,
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          updatedAt: now,
        };
        await tx.saveExpense(updatedExp);
        await tx.saveAllowanceLink({ ...link, lastSyncedAt: now, lastSyncError: null });
        return { synced: true as const, action: 'updated' as const, expenseId: updatedExp.id };
      }

      if (!input.amountMinorUnits || input.amountMinorUnits <= 0) {
        throw new StudentBudgetApiError(
          400,
          'VALIDATION_ERROR',
          'amountMinorUnits is required when creating a new synced expense.'
        );
      }
      if (existingPeriod && existingPeriod.status === 'closed') {
        throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', `Period ${monthKey} is closed.`);
      }
      const base =
        existingPeriod ??
        this.buildEmptyPeriod(ownerUid, student.id, monthKey, student.currencyCode, getCurrentMonthKey(student.timezone));
      const nextPeriod: StudentBudgetPeriod = {
        ...base,
        expensesTotalMinor: base.expensesTotalMinor + input.amountMinorUnits,
        version: base.version + 1,
        updatedAt: now,
      };
      nextPeriod.endingUnspentMinor = computePeriodUnspent(nextPeriod);
      await tx.savePeriod(nextPeriod);

      const created: StudentExpense = {
        id: makeId('exp'),
        studentId: student.id,
        ownerUid,
        periodId: monthKey,
        date: resolvedDate,
        amountMinorUnits: input.amountMinorUnits,
        currencyCode: input.currencyCode,
        categoryName: input.categoryName || 'General',
        description: input.description || 'Monthly Allowance Expense',
        externalSourceId: canonicalExtId,
        sourceModule: 'monthly_allowance',
        syncRevision: typeof input.revision === 'number' ? input.revision : 1,
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        idempotencyKey,
        createdAt: now,
        updatedAt: now,
        reversedAt: null,
        reversalReason: null,
      };
      await tx.saveExpense(created);
      await this.syncPeriodsCarryForward(tx, existingPeriods, [nextPeriod]);
      await tx.saveAllowanceLink({ ...link, lastSyncedAt: now, lastSyncError: null });
      await this.appendAudit(
        tx,
        ownerUid,
        student.id,
        'allowance_expense_synced',
        created.id,
        `Synced Monthly Allowance expense: ${created.description}`
      );
      return { synced: true as const, action: 'created' as const, expenseId: created.id };
    });
  }

  async closePeriod(
    ownerUid: string,
    studentId: string,
    monthKey: string,
    carryForwardUnspent: boolean
  ) {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const student = await this.requireMutableProfile(tx, ownerUid, studentId);
      const [period, existingPeriods] = await Promise.all([
        tx.getPeriod(ownerUid, studentId, monthKey),
        tx.listPeriods(ownerUid, studentId),
      ]);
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
      const closedPeriod: StudentBudgetPeriod = {
        ...period,
        status: 'closed',
        carryForwardDisabled: !carryForwardUnspent,
        closedAt: now,
        updatedAt: now,
        version: period.version + 1,
      };
      closedPeriod.endingUnspentMinor = computePeriodUnspent(closedPeriod);
      await tx.savePeriod(closedPeriod);

      const updatedList: StudentBudgetPeriod[] = [closedPeriod];
      const nextMonthKey = addMonthsToMonthKey(monthKey, 1);
      const existingNext = existingPeriods.find((p) => p.monthKey === nextMonthKey) ?? null;
      if (carryForwardUnspent && unspent > 0) {
        if (existingNext?.status === 'closed') {
          throw new StudentBudgetApiError(422, 'PERIOD_CLOSED', `Next period ${nextMonthKey} is closed.`);
        }
        if (!existingNext) {
          const nextBase = this.buildEmptyPeriod(
            ownerUid,
            studentId,
            nextMonthKey,
            student.currencyCode,
            getCurrentMonthKey(student.timezone)
          );
          await tx.savePeriod(nextBase);
          updatedList.push(nextBase);
        }
      }

      const synced = await this.syncPeriodsCarryForward(tx, existingPeriods, updatedList);
      const nextMonthPeriod = synced.find((p) => p.monthKey === nextMonthKey) ?? existingNext;

      await this.appendAudit(
        tx,
        ownerUid,
        studentId,
        'period_closed',
        monthKey,
        carryForwardUnspent ? `Closed ${monthKey} with carry-forward` : `Closed ${monthKey}`
      );
      return {
        closedPeriod: synced.find((p) => p.monthKey === monthKey) ?? closedPeriod,
        nextMonthPeriod,
        reconciliationDiffMinor: 0,
      };
    });
  }

  async reopenPeriod(ownerUid: string, studentId: string, monthKey: string, reason: string) {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const student = await this.requireMutableProfile(tx, ownerUid, studentId);
      const [period, existingPeriods] = await Promise.all([
        tx.getPeriod(ownerUid, studentId, monthKey),
        tx.listPeriods(ownerUid, studentId),
      ]);
      if (!period) {
        throw new StudentBudgetApiError(404, 'NOT_FOUND', `Period ${monthKey} not found.`);
      }
      const currentMonthKey = getCurrentMonthKey(student.timezone);
      const reopened: StudentBudgetPeriod = {
        ...period,
        status: monthKey > currentMonthKey ? 'upcoming' : 'active',
        carryForwardDisabled: false,
        closedAt: null,
        version: period.version + 1,
        updatedAt: new Date().toISOString(),
      };
      await tx.savePeriod(reopened);
      const synced = await this.syncPeriodsCarryForward(tx, existingPeriods, [reopened]);
      await this.appendAudit(tx, ownerUid, studentId, 'period_reopened', monthKey, `Reopened ${monthKey}: ${reason}`);
      return synced.find((p) => p.monthKey === monthKey) ?? reopened;
    });
  }

  async getStudentReport(ownerUid: string, studentId: string) {
    return await this.repo.runTransaction(ownerUid, async (tx) => {
      const student = await this.requireOwnedProfile(tx, ownerUid, studentId);
      const [plans, receipts, periods, expenses, transfers, savingsMovements, recurringRules, savingsGoals, commitments, auditEvents] =
        await Promise.all([
          tx.listPlans(ownerUid, studentId),
          tx.listReceipts(ownerUid, studentId),
          tx.listPeriods(ownerUid, studentId),
          tx.listExpenses(ownerUid, studentId),
          tx.listTransfers(ownerUid, studentId),
          tx.listSavingsMovements(ownerUid, studentId),
          tx.listRecurringRules(ownerUid, studentId),
          tx.listSavingsGoals(ownerUid, studentId),
          tx.listFixedCommitments(ownerUid, studentId),
          tx.listAuditEvents(ownerUid, studentId),
        ]);
      const recomputedPeriods = recomputePeriodsWithAutoCarryForward(periods);
      const todayDate = getCurrentDateString(student.timezone);
      const summary = computeStudentSummary({
        student,
        plans,
        receipts,
        periods: recomputedPeriods,
        expenses,
        savingsMovements,
        currentMonthKey: todayDate.slice(0, 7),
      });
      const planningMetrics = computeStudentPlanningMetrics({
        summary,
        periods: recomputedPeriods,
        commitments,
        todayDate,
      });
      const forecast = computeStudentForecast({
        summary,
        periods: recomputedPeriods,
        expenses,
        todayDate,
      });
      const alerts = computeStudentAlerts({
        summary,
        recurringRules,
        todayDate,
      });
      const categoryBreakdown = computeCategoryBreakdown(expenses);
      return {
        summary,
        planningMetrics,
        plans,
        receipts,
        periods: recomputedPeriods,
        expenses,
        transfers,
        savingsMovements,
        recurringRules,
        savingsGoals,
        commitments,
        forecast,
        alerts,
        categoryBreakdown,
        auditEvents,
      };
    });
  }
}

export const studentBudgetService = new StudentBudgetService();
