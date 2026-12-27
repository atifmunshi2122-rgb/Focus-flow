/**
 * FocusFlow Life OS — UID-Scoped Local Persistence for Addendum Controls
 *
 * Stores ONLY derived overrides, user-created reusable templates, bounded compact
 * audit entries, per-category sync metadata, failed-action records, and persisted
 * offline stale snapshots. Strictly UID-isolated. Zero new Firestore collections.
 */

import type {
  CategorySyncState,
  FailedCompletionRecord,
  MissionAuditEntry,
  MissionTemplate,
  MissionUserOverride,
} from '../types/addendum.types.ts';
import type {
  ContextIntelligencePreferences,
  RolloutFlags,
} from '../types/contextIntelligence.types.ts';
import { SAFE_SHADOW_DEFAULTS } from '../engine/rolloutControl.ts';
import {
  decodeVersionedMetadata,
  encodeVersionedMetadata,
} from '../engine/schemaVersioning.ts';
import {
  appendGenerationDiagnosticsBounded,
  type MissionGenerationDiagnostic,
} from '../engine/generationHistory.ts';
import type { MissionCategoryId } from '../types/mission.types.ts';
import type { LifeOSMissionBoardSnapshot } from '../engine/missionGenerator.ts';
import { appendAuditEntryBounded, createMissionAuditEntry } from '../engine/missionHistory.ts';
import type { DailyMission, MissionCategoryId as CatId } from '../types/mission.types.ts';
import type { MissionAuditEventType } from '../types/addendum.types.ts';

const OVERRIDES_PREFIX = 'ff_life_os_overrides_v1_';
const TEMPLATES_PREFIX = 'ff_life_os_templates_v1_';
const AUDIT_PREFIX = 'ff_life_os_audit_v1_';
const SYNC_META_PREFIX = 'ff_life_os_sync_meta_v1_';
const FAILED_ACTIONS_PREFIX = 'ff_life_os_failed_actions_v1_';
const STALE_BOARD_PREFIX = 'ff_life_os_board_stale_v1_';

function safeUid(uid: string | null | undefined): string {
  const clean = typeof uid === 'string' ? uid.trim() : '';
  return clean || 'usr_guest';
}

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors gracefully
  }
}

/* ─── Derived User Control Overrides ────────────────────────────────────────── */

export function loadMissionUserOverrides(
  uid: string | null | undefined
): Record<string, MissionUserOverride> {
  return readJson<Record<string, MissionUserOverride>>(`${OVERRIDES_PREFIX}${safeUid(uid)}`, {});
}

export function saveMissionUserOverride(
  uid: string | null | undefined,
  missionId: string,
  patch: Partial<Omit<MissionUserOverride, 'missionId' | 'updatedAt'>>
): Record<string, MissionUserOverride> {
  const all = loadMissionUserOverrides(uid);
  const existing = all[missionId];
  const next: MissionUserOverride = {
    missionId,
    pinned: patch.pinned !== undefined ? patch.pinned : existing?.pinned,
    displayPriority:
      patch.displayPriority !== undefined ? patch.displayPriority : existing?.displayPriority,
    postponedUntilDate:
      patch.postponedUntilDate !== undefined
        ? patch.postponedUntilDate
        : existing?.postponedUntilDate,
    skippedDate: patch.skippedDate !== undefined ? patch.skippedDate : existing?.skippedDate,
    hiddenDate: patch.hiddenDate !== undefined ? patch.hiddenDate : existing?.hiddenDate,
    estimatedMinutesOverride:
      patch.estimatedMinutesOverride !== undefined
        ? patch.estimatedMinutesOverride
        : existing?.estimatedMinutesOverride,
    updatedAt: new Date().toISOString(),
  };
  const updated = { ...all, [missionId]: next };
  writeJson(`${OVERRIDES_PREFIX}${safeUid(uid)}`, updated);
  return updated;
}

export function clearMissionUserOverride(
  uid: string | null | undefined,
  missionId: string
): Record<string, MissionUserOverride> {
  const all = loadMissionUserOverrides(uid);
  if (!(missionId in all)) return all;
  const copy = { ...all };
  delete copy[missionId];
  writeJson(`${OVERRIDES_PREFIX}${safeUid(uid)}`, copy);
  return copy;
}

/* ─── Reusable Mission Templates ────────────────────────────────────────────── */

export function loadMissionTemplates(uid: string | null | undefined): MissionTemplate[] {
  const owner = safeUid(uid);
  const list = readJson<MissionTemplate[]>(`${TEMPLATES_PREFIX}${owner}`, []);
  if (!Array.isArray(list)) return [];
  return list.filter((t) => t && typeof t.id === 'string' && (!t.userId || t.userId === owner));
}

export function saveMissionTemplates(
  uid: string | null | undefined,
  templates: readonly MissionTemplate[]
): void {
  const owner = safeUid(uid);
  const scoped = templates.map((t) => ({ ...t, userId: owner }));
  writeJson(`${TEMPLATES_PREFIX}${owner}`, scoped);
}

/* ─── Mission History / Audit Trail ─────────────────────────────────────────── */

