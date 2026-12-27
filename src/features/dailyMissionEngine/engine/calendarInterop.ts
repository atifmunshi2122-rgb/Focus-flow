import type { GoogleCalendarEntry } from '../../../types/calendar.ts';
import type { TimeBlock } from '../../../types/index.ts';
import type { ReadOnlyCalendarBlock } from '../types/addendum.types.ts';
import { getDateKeyInTimezone } from '../../gamification/systemPopup/systemPopupStore.ts';

function getMinuteInTimezone(dateOrIso: string, timezone: string): number | null {
  const dt = new Date(dateOrIso);
  if (!Number.isFinite(dt.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(dt);
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? NaN);
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? NaN);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    const normalizedHour = h === 24 ? 0 : h;
    return Math.max(0, Math.min(1440, normalizedHour * 60 + m));
  } catch {
    return null;
  }
}

/**
 * Pure, STRICTLY READ-ONLY normalizer converting Google Calendar entries for `dateStr`
 * into unavailable time blocks while keeping them completely distinct from task records.
 *
 * - Never writes, updates, or deletes any Google Calendar event.
 * - Filters cancelled events cleanly.
 * - Deduplicates against existing FocusFlow-managed `TimeBlock`s so slots are never double-blocked.
 */
export function normalizeGoogleCalendarEventsForDate(params: {
  events: readonly GoogleCalendarEntry[];
  existingTimeBlocks?: readonly TimeBlock[];
  dateStr: string;
  timezone: string;
}): ReadOnlyCalendarBlock[] {
  const { events, existingTimeBlocks = [], dateStr, timezone } = params;
  const managedTaskIds = new Set<string>();
  const managedBlockIds = new Set<string>();

  for (const blk of existingTimeBlocks) {
    if (!blk || blk.deletedAt) continue;
    managedBlockIds.add(blk.id);
    if (blk.taskId) managedTaskIds.add(blk.taskId);
  }

  const seenEventIds = new Set<string>();
  const normalized: ReadOnlyCalendarBlock[] = [];

  for (const ev of events) {
    if (!ev || !ev.id || ev.status === 'cancelled') continue;
    if (seenEventIds.has(ev.id)) continue;

    // Avoid duplicating events already represented as FocusFlow TimeBlocks
    if (ev.managePolicy === 'focusflow_managed' && ev.sourceId) {
      if (ev.sourceType === 'timeblock' && managedBlockIds.has(ev.sourceId)) continue;
      if (ev.sourceType === 'task' && managedTaskIds.has(ev.sourceId)) continue;
    }

    // Only timed events block specific daily slots; all-day events stay non-blocking info
    if (!ev.start?.dateTime || !ev.end?.dateTime) continue;

    const startDateKey = getDateKeyInTimezone(ev.start.dateTime, timezone);
    const endDateKey = getDateKeyInTimezone(ev.end.dateTime, timezone);

    if (endDateKey < dateStr || startDateKey > dateStr) continue;

    const startMinute =
      startDateKey < dateStr ? 0 : getMinuteInTimezone(ev.start.dateTime, timezone);
    const endMinute =
      endDateKey > dateStr ? 1440 : getMinuteInTimezone(ev.end.dateTime, timezone);

    if (startMinute === null || endMinute === null || endMinute <= startMinute) continue;

    seenEventIds.add(ev.id);
    normalized.push({
      id: `gcal:${ev.id}`,
      title: (ev.summary || 'Calendar Event').trim().slice(0, 120),
      date: dateStr,
      startMinute,
      endMinute,
      source: 'google_calendar',
      managePolicy: ev.managePolicy === 'focusflow_managed' ? 'focusflow_managed' : 'external_readonly',
      linkedSourceType: ev.sourceType,
      linkedSourceId: ev.sourceId,
    });
  }

  normalized.sort((a, b) => a.startMinute - b.startMinute || a.id.localeCompare(b.id));
  return normalized;
}

/**
 * Converts read-only calendar blocks into TimeBlock-compatible occupied slots strictly
 * for in-memory overlap checking (never persisted as tasks or TimeBlocks).
 */
export function toReadOnlyTimeBlockSlots(blocks: readonly ReadOnlyCalendarBlock[]): TimeBlock[] {
  return blocks.map((b) => ({
    id: b.id,
    userId: 'readonly_calendar',
    title: `[Calendar] ${b.title}`,
    date: b.date,
    startMinute: b.startMinute,
    endMinute: b.endMinute,
    taskId: null,
    revisionId: null,
    category: 'other',
    completed: false,
    notes: 'Read-only Google Calendar event',
    deletedAt: null,
    createdAt: '',
    updatedAt: '',
  }));
}
