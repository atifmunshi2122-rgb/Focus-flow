/**
 * Shared Progression Event Dispatcher (Study RPG + Hunter System)
 * Single verified entry point used after authoritative persistence in Study OS, Focus Lab, and Tasks.
 */

import { api } from '../../lib/api.ts';
import { runGuestProgressionResetMigration } from './guestProgressionReset.ts';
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
import {
  mapProgressionEventToStudyRpgAward,
  processStudyRpgProgressionEvent,
} from './studyRpgConsumer.ts';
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
import type { UnifiedActivityEvent } from './unified/unifiedRpgTypes.ts';
import {
  loadUnifiedServerSnapshot,
  mapVerifiedEventToUnifiedEvent,
  recordUnifiedShadowEvent,
  saveUnifiedServerSnapshot,
  type UnifiedServerHydrationSnapshot,
} from './unified/unifiedRpgStore.ts';
import { handleVerifiedUnifiedEventNotification } from './systemPopup/systemPopupStore.ts';
import { saveCachedAuthoritativeStudyXp } from './unified/unifiedRpgViewModel.ts';

export const PROGRESSION_UPDATED_EVENT = 'ff-progression-updated';
const RETRY_QUEUE_PREFIX = 'ff_progression_retry_queue_v1_';
const DEAD_LETTER_QUEUE_PREFIX = 'ff_progression_dead_letter_v1_';
const MAX_RETRY_QUEUE = 50;
const MAX_DEAD_LETTER_QUEUE = 200;
const MAX_UNIFIED_RETRY_ATTEMPTS = 5;

export type UnifiedOutboxStatus =
  | 'pending'
  | 'in_flight'
  | 'applied'
  | 'duplicate'
  | 'ineligible'
  | 'stale_epoch'
  | 'retryable_failure'
  | 'blocked';

export interface UnifiedEventApiResponse {
  ok: boolean;
  statusCode: number;
  retryable: boolean;
  error?: string;
  data: {
    status: 'applied' | 'duplicate' | 'ineligible' | 'stale_epoch';
    reason?: string;
    progressionEpoch?: number;
    xpAwarded: number;
    coinsAwarded: number;
    profile: UnifiedServerHydrationSnapshot | null;
  } | null;
}

export type UnifiedEventDeliveryFn = (
  event: UnifiedActivityEvent
) => Promise<UnifiedEventApiResponse>;

export interface PendingProgressionRetryItem {
  event: VerifiedProgressionEvent;
  failedStudyRpg: boolean;
  failedHunter: boolean;
  /** True when direct Unified server delivery failed transiently (network/408/425/429/5xx). */
  failedUnifiedServer?: boolean;
  /** Exact mapped Unified event retained across retries (preserves historical metadata.habitDate). */
  unifiedEvent?: UnifiedActivityEvent;
  unifiedAttempts?: number;
  unifiedStatus?: UnifiedOutboxStatus;
  unifiedLastErrorCode?: string;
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
  unifiedEventFn?: UnifiedEventDeliveryFn;
  refreshProfileFn?: () => Promise<UnifiedServerHydrationSnapshot | null>;
}

function isGuestOrLocalUid(uid: string): boolean {
  const safe = uid.trim();
  return !safe || safe === 'usr_guest' || safe.startsWith('gst_') || safe.startsWith('guest_') || safe === 'guest';
}

function retryStorageKey(uid: string): string {
  return `${RETRY_QUEUE_PREFIX}${uid.trim() || 'usr_guest'}`;
}