export function loadMissionAuditLog(uid: string | null | undefined): MissionAuditEntry[] {
  const owner = safeUid(uid);
  const list = readJson<MissionAuditEntry[]>(`${AUDIT_PREFIX}${owner}`, []);
  if (!Array.isArray(list)) return [];
  return list.filter((e) => e && typeof e.id === 'string' && e.userId === owner);
}

export function recordMissionAuditEvent(params: {
  userId: string;
  eventType: MissionAuditEventType;
  dateStr: string;
  note: string;
  mission?: Pick<DailyMission, 'missionId' | 'sourceType' | 'sourceId' | 'category'> | null;
  category?: CatId | null;
  timestamp?: string;
}): MissionAuditEntry[] {
  const owner = safeUid(params.userId);
  const existing = loadMissionAuditLog(owner);
  const entry = createMissionAuditEntry({ ...params, userId: owner });
  const next = appendAuditEntryBounded(existing, entry);
  writeJson(`${AUDIT_PREFIX}${owner}`, next);
  return next;
}

/* ─── Per-Category Sync Metadata & Failed Actions ───────────────────────────── */

export function loadCategorySyncMeta(
  uid: string | null | undefined
): Partial<Record<MissionCategoryId, { lastSyncedAt: string }>> {
  return readJson<Partial<Record<MissionCategoryId, { lastSyncedAt: string }>>>(
    `${SYNC_META_PREFIX}${safeUid(uid)}`,
    {}
  );
}

export function saveCategorySyncSuccess(
  uid: string | null | undefined,
  categories: readonly MissionCategoryId[],
  timestampIso: string
): void {
  const current = loadCategorySyncMeta(uid);
  const next = { ...current };
  for (const cat of categories) {
    next[cat] = { lastSyncedAt: timestampIso };
  }
  writeJson(`${SYNC_META_PREFIX}${safeUid(uid)}`, next);
}

export function loadFailedCompletions(
  uid: string | null | undefined
): FailedCompletionRecord[] {
  const list = readJson<FailedCompletionRecord[]>(`${FAILED_ACTIONS_PREFIX}${safeUid(uid)}`, []);
  return Array.isArray(list) ? list : [];
}

export function recordFailedCompletion(
  uid: string | null | undefined,
  record: Omit<FailedCompletionRecord, 'attempts'>
): FailedCompletionRecord[] {
  const current = loadFailedCompletions(uid);
  const idx = current.findIndex((r) => r.missionId === record.missionId);
  let next: FailedCompletionRecord[];
  if (idx >= 0) {
    next = [...current];
    next[idx] = { ...record, attempts: current[idx].attempts + 1 };
  } else {
    next = [{ ...record, attempts: 1 }, ...current].slice(0, 50);
  }
  writeJson(`${FAILED_ACTIONS_PREFIX}${safeUid(uid)}`, next);
  return next;
}

export function clearFailedCompletion(
  uid: string | null | undefined,
  missionId: string
): FailedCompletionRecord[] {
  const current = loadFailedCompletions(uid);
  const next = current.filter((r) => r.missionId !== missionId);
  writeJson(`${FAILED_ACTIONS_PREFIX}${safeUid(uid)}`, next);
  return next;
}

/* ─── Persisted Offline Stale Board Snapshot ────────────────────────────────── */

export function saveStaleBoardSnapshot(
  uid: string | null | undefined,
  dateStr: string,
  snapshot: LifeOSMissionBoardSnapshot
): void {
  const owner = safeUid(uid);
  if (snapshot.userId !== owner) return;
  writeJson(`${STALE_BOARD_PREFIX}${owner}_${dateStr}`, {
    savedAt: new Date().toISOString(),
    snapshot,
  });
}

export function loadStaleBoardSnapshot(
  uid: string | null | undefined,
  dateStr: string
): { savedAt: string; snapshot: LifeOSMissionBoardSnapshot } | null {
  const owner = safeUid(uid);
  const entry = readJson<{ savedAt: string; snapshot: LifeOSMissionBoardSnapshot } | null>(
    `${STALE_BOARD_PREFIX}${owner}_${dateStr}`,
    null
  );
  if (!entry || !entry.snapshot || entry.snapshot.userId !== owner) return null;
  return entry;
}

const CONTEXT_PREFS_PREFIX = 'ff_life_os_context_v1_';
const ROLLOUT_FLAGS_PREFIX = 'ff_life_os_rollout_v1_';
const GEN_DIAGNOSTICS_PREFIX = 'ff_life_os_gen_diag_v2_';
const PROCESSED_DONE_KEYS_PREFIX = 'ff_life_os_done_keys_v2_';

export const DEFAULT_CONTEXT_INTELLIGENCE_PREFS: Readonly<ContextIntelligencePreferences> = {
  activeDayProfile: 'college_day',
  energyLevel: 'normal',
  sleepStartHour: 23,
  sleepEndHour: 7,
  workloadBufferPercent: 15,
  examWindowDays: 21,
};

