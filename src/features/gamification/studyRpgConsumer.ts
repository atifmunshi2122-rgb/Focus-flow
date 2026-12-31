/**
 * Study RPG Consumer Adapter
 * Connects VerifiedProgressionEvents to Study RPG's existing server-authoritative
 * XP reward endpoint (`api.awardXP`) while maintaining local idempotency tracking
 * for offline/retry isolation and guest mode compatibility.
 */

import type { AwardXPRequest, AwardXPResponse } from './types.ts';
import type { ConsumerDispatchResult, VerifiedProgressionEvent } from './progressionEvents.ts';
import { STREAK_REWARDS } from './reward-config.ts';

const STUDY_RPG_PROCESSED_PREFIX = 'ff_study_rpg_processed_events_v1_';
const MAX_LOCAL_LEDGER = 500;

export function isStudyRpgEventProcessed(uid: string, eventId: string): boolean {
  return loadLocalProcessedLedger(uid.trim() || 'usr_guest').includes(eventId);
}

function loadLocalProcessedLedger(uid: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${STUDY_RPG_PROCESSED_PREFIX}${uid}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveLocalProcessedLedger(uid: string, ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${STUDY_RPG_PROCESSED_PREFIX}${uid}`,
      JSON.stringify(ids.slice(0, MAX_LOCAL_LEDGER))
    );
  } catch {
    // ignore storage quota issues
  }
}

export function mapProgressionEventToStudyRpgAward(
  event: VerifiedProgressionEvent
): AwardXPRequest | null {
  const progressionEpoch =
    typeof event.progressionEpoch === 'number' &&
    Number.isInteger(event.progressionEpoch) &&
    event.progressionEpoch >= 1
      ? event.progressionEpoch
      : 1;
  switch (event.eventType) {
    case 'STUDY_TOPIC_COMPLETED':
      return {
        eventId: `topic_${event.sourceRecordId}`,
        source: 'topic_completion',
        sourceId: event.sourceRecordId,
        progressionEpoch,
      };
    case 'FOCUS_SESSION_COMPLETED': {
      const mins = Number(event.evidence.durationMinutes || 0);
      if (mins < 5) return null;
      return {
        eventId: `focus_${event.sourceRecordId}`,
        source: 'focus_session',
        sourceId: event.sourceRecordId,
        progressionEpoch,
      };
    }
    case 'TASK_COMPLETED':
      return {
        eventId: `task_${event.sourceRecordId}`,
        source: 'task_completion',
        sourceId: event.sourceRecordId,
        progressionEpoch,
      };
    case 'STUDY_STREAK_MILESTONE': {
      const days = Number(event.evidence.streakDays || 0);
      if (!Number.isFinite(days) || days <= 0 || !(days in STREAK_REWARDS)) return null;
      return {
        eventId: `streak_${event.ownerUid}_${days}`,
        source: 'streak',
        sourceId: String(days),
        progressionEpoch,
      };
    }
    case 'STUDY_TOPIC_REOPENED':
    case 'STUDY_REVISION_COMPLETED':
    case 'STUDY_GOAL_COMPLETED':
    case 'STUDY_SESSION_COMPLETED':
    case 'HABIT_COMPLETED':
      // Revisions, goals & habits are reflected deterministically via real-data compute / Unified branch;
      // reopening a topic must never grant negative or duplicate XP.
      return null;
    default:
      return null;
  }
}

/**
 * Processes a VerifiedProgressionEvent for Study RPG using the provided awardXP function.
 * Rejects duplicate events locally and respects server-authoritative alreadyAwarded responses.
 */
export async function processStudyRpgProgressionEvent(
  event: VerifiedProgressionEvent,
  awardXPFn: (req: AwardXPRequest) => Promise<AwardXPResponse | null>
): Promise<ConsumerDispatchResult<AwardXPResponse>> {
  const uid = event.ownerUid.trim();
  const ledger = loadLocalProcessedLedger(uid);

  // Never emit negative XP or rewards when reopening a completed topic
  if (event.eventType === 'STUDY_TOPIC_REOPENED') {
    return {
      ok: true,
      awarded: false,
      duplicate: false,
      reason: 'topic_reopened_no_reward',
    };
  }

  // Independent Study RPG consumer idempotency check
  if (ledger.includes(event.eventId)) {
    return {
      ok: true,
      awarded: false,
      duplicate: true,
      reason: 'already_processed_by_study_rpg',
    };
  }

  const req = mapProgressionEventToStudyRpgAward(event);
  if (!req) {
    // Valid event without a direct server /gamification/award RPC call (e.g. revision/goal sync)
    saveLocalProcessedLedger(uid, [event.eventId, ...ledger]);
    return {
      ok: true,
      awarded: false,
      duplicate: false,
      reason: 'computed_via_real_data_sync',
    };
  }

  // Guest mode keeps local calculation without hitting authenticated backend XP mutation
  if (uid.startsWith('usr_guest') || uid.startsWith('gst_') || uid === 'guest') {
    saveLocalProcessedLedger(uid, [event.eventId, ...ledger]);
    return {
      ok: true,
      awarded: false,
      duplicate: false,
      reason: 'guest_local_only',
    };
  }

  const res = await awardXPFn(req);
  if (!res) {
    return {
      ok: false,
      awarded: false,
      duplicate: false,
      reason: 'award_xp_request_failed',
      error: 'Study RPG XP award request failed and was not marked completed.',
    };
  }

  if (res.staleEpoch || res.status === 'stale_epoch') {
    return {
      ok: true,
      awarded: false,
      duplicate: false,
      reason: 'stale_epoch',
      data: res,
    };
  }

  if (res.alreadyAwarded) {
    saveLocalProcessedLedger(uid, [event.eventId, ...ledger]);
    return {
      ok: true,
      awarded: false,
      duplicate: true,
      reason: 'already_awarded_server',
      data: res,
    };
  }

  if (res.awarded) {
    saveLocalProcessedLedger(uid, [event.eventId, ...ledger]);
    return {
      ok: true,
      awarded: true,
      duplicate: false,
      data: res,
    };
  }

  // Study streaks tracked across Habits / Study OS are already reflected in real-data Study RPG compute
  // even when server focus-session-only streak hasn't hit the threshold.
  if (event.eventType === 'STUDY_STREAK_MILESTONE') {
    saveLocalProcessedLedger(uid, [event.eventId, ...ledger]);
    return {
      ok: true,
      awarded: false,
      duplicate: false,
      reason: 'streak_tracked_via_real_data_sync',
      data: res,
    };
  }

  return {
    ok: false,
    awarded: false,
    duplicate: false,
    reason: 'server_rejected_unverified',
    error: 'Server rejected Study RPG XP reward (unverified source state).',
    data: res,
  };
}
