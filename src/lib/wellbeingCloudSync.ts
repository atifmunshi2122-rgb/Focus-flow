/**
 * Digital Wellbeing 2.0 — Authenticated Local-First Firebase Synchronization
 *
 * Isolated Namespace: `users/{uid}/digitalWellbeing/`
 *   - `users/{uid}/digitalWellbeing/settings`
 *   - `users/{uid}/digitalWellbeing/dailySummaries/days/{dateStr}`
 *   - `users/{uid}/digitalWellbeing/syncMetadata/devices/{deviceId}`
 *
 * Privacy Guarantees:
 *   - Uploads domain-level aggregates ONLY (never raw URLs, query params, passwords, forms).
 *   - Raw page titles are stripped unless user explicitly enabled `captureTitles: true`.
 *   - Queue items are strictly isolated by `ownerUid` and acknowledged ONLY after confirmed server write.
 */

import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase.ts';
import {
  clearLocalWellbeingHistoryFull,
  clearTodayWellbeingEvents,
  loadBlockerConfig,
  loadCustomSiteRules,
  loadExtensionSnapshot,
  loadPrivacySettings,
  loadWellbeingEvents,
  saveBlockerConfig,
  saveCustomSiteRules,
  saveExtensionSnapshot,
  savePrivacySettings,
  saveWellbeingEvents,
  shiftWellbeingDateStr,
  type BlockerConfig,
  type CustomSiteRule,
  type ExtensionDomainStat,
  type ExtensionSyncSnapshot,
  type WellbeingAwayEvent,
  type WellbeingPrivacySettings,
} from './digitalWellbeingEngine.ts';
import {
  bumpDeletionGeneration,
  enqueueSyncItem,
  getDeletionGeneration,
  loadUserSyncQueue,
  processUserSyncQueue,
  type WellbeingSyncQueueItem,
} from './wellbeing/offlineSyncQueue.ts';
import {
  listPairedDevices,
  unlinkPairedDevice,
  verifyCloudUploadOwnership,
} from './wellbeing/devicePairing.ts';

const DEVICE_ID_KEY = 'ff_wb2_device_id';
const LAST_SYNC_PREFIX = 'ff_wb2_last_sync_';

export interface WellbeingSyncStatus {
  deviceId: string;
  lastSuccessfulSyncAt: string | null;
  pendingCount: number;
  cloudEnabled: boolean;
}

export function getOrCreateWellbeingDeviceId(): string {
  if (typeof window === 'undefined') return 'device_server';
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const created = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    window.localStorage.setItem(DEVICE_ID_KEY, created);
    return created;
  } catch {
    return 'device_ephemeral';
  }
}

export function getWellbeingSyncStatus(uid: string | null | undefined): WellbeingSyncStatus {
  const deviceId = getOrCreateWellbeingDeviceId();
  const privacy = loadPrivacySettings(uid);
  let lastSuccessfulSyncAt: string | null = null;
  if (typeof window !== 'undefined' && uid) {
    try {
      lastSuccessfulSyncAt = window.localStorage.getItem(`${LAST_SYNC_PREFIX}${uid}`);
    } catch {
      // ignore
    }
  }
  const pendingCount = uid ? loadUserSyncQueue(uid).length : 0;
  return {
    deviceId,
    lastSuccessfulSyncAt,
    pendingCount,
    cloudEnabled: privacy.cloudSyncEnabled,
  };
}

