import { isValidLandmark, type PoseLandmark } from './poseGeometry.ts';
import type { CameraExerciseId } from './exerciseDetectorRegistry.ts';

export type ReliabilityStatus =
  | 'reliable'
  | 'brief_occlusion'
  | 'tracking_lost'
  | 'unstable_landmarks'
  | 'impossible_jump';

export interface ReliabilityEvaluation {
  accepted: boolean;
  status: ReliabilityStatus;
  reason: string | null;
  angleDeltaDeg: number | null;
  angularVelocityDegPerSec: number | null;
  landmarkJitter: number;
}

/**
 * Runtime detection reliability guard.
 *
 * Detects:
 * 1. Sudden impossible joint-angle jumps (unrealistic angular velocity).
 * 2. Unstable / jittering landmark sequences.
 * 3. Distinguishes brief occlusion grace frames from true tracking loss.
 *
 * Never loosens exercise thresholds to inflate rep counts.
 */
export class DetectionReliabilityGuard {
  private lastAcceptedValue: number | null = null;
  private lastAcceptedTsMs: number | null = null;
  private prevLandmarks: PoseLandmark[] | null = null;
  private prevDeltaDir = 0;
  private oscillationStreak = 0;
  private rejectedJumpFrames = 0;
  private unstableLandmarkFrames = 0;
  private trackingInterruptions = 0;
  private inTrackingLoss = false;

  reset(): void {
    this.lastAcceptedValue = null;
    this.lastAcceptedTsMs = null;
    this.prevLandmarks = null;
    this.prevDeltaDir = 0;
    this.oscillationStreak = 0;
    this.rejectedJumpFrames = 0;
    this.unstableLandmarkFrames = 0;
    this.trackingInterruptions = 0;
    this.inTrackingLoss = false;
  }

  getStats(): {
    rejectedJumpFrames: number;
    unstableLandmarkFrames: number;
    trackingInterruptions: number;
  } {
    return {
      rejectedJumpFrames: this.rejectedJumpFrames,
      unstableLandmarkFrames: this.unstableLandmarkFrames,
      trackingInterruptions: this.trackingInterruptions,
    };
  }

  recordTrackingLoss(exceededGrace: boolean): ReliabilityEvaluation {
    if (exceededGrace && !this.inTrackingLoss) {
      this.inTrackingLoss = true;
      this.trackingInterruptions += 1;
      // Clear velocity anchor so returning from long occlusion is not falsely treated as a jump
      this.lastAcceptedValue = null;
      this.lastAcceptedTsMs = null;
    }
    return {
      accepted: false,
      status: exceededGrace ? 'tracking_lost' : 'brief_occlusion',
      reason: exceededGrace
        ? 'Tracking lost — hold or rep cycle reset'
        : 'Brief occlusion — preserving current movement progress',
      angleDeltaDeg: null,
      angularVelocityDegPerSec: null,
      landmarkJitter: 0,
    };
  }

  evaluateFrame(params: {
    exerciseId: CameraExerciseId | string;
    primaryValue: number;
    landmarks: PoseLandmark[];
    activeIndices: number[];
    timestampMs: number;
  }): ReliabilityEvaluation {
    const { exerciseId, primaryValue, landmarks, activeIndices, timestampMs } = params;

    if (!Number.isFinite(primaryValue) || !Number.isFinite(timestampMs)) {
      return {
        accepted: false,
        status: 'unstable_landmarks',
        reason: 'Invalid landmark measurement',
        angleDeltaDeg: null,
        angularVelocityDegPerSec: null,
        landmarkJitter: 1,
      };
    }

    // 1. Measure active landmark frame-to-frame displacement (jitter)
    let landmarkJitter = 0;
    if (this.prevLandmarks && activeIndices.length > 0) {
      let dispSum = 0;
      let validCount = 0;
      for (const idx of activeIndices) {
        const cur = landmarks[idx];
        const prev = this.prevLandmarks[idx];
        if (isValidLandmark(cur) && isValidLandmark(prev)) {
          dispSum += Math.hypot(cur.x - prev.x, cur.y - prev.y);
          validCount += 1;
        }
      }
      if (validCount > 0) {
        landmarkJitter = Math.round((dispSum / validCount) * 1000) / 1000;
      }
    }
    this.prevLandmarks = landmarks.map((lm) => ({ ...lm }));

    // 2. Check sudden impossible joint-angle jump
    let angleDeltaDeg: number | null = null;
    let angularVelocityDegPerSec: number | null = null;

    if (this.lastAcceptedValue !== null && this.lastAcceptedTsMs !== null) {
      const dtMs = timestampMs - this.lastAcceptedTsMs;
      const signedDelta = primaryValue - this.lastAcceptedValue;
      angleDeltaDeg = Math.round(Math.abs(signedDelta) * 10) / 10;

      // Track rapid back-and-forth oscillation (jitter signature)
      const dir = signedDelta > 6 ? 1 : signedDelta < -6 ? -1 : 0;
      if (dir !== 0 && this.prevDeltaDir !== 0 && dir !== this.prevDeltaDir && dtMs <= 220) {
        this.oscillationStreak += 1;
      } else if (dtMs > 300 || Math.abs(signedDelta) < 4) {
        this.oscillationStreak = Math.max(0, this.oscillationStreak - 1);
      }
      if (dir !== 0) {
        this.prevDeltaDir = dir;
      }

      if (dtMs > 0 && dtMs < 450) {
        angularVelocityDegPerSec = Math.round((angleDeltaDeg / (dtMs / 1000)) * 10) / 10;
        // Jumping jacks move limbs faster than strength exercises
        const maxJumpDeg = exerciseId === 'jumping_jack' ? 85 : 58;
        const maxVelocity = exerciseId === 'jumping_jack' ? 680 : 440;

        if (angleDeltaDeg > maxJumpDeg && angularVelocityDegPerSec > maxVelocity) {
          this.rejectedJumpFrames += 1;
          return {
            accepted: false,
            status: 'impossible_jump',
            reason: `Rejected sudden joint-angle jump (${angleDeltaDeg}° in ${Math.round(dtMs)}ms)`,
            angleDeltaDeg,
            angularVelocityDegPerSec,
            landmarkJitter,
          };
        }
      }
    }

    // 3. Reject severe high-frequency landmark jitter
    if (landmarkJitter > 0.16 && this.oscillationStreak >= 2) {
      this.unstableLandmarkFrames += 1;
      return {
        accepted: false,
        status: 'unstable_landmarks',
        reason: 'Unstable landmark jitter detected — waiting for steady tracking',
        angleDeltaDeg,
        angularVelocityDegPerSec,
        landmarkJitter,
      };
    }

    this.inTrackingLoss = false;
    this.lastAcceptedValue = primaryValue;
    this.lastAcceptedTsMs = timestampMs;

    return {
      accepted: true,
      status: 'reliable',
      reason: null,
      angleDeltaDeg,
      angularVelocityDegPerSec,
      landmarkJitter,
    };
  }
}