export function getPendingProgressionRetries(
  uid: string | null | undefined
): PendingProgressionRetryItem[] {
  if (typeof localStorage === 'undefined') return [];
  const safeUid = uid?.trim() || 'usr_guest';
  runGuestProgressionResetMigration(safeUid);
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

function deadLetterStorageKey(uid: string): string {
  return `${DEAD_LETTER_QUEUE_PREFIX}${uid.trim() || 'usr_guest'}`;
}

export function getBlockedProgressionEvents(
  uid: string | null | undefined
): PendingProgressionRetryItem[] {
  if (typeof localStorage === 'undefined') return [];
  const safeUid = uid?.trim() || 'usr_guest';
  try {
    const raw = localStorage.getItem(deadLetterStorageKey(safeUid));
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

function saveBlockedProgressionEvents(
  uid: string,
  items: PendingProgressionRetryItem[]
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const key = deadLetterStorageKey(uid);
    if (items.length === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(items.slice(0, MAX_DEAD_LETTER_QUEUE)));
    }
  } catch {
    // ignore storage quota errors
  }
}

function appendBlockedProgressionEvents(
  uid: string,
  additions: PendingProgressionRetryItem[]
): void {
  if (additions.length === 0) return;
  const existing = getBlockedProgressionEvents(uid);
  const additionIds = new Set(additions.map((a) => a.event.eventId));
  const merged = [
    ...additions.map((a) => ({
      ...a,
      unifiedStatus: 'blocked' as const,
    })),
    ...existing.filter((x) => !additionIds.has(x.event.eventId)),
  ];
  saveBlockedProgressionEvents(uid, merged);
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
      const active = items.slice(0, MAX_RETRY_QUEUE);
      const overflow = items.slice(MAX_RETRY_QUEUE);
      if (overflow.length > 0) {
        appendBlockedProgressionEvents(uid, overflow);
      }
      localStorage.setItem(key, JSON.stringify(active));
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
    failedUnifiedServer?: boolean;
    unifiedEvent?: UnifiedActivityEvent;
    unifiedAttempts?: number;
    unifiedStatus?: UnifiedOutboxStatus;
    unifiedLastErrorCode?: string;
    unifiedError?: string;
  }
): void {
  if (!report.valid) return;
  const uid = event.ownerUid.trim() || 'usr_guest';
  const existing = getPendingProgressionRetries(uid);
  const failedUnifiedServer = Boolean(snapshot?.failedUnifiedServer);
  const needsRetry = !report.studyRpg.ok || !report.hunter.ok || failedUnifiedServer;

  if (!needsRetry) {
    const filtered = existing.filter((x) => x.event.eventId !== event.eventId);
    if (filtered.length !== existing.length) {
      savePendingProgressionRetries(uid, filtered);
    }
    if (snapshot?.unifiedStatus === 'blocked') {
      appendBlockedProgressionEvents(uid, [
        {
          event,
          failedStudyRpg: !report.studyRpg.ok,
          failedHunter: !report.hunter.ok,
          failedUnifiedServer: true,
          ...(snapshot.unifiedEvent ? { unifiedEvent: snapshot.unifiedEvent } : {}),
          ...(snapshot.unifiedAttempts !== undefined
            ? { unifiedAttempts: snapshot.unifiedAttempts }
            : {}),
          unifiedStatus: 'blocked',
          ...(snapshot.unifiedLastErrorCode
            ? { unifiedLastErrorCode: snapshot.unifiedLastErrorCode }
            : {}),
          ...(snapshot.hunterEligibleAtEmit !== undefined
            ? { hunterEligibleAtEmit: snapshot.hunterEligibleAtEmit }
            : {}),
          ...(snapshot.hunterOptionsAtEmit
            ? { hunterOptionsAtEmit: snapshot.hunterOptionsAtEmit }
            : {}),
          lastError: snapshot.unifiedError || report.studyRpg.error || report.hunter.error,
          queuedAt: new Date().toISOString(),
        },
      ]);
    }
    return;
  }

  const nextItem: PendingProgressionRetryItem = {
    event,
    failedStudyRpg: !report.studyRpg.ok,
    failedHunter: !report.hunter.ok,
    ...(failedUnifiedServer ? { failedUnifiedServer: true } : {}),
    ...(failedUnifiedServer && snapshot?.unifiedEvent
      ? { unifiedEvent: snapshot.unifiedEvent }
      : {}),
    ...(snapshot?.unifiedAttempts !== undefined
      ? { unifiedAttempts: snapshot.unifiedAttempts }
      : {}),
    ...(snapshot?.unifiedStatus ? { unifiedStatus: snapshot.unifiedStatus } : {}),
    ...(snapshot?.unifiedLastErrorCode
      ? { unifiedLastErrorCode: snapshot.unifiedLastErrorCode }
      : {}),
    ...(snapshot?.hunterEligibleAtEmit !== undefined
      ? { hunterEligibleAtEmit: snapshot.hunterEligibleAtEmit }
      : {}),
    ...(snapshot?.hunterOptionsAtEmit
      ? { hunterOptionsAtEmit: snapshot.hunterOptionsAtEmit }
      : {}),
    lastError: report.studyRpg.error || report.hunter.error || snapshot?.unifiedError,
    queuedAt: new Date().toISOString(),
  };
  const filtered = existing.filter((x) => x.event.eventId !== event.eventId);
  savePendingProgressionRetries(uid, [nextItem, ...filtered]);
}

