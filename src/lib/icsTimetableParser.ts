export interface ParsedTimetableEvent {
  title: string;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  dateStr?: string; // YYYY-MM-DD if non-recurring
  weekdays: number[]; // 0=Sun..6=Sat
  location?: string;
}

const ICS_DAY_MAP: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

function extractIcsTime(val: string): { dateStr?: string; timeStr: string } | null {
  const clean = val.trim();
  // Match YYYYMMDDTHHMMSS(Z?) or YYYYMMDD
  const dtMatch = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/);
  if (dtMatch) {
    const [, y, m, d, hh, mm] = dtMatch;
    return { dateStr: `${y}-${m}-${d}`, timeStr: `${hh}:${mm}` };
  }
  const dMatch = clean.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dMatch) {
    return { dateStr: `${dMatch[1]}-${dMatch[2]}-${dMatch[3]}`, timeStr: '09:00' };
  }
  return null;
}

/**
 * Deterministic iCalendar (.ics) parser for college timetables & recurring class schedules.
 */
export function parseIcsTimetable(icsText: string): ParsedTimetableEvent[] {
  const unfolded = icsText.replace(/\r\n[ \t]/g, '').replace(/\r/g, '\n');
  const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1);
  const events: ParsedTimetableEvent[] = [];

  for (const rawBlock of blocks) {
    const block = rawBlock.split(/END:VEVENT/i)[0] || '';
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);

    let summary = '';
    let dtStartRaw = '';
    let dtEndRaw = '';
    let rrule = '';
    let location = '';

    for (const line of lines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx <= 0) continue;
      const key = line.slice(0, colonIdx).split(';')[0].toUpperCase();
      const val = line.slice(colonIdx + 1).trim();
      if (key === 'SUMMARY') summary = val.replace(/\\,/g, ',').replace(/\\n/g, ' ');
      else if (key === 'DTSTART') dtStartRaw = val;
      else if (key === 'DTEND') dtEndRaw = val;
      else if (key === 'RRULE') rrule = val.toUpperCase();
      else if (key === 'LOCATION') location = val.replace(/\\,/g, ',');
    }

    if (!summary || !dtStartRaw) continue;
    const start = extractIcsTime(dtStartRaw);
    if (!start) continue;
    const end = dtEndRaw ? extractIcsTime(dtEndRaw) : null;

    const weekdays: number[] = [];
    const byDayMatch = rrule.match(/BYDAY=([A-Z,]+)/);
    if (byDayMatch) {
      for (const token of byDayMatch[1].split(',')) {
        const d = ICS_DAY_MAP[token.slice(-2)];
        if (d !== undefined && !weekdays.includes(d)) weekdays.push(d);
      }
    } else if (rrule.includes('FREQ=WEEKLY') && start.dateStr) {
      const d = new Date(`${start.dateStr}T12:00:00Z`).getUTCDay();
      weekdays.push(d);
    }

    events.push({
      title: summary,
      startTime: start.timeStr,
      endTime: end?.timeStr || start.timeStr,
      dateStr: weekdays.length === 0 ? start.dateStr : undefined,
      weekdays,
      location: location || undefined,
    });
  }

  return events;
}

export function filterTimetableEventsForDate(
  events: ParsedTimetableEvent[],
  targetDateStr: string
): ParsedTimetableEvent[] {
  const dayOfWeek = new Date(`${targetDateStr}T12:00:00Z`).getUTCDay();
  return events.filter((ev) => {
    if (ev.weekdays.length > 0) return ev.weekdays.includes(dayOfWeek);
    return ev.dateStr === targetDateStr;
  });
}
