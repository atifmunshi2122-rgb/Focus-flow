/**
 * Unified Verified Progression Event Architecture
 * Connects Study RPG (Academic Progression) and Hunter System (Hunter & Academic Profile)
 * through a single validated, deterministic, idempotent event contract.
 *
 * Guarantees:
 * - Zero new Firestore collections or automatic listeners (Firebase Spark compliant).
 * - Independent per-consumer idempotency ledgers.
 * - Persistence-before-reward: events are emitted only after source records persist.
 * - Partial failure isolation: failure in one consumer never blocks or corrupts the other.
 */

export type ProgressionEventType =
  | 'STUDY_TOPIC_COMPLETED'
  | 'STUDY_TOPIC_REOPENED'
  | 'STUDY_REVISION_COMPLETED'
  | 'STUDY_GOAL_COMPLETED'
  | 'STUDY_SESSION_COMPLETED'
  | 'FOCUS_SESSION_COMPLETED'
  | 'TASK_COMPLETED'
  | 'HABIT_COMPLETED'
  | 'STUDY_STREAK_MILESTONE';

export type ProgressionSourceModule =
  | 'study_os'
  | 'focus_lab'
  | 'tasks'
  | 'habits'
  | 'streak_engine';

export interface VerifiedProgressionEvent {
  eventId: string;
  ownerUid: string;
  eventType: ProgressionEventType;
  sourceModule: ProgressionSourceModule;
  sourceRecordId: string;
  occurredAt: string; // ISO-8601 timestamp
  evidence: {
    title?: string;
    subjectCode?: string;
    durationMinutes?: number;
    actualDurationSeconds?: number;
    repetition?: number;
    streakDays?: number;
    goalTarget?: number;
    timezone?: string;
    verified?: boolean;
    [key: string]: unknown;
  };
  /** Progression epoch captured at event creation time; never overwritten during retries. */
  progressionEpoch?: number;
  schemaVersion: 1;
}

export interface ConsumerDispatchResult<T = unknown> {
  ok: boolean;
  awarded: boolean;
  duplicate: boolean;
  reason?: string;
  error?: string;
  data?: T;
}

export interface ProgressionDispatchReport<TStudy = unknown, THunter = unknown> {
  eventId: string;
  eventType: ProgressionEventType;
  valid: boolean;
  validationError?: string;
  studyRpg: ConsumerDispatchResult<TStudy>;
  hunter: ConsumerDispatchResult<THunter>;
}

const VALID_EVENT_TYPES = new Set<ProgressionEventType>([
  'STUDY_TOPIC_COMPLETED',
  'STUDY_TOPIC_REOPENED',
  'STUDY_REVISION_COMPLETED',
  'STUDY_GOAL_COMPLETED',
  'STUDY_SESSION_COMPLETED',
  'FOCUS_SESSION_COMPLETED',
  'TASK_COMPLETED',
  'HABIT_COMPLETED',
  'STUDY_STREAK_MILESTONE',
]);

const VALID_SOURCE_MODULES = new Set<ProgressionSourceModule>([
  'study_os',
  'focus_lab',
  'tasks',
  'habits',
  'streak_engine',
]);

export function buildStableProgressionEventId(
  eventType: ProgressionEventType,
  ownerUid: string,
  sourceRecordId: string,
  suffix?: string | number
): string {
  const safeUid = (ownerUid || 'usr_guest').trim();
  const safeRecord = sourceRecordId.trim();
  const base = `${eventType.toLowerCase()}_${safeUid}_${safeRecord}`;
  return suffix !== undefined && String(suffix).trim() !== '' ? `${base}_${suffix}` : base;
}