export function notifyProgressionUpdated(detail: {
  uid: string;
  eventType: ProgressionEventType;
  eventId: string;
  unifiedStatus?: UnifiedOutboxStatus;
  report?: ProgressionDispatchReport<unknown, unknown>;
}): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(PROGRESSION_UPDATED_EVENT, { detail }));
  } catch {
    // ignore CustomEvent errors in restricted environments
  }
}

async function deliverUnifiedEventOnce(params: {
  uid: string;
  unifiedEvent: UnifiedActivityEvent;
  deliverFn: UnifiedEventDeliveryFn;
  previousAttempts: number;
}): Promise<{
  failedUnifiedServer: boolean;
  unifiedAttempts: number;
  unifiedStatus: UnifiedOutboxStatus;
  unifiedLastErrorCode?: string;
  unifiedError?: string;
}> {
  const attempts = params.previousAttempts + 1;
  try {
    const res = await params.deliverFn(params.unifiedEvent);
    if (res.ok && res.data) {
      if (res.data.profile && res.data.profile.ownerUid === params.uid) {
        saveUnifiedServerSnapshot(params.uid, res.data.profile);
        saveCachedAuthoritativeStudyXp(params.uid, res.data.profile.overallXp, {
          allowLowerServerCorrection: true,
        });
      }
      return {
        failedUnifiedServer: false,
        unifiedAttempts: attempts,
        unifiedStatus: res.data.status,
      };
    }

    if (res.statusCode === 409) {
      if (res.data?.profile && res.data.profile.ownerUid === params.uid) {
        saveUnifiedServerSnapshot(params.uid, res.data.profile);
        saveCachedAuthoritativeStudyXp(params.uid, res.data.profile.overallXp, {
          allowLowerServerCorrection: true,
        });
      }
      return {
        failedUnifiedServer: false,
        unifiedAttempts: attempts,
        unifiedStatus: 'stale_epoch',
        unifiedLastErrorCode: 'HTTP_409_STALE_EPOCH',
        unifiedError: res.error || 'Progression event belongs to a pre-reset epoch and was discarded.',
      };
    }

    if (res.retryable && attempts < MAX_UNIFIED_RETRY_ATTEMPTS) {
      return {
        failedUnifiedServer: true,
        unifiedAttempts: attempts,
        unifiedStatus: 'retryable_failure',
        unifiedLastErrorCode: `HTTP_${res.statusCode}`,
        unifiedError: res.error || `Transient Unified server error (${res.statusCode}).`,
      };
    }

    return {
      failedUnifiedServer: false,
      unifiedAttempts: attempts,
      unifiedStatus: res.statusCode === 403 ? 'ineligible' : 'blocked',
      unifiedLastErrorCode: `HTTP_${res.statusCode}`,
      unifiedError: res.error || `Permanent Unified server rejection (${res.statusCode}).`,
    };
  } catch (err) {
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (isOffline) {
      return {
        failedUnifiedServer: true,
        unifiedAttempts: params.previousAttempts,
        unifiedStatus: 'retryable_failure',
        unifiedLastErrorCode: 'OFFLINE',
        unifiedError: 'Device offline while delivering Unified event; kept in retry queue.',
      };
    }
    if (attempts < MAX_UNIFIED_RETRY_ATTEMPTS) {
      return {
        failedUnifiedServer: true,
        unifiedAttempts: attempts,
        unifiedStatus: 'retryable_failure',
        unifiedLastErrorCode: 'NETWORK_ERROR',
        unifiedError: err instanceof Error ? err.message : 'Network error delivering Unified event.',
      };
    }
    return {
      failedUnifiedServer: false,
      unifiedAttempts: attempts,
      unifiedStatus: 'blocked',
      unifiedLastErrorCode: 'NETWORK_ERROR',
      unifiedError: err instanceof Error ? err.message : 'Retry limit exceeded delivering Unified event.',
    };
  }
}

