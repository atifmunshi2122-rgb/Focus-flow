import type { LearningLectureItem, WatchedSegment } from './types.ts';

export const MAX_PLAUSIBLE_SAMPLE_GAP_MS = 5000;
export const MAX_CONTINUOUS_PROGRESS_DRIFT_SEC = 1.1;
export const VERIFIED_COMPLETION_COVERAGE_RATIO = 0.9;

/**
 * YouTube IFrame Player API states:
 * -1: unstarted, 0: ended, 1: playing, 2: paused, 3: buffering, 5: video cued
 */
export type YouTubePlayerStateCode = -1 | 0 | 1 | 2 | 3 | 5;

export interface PlaybackSample {
  videoId: string;
  playerState: YouTubePlayerStateCode;
  currentTimeSeconds: number;
  durationSeconds: number;
  wallTimeMs: number;
  isDocumentVisible: boolean;
}

export interface PlaybackTrackerSession {
  videoId: string | null;
  lastPlayingWallMs: number | null;
  lastPlayingPositionSec: number | null;
}

export function createPlaybackTrackerSession(videoId: string | null = null): PlaybackTrackerSession {
  return {
    videoId,
    lastPlayingWallMs: null,
    lastPlayingPositionSec: null,
  };
}

export function mergeWatchedSegments(
  segments: WatchedSegment[],
  durationSeconds: number
): WatchedSegment[] {
  const maxDur = Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : Infinity;
  const cleaned = segments
    .map((s) => ({
      startSecond: Math.max(0, Math.min(maxDur, s.startSecond)),
      endSecond: Math.max(0, Math.min(maxDur, s.endSecond)),
    }))
    .filter((s) => Number.isFinite(s.startSecond) && Number.isFinite(s.endSecond) && s.endSecond > s.startSecond)
    .sort((a, b) => a.startSecond - b.startSecond);

  if (cleaned.length === 0) return [];
  const merged: WatchedSegment[] = [{ ...cleaned[0] }];
  for (let i = 1; i < cleaned.length; i++) {
    const next = cleaned[i];
    const prev = merged[merged.length - 1];
    // Merge overlapping or directly adjacent (within 1s) segments
    if (next.startSecond <= prev.endSecond + 1) {
      prev.endSecond = Math.max(prev.endSecond, next.endSecond);
    } else {
      merged.push({ ...next });
    }
  }
  return merged;
}

export function computeContentCoveredSeconds(
  segments: WatchedSegment[],
  durationSeconds: number
): number {
  const merged = mergeWatchedSegments(segments, durationSeconds);
  const rawSum = merged.reduce((sum, s) => sum + (s.endSecond - s.startSecond), 0);
  const rounded = Math.round(rawSum);
  if (durationSeconds > 0) {
    return Math.min(Math.round(durationSeconds), rounded);
  }
  return rounded;
}

export interface PlaybackProgressResult {
  lecture: LearningLectureItem;
  session: PlaybackTrackerSession;
  changed: boolean;
}

/**
 * Applies one YouTube player sample to a lecture deterministically:
 * - Never tracks restricted videos.
 * - Never counts paused/buffering/ended/unstarted/hidden-tab states.
 * - Uses elapsed wall-clock time for `actualPlaybackSeconds` (rejecting large gaps).
 * - Uses continuous segment intervals for `watchedSegments` & `contentCoveredSeconds`
 *   (forward seeks, backward seeks, and replays never inflate unique coverage).
 * - Auto-completes ONLY when unique content coverage >= 90% of valid duration.
 */
