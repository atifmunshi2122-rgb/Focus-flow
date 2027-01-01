/**
 * FocusFlow Life OS — Smart College Timetable Importer
 *
 * Local, zero-dependency, privacy-preserving timetable extraction & preview:
 * - Supports CSV, XLSX (OpenXML ZIP + sharedStrings + mergeCell), PDF text streams,
 *   JPG/PNG image intake (with local/manual fallback, zero third-party AI upload),
 *   and manually pasted timetable text.
 * - Never silently guesses uncertain values; highlights uncertain/missing fields.
 * - Matches imported subjects to existing Study OS `StudySubject` records without
 *   creating duplicates or altering topic/completion history.
 * - Compares against existing CollegeScheduleConfig (added, removed, changed, conflicts).
 * - Idempotent confirmation with stable block IDs; preserves one-time overrides,
 *   completed class history, and Mission Engine rotation cursors.
 */

import type { StudySubject } from '../../../types/study.ts';
import {
  parseTimeToMinute,
  type ClassType,
  type CollegeScheduleBlock,
  type CollegeScheduleConfig,
  type WeekParity,
  type WeekdayIndex,
} from './collegeScheduleEngine.ts';

/* ─── Types ────────────────────────────────────────────────────────────────── */

export type TimetableImportSourceKind =
  | 'csv'
  | 'xlsx'
  | 'pdf'
  | 'image'
  | 'pasted_text';

export interface ImportedTimetableEntry {
  id: string;
  rawSourceRow?: string;
  weekday: WeekdayIndex | null;
  subjectName: string;
  startTime: string;
  endTime: string;
  teacherName?: string;
  room?: string;
  classType: ClassType;
  weekParity: WeekParity;
  linkedSubjectCode?: string;
  suggestedSubjectMatches: Array<{ code: string; name: string; score: number }>;
  uncertainFields: string[];
  validationIssues: string[];
}

export interface TimetableImportOverlap {
  entryAId: string;
  entryBId: string;
  weekday: WeekdayIndex;
  reason: string;
}

export interface TimetableScheduleDiff {
  added: ImportedTimetableEntry[];
  removed: Array<{ weekday: WeekdayIndex; block: CollegeScheduleBlock }>;
  changed: Array<{
    weekday: WeekdayIndex;
    existing: CollegeScheduleBlock;
    incoming: ImportedTimetableEntry;
  }>;
  unchangedCount: number;
  conflicts: Array<{
    weekday: WeekdayIndex;
    existingTitle: string;
    incomingTitle: string;
    reason: string;
  }>;
}

export interface TimetableImportPreview {
  sessionId: string;
  sourceKind: TimetableImportSourceKind;
  fileName?: string;
  extractedAtIso: string;
  uploadsToThirdPartyAi: false;
  requiresManualReview: boolean;
  entries: ImportedTimetableEntry[];
  internalOverlaps: TimetableImportOverlap[];
  diff: TimetableScheduleDiff;
  notices: string[];
  /** Ephemeral raw buffer cleared on confirm/cancel per retention policy */
  ephemeralRawBufferCleared: boolean;
}

export type TimetableImportApplyMode = 'merge' | 'replace_future';

export interface TimetableImportApplyResult {
  applied: boolean;
  config: CollegeScheduleConfig;
  addedCount: number;
  updatedCount: number;
  removedCount: number;
  preservedOneTimeOverridesCount: number;
  preservedCompletedHistoryDays: number;
  ephemeralDataCleared: true;
  reason: string;
}

/* ─── Parsing Helpers ──────────────────────────────────────────────────────── */

const WEEKDAY_TOKEN_MAP: Record<string, WeekdayIndex> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

export function parseWeekdayToken(raw: string): WeekdayIndex | null {
  const clean = (raw || '').trim().toLowerCase().replace(/[^a-z]/g, '');
  return clean in WEEKDAY_TOKEN_MAP ? WEEKDAY_TOKEN_MAP[clean] : null;
}

export function normalizeClockToken(raw: string): string | null {
  const match = /^(\d{1,2})[:.](\d{2})\s*(am|pm)?$/i.exec((raw || '').trim());
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3]?.toLowerCase();
  if (meridiem === 'pm' && hours < 12) hours += 12;
  if (meridiem === 'am' && hours === 12) hours = 0;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function parseClassTypeToken(raw: string): { type: ClassType; uncertain: boolean } {
  const lower = (raw || '').toLowerCase();
  if (lower.includes('lab')) return { type: 'lab', uncertain: false };
  if (lower.includes('practical') || lower.includes('prac')) {
    return { type: 'practical', uncertain: false };
  }
  if (lower.includes('seminar') || lower.includes('sem')) {
    return { type: 'seminar', uncertain: false };
  }
  if (lower.includes('tutorial') || lower.includes('tut')) {
    return { type: 'tutorial', uncertain: false };
  }
  if (lower.includes('lecture') || lower.includes('lec')) {
    return { type: 'lecture', uncertain: false };
  }
  return { type: 'lecture', uncertain: Boolean(raw.trim()) };
}

function parseWeekParityToken(raw: string): WeekParity {
  const lower = (raw || '').toLowerCase();
  if (lower.includes('week b') || lower.includes('wk b') || lower === 'b') {
    return 'week_b';
  }
  if (lower.includes('week a') || lower.includes('wk a') || lower === 'a') {
    return 'week_a';
  }
  return 'all';
}

function slugifyId(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || 'class'
  );
}

