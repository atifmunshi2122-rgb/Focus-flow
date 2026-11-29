import type { ExpenseCategory, ExpenseTransaction } from '../types/index.ts';
import { toPaise } from './currency.ts';

export interface CategorizationRule {
  keyword: string;
  categoryName: string;
}

export const DEFAULT_CATEGORIZATION_RULES: CategorizationRule[] = [
  { keyword: 'swiggy', categoryName: 'Food & Dining' },
  { keyword: 'zomato', categoryName: 'Food & Dining' },
  { keyword: 'blinkit', categoryName: 'Groceries' },
  { keyword: 'zepto', categoryName: 'Groceries' },
  { keyword: 'instamart', categoryName: 'Groceries' },
  { keyword: 'bigbasket', categoryName: 'Groceries' },
  { keyword: 'uber', categoryName: 'Transport' },
  { keyword: 'ola', categoryName: 'Transport' },
  { keyword: 'rapido', categoryName: 'Transport' },
  { keyword: 'irctc', categoryName: 'Transport' },
  { keyword: 'metro', categoryName: 'Transport' },
  { keyword: 'petrol', categoryName: 'Transport' },
  { keyword: 'jio', categoryName: 'Bills & Utilities' },
  { keyword: 'airtel', categoryName: 'Bills & Utilities' },
  { keyword: 'electricity', categoryName: 'Bills & Utilities' },
  { keyword: 'broadband', categoryName: 'Bills & Utilities' },
  { keyword: 'recharge', categoryName: 'Bills & Utilities' },
  { keyword: 'netflix', categoryName: 'Subscriptions' },
  { keyword: 'spotify', categoryName: 'Subscriptions' },
  { keyword: 'amazon', categoryName: 'Shopping' },
  { keyword: 'flipkart', categoryName: 'Shopping' },
  { keyword: 'myntra', categoryName: 'Shopping' },
  { keyword: 'pharmacy', categoryName: 'Health' },
  { keyword: 'apollo', categoryName: 'Health' },
  { keyword: 'rent', categoryName: 'Housing & Rent' },
];

export interface ParsedCsvExpenseRow {
  rowIndex: number;
  date: string;
  description: string;
  amountPaise: number;
  paymentMethod: 'upi_bank' | 'credit_card' | 'debit_card' | 'cash';
  suggestedCategoryId: string;
  suggestedCategoryName: string;
  dedupeKey: string;
  isDuplicate: boolean;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function normalizeDateToIso(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmy) {
    const d = dmy[1].padStart(2, '0');
    const m = dmy[2].padStart(2, '0');
    const y = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }
  const parsed = Date.parse(s);
  if (Number.isFinite(parsed)) {
    const d = new Date(parsed);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  return null;
}

function parseAmountNumber(raw: string): number {
  const trimmed = raw.trim();
  if (/^cr\b|\bcr$/i.test(trimmed) || trimmed.startsWith('+')) {
    return 0;
  }
  const cleaned = trimmed.replace(/[₹$€£,\s]/g, '').replace(/^(dr|cr)/i, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.abs(n) : 0;
}

export function buildExpenseDedupeKey(date: string, amountPaise: number, description: string): string {
  const normDesc = description.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 48);
  return `${date}|${amountPaise}|${normDesc}`;
}

export function resolveCategoryByKeywordRules(
  description: string,
  categories: ExpenseCategory[],
  rules: CategorizationRule[] = DEFAULT_CATEGORIZATION_RULES
): { id: string; name: string } {
  const lower = description.toLowerCase();
  for (const rule of rules) {
    if (!rule.keyword.trim()) continue;
    if (lower.includes(rule.keyword.toLowerCase().trim())) {
      const matched = categories.find(
        (c) => c.name.toLowerCase().includes(rule.categoryName.toLowerCase()) ||
               rule.categoryName.toLowerCase().includes(c.name.toLowerCase())
      );
      if (matched) return { id: matched.id, name: matched.name };
    }
  }
  const fallback =
    categories.find((c) => /general|other|misc|variable/i.test(c.name)) ||
    categories[0] || { id: 'cat_1', name: 'General' };
  return { id: fallback.id, name: fallback.name };
}

export function parseBankStatementCsv(
  csvText: string,
  categories: ExpenseCategory[],
  existingExpenses: ExpenseTransaction[],
  rules: CategorizationRule[] = DEFAULT_CATEGORIZATION_RULES
): ParsedCsvExpenseRow[] {
  const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];

  const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const dateIdx = header.findIndex((h) => h.includes('date') || h.includes('txn'));
  const descIdx = header.findIndex(
    (h) => h.includes('desc') || h.includes('narration') || h.includes('particular') || h.includes('merchant') || h.includes('remark')
  );
  const debitIdx = header.findIndex(
    (h) => h.includes('debit') || h.includes('withdrawal') || h.includes('outflow') || h.includes('amount')
  );
  const methodIdx = header.findIndex((h) => h.includes('method') || h.includes('mode') || h.includes('channel'));

  const resolvedDateIdx = dateIdx >= 0 ? dateIdx : 0;
  const resolvedDescIdx = descIdx >= 0 ? descIdx : 1;
  const resolvedAmtIdx = debitIdx >= 0 ? debitIdx : 2;

  const existingKeys = new Set(
    existingExpenses
      .filter((e) => !e.deletedAt)
      .map((e) => buildExpenseDedupeKey(e.date, e.amountPaise, e.description))
  );
  const seenInFile = new Set<string>();

  const rows: ParsedCsvExpenseRow[] = [];
  for (let i = 1; i < Math.min(lines.length, 301); i++) {
    const cols = parseCsvLine(lines[i]);
    const date = normalizeDateToIso(cols[resolvedDateIdx] || '');
    const description = (cols[resolvedDescIdx] || '').trim();
    const rawAmt = parseAmountNumber(cols[resolvedAmtIdx] || '');
    const amountPaise = toPaise(rawAmt);
    if (!date || !description || amountPaise <= 0) continue;

    const rawMethod = (methodIdx >= 0 ? cols[methodIdx] : description).toLowerCase();
    const paymentMethod: ParsedCsvExpenseRow['paymentMethod'] = rawMethod.includes('credit')
      ? 'credit_card'
      : rawMethod.includes('debit') || rawMethod.includes('atm')
      ? 'debit_card'
      : rawMethod.includes('cash')
      ? 'cash'
      : 'upi_bank';

    const cat = resolveCategoryByKeywordRules(description, categories, rules);
    const dedupeKey = buildExpenseDedupeKey(date, amountPaise, description);
    const isDuplicate = existingKeys.has(dedupeKey) || seenInFile.has(dedupeKey);
    seenInFile.add(dedupeKey);

    rows.push({
      rowIndex: i,
      date,
      description,
      amountPaise,
      paymentMethod,
      suggestedCategoryId: cat.id,
      suggestedCategoryName: cat.name,
      dedupeKey,
      isDuplicate,
    });
  }

  return rows;
}
