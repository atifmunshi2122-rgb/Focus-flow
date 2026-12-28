import type { Bill, Task, TimeBlock } from '../types/index.ts';

export interface AutoScheduledSlot {
  task: Task;
  date: string;
  startMinute: number;
  endMinute: number;
}

/**
 * Deterministically places uncompleted tasks into free non-overlapping slots
 * between workStartMinute (default 09:00) and workEndMinute (default 21:00).
 */
export function autoScheduleTasksIntoFreeSlots(params: {
  date: string;
  tasks: Task[];
  existingBlocks: TimeBlock[];
  /** Hard busy intervals (College, Coaching, Sleep, Commute, Personal commitments). */
  busyIntervals?: readonly { id?: string; title?: string; startMinute: number; endMinute: number }[];
  workStartMinute?: number;
  workEndMinute?: number;
  bufferMinutes?: number;
  /** Optional daily maximum productive minutes cap. */
  dailyMaxProductiveMinutes?: number;
}): AutoScheduledSlot[] {
  const {
    date,
    tasks,
    existingBlocks,
    busyIntervals = [],
    workStartMinute = 9 * 60,
    workEndMinute = 21 * 60,
    bufferMinutes = 5,
    dailyMaxProductiveMinutes,
  } = params;

  const occupied = [
    ...existingBlocks
      .filter((b) => !b.deletedAt && b.date === date && b.endMinute > b.startMinute)
      .map((b) => ({ start: b.startMinute, end: b.endMinute })),
    ...busyIntervals
      .filter((b) => b && Number.isFinite(b.startMinute) && Number.isFinite(b.endMinute) && b.endMinute > b.startMinute)
      .map((b) => ({ start: Math.max(0, b.startMinute), end: Math.min(1440, b.endMinute) })),
  ].sort((a, b) => a.start - b.start);

  // Merge overlapping occupied intervals and compute free gaps strictly outside busy blocks
  const freeGaps: Array<{ start: number; end: number }> = [];
  let cursor = workStartMinute;
  for (const seg of occupied) {
    const s = Math.max(workStartMinute, seg.start);
    const e = Math.min(workEndMinute, seg.end);
    if (e <= workStartMinute || s >= workEndMinute) continue;
    if (s > cursor) {
      freeGaps.push({ start: cursor, end: s });
    }
    cursor = Math.max(cursor, e + (bufferMinutes > 0 ? Math.min(bufferMinutes, 5) : 0));
  }
  if (cursor < workEndMinute) {
    freeGaps.push({ start: cursor, end: workEndMinute });
  }

  const priorityRank = (p?: string) => (p === 'high' ? 0 : p === 'medium' ? 1 : 2);
  const candidates = tasks
    .filter((t) => !t.deletedAt && t.status !== 'completed')
    .filter((t) => !existingBlocks.some((b) => !b.deletedAt && b.date === date && b.taskId === t.id))
    .sort((a, b) => {
      const aDueTodayOrOverdue = a.dueDate && a.dueDate <= date ? 0 : 1;
      const bDueTodayOrOverdue = b.dueDate && b.dueDate <= date ? 0 : 1;
      if (aDueTodayOrOverdue !== bDueTodayOrOverdue) return aDueTodayOrOverdue - bDueTodayOrOverdue;
      const prDiff = priorityRank(a.priority) - priorityRank(b.priority);
      if (prDiff !== 0) return prDiff;
      return (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99');
    });

  const maxCap =
    typeof dailyMaxProductiveMinutes === 'number' && dailyMaxProductiveMinutes > 0
      ? Math.round(dailyMaxProductiveMinutes)
      : null;
  let scheduledMinutes = 0;

  const scheduled: AutoScheduledSlot[] = [];
  for (const task of candidates) {
    const needed = Math.max(25, Math.min(120, (task.estimatedPomodoros || 1) * 25));
    if (maxCap !== null && scheduledMinutes + needed > maxCap) {
      continue;
    }
    for (let i = 0; i < freeGaps.length; i++) {
      const gap = freeGaps[i];
      if (gap.end - gap.start >= needed) {
        const startMinute = gap.start;
        const endMinute = startMinute + needed;
        scheduled.push({ task, date, startMinute, endMinute });
        scheduledMinutes += needed;
        gap.start = endMinute + bufferMinutes;
        break;
      }
    }
  }

  return scheduled;
}

function formatIcsDateOnly(dateStr: string): string {
  return dateStr.replace(/-/g, '');
}

function nextDateStr(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + 1));
  return dt.toISOString().slice(0, 10);
}

function formatIcsDateTime(dateStr: string, minutesFromMidnight: number): string {
  const hh = String(Math.floor(minutesFromMidnight / 60)).padStart(2, '0');
  const mm = String(minutesFromMidnight % 60).padStart(2, '0');
  return `${formatIcsDateOnly(dateStr)}T${hh}${mm}00`;
}

function escapeIcsText(text: string): string {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

export function buildIcsCalendarContent(params: {
  tasks: Task[];
  bills: Bill[];
  timeBlocks?: TimeBlock[];
  calendarName?: string;
}): string {
  const { tasks, bills, timeBlocks = [], calendarName = 'FocusFlow & Finance' } = params;
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//FocusFlow & Finance//Productivity Calendar//EN',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

  for (const block of timeBlocks) {
    if (block.deletedAt || !block.date) continue;
    lines.push(
      'BEGIN:VEVENT',
      `UID:ff-block-${block.id}@focusflow`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${formatIcsDateTime(block.date, block.startMinute)}`,
      `DTEND:${formatIcsDateTime(block.date, block.endMinute)}`,
      `SUMMARY:${escapeIcsText(block.title)}`,
      `CATEGORIES:${escapeIcsText(block.category || 'Focus')}`,
      'END:VEVENT'
    );
  }

  for (const task of tasks) {
    if (task.deletedAt || !task.dueDate || task.status === 'completed') continue;
    const d = task.dueDate.slice(0, 10);
    lines.push(
      'BEGIN:VEVENT',
      `UID:ff-task-${task.id}@focusflow`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${formatIcsDateOnly(d)}`,
      `DTEND;VALUE=DATE:${formatIcsDateOnly(nextDateStr(d))}`,
      `SUMMARY:${escapeIcsText(task.title)}`,
      `DESCRIPTION:${escapeIcsText(`Priority: ${task.priority || 'medium'} | Category: ${task.category || 'General'}`)}`,
      'END:VEVENT'
    );
  }

  for (const bill of bills) {
    if (bill.deletedAt || !bill.dueDate || bill.status === 'PAID') continue;
    const d = bill.dueDate.slice(0, 10);
    lines.push(
      'BEGIN:VEVENT',
      `UID:ff-bill-${bill.id}@focusflow`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${formatIcsDateOnly(d)}`,
      `DTEND;VALUE=DATE:${formatIcsDateOnly(nextDateStr(d))}`,
      `SUMMARY:${escapeIcsText(`Bill Due: ${bill.name}`)}`,
      `DESCRIPTION:${escapeIcsText(`Amount: ${(bill.amountPaise / 100).toFixed(2)}`)}`,
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function downloadIcsFile(filename: string, content: string): void {
  if (typeof window === 'undefined') return;
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.ics') ? filename : `${filename}.ics`;
  a.click();
  URL.revokeObjectURL(url);
}