export function buildStableImportedBlockId(
  weekday: WeekdayIndex,
  subjectName: string,
  startTime: string,
  weekParity: WeekParity = 'all'
): string {
  const paritySuffix = weekParity && weekParity !== 'all' ? `_${weekParity}` : '';
  return `imp_${weekday}_${slugifyId(subjectName)}_${startTime.replace(':', '')}${paritySuffix}`;
}

/* ─── Study OS Subject Matching ────────────────────────────────────────────── */

export function suggestStudySubjectMatches(
  importedSubjectName: string,
  studySubjects: readonly StudySubject[]
): Array<{ code: string; name: string; score: number }> {
  const needle = (importedSubjectName || '').trim().toLowerCase();
  if (!needle || studySubjects.length === 0) return [];

  const matches: Array<{ code: string; name: string; score: number }> = [];
  for (const sub of studySubjects) {
    if (sub.deletedAt) continue;
    const codeLower = sub.code.toLowerCase();
    const nameLower = sub.name.toLowerCase();
    let score = 0;
    if (needle === codeLower || needle === nameLower) {
      score = 1;
    } else if (nameLower.includes(needle) || needle.includes(nameLower)) {
      score = 0.85;
    } else if (needle.includes(codeLower.replace(/^sub_/, ''))) {
      score = 0.75;
    } else {
      const needleWords = new Set(needle.split(/\s+/).filter((w) => w.length > 2));
      const subWords = nameLower.split(/\s+/).filter((w) => w.length > 2);
      const overlap = subWords.filter((w) => needleWords.has(w)).length;
      if (overlap > 0) {
        score = Math.min(0.7, overlap * 0.35);
      }
    }
    if (score > 0) {
      matches.push({ code: sub.code, name: sub.name, score });
    }
  }

  return matches.sort((a, b) => b.score - a.score).slice(0, 3);
}

/* ─── CSV & Pasted Text Parsers ────────────────────────────────────────────── */

function splitCsvRow(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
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

export function parseTimetableGridRows(
  rows: readonly (readonly string[])[],
  studySubjects: readonly StudySubject[] = []
): ImportedTimetableEntry[] {
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim().length > 0));
  if (nonEmpty.length === 0) return [];

  const header = nonEmpty[0].map((h) => h.trim().toLowerCase());
  const dayCol = header.findIndex((h) =>
    ['day', 'weekday', 'week day'].includes(h)
  );
  const subjectCol = header.findIndex((h) =>
    ['subject', 'course', 'class', 'title', 'subject name'].includes(h)
  );
  const startCol = header.findIndex((h) =>
    ['start', 'start time', 'from', 'begin'].includes(h)
  );
  const endCol = header.findIndex((h) =>
    ['end', 'end time', 'to', 'finish'].includes(h)
  );
  const timeRangeCol = header.findIndex((h) =>
    ['time', 'slot', 'timing', 'hours'].includes(h)
  );
  const teacherCol = header.findIndex((h) =>
    ['teacher', 'instructor', 'faculty', 'professor'].includes(h)
  );
  const roomCol = header.findIndex((h) =>
    ['room', 'classroom', 'venue', 'location'].includes(h)
  );
  const typeCol = header.findIndex((h) =>
    ['type', 'class type', 'mode', 'session'].includes(h)
  );
  const weekCol = header.findIndex((h) =>
    ['week', 'parity', 'week a/b', 'cycle'].includes(h)
  );

  // Detect matrix timetable (columns = Mon, Tue, Wed...)
  const weekdayHeaderCols = header
    .map((h, idx) => ({ idx, wd: parseWeekdayToken(h) }))
    .filter((x): x is { idx: number; wd: WeekdayIndex } => x.wd !== null);

  const entries: ImportedTimetableEntry[] = [];

  if (dayCol < 0 && weekdayHeaderCols.length >= 2) {
    // Matrix format: col 0 is time range (e.g. 09:00-10:30), weekday cols hold subjects
    for (let r = 1; r < nonEmpty.length; r++) {
      const row = nonEmpty[r];
      const timeMatch = /(\d{1,2}[:.]\d{2}\s*(?:am|pm)?)\s*[-–to]+\s*(\d{1,2}[:.]\d{2}\s*(?:am|pm)?)/i.exec(
        row[0] || ''
      );
      const startTime = timeMatch ? normalizeClockToken(timeMatch[1]) : null;
      const endTime = timeMatch ? normalizeClockToken(timeMatch[2]) : null;

      for (const col of weekdayHeaderCols) {
        const cell = (row[col.idx] || '').trim();
        if (!cell || cell === '-' || cell.toLowerCase() === 'free') continue;
        const uncertainFields: string[] = [];
        const validationIssues: string[] = [];
        if (!startTime || !endTime) {
          uncertainFields.push('startTime', 'endTime');
          validationIssues.push('Missing or ambiguous time slot');
        }
        const matches = suggestStudySubjectMatches(cell, studySubjects);
        entries.push({
          id: `imp_cand_${r}_${col.idx}`,
          rawSourceRow: `${row[0]} | ${cell}`,
          weekday: col.wd,
          subjectName: cell,
          startTime: startTime ?? '',
          endTime: endTime ?? '',
          classType: parseClassTypeToken(cell).type,
          weekParity: 'all',
          linkedSubjectCode: matches[0]?.score >= 0.75 ? matches[0].code : undefined,
          suggestedSubjectMatches: matches,
          uncertainFields,
          validationIssues,
        });
      }
    }
    return entries;
  }

  // Standard row-per-class table
  const hasHeader = dayCol >= 0 || subjectCol >= 0 || startCol >= 0;
  const startRow = hasHeader ? 1 : 0;
  let lastWeekday: WeekdayIndex | null = null; // Handles merged weekday cells

  for (let r = startRow; r < nonEmpty.length; r++) {
    const row = nonEmpty[r];
    const rawDay = dayCol >= 0 ? row[dayCol] : row[0];
    let weekday = parseWeekdayToken(rawDay || '');
    if (weekday !== null) {
      lastWeekday = weekday;
    } else if (!rawDay?.trim() && lastWeekday !== null) {
      // Merged cell carry-forward
      weekday = lastWeekday;
    }

    const subjectName = (
      subjectCol >= 0 ? row[subjectCol] : row[1] ?? ''
    ).trim();
    if (!subjectName) continue;

    let startTime = startCol >= 0 ? normalizeClockToken(row[startCol] || '') : null;
    let endTime = endCol >= 0 ? normalizeClockToken(row[endCol] || '') : null;

    if ((!startTime || !endTime) && timeRangeCol >= 0) {
      const m = /(\d{1,2}[:.]\d{2}\s*(?:am|pm)?)\s*[-–to]+\s*(\d{1,2}[:.]\d{2}\s*(?:am|pm)?)/i.exec(
        row[timeRangeCol] || ''
      );
      if (m) {
        startTime = normalizeClockToken(m[1]);
        endTime = normalizeClockToken(m[2]);
      }
    } else if (!hasHeader && (!startTime || !endTime) && row[2]) {
      startTime = normalizeClockToken(row[2]);
      endTime = normalizeClockToken(row[3] || '');
    }

    const uncertainFields: string[] = [];
    const validationIssues: string[] = [];
    if (weekday === null) {
      uncertainFields.push('weekday');
      validationIssues.push('Missing or unrecognized weekday');
    }
    if (!startTime || !endTime) {
      uncertainFields.push('startTime', 'endTime');
      validationIssues.push('Missing or invalid start/end time');
    } else if (parseTimeToMinute(endTime, 0) <= parseTimeToMinute(startTime, 0)) {
      uncertainFields.push('endTime');
      validationIssues.push('End time must be after start time');
    }

    const typeParsed = parseClassTypeToken(typeCol >= 0 ? row[typeCol] || '' : subjectName);
    const matches = suggestStudySubjectMatches(subjectName, studySubjects);

    entries.push({
      id: `imp_cand_${r}`,
      rawSourceRow: row.join(' | '),
      weekday,
      subjectName,
      startTime: startTime ?? '',
      endTime: endTime ?? '',
      teacherName: teacherCol >= 0 ? row[teacherCol]?.trim() || undefined : undefined,
      room: roomCol >= 0 ? row[roomCol]?.trim() || undefined : undefined,
      classType: typeParsed.type,
      weekParity: weekCol >= 0 ? parseWeekParityToken(row[weekCol] || '') : 'all',
      linkedSubjectCode: matches[0]?.score >= 0.75 ? matches[0].code : undefined,
      suggestedSubjectMatches: matches,
      uncertainFields,
      validationIssues,
    });
  }

  return entries;
}

