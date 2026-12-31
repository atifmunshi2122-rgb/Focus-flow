import type { ExerciseDetectorRule } from './exerciseDetectorRegistry.ts';

export type RepPhase = 'READY' | 'DOWN' | 'BOTTOM' | 'UP' | 'REP_COMPLETE';

export interface RepStateSnapshot {
  phase: RepPhase;
  reps: number;
  holdMs: number;
  isHolding: boolean;
  lastRepAtMs: number | null;
  lastTimestampMs: number | null;
  reachedBottom: boolean;
  trackingLost: boolean;
  paused: boolean;
  romPct: number;
  primaryValue: number | null;
}

export interface RepStepResult {
  snapshot: RepStateSnapshot;
  repIncremented: boolean;
}

export class RepCountingStateMachine {
  private state: RepStateSnapshot = {
    phase: 'READY',
    reps: 0,
    holdMs: 0,
    isHolding: false,
    lastRepAtMs: null,
    lastTimestampMs: null,
    reachedBottom: false,
    trackingLost: false,
    paused: false,
    romPct: 0,
    primaryValue: null,
  };

  constructor(private rule: ExerciseDetectorRule) {}

  setRule(rule: ExerciseDetectorRule): void {
    this.rule = rule;
    this.reset(true);
  }

  getSnapshot(): RepStateSnapshot {
    return { ...this.state };
  }

  setPaused(paused: boolean): RepStateSnapshot {
    this.state.paused = paused;
    if (paused) {
      this.state.isHolding = false;
      this.state.lastTimestampMs = null;
    }
    return this.getSnapshot();
  }

  reset(resetReps = true): RepStateSnapshot {
    this.state = {
      phase: 'READY',
      reps: resetReps ? 0 : this.state.reps,
      holdMs: resetReps ? 0 : this.state.holdMs,
      isHolding: false,
      lastRepAtMs: resetReps ? null : this.state.lastRepAtMs,
      lastTimestampMs: null,
      reachedBottom: false,
      trackingLost: false,
      paused: false,
      romPct: 0,
      primaryValue: null,
    };
    return this.getSnapshot();
  }

  handleTrackingLost(): RepStateSnapshot {
    this.state.trackingLost = true;
    this.state.phase = 'READY';
    this.state.reachedBottom = false;
    this.state.isHolding = false;
    this.state.lastTimestampMs = null;
    this.state.romPct = 0;
    return this.getSnapshot();
  }

  step(primaryValue: number, romPct: number, timestampMs: number): RepStepResult {
    if (!Number.isFinite(primaryValue) || !Number.isFinite(timestampMs)) {
      return { snapshot: this.getSnapshot(), repIncremented: false };
    }
    if (this.state.paused) {
      return { snapshot: this.getSnapshot(), repIncremented: false };
    }
    // Prevent duplicate frame counting
    if (this.state.lastTimestampMs !== null && timestampMs <= this.state.lastTimestampMs) {
      return { snapshot: this.getSnapshot(), repIncremented: false };
    }

    const prevTimestampMs = this.state.lastTimestampMs;
    this.state.lastTimestampMs = timestampMs;
    this.state.trackingLost = false;
    this.state.primaryValue = primaryValue;
    this.state.romPct = romPct;

    if (this.rule.mode === 'isometric') {
      const aligned = primaryValue >= this.rule.bottomThreshold;
      this.state.isHolding = aligned;
      this.state.phase = aligned ? 'BOTTOM' : 'READY';
      if (aligned && prevTimestampMs !== null) {
        const dt = timestampMs - prevTimestampMs;
        if (dt > 0 && dt <= 1500) {
          this.state.holdMs += dt;
        }
      }
      return { snapshot: this.getSnapshot(), repIncremented: false };
    }

    let repIncremented = false;
    const {
      direction,
      enterDownThreshold,
      bottomThreshold,
      returnUpThreshold,
      hysteresis,
      cooldownMs,
    } = this.rule;

    const isEnteringDown =
      direction === 'decrease_to_bottom'
        ? primaryValue <= enterDownThreshold
        : primaryValue >= enterDownThreshold;

    const isAtBottom =
      direction === 'decrease_to_bottom'
        ? primaryValue <= bottomThreshold
        : primaryValue >= bottomThreshold;

    const isReturningUp =
      direction === 'decrease_to_bottom'
        ? primaryValue > bottomThreshold + hysteresis && primaryValue < returnUpThreshold
        : primaryValue < bottomThreshold - hysteresis && primaryValue > returnUpThreshold;

    const isAtTop =
      direction === 'decrease_to_bottom'
        ? primaryValue >= returnUpThreshold
        : primaryValue <= returnUpThreshold;

    switch (this.state.phase) {
      case 'READY':
      case 'REP_COMPLETE': {
        if (this.state.phase === 'REP_COMPLETE' && isAtTop) {
          this.state.phase = 'READY';
          this.state.reachedBottom = false;
        } else if (isEnteringDown) {
          this.state.phase = 'DOWN';
          this.state.reachedBottom = isAtBottom;
          if (isAtBottom) {
            this.state.phase = 'BOTTOM';
          }
        }
        break;
      }
      case 'DOWN': {
        if (isAtBottom) {
          this.state.phase = 'BOTTOM';
          this.state.reachedBottom = true;
        } else if (isAtTop) {
          // Incomplete rep: returned to top without reaching bottom
          this.state.phase = 'READY';
          this.state.reachedBottom = false;
        }
        break;
      }
      case 'BOTTOM': {
        if (isAtTop && this.state.reachedBottom) {
          const pastCooldown =
            this.state.lastRepAtMs === null || timestampMs - this.state.lastRepAtMs >= cooldownMs;
          if (pastCooldown) {
            this.state.reps += 1;
            this.state.lastRepAtMs = timestampMs;
            this.state.phase = 'REP_COMPLETE';
            repIncremented = true;
          } else {
            this.state.phase = 'READY';
          }
          this.state.reachedBottom = false;
        } else if (isReturningUp) {
          this.state.phase = 'UP';
        }
        break;
      }
      case 'UP': {
        if (isAtTop && this.state.reachedBottom) {
          const pastCooldown =
            this.state.lastRepAtMs === null || timestampMs - this.state.lastRepAtMs >= cooldownMs;
          if (pastCooldown) {
            this.state.reps += 1;
            this.state.lastRepAtMs = timestampMs;
            this.state.phase = 'REP_COMPLETE';
            repIncremented = true;
          } else {
            this.state.phase = 'READY';
          }
          this.state.reachedBottom = false;
        } else if (isAtBottom) {
          this.state.phase = 'BOTTOM';
        }
        break;
      }
    }

    return { snapshot: this.getSnapshot(), repIncremented };
  }
}
