/**
 * Digital Wellbeing 2.0 — Reliable Time-Accounting & Midnight-Splitting Engine
 * 100% deterministic, zero-AI.
 *
 * Active Tracking Policy (Documented):
 *   - Only the focused browser window's active tab counts as `active_foreground`.
 *   - Unfocused windows, minimized windows, system idle (>= idleThresholdSec),
 *     or screen-locked states are classified as `idle_or_unfocused` and excluded
 *     from active domain time.
 *   - Background tabs are never counted as active browser time.
 */

export type TrackingActivityState =
  | 'active_foreground'
  | 'browser_foreground'
  | 'background_tab'
  | 'browser_background_tab'
  | 'desktop_foreground_app'
  | 'browser_media_audible'
  | 'idle'
  | 'idle_or_unfocused'
  | 'system_locked'
  | 'system_sleep'
  | 'tracking_paused'
  | 'unknown_unobserved'
  | 'unsupported';

export interface PersistentTrackingSession {
  sessionId: string;
  deviceId: string;
  tabId: number | null;
  domain: string;
  category: string;
  sessionStartMs: number;
  lastAccountedMs: number;
  lastMonotonicMs: number | null;
  currentDateStr: string;
  trackingState: TrackingActivityState;
}

export interface MidnightSplitSegment {
  dateStr: string;
  hourOfDay: number;
  startMs: number;
  endMs: number;
  durationSeconds: number;
}

export interface TimeAccountingResult {
  segments: MidnightSplitSegment[];
  totalSeconds: number;
  clockSkewClamped: boolean;
  excludedAsIdle: boolean;
  nextLastAccountedMs: number;
}

export interface RecoveryJournalEntry {
  journalId: string;
  dateStr: string;
  domain: string;
  category: string;
  hourOfDay: number;
  seconds: number;
  visitsDelta: number;
  createdAtMs: number;
  committed: boolean;
}

/**
 * Formats an epoch millisecond timestamp into YYYY-MM-DD in the given IANA timezone.
 */