function recordLastSyncSuccess(uid: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${LAST_SYNC_PREFIX}${uid}`, new Date().toISOString());
    window.dispatchEvent(new CustomEvent('ff:wellbeing-updated'));
  } catch {
    // ignore
  }
}

function isCloudEligible(uid: string | null | undefined): uid is string {
  if (!uid || uid === 'guest' || uid.startsWith('usr_guest')) return false;
  const privacy = loadPrivacySettings(uid);
  if (!privacy.cloudSyncEnabled) return false;
  return Boolean(auth.currentUser && auth.currentUser.uid === uid);
}

/**
 * Strips raw page titles unless explicitly opted-in, and ensures only domain-level aggregates upload.
 */
function sanitizeDomainsForCloud(
  domains: ExtensionDomainStat[],
  captureTitles: boolean
): ExtensionDomainStat[] {
  return domains.map((d) => ({
    domain: d.domain,
    seconds: Math.max(0, Math.round(d.seconds || 0)),
    category: d.category,
    visits: Math.max(0, Math.round(d.visits || 0)),
    ...(captureTitles && d.lastTitle ? { lastTitle: d.lastTitle.slice(0, 120) } : {}),
    ...(d.hourlySeconds ? { hourlySeconds: d.hourlySeconds } : {}),
  }));
}

function mergeDomainStats(
  localDomains: ExtensionDomainStat[],
  cloudDomains: ExtensionDomainStat[]
): ExtensionDomainStat[] {
  const map = new Map<string, ExtensionDomainStat>();
  for (const d of [...cloudDomains, ...localDomains]) {
    if (!d || !d.domain) continue;
    const prev = map.get(d.domain);
    if (!prev) {
      map.set(d.domain, { ...d });
    } else {
      const mergedHourly: Record<string, number> = { ...(prev.hourlySeconds || {}) };
      for (const [h, s] of Object.entries(d.hourlySeconds || {})) {
        mergedHourly[h] = Math.max(mergedHourly[h] || 0, s || 0);
      }
      map.set(d.domain, {
        ...prev,
        seconds: Math.max(prev.seconds || 0, d.seconds || 0),
        visits: Math.max(prev.visits || 0, d.visits || 0),
        category: d.category || prev.category,
        lastTitle: d.lastTitle || prev.lastTitle,
        ...(Object.keys(mergedHourly).length > 0 ? { hourlySeconds: mergedHourly } : {}),
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.seconds - a.seconds);
}

/**
 * Fetches the authoritative cloud deletionGeneration from `users/{uid}/digitalWellbeing/settings`
 * and advances the local deletionGeneration if the cloud is ahead.
 * Fails closed (`ok: false`) if the cloud check fails so stale offline items cannot resurrect deleted history.
 */
export async function syncAuthoritativeCloudDeletionGeneration(
  uid: string,
  readSettings: () => Promise<{ exists: () => boolean; data: () => Record<string, unknown> | undefined }> = () =>
    getDoc(doc(db, 'users', uid, 'digitalWellbeing', 'settings')) as Promise<{
      exists: () => boolean;
      data: () => Record<string, unknown> | undefined;
    }>
): Promise<{ ok: boolean; deletionGeneration: number }> {
  try {
    const snap = await readSettings();
    let localGen = getDeletionGeneration(uid);
    if (snap.exists()) {
      const data = snap.data();
      const cloudGen =
        typeof data?.deletionGeneration === 'number' && Number.isFinite(data.deletionGeneration)
          ? data.deletionGeneration
          : 0;
      while (localGen < cloudGen) {
        localGen = bumpDeletionGeneration(uid);
      }
      return { ok: true, deletionGeneration: Math.max(localGen, cloudGen) };
    }
    return { ok: true, deletionGeneration: localGen };
  } catch {
    return { ok: false, deletionGeneration: getDeletionGeneration(uid) };
  }
}

async function executeQueueItem(
  uid: string,
  item: WellbeingSyncQueueItem,
  authoritativeGen?: number
): Promise<boolean> {
  if (!isCloudEligible(uid) || item.ownerUid !== uid) return false;
  let effectiveGen = authoritativeGen;
  if (effectiveGen === undefined) {
    const genCheck = await syncAuthoritativeCloudDeletionGeneration(uid);
    if (!genCheck.ok) {
      // Fail-closed: cannot verify cloud deletionGeneration, keep item queued for retry
      return false;
    }
    effectiveGen = genCheck.deletionGeneration;
  }
  // Drop stale items created before the latest authoritative deletion generation
  if (item.deletionGeneration < effectiveGen) {
    return true;
  }
  const deviceId = getOrCreateWellbeingDeviceId();
  const pairedDevices = listPairedDevices(uid);
  // If user has paired devices registered, enforce D4 ownership verification before upload
  if (pairedDevices.length > 0) {
    const dev = pairedDevices.find((d) => d.deviceId === deviceId);
    const check = verifyCloudUploadOwnership({
      authUid: auth.currentUser?.uid,
      pairedOwnerUid: dev?.pairedOwnerUid,
      itemOwnerUid: item.ownerUid,
      deviceId,
      pairedDevices,
    });
    if (!check.ok) {
      if (check.error === 'DEVICE_NOT_PAIRED_OR_REVOKED') {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('ff:wellbeing-pairing-required', { detail: { deviceId } }));
        }
        // Pause upload instead of spinning in infinite exponential backoff
        return true;
      }
      throw new Error(check.error || 'CROSS_UID_UPLOAD_REJECTED');
    }
  }
  const privacy = loadPrivacySettings(uid);

  if (item.kind === 'config') {
    const customRules = loadCustomSiteRules(uid);
    const blockerConfig = loadBlockerConfig(uid);
    await setDoc(
      doc(db, 'users', uid, 'digitalWellbeing', 'settings'),
      {
        userId: uid,
        schemaVersion: 2,
        customRules,
        blockerConfig,
        privacySettings: privacy,
        updatedByDeviceId: deviceId,
        updatedAt: new Date().toISOString(),
        serverUpdatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await setDoc(
      doc(db, 'users', uid, 'digitalWellbeing', 'syncMetadata', 'devices', deviceId),
      {
        userId: uid,
        deviceId,
        lastSyncedAt: new Date().toISOString(),
        serverSyncedAt: serverTimestamp(),
      },
      { merge: true }
    );
    recordLastSyncSuccess(uid);
    return true;
  }

  if (item.kind === 'daily_summary' && item.dateStr) {
    const dayEvents = loadWellbeingEvents(uid)
      .filter((e) => e.dateStr === item.dateStr)
      .slice(0, 150)
      .map((e) => ({
        ...e,
        title: privacy.captureTitles ? e.title : undefined,
      }));
    const snapshot = loadExtensionSnapshot(uid, item.dateStr);
    const sanitizedSnapshot = snapshot
      ? {
          ...snapshot,
          domains: sanitizeDomainsForCloud(snapshot.domains, privacy.captureTitles),
        }
      : null;

    await setDoc(
      doc(db, 'users', uid, 'digitalWellbeing', 'dailySummaries', 'days', item.dateStr),
      {
        userId: uid,
        schemaVersion: 2,
        dateStr: item.dateStr,
        events: dayEvents,
        extensionSnapshot: sanitizedSnapshot,
        deviceId,
        updatedAt: new Date().toISOString(),
        serverUpdatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    recordLastSyncSuccess(uid);
    return true;
  }

  return false;
}

export async function flushWellbeingSyncQueue(uid: string | null | undefined): Promise<{
  succeeded: number;
  failed: number;
  remaining: number;
}> {
  if (!isCloudEligible(uid)) {
    return { succeeded: 0, failed: 0, remaining: uid ? loadUserSyncQueue(uid).length : 0 };
  }
  const genCheck = await syncAuthoritativeCloudDeletionGeneration(uid);
  if (!genCheck.ok) {
    // Fail-closed: do not upload queued items until authoritative cloud deletionGeneration is verified
    return { succeeded: 0, failed: 0, remaining: loadUserSyncQueue(uid).length };
  }
  const result = await processUserSyncQueue({
    activeUid: uid,
    executor: (item) => executeQueueItem(uid, item, genCheck.deletionGeneration),
  });
  return { succeeded: result.succeeded, failed: result.failed, remaining: result.remaining };
}

export async function pushWellbeingConfigToCloud(uid: string | null | undefined): Promise<void> {
  if (!uid || uid === 'guest' || uid.startsWith('usr_guest')) return;
  enqueueSyncItem({ uid, kind: 'config' });
  if (isCloudEligible(uid)) {
    await flushWellbeingSyncQueue(uid);
  }
}

export async function pushWellbeingDayToCloud(
  uid: string | null | undefined,
  dateStr: string
): Promise<void> {
  if (!uid || uid === 'guest' || uid.startsWith('usr_guest')) return;
  enqueueSyncItem({ uid, kind: 'daily_summary', dateStr });
  if (isCloudEligible(uid)) {
    await flushWellbeingSyncQueue(uid);
  }
}

export async function pullWellbeingFromCloud(
  uid: string | null | undefined,
  todayStr: string
): Promise<boolean> {
  if (!isCloudEligible(uid)) return false;
  try {
    // 1. Pull settings
    const configSnap = await getDoc(doc(db, 'users', uid, 'digitalWellbeing', 'settings'));
    let remoteResetDate: string | null = null;
    let remoteResetAtMs = 0;
    if (configSnap.exists()) {
      const data = configSnap.data() as {
        customRules?: CustomSiteRule[];
        blockerConfig?: BlockerConfig;
        privacySettings?: WellbeingPrivacySettings;
        deletionGeneration?: number;
        lastResetDate?: string;
        lastResetAt?: string;
      };
      if (typeof data.deletionGeneration === 'number' && data.deletionGeneration > getDeletionGeneration(uid)) {
        clearLocalWellbeingHistoryFull(uid);
        while (getDeletionGeneration(uid) < data.deletionGeneration) {
          bumpDeletionGeneration(uid);
        }
      }
      if (data.lastResetDate && data.lastResetAt) {
        const parsedMs = Date.parse(data.lastResetAt);
        if (Number.isFinite(parsedMs)) {
          remoteResetDate = data.lastResetDate;
          remoteResetAtMs = parsedMs;
          const localResetKey = `ff_wb_reset_at_${uid}_${data.lastResetDate}`;
          let localResetMs = 0;
          try {
            localResetMs = Date.parse(window.localStorage.getItem(localResetKey) || '') || 0;
          } catch {}
          if (parsedMs > localResetMs) {
            clearTodayWellbeingEvents(uid, data.lastResetDate);
            try {
              window.localStorage.setItem(localResetKey, data.lastResetAt);
            } catch {}
            window.dispatchEvent(
              new CustomEvent('ff:wellbeing-remote-reset', { detail: { dateStr: data.lastResetDate } })
            );
          }
        }
      }
      if (Array.isArray(data.customRules)) {
        // Cloud rules are authoritative on pull (including empty [] when all rules were deleted on another device)
        const normalizedRemote = data.customRules.filter((r): r is CustomSiteRule => Boolean(r?.domain));
        saveCustomSiteRules(uid, normalizedRemote);
      }
      if (data.blockerConfig) {
        saveBlockerConfig(uid, data.blockerConfig);
      }
      if (data.privacySettings) {
        savePrivacySettings(uid, data.privacySettings);
      }
    }

    // 2. Pull last 30 days of daily summaries for Weekly + Monthly analytics
    const dates = Array.from({ length: 30 }, (_, i) => shiftWellbeingDateStr(todayStr, i - 29));
    const dayDocs = await Promise.all(
      dates.map((dStr) =>
        getDoc(doc(db, 'users', uid, 'digitalWellbeing', 'dailySummaries', 'days', dStr)).catch(() => null)
      )
    );

    const localEvents = loadWellbeingEvents(uid);
    const eventById = new Map<string, WellbeingAwayEvent>();
    for (const ev of localEvents) eventById.set(ev.id, ev);

    let mergedAny = false;
    for (let i = 0; i < dates.length; i++) {
      const snap = dayDocs[i];
      if (!snap || !snap.exists()) continue;
      mergedAny = true;
      const dStr = dates[i];
      const data = snap.data() as {
        events?: WellbeingAwayEvent[];
        extensionSnapshot?: ExtensionSyncSnapshot | null;
        updatedAt?: string;
      };
      // If this day was reset remotely after our local snapshot, skip merging old local data
      if (remoteResetDate === dStr && remoteResetAtMs > 0) {
        const snapUpdatedMs = Date.parse(data.updatedAt || '') || 0;
        if (snapUpdatedMs <= remoteResetAtMs && (!data.events || data.events.length === 0) && !data.extensionSnapshot) {
          continue;
        }
      }
      if (Array.isArray(data.events)) {
        for (const ev of data.events) {
          if (ev?.id && !eventById.has(ev.id)) {
            eventById.set(ev.id, ev);
          }
        }
      }
      if (data.extensionSnapshot && Array.isArray(data.extensionSnapshot.domains)) {
        const localSnap = loadExtensionSnapshot(uid, dStr);
        const mergedDomains = mergeDomainStats(
          localSnap?.domains || [],
          data.extensionSnapshot.domains
        );
        saveExtensionSnapshot(uid, {
          dateStr: dStr,
          syncedAt: data.extensionSnapshot.syncedAt || new Date().toISOString(),
          domains: mergedDomains,
          idleSeconds: Math.max(localSnap?.idleSeconds || 0, data.extensionSnapshot.idleSeconds || 0),
          extensionVersion: data.extensionSnapshot.extensionVersion || localSnap?.extensionVersion,
          shieldEnabled: data.extensionSnapshot.shieldEnabled ?? localSnap?.shieldEnabled,
          shieldEvents: data.extensionSnapshot.shieldEvents || localSnap?.shieldEvents,
        });
      }
    }

    if (mergedAny) {
      const allMerged = Array.from(eventById.values()).sort(
        (a, b) => Date.parse(b.startedAt || '') - Date.parse(a.startedAt || '')
      );
      saveWellbeingEvents(uid, allMerged);
    }

    recordLastSyncSuccess(uid);
    return true;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code !== 'permission-denied') {
      console.warn('[WellbeingCloud] Pull deferred:', err);
    }
    return false;
  }
}

/**
 * Resets a single day (e.g. Today) in Cloud Firestore immediately and stamps
 * `lastResetDate` / `lastResetAt` on `settings` so other devices & extensions
 * clear their local caches for that date instead of re-merging old stats.
 */
export async function resetWellbeingDayInCloud(
  uid: string | null | undefined,
  dateStr: string
): Promise<boolean> {
  if (!uid || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const nowIso = new Date().toISOString();
  try {
    window.localStorage.setItem(`ff_wb_reset_at_${uid}_${dateStr}`, nowIso);
  } catch {}

  if (!isCloudEligible(uid)) return false;
  const deviceId = getOrCreateWellbeingDeviceId();
  try {
    await Promise.all([
      setDoc(
        doc(db, 'users', uid, 'digitalWellbeing', 'dailySummaries', 'days', dateStr),
        {
          userId: uid,
          schemaVersion: 2,
          dateStr,
          events: [],
          extensionSnapshot: null,
          deviceId,
          updatedAt: nowIso,
          serverUpdatedAt: serverTimestamp(),
        },
        { merge: true }
      ),
      setDoc(
        doc(db, 'users', uid, 'digitalWellbeing', 'settings'),
        {
          userId: uid,
          schemaVersion: 2,
          lastResetDate: dateStr,
          lastResetAt: nowIso,
          updatedByDeviceId: deviceId,
          updatedAt: nowIso,
          serverUpdatedAt: serverTimestamp(),
        },
        { merge: true }
      ),
    ]);
    recordLastSyncSuccess(uid);
    return true;
  } catch (err) {
    console.warn('[WellbeingCloud] Reset day deferred:', err);
    return false;
  }
}

/**
 * Deletes cloud Digital Wellbeing history across all Digital Wellbeing subcollections
 * (`dailySummaries/days`, `domainStats/domains`, `eventBatches/batches`) ONLY after
 * Firestore confirms deletion. Never touches Finance, Study, Tasks, Habits, or Auth.
 */
export async function deleteCloudWellbeingHistory(
  uid: string | null | undefined,
  todayStr: string
): Promise<{ confirmed: boolean; deletedDocs: number; deletionGeneration: number; error?: string }> {
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) {
    return {
      confirmed: false,
      deletedDocs: 0,
      deletionGeneration: 0,
      error: 'Sign in with Google to delete cloud history.',
    };
  }
  try {
    const deletionGeneration = bumpDeletionGeneration(uid);
    let deletedDocs = 0;

    const subcollectionPaths: Array<[string, ...string[]]> = [
      ['users', uid, 'digitalWellbeing', 'dailySummaries', 'days'],
      ['users', uid, 'digitalWellbeing', 'domainStats', 'domains'],
      ['users', uid, 'digitalWellbeing', 'eventBatches', 'batches'],
    ];

    for (const [root, ...rest] of subcollectionPaths) {
      const colRef = collection(db, root, ...rest);
      const snap = await getDocs(colRef);
      if (!snap.empty) {
        await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
        deletedDocs += snap.size;
      }
      const verifySnap = await getDocs(colRef);
      if (!verifySnap.empty) {
        return {
          confirmed: false,
          deletedDocs,
          deletionGeneration,
          error: `Cloud deletion incomplete: ${verifySnap.size} record(s) remain in ${rest.join('/')}.`,
        };
      }
    }

    // Record durable deletionGeneration in settings with schemaVersion: 2 so rules allow it
    await setDoc(
      doc(db, 'users', uid, 'digitalWellbeing', 'settings'),
      {
        userId: uid,
        schemaVersion: 2,
        deletionGeneration,
        lastCloudDeletedAt: new Date().toISOString(),
        serverUpdatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    return { confirmed: true, deletedDocs, deletionGeneration };
  } catch (err) {
    return {
      confirmed: false,
      deletedDocs: 0,
      deletionGeneration: 0,
      error: err instanceof Error ? err.message : 'Cloud deletion was not confirmed by Firebase.',
    };
  }
}

/**
 * Disconnects this device from the user's FocusFlow Digital Wellbeing account (E1)
 * without deleting cloud history.
 */
export async function disconnectWellbeingDevice(
  uid: string | null | undefined,
  deviceId = getOrCreateWellbeingDeviceId()
): Promise<{ ok: boolean; error?: string }> {
  if (!uid) return { ok: false, error: 'Missing user ID' };
  unlinkPairedDevice(uid, deviceId);
  if (auth.currentUser && auth.currentUser.uid === uid) {
    try {
      await deleteDoc(doc(db, 'users', uid, 'digitalWellbeing', 'syncMetadata', 'devices', deviceId));
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to remove device metadata from Firestore.',
      };
    }
  }
  return { ok: true };
}
