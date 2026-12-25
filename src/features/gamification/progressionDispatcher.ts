/**
 * Shared Progression Event Dispatcher (Study RPG + Hunter System)
 * Single verified entry point used after authoritative persistence in Study OS, Focus Lab, and Tasks.
 */

import { api } from '../../lib/api.ts';
import type { AwardXPRequest, AwardXPResponse } from './types.ts';
import {
  buildStableProgressionEventId,
  dispatchVerifiedProgressionEvent,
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
  loadGameModeSettings,
  shouldAwardGameEvent,
} from './gameMode/gameModeStore.ts';

export const PROGRESSION_UPDATED_EVENT = 'ff-progression-updated';

export interface EmitProgressionParams {
  ownerUid: string | null | undefined;
  eventType: ProgressionEventType;
  sourceModule: ProgressionSourceModule;
  sourceRecordId: string;
  occurredAt?: string;
  evidence: VerifiedProgressionEvent['evidence'];
  awardXPFn?: (req: AwardXPRequest) => Promise<AwardXPResponse | null>;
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

  const gmDecision = shouldAwardGameEvent(loadGameModeSettings(uid));
  const awardXPFn = params.awardXPFn ?? ((req: AwardXPRequest) => api.awardXP(req));

  const report = await dispatchVerifiedProgressionEvent<AwardXPResponse, HunterSystemState>(event, {
    studyRpgConsumer: (ev) => processStudyRpgProgressionEvent(ev, awardXPFn),
    hunterConsumer: (ev) => {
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

  if (typeof window !== 'undefined' && report.valid) {
    try {
      window.dispatchEvent(
        new CustomEvent(PROGRESSION_UPDATED_EVENT, {
          detail: { uid, eventType: event.eventType, eventId: event.eventId, report },
        })
      );
    } catch {
      // ignore CustomEvent errors in restricted environments
    }
  }

  return report;
}
