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
  lastFiredAt?: number;
}

export const DEFAULT_HOURLY_INTERVAL_MS = 60 * 60 * 1000;
const DEFAULT_TICK_MS = 1000;
const DEFAULT_MAX_TICK_DELTA_MS = 2000;

function readTimerState(storageKey: string, maxIntervalMs: number): PersistedTimerState {
  try {
    if (typeof localStorage === 'undefined') return { version: 1, elapsedMs: 0 };
    const raw = localStorage.getItem(storageKey);
    if (!raw) return { version: 1, elapsedMs: 0 };
    const parsed = JSON.parse(raw) as Partial<PersistedTimerState>;
    if (parsed.version !== 1 || typeof parsed.elapsedMs !== 'number') {
      return { version: 1, elapsedMs: 0 };
    }
    if (!Number.isFinite(parsed.elapsedMs) || parsed.elapsedMs < 0) {
      return { version: 1, elapsedMs: 0 };
    }
    return {
      version: 1,
      elapsedMs: Math.min(parsed.elapsedMs, maxIntervalMs),
      lastFiredAt:
        typeof parsed.lastFiredAt === 'number' && Number.isFinite(parsed.lastFiredAt)
          ? parsed.lastFiredAt
          : undefined,
    };
  } catch {
    return { version: 1, elapsedMs: 0 };
  }
}

function writeElapsed(storageKey: string, elapsedMs: number, lastFiredAt?: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const state: PersistedTimerState = {
      version: 1,
      elapsedMs: Math.max(0, elapsedMs),
      ...(lastFiredAt !== undefined ? { lastFiredAt } : {}),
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
  private lastFiredAt: number;
  private channel: BroadcastChannel | null = null;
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
    const persisted = readTimerState(options.storageKey, this.intervalMs);
    this.elapsedMs = Math.min(persisted.elapsedMs, this.intervalMs);
    this.lastFiredAt = persisted.lastFiredAt ?? 0;
    this.lastPersistAt = this.nowFn();
  }

  start(): void {
    if (this.started || typeof document === 'undefined' || typeof window === 'undefined') return;
    this.started = true;
    this.lastTickAt = this.nowFn();
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    // Lightweight multi-tab coordination (no Firebase dependency; graceful fallback)
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel(`ff_hourly_bc_${this.options.storageKey}`);
        this.channel.onmessage = (ev: MessageEvent) => {
          const msg = ev.data as { type?: string; at?: number } | null;
          if (!msg || typeof msg.type !== 'string') return;
          if (msg.type === 'due' && !this.waitingForAcknowledge) {
            this.lastFiredAt = typeof msg.at === 'number' ? msg.at : this.nowFn();
            this.elapsedMs = 0;
            this.waitingForAcknowledge = true;
            this.stopTicker();
          } else if (msg.type === 'ack') {
            this.waitingForAcknowledge = false;
            this.elapsedMs = 0;
            this.lastTickAt = this.nowFn();
            if (document.visibilityState === 'visible') this.startTicker();
          }
        };
      } catch {
        this.channel = null;
      }
    }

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
    writeElapsed(this.options.storageKey, this.elapsedMs, this.lastFiredAt);
    this.lastPersistAt = now;
    this.lastTickAt = now;
    try {
      this.channel?.postMessage({ type: 'ack', at: now });
    } catch {
      // ignore closed channel
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this.startTicker();
    }
  }

  /** Clean up on app/session owner unmount. Safe to call more than once. */
  stop(): void {
    if (!this.started) return;
    this.started = false;
    this.stopTicker();
    if (this.channel) {
      try {
        this.channel.close();
      } catch {
        // ignore
      }
      this.channel = null;
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    writeElapsed(this.options.storageKey, this.elapsedMs, this.lastFiredAt);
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
    // Multi-tab lease guard: suppress if another tab fired within the same interval window
    const persisted = readTimerState(this.options.storageKey, this.intervalMs);
    if (persisted.lastFiredAt && now - persisted.lastFiredAt < Math.max(1_000, this.intervalMs * 0.5)) {
      this.elapsedMs = 0;
      this.lastFiredAt = persisted.lastFiredAt;
      this.waitingForAcknowledge = true;
      this.stopTicker();
      return;
    }
    this.elapsedMs = this.intervalMs;
    this.lastFiredAt = now;
    this.waitingForAcknowledge = true;
    this.stopTicker();
    writeElapsed(this.options.storageKey, this.elapsedMs, now);
    this.lastPersistAt = now;
    try {
      this.channel?.postMessage({ type: 'due', at: now });
    } catch {
      // ignore
    }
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
