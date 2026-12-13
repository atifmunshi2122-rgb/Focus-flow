import { getTodayDateString } from './dateTime.ts';

function shiftIsoDate(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export type ParsedQuickCommand =
  | {
      kind: 'expense';
      amountRupees: number;
      amountPaise: number;
      description: string;
      categoryHint?: string;
      date: string;
      paymentMethod: 'upi_bank' | 'credit_card' | 'debit_card' | 'cash';
      source: 'shorthand' | 'upi_sms';
      raw: string;
    }
  | {
      kind: 'income';
      amountRupees: number;
      amountPaise: number;
      sourceName: string;
      date: string;
      source: 'shorthand' | 'upi_sms';
      raw: string;
    }
  | {
      kind: 'task';
      title: string;
      priority: 'low' | 'medium' | 'high';
      dueDate: string;
      timeLabel?: string;
      raw: string;
    };

const KNOWN_CATEGORY_HINTS: Record<string, string> = {
  food: 'Food & Dining',
  dining: 'Food & Dining',
  lunch: 'Food & Dining',
  dinner: 'Food & Dining',
  breakfast: 'Food & Dining',
  coffee: 'Food & Dining',
  snacks: 'Food & Dining',
  groceries: 'Groceries',
  grocery: 'Groceries',
  travel: 'Transport',
  transport: 'Transport',
  cab: 'Transport',
  auto: 'Transport',
  metro: 'Transport',
  fuel: 'Transport',
  bills: 'Bills & Utilities',
  bill: 'Bills & Utilities',
  rent: 'Housing & Rent',
  shopping: 'Shopping',
  health: 'Health',
  meds: 'Health',
  sub: 'Subscriptions',
  subs: 'Subscriptions',
  study: 'Education',
  books: 'Education',
};

function parseAmountToken(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100) / 100;
}