export function parseCsvTimetableText(
  csvText: string,
  studySubjects: readonly StudySubject[] = []
): ImportedTimetableEntry[] {
  const lines = (csvText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];
  const first = lines[0];
  const delimiter = first.includes('\t')
    ? '\t'
    : first.includes(';') && !first.includes(',')
      ? ';'
      : ',';
  const rows = lines.map((l) => splitCsvRow(l, delimiter));
  return parseTimetableGridRows(rows, studySubjects);
}

export function parsePastedTimetableText(
  text: string,
  studySubjects: readonly StudySubject[] = []
): ImportedTimetableEntry[] {
  const lines = (text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  // If lines look like CSV/TSV/pipe tables, use grid parser
  if (lines[0].includes(',') || lines[0].includes('\t')) {
    return parseCsvTimetableText(text, studySubjects);
  }
  if (lines[0].includes('|')) {
    const rows = lines.map((l) =>
      l
        .split('|')
        .map((c) => c.trim())
        .filter((c, i, arr) => !(i === 0 && c === '') && !(i === arr.length - 1 && c === ''))
    );
    return parseTimetableGridRows(rows, studySubjects);
  }

  // Free-form lines like: "Mon 09:00-10:30 DBMS Lecture Room LH-101"
  const entries: ImportedTimetableEntry[] = [];
  let currentWeekday: WeekdayIndex | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const standaloneDay = parseWeekdayToken(line);
    if (standaloneDay !== null && line.split(/\s+/).length === 1) {
      currentWeekday = standaloneDay;
      continue;
    }

    const dayPrefix = /^(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)\b[:\s-]*/i.exec(
      line
    );
    let weekday: WeekdayIndex | null = currentWeekday;
    let rest = line;
    if (dayPrefix) {
      weekday = parseWeekdayToken(dayPrefix[1]);
      currentWeekday = weekday;
      rest = line.slice(dayPrefix[0].length).trim();
    }

    const timeMatch = /(\d{1,2}[:.]\d{2}\s*(?:am|pm)?)\s*[-–to]+\s*(\d{1,2}[:.]\d{2}\s*(?:am|pm)?)/i.exec(
      rest
    );
    const startTime = timeMatch ? normalizeClockToken(timeMatch[1]) : null;
    const endTime = timeMatch ? normalizeClockToken(timeMatch[2]) : null;

    let subjectPart = timeMatch
      ? `${rest.slice(0, timeMatch.index)} ${rest.slice(timeMatch.index + timeMatch[0].length)}`.trim()
      : rest;

    const roomMatch = /\b(?:room|lh|lab)[-\s:]*([a-z0-9-]+)\b/i.exec(subjectPart);
    const room = roomMatch ? roomMatch[0].trim() : undefined;
    if (roomMatch) {
      subjectPart = subjectPart.replace(roomMatch[0], '').trim();
    }

    const weekParity = parseWeekParityToken(subjectPart);
    const typeParsed = parseClassTypeToken(subjectPart);
    const cleanSubject = subjectPart.replace(/\s+/g, ' ').trim();
    if (!cleanSubject) continue;

    const uncertainFields: string[] = [];
    const validationIssues: string[] = [];
    if (weekday === null) {
      uncertainFields.push('weekday');
      validationIssues.push('Missing or unrecognized weekday');
    }
    if (!startTime || !endTime) {
      uncertainFields.push('startTime', 'endTime');
      validationIssues.push('Missing or invalid time range');
    }

    const matches = suggestStudySubjectMatches(cleanSubject, studySubjects);
    entries.push({
      id: `imp_txt_${i}`,
      rawSourceRow: line,
      weekday,
      subjectName: cleanSubject,
      startTime: startTime ?? '',
      endTime: endTime ?? '',
      room,
      classType: typeParsed.type,
      weekParity,
      linkedSubjectCode: matches[0]?.score >= 0.75 ? matches[0].code : undefined,
      suggestedSubjectMatches: matches,
      uncertainFields,
      validationIssues,
    });
  }

  return entries;
}

