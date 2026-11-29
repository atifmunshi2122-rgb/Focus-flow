/**
 * Digital Wellbeing — Device Pairing, Identity Separation & Account-Switch Isolation (D1-D4).
 *
 * Strictly separates:
 *   - `focusflowUid` (authoritative cloud owner from Firebase Auth)
 *   - `deviceId` (local hardware/installation identifier)
 *   - `browserProfileId` (distinct Chrome vs Edge browser profile ID)
 *   - `platform` ('chrome' | 'edge' | 'macos' | 'windows')
 *
 * Chrome/Edge Google/Microsoft accounts NEVER determine cloud ownership.
 */

export type DevicePlatform = 'chrome' | 'edge' | 'macos' | 'windows';

export interface PairedDeviceRecord {
  deviceId: string;
  browserProfileId: string;
  platform: DevicePlatform;
  label: string;
  pairedOwnerUid: string;
  pairedAt: string;
  lastSeenAt: string;
  revoked: boolean;
}

export interface PairingChallenge {
  code: string;
  ownerUid: string;
  createdAtMs: number;
  expiresAtMs: number;
  used: boolean;
}

export interface PairingRateLimitState {
  windowStartMs: number;
  attempts: number;
}

const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const MAX_VERIFY_ATTEMPTS_PER_MIN = 5;

const PAIRING_STORAGE_PREFIX = 'ff_wb2_paired_devices_v1_';
const CHALLENGE_STORAGE_PREFIX = 'ff_wb2_pairing_challenge_v1_';
const RATE_LIMIT_PREFIX = 'ff_wb2_pairing_rl_v1_';
const QUARANTINE_EVENTS_PREFIX = 'ff_wb2_quarantined_events_v1_';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function resolveStorage(custom?: StorageLike): StorageLike | null {
  if (custom) return custom;
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  return null;
}

function generateSecurePairingCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

export function createPairingChallenge(
  ownerUid: string,
  nowMs = Date.now(),
  storage?: StorageLike
): PairingChallenge {
  if (!ownerUid || ownerUid === 'guest' || ownerUid.startsWith('usr_guest')) {
    throw new Error('Sign in to FocusFlow before creating a device pairing code.');
  }
  const challenge: PairingChallenge = {
    code: generateSecurePairingCode(),
    ownerUid,
    createdAtMs: nowMs,
    expiresAtMs: nowMs + CHALLENGE_TTL_MS,
    used: false,
  };
  const store = resolveStorage(storage);
  if (store) {
    store.setItem(`${CHALLENGE_STORAGE_PREFIX}${ownerUid}`, JSON.stringify(challenge));
  }
  return challenge;
}

export function verifyPairingChallenge(params: {
  ownerUid: string;
  code: string;
  deviceId: string;
  browserProfileId: string;
  platform: DevicePlatform;
  label?: string;
  nowMs?: number;
  storage?: StorageLike;
}): { ok: boolean; error?: string; device?: PairedDeviceRecord } {
  const {
    ownerUid,
    code,
    deviceId,
    browserProfileId,
    platform,
    label = `${platform.toUpperCase()} Companion`,
    nowMs = Date.now(),
    storage,
  } = params;

  if (!ownerUid || ownerUid === 'guest' || ownerUid.startsWith('usr_guest')) {
    return { ok: false, error: 'AUTHENTICATION_REQUIRED' };
  }

  const store = resolveStorage(storage);
  if (!store) return { ok: false, error: 'STORAGE_UNAVAILABLE' };

  // Rate limiting
  const rlKey = `${RATE_LIMIT_PREFIX}${ownerUid}`;
  let rl: PairingRateLimitState = { windowStartMs: nowMs, attempts: 0 };
  try {
    const rawRl = store.getItem(rlKey);
    if (rawRl) rl = JSON.parse(rawRl) as PairingRateLimitState;
  } catch {
    rl = { windowStartMs: nowMs, attempts: 0 };
  }
  if (nowMs - rl.windowStartMs > RATE_LIMIT_WINDOW_MS) {
    rl = { windowStartMs: nowMs, attempts: 0 };
  }
  rl.attempts += 1;
  store.setItem(rlKey, JSON.stringify(rl));
  if (rl.attempts > MAX_VERIFY_ATTEMPTS_PER_MIN) {
    return { ok: false, error: 'PAIRING_RATE_LIMITED' };
  }

  const chKey = `${CHALLENGE_STORAGE_PREFIX}${ownerUid}`;
  const rawCh = store.getItem(chKey);
  if (!rawCh) return { ok: false, error: 'PAIRING_CHALLENGE_NOT_FOUND' };

  let challenge: PairingChallenge;
  try {
    challenge = JSON.parse(rawCh) as PairingChallenge;
  } catch {
    return { ok: false, error: 'PAIRING_CHALLENGE_CORRUPT' };
  }

  if (challenge.used) return { ok: false, error: 'PAIRING_CODE_ALREADY_USED' };
  if (nowMs > challenge.expiresAtMs) return { ok: false, error: 'PAIRING_CODE_EXPIRED' };
  if (challenge.ownerUid !== ownerUid) return { ok: false, error: 'PAIRING_ACCOUNT_MISMATCH' };
  if (challenge.code !== code.trim().toUpperCase()) return { ok: false, error: 'INVALID_PAIRING_CODE' };

  // Single-use invalidation
  challenge.used = true;
  store.setItem(chKey, JSON.stringify(challenge));

  const nowIso = new Date(nowMs).toISOString();
  const device: PairedDeviceRecord = {
    deviceId,
    browserProfileId,
    platform,
    label,
    pairedOwnerUid: ownerUid,
    pairedAt: nowIso,
    lastSeenAt: nowIso,
    revoked: false,
  };

  const existing = listPairedDevices(ownerUid, store).filter((d) => d.deviceId !== deviceId);
  store.setItem(`${PAIRING_STORAGE_PREFIX}${ownerUid}`, JSON.stringify([device, ...existing]));
  return { ok: true, device };
}

