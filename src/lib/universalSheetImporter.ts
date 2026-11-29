/**
 * FocusFlow & Finance — Universal Deterministic Sheet & CSV Importer Engine
 *
 * 100% Zero-AI, offline-capable tabular parser, auto-column mapper, normalizer,
 * duplicate detector, and template generator for:
 * - Tasks
 * - Calendar / Daily Time Blocks (supports exact dates AND weekday timetables)
 * - Transactions (Expenses + Income)
 * - Bills
 * - Subscriptions
 */

import type {
  Bill,
  BudgetEnvelope,
  ExpenseCategory,
  ExpenseTransaction,
  IncomeTransaction,
  SubscriptionPlan,
  Task,
  TimeBlock,
} from '../types/index.ts';
import type { SheetSyncedRow, SheetTabSchema } from '../types/sheetHub.ts';
import { toPaise } from './currency.ts';
import {
  DEFAULT_CATEGORIZATION_RULES,
  resolveCategoryByKeywordRules,
} from './csvExpenseImporter.ts';
import type { AttendanceSubjectRecord } from './studyPowerPackEngine.ts';

export type UniversalImportTarget =
  | 'tasks'
  | 'timeblocks'
  | 'transactions'
  | 'bills'
  | 'subscriptions'
  | 'envelopes'
  | 'fitness_logs'
  | 'study_attendance';

export interface TargetFieldSpec {
  key: string;
  label: string;
  required?: boolean;
  aliases: string[];
}

export interface TargetConfig {
  id: UniversalImportTarget;
  title: string;
  subtitle: string;
  itemNoun: string;
  templateFilename: string;
  templateHeaders: string[];
  templateSampleRows: string[][];
  fields: TargetFieldSpec[];
}

export interface TabularDataset {
  headers: string[];
  rows: string[][];
  sourceLabel: string;
}

export type ColumnMapping = Record<string, number | null>; // fieldKey -> header column index

export interface ParsedTaskRow {
  rowIndex: number;
  title: string;
  dueDate: string | null;
  priority: 'low' | 'medium' | 'high';
  important: boolean;
  category: string;
  status: 'todo' | 'in_progress' | 'completed';
  estimatedPomodoros: number;
  description: string;
  dedupeKey: string;
  isDuplicate: boolean;
}

export interface ParsedTimeBlockRow {
  rowIndex: number;
  title: string;
  date: string; // YYYY-MM-DD
  startMinute: number;
  endMinute: number;
  category: string;
  notes: string;
  dedupeKey: string;
  isDuplicate: boolean;
}

export interface ParsedTransactionRow {
  rowIndex: number;
  kind: 'income' | 'fixed' | 'variable';
  date: string;
  description: string;
  amountPaise: number;
  categoryId: string;
  categoryName: string;
  paymentMethod: 'upi_bank' | 'credit_card' | 'debit_card' | 'cash' | 'other';
  notes: string;
  dedupeKey: string;
  isDuplicate: boolean;
}

export interface ParsedBillRow {
  rowIndex: number;
  name: string;
  amountPaise: number;
  dueDate: string;
  categoryId: string;
  categoryName: string;
  notes: string;
  dedupeKey: string;
  isDuplicate: boolean;
}

export interface ParsedSubscriptionRow {
  rowIndex: number;
  name: string;
  amountPaise: number;
  billingCycle: 'monthly' | 'quarterly' | 'yearly';
  nextRenewalDate: string;
  categoryId: string;
  categoryName: string;
  autoRenew: boolean;
  status: 'active' | 'paused' | 'cancelled';
  reminderDays: number;
  websiteUrl: string;
  notes: string;
  dedupeKey: string;
  isDuplicate: boolean;
}

export interface ParsedEnvelopeRow {
  rowIndex: number;
  name: string;
  allocatedPaise: number;
  categoryId: string | null;
  categoryName: string;
  color: string;
  dedupeKey: string;
  isDuplicate: boolean;
}

export interface ParsedFitnessLogRow {
  rowIndex: number;
  date: string;
  weightKg: number | null;
  calories: number;
  proteinGrams: number;
  notes: string;
  dedupeKey: string;
  isDuplicate: boolean;
}

export interface ParsedStudyAttendanceRow {
  rowIndex: number;
  subjectName: string;
  credits: number;
  gradePoint: number;
  held: number;
  attended: number;
  dedupeKey: string;
  isDuplicate: boolean;
}

export type UniversalParsedRow =
  | ParsedTaskRow
  | ParsedTimeBlockRow
  | ParsedTransactionRow
  | ParsedBillRow
  | ParsedSubscriptionRow
  | ParsedEnvelopeRow
  | ParsedFitnessLogRow
  | ParsedStudyAttendanceRow;

