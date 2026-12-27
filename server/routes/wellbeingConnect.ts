import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Router, type Request, type Response } from 'express';
import { getAdminFirestore, hasServiceAccountCredentials } from '../firebaseAdmin.js';
import { rateLimiter } from '../security.js';

const CODES_COL = 'wellbeing_connect_codes';
const TOKENS_COL = 'wellbeing_device_tokens';
const LOCAL_FALLBACK_FILE = path.resolve(process.cwd(), 'data', 'wellbeing_connect_store.json');

const RESERVED_CODES = new Set([
  '123456',
  '000000',
  '111111',
  'ABCDEF',
  'PASSWORD',
  'ADMIN1',
  'FOCUSFLOW',
  'TEST12',
]);

// Local + in-memory fallback store (used in local dev, unit tests, or when Firestore daily quota is exhausted)
interface CodeRecord {
  code: string;
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  createdAt: string;
  updatedAt: string;
  active: boolean;
}

interface DeviceTokenRecord {
  tokenHash: string;
  ownerUid: string;
  deviceId: string;
  deviceLabel: string;
  codeUsed: string;
  createdAt: string;
  lastSyncAt: string | null;
  revoked: boolean;
}

interface LiveFocusState {
  isRunning: boolean;
  isBreak: boolean;
  subjectCode: string | null;
  secondsLeft: number;
  updatedAt: string;
  updatedAtMs: number;
}

const memCodes = new Map<string, CodeRecord>();
const memOwnerToCode = new Map<string, string>();
const memTokens = new Map<string, DeviceTokenRecord>();
const memDailySummaries = new Map<string, Record<string, unknown>>();
const memSettings = new Map<string, Record<string, unknown>>();
const memFocusStates = new Map<string, LiveFocusState>();
let localStoreLoaded = false;
let testMemoryOnly = false;
let firestoreQuotaCooldownUntilMs = 0;