export function listPairedDevices(ownerUid: string, storage?: StorageLike): PairedDeviceRecord[] {
  if (!ownerUid) return [];
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(`${PAIRING_STORAGE_PREFIX}${ownerUid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((d): d is PairedDeviceRecord => Boolean(d && d.pairedOwnerUid === ownerUid && !d.revoked))
      : [];
  } catch {
    return [];
  }
}

export function unlinkPairedDevice(ownerUid: string, deviceId: string, storage?: StorageLike): boolean {
  const store = resolveStorage(storage);
  if (!store || !ownerUid) return false;
  const list = listPairedDevices(ownerUid, store);
  const next = list.map((d) => (d.deviceId === deviceId ? { ...d, revoked: true } : d));
  store.setItem(`${PAIRING_STORAGE_PREFIX}${ownerUid}`, JSON.stringify(next));
  return list.some((d) => d.deviceId === deviceId);
}

/**
 * Verifies cloud upload ownership before writing any event/snapshot to Firestore (D4).
 * Rejects any cross-UID or unverified-device upload.
 */
export function verifyCloudUploadOwnership(params: {
  authUid: string | null | undefined;
  pairedOwnerUid: string | null | undefined;
  itemOwnerUid: string | null | undefined;
  deviceId: string;
  pairedDevices: PairedDeviceRecord[];
}): { ok: boolean; error?: string } {
  const { authUid, pairedOwnerUid, itemOwnerUid, deviceId, pairedDevices } = params;
  if (!authUid || authUid === 'guest' || authUid.startsWith('usr_guest')) {
    return { ok: false, error: 'UNAUTHENTICATED_USER' };
  }
  if (!pairedOwnerUid || pairedOwnerUid !== authUid) {
    return { ok: false, error: 'CROSS_UID_DEVICE_MISMATCH' };
  }
  if (!itemOwnerUid || itemOwnerUid !== authUid) {
    return { ok: false, error: 'CROSS_UID_EVENT_MISMATCH' };
  }
  const authorized = pairedDevices.some(
    (d) => d.deviceId === deviceId && d.pairedOwnerUid === authUid && !d.revoked
  );
  if (!authorized) {
    return { ok: false, error: 'DEVICE_NOT_PAIRED_OR_REVOKED' };
  }
  return { ok: true };
}

/**
 * Handles FocusFlow account switch (D3):
 *   - Never reassigns previousUid's pending events to nextUid.
 *   - Quarantines any unowned/ambiguous events instead of uploading them under nextUid.
 */
export function quarantineForeignOrUnownedEvents<T extends { ownerUid?: string }>(params: {
  activeUid: string;
  events: T[];
  storage?: StorageLike;
}): { owned: T[]; quarantinedCount: number } {
  const { activeUid, events, storage } = params;
  const owned: T[] = [];
  const foreign: T[] = [];
  for (const ev of events) {
    if (ev.ownerUid === activeUid) owned.push(ev);
    else foreign.push(ev);
  }
  if (foreign.length > 0) {
    const store = resolveStorage(storage);
    if (store) {
      try {
        const key = `${QUARANTINE_EVENTS_PREFIX}${activeUid}`;
        const prev = JSON.parse(store.getItem(key) || '[]') as T[];
        store.setItem(key, JSON.stringify([...prev, ...foreign].slice(-200)));
      } catch {
        // ignore
      }
    }
  }
  return { owned, quarantinedCount: foreign.length };
}