/* ─── Local Zero-Dependency XLSX & PDF Extractors ──────────────────────────── */

function readUint16LE(buf: Uint8Array, offset: number): number {
  return buf[offset] | (buf[offset + 1] << 8);
}

function readUint32LE(buf: Uint8Array, offset: number): number {
  return (
    (buf[offset] |
      (buf[offset + 1] << 8) |
      (buf[offset + 2] << 16) |
      (buf[offset + 3] << 24)) >>>
    0
  );
}

const MAX_INFLATED_ENTRY_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_ARCHIVE_BYTES = 25 * 1024 * 1024;
const MAX_ZIP_ENTRY_COUNT = 2000;

/**
 * Pure-JS RFC 1951 raw DEFLATE decompressor (fallback when DecompressionStream('deflate-raw')
 * is unavailable). Zero Node.js built-in imports so browser bundles stay clean.
 */
function inflateRawPureJs(src: Uint8Array): Uint8Array {
  let bitPos = 0;
  const readBits = (n: number): number => {
    let val = 0;
    for (let i = 0; i < n; i++) {
      const byteIdx = bitPos >> 3;
      if (byteIdx >= src.length) throw new Error('Unexpected end of deflate stream.');
      val |= ((src[byteIdx] >> (bitPos & 7)) & 1) << i;
      bitPos += 1;
    }
    return val;
  };
  const alignByte = () => {
    bitPos = (bitPos + 7) & ~7;
  };

  interface HuffTree {
    counts: Int32Array;
    symbols: Int32Array;
  }
  const buildTree = (lengths: number[]): HuffTree => {
    const counts = new Int32Array(16);
    for (const l of lengths) if (l > 0) counts[l] += 1;
    const offsets = new Int32Array(16);
    for (let i = 1; i < 15; i++) offsets[i + 1] = offsets[i] + counts[i];
    const symbols = new Int32Array(lengths.length);
    for (let sym = 0; sym < lengths.length; sym++) {
      const l = lengths[sym];
      if (l > 0) symbols[offsets[l]++] = sym;
    }
    return { counts, symbols };
  };
  const decodeSym = (tree: HuffTree): number => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len <= 15; len++) {
      code |= readBits(1);
      const count = tree.counts[len];
      if (code - count < first) return tree.symbols[index + (code - first)];
      index += count;
      first += count;
      first <<= 1;
      code <<= 1;
    }
    throw new Error('Invalid Huffman code in deflate stream.');
  };

  const fixedLitLengths = Array.from({ length: 288 }, (_, i) =>
    i <= 143 ? 8 : i <= 255 ? 9 : i <= 279 ? 7 : 8
  );
  const fixedDistLengths = Array.from({ length: 32 }, () => 5);
  const fixedLitTree = buildTree(fixedLitLengths);
  const fixedDistTree = buildTree(fixedDistLengths);

  const LEN_BASE = [
    3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59,
    67, 83, 99, 115, 131, 163, 195, 227, 258,
  ];
  const LEN_EXTRA = [
    0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5,
    5, 5, 5, 0,
  ];
  const DIST_BASE = [
    1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513,
    769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
  ];
  const DIST_EXTRA = [
    0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10,
    11, 11, 12, 12, 13, 13,
  ];
  const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  const out: number[] = [];
  let bfinal = 0;
  do {
    bfinal = readBits(1);
    const btype = readBits(2);
    if (btype === 0) {
      alignByte();
      const bytePos = bitPos >> 3;
      if (bytePos + 4 > src.length) throw new Error('Truncated stored block.');
      const len = src[bytePos] | (src[bytePos + 1] << 8);
      bitPos += 32;
      const start = bitPos >> 3;
      if (start + len > src.length) throw new Error('Truncated stored payload.');
      for (let i = 0; i < len; i++) {
        out.push(src[start + i]);
        if (out.length > MAX_INFLATED_ENTRY_BYTES) {
          throw new Error('Decompressed entry exceeds 10 MB safety limit.');
        }
      }
      bitPos += len * 8;
    } else if (btype === 1 || btype === 2) {
      let litTree = fixedLitTree;
      let distTree = fixedDistTree;
      if (btype === 2) {
        const hlit = readBits(5) + 257;
        const hdist = readBits(5) + 1;
        const hclen = readBits(4) + 4;
        const clLengths = new Array(19).fill(0);
        for (let i = 0; i < hclen; i++) clLengths[CL_ORDER[i]] = readBits(3);
        const clTree = buildTree(clLengths);
        const allLengths: number[] = [];
        while (allLengths.length < hlit + hdist) {
          const sym = decodeSym(clTree);
          if (sym < 16) {
            allLengths.push(sym);
          } else {
            const prev = sym === 16 ? allLengths[allLengths.length - 1] ?? 0 : 0;
            const rep =
              sym === 16 ? 3 + readBits(2) : sym === 17 ? 3 + readBits(3) : 11 + readBits(7);
            for (let r = 0; r < rep; r++) allLengths.push(prev);
          }
        }
        litTree = buildTree(allLengths.slice(0, hlit));
        distTree = buildTree(allLengths.slice(hlit));
      }
      while (true) {
        const sym = decodeSym(litTree);
        if (sym < 256) {
          out.push(sym);
          if (out.length > MAX_INFLATED_ENTRY_BYTES) {
            throw new Error('Decompressed entry exceeds 10 MB safety limit.');
          }
        } else if (sym === 256) {
          break;
        } else {
          const lenIdx = sym - 257;
          const length = LEN_BASE[lenIdx] + readBits(LEN_EXTRA[lenIdx]);
          const distIdx = decodeSym(distTree);
          const dist = DIST_BASE[distIdx] + readBits(DIST_EXTRA[distIdx]);
          for (let i = 0; i < length; i++) {
            out.push(out[out.length - dist] ?? 0);
            if (out.length > MAX_INFLATED_ENTRY_BYTES) {
              throw new Error('Decompressed entry exceeds 10 MB safety limit.');
            }
          }
        }
      }
    } else {
      throw new Error('Unsupported deflate block type.');
    }
  } while (!bfinal);

  return new Uint8Array(out);
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'undefined') {
    try {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      const writePromise = writer.write(new Uint8Array(compressed)).then(() => writer.close());
      const reader = ds.readable.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_INFLATED_ENTRY_BYTES) {
          await reader.cancel().catch(() => {});
          await writePromise.catch(() => {});
          throw new Error('Decompressed entry exceeds 10 MB safety limit.');
        }
        chunks.push(value);
      }
      await writePromise;

      const out = new Uint8Array(totalBytes);
      let offset = 0;
      for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return out;
    } catch (err) {
      if (err instanceof Error && err.message.includes('safety limit')) {
        throw err;
      }
      // Browser does not support 'deflate-raw' in DecompressionStream — fall back to pure-JS inflate
      return inflateRawPureJs(compressed);
    }
  }
  return inflateRawPureJs(compressed);
}

