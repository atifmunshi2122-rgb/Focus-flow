/**
 * Shared Progression Event Dispatcher (Study RPG + Hunter System)
 * Single verified entry point used after authoritative persistence in Study OS, Focus Lab, and Tasks.
 */

import { api } from '../../lib/api.ts';
import type { AwardXPRequest, AwardXPResponse } from './types.ts';
import {
  buildStableProgressionEventId,
  dispatchVerifiedProgressionEvent,
  validateProgressionEvent,
  type ProgressionDispatchReport,
  type ProgressionEventType,
  type ProgressionSourceModule,
  type VerifiedProgressionEvent,
} from './progressionEvents.ts';
import { processStudyRpgProgressionEvent } from './studyRpgConsumer.ts';
import {
  recordVerifiedHunterProgressionEvent,
  type HunterSystemState,
} from './hunterSystemEngine.ts';
import {
  isHunterAcademicEventType,
  loadGameModeSettings,
  shouldAwardGameEvent,
  shouldTrackAcademicEvent,
} from './gameMode/gameModeStore.ts';
import {
  mapVerifiedEventToUnifiedEvent,
  recordUnifiedShadowEvent,
  saveUnifiedServerSnapshot,
} from './unified/unifiedRpgStore.ts';
import { saveCachedAuthoritativeStudyXp } from './unified/unifiedRpgViewModel.ts';

export const PROGRESSION_UPDATED_EVENT = 'ff-progression-updated';
const RETRY_QUEUE_PREFIX = 'ff_progression_retry_queue_v1_';
const MAX_RETRY_QUEUE = 50;

export interface PendingProgressionRetryItem {
  event: VerifiedProgressionEvent;
  failedStudyRpg: boolean;
  failedHunter: boolean;
  /** Policy snapshot captured at initial emission so later toggle flips never cause accidental rewards/skips on retry. */
  hunterEligibleAtEmit?: boolean;
  hunterOptionsAtEmit?: {
    awardAcademicXp: boolean;
    suppressNotification: boolean;
  };
  lastError?: string;
  queuedAt: string;
}

export interface EmitProgressionParams {
  ownerUid: string | null | undefined;
  eventType: ProgressionEventType;
  sourceModule: ProgressionSourceModule;
  sourceRecordId: string;
  occurredAt?: string;
  evidence: VerifiedProgressionEvent['evidence'];
  awardXPFn?: (req: AwardXPRequest) => Promise<AwardXPResponse | null>;
}

function retryStorageKey(uid: string): string {
  return `${RETRY_QUEUE_PREFIX}${uid.trim() || 'usr_guest'}`;
}

export function getPendingProgressionRetries(
  uid: string | null | undefined
): PendingProgressionRetryItem[] {
  if (typeof localStorage === 'undefined') return [];
  const safeUid = uid?.trim() || 'usr_guest';
  try {
    const raw = localStorage.getItem(retryStorageKey(safeUid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PendingProgressionRetryItem =>
        Boolean(item && typeof item === 'object' && validateProgressionEvent(item.event).valid)
    );
  } catch {
    return [];
  }
}

function savePendingProgressionRetries(
  uid: string,
  items: PendingProgressionRetryItem[]
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const key = retryStorageKey(uid);
    if (items.length === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(items.slice(0, MAX_RETRY_QUEUE)));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function recordFailedProgressionForRetry(
  event: VerifiedProgressionEvent,
  report: ProgressionDispatchReport<unknown, unknown>,
  snapshot?: {
    hunterEligibleAtEmit?: boolean;
    hunterOptionsAtEmit?: {
      awardAcademicXp: boolean;
      suppressNotification: boolean;
    };
  }
): void {
  if (!report.valid) return;
  const uid = event.ownerUid.trim() || 'usr_guest';
  const existing = getPendingProgressionRetries(uid);
  const needsRetry = !report.studyRpg.ok || !report.hunter.ok;

  if (!needsRetry) {
    const filtered = existing.filter((x) => x.event.eventId !== event.eventId);
    if (filtered.length !== existing.length) {
      savePendingProgressionRetries(uid, filtered);
    }
    return;
  }

  const nextItem: PendingProgressionRetryItem = {
    event,
    failedStudyRpg: !report.studyRpg.ok,
    failedHunter: !report.hunter.ok,
    ...(snapshot?.hunterEligibleAtEmit !== undefined
      ? { hunterEligibleAtEmit: snapshot.hunterEligibleAtEmit }
      : {}),
    ...(snapshot?.hunterOptionsAtEmit
      ? { hunterOptionsAtEmit: snapshot.hunterOptionsAtEmit }
      : {}),
    lastError: report.studyRpg.error || report.hunter.error,
    queuedAt: new Date().toISOString(),
  };
  const filtered = existing.filter((x) => x.event.eventId !== event.eventId);
  savePendingProgressionRetries(uid, [nextItem, ...filtered]);
}

export function notifyProgressionUpdated(detail: {
  uid: string;
  eventType: ProgressionEventType;
  eventId: string;
  report?: ProgressionDispatchReport<unknown, unknown>;
}): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(PROGRESSION_UPDATED_EVENT, { detail }));
  } catch {
    // ignore CustomEvent errors in restricted environments
  }
}