export const UNIVERSAL_TARGET_CONFIGS: Record<UniversalImportTarget, TargetConfig> = {
  tasks: {
    id: 'tasks',
    title: 'Import Tasks from Sheet / CSV',
    subtitle: 'Bulk-add assignments, exam checklists, or project tasks with auto-mapping',
    itemNoun: 'task',
    templateFilename: 'focusflow-tasks-template.csv',
    templateHeaders: ['Title', 'Due Date', 'Priority', 'Important', 'Category', 'Pomodoros', 'Status', 'Notes'],
    templateSampleRows: [
      ['Finish DBMS B+ Tree Lab', '2026-12-02', 'high', 'yes', 'Learning', '3', 'todo', 'Submit before 5 PM'],
      ['Revise COA Pipelining Notes', '2026-12-04', 'medium', 'yes', 'Learning', '2', 'todo', 'Unit 3 PYQs'],
      ['Pay Hostel Mess Bill', '2026-12-05', 'low', 'no', 'Finance', '1', 'todo', 'UPI transfer'],
    ],
    fields: [
      { key: 'title', label: 'Task Title', required: true, aliases: ['title', 'task', 'task name', 'name', 'item', 'todo', 'assignment', 'subject'] },
      { key: 'dueDate', label: 'Due Date', aliases: ['due date', 'due', 'deadline', 'date', 'target date', 'finish by'] },
      { key: 'priority', label: 'Priority', aliases: ['priority', 'prio', 'urgency', 'level'] },
      { key: 'important', label: 'Important (Star)', aliases: ['important', 'imp', 'star', 'starred', 'pinned', 'key'] },
      { key: 'category', label: 'Category / Tag', aliases: ['category', 'tag', 'tags', 'project', 'list', 'group', 'module'] },
      { key: 'estimatedPomodoros', label: 'Est. Pomodoros', aliases: ['pomodoros', 'pomo', 'est pomodoros', 'sessions', 'hours', 'effort'] },
      { key: 'status', label: 'Status', aliases: ['status', 'state', 'done', 'completed'] },
      { key: 'description', label: 'Notes / Description', aliases: ['notes', 'description', 'desc', 'details', 'remarks', 'context'] },
    ],
  },
  timeblocks: {
    id: 'timeblocks',
    title: 'Import Schedule / Routine from Sheet / CSV',
    subtitle: 'Import college class timetables, exam schedules, or daily time blocks',
    itemNoun: 'time block',
    templateFilename: 'focusflow-schedule-template.csv',
    templateHeaders: ['Title', 'Date or Day', 'Start Time', 'End Time', 'Category', 'Notes'],
    templateSampleRows: [
      ['COA Lecture', 'Monday', '09:30', '10:30', 'Learning', 'Room 204'],
      ['DBMS Lab Session', 'Tuesday', '14:00', '16:00', 'Learning', 'SQL Lab'],
      ['Deep Focus Coding', '2026-12-01', '19:00', '20:30', 'Focus', 'Project sprint'],
    ],
    fields: [
      { key: 'title', label: 'Event / Block Title', required: true, aliases: ['title', 'subject', 'class', 'event', 'block', 'activity', 'session', 'name', 'course'] },
      { key: 'date', label: 'Date or Weekday', aliases: ['date', 'day', 'date or day', 'weekday', 'day of week', 'when'] },
      { key: 'startTime', label: 'Start Time', required: true, aliases: ['start time', 'start', 'from', 'begin', 'time', 'slot'] },
      { key: 'endTime', label: 'End Time', aliases: ['end time', 'end', 'to', 'finish', 'until'] },
      { key: 'category', label: 'Category', aliases: ['category', 'type', 'tag', 'group', 'color'] },
      { key: 'notes', label: 'Notes / Room', aliases: ['notes', 'room', 'location', 'venue', 'details', 'faculty', 'description'] },
    ],
  },
  transactions: {
    id: 'transactions',
    title: 'Import Transactions from Sheet / CSV',
    subtitle: 'Pull expenses & income from Google Sheets, UPI exports, or CSV statements',
    itemNoun: 'transaction',
    templateFilename: 'focusflow-transactions-template.csv',
    templateHeaders: ['Date', 'Description', 'Amount', 'Type', 'Category', 'Payment Method', 'Notes'],
    templateSampleRows: [
      ['2026-11-28', 'Swiggy Dinner', '240', 'variable', 'Food & Dining', 'upi_bank', 'Hostel'],
      ['2026-11-27', 'Metro Smart Card Recharge', '200', 'variable', 'Transport', 'upi_bank', ''],
      ['2026-11-25', 'Monthly Pocket Money', '5000', 'income', 'Allowance', 'upi_bank', 'From home'],
    ],
    fields: [
      { key: 'date', label: 'Date', required: true, aliases: ['date', 'txn date', 'transaction date', 'value date', 'day', 'timestamp'] },
      { key: 'description', label: 'Description / Merchant', required: true, aliases: ['description', 'desc', 'narration', 'particulars', 'merchant', 'source', 'title', 'item', 'name', 'remark'] },
      { key: 'amount', label: 'Amount', required: true, aliases: ['amount', 'debit', 'withdrawal', 'outflow', 'price', 'cost', 'rs', 'inr', 'value', 'total'] },
      { key: 'type', label: 'Type (Expense / Income)', aliases: ['type', 'kind', 'flow', 'dr/cr', 'credit/debit', 'txn type'] },
      { key: 'category', label: 'Category', aliases: ['category', 'cat', 'group', 'tag', 'head'] },
      { key: 'paymentMethod', label: 'Payment Method', aliases: ['payment method', 'method', 'mode', 'channel', 'account', 'via'] },
      { key: 'notes', label: 'Notes', aliases: ['notes', 'memo', 'ref', 'reference', 'comments'] },
    ],
  },
  bills: {
    id: 'bills',
    title: 'Import Bills from Sheet / CSV',
    subtitle: 'Bulk-register monthly rent, wifi, mess, electricity, and recurring bills',
    itemNoun: 'bill',
    templateFilename: 'focusflow-bills-template.csv',
    templateHeaders: ['Bill Name', 'Amount', 'Due Date or Day', 'Category', 'Notes'],
    templateSampleRows: [
      ['Hostel Room Rent', '4500', '5', 'Housing & Rent', 'Monthly rent'],
      ['JioFiber WiFi', '707', '2026-12-10', 'Bills & Utilities', 'Auto-reminder'],
      ['Electricity Share', '450', '15', 'Bills & Utilities', 'Split with roommate'],
    ],
    fields: [
      { key: 'name', label: 'Bill Name', required: true, aliases: ['bill name', 'name', 'bill', 'title', 'utility', 'provider', 'item'] },
      { key: 'amount', label: 'Amount', required: true, aliases: ['amount', 'fee', 'cost', 'due amount', 'rs', 'inr', 'price', 'value'] },
      { key: 'dueDate', label: 'Due Date (or Day 1-31)', aliases: ['due date', 'due date or day', 'due day', 'due', 'date', 'deadline', 'day'] },
      { key: 'category', label: 'Category', aliases: ['category', 'cat', 'type', 'group'] },
      { key: 'notes', label: 'Notes', aliases: ['notes', 'remarks', 'details', 'account'] },
    ],
  },
  subscriptions: {
    id: 'subscriptions',
    title: 'Import Subscriptions from Sheet / CSV',
    subtitle: 'Track OTT, cloud, music, and dev subscriptions with renewal alerts',
    itemNoun: 'subscription',
    templateFilename: 'focusflow-subscriptions-template.csv',
    templateHeaders: ['Service Name', 'Amount', 'Billing Cycle', 'Next Renewal Date', 'Category', 'Auto Renew', 'Status', 'URL', 'Notes'],
    templateSampleRows: [
      ['Spotify Student', '59', 'monthly', '2026-12-12', 'Subscriptions', 'yes', 'active', 'https://spotify.com', 'Student plan'],
      ['Google One 100GB', '130', 'monthly', '2026-12-18', 'Subscriptions', 'yes', 'active', 'https://one.google.com', 'Backup'],
      ['Amazon Prime Youth', '749', 'yearly', '2027-06-01', 'Subscriptions', 'no', 'active', 'https://amazon.in', 'Annual'],
    ],
    fields: [
      { key: 'name', label: 'Service Name', required: true, aliases: ['service name', 'name', 'service', 'subscription', 'app', 'tool', 'plan', 'title'] },
      { key: 'amount', label: 'Fee Amount', required: true, aliases: ['amount', 'fee', 'price', 'cost', 'rs', 'inr', 'charge', 'value'] },
      { key: 'billingCycle', label: 'Billing Cycle', aliases: ['billing cycle', 'cycle', 'frequency', 'period', 'interval', 'recurrence'] },
      { key: 'nextRenewalDate', label: 'Next Renewal Date', aliases: ['next renewal date', 'renewal date', 'renewal', 'due date', 'next bill', 'date'] },
      { key: 'category', label: 'Category', aliases: ['category', 'cat', 'type', 'group'] },
      { key: 'autoRenew', label: 'Auto Renew', aliases: ['auto renew', 'autorenew', 'auto pay', 'autopay'] },
      { key: 'status', label: 'Status', aliases: ['status', 'state'] },
      { key: 'websiteUrl', label: 'Website URL', aliases: ['url', 'website', 'website url', 'link'] },
      { key: 'notes', label: 'Notes', aliases: ['notes', 'remarks', 'details', 'email'] },
    ],
  },
  envelopes: {
    id: 'envelopes',
    title: 'Import Envelope Budgets from Sheet / CSV',
    subtitle: 'Set up monthly category budget caps in one shot',
    itemNoun: 'envelope',
    templateFilename: 'focusflow-envelopes-template.csv',
    templateHeaders: ['Envelope Name', 'Monthly Limit', 'Category', 'Color'],
    templateSampleRows: [
      ['Food & Mess', '3500', 'Food & Dining', '#10b981'],
      ['Transport & Metro', '1200', 'Transport', '#0ea5e9'],
      ['Books & Printouts', '800', 'Education', '#6366f1'],
    ],
    fields: [
      { key: 'name', label: 'Envelope Name', required: true, aliases: ['envelope name', 'envelope', 'name', 'budget', 'title'] },
      { key: 'limit', label: 'Monthly Limit', required: true, aliases: ['monthly limit', 'limit', 'allocated', 'amount', 'budget', 'cap'] },
      { key: 'category', label: 'Linked Category', aliases: ['category', 'cat', 'group'] },
      { key: 'color', label: 'Accent Color', aliases: ['color', 'hex'] },
    ],
  },
  fitness_logs: {
    id: 'fitness_logs',
    title: 'Import Fitness & Nutrition Log from Sheet / CSV',
    subtitle: 'Bulk-import body weight, daily calories, and protein intake logs',
    itemNoun: 'fitness log',
    templateFilename: 'focusflow-fitness-template.csv',
    templateHeaders: ['Date', 'Weight (kg)', 'Calories', 'Protein (g)', 'Notes'],
    templateSampleRows: [
      ['2026-11-28', '68.5', '2200', '110', 'Upper body bodyweight + 4 eggs'],
      ['2026-11-29', '68.3', '2150', '105', 'Core & Cardio 20m'],
    ],
    fields: [
      { key: 'date', label: 'Date', required: true, aliases: ['date', 'day', 'logged on'] },
      { key: 'weightKg', label: 'Weight (kg)', aliases: ['weight', 'weight (kg)', 'weight kg', 'bw', 'kg'] },
      { key: 'calories', label: 'Calories (kcal)', aliases: ['calories', 'kcal', 'cal', 'energy'] },
      { key: 'proteinGrams', label: 'Protein (g)', aliases: ['protein', 'protein (g)', 'protein g', 'prot'] },
      { key: 'notes', label: 'Workout / Notes', aliases: ['notes', 'workout', 'meal', 'remarks', 'details'] },
    ],
  },
  study_attendance: {
    id: 'study_attendance',
    title: 'Import Attendance & Semester Marks from Sheet / CSV',
    subtitle: 'Bulk-load subjects, credits, grades, classes held & attended',
    itemNoun: 'subject',
    templateFilename: 'focusflow-attendance-gpa-template.csv',
    templateHeaders: ['Subject', 'Credits', 'Grade/Marks', 'Held', 'Attended'],
    templateSampleRows: [
      ['Computer Organization & Architecture', '4', 'A+', '24', '20'],
      ['Database Management Systems', '4', 'O', '22', '19'],
      ['Discrete Mathematics', '3', 'A', '20', '15'],
    ],
    fields: [
      { key: 'subjectName', label: 'Subject Name', required: true, aliases: ['subject', 'subject name', 'course', 'paper', 'name', 'title'] },
      { key: 'credits', label: 'Credits', aliases: ['credits', 'credit', 'cr'] },
      { key: 'grade', label: 'Grade or Points (0-10)', aliases: ['grade', 'grade/marks', 'marks', 'points', 'gp', 'sgpa'] },
      { key: 'held', label: 'Classes Held', aliases: ['held', 'total', 'classes held', 'total classes'] },
      { key: 'attended', label: 'Classes Attended', aliases: ['attended', 'present', 'classes attended'] },
    ],
  },
};

