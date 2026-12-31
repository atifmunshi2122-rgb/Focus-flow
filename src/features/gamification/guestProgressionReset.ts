/**
 * FocusFlow — Evidence-Based Guest/Local Progression Reset Guard
 *
 * Verified Guest Mode Invariant:
 * - Guest Mode (`usr_guest`, `gst_*`, `guest_*`, `guest`, `default_user`) has no server profile,
 *   no server-side achievements, and `progressionDispatcher.ts` skips unified server XP delivery
 *   for guest/local UIDs. Guest Mode XP is 0 by invariant.
 * - This module verifies and preserves that invariant without inventing guest XP history or
 *   synthetic compensating ledger entries, and without forcing unnecessary writes when Guest
 *   state is already at baseline (XP = 0, Level = 1, Stage = 'E_MINUS', no stale caches/queues).
 * - If stale pre-reset local progression (`ff_hunter_system_v1_<uid>`, `ff_unified_rpg_v1_<uid>`,
 *   `ff_unified_auth_xp_cache_v1_<uid>`) or stale retry/outbox items exist, it resets only those
 *   progression fields while preserving Coins, `shopInventory`, `loot`, and all unrelated data.
 */

export const GUEST_PROGRESSION_RESET_VERSION = 'v2_global_fresh_start';
const GUEST_RESET_MARKER_PREFIX = 'ff_guest_progression_reset_v1_';
const UNIFIED_RPG_STORAGE_PREFIX = 'ff_unified_rpg_v1_';
const UNIFIED_SERVER_SNAPSHOT_PREFIX = 'ff_unified_server_snapshot_v1_';
const AUTHORITATIVE_XP_CACHE_PREFIX = 'ff_unified_auth_xp_cache_v1_';
const HUNTER_STORAGE_PREFIX = 'ff_hunter_system_v1_';
const RETRY_QUEUE_PREFIX = 'ff_progression_retry_queue_v1_';
const OUTBOX_STORAGE_PREFIX = 'ff_firestore_outbox_v1_';

export interface GuestProgressionResetResult {
  uid: string;
  migrationVersion: string;
  applied: boolean;
  alreadyMigrated: boolean;
  alreadyAtBaseline: boolean;
  skippedNonGuest: boolean;
  clearedRetryQueueCount: number;
  filteredOutboxCount: number;
  modifiedKeys: string[];
}

export function isGuestOrLocalProgressionUid(uid: string | null | undefined): boolean {
  const safe = (uid || '').trim();
  if (!safe) return true;
  return (
    safe === 'usr_guest' ||
    safe === 'default_user' ||
    safe === 'guest' ||
    safe.startsWith('gst_') ||
    safe.startsWith('guest_')
  );
}

function markerKey(uid: string): string {
  return `${GUEST_RESET_MARKER_PREFIX}${uid}`;
}