export async function dispatchAndTrackProgressionEvent(
  event: VerifiedProgressionEvent,
  awardXPFn?: (req: AwardXPRequest) => Promise<AwardXPResponse | null>
): Promise<ProgressionDispatchReport<AwardXPResponse, HunterSystemState>> {
  const uid = event.ownerUid?.trim() || 'usr_guest';
  const gmSettings = loadGameModeSettings(uid);
  const gmDecision = shouldAwardGameEvent(gmSettings);
  const academicDecision = shouldTrackAcademicEvent(gmSettings);
  const isAcademicEvent = isHunterAcademicEventType(event.eventType);
  const resolvedAwardFn = awardXPFn ?? ((req: AwardXPRequest) => api.awardXP(req));

  const report = await dispatchVerifiedProgressionEvent<AwardXPResponse, HunterSystemState>(event, {
    studyRpgConsumer: (ev) => processStudyRpgProgressionEvent(ev, resolvedAwardFn),
    hunterConsumer: (ev) => {
      if (isAcademicEvent) {
        if (!academicDecision.recordAcademicStats) {
          return {
            ok: true,
            awarded: false,
            duplicate: false,
            reason: academicDecision.reason,
          };
        }
        return recordVerifiedHunterProgressionEvent(ev, {
          awardAcademicXp: academicDecision.awardAcademicXp,
          suppressNotification: !academicDecision.showUiToast,
        });
      }
      if (!gmDecision.recordState) {
        return {
          ok: true,
          awarded: false,
          duplicate: false,
          reason: 'game_mode_tracking_disabled',
        };
      }
      return recordVerifiedHunterProgressionEvent(ev);
    },
  });

  const hunterEligibleAtEmit = isAcademicEvent
    ? academicDecision.recordAcademicStats
    : gmDecision.recordState;
  const hunterOptionsAtEmit = isAcademicEvent
    ? {
        awardAcademicXp: academicDecision.awardAcademicXp,
        suppressNotification: !academicDecision.showUiToast,
      }
    : undefined;

  if (report.valid) {
    recordFailedProgressionForRetry(event, report, {
      hunterEligibleAtEmit,
      hunterOptionsAtEmit,
    });
    // Optional feature-flagged shadow feed into Unified RPG local store (strict no-op when disabled)
    try {
      recordUnifiedShadowEvent(event);
    } catch {
      // Never let shadow tracking affect live Study RPG or Hunter progression
    }

    // Authoritative Unified RPG server cutover (idempotent on server; persists overallXp,
    // branchStats, Universal Coin Wallet, and verified Unified Quests)
    if (!awardXPFn) {
      const unifiedEvent = mapVerifiedEventToUnifiedEvent(event);
      if (unifiedEvent) {
        void api
          .recordUnifiedRpgEvent(unifiedEvent)
          .then((res) => {
            if (res?.profile) {
              saveUnifiedServerSnapshot(uid, res.profile);
              saveCachedAuthoritativeStudyXp(uid, res.profile.overallXp, {
                allowLowerServerCorrection: true,
              });
            }
          })
          .catch(() => {
            // Non-blocking: offline or guest mode gracefully continues
          });
      }
    }

    notifyProgressionUpdated({
      uid,
      eventType: event.eventType,
      eventId: event.eventId,
      report,
    });
  }

  return report;
}

