/**
 * FocusFlow — Foreground-Only Hourly Progress Check-In Scheduler
 *
 * Local-first Spark-safe state machine:
 *   idle -> counting -> pending_acknowledgement -> counting (after acknowledge)
 *
 * Guarantees:
 * - Accumulates elapsed time ONLY while `document.visibilityState === 'visible'`
 *   (idle users still count as app-open foreground time).
 * - Clamps large tick deltas (sleep / suspended tab) so background time never counts.
 * - Persists `status`, `elapsedMs`, `pendingDueAt`, `lastFiredAt`, and `acknowledgedAt`
 *   on EVERY write — never erasing pending/lease metadata during periodic saves.
 * - Reloading while `pending_acknowledgement` immediately recovers and re-emits `onDue`
 *   instead of getting stuck or requiring another 60 minutes.
 * - BroadcastChannel + localStorage lease prevents duplicate popups across tabs.
 * - Zero Firestore reads, writes, or listeners.
 */

export type HourlySchedulerStatus = 'idle' | 'counting' | 'pending_acknowledgement';

export interface HourlyCheckInDueEvent {
  dueAt: number;
  intervalMs: number;
  recovered?: boolean;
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
  status: HourlySchedulerStatus;
  elapsedMs: number;
  pendingDueAt?: number;
  lastFiredAt?: number;
  acknowledgedAt?: number;
}

export const DEFAULT_HOURLY_INTERVAL_MS = 60 * 60 * 1000;
const DEFAULT_TICK_MS = 1000;
const DEFAULT_MAX_TICK_DELTA_MS = 2000;

function readTimerState(storageKey: string, maxIntervalMs: number): PersistedTimerState {
  const empty: PersistedTimerState = { version: 1, status: 'idle', elapsedMs: 0 };
  try {
    if (typeof localStorage === 'undefined') return empty;
    const raw = localStorage.getItem(storageKey);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<PersistedTimerState>;
    if (parsed.version !== 1 || typeof parsed.elapsedMs !== 'number') return empty;
    if (!Number.isFinite(parsed.elapsedMs) || parsed.elapsedMs < 0) return empty;

    const status: HourlySchedulerStatus =
      parsed.status === 'pending_acknowledgement' || parsed.status === 'counting' || parsed.status === 'idle'
        ? parsed.status
        : parsed.elapsedMs >= maxIntervalMs
          ? 'pending_acknowledgement'
          : parsed.elapsedMs > 0
            ? 'counting'
            : 'idle';

    return {
      version: 1,
      status,
      elapsedMs: Math.min(parsed.elapsedMs, maxIntervalMs),
      pendingDueAt:
        typeof parsed.pendingDueAt === 'number' && Number.isFinite(parsed.pendingDueAt)
          ? parsed.pendingDueAt
          : undefined,
      lastFiredAt:
        typeof parsed.lastFiredAt === 'number' && Number.isFinite(parsed.lastFiredAt)
          ? parsed.lastFiredAt
          : undefined,
      acknowledgedAt:
        typeof parsed.acknowledgedAt === 'number' && Number.isFinite(parsed.acknowledgedAt)
          ? parsed.acknowledgedAt
          : undefined,
    };
  } catch {
    return empty;
  }
}

