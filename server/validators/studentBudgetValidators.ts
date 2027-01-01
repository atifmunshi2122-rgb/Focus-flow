import type { CurrencyCode } from '../../src/types/index.js';
import type {
  OneTimeExpenseItem,
  ReceiptMonthAllocation,
  RecurringExpenseFrequency,
  StudentAllocationMode,
  StudentBudgetMode,
  StudentFundingCadence,
  StudentPaymentMethod,
} from '../../src/types/studentBudget.js';
import {
  MAX_SAFE_MINOR_UNITS,
  isValidCalendarDate,
  isValidMonthKey,
} from '../../src/lib/studentBudgetEngine.js';

export class StudentBudgetApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    if (details) this.details = details;
  }
}

const ALLOWED_CURRENCIES = new Set<CurrencyCode>(['INR', 'USD', 'EUR', 'GBP']);
const ALLOWED_CADENCES = new Set<StudentFundingCadence>([
  'monthly',
  'quarterly',
  'half_yearly',
  'yearly',
  'custom',
]);
const ALLOWED_ALLOC_MODES = new Set<StudentAllocationMode>(['equal', 'custom']);
const ALLOWED_RECURRING_FREQS = new Set<RecurringExpenseFrequency>([
  'weekly',
  'monthly',
  'quarterly',
  'custom',
]);
const ALLOWED_PAYMENT_METHODS = new Set<StudentPaymentMethod>([
  'cash',
  'upi_bank',
  'debit_card',
  'credit_card',
  'other',
]);

export function assertPlainObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object.');
  }
  return body as Record<string, unknown>;
}

export function rejectUnknownFields(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>
): void {
  const unknown = Object.keys(obj).filter((k) => !allowed.has(k));
  if (unknown.length > 0) {
    throw new StudentBudgetApiError(
      400,
      'VALIDATION_ERROR',
      `Unknown field(s): ${unknown.join(', ')}`
    );
  }
}

export function requireNonEmptyStr(val: unknown, field: string, maxLen = 120): string {
  if (typeof val !== 'string' || !val.trim()) {
    throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', `${field} is required.`);
  }
  const trimmed = val.trim();
  if (trimmed.length > maxLen) {
    throw new StudentBudgetApiError(
      400,
      'VALIDATION_ERROR',
      `${field} must be <= ${maxLen} characters.`
    );
  }
  return trimmed;
}

export function optionalStr(val: unknown, field: string, maxLen = 500): string | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val !== 'string') {
    throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', `${field} must be a string.`);
  }
  const trimmed = val.trim();
  if (trimmed.length > maxLen) {
    throw new StudentBudgetApiError(
      400,
      'VALIDATION_ERROR',
      `${field} must be <= ${maxLen} characters.`
    );
  }
  return trimmed;
}

export function requireCurrency(val: unknown): CurrencyCode {
  if (typeof val !== 'string' || !ALLOWED_CURRENCIES.has(val as CurrencyCode)) {
    throw new StudentBudgetApiError(
      400,
      'VALIDATION_ERROR',
      'currencyCode must be one of INR, USD, EUR, GBP.'
    );
  }
  return val as CurrencyCode;
}

export function requirePositiveMinor(val: unknown, field: string): number {
  if (
    typeof val !== 'number' ||
    !Number.isSafeInteger(val) ||
    val <= 0 ||
    val > MAX_SAFE_MINOR_UNITS
  ) {
    throw new StudentBudgetApiError(
      400,
      'VALIDATION_ERROR',
      `${field} must be a positive safe integer in minor units.`
    );
  }
  return val;
}

export function requireNonNegativeMinor(val: unknown, field: string): number {
  if (
    typeof val !== 'number' ||
    !Number.isSafeInteger(val) ||
    val < 0 ||
    val > MAX_SAFE_MINOR_UNITS
  ) {
    throw new StudentBudgetApiError(
      400,
      'VALIDATION_ERROR',
      `${field} must be a non-negative safe integer in minor units.`
    );
  }
  return val;
}

export function requireMonthKey(val: unknown, field: string): string {
  if (typeof val !== 'string' || !isValidMonthKey(val.trim())) {
    throw new StudentBudgetApiError(
      400,
      'VALIDATION_ERROR',
      `${field} must be a valid YYYY-MM month.`
    );
  }
  return val.trim();
}

export function requireCalendarDate(val: unknown, field: string): string {
  if (typeof val !== 'string' || !isValidCalendarDate(val.trim())) {
    throw new StudentBudgetApiError(
      400,
      'VALIDATION_ERROR',
      `${field} must be a valid YYYY-MM-DD calendar date.`
    );
  }
  return val.trim();
}