export function getLocalDateStrInTimezone(epochMs: number, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(epochMs));
    const y = parts.find((p) => p.type === 'year')?.value || '1970';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}-${m}-${d}`;
  } catch {
    const dt = new Date(epochMs);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }
}

/**
 * Extracts local hour (0–23) for an epoch timestamp in the given IANA timezone.
 */
export function getLocalHourInTimezone(epochMs: number, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(epochMs));
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    return Number.isFinite(h) ? Math.max(0, Math.min(23, h % 24)) : 0;
  } catch {
    return new Date(epochMs).getHours();
  }
}

/**
 * Finds the exact epoch millisecond of the next local midnight boundary after `epochMs`
 * in `timeZone` using binary search (safe across DST transitions and timezone offsets).
 */
function findNextLocalBoundaryMs(epochMs: number, timeZone: string, maxEndMs: number): number {
  const startDate = getLocalDateStrInTimezone(epochMs, timeZone);
  const startHour = getLocalHourInTimezone(epochMs, timeZone);

  // Step forward in up to 1-hour increments to find the first hour/day boundary
  const stepEnd = Math.min(maxEndMs, epochMs + 3600_000);
  if (
    getLocalDateStrInTimezone(stepEnd, timeZone) === startDate &&
    getLocalHourInTimezone(stepEnd, timeZone) === startHour
  ) {
    return stepEnd;
  }

  // Binary search to exact second boundary where hour or local date flips
  let lo = epochMs;
  let hi = stepEnd;
  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2);
    const sameDate = getLocalDateStrInTimezone(mid, timeZone) === startDate;
    const sameHour = getLocalHourInTimezone(mid, timeZone) === startHour;
    if (sameDate && sameHour) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return hi;
}

/**
 * Splits a `[startMs, endMs]` interval across local midnight and hourly boundaries
 * in `timeZone` so hourly charts and daily rollups never bleed across midnight.
 * Never silently discards valid long intervals (splits up to 72 hours cleanly).
 */
export function splitIntervalByLocalDateAndHour(
  startMs: number,
  endMs: number,
  timeZone = 'Asia/Kolkata'
): MidnightSplitSegment[] {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return [];
  }

  // Cap single un-flushed interval at 72h to guard against extreme RTC jumps
  const cappedEndMs = Math.min(endMs, startMs + 72 * 3600_000);
  const segments: MidnightSplitSegment[] = [];
  let cursor = startMs;

  let guard = 0;
  while (cursor < cappedEndMs && guard < 200) {
    guard++;
    const dateStr = getLocalDateStrInTimezone(cursor, timeZone);
    const hourOfDay = getLocalHourInTimezone(cursor, timeZone);
    const boundary = findNextLocalBoundaryMs(cursor, timeZone, cappedEndMs);
    const nextCursor = Math.max(boundary, cursor + 1000);
    const sliceEnd = Math.min(nextCursor, cappedEndMs);
    const durationSeconds = Math.round((sliceEnd - cursor) / 1000);

    if (durationSeconds > 0) {
      const prev = segments[segments.length - 1];
      if (prev && prev.dateStr === dateStr && prev.hourOfDay === hourOfDay) {
        prev.endMs = sliceEnd;
        prev.durationSeconds += durationSeconds;
      } else {
        segments.push({
          dateStr,
          hourOfDay,
          startMs: cursor,
          endMs: sliceEnd,
          durationSeconds,
        });
      }
    }
    cursor = sliceEnd;
  }

  return segments;
}

/**
 * Accounts elapsed time for a tracking session using monotonic clock when available,
 * falling back cleanly to persisted wall-clock timestamps after service-worker restart.
 */
export function accountElapsedInterval(params: {
  lastAccountedMs: number;
  nowWallMs: number;
  lastMonotonicMs?: number | null;
  nowMonotonicMs?: number | null;
  trackingState: TrackingActivityState;
  timeZone?: string;
}): TimeAccountingResult {
  const {
    lastAccountedMs,
    nowWallMs,
    lastMonotonicMs = null,
    nowMonotonicMs = null,
    trackingState,
    timeZone = 'Asia/Kolkata',
  } = params;

  const isForegroundActive =
    trackingState === 'active_foreground' ||
    trackingState === 'browser_foreground' ||
    trackingState === 'desktop_foreground_app';

  if (!isForegroundActive) {
    const isGenuineIdleOrSleep =
      trackingState === 'idle' ||
      trackingState === 'idle_or_unfocused' ||
      trackingState === 'system_locked' ||
      trackingState === 'system_sleep';
    return {
      segments: [],
      totalSeconds: 0,
      clockSkewClamped: false,
      excludedAsIdle: isGenuineIdleOrSleep,
      nextLastAccountedMs: nowWallMs,
    };
  }

  let effectiveStartMs = lastAccountedMs;
  let effectiveEndMs = nowWallMs;
  let clockSkewClamped = false;

  // Prefer monotonic elapsed delta when both monotonic readings belong to the same process
  if (
    typeof lastMonotonicMs === 'number' &&
    typeof nowMonotonicMs === 'number' &&
    Number.isFinite(lastMonotonicMs) &&
    Number.isFinite(nowMonotonicMs) &&
    nowMonotonicMs >= lastMonotonicMs
  ) {
    const monoDeltaMs = nowMonotonicMs - lastMonotonicMs;
    const wallDeltaMs = nowWallMs - lastAccountedMs;
    // If system clock jumped backwards or skewed by > 60s vs monotonic clock, trust monotonic delta
    if (wallDeltaMs < 0 || Math.abs(wallDeltaMs - monoDeltaMs) > 60_000) {
      clockSkewClamped = true;
      effectiveStartMs = nowWallMs - monoDeltaMs;
      effectiveEndMs = nowWallMs;
    }
  } else if (nowWallMs < lastAccountedMs) {
    // Wall clock jumped backward with no monotonic reference -> prevent negative duration
    return {
      segments: [],
      totalSeconds: 0,
      clockSkewClamped: true,
      excludedAsIdle: false,
      nextLastAccountedMs: nowWallMs,
    };
  }

  const segments = splitIntervalByLocalDateAndHour(effectiveStartMs, effectiveEndMs, timeZone);
  const totalSeconds = segments.reduce((sum, s) => sum + s.durationSeconds, 0);

  return {
    segments,
    totalSeconds,
    clockSkewClamped,
    excludedAsIdle: false,
    nextLastAccountedMs: nowWallMs,
  };
}

/**
 * Replays uncommitted recovery journal entries idempotently into a daily domain map.
 * Entries already committed are skipped to prevent duplicate accounting.
 */
export function replayRecoveryJournal(
  journal: RecoveryJournalEntry[],
  existingAppliedIds: Set<string>
): {
  unappliedEntries: RecoveryJournalEntry[];
  appliedIds: string[];
} {
  const unappliedEntries: RecoveryJournalEntry[] = [];
  const appliedIds: string[] = [];

  for (const entry of journal) {
    if (!entry || !entry.journalId || entry.committed || existingAppliedIds.has(entry.journalId)) {
      continue;
    }
    if (typeof entry.seconds !== 'number' || entry.seconds < 0 || !entry.domain || !entry.dateStr) {
      continue;
    }
    unappliedEntries.push(entry);
    appliedIds.push(entry.journalId);
  }

  return { unappliedEntries, appliedIds };
}

export type TimelineSource = 'focus_timer' | 'browser_domain' | 'desktop_app' | 'media_playback';
export type TimelineCategory = 'study' | 'productivity' | 'distraction' | 'neutral' | 'idle' | 'unknown';

export interface TimelineIntervalInput {
  startMs: number;
  endMs: number;
  source: TimelineSource;
  category: TimelineCategory;
}

export interface ReconciledTimelineTotals {
  unionObservedSeconds: number;
  byCategorySeconds: Record<TimelineCategory, number>;
  focusTimerDeclaredSeconds: number;
  observedBrowserDomainSeconds: number;
  observedDesktopAppSeconds: number;
}

const CATEGORY_PRECEDENCE: Record<TimelineCategory, number> = {
  distraction: 5,
  study: 4,
  productivity: 3,
  neutral: 2,
  idle: 1,
  unknown: 0,
};

/**
 * Reconciles overlapping Focus Timer, Browser Domain, and Desktop App intervals
 * onto a single non-overlapping timeline (G1 / K6).
 * Total classified duration NEVER exceeds the union of observed intervals.
 */
export function reconcileNonOverlappingIntervals(
  intervals: TimelineIntervalInput[]
): ReconciledTimelineTotals {
  const valid = intervals.filter(
    (iv) => Number.isFinite(iv.startMs) && Number.isFinite(iv.endMs) && iv.endMs > iv.startMs
  );

  const focusTimerDeclaredSeconds = valid
    .filter((iv) => iv.source === 'focus_timer')
    .reduce((sum, iv) => sum + Math.round((iv.endMs - iv.startMs) / 1000), 0);
  const observedBrowserDomainSeconds = valid
    .filter((iv) => iv.source === 'browser_domain')
    .reduce((sum, iv) => sum + Math.round((iv.endMs - iv.startMs) / 1000), 0);
  const observedDesktopAppSeconds = valid
    .filter((iv) => iv.source === 'desktop_app')
    .reduce((sum, iv) => sum + Math.round((iv.endMs - iv.startMs) / 1000), 0);

  const byCategorySeconds: Record<TimelineCategory, number> = {
    study: 0,
    productivity: 0,
    distraction: 0,
    neutral: 0,
    idle: 0,
    unknown: 0,
  };

  if (valid.length === 0) {
    return {
      unionObservedSeconds: 0,
      byCategorySeconds,
      focusTimerDeclaredSeconds,
      observedBrowserDomainSeconds,
      observedDesktopAppSeconds,
    };
  }

  const points = Array.from(new Set(valid.flatMap((iv) => [iv.startMs, iv.endMs]))).sort((a, b) => a - b);
  let unionObservedMs = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const segStart = points[i];
    const segEnd = points[i + 1];
    if (segEnd <= segStart) continue;
    const covering = valid.filter((iv) => iv.startMs <= segStart && iv.endMs >= segEnd);
    if (covering.length === 0) continue;

    const segMs = segEnd - segStart;
    unionObservedMs += segMs;

    let winner = covering[0];
    for (const candidate of covering.slice(1)) {
      if (CATEGORY_PRECEDENCE[candidate.category] > CATEGORY_PRECEDENCE[winner.category]) {
        winner = candidate;
      }
    }
    byCategorySeconds[winner.category] += Math.round(segMs / 1000);
  }

  return {
    unionObservedSeconds: Math.round(unionObservedMs / 1000),
    byCategorySeconds,
    focusTimerDeclaredSeconds,
    observedBrowserDomainSeconds,
    observedDesktopAppSeconds,
  };
}