export function loadContextIntelligencePrefs(
  uid: string | null | undefined
): ContextIntelligencePreferences {
  const raw =
    typeof window !== 'undefined' && window.localStorage
      ? window.localStorage.getItem(`${CONTEXT_PREFS_PREFIX}${safeUid(uid)}`)
      : null;
  return decodeVersionedMetadata<ContextIntelligencePreferences>({
    raw,
    defaults: { ...DEFAULT_CONTEXT_INTELLIGENCE_PREFS },
  }).data;
}

export function saveContextIntelligencePrefs(
  uid: string | null | undefined,
  patch: Partial<ContextIntelligencePreferences>
): ContextIntelligencePreferences {
  const next: ContextIntelligencePreferences = {
    ...loadContextIntelligencePrefs(uid),
    ...patch,
  };
  writeJson(`${CONTEXT_PREFS_PREFIX}${safeUid(uid)}`, encodeVersionedMetadata(next));
  return next;
}

/**
 * Loads per-UID Rollout Flags using non-destructive versioned decoding.
 * Defaults strictly to SAFE_SHADOW_DEFAULTS (read-only) so new automation/XP
 * features are NEVER enabled automatically in production.
 */
export function loadRolloutFlags(uid: string | null | undefined): RolloutFlags {
  const raw =
    typeof window !== 'undefined' && window.localStorage
      ? window.localStorage.getItem(`${ROLLOUT_FLAGS_PREFIX}${safeUid(uid)}`)
      : null;
  const decoded = decodeVersionedMetadata<RolloutFlags>({
    raw,
    defaults: { ...SAFE_SHADOW_DEFAULTS },
  });
  return {
    shadowMode: decoded.data.shadowMode !== undefined ? Boolean(decoded.data.shadowMode) : true,
    missionBoardEnabled: Boolean(decoded.data.missionBoardEnabled),
    completionBridgeEnabled: Boolean(decoded.data.completionBridgeEnabled),
    schedulingAutomationEnabled: Boolean(decoded.data.schedulingAutomationEnabled),
    updatedAt: decoded.data.updatedAt ?? null,
  };
}

export function saveRolloutFlags(
  uid: string | null | undefined,
  patch: Partial<Omit<RolloutFlags, 'updatedAt'>>
): RolloutFlags {
  const current = loadRolloutFlags(uid);
  const next: RolloutFlags = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  writeJson(`${ROLLOUT_FLAGS_PREFIX}${safeUid(uid)}`, encodeVersionedMetadata(next));
  return next;
}

/** Immediate 1-call rollback path back to read-only Shadow Preview mode. */
export function rollbackRolloutToSafeShadow(uid: string | null | undefined): RolloutFlags {
  const safe: RolloutFlags = {
    ...SAFE_SHADOW_DEFAULTS,
    updatedAt: new Date().toISOString(),
  };
  writeJson(`${ROLLOUT_FLAGS_PREFIX}${safeUid(uid)}`, encodeVersionedMetadata(safe));
  return safe;
}

export function loadGenerationDiagnostics(
  uid: string | null | undefined
): MissionGenerationDiagnostic[] {
  const list = readJson<MissionGenerationDiagnostic[]>(
    `${GEN_DIAGNOSTICS_PREFIX}${safeUid(uid)}`,
    []
  );
  return Array.isArray(list) ? list : [];
}

export function recordGenerationDiagnostics(
  uid: string | null | undefined,
  incoming: readonly MissionGenerationDiagnostic[]
): MissionGenerationDiagnostic[] {
  const existing = loadGenerationDiagnostics(uid);
  const merged = appendGenerationDiagnosticsBounded(existing, incoming);
  writeJson(`${GEN_DIAGNOSTICS_PREFIX}${safeUid(uid)}`, merged);
  return merged;
}

export function loadProcessedCompletionKeys(
  uid: string | null | undefined
): Set<string> {
  const list = readJson<string[]>(`${PROCESSED_DONE_KEYS_PREFIX}${safeUid(uid)}`, []);
  return new Set(Array.isArray(list) ? list : []);
}

export function recordProcessedCompletionKey(
  uid: string | null | undefined,
  eventKey: string
): void {
  const set = loadProcessedCompletionKeys(uid);
  set.add(eventKey);
  writeJson(`${PROCESSED_DONE_KEYS_PREFIX}${safeUid(uid)}`, Array.from(set).slice(-300));
}

export function buildInitialCategorySyncStates(
  uid: string | null | undefined,
  labels: Record<MissionCategoryId, string>
): Record<MissionCategoryId, CategorySyncState> {
  const meta = loadCategorySyncMeta(uid);
  const failed = loadFailedCompletions(uid);
  const out = {} as Record<MissionCategoryId, CategorySyncState>;
  (Object.keys(labels) as MissionCategoryId[]).forEach((cat) => {
    out[cat] = {
      category: cat,
      label: labels[cat],
      status: 'loading',
      lastSyncedAt: meta[cat]?.lastSyncedAt ?? null,
      errorMessage: null,
      failedActionsCount: failed.filter((f) => f.category === cat).length,
      retryAvailable: false,
      usingStaleCache: false,
    };
  });
  return out;
}
