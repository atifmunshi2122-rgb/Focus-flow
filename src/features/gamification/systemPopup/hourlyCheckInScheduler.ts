/**
 * FocusFlow — Foreground-Only Hourly Progress Check-In Scheduler
 *
 * Local-first Spark-safe scheduler:
 * - Accumulates elapsed time ONLY while `document.visibilityState === 'visible'`
 *   (idle users still count as app-open foreground time).
 * - Clamps large tick deltas (sleep / suspended tab) so background time never counts.
 * - Fires `onDue` once per 60 accumulated foreground minutes and waits for `acknowledge()`.
 * - User/guest-scoped localStorage persistence written every 10s (zero Firestore writes).
 */

export interface HourlyCheckInDueEvent {
  dueAt: number;
  intervalMs: number;
}

export interface HourlyCheckInSchedulerOptions {
  /** User/guest-scoped key, e.g. ff_system_hourly_v1_<ownerKey> */
  storageKey: string;
  onDue: (event: HourlyCheckInDueEvent) => void;
  intervalMs?: number;
  tickMs?: number;
  /** Avoid counting laptop sleep / suspended-tab time as foreground use. */
  maxTickDeltaMs?: number;
  /** Optional clock provider for deterministic unit testing. */
  now?: () => number;
}

interface PersistedTimerState {
  version: 1;
  elapsedMs: number;
}

export const DEFAULT_HOURLY_INTERVAL_MS = 60 * 60 * 1000;
const DEFAULT_TICK_MS = 1000;
const DEFAULT_MAX_TICK_DELTA_MS = 2000;

function readElapsed(storageKey: string, maxIntervalMs: number): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = localStorage.getItem(storageKey);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as Partial<PersistedTimerState>;
    if (parsed.version !== 1 || typeof parsed.elapsedMs !== 'number') return 0;
    if (!Number.isFinite(parsed.elapsedMs) || parsed.elapsedMs < 0) return 0;
    return Math.min(parsed.elapsedMs, maxIntervalMs);
  } catch {
    return 0;
  }
}

function writeElapsed(storageKey: string, elapsedMs: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const state: PersistedTimerState = {
      version: 1,
      elapsedMs: Math.max(0, elapsedMs),
    };
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // Storage unavailable or full — in-memory timer still operates.
  }
}

export function getHourlyCheckInStorageKey(uid: string | null | undefined): string {
  const safe = typeof uid === 'string' && uid.trim() ? uid.trim() : 'usr_guest';
  return `ff_system_hourly_v1_${safe}`;
}

export class HourlyCheckInScheduler {
  private readonly intervalMs: number;
  private readonly tickMs: number;
  private readonly maxTickDeltaMs: number;
  private readonly nowFn: () => number;
  private elapsedMs: number;
  private intervalId: number | null = null;
  private lastTickAt = 0;
  private waitingForAcknowledge = false;
  private started = false;
  private lastPersistAt = 0;

  constructor(private readonly options: HourlyCheckInSchedulerOptions) {
    this.intervalMs = options.intervalMs ?? DEFAULT_HOURLY_INTERVAL_MS;
    this.tickMs = options.tickMs ?? DEFAULT_TICK_MS;
    this.maxTickDeltaMs = options.maxTickDeltaMs ?? DEFAULT_MAX_TICK_DELTA_MS;
    this.nowFn = options.now ?? (() => Date.now());
    this.elapsedMs = Math.min(readElapsed(options.storageKey, this.intervalMs), this.intervalMs);
    this.lastPersistAt = this.nowFn();
  }

  start(): void {
    if (this.started || typeof document === 'undefined' || typeof window === 'undefined') return;
    this.started = true;
    this.lastTickAt = this.nowFn();
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    if (document.visibilityState === 'visible') {
      if (this.elapsedMs >= this.intervalMs) {
        this.triggerDue(this.nowFn());
      } else {
        this.startTicker();
      }
    }
  }

  /** Call when the user dismisses/acknowledges the hourly check-in. */
  acknowledge(): void {
    if (!this.waitingForAcknowledge) return;
    this.waitingForAcknowledge = false;
    this.elapsedMs = 0;
    const now = this.nowFn();
    writeElapsed(this.options.storageKey, this.elapsedMs);
    this.lastPersistAt = now;
    this.lastTickAt = now;
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this.startTicker();
    }
  }

  /** Clean up on app/session owner unmount. Safe to call more than once. */
  stop(): void {
    if (!this.started) return;
    this.started = false;
    this.stopTicker();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    writeElapsed(this.options.storageKey, this.elapsedMs);
  }

  getElapsedMs(): number {
    return this.elapsedMs;
  }

  isWaitingForAcknowledge(): boolean {
    return this.waitingForAcknowledge;
  }

  /** Public helper used by the internal ticker and deterministic unit tests. */
  stepTick(): void {
    this.tick();
  }

  private readonly handleVisibilityChange = (): void => {
    const now = this.nowFn();
    this.lastTickAt = now;
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      if (this.waitingForAcknowledge) return;
      if (this.elapsedMs >= this.intervalMs) {
        this.triggerDue(now);
      } else {
        this.startTicker();
      }
    } else {
      this.stopTicker();
      writeElapsed(this.options.storageKey, this.elapsedMs);
    }
  };

  private startTicker(): void {
    if (this.intervalId !== null || this.waitingForAcknowledge || !this.started) return;
    if (typeof window === 'undefined') return;
    this.lastTickAt = this.nowFn();
    this.intervalId = window.setInterval(this.tick, this.tickMs);
  }

  private stopTicker(): void {
    if (this.intervalId === null || typeof window === 'undefined') return;
    window.clearInterval(this.intervalId);
    this.intervalId = null;
  }

  private triggerDue(now: number): void {
    this.elapsedMs = this.intervalMs;
    this.waitingForAcknowledge = true;
    this.stopTicker();
    writeElapsed(this.options.storageKey, this.elapsedMs);
    this.lastPersistAt = now;
    this.options.onDue({ dueAt: now, intervalMs: this.intervalMs });
  }

  private readonly tick = (): void => {
    if (!this.started || this.waitingForAcknowledge) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;

    const now = this.nowFn();
    const rawDelta = Math.max(0, now - this.lastTickAt);
    this.lastTickAt = now;

    // Clamp large gaps so sleep/suspended-tab time is not counted as app-open time.
    this.elapsedMs += Math.min(rawDelta, this.maxTickDeltaMs);

    if (this.elapsedMs >= this.intervalMs) {
      this.triggerDue(now);
      return;
    }

    if (now - this.lastPersistAt >= 10_000) {
      writeElapsed(this.options.storageKey, this.elapsedMs);
      this.lastPersistAt = now;
    }
  };
}
