import type { CurrencyCode } from '../types/index.ts';

export const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
};

export const MAX_SAFE_PAISE = 1_000_000_000_000; // ₹10,000,000,000.00 (100 Crore / 10 Billion)
export const MIN_TRANSACTION_PAISE = 1; // ₹0.01

/**
 * Validate that an amount is a valid positive integer paise value within system boundaries.
 */
export function isValidPaise(amountPaise: unknown): amountPaise is number {
  if (typeof amountPaise !== 'number') return false;
  if (!Number.isFinite(amountPaise) || !Number.isInteger(amountPaise)) return false;
  return amountPaise >= 0 && amountPaise <= MAX_SAFE_PAISE;
}

/**
 * Formats minor units (paise/cents) into localized currency string.
 * e.g., 2500000 paise in INR -> "₹25,000.00"
 */
export function formatCurrency(
  amountPaise: number,
  currency: CurrencyCode = 'INR',
  options?: { hideDecimals?: boolean; compact?: boolean }
): string {
  const symbol = CURRENCY_SYMBOLS[currency] || '₹';
  const safePaise = typeof amountPaise === 'number' && Number.isFinite(amountPaise) ? amountPaise : 0;
  const isNegative = safePaise < 0;
  const absPaise = Math.abs(safePaise);
  const units = absPaise / 100;

  if (options?.compact && units >= 1000) {
    let compactFormatted: string;
    if (currency === 'INR') {
      if (units >= 10_000_000) {
        // 1 Crore = 10,000,000
        compactFormatted = `${(units / 10_000_000).toFixed(2)}Cr`;
      } else if (units >= 100_000) {
        // 1 Lakh = 100,000
        compactFormatted = `${(units / 100_000).toFixed(1)}L`;
      } else {
        compactFormatted = `${(units / 1000).toFixed(1)}K`;
      }
    } else {
      if (units >= 1_000_000_000) {
        compactFormatted = `${(units / 1_000_000_000).toFixed(2)}B`;
      } else if (units >= 1_000_000) {
        compactFormatted = `${(units / 1_000_000).toFixed(2)}M`;
      } else {
        compactFormatted = `${(units / 1000).toFixed(1)}K`;
      }
    }
    return `${isNegative ? '-' : ''}${symbol}${compactFormatted}`;
  }

  const formatted = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    minimumFractionDigits: options?.hideDecimals ? 0 : 2,
    maximumFractionDigits: options?.hideDecimals ? 0 : 2,
  }).format(units);

  return `${isNegative ? '-' : ''}${symbol}${formatted}`;
}

/**
 * Converts user input (e.g. "1250.50" or 1250.5) to integer minor units (125050 paise)
 * using unified half-up rounding at the 3rd decimal place for both numbers and strings.
 */
export function toPaise(amount: number | string): number {
  if (amount === null || amount === undefined) return 0;

  if (typeof amount === 'number') {
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    if (amount >= MAX_SAFE_PAISE / 100) return MAX_SAFE_PAISE;
    return parseStringToPaise(amount.toFixed(6));
  }

  return parseStringToPaise(String(amount));
}

function parseStringToPaise(str: string): number {
  const trimmed = str.trim();
  if (trimmed.startsWith('-')) return 0;
  const cleaned = trimmed.replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;

  const parts = cleaned.split('.');
  const wholePart = parts[0] ? parseInt(parts[0], 10) : 0;
  if (!Number.isFinite(wholePart) || wholePart < 0) return 0;

  const rawDecimal = parts[1] || '';
  const twoDigits = rawDecimal.slice(0, 2).padEnd(2, '0');
  const thirdDigit = rawDecimal.length > 2 ? parseInt(rawDecimal[2], 10) : 0;
  const roundUp = Number.isFinite(thirdDigit) && thirdDigit >= 5 ? 1 : 0;
  const fraction = parseInt(twoDigits, 10) + roundUp;

  const totalPaise = wholePart * 100 + fraction;
  if (!Number.isFinite(totalPaise) || totalPaise < 0) return 0;

  return Math.min(totalPaise, MAX_SAFE_PAISE);
}

/**
 * Converts integer paise to standard decimal units for input form binding (e.g., 125000 -> 1250).
 */
export function fromPaise(paise: number): number {
  if (typeof paise !== 'number' || !Number.isFinite(paise)) return 0;
  return paise / 100;
}

/**
 * Formats integer paise/cents for decimal text/number inputs without rounding away fractional cents.
 */
export function formatPaiseForInput(paise?: number | null): string {
  if (typeof paise !== 'number' || !Number.isFinite(paise) || paise <= 0) return '';
  const roundedPaise = Math.round(paise);
  return roundedPaise % 100 === 0
    ? String(roundedPaise / 100)
    : (roundedPaise / 100).toFixed(2);
}

export const toMajorCurrency = fromPaise;