function isFirestoreQuotaOrUnavailableError(err: unknown): boolean {
  if (!err) return false;
  const code = (err as { code?: number | string })?.code;
  if (code === 8 || code === '8' || code === 'resource-exhausted' || code === 'unavailable') {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /RESOURCE_EXHAUSTED|Quota exceeded|UNAVAILABLE|DEADLINE_EXCEEDED/i.test(msg);
}

function shouldUseFirestore(): boolean {
  if (!hasServiceAccountCredentials()) return false;
  if (Date.now() < firestoreQuotaCooldownUntilMs) return false;
  return true;
}

function markFirestoreQuotaExhausted(err: unknown): void {
  if (isFirestoreQuotaOrUnavailableError(err)) {
    firestoreQuotaCooldownUntilMs = Date.now() + 5 * 60_000;
  }
}

function ensureLocalStoreLoaded(): void {
  if (localStoreLoaded || testMemoryOnly) return;
  localStoreLoaded = true;
  try {
    if (!fs.existsSync(LOCAL_FALLBACK_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(LOCAL_FALLBACK_FILE, 'utf8'));
    if (Array.isArray(raw?.codes)) {
      for (const rec of raw.codes as CodeRecord[]) {
        if (rec?.code && rec?.ownerUid) {
          memCodes.set(rec.code, rec);
          memOwnerToCode.set(rec.ownerUid, rec.code);
        }
      }
    }
    if (Array.isArray(raw?.tokens)) {
      for (const rec of raw.tokens as DeviceTokenRecord[]) {
        if (rec?.tokenHash) memTokens.set(rec.tokenHash, rec);
      }
    }
  } catch {
    // ignore corrupt/unreadable fallback file
  }
}

function persistLocalStore(): void {
  if (testMemoryOnly) return;
  try {
    fs.mkdirSync(path.dirname(LOCAL_FALLBACK_FILE), { recursive: true });
    fs.writeFileSync(
      LOCAL_FALLBACK_FILE,
      JSON.stringify(
        {
          codes: Array.from(memCodes.values()),
          tokens: Array.from(memTokens.values()),
          updatedAt: new Date().toISOString(),
        },
        null,
        2
      ),
      'utf8'
    );
  } catch {
    // ignore read-only serverless filesystems
  }
}

export function _resetWellbeingConnectMemoryForTests(): void {
  testMemoryOnly = true;
  localStoreLoaded = true;
  firestoreQuotaCooldownUntilMs = 0;
  memCodes.clear();
  memOwnerToCode.clear();
  memTokens.clear();
  memDailySummaries.clear();
  memSettings.clear();
  memFocusStates.clear();
}

export function normalizeConnectionCode(raw: unknown): { ok: boolean; code?: string; error?: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Connection code must be a string.' };
  }
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (cleaned.length < 6 || cleaned.length > 20) {
    return { ok: false, error: 'Code must be 6 to 20 characters (letters, numbers, or hyphens).' };
  }
  const alnumCount = cleaned.replace(/-/g, '').length;
  if (alnumCount < 4) {
    return { ok: false, error: 'Code must include at least 4 letters or numbers.' };
  }
  if (RESERVED_CODES.has(cleaned.replace(/-/g, ''))) {
    return { ok: false, error: 'That code is too common. Please choose a more unique custom code.' };
  }
  return { ok: true, code: cleaned };
}

export function generateRandomConnectionCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let raw = '';
  for (let i = 0; i < 8; i++) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return `FF-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

export function hashDeviceToken(token: string): string {
  return crypto.createHash('sha256').update(`ff_wb_dev_tok:${token}`).digest('hex');
}

function getAuthUser(req: Request): { uid: string; email: string; name: string } | null {
  const auth = (req as unknown as { auth?: { userId?: string; email?: string; name?: string } }).auth;
  if (!auth?.userId || auth.userId.startsWith('usr_guest') || auth.userId.startsWith('gst_')) {
    return null;
  }
  return {
    uid: auth.userId,
    email: auth.email || '',
    name: auth.name || auth.email || 'FocusFlow User',
  };
}

function sanitizeIncomingDomains(rawDomains: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(rawDomains)) return [];
  return rawDomains
    .slice(0, 200)
    .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object' && typeof (d as Record<string, unknown>).domain === 'string'))
    .map((d) => {
      const domain = String(d.domain).trim().toLowerCase().slice(0, 253);
      const seconds = Math.max(0, Math.min(86400, Math.round(Number(d.seconds) || 0)));
      const visits = Math.max(0, Math.min(10000, Math.round(Number(d.visits) || 0)));
      const category = typeof d.category === 'string' ? d.category.slice(0, 32) : 'neutral';
      const hourlyRaw = d.hourlySeconds && typeof d.hourlySeconds === 'object' ? (d.hourlySeconds as Record<string, unknown>) : {};
      const hourlySeconds: Record<string, number> = {};
      for (const [h, v] of Object.entries(hourlyRaw)) {
        const hn = Number(h);
        if (Number.isInteger(hn) && hn >= 0 && hn <= 23) {
          hourlySeconds[String(hn)] = Math.max(0, Math.min(3600, Math.round(Number(v) || 0)));
        }
      }
      return { domain, seconds, visits, category, hourlySeconds };
    });
}

function mergeDomainLists(
  existing: Array<Record<string, unknown>>,
  incoming: Array<Record<string, unknown>>
): Array<Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>();
  for (const item of existing) {
    if (typeof item.domain === 'string') map.set(item.domain, { ...item });
  }
  for (const inc of incoming) {
    const dom = String(inc.domain || '');
    if (!dom) continue;
    const prev = map.get(dom);
    if (!prev) {
      map.set(dom, { ...inc });
    } else {
      const mergedHourly: Record<string, number> = {
        ...((prev.hourlySeconds as Record<string, number>) || {}),
      };
      for (const [h, v] of Object.entries((inc.hourlySeconds as Record<string, number>) || {})) {
        mergedHourly[h] = Math.max(mergedHourly[h] || 0, Number(v) || 0);
      }
      map.set(dom, {
        ...prev,
        seconds: Math.max(Number(prev.seconds || 0), Number(inc.seconds || 0)),
        visits: Math.max(Number(prev.visits || 0), Number(inc.visits || 0)),
        category: inc.category || prev.category,
        hourlySeconds: mergedHourly,
      });
    }
  }
  return Array.from(map.values())
    .sort((a, b) => Number(b.seconds || 0) - Number(a.seconds || 0))
    .slice(0, 200);
}

// ============================================================================
// CORE OPERATIONS (Firestore Admin when configured, clean in-memory fallback)
// ============================================================================

function getOrCreateOwnerCodeLocal(owner: { uid: string; email: string; name: string }) {
  ensureLocalStoreLoaded();
  let code = memOwnerToCode.get(owner.uid);
  const nowIso = new Date().toISOString();
  if (!code) {
    code = generateRandomConnectionCode();
    memOwnerToCode.set(owner.uid, code);
    memCodes.set(code, {
      code,
      ownerUid: owner.uid,
      ownerEmail: owner.email,
      ownerName: owner.name,
      createdAt: nowIso,
      updatedAt: nowIso,
      active: true,
    });
    persistLocalStore();
  }
  const devices = Array.from(memTokens.values())
    .filter((t) => t.ownerUid === owner.uid && !t.revoked)
    .map((t) => ({
      deviceId: t.deviceId,
      deviceLabel: t.deviceLabel,
      lastSyncAt: t.lastSyncAt,
      createdAt: t.createdAt,
    }));
  return { code, updatedAt: memCodes.get(code)?.updatedAt || nowIso, devices };
}

async function getOrCreateOwnerCode(owner: { uid: string; email: string; name: string }): Promise<{
  code: string;
  updatedAt: string;
  devices: Array<{ deviceId: string; deviceLabel: string; lastSyncAt: string | null; createdAt: string }>;
}> {
  if (!shouldUseFirestore()) {
    return getOrCreateOwnerCodeLocal(owner);
  }

  try {
    const db = getAdminFirestore();
    const ownerDocRef = db.doc(`users/${owner.uid}/digitalWellbeing/connectCode`);
    const ownerSnap = await ownerDocRef.get();
    let code = ownerSnap.exists ? String(ownerSnap.data()?.code || '') : '';
    let updatedAt = ownerSnap.exists ? String(ownerSnap.data()?.updatedAt || '') : '';

    if (!code) {
      const nowIso = new Date().toISOString();
      code = generateRandomConnectionCode();
      updatedAt = nowIso;
      await db.runTransaction(async (tx) => {
        const codeRef = db.doc(`${CODES_COL}/${code}`);
        tx.set(codeRef, {
          code,
          ownerUid: owner.uid,
          ownerEmail: owner.email,
          ownerName: owner.name,
          createdAt: nowIso,
          updatedAt: nowIso,
          active: true,
        });
        tx.set(ownerDocRef, { userId: owner.uid, schemaVersion: 2, code, updatedAt: nowIso }, { merge: true });
      });
    }

    const tokSnap = await db
      .collection(TOKENS_COL)
      .where('ownerUid', '==', owner.uid)
      .where('revoked', '==', false)
      .limit(20)
      .get();
    const devices = tokSnap.docs.map((d) => {
      const data = d.data();
      return {
        deviceId: String(data.deviceId || d.id),
        deviceLabel: String(data.deviceLabel || 'Linked Browser'),
        lastSyncAt: data.lastSyncAt ? String(data.lastSyncAt) : null,
        createdAt: String(data.createdAt || ''),
      };
    });

    return { code, updatedAt, devices };
  } catch (err) {
    if (isFirestoreQuotaOrUnavailableError(err)) {
      markFirestoreQuotaExhausted(err);
      return getOrCreateOwnerCodeLocal(owner);
    }
    throw err;
  }
}

function setOwnerConnectionCodeLocal(
  owner: { uid: string; email: string; name: string },
  desiredCode: string
): { ok: true; code: string; updatedAt: string } | { ok: false; status: number; error: string } {
  ensureLocalStoreLoaded();
  const nowIso = new Date().toISOString();
  const existing = memCodes.get(desiredCode);
  if (existing && existing.ownerUid !== owner.uid) {
    return { ok: false, status: 409, error: `Code "${desiredCode}" is already taken. Try a different custom code.` };
  }
  const prevCode = memOwnerToCode.get(owner.uid);
  if (prevCode && prevCode !== desiredCode) {
    memCodes.delete(prevCode);
  }
  memOwnerToCode.set(owner.uid, desiredCode);
  memCodes.set(desiredCode, {
    code: desiredCode,
    ownerUid: owner.uid,
    ownerEmail: owner.email,
    ownerName: owner.name,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
    active: true,
  });
  persistLocalStore();
  return { ok: true, code: desiredCode, updatedAt: nowIso };
}

async function setOwnerConnectionCode(
  owner: { uid: string; email: string; name: string },
  desiredCode: string
): Promise<{ ok: true; code: string; updatedAt: string } | { ok: false; status: number; error: string }> {
  if (!shouldUseFirestore()) {
    return setOwnerConnectionCodeLocal(owner, desiredCode);
  }

  const nowIso = new Date().toISOString();
  const db = getAdminFirestore();
  const ownerDocRef = db.doc(`users/${owner.uid}/digitalWellbeing/connectCode`);
  const nextCodeRef = db.doc(`${CODES_COL}/${desiredCode}`);

  try {
    await db.runTransaction(async (tx) => {
      const [ownerSnap, nextSnap] = await Promise.all([tx.get(ownerDocRef), tx.get(nextCodeRef)]);
      if (nextSnap.exists && nextSnap.data()?.ownerUid !== owner.uid) {
        throw new Error('CODE_TAKEN');
      }
      const prevCode = ownerSnap.exists ? String(ownerSnap.data()?.code || '') : '';
      if (prevCode && prevCode !== desiredCode) {
        tx.delete(db.doc(`${CODES_COL}/${prevCode}`));
      }
      tx.set(nextCodeRef, {
        code: desiredCode,
        ownerUid: owner.uid,
        ownerEmail: owner.email,
        ownerName: owner.name,
        createdAt: nextSnap.exists ? nextSnap.data()?.createdAt || nowIso : nowIso,
        updatedAt: nowIso,
        active: true,
      });
      tx.set(ownerDocRef, { userId: owner.uid, schemaVersion: 2, code: desiredCode, updatedAt: nowIso }, { merge: true });
    });
    return { ok: true, code: desiredCode, updatedAt: nowIso };
  } catch (err) {
    if (err instanceof Error && err.message === 'CODE_TAKEN') {
      return { ok: false, status: 409, error: `Code "${desiredCode}" is already taken. Try a different custom code.` };
    }
    if (isFirestoreQuotaOrUnavailableError(err)) {
      markFirestoreQuotaExhausted(err);
      return setOwnerConnectionCodeLocal(owner, desiredCode);
    }
    throw err;
  }
}

function revokeOwnerDeviceLocal(ownerUid: string, deviceId: string): number {
  ensureLocalStoreLoaded();
  let count = 0;
  for (const [k, rec] of memTokens.entries()) {
    if (rec.ownerUid === ownerUid && rec.deviceId === deviceId && !rec.revoked) {
      memTokens.set(k, { ...rec, revoked: true });
      count++;
    }
  }
  if (count > 0) persistLocalStore();
  return count;
}

async function revokeOwnerDevice(ownerUid: string, deviceId: string): Promise<number> {
  if (!shouldUseFirestore()) {
    return revokeOwnerDeviceLocal(ownerUid, deviceId);
  }
  try {
    const db = getAdminFirestore();
    const snap = await db
      .collection(TOKENS_COL)
      .where('ownerUid', '==', ownerUid)
      .where('deviceId', '==', deviceId)
      .get();
    let count = 0;
    for (const d of snap.docs) {
      await d.ref.update({ revoked: true });
      count++;
    }
    return count;
  } catch (err) {
    if (isFirestoreQuotaOrUnavailableError(err)) {
      markFirestoreQuotaExhausted(err);
      return revokeOwnerDeviceLocal(ownerUid, deviceId);
    }
    throw err;
  }
}

export async function redeemConnectionCode(params: {
  rawCode: unknown;
  deviceId: string;
  deviceLabel: string;
}): Promise<
  | { ok: true; deviceToken: string; ownerName: string; code: string }
  | { ok: false; status: number; error: string }
> {
  const norm = normalizeConnectionCode(params.rawCode);
  if (!norm.ok || !norm.code) {
    return { ok: false, status: 400, error: norm.error || 'Invalid connection code.' };
  }
  const code = norm.code;
  const cleanDeviceId = String(params.deviceId || '').trim().slice(0, 64) || `ext_${Date.now().toString(36)}`;
  const cleanLabel = String(params.deviceLabel || 'Chrome Extension').trim().slice(0, 64);
  const nowIso = new Date().toISOString();

  let codeDoc: CodeRecord | null = null;
  let useLocal = !shouldUseFirestore();
  if (!useLocal) {
    try {
      const db = getAdminFirestore();
      const snap = await db.doc(`${CODES_COL}/${code}`).get();
      if (snap.exists) {
        codeDoc = snap.data() as CodeRecord;
      }
    } catch (err) {
      if (isFirestoreQuotaOrUnavailableError(err)) {
        markFirestoreQuotaExhausted(err);
        useLocal = true;
      } else {
        throw err;
      }
    }
  }
  if (useLocal || !codeDoc) {
    ensureLocalStoreLoaded();
    codeDoc = memCodes.get(code) || codeDoc;
  }

  if (!codeDoc || !codeDoc.active || !codeDoc.ownerUid) {
    return { ok: false, status: 404, error: 'Connection code not found. Double-check the code in FocusFlow.' };
  }

  const deviceToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashDeviceToken(deviceToken);

  const tokenRecord: DeviceTokenRecord = {
    tokenHash,
    ownerUid: codeDoc.ownerUid,
    deviceId: cleanDeviceId,
    deviceLabel: cleanLabel,
    codeUsed: code,
    createdAt: nowIso,
    lastSyncAt: null,
    revoked: false,
  };

  if (useLocal) {
    memTokens.set(tokenHash, tokenRecord);
    persistLocalStore();
  } else {
    try {
      const db = getAdminFirestore();
      await db.doc(`${TOKENS_COL}/${tokenHash}`).set(tokenRecord);
    } catch (err) {
      if (isFirestoreQuotaOrUnavailableError(err)) {
        markFirestoreQuotaExhausted(err);
        memTokens.set(tokenHash, tokenRecord);
        persistLocalStore();
      } else {
        throw err;
      }
    }
  }

  return {
    ok: true,
    deviceToken,
    ownerName: codeDoc.ownerName || 'FocusFlow User',
    code,
  };
}

function getEffectiveLiveFocusState(raw: unknown): LiveFocusState | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<LiveFocusState>;
  const updatedAtMs = Number(s.updatedAtMs || 0);
  const stale = updatedAtMs > 0 && Date.now() - updatedAtMs > 3 * 60 * 60 * 1000;
  return {
    isRunning: stale ? false : Boolean(s.isRunning),
    isBreak: stale ? false : Boolean(s.isBreak),
    subjectCode: typeof s.subjectCode === 'string' ? s.subjectCode.slice(0, 64) : null,
    secondsLeft: Math.max(0, Math.round(Number(s.secondsLeft || 0))),
    updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : new Date().toISOString(),
    updatedAtMs,
  };
}

export async function setOwnerLiveFocusState(
  ownerUid: string,
  patch: { isRunning: boolean; isBreak: boolean; subjectCode?: string | null; secondsLeft?: number }
): Promise<LiveFocusState> {
  const nowMs = Date.now();
  const state: LiveFocusState = {
    isRunning: Boolean(patch.isRunning),
    isBreak: Boolean(patch.isBreak),
    subjectCode: typeof patch.subjectCode === 'string' && patch.subjectCode.trim()
      ? patch.subjectCode.trim().slice(0, 64)
      : null,
    secondsLeft: Math.max(0, Math.round(Number(patch.secondsLeft || 0))),
    updatedAt: new Date(nowMs).toISOString(),
    updatedAtMs: nowMs,
  };
  memFocusStates.set(ownerUid, state);

  if (shouldUseFirestore()) {
    try {
      const db = getAdminFirestore();
      await db.doc(`users/${ownerUid}/digitalWellbeing/settings`).set(
        { userId: ownerUid, schemaVersion: 2, liveFocusState: state, updatedAt: state.updatedAt },
        { merge: true }
      );
    } catch (err) {
      markFirestoreQuotaExhausted(err);
    }
  }
  return state;
}

export async function getOwnerConnectSummary(
  ownerUid: string,
  dateStr: string
): Promise<{
  dateStr: string;
  extensionSnapshot: Record<string, unknown> | null;
  liveFocusState: LiveFocusState | null;
}> {
  ensureLocalStoreLoaded();
  const dayKey = `${ownerUid}:${dateStr}`;
  const localDoc = memDailySummaries.get(dayKey);
  let localSnap = (localDoc?.extensionSnapshot as Record<string, unknown> | undefined) || null;
  let liveFocusState = getEffectiveLiveFocusState(memFocusStates.get(ownerUid));

  if (shouldUseFirestore()) {
    try {
      const db = getAdminFirestore();
      const [daySnap, settingsSnap] = await Promise.all([
        db.doc(`users/${ownerUid}/digitalWellbeing/dailySummaries/days/${dateStr}`).get(),
        db.doc(`users/${ownerUid}/digitalWellbeing/settings`).get(),
      ]);
      const cloudSnap = daySnap.exists
        ? ((daySnap.data()?.extensionSnapshot as Record<string, unknown> | undefined) || null)
        : null;
      if (cloudSnap) {
        const cloudDomains = Array.isArray(cloudSnap.domains)
          ? (cloudSnap.domains as Array<Record<string, unknown>>)
          : [];
        const localDomains = Array.isArray(localSnap?.domains)
          ? (localSnap!.domains as Array<Record<string, unknown>>)
          : [];
        const merged = mergeDomainLists(cloudDomains, localDomains);
        localSnap = {
          ...cloudSnap,
          ...(localSnap || {}),
          domains: merged,
          idleSeconds: Math.max(Number(cloudSnap.idleSeconds || 0), Number(localSnap?.idleSeconds || 0)),
        };
      }
      if (!liveFocusState && settingsSnap.exists) {
        liveFocusState = getEffectiveLiveFocusState(settingsSnap.data()?.liveFocusState);
      }
    } catch (err) {
      markFirestoreQuotaExhausted(err);
    }
  }

  return {
    dateStr,
    extensionSnapshot: localSnap,
    liveFocusState,
  };
}

function syncWithDeviceTokenLocal(
  tokenHash: string,
  dateStr: string,
  incomingDomains: Array<Record<string, unknown>>,
  idleSeconds: number,
  shieldEnabled: boolean,
  syncedAt: string
): { ok: true; syncedAt: string; blockerConfig?: unknown; customRules?: unknown; liveFocusState?: LiveFocusState | null } | { ok: false; status: number; error: string } {
  ensureLocalStoreLoaded();
  const rec = memTokens.get(tokenHash);
  if (!rec || rec.revoked) {
    return { ok: false, status: 401, error: 'Device disconnected or token revoked.' };
  }
  const dayKey = `${rec.ownerUid}:${dateStr}`;
  const prevDoc = memDailySummaries.get(dayKey);
  const prevDomains = Array.isArray((prevDoc?.extensionSnapshot as Record<string, unknown> | undefined)?.domains)
    ? ((prevDoc?.extensionSnapshot as Record<string, unknown>).domains as Array<Record<string, unknown>>)
    : [];
  const mergedDomains = mergeDomainLists(prevDomains, incomingDomains);
  memDailySummaries.set(dayKey, {
    userId: rec.ownerUid,
    schemaVersion: 2,
    dateStr,
    extensionSnapshot: {
      dateStr,
      syncedAt,
      domains: mergedDomains,
      idleSeconds,
      extensionVersion: '2.0.0',
      shieldEnabled,
      deviceId: rec.deviceId,
    },
    deviceId: rec.deviceId,
    updatedAt: syncedAt,
  });
  memTokens.set(tokenHash, { ...rec, lastSyncAt: syncedAt });
  persistLocalStore();
  const settings = memSettings.get(rec.ownerUid) || {};
  return {
    ok: true,
    syncedAt,
    blockerConfig: settings.blockerConfig,
    customRules: settings.customRules,
    liveFocusState: getEffectiveLiveFocusState(memFocusStates.get(rec.ownerUid) || settings.liveFocusState),
  };
}

export async function syncWithDeviceToken(params: {
  deviceToken: string;
  dateStr: string;
  domains: unknown;
  idleSeconds?: number;
  shieldEnabled?: boolean;
  deviceId?: string;
}): Promise<
  | { ok: true; syncedAt: string; blockerConfig?: unknown; customRules?: unknown; liveFocusState?: LiveFocusState | null }
  | { ok: false; status: number; error: string }
> {
  if (!params.deviceToken || params.deviceToken.length < 20) {
    return { ok: false, status: 401, error: 'Missing or invalid device token.' };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.dateStr || '')) {
    return { ok: false, status: 400, error: 'Invalid dateStr (expected YYYY-MM-DD).' };
  }

  const tokenHash = hashDeviceToken(params.deviceToken);
  const syncedAt = new Date().toISOString();
  const incomingDomains = sanitizeIncomingDomains(params.domains);
  const idleSeconds = Math.max(0, Math.min(86400, Math.round(Number(params.idleSeconds) || 0)));

  if (!shouldUseFirestore()) {
    return syncWithDeviceTokenLocal(tokenHash, params.dateStr, incomingDomains, idleSeconds, Boolean(params.shieldEnabled), syncedAt);
  }

  try {
    const db = getAdminFirestore();
    const tokRef = db.doc(`${TOKENS_COL}/${tokenHash}`);
    const tokSnap = await tokRef.get();
    if (!tokSnap.exists) {
      ensureLocalStoreLoaded();
      if (memTokens.has(tokenHash)) {
        return syncWithDeviceTokenLocal(tokenHash, params.dateStr, incomingDomains, idleSeconds, Boolean(params.shieldEnabled), syncedAt);
      }
      return { ok: false, status: 401, error: 'Invalid device token.' };
    }
    const rec = tokSnap.data() as DeviceTokenRecord;
    if (rec.revoked || !rec.ownerUid) {
      return { ok: false, status: 401, error: 'Device has been disconnected from FocusFlow.' };
    }

    const dayRef = db.doc(`users/${rec.ownerUid}/digitalWellbeing/dailySummaries/days/${params.dateStr}`);
    const settingsRef = db.doc(`users/${rec.ownerUid}/digitalWellbeing/settings`);
    const [daySnap, settingsSnap] = await Promise.all([dayRef.get(), settingsRef.get()]);

    const prevDomains =
      daySnap.exists && Array.isArray(daySnap.data()?.extensionSnapshot?.domains)
        ? (daySnap.data()?.extensionSnapshot?.domains as Array<Record<string, unknown>>)
        : [];
    const mergedDomains = mergeDomainLists(prevDomains, incomingDomains);

    await dayRef.set(
      {
        userId: rec.ownerUid,
        schemaVersion: 2,
        dateStr: params.dateStr,
        extensionSnapshot: {
          dateStr: params.dateStr,
          syncedAt,
          domains: mergedDomains,
          idleSeconds: Math.max(Number(daySnap.data()?.extensionSnapshot?.idleSeconds || 0), idleSeconds),
          extensionVersion: '2.0.0',
          shieldEnabled: Boolean(params.shieldEnabled),
          deviceId: rec.deviceId,
        },
        deviceId: rec.deviceId,
        updatedAt: syncedAt,
      },
      { merge: true }
    );
    await tokRef.update({ lastSyncAt: syncedAt }).catch(() => {});

    const settingsData = settingsSnap.exists ? settingsSnap.data() : null;
    const liveFocusState = getEffectiveLiveFocusState(
      memFocusStates.get(rec.ownerUid) || settingsData?.liveFocusState
    );
    return {
      ok: true,
      syncedAt,
      blockerConfig: settingsData?.blockerConfig,
      customRules: settingsData?.customRules,
      liveFocusState,
    };
  } catch (err) {
    if (isFirestoreQuotaOrUnavailableError(err)) {
      markFirestoreQuotaExhausted(err);
      return syncWithDeviceTokenLocal(tokenHash, params.dateStr, incomingDomains, idleSeconds, Boolean(params.shieldEnabled), syncedAt);
    }
    throw err;
  }
}

// ============================================================================
// EXPRESS ROUTERS
// ============================================================================

/** Public router (mounted BEFORE requireUserContext) — rate-limited for extension code redeem & token sync */
export const wellbeingConnectPublicRouter = Router();

wellbeingConnectPublicRouter.post(
  '/wellbeing/connect/redeem',
  rateLimiter({
    windowMs: 60_000,
    maxRequests: 10,
    keyPrefix: 'wb_connect_redeem',
    message: 'Too many code attempts. Please wait a minute.',
  }),
  async (req: Request, res: Response) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const result = await redeemConnectionCode({
        rawCode: body.code,
        deviceId: typeof body.deviceId === 'string' ? body.deviceId : '',
        deviceLabel: typeof body.deviceLabel === 'string' ? body.deviceLabel : 'Chrome Extension',
      });
      if (!result.ok) {
        res.status(result.status).json({ ok: false, error: result.error });
        return;
      }
      res.status(200).json(result);
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Redeem failed.' });
    }
  }
);

wellbeingConnectPublicRouter.post(
  '/wellbeing/connect/sync',
  rateLimiter({ windowMs: 60_000, maxRequests: 60 }),
  async (req: Request, res: Response) => {
    try {
      const deviceToken = String(req.headers['x-wellbeing-device-token'] || '').trim();
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const result = await syncWithDeviceToken({
        deviceToken,
        dateStr: String(body.dateStr || ''),
        domains: body.domains,
        idleSeconds: Number(body.idleSeconds || 0),
        shieldEnabled: Boolean(body.shieldEnabled),
        deviceId: typeof body.deviceId === 'string' ? body.deviceId : undefined,
      });
      if (!result.ok) {
        res.status(result.status).json({ ok: false, error: result.error });
        return;
      }
      res.status(200).json(result);
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Sync failed.' });
    }
  }
);

/** Authenticated owner router (mounted AFTER requireUserContext) */
export const wellbeingConnectOwnerRouter = Router();

wellbeingConnectOwnerRouter.get('/wellbeing/connect-code', async (req: Request, res: Response) => {
  const owner = getAuthUser(req);
  if (!owner) {
    res.status(401).json({ ok: false, error: 'Sign in with Google to manage your Extension Connection Code.' });
    return;
  }
  try {
    const info = await getOrCreateOwnerCode(owner);
    res.status(200).json({ ok: true, ...info });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to load code.' });
  }
});

wellbeingConnectOwnerRouter.post('/wellbeing/connect-code', async (req: Request, res: Response) => {
  const owner = getAuthUser(req);
  if (!owner) {
    res.status(401).json({ ok: false, error: 'Sign in with Google to customize your Extension Connection Code.' });
    return;
  }
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    let nextCode: string;
    if (body.regenerate) {
      nextCode = generateRandomConnectionCode();
    } else {
      const norm = normalizeConnectionCode(body.customCode);
      if (!norm.ok || !norm.code) {
        res.status(400).json({ ok: false, error: norm.error || 'Invalid custom code.' });
        return;
      }
      nextCode = norm.code;
    }
    const result = await setOwnerConnectionCode(owner, nextCode);
    if (!result.ok) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }
    res.status(200).json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to save code.' });
  }
});

wellbeingConnectOwnerRouter.delete('/wellbeing/connect-code/devices/:deviceId', async (req: Request, res: Response) => {
  const owner = getAuthUser(req);
  if (!owner) {
    res.status(401).json({ ok: false, error: 'Unauthorized' });
    return;
  }
  try {
    const revokedCount = await revokeOwnerDevice(owner.uid, String(req.params.deviceId || ''));
    res.status(200).json({ ok: true, revokedCount });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to revoke device.' });
  }
});

wellbeingConnectOwnerRouter.post('/wellbeing/connect/focus-state', async (req: Request, res: Response) => {
  const owner = getAuthUser(req);
  if (!owner) {
    res.status(401).json({ ok: false, error: 'Unauthorized' });
    return;
  }
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const liveFocusState = await setOwnerLiveFocusState(owner.uid, {
      isRunning: Boolean(body.isRunning),
      isBreak: Boolean(body.isBreak),
      subjectCode: typeof body.subjectCode === 'string' ? body.subjectCode : null,
      secondsLeft: Number(body.secondsLeft || 0),
    });
    res.status(200).json({ ok: true, liveFocusState });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to update live focus state.' });
  }
});

wellbeingConnectOwnerRouter.get('/wellbeing/connect/summary', async (req: Request, res: Response) => {
  const owner = getAuthUser(req);
  if (!owner) {
    res.status(401).json({ ok: false, error: 'Unauthorized' });
    return;
  }
  const dateStr = String(req.query.dateStr || new Date().toISOString().slice(0, 10));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    res.status(400).json({ ok: false, error: 'Invalid dateStr (expected YYYY-MM-DD).' });
    return;
  }
  try {
    const summary = await getOwnerConnectSummary(owner.uid, dateStr);
    res.status(200).json({ ok: true, ...summary });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to load summary.' });
  }
});