// ============================================================================
// CSV / TSV / GOOGLE SHEET PARSERS
// ============================================================================

function detectDelimiter(firstLine: string): ',' | '\t' | ';' {
  const tabs = (firstLine.match(/\t/g) || []).length;
  const commas = (firstLine.match(/,/g) || []).length;
  const semis = (firstLine.match(/;/g) || []).length;
  if (tabs >= commas && tabs > 0) return '\t';
  if (semis > commas && semis > 0) return ';';
  return ',';
}

function parseDelimitedLine(line: string, delimiter: ',' | '\t' | ';'): string[] {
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
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseDelimitedTextToDataset(rawText: string, sourceLabel: string): TabularDataset {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return { headers: [], rows: [], sourceLabel };

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { headers: [], rows: [], sourceLabel };

  const delimiter = detectDelimiter(lines[0]);
  const headers = parseDelimitedLine(lines[0], delimiter).map((h, idx) => h || `Column ${idx + 1}`);
  const rows: string[][] = [];

  for (let i = 1; i < Math.min(lines.length, 501); i++) {
    const cols = parseDelimitedLine(lines[i], delimiter);
    if (cols.every((c) => !c.trim())) continue;
    rows.push(cols);
  }

  return { headers, rows, sourceLabel };
}

export function convertSheetHubTabToDataset(
  tab: SheetTabSchema,
  syncedRows: SheetSyncedRow[],
  connectionTitle: string
): TabularDataset {
  const cols = tab.columns || [];
  const headers = cols.map((c, idx) => c.headerName || c.displayName || `Column ${idx + 1}`);
  const rows = syncedRows.slice(0, 500).map((row) => {
    const bag = row.values || row.cells || {};
    return cols.map((c) => {
      const val = bag[c.fieldKey];
      if (val === null || val === undefined) return '';
      if (typeof val === 'boolean') return val ? 'true' : 'false';
      return String(val).trim();
    });
  });

  return {
    headers,
    rows: rows.filter((r) => r.some((cell) => cell.length > 0)),
    sourceLabel: `${connectionTitle} → ${tab.sheetTitle}`,
  };
}

export function extractGoogleSheetCsvUrl(inputUrl: string): string | null {
  const trimmed = inputUrl.trim();
  const idMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!idMatch) return null;
  const spreadsheetId = idMatch[1];
  const gidMatch = trimmed.match(/[?&#]gid=(\d+)/);
  const gid = gidMatch ? gidMatch[1] : '0';
  return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${gid}`;
}

export function autoMapColumns(headers: string[], target: UniversalImportTarget): ColumnMapping {
  const config = UNIVERSAL_TARGET_CONFIGS[target];
  const normHeaders = headers.map((h) => h.toLowerCase().replace(/[^a-z0-9\s/]+/g, ' ').replace(/\s+/g, ' ').trim());
  const usedIndices = new Set<number>();
  const mapping: ColumnMapping = {};

  for (const field of config.fields) {
    let matchedIdx: number | null = null;
    // Pass 1: exact alias match
    for (const alias of field.aliases) {
      const idx = normHeaders.findIndex((h, i) => !usedIndices.has(i) && h === alias);
      if (idx >= 0) {
        matchedIdx = idx;
        break;
      }
    }
    // Pass 2: substring alias match
    if (matchedIdx === null) {
      for (const alias of field.aliases) {
        const idx = normHeaders.findIndex(
          (h, i) => !usedIndices.has(i) && (h.includes(alias) || alias.includes(h)) && h.length >= 2
        );
        if (idx >= 0) {
          matchedIdx = idx;
          break;
        }
      }
    }
    mapping[field.key] = matchedIdx;
    if (matchedIdx !== null) usedIndices.add(matchedIdx);
  }

  return mapping;
}

// ============================================================================
// FIELD NORMALIZERS
// ============================================================================

const WEEKDAY_MAP: Record<string, number> = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
};

export function normalizeIsoDate(raw: string, fallbackToday: string): string | null {
  const s = (raw || '').trim();
  if (!s) return null;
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

  // Day-of-month number (1..31) -> resolve to current month
  if (/^\d{1,2}$/.test(s)) {
    const day = Number(s);
    if (day >= 1 && day <= 31) {
      const [y, m] = fallbackToday.split('-').map(Number);
      const maxDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const clamped = Math.min(day, maxDay);
      return `${y}-${String(m).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`;
    }
  }

  // Weekday name (Monday, Tue, etc.) -> resolve to current/upcoming weekday from fallbackToday
  const wk = WEEKDAY_MAP[s.toLowerCase()];
  if (wk !== undefined) {
    const base = new Date(`${fallbackToday}T12:00:00Z`);
    const curDay = base.getUTCDay();
    const diff = (wk - curDay + 7) % 7;
    base.setUTCDate(base.getUTCDate() + diff);
    return base.toISOString().slice(0, 10);
  }

  const parsed = Date.parse(s);
  if (Number.isFinite(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return null;
}

export function parseTimeToMinutes(raw: string): number | null {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return null;

  // Handle "09:30 - 10:30" by taking first part
  const firstPart = s.split(/[-–—to]+/)[0].trim();

  // 12-hour format: 9:30 am, 2pm, 2:15 pm
  const ampm = firstPart.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/);
  if (ampm) {
    let h = Number(ampm[1]);
    const m = Number(ampm[2] || '0');
    const period = ampm[3];
    if (period === 'pm' && h < 12) h += 12;
    if (period === 'am' && h === 12) h = 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) return h * 60 + m;
  }

  // 24-hour format: 09:30, 14:00, 9.30
  const hhmm = firstPart.match(/^(\d{1,2})[:.](\d{2})$/);
  if (hhmm) {
    const h = Number(hhmm[1]);
    const m = Number(hhmm[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) return h * 60 + m;
  }

  // Bare hour: "9" -> 09:00
  if (/^\d{1,2}$/.test(firstPart)) {
    const h = Number(firstPart);
    if (h >= 0 && h <= 23) return h * 60;
  }

  return null;
}

function parseTimeRangeFallbackEnd(rawStart: string): number | null {
  const parts = (rawStart || '').split(/[-–—]|(?:\bto\b)/i);
  if (parts.length >= 2) {
    return parseTimeToMinutes(parts[1]);
  }
  return null;
}

function parseBooleanish(raw: string, defaultVal = false): boolean {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return defaultVal;
  return ['yes', 'y', 'true', '1', '⭐', '★', 'important', 'imp', 'on', 'active'].includes(s);
}

function parseAmountValue(raw: string): { value: number; isCredit: boolean } {
  const trimmed = (raw || '').trim();
  const isCredit = /^\+|(\bcr\b)/i.test(trimmed);
  const cleaned = trimmed.replace(/[₹$€£,\s+]/g, '').replace(/^(dr|cr)/i, '');
  const n = Number(cleaned);
  return {
    value: Number.isFinite(n) ? Math.abs(n) : 0,
    isCredit: isCredit && Number.isFinite(n) && n > 0,
  };
}

function resolveCategoryMatch(
  rawCat: string,
  description: string,
  categories: ExpenseCategory[]
): { id: string; name: string } {
  const cleanCat = rawCat.trim();
  if (cleanCat) {
    const exact = categories.find(
      (c) => c.name.toLowerCase() === cleanCat.toLowerCase() ||
             c.name.toLowerCase().includes(cleanCat.toLowerCase()) ||
             cleanCat.toLowerCase().includes(c.name.toLowerCase())
    );
    if (exact) return { id: exact.id, name: exact.name };
  }
  return resolveCategoryByKeywordRules(`${cleanCat} ${description}`, categories, DEFAULT_CATEGORIZATION_RULES);
}

// ============================================================================
// PREVIEW BUILDERS PER MODULE
// ============================================================================

export function buildTasksPreview(
  dataset: TabularDataset,
  mapping: ColumnMapping,
  existingTasks: Task[],
  todayStr: string
): ParsedTaskRow[] {
  const existingKeys = new Set(
    existingTasks
      .filter((t) => !t.deletedAt)
      .map((t) => `${t.title.trim().toLowerCase()}|${t.dueDate || ''}`)
  );
  const seen = new Set<string>();
  const out: ParsedTaskRow[] = [];

  dataset.rows.forEach((cols, idx) => {
    const get = (k: string) => (mapping[k] !== null && mapping[k] !== undefined ? (cols[mapping[k]!] || '').trim() : '');
    const title = get('title');
    if (!title) return;

    const dueDate = normalizeIsoDate(get('dueDate'), todayStr);
    const rawPrio = get('priority').toLowerCase();
    const priority: 'low' | 'medium' | 'high' =
      rawPrio.startsWith('h') || rawPrio.includes('urg') || rawPrio === 'p1'
        ? 'high'
        : rawPrio.startsWith('l') || rawPrio === 'p3'
        ? 'low'
        : 'medium';
    const important = parseBooleanish(get('important'), false);
    const category = get('category') || 'General';
    const rawStatus = get('status').toLowerCase();
    const status: 'todo' | 'in_progress' | 'completed' =
      rawStatus.includes('done') || rawStatus.includes('comp') || rawStatus === 'yes'
        ? 'completed'
        : rawStatus.includes('prog') || rawStatus.includes('doing')
        ? 'in_progress'
        : 'todo';
    const rawPomo = Number(get('estimatedPomodoros').replace(/[^0-9.]/g, ''));
    const estimatedPomodoros = Number.isFinite(rawPomo) && rawPomo >= 1 ? Math.min(20, Math.round(rawPomo)) : 2;
    const description = get('description');

    const dedupeKey = `${title.toLowerCase()}|${dueDate || ''}`;
    const isDuplicate = existingKeys.has(dedupeKey) || seen.has(dedupeKey);
    seen.add(dedupeKey);

    out.push({
      rowIndex: idx + 1,
      title,
      dueDate,
      priority,
      important,
      category,
      status,
      estimatedPomodoros,
      description,
      dedupeKey,
      isDuplicate,
    });
  });

  return out;
}

export function buildTimeBlocksPreview(
  dataset: TabularDataset,
  mapping: ColumnMapping,
  existingBlocks: TimeBlock[],
  todayStr: string
): ParsedTimeBlockRow[] {
  const existingKeys = new Set(
    existingBlocks
      .filter((b) => !b.deletedAt)
      .map((b) => `${b.date}|${b.startMinute}|${b.title.trim().toLowerCase()}`)
  );
  const seen = new Set<string>();
  const out: ParsedTimeBlockRow[] = [];

  dataset.rows.forEach((cols, idx) => {
    const get = (k: string) => (mapping[k] !== null && mapping[k] !== undefined ? (cols[mapping[k]!] || '').trim() : '');
    const title = get('title');
    if (!title) return;

    const date = normalizeIsoDate(get('date'), todayStr) || todayStr;
    const rawStart = get('startTime');
    const startMinute = parseTimeToMinutes(rawStart) ?? 540; // default 09:00
    const parsedEnd = parseTimeToMinutes(get('endTime')) ?? parseTimeRangeFallbackEnd(rawStart);
    const endMinute = parsedEnd !== null && parsedEnd > startMinute ? parsedEnd : Math.min(1439, startMinute + 60);

    const rawCat = get('category') || 'Focus';
    const validCats = ['Focus', 'Work', 'Health', 'Personal', 'Learning', 'Finance'];
    const category = validCats.find((c) => c.toLowerCase() === rawCat.toLowerCase()) || 'Learning';
    const notes = get('notes');

    const dedupeKey = `${date}|${startMinute}|${title.toLowerCase()}`;
    const isDuplicate = existingKeys.has(dedupeKey) || seen.has(dedupeKey);
    seen.add(dedupeKey);

    out.push({
      rowIndex: idx + 1,
      title,
      date,
      startMinute,
      endMinute,
      category,
      notes,
      dedupeKey,
      isDuplicate,
    });
  });

  return out;
}

export function buildTransactionsPreview(
  dataset: TabularDataset,
  mapping: ColumnMapping,
  categories: ExpenseCategory[],
  existingExpenses: ExpenseTransaction[],
  existingIncomes: IncomeTransaction[],
  todayStr: string
): ParsedTransactionRow[] {
  const existingKeys = new Set<string>([
    ...existingExpenses
      .filter((e) => !e.deletedAt)
      .map((e) => `exp|${e.date}|${e.amountPaise}|${e.description.trim().toLowerCase().slice(0, 40)}`),
    ...existingIncomes
      .filter((i) => !i.deletedAt)
      .map((i) => `inc|${i.date}|${i.amountPaise}|${i.source.trim().toLowerCase().slice(0, 40)}`),
  ]);
  const seen = new Set<string>();
  const out: ParsedTransactionRow[] = [];

  dataset.rows.forEach((cols, idx) => {
    const get = (k: string) => (mapping[k] !== null && mapping[k] !== undefined ? (cols[mapping[k]!] || '').trim() : '');
    const description = get('description');
    const { value: amtNum, isCredit } = parseAmountValue(get('amount'));
    const amountPaise = toPaise(amtNum);
    if (!description || amountPaise <= 0) return;

    const date = normalizeIsoDate(get('date'), todayStr) || todayStr;
    const rawType = get('type').toLowerCase();
    const kind: 'income' | 'fixed' | 'variable' =
      rawType.includes('inc') || rawType.includes('cr') || rawType.includes('salary') || isCredit
        ? 'income'
        : rawType.includes('fix') || rawType.includes('bill') || rawType.includes('rent')
        ? 'fixed'
        : 'variable';

    const rawCat = get('category');
    const cat =
      kind === 'income'
        ? { id: 'income', name: rawCat || 'Income' }
        : resolveCategoryMatch(rawCat, description, categories);

    const rawMethod = (get('paymentMethod') || description).toLowerCase();
    const paymentMethod: ParsedTransactionRow['paymentMethod'] = rawMethod.includes('credit')
      ? 'credit_card'
      : rawMethod.includes('debit') || rawMethod.includes('atm')
      ? 'debit_card'
      : rawMethod.includes('cash')
      ? 'cash'
      : 'upi_bank';

    const notes = get('notes');
    const prefix = kind === 'income' ? 'inc' : 'exp';
    const dedupeKey = `${prefix}|${date}|${amountPaise}|${description.toLowerCase().slice(0, 40)}`;
    const isDuplicate = existingKeys.has(dedupeKey) || seen.has(dedupeKey);
    seen.add(dedupeKey);

    out.push({
      rowIndex: idx + 1,
      kind,
      date,
      description,
      amountPaise,
      categoryId: cat.id,
      categoryName: cat.name,
      paymentMethod,
      notes,
      dedupeKey,
      isDuplicate,
    });
  });

  return out;
}

export function buildBillsPreview(
  dataset: TabularDataset,
  mapping: ColumnMapping,
  categories: ExpenseCategory[],
  existingBills: Bill[],
  todayStr: string
): ParsedBillRow[] {
  const existingKeys = new Set(
    existingBills
      .filter((b) => !b.deletedAt)
      .map((b) => `${b.name.trim().toLowerCase()}|${b.dueDate}|${b.amountPaise}`)
  );
  const seen = new Set<string>();
  const out: ParsedBillRow[] = [];

  dataset.rows.forEach((cols, idx) => {
    const get = (k: string) => (mapping[k] !== null && mapping[k] !== undefined ? (cols[mapping[k]!] || '').trim() : '');
    const name = get('name');
    const { value: amtNum } = parseAmountValue(get('amount'));
    const amountPaise = toPaise(amtNum);
    if (!name || amountPaise <= 0) return;

    const dueDate = normalizeIsoDate(get('dueDate'), todayStr) || todayStr;
    const cat = resolveCategoryMatch(get('category'), name, categories);
    const notes = get('notes');

    const dedupeKey = `${name.toLowerCase()}|${dueDate}|${amountPaise}`;
    const isDuplicate = existingKeys.has(dedupeKey) || seen.has(dedupeKey);
    seen.add(dedupeKey);

    out.push({
      rowIndex: idx + 1,
      name,
      amountPaise,
      dueDate,
      categoryId: cat.id,
      categoryName: cat.name,
      notes,
      dedupeKey,
      isDuplicate,
    });
  });

  return out;
}

export function buildSubscriptionsPreview(
  dataset: TabularDataset,
  mapping: ColumnMapping,
  categories: ExpenseCategory[],
  existingSubs: SubscriptionPlan[],
  todayStr: string
): ParsedSubscriptionRow[] {
  const existingKeys = new Set(
    existingSubs
      .filter((s) => !s.deletedAt)
      .map((s) => `${s.name.trim().toLowerCase()}|${s.billingCycle}`)
  );
  const seen = new Set<string>();
  const out: ParsedSubscriptionRow[] = [];

  dataset.rows.forEach((cols, idx) => {
    const get = (k: string) => (mapping[k] !== null && mapping[k] !== undefined ? (cols[mapping[k]!] || '').trim() : '');
    const name = get('name');
    const { value: amtNum } = parseAmountValue(get('amount'));
    const amountPaise = toPaise(amtNum);
    if (!name || amountPaise <= 0) return;

    const rawCycle = get('billingCycle').toLowerCase();
    const billingCycle: 'monthly' | 'quarterly' | 'yearly' =
      rawCycle.includes('year') || rawCycle.includes('ann') || rawCycle === 'yr'
        ? 'yearly'
        : rawCycle.includes('quart') || rawCycle === '3m'
        ? 'quarterly'
        : 'monthly';

    const nextRenewalDate = normalizeIsoDate(get('nextRenewalDate'), todayStr) || todayStr;
    const cat = resolveCategoryMatch(get('category') || 'Subscriptions', name, categories);
    const autoRenew = parseBooleanish(get('autoRenew'), true);
    const rawStatus = get('status').toLowerCase();
    const status: 'active' | 'paused' | 'cancelled' = rawStatus.includes('pause')
      ? 'paused'
      : rawStatus.includes('cancel')
      ? 'cancelled'
      : 'active';
    const websiteUrl = get('websiteUrl');
    const notes = get('notes');

    const dedupeKey = `${name.toLowerCase()}|${billingCycle}`;
    const isDuplicate = existingKeys.has(dedupeKey) || seen.has(dedupeKey);
    seen.add(dedupeKey);

    out.push({
      rowIndex: idx + 1,
      name,
      amountPaise,
      billingCycle,
      nextRenewalDate,
      categoryId: cat.id,
      categoryName: cat.name,
      autoRenew,
      status,
      reminderDays: 3,
      websiteUrl,
      notes,
      dedupeKey,
      isDuplicate,
    });
  });

  return out;
}

const DEFAULT_ENV_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6'];

export function buildEnvelopesPreview(
  dataset: TabularDataset,
  mapping: ColumnMapping,
  categories: ExpenseCategory[],
  existingEnvelopes: BudgetEnvelope[]
): ParsedEnvelopeRow[] {
  const existingKeys = new Set(
    existingEnvelopes.filter((e) => !e.deletedAt).map((e) => e.name.trim().toLowerCase())
  );
  const seen = new Set<string>();
  const out: ParsedEnvelopeRow[] = [];

  dataset.rows.forEach((cols, idx) => {
    const get = (k: string) => (mapping[k] !== null && mapping[k] !== undefined ? (cols[mapping[k]!] || '').trim() : '');
    const name = get('name');
    const { value: amtNum } = parseAmountValue(get('limit'));
    const allocatedPaise = toPaise(amtNum);
    if (!name || allocatedPaise <= 0) return;

    const rawCat = get('category');
    const cat = rawCat ? resolveCategoryMatch(rawCat, name, categories) : null;
    const rawColor = get('color');
    const color = /^#[0-9a-f]{3,6}$/i.test(rawColor) ? rawColor : DEFAULT_ENV_COLORS[idx % DEFAULT_ENV_COLORS.length];

    const dedupeKey = name.toLowerCase();
    const isDuplicate = existingKeys.has(dedupeKey) || seen.has(dedupeKey);
    seen.add(dedupeKey);

    out.push({
      rowIndex: idx + 1,
      name,
      allocatedPaise,
      categoryId: cat?.id || null,
      categoryName: cat?.name || rawCat || 'General',
      color,
      dedupeKey,
      isDuplicate,
    });
  });

  return out;
}

export function buildFitnessLogsPreview(
  dataset: TabularDataset,
  mapping: ColumnMapping,
  todayStr: string
): ParsedFitnessLogRow[] {
  const seen = new Set<string>();
  const out: ParsedFitnessLogRow[] = [];

  dataset.rows.forEach((cols, idx) => {
    const get = (k: string) => (mapping[k] !== null && mapping[k] !== undefined ? (cols[mapping[k]!] || '').trim() : '');
    const date = normalizeIsoDate(get('date'), todayStr);
    if (!date) return;

    const rawW = Number(get('weightKg').replace(/[^0-9.]/g, ''));
    const weightKg = Number.isFinite(rawW) && rawW > 20 && rawW < 250 ? rawW : null;
    const rawCal = Number(get('calories').replace(/[^0-9.]/g, ''));
    const calories = Number.isFinite(rawCal) && rawCal > 0 ? Math.round(rawCal) : 0;
    const rawProt = Number(get('proteinGrams').replace(/[^0-9.]/g, ''));
    const proteinGrams = Number.isFinite(rawProt) && rawProt > 0 ? Math.round(rawProt) : 0;
    const notes = get('notes');

    if (weightKg === null && calories === 0 && proteinGrams === 0 && !notes) return;

    const dedupeKey = `${date}|${calories}|${proteinGrams}|${notes.toLowerCase().slice(0, 24)}`;
    const isDuplicate = seen.has(dedupeKey);
    seen.add(dedupeKey);

    out.push({
      rowIndex: idx + 1,
      date,
      weightKg,
      calories,
      proteinGrams,
      notes,
      dedupeKey,
      isDuplicate,
    });
  });

  return out;
}

function parseGradeToPoint10(raw: string): number {
  const s = (raw || '').trim().toUpperCase();
  if (!s) return 8;
  if (s === 'O' || s === 'S') return 10;
  if (s === 'E' || s === 'A+') return 9;
  if (s === 'A') return 8;
  if (s === 'B+') return 7;
  if (s === 'B') return 6;
  if (s === 'C') return 5;
  if (s === 'P' || s === 'D') return 4;
  if (s === 'F') return 0;
  const n = Number(s.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(n)) return 8;
  if (n <= 10) return Math.max(0, Math.min(10, Math.round(n * 10) / 10));
  if (n >= 90) return 10;
  if (n >= 80) return 9;
  if (n >= 70) return 8;
  if (n >= 60) return 7;
  if (n >= 50) return 6;
  if (n >= 40) return 5;
  return 0;
}

export function buildStudyAttendancePreview(
  dataset: TabularDataset,
  mapping: ColumnMapping,
  existingRecords: AttendanceSubjectRecord[]
): ParsedStudyAttendanceRow[] {
  const existingKeys = new Set(existingRecords.map((r) => r.subjectName.trim().toLowerCase()));
  const seen = new Set<string>();
  const out: ParsedStudyAttendanceRow[] = [];

  dataset.rows.forEach((cols, idx) => {
    const get = (k: string) => (mapping[k] !== null && mapping[k] !== undefined ? (cols[mapping[k]!] || '').trim() : '');
    const subjectName = get('subjectName');
    if (!subjectName) return;

    const rawCr = Number(get('credits').replace(/[^0-9.]/g, ''));
    const credits = Number.isFinite(rawCr) && rawCr > 0 ? Math.min(10, rawCr) : 4;
    const gradePoint = parseGradeToPoint10(get('grade'));
    const rawHeld = Math.max(0, Math.floor(Number(get('held').replace(/[^0-9]/g, '')) || 0));
    const rawAtt = Math.max(0, Math.floor(Number(get('attended').replace(/[^0-9]/g, '')) || 0));
    const held = Math.max(rawHeld, rawAtt);
    const attended = Math.min(held, rawAtt);

    const dedupeKey = subjectName.toLowerCase();
    const isDuplicate = existingKeys.has(dedupeKey) || seen.has(dedupeKey);
    seen.add(dedupeKey);

    out.push({
      rowIndex: idx + 1,
      subjectName,
      credits,
      gradePoint,
      held,
      attended,
      dedupeKey,
      isDuplicate,
    });
  });

  return out;
}

export function buildTemplateCsvContent(target: UniversalImportTarget): string {
  const cfg = UNIVERSAL_TARGET_CONFIGS[target];
  const escapeCell = (v: string) => (v.includes(',') || v.includes('"') ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [
    cfg.templateHeaders.map(escapeCell).join(','),
    ...cfg.templateSampleRows.map((row) => row.map(escapeCell).join(',')),
  ];
  return '\uFEFF' + lines.join('\r\n');
}

export function formatMinutesLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