const activeRetryPromises = new Map<
  string,
  Promise<{ attempted: number; resolved: number; remaining: number }>
>();

export async function retryPendingProgressionEvents(
  ownerUid: string | null | undefined,
  options?: {
    awardXPFn?: (req: AwardXPRequest) => Promise<AwardXPResponse | null>;
  }
): Promise<{
  attempted: number;
  resolved: number;
  remaining: number;
}> {
  const uid = ownerUid?.trim() || 'usr_guest';
  const existingFlight = activeRetryPromises.get(uid);
  if (existingFlight) {
    return existingFlight;
  }

  const run = (async () => {
    const pending = getPendingProgressionRetries(uid);
    if (pending.length === 0) {
      return { attempted: 0, resolved: 0, remaining: 0 };
    }

    const resolvedAwardFn = options?.awardXPFn ?? ((req: AwardXPRequest) => api.awardXP(req));
    let resolved = 0;

    for (const item of pending) {
      // Enforce strict UID isolation during retries
      if (item.event.ownerUid.trim() !== uid) continue;

      // Retry ONLY the consumer(s) that actually failed at emission time!
      const report = await dispatchVerifiedProgressionEvent<AwardXPResponse, HunterSystemState>(
        item.event,
        {
          studyRpgConsumer: item.failedStudyRpg
            ? (ev) => processStudyRpgProgressionEvent(ev, resolvedAwardFn)
            : undefined,
          hunterConsumer:
            item.failedHunter && item.hunterEligibleAtEmit !== false
              ? (ev) =>
                  recordVerifiedHunterProgressionEvent(ev, item.hunterOptionsAtEmit)
              : undefined,
        }
      );

      if (report.valid) {
        recordFailedProgressionForRetry(item.event, report, {
          hunterEligibleAtEmit: item.hunterEligibleAtEmit,
          hunterOptionsAtEmit: item.hunterOptionsAtEmit,
        });
        notifyProgressionUpdated({
          uid,
          eventType: item.event.eventType,
          eventId: item.event.eventId,
          report,
        });
        if (report.studyRpg.ok && report.hunter.ok) {
          resolved += 1;
        }
      }
    }

    return {
      attempted: pending.length,
      resolved,
      remaining: getPendingProgressionRetries(uid).length,
    };
  })().finally(() => {
    activeRetryPromises.delete(uid);
  });

  activeRetryPromises.set(uid, run);
  return run;
}

export async function emitVerifiedProgressionEvent(
  params: EmitProgressionParams
): Promise<ProgressionDispatchReport<AwardXPResponse, HunterSystemState>> {
  const uid = params.ownerUid?.trim() || 'usr_guest';
  const suffix =
    params.eventType === 'STUDY_REVISION_COMPLETED'
      ? params.evidence.repetition ?? ''
      : params.eventType === 'STUDY_STREAK_MILESTONE'
      ? params.evidence.streakDays ?? ''
      : params.eventType === 'HABIT_COMPLETED'
      ? (typeof params.evidence.dateStr === 'string' && params.evidence.dateStr.trim()
          ? params.evidence.dateStr.trim()
          : (params.occurredAt || new Date().toISOString()).slice(0, 10))
      : undefined;

  const event: VerifiedProgressionEvent = {
    eventId: buildStableProgressionEventId(params.eventType, uid, params.sourceRecordId, suffix),
    ownerUid: uid,
    eventType: params.eventType,
    sourceModule: params.sourceModule,
    sourceRecordId: params.sourceRecordId,
    occurredAt: params.occurredAt || new Date().toISOString(),
    evidence: params.evidence,
    schemaVersion: 1,
  };

  return dispatchAndTrackProgressionEvent(event, params.awardXPFn);
}