function normalizeSmsDate(rawDate: string | undefined, timeZone?: string): string {
  const today = getTodayDateString(timeZone);
  if (!rawDate) return today;
  const trimmed = rawDate.trim();
  // DD-MM-YYYY or DD/MM/YYYY or DD-MM-YY
  const dmy = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    const iso = `${year}-${month}-${day}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  }
  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  // DD Mon YY/YYYY (e.g. 06 Dec 26 or 06-Dec-2026)
  const monMap: Record<string, string> = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  };
  const dMonY = trimmed.match(/^(\d{1,2})[-\s]([a-zA-Z]{3})[-\s](\d{2,4})$/);
  if (dMonY) {
    const day = dMonY[1].padStart(2, '0');
    const mon = monMap[dMonY[2].toLowerCase()];
    const year = dMonY[3].length === 2 ? `20${dMonY[3]}` : dMonY[3];
    if (mon) return `${year}-${mon}-${day}`;
  }
  return today;
}

/**
 * Deterministic regex parser for Indian Bank / UPI (GPay, PhonePe, Paytm, HDFC, SBI, ICICI, Axis) SMS alerts.
 */
export function parseUpiSmsText(input: string, timeZone?: string): ParsedQuickCommand | null {
  const text = input.replace(/\s+/g, ' ').trim();
  if (text.length < 12) return null;

  const looksLikeFinancialSms =
    /\b(debited|credited|paid|sent|received|spent|withdrawn|upi|vpa|a\/c|acct|account|gpay|phonepe|paytm|txn|ref\s*no)\b/i.test(
      text
    ) && /(?:rs\.?|inr|₹)\s*[\d,]+(?:\.\d{1,2})?/i.test(text);

  if (!looksLikeFinancialSms) return null;

  const amtMatch = text.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
  if (!amtMatch) return null;
  const amountRupees = parseAmountToken(amtMatch[1]);
  if (!amountRupees) return null;

  const isCredit =
    /\b(credited|received|deposited|refund(?:ed)?)\b/i.test(text) &&
    !/\b(debited|paid|sent|spent|withdrawn)\b/i.test(text);

  const dateMatch = text.match(
    /\b(?:on|dt|dated)\s+(\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}[-\s][a-zA-Z]{3}[-\s]\d{2,4})\b/i
  );
  const date = normalizeSmsDate(dateMatch?.[1], timeZone);

  // Extract merchant / counterparty
  let merchant = '';
  const toMatch = text.match(
    /\b(?:to|at|towards|for|merchant|vpa)\s+([A-Za-z0-9@._&\-\s]{2,40}?)(?=\s+(?:via|on|ref|upi|from|avl|bal|using|id|txn|$)|[.;,]|$)/i
  );
  const fromMatch = text.match(
    /\bfrom\s+([A-Za-z0-9@._&\-\s]{2,40}?)(?=\s+(?:via|on|ref|upi|to|avl|bal|id|txn|$)|[.;,]|$)/i
  );
  if (isCredit) {
    merchant = (fromMatch?.[1] || toMatch?.[1] || 'UPI Credit').trim();
  } else {
    merchant = (toMatch?.[1] || 'UPI Payment').trim();
  }
  merchant = merchant.replace(/^vpa\s+/i, '').replace(/^(a\/c|acct)\s+\S+/i, '').trim() || (isCredit ? 'UPI Credit' : 'UPI Payment');

  const paymentMethod: 'upi_bank' | 'credit_card' | 'debit_card' | 'cash' =
    /\bcredit\s*card\b/i.test(text)
      ? 'credit_card'
      : /\bdebit\s*card\b/i.test(text)
        ? 'debit_card'
        : 'upi_bank';

  if (isCredit) {
    return {
      kind: 'income',
      amountRupees,
      amountPaise: Math.round(amountRupees * 100),
      sourceName: merchant.slice(0, 80),
      date,
      source: 'upi_sms',
      raw: input,
    };
  }

  return {
    kind: 'expense',
    amountRupees,
    amountPaise: Math.round(amountRupees * 100),
    description: merchant.slice(0, 100),
    date,
    paymentMethod,
    source: 'upi_sms',
    raw: input,
  };
}

/**
 * Deterministic shorthand parser for Cmd+K and Quick Capture:
 * - `-180 food biryani` -> Expense
 * - `+5000 allowance` -> Income
 * - `t: DBMS lab tomorrow 10am !high` -> Task
 * - Pasted bank/UPI SMS -> Expense or Income
 */
export function parseQuickCommand(input: string, timeZone?: string): ParsedQuickCommand | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // 1. Shorthand expense: -180 food biryani (or -₹180 biryani)
  const expMatch = trimmed.match(/^-\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)\s+(.+)$/i);
  if (expMatch) {
    const amountRupees = parseAmountToken(expMatch[1]);
    const rest = expMatch[2].trim();
    if (amountRupees && rest) {
      const words = rest.split(/\s+/);
      const firstWord = words[0].toLowerCase();
      const categoryHint = KNOWN_CATEGORY_HINTS[firstWord];
      const description =
        categoryHint && words.length > 1 ? words.slice(1).join(' ') : rest;
      return {
        kind: 'expense',
        amountRupees,
        amountPaise: Math.round(amountRupees * 100),
        description: description.slice(0, 100),
        categoryHint,
        date: getTodayDateString(timeZone),
        paymentMethod: 'upi_bank',
        source: 'shorthand',
        raw: input,
      };
    }
  }

  // 2. Shorthand income: +5000 allowance (or +₹5000 freelance)
  const incMatch = trimmed.match(/^\+\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)\s+(.+)$/i);
  if (incMatch) {
    const amountRupees = parseAmountToken(incMatch[1]);
    const sourceName = incMatch[2].trim();
    if (amountRupees && sourceName) {
      return {
        kind: 'income',
        amountRupees,
        amountPaise: Math.round(amountRupees * 100),
        sourceName: sourceName.slice(0, 80),
        date: getTodayDateString(timeZone),
        source: 'shorthand',
        raw: input,
      };
    }
  }

  // 3. Shorthand task: t: DBMS lab tomorrow 10am !high
  const taskMatch = trimmed.match(/^t:\s*(.+)$/i);
  if (taskMatch) {
    let body = taskMatch[1].trim();
    if (!body) return null;

    let priority: 'low' | 'medium' | 'high' = 'medium';
    const prioMatch = body.match(/!(high|medium|med|low)\b/i);
    if (prioMatch) {
      const p = prioMatch[1].toLowerCase();
      priority = p === 'med' ? 'medium' : (p as 'low' | 'medium' | 'high');
      body = body.replace(prioMatch[0], ' ');
    }

    const today = getTodayDateString(timeZone);
    let dueDate = today;
    if (/\btomorrow\b/i.test(body)) {
      dueDate = shiftIsoDate(today, 1);
      body = body.replace(/\btomorrow\b/gi, ' ');
    } else if (/\btoday\b/i.test(body)) {
      dueDate = today;
      body = body.replace(/\btoday\b/gi, ' ');
    } else {
      const isoMatch = body.match(/\b(\d{4}-\d{2}-\d{2})\b/);
      if (isoMatch) {
        dueDate = isoMatch[1];
        body = body.replace(isoMatch[0], ' ');
      }
    }

    let timeLabel: string | undefined;
    const timeMatch = body.match(/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm)|(?:[01]?\d|2[0-3]):[0-5]\d)\b/i);
    if (timeMatch) {
      timeLabel = timeMatch[1].trim();
      body = body.replace(timeMatch[0], ' ');
    }

    const cleanTitle = body.replace(/\s+/g, ' ').trim();
    if (!cleanTitle) return null;

    return {
      kind: 'task',
      title: timeLabel ? `${cleanTitle} (${timeLabel})` : cleanTitle,
      priority,
      dueDate,
      timeLabel,
      raw: input,
    };
  }

  // 4. Fallback: Bank / UPI SMS paste
  return parseUpiSmsText(trimmed, timeZone);
}