export function applyPlaybackSample(
  lecture: LearningLectureItem,
  sample: PlaybackSample,
  prevSession: PlaybackTrackerSession
): PlaybackProgressResult {
  if (lecture.embedRestricted || !sample.videoId || sample.videoId !== lecture.videoId) {
    return {
      lecture,
      session: createPlaybackTrackerSession(lecture.videoId),
      changed: false,
    };
  }

  const effectiveDuration =
    lecture.durationSeconds > 0
      ? lecture.durationSeconds
      : Number.isFinite(sample.durationSeconds) && sample.durationSeconds > 0
        ? Math.floor(sample.durationSeconds)
        : 0;

  const clampedPos = Math.max(
    0,
    effectiveDuration > 0
      ? Math.min(effectiveDuration, sample.currentTimeSeconds)
      : sample.currentTimeSeconds
  );

  // Non-playing or hidden tab: reset active wall-clock & position anchors so resume/seek doesn't inflate.
  if (sample.playerState !== 1 || !sample.isDocumentVisible) {
    const posChanged = Math.abs(Math.floor(clampedPos) - lecture.lastPositionSeconds) >= 1;
    const durChanged = effectiveDuration > 0 && lecture.durationSeconds !== effectiveDuration;
    const nextLecture =
      posChanged || durChanged
        ? {
            ...lecture,
            durationSeconds: effectiveDuration,
            lastPositionSeconds: Math.floor(clampedPos),
          }
        : lecture;
    return {
      lecture: nextLecture,
      session: createPlaybackTrackerSession(lecture.videoId),
      changed: posChanged || durChanged,
    };
  }

  // Switching videos: start fresh anchor without adding elapsed time from prior video.
  if (prevSession.videoId !== lecture.videoId || prevSession.lastPlayingWallMs === null || prevSession.lastPlayingPositionSec === null) {
    const nextStatus =
      lecture.completionStatus === 'not_started' ? 'in_progress' : lecture.completionStatus;
    const changed = nextStatus !== lecture.completionStatus || effectiveDuration !== lecture.durationSeconds;
    return {
      lecture: changed
        ? {
            ...lecture,
            durationSeconds: effectiveDuration,
            lastPositionSeconds: Math.floor(clampedPos),
            completionStatus: nextStatus,
          }
        : lecture,
      session: {
        videoId: lecture.videoId,
        lastPlayingWallMs: sample.wallTimeMs,
        lastPlayingPositionSec: clampedPos,
      },
      changed,
    };
  }

  const wallGapMs = sample.wallTimeMs - prevSession.lastPlayingWallMs;
  if (wallGapMs <= 0 || wallGapMs > MAX_PLAUSIBLE_SAMPLE_GAP_MS) {
    // Reject implausible or negative wall-clock gaps; re-anchor cleanly.
    return {
      lecture,
      session: {
        videoId: lecture.videoId,
        lastPlayingWallMs: sample.wallTimeMs,
        lastPlayingPositionSec: clampedPos,
      },
      changed: false,
    };
  }

  const elapsedWallSec = wallGapMs / 1000;
  const nextActual = Math.round((lecture.actualPlaybackSeconds + elapsedWallSec) * 10) / 10;

  // Unique content coverage: only continuous forward progression within plausible playback drift.
  const posDelta = clampedPos - prevSession.lastPlayingPositionSec;
  const maxAllowedPosDelta = elapsedWallSec + MAX_CONTINUOUS_PROGRESS_DRIFT_SEC;
  let nextSegments = lecture.watchedSegments || [];
  if (posDelta > 0 && posDelta <= maxAllowedPosDelta) {
    nextSegments = mergeWatchedSegments(
      [
        ...nextSegments,
        {
          startSecond: prevSession.lastPlayingPositionSec,
          endSecond: clampedPos,
        },
      ],
      effectiveDuration
    );
  }

  const nextCovered = computeContentCoveredSeconds(nextSegments, effectiveDuration);
  const verifiedComplete =
    effectiveDuration > 0 &&
    nextCovered / effectiveDuration >= VERIFIED_COMPLETION_COVERAGE_RATIO;

  const nextStatus: LearningLectureItem['completionStatus'] =
    lecture.completionStatus === 'completed' || verifiedComplete
      ? 'completed'
      : 'in_progress';

  const nextCompletionSource =
    lecture.completionStatus === 'completed'
      ? lecture.completionSource ?? (verifiedComplete ? 'verified_playback' : 'manual')
      : verifiedComplete
        ? 'verified_playback'
        : lecture.completionSource ?? 'none';

  return {
    lecture: {
      ...lecture,
      durationSeconds: effectiveDuration,
      lastPositionSeconds: Math.floor(clampedPos),
      actualPlaybackSeconds: Math.round(nextActual),
      watchedSegments: nextSegments,
      contentCoveredSeconds: nextCovered,
      completionStatus: nextStatus,
      completionSource: nextCompletionSource,
    },
    session: {
      videoId: lecture.videoId,
      lastPlayingWallMs: sample.wallTimeMs,
      lastPlayingPositionSec: clampedPos,
    },
    changed: true,
  };
}