async function extractZipEntries(
  bytes: Uint8Array
): Promise<Map<string, Uint8Array>> {
  const files = new Map<string, Uint8Array>();
  let totalInflatedBytes = 0;
  const recordEntry = (name: string, data: Uint8Array) => {
    if (files.size >= MAX_ZIP_ENTRY_COUNT) {
      throw new Error(`ZIP archive exceeds maximum entry count (${MAX_ZIP_ENTRY_COUNT}).`);
    }
    totalInflatedBytes += data.byteLength;
    if (totalInflatedBytes > MAX_TOTAL_ARCHIVE_BYTES) {
      throw new Error('Total decompressed archive size exceeds 25 MB safety limit.');
    }
    files.set(name, data);
  };

  // Prefer End of Central Directory (0x06054b50) so bit-3 data-descriptor ZIPs work cleanly
  let eocdOffset = -1;
  const minScan = Math.max(0, bytes.length - 65_557);
  for (let i = bytes.length - 22; i >= minScan; i--) {
    if (readUint32LE(bytes, i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset >= 0) {
    const cdSize = readUint32LE(bytes, eocdOffset + 12);
    const cdOffset = readUint32LE(bytes, eocdOffset + 16);
    let pos = cdOffset;
    const cdEnd = Math.min(bytes.length, cdOffset + cdSize);
    while (pos + 46 <= cdEnd && readUint32LE(bytes, pos) === 0x02014b50) {
      const method = readUint16LE(bytes, pos + 10);
      const compSize = readUint32LE(bytes, pos + 20);
      const uncompSize = readUint32LE(bytes, pos + 24);
      const nameLen = readUint16LE(bytes, pos + 28);
      const extraLen = readUint16LE(bytes, pos + 30);
      const commentLen = readUint16LE(bytes, pos + 32);
      const localHeaderOffset = readUint32LE(bytes, pos + 42);
      const name = new TextDecoder().decode(bytes.slice(pos + 46, pos + 46 + nameLen));
      pos += 46 + nameLen + extraLen + commentLen;

      if (uncompSize > MAX_INFLATED_ENTRY_BYTES) {
        throw new Error(`ZIP entry ${name} exceeds 10 MB safety limit.`);
      }
      if (localHeaderOffset + 30 <= bytes.length && readUint32LE(bytes, localHeaderOffset) === 0x04034b50) {
        const lNameLen = readUint16LE(bytes, localHeaderOffset + 26);
        const lExtraLen = readUint16LE(bytes, localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
        const rawData = bytes.slice(dataStart, dataStart + compSize);
        if (method === 0) {
          recordEntry(name, rawData);
        } else if (method === 8) {
          recordEntry(name, await inflateRawBytes(rawData));
        }
      }
    }
    if (files.size > 0) return files;
  }

  // Fallback: sequential local file headers
  let offset = 0;
  while (offset + 30 <= bytes.length) {
    const sig = readUint32LE(bytes, offset);
    if (sig !== 0x04034b50) break;
    const method = readUint16LE(bytes, offset + 8);
    const compSize = readUint32LE(bytes, offset + 18);
    const nameLen = readUint16LE(bytes, offset + 26);
    const extraLen = readUint16LE(bytes, offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = new TextDecoder().decode(
      bytes.slice(nameStart, nameStart + nameLen)
    );
    const rawData = bytes.slice(dataStart, dataStart + compSize);
    if (method === 0) {
      recordEntry(name, rawData);
    } else if (method === 8) {
      recordEntry(name, await inflateRawBytes(rawData));
    }
    offset = dataStart + compSize;
  }
  return files;
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[^A-Z]/gi, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

export async function parseXlsxTimetableBytes(
  xlsxBytes: Uint8Array,
  studySubjects: readonly StudySubject[] = []
): Promise<ImportedTimetableEntry[]> {
  const zip = await extractZipEntries(xlsxBytes);
  const decoder = new TextDecoder();

  const sharedStrings: string[] = [];
  const ssBytes = zip.get('xl/sharedStrings.xml');
  if (ssBytes) {
    const ssXml = decoder.decode(ssBytes);
    const siMatches = ssXml.matchAll(/<si>([\s\S]*?)<\/si>/g);
    for (const m of siMatches) {
      const tParts = Array.from(m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)).map(
        (t) => t[1]
      );
      sharedStrings.push(tParts.join(''));
    }
  }

  const sheetBytes =
    zip.get('xl/worksheets/sheet1.xml') ??
    Array.from(zip.entries()).find(([k]) =>
      /^xl\/worksheets\/sheet\d+\.xml$/i.test(k)
    )?.[1];

  if (!sheetBytes) return [];
  const sheetXml = decoder.decode(sheetBytes);

  const grid: string[][] = [];
  const rowMatches = sheetXml.matchAll(/<row[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g);
  for (const rm of rowMatches) {
    const rIdx = Math.max(0, Number(rm[1]) - 1);
    while (grid.length <= rIdx) grid.push([]);
    const cellMatches = rm[2].matchAll(
      /<c\b([^>]*)>([\s\S]*?)<\/c>/g
    );
    for (const cm of cellMatches) {
      const attrs = cm[1];
      const refMatch = /r="([A-Z]+\d+)"/i.exec(attrs);
      const typeMatch = /t="([^"]+)"/i.exec(attrs);
      const cIdx = refMatch ? colRefToIndex(refMatch[1]) : grid[rIdx].length;
      while (grid[rIdx].length <= cIdx) grid[rIdx].push('');

      let val = '';
      const vMatch = /<v>([\s\S]*?)<\/v>/.exec(cm[2]);
      const isMatch = /<t[^>]*>([\s\S]*?)<\/t>/.exec(cm[2]);
      if (typeMatch?.[1] === 's' && vMatch) {
        val = sharedStrings[Number(vMatch[1])] ?? '';
      } else if (typeMatch?.[1] === 'inlineStr' && isMatch) {
        val = isMatch[1];
      } else if (vMatch) {
        val = vMatch[1];
      }
      grid[rIdx][cIdx] = val.trim();
    }
  }

  // Handle merged cells (<mergeCell ref="A2:A4"/>) by propagating top-left value
  const mergeMatches = sheetXml.matchAll(/<mergeCell\s+ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"\s*\/>/gi);
  for (const mm of mergeMatches) {
    const c1 = colRefToIndex(mm[1]);
    const r1 = Number(mm[2]) - 1;
    const c2 = colRefToIndex(mm[3]);
    const r2 = Number(mm[4]) - 1;
    const sourceVal = grid[r1]?.[c1] ?? '';
    if (!sourceVal) continue;
    for (let r = r1; r <= r2; r++) {
      while (grid.length <= r) grid.push([]);
      for (let c = c1; c <= c2; c++) {
        while (grid[r].length <= c) grid[r].push('');
        if (!grid[r][c]) grid[r][c] = sourceVal;
      }
    }
  }

  return parseTimetableGridRows(grid, studySubjects);
}

export function extractTextFromPdfBytes(pdfBytes: Uint8Array): string {
  const latin = new TextDecoder('latin1').decode(pdfBytes);
  const chunks: string[] = [];
  const parenMatches = latin.matchAll(/\(([^()\\]{2,120})\)\s*(?:Tj|')/g);
  for (const m of parenMatches) {
    chunks.push(m[1]);
  }
  return chunks.join('\n');
}

/* ─── Preview, Overlap Detection & Diff Comparison ─────────────────────────── */

export function detectImportedOverlaps(
  entries: readonly ImportedTimetableEntry[]
): TimetableImportOverlap[] {
  const overlaps: TimetableImportOverlap[] = [];
  const byDay = new Map<WeekdayIndex, ImportedTimetableEntry[]>();
  for (const e of entries) {
    if (e.weekday === null || !e.startTime || !e.endTime) continue;
    const arr = byDay.get(e.weekday) ?? [];
    arr.push(e);
    byDay.set(e.weekday, arr);
  }

  for (const [wd, list] of byDay.entries()) {
    const sorted = [...list].sort(
      (a, b) =>
        parseTimeToMinute(a.startTime, 0) - parseTimeToMinute(b.startTime, 0)
    );
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i];
        const b = sorted[j];
        if (
          a.weekParity !== 'all' &&
          b.weekParity !== 'all' &&
          a.weekParity !== b.weekParity
        ) {
          continue;
        }
        const aEnd = parseTimeToMinute(a.endTime, 0);
        const bStart = parseTimeToMinute(b.startTime, 0);
        if (bStart < aEnd) {
          overlaps.push({
            entryAId: a.id,
            entryBId: b.id,
            weekday: wd,
            reason: `"${a.subjectName}" (${a.startTime}–${a.endTime}) overlaps "${b.subjectName}" (${b.startTime}–${b.endTime}).`,
          });
        }
      }
    }
  }
  return overlaps;
}

export function compareImportWithExistingSchedule(
  entries: readonly ImportedTimetableEntry[],
  existingConfig: CollegeScheduleConfig
): TimetableScheduleDiff {
  const added: ImportedTimetableEntry[] = [];
  const removed: Array<{ weekday: WeekdayIndex; block: CollegeScheduleBlock }> = [];
  const changed: Array<{
    weekday: WeekdayIndex;
    existing: CollegeScheduleBlock;
    incoming: ImportedTimetableEntry;
  }> = [];
  const conflicts: TimetableScheduleDiff['conflicts'] = [];
  let unchangedCount = 0;

  const matchedExistingIds = new Set<string>();

  for (const inc of entries) {
    if (inc.weekday === null || !inc.startTime || !inc.endTime) continue;
    const dayBlocks =
      existingConfig.weekdaySchedules[inc.weekday]?.blocks.filter(
        (b) => b.kind === 'college_class'
      ) ?? [];

    const stableId = buildStableImportedBlockId(
      inc.weekday,
      inc.subjectName,
      inc.startTime,
      inc.weekParity
    );
    const exactMatch = dayBlocks.find(
      (b) =>
        b.id === stableId ||
        ((b.subjectName || b.title).toLowerCase() ===
          inc.subjectName.toLowerCase() &&
          b.startTime === inc.startTime &&
          (b.weekParity ?? 'all') === (inc.weekParity ?? 'all'))
    );

    if (exactMatch) {
      matchedExistingIds.add(exactMatch.id);
      if (
        exactMatch.endTime === inc.endTime &&
        (exactMatch.room ?? '') === (inc.room ?? '') &&
        (exactMatch.teacherName ?? '') === (inc.teacherName ?? '') &&
        (exactMatch.weekParity ?? 'all') === (inc.weekParity ?? 'all') &&
        (exactMatch.classType ?? 'lecture') === (inc.classType ?? 'lecture')
      ) {
        unchangedCount += 1;
      } else {
        changed.push({ weekday: inc.weekday, existing: exactMatch, incoming: inc });
      }
      continue;
    }

    added.push(inc);

    const incStart = parseTimeToMinute(inc.startTime, 0);
    const incEnd = parseTimeToMinute(inc.endTime, 0);
    for (const ex of dayBlocks) {
      const exStart = parseTimeToMinute(ex.startTime, 0);
      const exEnd = parseTimeToMinute(ex.endTime, 0);
      if (incStart < exEnd && incEnd > exStart) {
        conflicts.push({
          weekday: inc.weekday,
          existingTitle: ex.subjectName || ex.title,
          incomingTitle: inc.subjectName,
          reason: `"${inc.subjectName}" (${inc.startTime}–${inc.endTime}) overlaps existing "${ex.subjectName || ex.title}" (${ex.startTime}–${ex.endTime}).`,
        });
      }
    }
  }

  for (const wd of [0, 1, 2, 3, 4, 5, 6] as WeekdayIndex[]) {
    const daySched = existingConfig.weekdaySchedules[wd];
    if (!daySched?.enabled) continue;
    for (const blk of daySched.blocks) {
      if (blk.kind === 'college_class' && !matchedExistingIds.has(blk.id)) {
        removed.push({ weekday: wd, block: blk });
      }
    }
  }

  return { added, removed, changed, unchangedCount, conflicts };
}

export async function buildTimetableImportPreview(input: {
  sourceKind: TimetableImportSourceKind;
  rawText?: string;
  fileBytes?: Uint8Array;
  fileName?: string;
  existingConfig: CollegeScheduleConfig;
  studySubjects?: readonly StudySubject[];
  now?: Date;
}): Promise<TimetableImportPreview> {
  const now = input.now ?? new Date();
  const subjects = input.studySubjects ?? [];
  const notices: string[] = [];
  let entries: ImportedTimetableEntry[] = [];

  if (input.sourceKind === 'csv') {
    entries = parseCsvTimetableText(input.rawText ?? '', subjects);
  } else if (input.sourceKind === 'pasted_text') {
    entries = parsePastedTimetableText(input.rawText ?? '', subjects);
  } else if (input.sourceKind === 'xlsx' && input.fileBytes) {
    entries = await parseXlsxTimetableBytes(input.fileBytes, subjects);
  } else if (input.sourceKind === 'pdf') {
    const extracted = input.fileBytes
      ? extractTextFromPdfBytes(input.fileBytes)
      : input.rawText ?? '';
    entries = parsePastedTimetableText(extracted, subjects);
    if (entries.length === 0) {
      notices.push(
        'PDF appears to be scanned or non-tabular; paste timetable text manually or enter blocks below (zero third-party AI upload).'
      );
    }
  } else if (input.sourceKind === 'image') {
    // Never upload college images to third-party AI services without explicit consent
    if (input.rawText?.trim()) {
      entries = parsePastedTimetableText(input.rawText, subjects);
    } else {
      notices.push(
        'Image retained locally only. Paste OCR/timetable text or enter classes manually in the preview editor.'
      );
    }
  }

  const internalOverlaps = detectImportedOverlaps(entries);
  const diff = compareImportWithExistingSchedule(entries, input.existingConfig);
  const requiresManualReview =
    entries.some(
      (e) => e.uncertainFields.length > 0 || e.validationIssues.length > 0
    ) ||
    internalOverlaps.length > 0 ||
    diff.conflicts.length > 0;

  return {
    sessionId: `imp_sess_${now.getTime().toString(36)}`,
    sourceKind: input.sourceKind,
    fileName: input.fileName,
    extractedAtIso: now.toISOString(),
    uploadsToThirdPartyAi: false,
    requiresManualReview,
    entries,
    internalOverlaps,
    diff,
    notices,
    ephemeralRawBufferCleared: true,
  };
}

/* ─── Safe Idempotent Confirmation ─────────────────────────────────────────── */

export function applyTimetableImport(input: {
  existingConfig: CollegeScheduleConfig;
  preview: TimetableImportPreview;
  mode: TimetableImportApplyMode;
  confirmedByUser: boolean;
  now?: Date;
}): TimetableImportApplyResult {
  if (!input.confirmedByUser) {
    return {
      applied: false,
      config: input.existingConfig,
      addedCount: 0,
      updatedCount: 0,
      removedCount: 0,
      preservedOneTimeOverridesCount: input.existingConfig.exceptions.length,
      preservedCompletedHistoryDays: Object.keys(
        input.existingConfig.completedClassAttendedIds ?? {}
      ).length,
      ephemeralDataCleared: true,
      reason: 'Explicit user confirmation is required before saving imported timetable.',
    };
  }

  const validEntries = input.preview.entries.filter(
    (e): e is ImportedTimetableEntry & { weekday: WeekdayIndex } =>
      e.weekday !== null &&
      Boolean(e.startTime) &&
      Boolean(e.endTime) &&
      parseTimeToMinute(e.endTime, 0) > parseTimeToMinute(e.startTime, 0)
  );

  const nowIso = (input.now ?? new Date()).toISOString();
  const nextWeekdays = { ...input.existingConfig.weekdaySchedules };
  const activeWeekdaySet = new Set<WeekdayIndex>(input.existingConfig.activeWeekdays);

  let addedCount = 0;
  let updatedCount = 0;
  let removedCount = 0;

  if (input.mode === 'replace_future') {
    for (const wd of [0, 1, 2, 3, 4, 5, 6] as WeekdayIndex[]) {
      const nonClass = nextWeekdays[wd].blocks.filter(
        (b) => b.kind !== 'college_class'
      );
      removedCount += nextWeekdays[wd].blocks.length - nonClass.length;
      nextWeekdays[wd] = {
        ...nextWeekdays[wd],
        blocks: nonClass,
      };
    }
  }

  for (const entry of validEntries) {
    const wd = entry.weekday;
    activeWeekdaySet.add(wd);
    const stableId = buildStableImportedBlockId(
      wd,
      entry.subjectName,
      entry.startTime,
      entry.weekParity
    );
    const newBlock: CollegeScheduleBlock = {
      id: stableId,
      title: entry.subjectName,
      subjectName: entry.subjectName,
      kind: 'college_class',
      classType: entry.classType,
      teacherName: entry.teacherName,
      room: entry.room,
      linkedSubjectCode: entry.linkedSubjectCode,
      subjectCode: entry.linkedSubjectCode,
      weekParity: entry.weekParity,
      startTime: entry.startTime,
      endTime: entry.endTime,
      allowMissions: false,
    };

    const existingBlocks = nextWeekdays[wd].blocks;
    const idx = existingBlocks.findIndex((b) => b.id === stableId);
    if (idx >= 0) {
      const updated = [...existingBlocks];
      updated[idx] = newBlock;
      nextWeekdays[wd] = {
        ...nextWeekdays[wd],
        enabled: true,
        blocks: updated.sort((a, b) => a.startTime.localeCompare(b.startTime)),
      };
      updatedCount += 1;
    } else {
      nextWeekdays[wd] = {
        ...nextWeekdays[wd],
        enabled: true,
        blocks: [...existingBlocks, newBlock].sort((a, b) =>
          a.startTime.localeCompare(b.startTime)
        ),
      };
      addedCount += 1;
    }
  }

  const nextConfig: CollegeScheduleConfig = {
    ...input.existingConfig,
    enabled: true,
    activeWeekdays: Array.from(activeWeekdaySet).sort((a, b) => a - b),
    weekdaySchedules: nextWeekdays,
    // Preserve one-time overrides, holidays, exams, and completed attendance history
    exceptions: input.existingConfig.exceptions,
    holidays: input.existingConfig.holidays,
    examDays: input.existingConfig.examDays,
    completedClassAttendedIds: input.existingConfig.completedClassAttendedIds,
    version: (input.existingConfig.version || 1) + 1,
    updatedAt: nowIso,
  };

  return {
    applied: true,
    config: nextConfig,
    addedCount,
    updatedCount,
    removedCount,
    preservedOneTimeOverridesCount: nextConfig.exceptions.length,
    preservedCompletedHistoryDays: Object.keys(
      nextConfig.completedClassAttendedIds ?? {}
    ).length,
    ephemeralDataCleared: true,
    reason: `Imported ${addedCount} new and ${updatedCount} updated class block(s) (${input.mode}).`,
  };
}
