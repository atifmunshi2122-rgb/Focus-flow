import type { ExerciseDetectorRule } from './exerciseDetectorRegistry.ts';

export type RepPhase = 'READY' | 'DOWN' | 'BOTTOM' | 'UP' | 'REP_COMPLETE';

export interface RepStateSnapshot {
  phase: RepPhase;
  reps: number;
  holdMs: number;
  isHolding: boolean;
  lastRepAtMs: number | null;
  lastTimestampMs: number | null;
  cycleStartMs: number | null;
  reachedBottom: boolean;
  trackingLost: boolean;
  missingFrameStreak: number;
  calibratedBaseline: number | null;
  paused: boolean;
  romPct: number;
  primaryValue: number | null;
}

export interface RepStepResult {
  snapshot: RepStateSnapshot;
  repIncremented: boolean;
  rejectedReason?: 'too_fast' | 'incomplete_rom' | 'cooldown';
}

export class RepCountingStateMachine {
  private state: RepStateSnapshot = {
    phase: 'READY',
    reps: 0,
    holdMs: 0,
    isHolding: false,
    lastRepAtMs: null,
    lastTimestampMs: null,
    cycleStartMs: null,
    reachedBottom: false,
    trackingLost: false,
    missingFrameStreak: 0,
    calibratedBaseline: null,
    paused: false,
    romPct: 0,
    primaryValue: null,
  };
  private baselineSamples: number[] = [];
  private readonly maxMissingGraceFrames = 4;
  private readonly minCycleDurationMs = 380;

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

  setCalibratedBaseline(baseline: number | null): void {
    this.state.calibratedBaseline =
      baseline !== null && Number.isFinite(baseline) ? baseline : null;
    if (baseline === null) {
      this.baselineSamples = [];
    }
  }

  reset(resetReps = true): RepStateSnapshot {
    this.state = {
      phase: 'READY',
      reps: resetReps ? 0 : this.state.reps,
      holdMs: resetReps ? 0 : this.state.holdMs,
      isHolding: false,
      lastRepAtMs: resetReps ? null : this.state.lastRepAtMs,
      lastTimestampMs: null,
      cycleStartMs: null,
      reachedBottom: false,
      trackingLost: false,
      missingFrameStreak: 0,
      calibratedBaseline: resetReps ? null : this.state.calibratedBaseline,
      paused: false,
      romPct: 0,
      primaryValue: null,
    };
    if (resetReps) {
      this.baselineSamples = [];
    }
    return this.getSnapshot();
  }

  /**
   * Tolerates brief single-frame occlusions (up to `maxMissingGraceFrames`)
   * before resetting an in-progress rep cycle.
   */
  handleTrackingLost(forceReset = false): RepStateSnapshot {
    this.state.trackingLost = true;
    this.state.isHolding = false;
    this.state.lastTimestampMs = null;
    this.state.missingFrameStreak += 1;
    if (forceReset || this.state.missingFrameStreak > this.maxMissingGraceFrames) {
      this.state.phase = 'READY';
      this.state.reachedBottom = false;
      this.state.cycleStartMs = null;
      this.state.romPct = 0;
    }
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
    this.state.missingFrameStreak = 0;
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

    // Exercise-specific baseline calibration while user is in starting READY posture
    if (this.state.phase === 'READY' && this.state.calibratedBaseline === null) {
      const nearStart =
        this.rule.direction === 'decrease_to_bottom'
          ? primaryValue >= this.rule.enterDownThreshold
          : primaryValue <= this.rule.enterDownThreshold;
      if (nearStart) {
        this.baselineSamples.push(primaryValue);
        if (this.baselineSamples.length >= 4) {
          const avg =
            this.baselineSamples.reduce((s, v) => s + v, 0) / this.baselineSamples.length;
          this.state.calibratedBaseline = Math.round(avg * 10) / 10;
        }
      }
    }

    let repIncremented = false;
    let rejectedReason: RepStepResult['rejectedReason'];
    const {
      direction,
      enterDownThreshold,
      bottomThreshold,
      returnUpThreshold,
      hysteresis,
      cooldownMs,
    } = this.rule;

    // Safely adapt returnUpThreshold to calibrated starting posture (clamped so ROM remains >= 28 units)
    const effectiveReturnUp = (() => {
      if (this.state.calibratedBaseline === null) return returnUpThreshold;
      if (direction === 'decrease_to_bottom') {
        const adapted = Math.min(returnUpThreshold, this.state.calibratedBaseline - 6);
        return Math.max(bottomThreshold + 28, adapted);
      }
      const adapted = Math.max(returnUpThreshold, this.state.calibratedBaseline + 6);
      return Math.min(bottomThreshold - 28, adapted);
    })();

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
        ? primaryValue > bottomThreshold + hysteresis && primaryValue < effectiveReturnUp
        : primaryValue < bottomThreshold - hysteresis && primaryValue > effectiveReturnUp;

    const isAtTop =
      direction === 'decrease_to_bottom'
        ? primaryValue >= effectiveReturnUp
        : primaryValue <= effectiveReturnUp;

    switch (this.state.phase) {
      case 'READY':
      case 'REP_COMPLETE': {
        if (this.state.phase === 'REP_COMPLETE' && isAtTop) {
          this.state.phase = 'READY';
          this.state.reachedBottom = false;
          this.state.cycleStartMs = null;
        } else if (isEnteringDown) {
          this.state.phase = 'DOWN';
          this.state.cycleStartMs = timestampMs;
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
          this.state.cycleStartMs = null;
          rejectedReason = 'incomplete_rom';
        }
        break;
      }
      case 'BOTTOM': {
        if (isAtTop && this.state.reachedBottom) {
          const pastCooldown =
            this.state.lastRepAtMs === null || timestampMs - this.state.lastRepAtMs >= cooldownMs;
          const longEnough =
            this.state.cycleStartMs === null ||
            timestampMs - this.state.cycleStartMs >= this.minCycleDurationMs;
          if (!pastCooldown) {
            this.state.phase = 'READY';
            rejectedReason = 'cooldown';
          } else if (!longEnough) {
            this.state.phase = 'READY';
            rejectedReason = 'too_fast';
          } else {
            this.state.reps += 1;
            this.state.lastRepAtMs = timestampMs;
            this.state.phase = 'REP_COMPLETE';
            repIncremented = true;
          }
          this.state.reachedBottom = false;
          this.state.cycleStartMs = null;
        } else if (isReturningUp) {
          this.state.phase = 'UP';
        }
        break;
      }
      case 'UP': {
        if (isAtTop && this.state.reachedBottom) {
          const pastCooldown =
            this.state.lastRepAtMs === null || timestampMs - this.state.lastRepAtMs >= cooldownMs;
          const longEnough =
            this.state.cycleStartMs === null ||
            timestampMs - this.state.cycleStartMs >= this.minCycleDurationMs;
          if (!pastCooldown) {
            this.state.phase = 'READY';
            rejectedReason = 'cooldown';
          } else if (!longEnough) {
            this.state.phase = 'READY';
            rejectedReason = 'too_fast';
          } else {
            this.state.reps += 1;
            this.state.lastRepAtMs = timestampMs;
            this.state.phase = 'REP_COMPLETE';
            repIncremented = true;
          }
          this.state.reachedBottom = false;
          this.state.cycleStartMs = null;
        } else if (isAtBottom) {
          this.state.phase = 'BOTTOM';
        }
        break;
      }
    }

    return { snapshot: this.getSnapshot(), repIncremented, rejectedReason };
  }
}