export function validateProgressionEvent(
  event: unknown
): { valid: true; event: VerifiedProgressionEvent } | { valid: false; error: string } {
  if (!event || typeof event !== 'object' || Array.isArray(event)) {
    return { valid: false, error: 'Progression event must be a non-null object.' };
  }
  const e = event as Partial<VerifiedProgressionEvent>;
  if (e.schemaVersion !== 1) {
    return { valid: false, error: `Unsupported progression event schemaVersion: ${String(e.schemaVersion)}` };
  }
  if (typeof e.eventId !== 'string' || !e.eventId.trim()) {
    return { valid: false, error: 'Missing stable eventId.' };
  }
  if (typeof e.ownerUid !== 'string' || !e.ownerUid.trim()) {
    return { valid: false, error: 'Missing ownerUid.' };
  }
  if (!e.eventType || !VALID_EVENT_TYPES.has(e.eventType)) {
    return { valid: false, error: `Unsupported eventType: ${String(e.eventType)}` };
  }
  if (!e.sourceModule || !VALID_SOURCE_MODULES.has(e.sourceModule)) {
    return { valid: false, error: `Unsupported sourceModule: ${String(e.sourceModule)}` };
  }
  if (typeof e.sourceRecordId !== 'string' || !e.sourceRecordId.trim()) {
    return { valid: false, error: 'Missing sourceRecordId.' };
  }
  if (typeof e.occurredAt !== 'string' || Number.isNaN(Date.parse(e.occurredAt))) {
    return { valid: false, error: 'Invalid occurredAt timestamp.' };
  }
  if (!e.evidence || typeof e.evidence !== 'object' || Array.isArray(e.evidence)) {
    return { valid: false, error: 'Missing evidence payload.' };
  }
  if (e.evidence.verified === false) {
    return { valid: false, error: 'Event evidence explicitly marked unverified.' };
  }
  return { valid: true, event: e as VerifiedProgressionEvent };
}

/**
 * Dispatches a validated progression event independently to Study RPG and Hunter System.
 * If one consumer throws or fails, the failure is isolated so the healthy consumer succeeds
 * and subsequent retries will not duplicate rewards in the consumer that already succeeded.
 */
export async function dispatchVerifiedProgressionEvent<TStudy = unknown, THunter = unknown>(
  rawEvent: VerifiedProgressionEvent,
  consumers: {
    studyRpgConsumer?: (event: VerifiedProgressionEvent) => Promise<ConsumerDispatchResult<TStudy>> | ConsumerDispatchResult<TStudy>;
    hunterConsumer?: (event: VerifiedProgressionEvent) => Promise<ConsumerDispatchResult<THunter>> | ConsumerDispatchResult<THunter>;
  }
): Promise<ProgressionDispatchReport<TStudy, THunter>> {
  const checked = validateProgressionEvent(rawEvent);
  if (!checked.valid) {
    const fail: ConsumerDispatchResult<never> = {
      ok: false,
      awarded: false,
      duplicate: false,
      reason: 'invalid_event',
      error: checked.error,
    };
    return {
      eventId: String((rawEvent as Partial<VerifiedProgressionEvent>)?.eventId || ''),
      eventType: (rawEvent as Partial<VerifiedProgressionEvent>)?.eventType || 'STUDY_TOPIC_COMPLETED',
      valid: false,
      validationError: checked.error,
      studyRpg: fail,
      hunter: fail,
    };
  }

  const event = checked.event;
  const runConsumer = async <T>(
    fn?: (ev: VerifiedProgressionEvent) => Promise<ConsumerDispatchResult<T>> | ConsumerDispatchResult<T>
  ): Promise<ConsumerDispatchResult<T>> => {
    if (!fn) {
      return { ok: true, awarded: false, duplicate: false, reason: 'no_consumer' };
    }
    try {
      return await fn(event);
    } catch (err) {
      return {
        ok: false,
        awarded: false,
        duplicate: false,
        reason: 'consumer_exception',
        error: err instanceof Error ? err.message : 'Progression consumer failed.',
      };
    }
  };

  const [studyRpg, hunter] = await Promise.all([
    runConsumer(consumers.studyRpgConsumer),
    runConsumer(consumers.hunterConsumer),
  ]);

  return {
    eventId: event.eventId,
    eventType: event.eventType,
    valid: true,
    studyRpg,
    hunter,
  };
}