export function requireCadence(val: unknown): StudentFundingCadence {
  if (typeof val !== 'string' || !ALLOWED_CADENCES.has(val as StudentFundingCadence)) {
    throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'Invalid funding cadence.');
  }
  return val as StudentFundingCadence;
}

export function requireAllocationMode(val: unknown): StudentAllocationMode {
  if (typeof val !== 'string' || !ALLOWED_ALLOC_MODES.has(val as StudentAllocationMode)) {
    throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'allocationMode must be equal or custom.');
  }
  return val as StudentAllocationMode;
}

export function optionalPaymentMethod(val: unknown): StudentPaymentMethod | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val !== 'string' || !ALLOWED_PAYMENT_METHODS.has(val as StudentPaymentMethod)) {
    throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'Invalid paymentMethod.');
  }
  return val as StudentPaymentMethod;
}

export function requireCoverageMonths(cadence: StudentFundingCadence, val: unknown): number {
  const expectedMap: Record<Exclude<StudentFundingCadence, 'custom'>, number> = {
    monthly: 1,
    quarterly: 3,
    half_yearly: 6,
    yearly: 12,
  };
  if (
    typeof val !== 'number' ||
    !Number.isSafeInteger(val) ||
    val < 1 ||
    val > 24
  ) {
    throw new StudentBudgetApiError(
      400,
      'VALIDATION_ERROR',
      'coverageMonths must be an integer between 1 and 24.'
    );
  }
  if (cadence !== 'custom' && expectedMap[cadence] !== val) {
    throw new StudentBudgetApiError(
      400,
      'VALIDATION_ERROR',
      `coverageMonths must be ${expectedMap[cadence]} for ${cadence} cadence.`
    );
  }
  return val;
}

export function parseCustomAllocations(val: unknown): ReceiptMonthAllocation[] | undefined {
  if (val === undefined) return undefined;
  if (!Array.isArray(val)) {
    throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'allocations must be an array.');
  }
  return val.map((item, idx) => {
    const row = assertPlainObject(item);
    rejectUnknownFields(row, new Set(['monthKey', 'amountMinor']));
    return {
      monthKey: requireMonthKey(row.monthKey, `allocations[${idx}].monthKey`),
      amountMinor: requireNonNegativeMinor(row.amountMinor, `allocations[${idx}].amountMinor`),
    };
  });
}

export function parseOneTimeItems(val: unknown): OneTimeExpenseItem[] | undefined {
  if (val === undefined || val === null) return undefined;
  if (!Array.isArray(val)) {
    throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'oneTimeItems must be an array.');
  }
  return val.map((item, idx) => {
    const row = assertPlainObject(item);
    rejectUnknownFields(row, new Set(['categoryName', 'description', 'amountMinor']));
    return {
      categoryName: requireNonEmptyStr(row.categoryName, `oneTimeItems[${idx}].categoryName`, 80),
      description: requireNonEmptyStr(row.description, `oneTimeItems[${idx}].description`, 200),
      amountMinor: requirePositiveMinor(row.amountMinor, `oneTimeItems[${idx}].amountMinor`),
    };
  });
}

export function requireRecurringFrequency(val: unknown): RecurringExpenseFrequency {
  if (typeof val !== 'string' || !ALLOWED_RECURRING_FREQS.has(val as RecurringExpenseFrequency)) {
    throw new StudentBudgetApiError(
      400,
      'VALIDATION_ERROR',
      'frequency must be weekly, monthly, quarterly, or custom.'
    );
  }
  return val as RecurringExpenseFrequency;
}

export function requireBudgetMode(val: unknown): StudentBudgetMode {
  if (val !== 'full_balance' && val !== 'monthly_allocation') {
    throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'budgetMode must be full_balance or monthly_allocation.');
  }
  return val;
}

export function requireIntervalDays(val: unknown): number {
  if (typeof val !== 'number' || !Number.isSafeInteger(val) || val < 1 || val > 365) {
    throw new StudentBudgetApiError(400, 'VALIDATION_ERROR', 'intervalDays must be an integer between 1 and 365.');
  }
  return val;
}

export function extractIdempotencyKey(
  headerVal: string | string[] | undefined,
  bodyVal: unknown
): string {
  const raw =
    typeof headerVal === 'string' && headerVal.trim()
      ? headerVal.trim()
      : typeof bodyVal === 'string' && bodyVal.trim()
      ? bodyVal.trim()
      : '';
  if (!raw || raw.length > 128) {
    throw new StudentBudgetApiError(
      400,
      'VALIDATION_ERROR',
      'Idempotency-Key header or idempotencyKey body field is required.'
    );
  }
  return raw;
}