function safeReadJson<T>(key: string): T | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function runGuestProgressionResetMigration(
  uid?: string | null,
  options?: { migrationVersion?: string; force?: boolean }
): GuestProgressionResetResult {
  const safeUid = (uid || '').trim() || 'usr_guest';
  const migrationVersion = options?.migrationVersion || GUEST_PROGRESSION_RESET_VERSION;

  if (!isGuestOrLocalProgressionUid(safeUid)) {
    return {
      uid: safeUid,
      migrationVersion,
      applied: false,
      alreadyMigrated: false,
      alreadyAtBaseline: false,
      skippedNonGuest: true,
      clearedRetryQueueCount: 0,
      filteredOutboxCount: 0,
      modifiedKeys: [],
    };
  }

  if (typeof localStorage === 'undefined') {
    return {
      uid: safeUid,
      migrationVersion,
      applied: false,
      alreadyMigrated: false,
      alreadyAtBaseline: true,
      skippedNonGuest: false,
      clearedRetryQueueCount: 0,
      filteredOutboxCount: 0,
      modifiedKeys: [],
    };
  }

  const mKey = markerKey(safeUid);
  if (!options?.force) {
    const existingMarker = safeReadJson<{ migrationVersion?: string; applied?: boolean }>(mKey);
    if (existingMarker?.applied && existingMarker.migrationVersion === migrationVersion) {
      return {
        uid: safeUid,
        migrationVersion,
        applied: false,
        alreadyMigrated: true,
        alreadyAtBaseline: true,
        skippedNonGuest: false,
        clearedRetryQueueCount: 0,
        filteredOutboxCount: 0,
        modifiedKeys: [],
      };
    }
  }

  const nowIso = new Date().toISOString();
  const modifiedKeys: string[] = [];
  let clearedRetryQueueCount = 0;
  let filteredOutboxCount = 0;

  // 1. Unified RPG Character Progress (`ff_unified_rpg_v1_<uid>`) — only write if non-baseline
  const unifiedKey = `${UNIFIED_RPG_STORAGE_PREFIX}${safeUid}`;
  const unified = safeReadJson<Record<string, any>>(unifiedKey);
  if (
    unified &&
    typeof unified === 'object' &&
    (Number(unified.overallXp || 0) > 0 ||
      Number(unified.overallLevel || 1) > 1 ||
      (unified.currentStageId && unified.currentStageId !== 'E_MINUS'))
  ) {
    const processed = Array.isArray(unified.processedEventIds) ? unified.processedEventIds : [];
    const resetEventId = `progression_reset:${migrationVersion}:${safeUid}`;
    const nextProcessed = processed.includes(resetEventId)
      ? processed
      : [...processed, resetEventId].slice(-500);
    safeWriteJson(unifiedKey, {
      ...unified,
      overallXp: 0,
      overallLevel: 1,
      currentStageId: 'E_MINUS',
      processedEventIds: nextProcessed,
      lastEventAt: nowIso,
    });
    modifiedKeys.push(unifiedKey);
  }

  // 2. Unified Server Snapshot Cache (`ff_unified_server_snapshot_v1_<uid>`) — only clear if non-zero alongside local state
  const snapKey = `${UNIFIED_SERVER_SNAPSHOT_PREFIX}${safeUid}`;
  const hasLocalGuestRpg =
    Boolean(unified) || localStorage.getItem(`${HUNTER_STORAGE_PREFIX}${safeUid}`) !== null;
  const snap = hasLocalGuestRpg ? safeReadJson<Record<string, any>>(snapKey) : null;
  if (snap && typeof snap === 'object' && (Number(snap.overallXp || 0) > 0 || Number(snap.overallLevel || 1) > 1)) {
    safeWriteJson(snapKey, {
      ...snap,
      overallXp: 0,
      overallLevel: 1,
      currentLevelXp: 0,
      progressPercent: 0,
      rankStageId: 'E_MINUS',
      rankTierId: 'E',
      rankStageOrder: 1,
      updatedAt: nowIso,
    });
    modifiedKeys.push(snapKey);
  }

  // 3. Authoritative Study XP Cache (`ff_unified_auth_xp_cache_v1_<uid>`) — only reset if non-zero
  const xpCacheKey = `${AUTHORITATIVE_XP_CACHE_PREFIX}${safeUid}`;
  const cachedXpRaw = localStorage.getItem(xpCacheKey);
  if (cachedXpRaw !== null && Number(cachedXpRaw) > 0) {
    localStorage.setItem(xpCacheKey, '0');
    modifiedKeys.push(xpCacheKey);
  }

  // 4. Hunter System State (`ff_hunter_system_v1_<uid>`) — preserve coins, shopInventory, loot, etc.
  const hunterKey = `${HUNTER_STORAGE_PREFIX}${safeUid}`;
  const hunter = safeReadJson<Record<string, any>>(hunterKey);
  if (hunter && typeof hunter === 'object') {
    const hasNonZeroHunterXp = Number(hunter.xp || 0) > 0 || Number(hunter.level || 1) > 1;
    const hasNonZeroAcademic =
      hunter.academic &&
      typeof hunter.academic === 'object' &&
      (Number(hunter.academic.academicXp || 0) > 0 || Number(hunter.academic.academicLevel || 1) > 1);

    if (hasNonZeroHunterXp || hasNonZeroAcademic) {
      const nextAcademic =
        hunter.academic && typeof hunter.academic === 'object'
          ? { ...hunter.academic, academicXp: 0, academicLevel: 1 }
          : hunter.academic;
      safeWriteJson(hunterKey, {
        ...hunter,
        xp: 0,
        level: 1,
        ...(nextAcademic ? { academic: nextAcademic } : {}),
        updatedAt: nowIso,
      });
      modifiedKeys.push(hunterKey);
    }
  }

  // 5. Clear pre-reset Guest Progression Retry Queue (`ff_progression_retry_queue_v1_<uid>`)
  const retryKey = `${RETRY_QUEUE_PREFIX}${safeUid}`;
  const retryItems = safeReadJson<unknown[]>(retryKey);
  if (Array.isArray(retryItems) && retryItems.length > 0) {
    clearedRetryQueueCount = retryItems.length;
    localStorage.removeItem(retryKey);
    modifiedKeys.push(retryKey);
  }

  // 6. Filter only XP/gamification ops from Offline Outbox (`ff_firestore_outbox_v1_<uid>`), preserving unrelated ops
  const outboxKey = `${OUTBOX_STORAGE_PREFIX}${safeUid}`;
  const outboxOps = safeReadJson<Array<Record<string, any>>>(outboxKey);
  if (Array.isArray(outboxOps) && outboxOps.length > 0) {
    const kept = outboxOps.filter((op) => {
      const col = String(op?.collection || op?.entityType || op?.path || '').toLowerCase();
      const isProgressionOp =
        col.includes('gamification') || col.includes('xp_ledger') || col.includes('hunter') || col === 'xp';
      if (isProgressionOp) {
        filteredOutboxCount += 1;
        return false;
      }
      return true;
    });
    if (filteredOutboxCount > 0) {
      if (kept.length === 0) {
        localStorage.removeItem(outboxKey);
      } else {
        safeWriteJson(outboxKey, kept);
      }
      modifiedKeys.push(outboxKey);
    }
  }

  const didModify = modifiedKeys.length > 0;
  // Record idempotent marker so repeated loads do not re-scan or touch post-reset state
  safeWriteJson(mKey, {
    migrationVersion,
    uid: safeUid,
    applied: true,
    appliedAt: nowIso,
  });

  return {
    uid: safeUid,
    migrationVersion,
    applied: didModify,
    alreadyMigrated: false,
    alreadyAtBaseline: !didModify,
    skippedNonGuest: false,
    clearedRetryQueueCount,
    filteredOutboxCount,
    modifiedKeys,
  };
}

export function runGuestProgressionResetForAllLocalKeys(options?: {
  migrationVersion?: string;
}): GuestProgressionResetResult[] {
  if (typeof localStorage === 'undefined') return [];
  const discoveredUids = new Set<string>();
  const prefixes = [
    UNIFIED_RPG_STORAGE_PREFIX,
    UNIFIED_SERVER_SNAPSHOT_PREFIX,
    AUTHORITATIVE_XP_CACHE_PREFIX,
    HUNTER_STORAGE_PREFIX,
    RETRY_QUEUE_PREFIX,
    OUTBOX_STORAGE_PREFIX,
  ];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key) continue;
    for (const p of prefixes) {
      if (key.startsWith(p)) {
        const uid = key.slice(p.length);
        if (isGuestOrLocalProgressionUid(uid)) discoveredUids.add(uid);
      }
    }
  }

  const results: GuestProgressionResetResult[] = [];
  for (const uid of discoveredUids) {
    results.push(runGuestProgressionResetMigration(uid, options));
  }
  return results;
}
