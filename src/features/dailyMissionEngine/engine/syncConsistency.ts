/**
 * FocusFlow Life OS — Multi-Device Consistency & Monotonic Sync Helpers
 *
 * Prevents stale caches or delayed out-of-order responses from overwriting newer
 * authoritative server state, and deduplicates completion/reward events across devices.
 */

import type { DailyMission } from '../types/mission.types.ts';

export interface SyncedMissionEnvelope {
  mission: DailyMission;
  /** Monotonic version integer or source updatedAt epoch ms. */
  sourceUpdatedAtMs: number;
  syncVersion: number;
  fingerprint: string;
}

function parseTimeMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function buildMissionRevisionFingerprint(mission: DailyMission): string {
  return [
    mission.sourceType,
    mission.sourceId,
    mission.sourceSubId ?? '',
    mission.status,
    mission.dueDate ?? '',
    mission.completedAt ?? '',
    mission.progress.current,
    mission.progress.target,
    mission.updatedAt ?? '',
  ].join('|');
}

export function toSyncedEnvelope(
  mission: DailyMission,
  syncVersion = 1
): SyncedMissionEnvelope {
  return {
    mission,
    sourceUpdatedAtMs: parseTimeMs(mission.updatedAt),
    syncVersion: Math.max(1, Math.round(syncVersion)),
    fingerprint: buildMissionRevisionFingerprint(mission),
  };
}

/**
 * Monotonic multi-device merge rule:
 * - Newer `sourceUpdatedAtMs` ALWAYS wins (prevents stale cache overwriting server state).
 * - When timestamps tie, higher `syncVersion` wins.
 * - When both tie and one side is authoritatively completed while the other is not,
 *   the confirmed completion wins so a lagging device cannot erase completed work.
 */
export function mergeSourceStateMonotonic(params: {
  current: SyncedMissionEnvelope;
  incoming: SyncedMissionEnvelope;
}): {
  winner: SyncedMissionEnvelope;
  appliedIncoming: boolean;
  reason: string;
} {
  const { current, incoming } = params;

  if (incoming.sourceUpdatedAtMs > current.sourceUpdatedAtMs) {
    return {
      winner: incoming,
      appliedIncoming: true,
      reason: 'Incoming state has a newer authoritative timestamp.',
    };
  }
  if (incoming.sourceUpdatedAtMs < current.sourceUpdatedAtMs) {
    return {
      winner: current,
      appliedIncoming: false,
      reason: 'Ignored delayed/stale update older than current server state.',
    };
  }
  if (incoming.syncVersion > current.syncVersion) {
    return {
      winner: incoming,
      appliedIncoming: true,
      reason: 'Incoming state has a higher sync version.',
    };
  }
  if (incoming.syncVersion < current.syncVersion) {
    return {
      winner: current,
      appliedIncoming: false,
      reason: 'Ignored lower sync version update.',
    };
  }
  if (incoming.mission.status === 'completed' && current.mission.status !== 'completed') {
    return {
      winner: incoming,
      appliedIncoming: true,
      reason: 'Preserved authoritative completion on equal timestamp.',
    };
  }
  return {
    winner: current,
    appliedIncoming: false,
    reason: 'States are identical or current state retained.',
  };
}

/**
 * Deduplicates completion / XP reward event keys deterministically across retries
 * and concurrent multi-device callbacks.
 */
export function registerIdempotentEventKey(
  processedKeys: Set<string>,
  eventKey: string
): { accepted: boolean; duplicate: boolean } {
  if (processedKeys.has(eventKey)) {
    return { accepted: false, duplicate: true };
  }
  processedKeys.add(eventKey);
  return { accepted: true, duplicate: false };
}

/**
 * Verifies no duplicate source mission keys were produced between generation passes.
 */
export function detectDuplicateGenerationKeys(
  missions: readonly DailyMission[]
): string[] {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const m of missions) {
    const key = `${m.sourceType}:${m.sourceId}:${m.sourceSubId ?? ''}`;
    if (seen.has(key)) duplicates.push(key);
    else seen.add(key);
  }
  return duplicates;
}
