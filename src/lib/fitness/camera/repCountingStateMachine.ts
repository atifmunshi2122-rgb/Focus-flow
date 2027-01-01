import type { ExerciseDetectorRule } from './exerciseDetectorRegistry.ts';

export type RepPhase = 'READY' | 'DOWN' | 'BOTTOM' | 'UP' | 'REP_COMPLETE';

export interface CompletedRepTiming {
  repNumber: number;
  startedAtMs: number;
  bottomReachedAtMs: number | null;
  completedAtMs: number;
  durationMs: number;
  eccentricMs: number | null;
  concentricMs: number | null;
  romMin: number | null;
  romMax: number | null;
  peakRomPct: number;
}

export interface CompletedHoldIntervalTiming {
  startedAtMs: number;
  endedAtMs: number;
  durationMs: number;
  avgAlignmentValue: number | null;
  interruptedBy: 'alignment_lost' | 'tracking_lost' | 'paused' | 'completed';
}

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
  completedRepTiming?: CompletedRepTiming;
  completedHoldInterval?: CompletedHoldIntervalTiming;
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

  // Phase 8 per-cycle timing & ROM tracking
  private bottomReachedAtMs: number | null = null;
  private cycleMinPrimary: number | null = null;
  private cycleMaxPrimary: number | null = null;
  private cyclePeakRomPct = 0;

  // Phase 8 isometric hold interval tracking
  private activeHoldStartMs: number | null = null;
  private activeHoldLastMs: number | null = null;
  private activeHoldValueSum = 0;
  private activeHoldValueCount = 0;

  constructor(private rule: ExerciseDetectorRule) {}

  setRule(rule: ExerciseDetectorRule): void {
    this.rule = rule;
    this.reset(true);
  }

  getSnapshot(): RepStateSnapshot {
    return { ...this.state };
  }

  private resetCycleTrackers(): void {
    this.bottomReachedAtMs = null;
    this.cycleMinPrimary = null;
    this.cycleMaxPrimary = null;
    this.cyclePeakRomPct = 0;
  }

  private updateCycleExtremes(primaryValue: number, romPct: number): void {
    this.cycleMinPrimary =
      this.cycleMinPrimary === null ? primaryValue : Math.min(this.cycleMinPrimary, primaryValue);
    this.cycleMaxPrimary =
      this.cycleMaxPrimary === null ? primaryValue : Math.max(this.cycleMaxPrimary, primaryValue);
    this.cyclePeakRomPct = Math.max(this.cyclePeakRomPct, romPct);
  }

  /**
   * Flushes an active isometric hold interval (on pause, tracking loss, alignment loss, or workout completion).
   */
  flushActiveHold(
    endedAtMs: number,
    interruptedBy: CompletedHoldIntervalTiming['interruptedBy']
  ): CompletedHoldIntervalTiming | null {
    if (this.activeHoldStartMs === null) return null;
    const endTs = Math.max(this.activeHoldStartMs, endedAtMs);
    const durationMs = Math.max(0, Math.round(endTs - this.activeHoldStartMs));
    const avgAlignmentValue =
      this.activeHoldValueCount > 0
        ? Math.round((this.activeHoldValueSum / this.activeHoldValueCount) * 10) / 10
        : null;
    const interval: CompletedHoldIntervalTiming = {
      startedAtMs: this.activeHoldStartMs,
      endedAtMs: endTs,
      durationMs,
      avgAlignmentValue,
      interruptedBy,
    };
    this.activeHoldStartMs = null;
    this.activeHoldLastMs = null;
    this.activeHoldValueSum = 0;
    this.activeHoldValueCount = 0;
    return durationMs > 0 ? interval : null;
  }

  setPaused(paused: boolean): RepStateSnapshot {
    this.state.paused = paused;
    if (paused) {
      if (this.activeHoldLastMs !== null) {
        this.flushActiveHold(this.activeHoldLastMs, 'paused');
      }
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
    this.resetCycleTrackers();
    this.activeHoldStartMs = null;
    this.activeHoldLastMs = null;
    this.activeHoldValueSum = 0;
    this.activeHoldValueCount = 0;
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
      this.resetCycleTrackers();
    }
    return this.getSnapshot();
  }

  /**
   * Helper for callers that also want to know if grace window was exceeded
   * and whether an active isometric hold interval was interrupted.
   */
  handleTrackingLostWithInterval(
    timestampMs: number,
    forceReset = false
  ): {
    snapshot: RepStateSnapshot;
    exceededGrace: boolean;
    completedHoldInterval: CompletedHoldIntervalTiming | null;
  } {
    const prevStreak = this.state.missingFrameStreak;
    const exceededGrace = forceReset || prevStreak + 1 > this.maxMissingGraceFrames;
    let completedHoldInterval: CompletedHoldIntervalTiming | null = null;
    if (exceededGrace && this.rule.mode === 'isometric') {
      completedHoldInterval = this.flushActiveHold(
        this.activeHoldLastMs ?? timestampMs,
        'tracking_lost'
      );
    }
    const snapshot = this.handleTrackingLost(forceReset);
    return { snapshot, exceededGrace, completedHoldInterval };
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
      let completedHoldInterval: CompletedHoldIntervalTiming | undefined;

      if (aligned) {
        if (this.activeHoldStartMs === null) {
          this.activeHoldStartMs = timestampMs;
          this.activeHoldValueSum = primaryValue;
          this.activeHoldValueCount = 1;
        } else {
          this.activeHoldValueSum += primaryValue;
          this.activeHoldValueCount += 1;
        }
        this.activeHoldLastMs = timestampMs;

        if (prevTimestampMs !== null) {
          const dt = timestampMs - prevTimestampMs;
          if (dt > 0 && dt <= 1500) {
            this.state.holdMs += dt;
          }
        }
      } else if (this.activeHoldStartMs !== null) {
        const flushed = this.flushActiveHold(
          this.activeHoldLastMs ?? timestampMs,
          'alignment_lost'
        );
        if (flushed) completedHoldInterval = flushed;
      }

      return {
        snapshot: this.getSnapshot(),
        repIncremented: false,
        completedHoldInterval,
      };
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
    let completedRepTiming: CompletedRepTiming | undefined;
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

    const finalizeRep = () => {
      const startMs = this.state.cycleStartMs ?? timestampMs;
      const durationMs = Math.max(0, Math.round(timestampMs - startMs));
      const eccentricMs =
        this.bottomReachedAtMs !== null
          ? Math.max(0, Math.round(this.bottomReachedAtMs - startMs))
          : null;
      const concentricMs =
        this.bottomReachedAtMs !== null
          ? Math.max(0, Math.round(timestampMs - this.bottomReachedAtMs))
          : null;

      this.state.reps += 1;
      this.state.lastRepAtMs = timestampMs;
      this.state.phase = 'REP_COMPLETE';
      repIncremented = true;
      completedRepTiming = {
        repNumber: this.state.reps,
        startedAtMs: startMs,
        bottomReachedAtMs: this.bottomReachedAtMs,
        completedAtMs: timestampMs,
        durationMs,
        eccentricMs,
        concentricMs,
        romMin: this.cycleMinPrimary,
        romMax: this.cycleMaxPrimary,
        peakRomPct: this.cyclePeakRomPct,
      };
    };

    switch (this.state.phase) {
      case 'READY':
      case 'REP_COMPLETE': {
        if (this.state.phase === 'REP_COMPLETE' && isAtTop) {
          this.state.phase = 'READY';
          this.state.reachedBottom = false;
          this.state.cycleStartMs = null;
          this.resetCycleTrackers();
        } else if (isEnteringDown) {
          this.state.phase = 'DOWN';
          this.state.cycleStartMs = timestampMs;
          this.resetCycleTrackers();
          this.updateCycleExtremes(primaryValue, romPct);
          this.state.reachedBottom = isAtBottom;
          if (isAtBottom) {
            this.state.phase = 'BOTTOM';
            this.bottomReachedAtMs = timestampMs;
          }
        }
        break;
      }
      case 'DOWN': {
        this.updateCycleExtremes(primaryValue, romPct);
        if (isAtBottom) {
          this.state.phase = 'BOTTOM';
          this.state.reachedBottom = true;
          this.bottomReachedAtMs = timestampMs;
        } else if (isAtTop) {
          // Incomplete rep: returned to top without reaching bottom
          this.state.phase = 'READY';
          this.state.reachedBottom = false;
          this.state.cycleStartMs = null;
          this.resetCycleTrackers();
          rejectedReason = 'incomplete_rom';
        }
        break;
      }
      case 'BOTTOM': {
        this.updateCycleExtremes(primaryValue, romPct);
        if (isAtBottom) {
          this.bottomReachedAtMs = timestampMs;
        }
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
            finalizeRep();
          }
          this.state.reachedBottom = false;
          this.state.cycleStartMs = null;
          this.resetCycleTrackers();
        } else if (isReturningUp) {
          this.state.phase = 'UP';
        }
        break;
      }
      case 'UP': {
        this.updateCycleExtremes(primaryValue, romPct);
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
            finalizeRep();
          }
          this.state.reachedBottom = false;
          this.state.cycleStartMs = null;
          this.resetCycleTrackers();
        } else if (isAtBottom) {
          this.state.phase = 'BOTTOM';
          this.bottomReachedAtMs = timestampMs;
        }
        break;
      }
    }

    return {
      snapshot: this.getSnapshot(),
      repIncremented,
      rejectedReason,
      completedRepTiming,
    };
  }
}