export async function dispatchAndTrackProgressionEvent(
  event: VerifiedProgressionEvent,
  awardXPFn?: (req: AwardXPRequest) => Promise<AwardXPResponse | null>,
  options?: {
    unifiedEventFn?: UnifiedEventDeliveryFn;
    refreshProfileFn?: () => Promise<UnifiedServerHydrationSnapshot | null>;
    allowStaleEpochRecovery?: boolean;
  }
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

  let unifiedStatus: UnifiedOutboxStatus | undefined;

  if (report.valid) {
    // Optional feature-flagged shadow feed into Unified RPG local store (strict no-op when disabled)
    try {
      recordUnifiedShadowEvent(event);
    } catch {
      // Never let shadow tracking affect live Study RPG or Hunter progression
    }

    // Unified RPG server delivery:
    // - Runs in production (!awardXPFn) or when explicitly injected (unifiedEventFn).
    // - Skips guest/local UIDs and zero-effect STUDY_TOPIC_REOPENED events.
    // - Avoids redundant racing POST /gamification/unified-event when /gamification/award
    //   already atomically mirrored the event via syncLegacyAwardIntoUnifiedState().
    // - Transient failures (network / 408 / 425 / 429 / 5xx) enter the durable retry outbox.
    const shouldAttemptUnified =
      !isGuestOrLocalUid(uid) &&
      event.eventType !== 'STUDY_TOPIC_REOPENED' &&
      (!awardXPFn || Boolean(options?.unifiedEventFn));

    let failedUnifiedServer = false;
    let unifiedEventForRetry: UnifiedActivityEvent | undefined;
    let unifiedAttempts: number | undefined;
    let unifiedLastErrorCode: string | undefined;
    let unifiedError: string | undefined;

    if (shouldAttemptUnified) {
      const legacyAwardReq = mapProgressionEventToStudyRpgAward(event);
      const mirroredByAwardRoute =
        legacyAwardReq !== null &&
        report.studyRpg.ok &&
        Boolean(
          report.studyRpg.data?.awarded ||
            report.studyRpg.data?.alreadyAwarded ||
            report.studyRpg.duplicate
        );
      const waitingOnLegacyAwardRetry = legacyAwardReq !== null && !report.studyRpg.ok;

      if (report.studyRpg.reason === 'stale_epoch') {
        unifiedStatus = 'stale_epoch';
        failedUnifiedServer = false;
      } else if (mirroredByAwardRoute) {
        unifiedStatus = report.studyRpg.data?.awarded ? 'applied' : 'duplicate';
        const prevProfile = loadUnifiedServerSnapshot(uid);
        const mappedMirrorEvent = mapVerifiedEventToUnifiedEvent(event);
        const refreshFn = options?.refreshProfileFn ?? (() => api.getUnifiedRpgProfile());
        void refreshFn()
          .then((profile) => {
            if (profile && profile.ownerUid === uid) {
              if (report.studyRpg.data?.awarded && mappedMirrorEvent) {
                handleVerifiedUnifiedEventNotification({
                  expectedOwnerUid: uid,
                  event: mappedMirrorEvent,
                  result: {
                    status: 'applied',
                    xpAwarded: Math.max(0, Math.floor(Number(report.studyRpg.data?.xpAdded) || 0)),
                    coinsAwarded: Math.max(
                      0,
                      (profile.wallet?.totalEarned ?? 0) -
                        (prevProfile?.wallet?.totalEarned ?? profile.wallet?.totalEarned ?? 0)
                    ),
                    profile,
                  },
                  previousProfile: prevProfile,
                });
              }
              saveUnifiedServerSnapshot(uid, profile);
              saveCachedAuthoritativeStudyXp(uid, profile.overallXp, {
                allowLowerServerCorrection: true,
              });
            }
          })
          .catch(() => {
            // Non-blocking snapshot refresh only; XP/mirror already persisted atomically.
          });
      } else if (!waitingOnLegacyAwardRetry) {
        const mapped = mapVerifiedEventToUnifiedEvent(event);
        if (mapped) {
          const deliverFn: UnifiedEventDeliveryFn =
            options?.unifiedEventFn ?? ((ev) => api.recordUnifiedRpgEventWithResult(ev));
          const outcome = await deliverUnifiedEventOnce({
            uid,
            unifiedEvent: mapped,
            deliverFn,
            previousAttempts: 0,
          });
          failedUnifiedServer = outcome.failedUnifiedServer;
          unifiedEventForRetry = mapped;
          unifiedAttempts = outcome.unifiedAttempts;
          unifiedStatus = outcome.unifiedStatus;
          unifiedLastErrorCode = outcome.unifiedLastErrorCode;
          unifiedError = outcome.unifiedError;
        }
      }
    }

    // Audit A recovery: ONLY for genuinely new live emissions (never queued retries),
    // if server returned 409 stale_epoch and refreshed authoritative epoch is higher
    // AND event occurred after any recorded progressionResetAt, re-dispatch once with
    // the authoritative epoch so the user's first post-reset action is not lost.
    if (
      options?.allowStaleEpochRecovery === true &&
      (unifiedStatus === 'stale_epoch' || report.studyRpg.reason === 'stale_epoch') &&
      !isGuestOrLocalUid(uid)
    ) {
      let freshSnapshot = loadUnifiedServerSnapshot(uid);
      if (
        (!freshSnapshot ||
          typeof freshSnapshot.progressionEpoch !== 'number' ||
          freshSnapshot.progressionEpoch <= (event.progressionEpoch ?? 1)) &&
        options?.refreshProfileFn
      ) {
        try {
          const refreshed = await options.refreshProfileFn();
          if (refreshed && refreshed.ownerUid === uid) {
            saveUnifiedServerSnapshot(uid, refreshed);
            freshSnapshot = refreshed;
          }
        } catch {
          // Ignore refresh failure; do not upgrade epoch blindly
        }
      }

      const freshEpoch = freshSnapshot?.progressionEpoch;
      const resetAtMs = freshSnapshot?.progressionResetAt
        ? Date.parse(freshSnapshot.progressionResetAt)
        : NaN;
      const occurredAtMs = Date.parse(event.occurredAt);
      const isAfterReset =
        !Number.isFinite(resetAtMs) ||
        (Number.isFinite(occurredAtMs) && occurredAtMs > resetAtMs);

      if (
        typeof freshEpoch === 'number' &&
        Number.isInteger(freshEpoch) &&
        freshEpoch > (event.progressionEpoch ?? 1) &&
        isAfterReset
      ) {
        return dispatchAndTrackProgressionEvent(
          { ...event, progressionEpoch: freshEpoch },
          awardXPFn,
          { ...options, allowStaleEpochRecovery: false }
        );
      }
    }

    recordFailedProgressionForRetry(event, report, {
      hunterEligibleAtEmit,
      hunterOptionsAtEmit,
      failedUnifiedServer,
      unifiedEvent: unifiedEventForRetry,
      unifiedAttempts,
      unifiedStatus,
      unifiedLastErrorCode,
      unifiedError,
    });

    notifyProgressionUpdated({
      uid,
      eventType: event.eventType,
      eventId: event.eventId,
      ...(unifiedStatus ? { unifiedStatus } : {}),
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
    unifiedEventFn?: UnifiedEventDeliveryFn;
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

      let failedUnifiedServer = false;
      let unifiedEvent = item.unifiedEvent;
      let unifiedAttempts = item.unifiedAttempts;
      let unifiedStatus = item.unifiedStatus;
      let unifiedLastErrorCode = item.unifiedLastErrorCode;
      let unifiedError: string | undefined;

      const shouldRetryUnified =
        Boolean(item.failedUnifiedServer) &&
        report.studyRpg.reason !== 'stale_epoch' &&
        !isGuestOrLocalUid(uid) &&
        (!options?.awardXPFn || Boolean(options?.unifiedEventFn));

      if (report.studyRpg.reason === 'stale_epoch') {
        unifiedStatus = 'stale_epoch';
        failedUnifiedServer = false;
      } else if (shouldRetryUnified) {
        const mapped = item.unifiedEvent ?? mapVerifiedEventToUnifiedEvent(item.event);
        if (mapped) {
          const deliverFn: UnifiedEventDeliveryFn =
            options?.unifiedEventFn ?? ((ev) => api.recordUnifiedRpgEventWithResult(ev));
          const outcome = await deliverUnifiedEventOnce({
            uid,
            unifiedEvent: mapped,
            deliverFn,
            previousAttempts: item.unifiedAttempts ?? 0,
          });
          failedUnifiedServer = outcome.failedUnifiedServer;
          unifiedEvent = mapped;
          unifiedAttempts = outcome.unifiedAttempts;
          unifiedStatus = outcome.unifiedStatus;
          unifiedLastErrorCode = outcome.unifiedLastErrorCode;
          unifiedError = outcome.unifiedError;
        }
      }

      if (report.valid) {
        recordFailedProgressionForRetry(item.event, report, {
          hunterEligibleAtEmit: item.hunterEligibleAtEmit,
          hunterOptionsAtEmit: item.hunterOptionsAtEmit,
          failedUnifiedServer,
          unifiedEvent,
          unifiedAttempts,
          unifiedStatus,
          unifiedLastErrorCode,
          unifiedError,
        });
        notifyProgressionUpdated({
          uid,
          eventType: item.event.eventType,
          eventId: item.event.eventId,
          ...(unifiedStatus ? { unifiedStatus } : {}),
          report,
        });
        if (report.studyRpg.ok && report.hunter.ok && !failedUnifiedServer) {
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
      : params.eventType === 'TASK_COMPLETED' &&
        typeof params.evidence.occurrenceDate === 'string' &&
        params.evidence.occurrenceDate.trim()
      ? params.evidence.occurrenceDate.trim()
      : params.eventType === 'HABIT_COMPLETED'
      ? (typeof params.evidence.dateStr === 'string' && params.evidence.dateStr.trim()
          ? params.evidence.dateStr.trim()
          : (params.occurredAt || new Date().toISOString()).slice(0, 10))
      : undefined;

  const snapshotEpoch = loadUnifiedServerSnapshot(uid)?.progressionEpoch;
  const progressionEpoch =
    typeof snapshotEpoch === 'number' && Number.isInteger(snapshotEpoch) && snapshotEpoch >= 1
      ? snapshotEpoch
      : 1;

  const event: VerifiedProgressionEvent = {
    eventId: buildStableProgressionEventId(params.eventType, uid, params.sourceRecordId, suffix),
    ownerUid: uid,
    eventType: params.eventType,
    sourceModule: params.sourceModule,
    sourceRecordId: params.sourceRecordId,
    occurredAt: params.occurredAt || new Date().toISOString(),
    evidence: params.evidence,
    progressionEpoch,
    schemaVersion: 1,
  };

  return dispatchAndTrackProgressionEvent(event, params.awardXPFn, {
    unifiedEventFn: params.unifiedEventFn,
    refreshProfileFn: params.refreshProfileFn,
    allowStaleEpochRecovery: true,
  });
}
