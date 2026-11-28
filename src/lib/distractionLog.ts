export type DistractionReason = 'Phone' | 'Tab Switch' | 'Thought' | 'Noise' | 'Other';

export interface DistractionEvent {
  id: string;
  date: string; // YYYY-MM-DD
  timestamp: string; // ISO
  reason: DistractionReason;
  taskTitle?: string;
}

const STORAGE_PREFIX = 'ff_distraction_log_v1_';

function getKey(uid?: string | null): string {
  return `${STORAGE_PREFIX}${uid || 'guest'}`;
}

export function loadDistractionEvents(uid?: string | null): DistractionEvent[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function logDistractionEvent(
  uid: string | null | undefined,
  event: Omit<DistractionEvent, 'id' | 'timestamp'>
): DistractionEvent[] {
  const list = loadDistractionEvents(uid);
  const next: DistractionEvent = {
    ...event,
    id: `dist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
  };
  const updated = [next, ...list].slice(0, 500);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(getKey(uid), JSON.stringify(updated));
    } catch {
      // ignore storage quota errors
    }
  }
  return updated;
}

export function clearDistractionEvents(uid?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getKey(uid));
  } catch {
    // ignore
  }
}

export function summarizeDistractions(events: DistractionEvent[], todayStr: string) {
  const todayCount = events.filter((e) => e.date === todayStr).length;
  const last7Cutoff = new Date(todayStr + 'T00:00:00Z');
  last7Cutoff.setUTCDate(last7Cutoff.getUTCDate() - 6);
  const cutoffIso = last7Cutoff.toISOString().slice(0, 10);

  const last7 = events.filter((e) => e.date >= cutoffIso);
  const byReason: Record<DistractionReason, number> = {
    Phone: 0,
    'Tab Switch': 0,
    Thought: 0,
    Noise: 0,
    Other: 0,
  };
  for (const ev of last7) {
    if (ev.reason in byReason) {
      byReason[ev.reason]++;
    } else {
      byReason.Other++;
    }
  }

  const ranked = (Object.entries(byReason) as Array<[DistractionReason, number]>)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);

  return {
    todayCount,
    last7Count: last7.length,
    topReason: ranked[0]?.[0] || null,
    rankedReasons: ranked,
  };
}