function writeTimerState(storageKey: string, state: PersistedTimerState): void {
  try {
    if (typeof localStorage === 'undefined') return;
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
  private status: HourlySchedulerStatus;
  private elapsedMs: number;
  private pendingDueAt?: number;
  private lastFiredAt?: number;
  private acknowledgedAt?: number;
  private channel: BroadcastChannel | null = null;
  private intervalId: number | null = null;
  private lastTickAt = 0;
  private started = false;
  private lastPersistAt = 0;

  constructor(private readonly options: HourlyCheckInSchedulerOptions) {
    this.intervalMs = options.intervalMs ?? DEFAULT_HOURLY_INTERVAL_MS;
    this.tickMs = options.tickMs ?? DEFAULT_TICK_MS;
    this.maxTickDeltaMs = options.maxTickDeltaMs ?? DEFAULT_MAX_TICK_DELTA_MS;
    this.nowFn = options.now ?? (() => Date.now());
    const persisted = readTimerState(options.storageKey, this.intervalMs);
    this.status = persisted.status;
    this.elapsedMs = Math.min(persisted.elapsedMs, this.intervalMs);
    this.pendingDueAt = persisted.pendingDueAt;
    this.lastFiredAt = persisted.lastFiredAt;
    this.acknowledgedAt = persisted.acknowledgedAt;
    this.lastPersistAt = this.nowFn();
  }

  private persist(): void {
    writeTimerState(this.options.storageKey, {
      version: 1,
      status: this.status,
      elapsedMs: Math.max(0, this.elapsedMs),
      ...(this.pendingDueAt !== undefined ? { pendingDueAt: this.pendingDueAt } : {}),
      ...(this.lastFiredAt !== undefined ? { lastFiredAt: this.lastFiredAt } : {}),
      ...(this.acknowledgedAt !== undefined ? { acknowledgedAt: this.acknowledgedAt } : {}),
    });
  }

  start(): void {
    if (this.started || typeof document === 'undefined' || typeof window === 'undefined') return;
    this.started = true;
    this.lastTickAt = this.nowFn();
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel(`ff_hourly_bc_${this.options.storageKey}`);
        this.channel.onmessage = (ev: MessageEvent) => {
          const msg = ev.data as { type?: string; at?: number } | null;
          if (!msg || typeof msg.type !== 'string') return;
          if (msg.type === 'due') {
            this.status = 'pending_acknowledgement';
            this.pendingDueAt = typeof msg.at === 'number' ? msg.at : this.nowFn();
            this.lastFiredAt = this.pendingDueAt;
            this.elapsedMs = this.intervalMs;
            this.stopTicker();
          } else if (msg.type === 'ack') {
            this.status = 'counting';
            this.elapsedMs = 0;
            this.pendingDueAt = undefined;
            this.acknowledgedAt = typeof msg.at === 'number' ? msg.at : this.nowFn();
            this.lastTickAt = this.nowFn();
            if (document.visibilityState === 'visible') this.startTicker();
          }
        };
      } catch {
        this.channel = null;
      }
    }

    if (document.visibilityState === 'visible') {
      // Reload recovery: if a prior check-in was pending acknowledgement, re-surface it immediately!
      if (this.status === 'pending_acknowledgement' || this.elapsedMs >= this.intervalMs) {
        const dueAt = this.pendingDueAt ?? this.lastFiredAt ?? this.nowFn();
        this.status = 'pending_acknowledgement';
        this.pendingDueAt = dueAt;
        this.elapsedMs = this.intervalMs;
        this.stopTicker();
        this.persist();
        this.options.onDue({ dueAt, intervalMs: this.intervalMs, recovered: true });
      } else {
        this.status = 'counting';
        this.persist();
        this.startTicker();
      }
    }
  }

  /** Call when the user dismisses/acknowledges the hourly check-in. */
  acknowledge(): void {
    if (this.status !== 'pending_acknowledgement') return;
    const now = this.nowFn();
    this.status = 'counting';
    this.elapsedMs = 0;
    this.pendingDueAt = undefined;
    this.acknowledgedAt = now;
    this.persist();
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
    this.persist();
  }

  getStatus(): HourlySchedulerStatus {
    return this.status;
  }

  getElapsedMs(): number {
    return this.elapsedMs;
  }

  isWaitingForAcknowledge(): boolean {
    return this.status === 'pending_acknowledgement';
  }

  /** Public helper used by the internal ticker and deterministic unit tests. */
  stepTick(): void {
    this.tick();
  }

  private readonly handleVisibilityChange = (): void => {
    const now = this.nowFn();
    this.lastTickAt = now;
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      if (this.status === 'pending_acknowledgement') return;
      if (this.elapsedMs >= this.intervalMs) {
        this.triggerDue(now);
      } else {
        this.status = 'counting';
        this.startTicker();
      }
    } else {
      this.stopTicker();
      this.persist();
    }
  };

  private startTicker(): void {
    if (this.intervalId !== null || this.status === 'pending_acknowledgement' || !this.started) return;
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
    const persisted = readTimerState(this.options.storageKey, this.intervalMs);
    // Multi-tab lease guard: suppress if another tab already moved to pending_acknowledgement
    // or fired within this interval window without being acknowledged yet.
    const anotherTabAlreadyPending =
      persisted.status === 'pending_acknowledgement' &&
      persisted.pendingDueAt !== undefined &&
      persisted.pendingDueAt !== this.pendingDueAt;

    if (anotherTabAlreadyPending) {
      this.status = 'pending_acknowledgement';
      this.pendingDueAt = persisted.pendingDueAt;
      this.lastFiredAt = persisted.lastFiredAt;
      this.elapsedMs = this.intervalMs;
      this.stopTicker();
      return;
    }

    this.status = 'pending_acknowledgement';
    this.elapsedMs = this.intervalMs;
    this.pendingDueAt = now;
    this.lastFiredAt = now;
    this.stopTicker();
    this.persist();
    this.lastPersistAt = now;
    try {
      this.channel?.postMessage({ type: 'due', at: now });
    } catch {
      // ignore
    }
    this.options.onDue({ dueAt: now, intervalMs: this.intervalMs, recovered: false });
  }

  private readonly tick = (): void => {
    if (!this.started || this.status === 'pending_acknowledgement') return;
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
      this.persist();
      this.lastPersistAt = now;
    }
  };
}
