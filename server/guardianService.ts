/**
 * FocusFlow Guardian — Stage 2 Backend Service
 *
 * Implements consent-first Family Circle management and cryptographically secure
 * short-lived Device Pairing with SHA-256 token hashing at rest, replay protection,
 * role-based authorization, and immutable audit logging.
 *
 * Security Invariants:
 * - Never trust client-provided userId, familyId, role, or device ownership.
 * - Never allow a client to self-assign 'owner' or 'guardian'.
 * - Never use permanent pairing codes.
 * - Never fabricate online/connected status without a real heartbeat.
 */

import crypto from 'crypto';
import { getAdminFirestore, hasServiceAccountCredentials } from './firebaseAdmin.js';

export type GuardianRole = 'owner' | 'guardian' | 'child';
export type GuardianPlatform = 'pwa' | 'android' | 'ios' | 'windows';
export type GuardianInvitationStatus = 'pending' | 'accepted' | 'rejected' | 'revoked' | 'expired';
export type GuardianPairingStatus = 'pending' | 'approved' | 'cancelled' | 'expired';
export type GuardianDeviceStatus = 'pending' | 'paired' | 'connected' | 'offline' | 'revoked' | 'error';

export interface GuardianFamily {
  id: string;
  name: string;
  ownerUid: string;
  memberUids: string[];
  guardianUids: string[];
  createdAt: string;
  updatedAt: string;
}

export interface GuardianMembership {
  id: string; // `${familyId}_${userId}`
  familyId: string;
  userId: string;
  displayName: string;
  email: string;
  role: GuardianRole;
  status: 'active' | 'removed' | 'left';
  joinedAt: string;
  updatedAt: string;
}

export interface GuardianInvitation {
  id: string;
  familyId: string;
  familyName: string;
  inviterUid: string;
  inviterName: string;
  inviteeEmail: string;
  targetRole: 'guardian' | 'child'; // Never 'owner' via invitation
  tokenHash: string; // SHA-256 of raw invite token
  status: GuardianInvitationStatus;
  expiresAt: string;
  createdAt: string;
  respondedAt?: string;
  acceptedByUid?: string;
}

export interface GuardianPairingSession {
  id: string;
  familyId: string;
  createdByUid: string;
  deviceNickname: string;
  targetPlatform: GuardianPlatform;
  tokenHash: string; // SHA-256 of raw pairing token
  manualCodeHash: string; // SHA-256 of normalized manual pairing code
  consentConfirmedByGuardian: boolean;
  status: GuardianPairingStatus;
  expiresAt: string;
  createdAt: string;
  approvedAt?: string;
  approvedByUid?: string;
  deviceId?: string;
}

export type GuardianUsageAccessStatus = 'granted' | 'denied' | 'unknown' | 'unsupported';
export type GuardianUsageCategory =
  | 'productivity'
  | 'social'
  | 'video'
  | 'games'
  | 'education'
  | 'communication'
  | 'other'
  | 'unknown';

export interface GuardianAppUsageSummary {
  packageName: string;
  appName: string;
  foregroundMs: number;
  category: GuardianUsageCategory;
  lastUsedAt: string | null;
}

export interface GuardianDeviceUsageDaily {
  id: string; // `${deviceId}_${dateStr}`
  familyId: string;
  deviceId: string;
  ownerUid: string;
  dateStr: string; // YYYY-MM-DD
  timezone: string;
  totalForegroundMs: number;
  firstObservedAt: string | null;
  lastObservedAt: string | null;
  apps: GuardianAppUsageSummary[];
  idempotencyKey: string;
  aggregatedAt: string;
  syncedAt: string;
}

export interface GuardianDevice {
  id: string;
  familyId: string;
  ownerUid: string; // Authenticated user who paired the device
  devicePublicId: string; // Cryptographic/installation device ID (never name alone)
  nickname: string;
  platform: GuardianPlatform;
  osVersion: string;
  status: GuardianDeviceStatus;
  consentAccepted: boolean;
  consentAcceptedAt: string;
  pairedAt: string;
  lastSeenAt: string | null;
  revokedAt?: string;
  revokedByUid?: string;
  deviceSessionHash: string; // SHA-256 of device session secret
  usageAccessStatus?: GuardianUsageAccessStatus;
  usageAccessCheckedAt?: string | null;
  lastUsageSyncAt?: string | null;
  capabilities?: string[];
  appVersion?: string;
  sdkInt?: number;
}

export interface GuardianAuditEvent {
  id: string;
  familyId: string;
  actorUid: string;
  action: string;
  targetId?: string;
  summary: string;
  createdAt: string;
}

export type GuardianLiveSessionType =
  | 'screen_share'
  | 'camera_view'
  | 'microphone_audio'
  | 'screenshot';
export type GuardianLiveSessionStatus =
  | 'requested'
  | 'accepted'
  | 'rejected'
  | 'permission_required'
  | 'connecting'
  | 'live'
  | 'capture_blocked'
  | 'ended'
  | 'expired'
  | 'failed'
  | 'revoked';

export interface GuardianEphemeralScreenshot {
  sessionId: string;
  familyId: string;
  deviceId: string;
  deviceNickname: string;
  mimeType: 'image/png' | 'image/jpeg';
  imageBase64: string;
  capturedAt: string;
  expiresAt: string;
}

export interface GuardianLiveSignalMessage {
  id: string;
  senderRole: 'requester' | 'device';
  kind: 'offer' | 'answer' | 'ice_candidate';
  payload: string;
  createdAt: string;
}

export interface GuardianLiveSession {
  sessionId: string;
  familyId: string;
  deviceId: string;
  requesterUid: string;
  requesterName: string;
  deviceOwnerUid: string;
  deviceNickname: string;
  sessionType: GuardianLiveSessionType;
  cameraFacing?: 'front' | 'back';
  status: GuardianLiveSessionStatus;
  requestedAt: string;
  acceptedAt?: string;
  connectedAt?: string;
  endedAt?: string;
  expiresAt: string;
  lastHeartbeatAt?: string;
  terminationReason?: string;
  consentVersion: string;
  signals: GuardianLiveSignalMessage[];
}

export interface GuardianIceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface GuardianMemoryStore {
  families: Map<string, GuardianFamily>;
  memberships: Map<string, GuardianMembership>;
  invitations: Map<string, GuardianInvitation>;
  pairingSessions: Map<string, GuardianPairingSession>;
  devices: Map<string, GuardianDevice>;
  dailyUsage: Map<string, GuardianDeviceUsageDaily>;
  liveSessions: Map<string, GuardianLiveSession>;
  screenshots: Map<string, GuardianEphemeralScreenshot>;
  auditEvents: GuardianAuditEvent[];
}

export function createGuardianMemoryStore(): GuardianMemoryStore {
  return {
    families: new Map(),
    memberships: new Map(),
    invitations: new Map(),
    pairingSessions: new Map(),
    devices: new Map(),
    dailyUsage: new Map(),
    liveSessions: new Map(),
    screenshots: new Map(),
    auditEvents: [],
  };
}

export const defaultGuardianStore = createGuardianMemoryStore();

export class GuardianServiceError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 400,
    public readonly code: string = 'GUARDIAN_ERROR'
  ) {
    super(message);
    this.name = 'GuardianServiceError';
  }
}

export function hashGuardianToken(raw: string): string {
  return crypto.createHash('sha256').update(raw.trim(), 'utf8').digest('hex');
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function generateManualPairingCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return `FG-${out.slice(0, 4)}-${out.slice(4, 8)}`;
}

function normalizeManualCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

const VALID_PLATFORMS: ReadonlySet<GuardianPlatform> = new Set(['pwa', 'android', 'ios', 'windows']);
const VALID_USAGE_ACCESS_STATUSES: ReadonlySet<GuardianUsageAccessStatus> = new Set([
  'granted',
  'denied',
  'unknown',
  'unsupported',
]);
const VALID_USAGE_CATEGORIES: ReadonlySet<GuardianUsageCategory> = new Set([
  'productivity',
  'social',
  'video',
  'games',
  'education',
  'communication',
  'other',
  'unknown',
]);
const VALID_CAPABILITIES: ReadonlySet<string> = new Set([
  'usage_stats',
  'workmanager_sync',
  'keystore_storage',
]);
const MAX_DAILY_FOREGROUND_MS = 24 * 60 * 60 * 1000;
const DATE_STR_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface ActorIdentity {
  uid: string;
  name?: string;
  email?: string;
}

const PAIRING_TTL_MS = 10 * 60_000; // 10 minutes
const INVITATION_TTL_MS = 48 * 60 * 60_000; // 48 hours

// Simple per-store async mutex to serialize multi-step operations in memory
const storeLocks = new WeakMap<GuardianMemoryStore, Promise<void>>();

async function withStoreLock<T>(store: GuardianMemoryStore, fn: () => Promise<T> | T): Promise<T> {
  const prev = storeLocks.get(store) || Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((res) => {
    release = res;
  });
  storeLocks.set(store, prev.then(() => next));
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

function appendAudit(
  store: GuardianMemoryStore,
  entry: Omit<GuardianAuditEvent, 'id' | 'createdAt'>,
  now: Date
): GuardianAuditEvent {
  const ev: GuardianAuditEvent = {
    id: `gaud_${now.getTime()}_${crypto.randomBytes(4).toString('hex')}`,
    ...entry,
    createdAt: now.toISOString(),
  };
  store.auditEvents.unshift(ev);
  if (store.auditEvents.length > 500) {
    store.auditEvents.length = 500;
  }
  return ev;
}

function requireActiveMembership(
  store: GuardianMemoryStore,
  familyId: string,
  uid: string
): { family: GuardianFamily; membership: GuardianMembership } {
  const family = store.families.get(familyId);
  if (!family) {
    throw new GuardianServiceError('Family not found', 404, 'FAMILY_NOT_FOUND');
  }
  const membership = store.memberships.get(`${familyId}_${uid}`);
  if (!membership || membership.status !== 'active' || !family.memberUids.includes(uid)) {
    throw new GuardianServiceError('Unauthorized: Not an active member of this family', 403, 'NOT_A_MEMBER');
  }
  return { family, membership };
}

function requireGuardianOrOwner(
  store: GuardianMemoryStore,
  familyId: string,
  uid: string
): { family: GuardianFamily; membership: GuardianMembership } {
  const { family, membership } = requireActiveMembership(store, familyId, uid);
  if (membership.role !== 'owner' && membership.role !== 'guardian') {
    throw new GuardianServiceError(
      'Forbidden: Only a Guardian or Owner can perform this action',
      403,
      'GUARDIAN_ROLE_REQUIRED'
    );
  }
  return { family, membership };
}

function isProductionRuntime(): boolean {
  if (process.env.FIRESTORE_EMULATOR_HOST) return false;
  return (
    process.env.NODE_ENV === 'production' ||
    process.env.VERCEL === '1' ||
    process.env.VERCEL_ENV === 'production' ||
    process.env.VERCEL_ENV === 'preview'
  );
}

async function mirrorToFirestore(collection: string, docId: string, data: unknown): Promise<void> {
  if (!hasServiceAccountCredentials()) {
    if (isProductionRuntime()) {
      throw new GuardianServiceError(
        'Guardian requires valid Firebase Admin service account credentials in production.',
        503,
        'GUARDIAN_FIREBASE_NOT_CONFIGURED'
      );
    }
    return;
  }
  try {
    const db = getAdminFirestore();
    await db.collection(collection).doc(docId).set(data as Record<string, unknown>, { merge: true });
  } catch (err) {
    console.error(`[Guardian] Firestore mirror failed for ${collection}/${docId}:`, err);
    if (isProductionRuntime()) {
      throw new GuardianServiceError(
        `Guardian persistence error while writing ${collection}.`,
        503,
        'GUARDIAN_PERSISTENCE_ERROR'
      );
    }
  }
}

async function deleteFromFirestore(collection: string, docId: string): Promise<void> {
  if (!hasServiceAccountCredentials()) {
    if (isProductionRuntime()) {
      throw new GuardianServiceError(
        'Guardian requires valid Firebase Admin service account credentials in production.',
        503,
        'GUARDIAN_FIREBASE_NOT_CONFIGURED'
      );
    }
    return;
  }
  try {
    const db = getAdminFirestore();
    await db.collection(collection).doc(docId).delete();
  } catch (err) {
    console.error(`[Guardian] Firestore delete failed for ${collection}/${docId}:`, err);
    if (isProductionRuntime()) {
      throw new GuardianServiceError(
        `Guardian persistence error while deleting ${collection}.`,
        503,
        'GUARDIAN_PERSISTENCE_ERROR'
      );
    }
  }
}

export interface FirestoreLikeDoc {
  id: string;
  data: () => Record<string, unknown>;
}

export interface FirestoreLikeCollection {
  get: () => Promise<{ docs: FirestoreLikeDoc[] }>;
  orderBy?: (field: string, dir?: 'asc' | 'desc') => { limit: (n: number) => { get: () => Promise<{ docs: FirestoreLikeDoc[] }> } };
}

export interface FirestoreLike {
  collection: (name: string) => FirestoreLikeCollection;
}

const hydrationState = new WeakMap<
  GuardianMemoryStore,
  { lastHydratedAt: number; inFlight: Promise<void> | null }
>();

export async function hydrateGuardianStoreFromFirestore(
  store: GuardianMemoryStore,
  dbOverride?: FirestoreLike,
  now: Date = new Date()
): Promise<void> {
  if (!dbOverride && !hasServiceAccountCredentials()) return;
  const db = dbOverride || (getAdminFirestore() as unknown as FirestoreLike);

  const auditCol = db.collection('guardianAuditEvents');
  const [
    familiesSnap,
    membershipsSnap,
    invitationsSnap,
    pairingSnap,
    devicesSnap,
    usageSnap,
    liveSnap,
    screenshotsSnap,
    auditSnap,
  ] = await Promise.all([
    db.collection('guardianFamilies').get(),
    db.collection('guardianMemberships').get(),
    db.collection('guardianInvitations').get(),
    db.collection('guardianPairingSessions').get(),
    db.collection('guardianDevices').get(),
    db.collection('guardianDeviceUsageDaily').get(),
    db.collection('guardianLiveSessions').get(),
    db.collection('guardianLiveScreenshots').get(),
    auditCol.orderBy ? auditCol.orderBy('createdAt', 'desc').limit(500).get() : auditCol.get(),
  ]);

  await withStoreLock(store, () => {
    store.families.clear();
    for (const doc of familiesSnap.docs) {
      const val = doc.data() as unknown as GuardianFamily;
      if (val && (val.id || doc.id)) store.families.set(val.id || doc.id, val);
    }

    store.memberships.clear();
    for (const doc of membershipsSnap.docs) {
      const val = doc.data() as unknown as GuardianMembership;
      if (val && (val.id || doc.id)) store.memberships.set(val.id || doc.id, val);
    }

    store.invitations.clear();
    for (const doc of invitationsSnap.docs) {
      const val = doc.data() as unknown as GuardianInvitation;
      if (val && (val.id || doc.id)) store.invitations.set(val.id || doc.id, val);
    }

    store.pairingSessions.clear();
    for (const doc of pairingSnap.docs) {
      const val = doc.data() as unknown as GuardianPairingSession;
      if (val && (val.id || doc.id)) store.pairingSessions.set(val.id || doc.id, val);
    }

    store.devices.clear();
    for (const doc of devicesSnap.docs) {
      const val = doc.data() as unknown as GuardianDevice;
      if (val && (val.id || doc.id)) store.devices.set(val.id || doc.id, val);
    }

    store.dailyUsage.clear();
    for (const doc of usageSnap.docs) {
      const val = doc.data() as unknown as GuardianDeviceUsageDaily;
      if (val && (val.id || doc.id)) store.dailyUsage.set(val.id || doc.id, val);
    }

    store.liveSessions.clear();
    for (const doc of liveSnap.docs) {
      const val = doc.data() as unknown as GuardianLiveSession;
      if (val && (val.sessionId || doc.id)) store.liveSessions.set(val.sessionId || doc.id, val);
    }

    const nowMs = now.getTime();
    store.screenshots.clear();
    for (const doc of screenshotsSnap.docs) {
      const val = doc.data() as unknown as GuardianEphemeralScreenshot;
      const sid = val?.sessionId || doc.id;
      const dev = val?.deviceId ? store.devices.get(val.deviceId) : undefined;
      if (!val || !sid || !dev || dev.status === 'revoked' || Date.parse(val.expiresAt) <= nowMs) {
        if (!dbOverride) {
          void deleteFromFirestore('guardianLiveScreenshots', sid).catch(() => {});
        }
        continue;
      }
      store.screenshots.set(sid, val);
    }

    const audits = auditSnap.docs
      .map((d) => d.data() as unknown as GuardianAuditEvent)
      .filter((a) => Boolean(a && a.id && a.createdAt))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, 500);
    store.auditEvents.splice(0, store.auditEvents.length, ...audits);
  });
}

export async function ensureGuardianStoreHydrated(
  store: GuardianMemoryStore,
  options: { force?: boolean; maxAgeMs?: number } = {}
): Promise<void> {
  if (!hasServiceAccountCredentials()) {
    if (isProductionRuntime()) {
      throw new GuardianServiceError(
        'Guardian requires valid Firebase Admin service account credentials in production.',
        503,
        'GUARDIAN_FIREBASE_NOT_CONFIGURED'
      );
    }
    return;
  }
  if (store !== defaultGuardianStore) return;
  const maxAgeMs = options.maxAgeMs ?? 1500;
  const current = hydrationState.get(store) || { lastHydratedAt: 0, inFlight: null };
  const nowMs = Date.now();
  if (!options.force && current.lastHydratedAt > 0 && nowMs - current.lastHydratedAt < maxAgeMs) {
    return;
  }
  if (current.inFlight) {
    return current.inFlight;
  }
  const promise = hydrateGuardianStoreFromFirestore(store)
    .then(() => {
      hydrationState.set(store, { lastHydratedAt: Date.now(), inFlight: null });
    })
    .catch((err) => {
      hydrationState.set(store, { lastHydratedAt: current.lastHydratedAt, inFlight: null });
      console.error('[Guardian] Failed to hydrate store from Firestore:', err);
      if (process.env.NODE_ENV === 'production') {
        throw new GuardianServiceError(
          'Guardian persistence error: unable to load state from Firestore.',
          503,
          'GUARDIAN_PERSISTENCE_ERROR'
        );
      }
    });
  hydrationState.set(store, { lastHydratedAt: current.lastHydratedAt, inFlight: promise });
  return promise;
}

export async function createGuardianFamily(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  input: { name: string; now?: Date }
): Promise<{ family: GuardianFamily; membership: GuardianMembership }> {
  const name = (input.name || '').trim().slice(0, 64);
  if (name.length < 2) {
    throw new GuardianServiceError('Family name must be between 2 and 64 characters.', 400, 'INVALID_FAMILY_NAME');
  }

  return withStoreLock(store, async () => {
    const now = input.now || new Date();
    const nowIso = now.toISOString();
    const familyId = `gfam_${now.getTime().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

    const family: GuardianFamily = {
      id: familyId,
      name,
      ownerUid: actor.uid,
      memberUids: [actor.uid],
      guardianUids: [actor.uid],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const membership: GuardianMembership = {
      id: `${familyId}_${actor.uid}`,
      familyId,
      userId: actor.uid,
      displayName: (actor.name || 'Guardian').slice(0, 80),
      email: (actor.email || '').trim().toLowerCase(),
      role: 'owner',
      status: 'active',
      joinedAt: nowIso,
      updatedAt: nowIso,
    };

    store.families.set(familyId, family);
    store.memberships.set(membership.id, membership);
    const audit = appendAudit(
      store,
      {
        familyId,
        actorUid: actor.uid,
        action: 'family_created',
        targetId: familyId,
        summary: `Created family "${name}" as Owner`,
      },
      now
    );

    await Promise.all([
      mirrorToFirestore('guardianFamilies', familyId, family),
      mirrorToFirestore('guardianMemberships', membership.id, membership),
      mirrorToFirestore('guardianAuditEvents', audit.id, audit),
    ]);

    return { family, membership };
  });
}

export async function createFamilyInvitation(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  input: {
    familyId: string;
    inviteeEmail: string;
    targetRole: 'guardian' | 'child';
    now?: Date;
  }
): Promise<{ invitation: Omit<GuardianInvitation, 'tokenHash'>; inviteToken: string }> {
  const email = (input.inviteeEmail || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new GuardianServiceError('A valid invitee email address is required.', 400, 'INVALID_EMAIL');
  }
  if (input.targetRole !== 'guardian' && input.targetRole !== 'child') {
    throw new GuardianServiceError('Invalid target role. Only guardian or child invitations are allowed.', 400, 'INVALID_ROLE');
  }

  return withStoreLock(store, async () => {
    const { family } = requireGuardianOrOwner(store, input.familyId, actor.uid);
    const now = input.now || new Date();
    const nowIso = now.toISOString();
    const rawToken = crypto.randomBytes(24).toString('hex');
    const invId = `ginv_${now.getTime().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

    const invitation: GuardianInvitation = {
      id: invId,
      familyId: family.id,
      familyName: family.name,
      inviterUid: actor.uid,
      inviterName: (actor.name || 'Guardian').slice(0, 80),
      inviteeEmail: email,
      targetRole: input.targetRole,
      tokenHash: hashGuardianToken(rawToken),
      status: 'pending',
      expiresAt: new Date(now.getTime() + INVITATION_TTL_MS).toISOString(),
      createdAt: nowIso,
    };

    store.invitations.set(invId, invitation);
    const audit = appendAudit(
      store,
      {
        familyId: family.id,
        actorUid: actor.uid,
        action: 'invitation_created',
        targetId: invId,
        summary: `Invited ${email} as ${input.targetRole}`,
      },
      now
    );

    await Promise.all([
      mirrorToFirestore('guardianInvitations', invId, invitation),
      mirrorToFirestore('guardianAuditEvents', audit.id, audit),
    ]);

    const { tokenHash: _omit, ...safeInv } = invitation;
    return { invitation: safeInv, inviteToken: rawToken };
  });
}

export async function respondToFamilyInvitation(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  input: { inviteToken?: string; invitationId?: string; action: 'accept' | 'reject'; now?: Date }
): Promise<{ status: 'accepted' | 'rejected'; familyId: string; role: GuardianRole }> {
  if (input.action !== 'accept' && input.action !== 'reject') {
    throw new GuardianServiceError('Invalid invitation action.', 400, 'INVALID_ACTION');
  }

  return withStoreLock(store, async () => {
    const now = input.now || new Date();
    const nowIso = now.toISOString();

    let inv: GuardianInvitation | undefined;
    if (input.inviteToken) {
      const targetHash = hashGuardianToken(input.inviteToken);
      for (const candidate of store.invitations.values()) {
        if (timingSafeEqualHex(candidate.tokenHash, targetHash)) {
          inv = candidate;
          break;
        }
      }
    } else if (input.invitationId) {
      inv = store.invitations.get(input.invitationId);
    }

    if (!inv) {
      throw new GuardianServiceError('Invitation not found or invalid token.', 404, 'INVITATION_NOT_FOUND');
    }
    if (inv.status !== 'pending') {
      throw new GuardianServiceError(`Invitation has already been ${inv.status}.`, 409, 'INVITATION_NOT_PENDING');
    }
    if (Date.parse(inv.expiresAt) <= now.getTime()) {
      inv.status = 'expired';
      await mirrorToFirestore('guardianInvitations', inv.id, inv);
      throw new GuardianServiceError('Invitation has expired.', 410, 'INVITATION_EXPIRED');
    }

    const actorEmail = (actor.email || '').trim().toLowerCase();
    if (!actorEmail || actorEmail !== inv.inviteeEmail) {
      throw new GuardianServiceError('This invitation was issued for a different email address.', 403, 'EMAIL_MISMATCH');
    }

    const family = store.families.get(inv.familyId);
    if (!family) {
      throw new GuardianServiceError('Target family no longer exists.', 404, 'FAMILY_NOT_FOUND');
    }

    if (input.action === 'reject') {
      inv.status = 'rejected';
      inv.respondedAt = nowIso;
      const audit = appendAudit(
        store,
        {
          familyId: family.id,
          actorUid: actor.uid,
          action: 'invitation_rejected',
          targetId: inv.id,
          summary: `${actorEmail} declined the invitation`,
        },
        now
      );
      await Promise.all([
        mirrorToFirestore('guardianInvitations', inv.id, inv),
        mirrorToFirestore('guardianAuditEvents', audit.id, audit),
      ]);
      return { status: 'rejected', familyId: family.id, role: inv.targetRole };
    }

    // Accept: assign strictly the server-stored targetRole (never client-supplied)
    inv.status = 'accepted';
    inv.respondedAt = nowIso;
    inv.acceptedByUid = actor.uid;

    const assignedRole: GuardianRole = inv.targetRole === 'guardian' ? 'guardian' : 'child';
    if (!family.memberUids.includes(actor.uid)) {
      family.memberUids = [...family.memberUids, actor.uid];
    }
    if (assignedRole === 'guardian' && !family.guardianUids.includes(actor.uid)) {
      family.guardianUids = [...family.guardianUids, actor.uid];
    }
    family.updatedAt = nowIso;

    const membership: GuardianMembership = {
      id: `${family.id}_${actor.uid}`,
      familyId: family.id,
      userId: actor.uid,
      displayName: (actor.name || actorEmail.split('@')[0] || 'Member').slice(0, 80),
      email: actorEmail,
      role: assignedRole,
      status: 'active',
      joinedAt: nowIso,
      updatedAt: nowIso,
    };
    store.memberships.set(membership.id, membership);

    const audit = appendAudit(
      store,
      {
        familyId: family.id,
        actorUid: actor.uid,
        action: 'invitation_accepted',
        targetId: inv.id,
        summary: `${membership.displayName} joined as ${assignedRole}`,
      },
      now
    );

    await Promise.all([
      mirrorToFirestore('guardianFamilies', family.id, family),
      mirrorToFirestore('guardianMemberships', membership.id, membership),
      mirrorToFirestore('guardianInvitations', inv.id, inv),
      mirrorToFirestore('guardianAuditEvents', audit.id, audit),
    ]);

    return { status: 'accepted', familyId: family.id, role: assignedRole };
  });
}

export async function removeFamilyMember(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  input: { familyId: string; targetUid: string; now?: Date }
): Promise<{ removedUid: string }> {
  return withStoreLock(store, async () => {
    const { family, membership: actorMem } = requireGuardianOrOwner(store, input.familyId, actor.uid);
    if (input.targetUid === actor.uid) {
      throw new GuardianServiceError('Use leaveFamily to leave the family yourself.', 400, 'USE_LEAVE_FAMILY');
    }
    const targetMem = store.memberships.get(`${family.id}_${input.targetUid}`);
    if (!targetMem || targetMem.status !== 'active') {
      throw new GuardianServiceError('Target member not found in family.', 404, 'MEMBER_NOT_FOUND');
    }
    if (targetMem.role === 'owner') {
      throw new GuardianServiceError('Cannot remove the family Owner.', 403, 'CANNOT_REMOVE_OWNER');
    }
    if (targetMem.role === 'guardian' && actorMem.role !== 'owner') {
      throw new GuardianServiceError('Only the family Owner can remove another Guardian.', 403, 'OWNER_REQUIRED');
    }

    const now = input.now || new Date();
    const nowIso = now.toISOString();
    targetMem.status = 'removed';
    targetMem.updatedAt = nowIso;
    family.memberUids = family.memberUids.filter((u) => u !== input.targetUid);
    family.guardianUids = family.guardianUids.filter((u) => u !== input.targetUid);
    family.updatedAt = nowIso;

    // Revoke any devices owned by the removed member in this family
    for (const dev of store.devices.values()) {
      if (dev.familyId === family.id && dev.ownerUid === input.targetUid && dev.status !== 'revoked') {
        dev.status = 'revoked';
        dev.revokedAt = nowIso;
        dev.revokedByUid = actor.uid;
        dev.deviceSessionHash = '';
        await mirrorToFirestore('guardianDevices', dev.id, dev);
      }
    }

    const audit = appendAudit(
      store,
      {
        familyId: family.id,
        actorUid: actor.uid,
        action: 'member_removed',
        targetId: input.targetUid,
        summary: `Removed ${targetMem.displayName} from family`,
      },
      now
    );

    await Promise.all([
      mirrorToFirestore('guardianFamilies', family.id, family),
      mirrorToFirestore('guardianMemberships', targetMem.id, targetMem),
      mirrorToFirestore('guardianAuditEvents', audit.id, audit),
    ]);

    return { removedUid: input.targetUid };
  });
}

export async function leaveGuardianFamily(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  familyId: string,
  now: Date = new Date()
): Promise<{ left: true }> {
  return withStoreLock(store, async () => {
    const { family, membership } = requireActiveMembership(store, familyId, actor.uid);
    if (membership.role === 'owner' && family.memberUids.length > 1) {
      throw new GuardianServiceError(
        'Owner must transfer ownership to another Guardian before leaving.',
        409,
        'TRANSFER_OWNERSHIP_REQUIRED'
      );
    }

    const nowIso = now.toISOString();
    membership.status = 'left';
    membership.updatedAt = nowIso;
    family.memberUids = family.memberUids.filter((u) => u !== actor.uid);
    family.guardianUids = family.guardianUids.filter((u) => u !== actor.uid);
    family.updatedAt = nowIso;

    for (const dev of store.devices.values()) {
      if (dev.familyId === family.id && dev.ownerUid === actor.uid && dev.status !== 'revoked') {
        dev.status = 'revoked';
        dev.revokedAt = nowIso;
        dev.revokedByUid = actor.uid;
        dev.deviceSessionHash = '';
        await mirrorToFirestore('guardianDevices', dev.id, dev);
      }
    }

    const audit = appendAudit(
      store,
      {
        familyId: family.id,
        actorUid: actor.uid,
        action: 'member_left',
        targetId: actor.uid,
        summary: `${membership.displayName} left the family`,
      },
      now
    );

    await Promise.all([
      mirrorToFirestore('guardianFamilies', family.id, family),
      mirrorToFirestore('guardianMemberships', membership.id, membership),
      mirrorToFirestore('guardianAuditEvents', audit.id, audit),
    ]);

    return { left: true };
  });
}

export async function transferFamilyOwnership(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  input: { familyId: string; newOwnerUid: string; now?: Date }
): Promise<{ family: GuardianFamily }> {
  return withStoreLock(store, async () => {
    const { family, membership: actorMem } = requireActiveMembership(store, input.familyId, actor.uid);
    if (actorMem.role !== 'owner' || family.ownerUid !== actor.uid) {
      throw new GuardianServiceError('Only the current Owner can transfer ownership.', 403, 'OWNER_REQUIRED');
    }
    if (input.newOwnerUid === actor.uid) {
      throw new GuardianServiceError('You are already the Owner.', 400, 'ALREADY_OWNER');
    }
    const targetMem = store.memberships.get(`${family.id}_${input.newOwnerUid}`);
    if (!targetMem || targetMem.status !== 'active' || targetMem.role !== 'guardian') {
      throw new GuardianServiceError(
        'Ownership can only be transferred to an active Parent/Guardian member.',
        400,
        'TARGET_MUST_BE_GUARDIAN'
      );
    }

    const now = input.now || new Date();
    const nowIso = now.toISOString();
    actorMem.role = 'guardian';
    actorMem.updatedAt = nowIso;
    targetMem.role = 'owner';
    targetMem.updatedAt = nowIso;
    family.ownerUid = input.newOwnerUid;
    family.updatedAt = nowIso;

    const audit = appendAudit(
      store,
      {
        familyId: family.id,
        actorUid: actor.uid,
        action: 'ownership_transferred',
        targetId: input.newOwnerUid,
        summary: `Transferred family ownership to ${targetMem.displayName}`,
      },
      now
    );

    await Promise.all([
      mirrorToFirestore('guardianFamilies', family.id, family),
      mirrorToFirestore('guardianMemberships', actorMem.id, actorMem),
      mirrorToFirestore('guardianMemberships', targetMem.id, targetMem),
      mirrorToFirestore('guardianAuditEvents', audit.id, audit),
    ]);

    return { family };
  });
}

export async function createDevicePairingSession(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  input: {
    familyId: string;
    deviceNickname: string;
    targetPlatform: GuardianPlatform;
    consentConfirmed: boolean;
    now?: Date;
  }
): Promise<{
  session: Omit<GuardianPairingSession, 'tokenHash' | 'manualCodeHash'>;
  pairingToken: string;
  manualCode: string;
}> {
  if (input.consentConfirmed !== true) {
    throw new GuardianServiceError(
      'Explicit consent acknowledgment is required before creating a device pairing token.',
      400,
      'CONSENT_REQUIRED'
    );
  }
  const nickname = (input.deviceNickname || '').trim().slice(0, 48);
  if (nickname.length < 2) {
    throw new GuardianServiceError('Device nickname must be 2–48 characters.', 400, 'INVALID_NICKNAME');
  }
  if (!VALID_PLATFORMS.has(input.targetPlatform)) {
    throw new GuardianServiceError('Unsupported target platform.', 400, 'INVALID_PLATFORM');
  }

  return withStoreLock(store, async () => {
    const { family } = requireGuardianOrOwner(store, input.familyId, actor.uid);
    const now = input.now || new Date();
    const nowIso = now.toISOString();
    const rawToken = crypto.randomBytes(24).toString('hex');
    const manualCode = generateManualPairingCode();
    const sessionId = `gpair_${now.getTime().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

    const session: GuardianPairingSession = {
      id: sessionId,
      familyId: family.id,
      createdByUid: actor.uid,
      deviceNickname: nickname,
      targetPlatform: input.targetPlatform,
      tokenHash: hashGuardianToken(rawToken),
      manualCodeHash: hashGuardianToken(normalizeManualCode(manualCode)),
      consentConfirmedByGuardian: true,
      status: 'pending',
      expiresAt: new Date(now.getTime() + PAIRING_TTL_MS).toISOString(),
      createdAt: nowIso,
    };

    store.pairingSessions.set(sessionId, session);
    const audit = appendAudit(
      store,
      {
        familyId: family.id,
        actorUid: actor.uid,
        action: 'pairing_session_created',
        targetId: sessionId,
        summary: `Created 10-minute pairing token for "${nickname}" (${input.targetPlatform})`,
      },
      now
    );

    await Promise.all([
      mirrorToFirestore('guardianPairingSessions', sessionId, session),
      mirrorToFirestore('guardianAuditEvents', audit.id, audit),
    ]);

    const { tokenHash: _t, manualCodeHash: _m, ...safeSession } = session;
    return { session: safeSession, pairingToken: rawToken, manualCode };
  });
}

export async function approveDevicePairing(
  store: GuardianMemoryStore,
  deviceActor: ActorIdentity,
  input: {
    pairingToken?: string;
    manualCode?: string;
    devicePublicId: string;
    deviceNickname?: string;
    platform: GuardianPlatform;
    osVersion: string;
    consentAccepted: boolean;
    now?: Date;
  }
): Promise<{
  device: Omit<GuardianDevice, 'deviceSessionHash'>;
  deviceSessionSecret: string;
}> {
  if (input.consentAccepted !== true) {
    throw new GuardianServiceError(
      'Explicit device-holder consent is required to complete pairing.',
      400,
      'DEVICE_CONSENT_REQUIRED'
    );
  }
  const devicePublicId = (input.devicePublicId || '').trim();
  if (devicePublicId.length < 8 || devicePublicId.length > 128) {
    throw new GuardianServiceError(
      'A valid cryptographic/installation devicePublicId (8–128 chars) is required.',
      400,
      'INVALID_DEVICE_PUBLIC_ID'
    );
  }
  if (!VALID_PLATFORMS.has(input.platform)) {
    throw new GuardianServiceError('Invalid platform.', 400, 'INVALID_PLATFORM');
  }
  const osVersion = (input.osVersion || '').trim().slice(0, 48);
  if (!osVersion) {
    throw new GuardianServiceError('osVersion is required.', 400, 'INVALID_OS_VERSION');
  }

  return withStoreLock(store, async () => {
    const now = input.now || new Date();
    const nowIso = now.toISOString();

    let session: GuardianPairingSession | undefined;
    if (input.pairingToken) {
      const h = hashGuardianToken(input.pairingToken);
      for (const s of store.pairingSessions.values()) {
        if (timingSafeEqualHex(s.tokenHash, h)) {
          session = s;
          break;
        }
      }
    } else if (input.manualCode) {
      const h = hashGuardianToken(normalizeManualCode(input.manualCode));
      for (const s of store.pairingSessions.values()) {
        if (timingSafeEqualHex(s.manualCodeHash, h)) {
          session = s;
          break;
        }
      }
    }

    if (!session) {
      throw new GuardianServiceError('Invalid pairing token or code.', 404, 'PAIRING_NOT_FOUND');
    }
    if (session.status !== 'pending') {
      throw new GuardianServiceError(
        `Pairing token is single-use and already ${session.status}.`,
        409,
        'PAIRING_REPLAY_REJECTED'
      );
    }
    if (Date.parse(session.expiresAt) <= now.getTime()) {
      session.status = 'expired';
      await mirrorToFirestore('guardianPairingSessions', session.id, session);
      throw new GuardianServiceError('Pairing token has expired.', 410, 'PAIRING_EXPIRED');
    }

    // Phase 0 fix: never allow a PWA/browser form to approve an Android/iOS/Windows pairing session
    if (session.targetPlatform !== input.platform) {
      throw new GuardianServiceError(
        `Platform mismatch: this pairing session was created for "${session.targetPlatform}", not "${input.platform}". Approve it from the ${session.targetPlatform} companion app.`,
        400,
        'PLATFORM_MISMATCH'
      );
    }
    if (
      input.platform === 'android' &&
      /^(macintel|win32|win64|linux x86_64|iphone|ipad)$/i.test(osVersion)
    ) {
      throw new GuardianServiceError(
        'Invalid platform context: desktop/browser OS identifier cannot register as Android.',
        400,
        'INVALID_PLATFORM_CONTEXT'
      );
    }

    const family = store.families.get(session.familyId);
    if (!family) {
      throw new GuardianServiceError('Target family not found.', 404, 'FAMILY_NOT_FOUND');
    }

    // Device actor must be an active member of the family (either the guardian pairing their own device,
    // or an invited child/guardian member pairing their device)
    const mem = store.memberships.get(`${family.id}_${deviceActor.uid}`);
    if (!mem || mem.status !== 'active' || !family.memberUids.includes(deviceActor.uid)) {
      throw new GuardianServiceError(
        'Device account must accept a Family Circle invitation before pairing.',
        403,
        'DEVICE_ACTOR_NOT_IN_FAMILY'
      );
    }

    const deviceId = `gdev_${now.getTime().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const rawSessionSecret = crypto.randomBytes(32).toString('hex');

    // Consume session atomically
    session.status = 'approved';
    session.approvedAt = nowIso;
    session.approvedByUid = deviceActor.uid;
    session.deviceId = deviceId;

    const device: GuardianDevice = {
      id: deviceId,
      familyId: family.id,
      ownerUid: deviceActor.uid,
      devicePublicId,
      nickname: (input.deviceNickname || session.deviceNickname).trim().slice(0, 48),
      platform: input.platform,
      osVersion,
      status: 'paired', // Never fabricate 'connected' until a real heartbeat arrives
      consentAccepted: true,
      consentAcceptedAt: nowIso,
      pairedAt: nowIso,
      lastSeenAt: null,
      deviceSessionHash: hashGuardianToken(rawSessionSecret),
    };

    store.devices.set(deviceId, device);
    const audit = appendAudit(
      store,
      {
        familyId: family.id,
        actorUid: deviceActor.uid,
        action: 'device_paired',
        targetId: deviceId,
        summary: `Paired device "${device.nickname}" (${device.platform} ${device.osVersion})`,
      },
      now
    );

    await Promise.all([
      mirrorToFirestore('guardianPairingSessions', session.id, session),
      mirrorToFirestore('guardianDevices', deviceId, device),
      mirrorToFirestore('guardianAuditEvents', audit.id, audit),
    ]);

    const { deviceSessionHash: _s, ...safeDevice } = device;
    return { device: safeDevice, deviceSessionSecret: rawSessionSecret };
  });
}

export async function cancelPairingSession(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  sessionId: string,
  now: Date = new Date()
): Promise<{ cancelled: true }> {
  return withStoreLock(store, async () => {
    const session = store.pairingSessions.get(sessionId);
    if (!session) {
      throw new GuardianServiceError('Pairing session not found.', 404, 'PAIRING_NOT_FOUND');
    }
    requireGuardianOrOwner(store, session.familyId, actor.uid);
    if (session.status !== 'pending') {
      throw new GuardianServiceError(`Cannot cancel a ${session.status} pairing session.`, 409, 'PAIRING_NOT_PENDING');
    }

    session.status = 'cancelled';
    const audit = appendAudit(
      store,
      {
        familyId: session.familyId,
        actorUid: actor.uid,
        action: 'pairing_cancelled',
        targetId: session.id,
        summary: `Cancelled pairing session for "${session.deviceNickname}"`,
      },
      now
    );

    await Promise.all([
      mirrorToFirestore('guardianPairingSessions', session.id, session),
      mirrorToFirestore('guardianAuditEvents', audit.id, audit),
    ]);
    return { cancelled: true };
  });
}

function verifyCompanionDeviceAccess(
  store: GuardianMemoryStore,
  deviceActor: ActorIdentity,
  deviceId: string,
  deviceSessionSecret: string
): GuardianDevice {
  const dev = store.devices.get(deviceId);
  if (!dev) {
    throw new GuardianServiceError('Device not found.', 404, 'DEVICE_NOT_FOUND');
  }
  if (dev.status === 'revoked') {
    throw new GuardianServiceError('Device has been revoked.', 403, 'DEVICE_REVOKED');
  }
  if (dev.ownerUid !== deviceActor.uid) {
    throw new GuardianServiceError('Device ownership mismatch.', 403, 'DEVICE_OWNER_MISMATCH');
  }
  const family = store.families.get(dev.familyId);
  const membership = store.memberships.get(`${dev.familyId}_${deviceActor.uid}`);
  if (!family || !membership || membership.status !== 'active' || !family.memberUids.includes(deviceActor.uid)) {
    throw new GuardianServiceError('Device owner is no longer an active member of this family.', 403, 'NOT_FAMILY_MEMBER');
  }
  const providedHash = hashGuardianToken(deviceSessionSecret || '');
  if (!dev.deviceSessionHash || !timingSafeEqualHex(dev.deviceSessionHash, providedHash)) {
    throw new GuardianServiceError('Invalid device session secret.', 401, 'INVALID_DEVICE_SECRET');
  }
  return dev;
}

export async function recordDeviceHeartbeat(
  store: GuardianMemoryStore,
  deviceActor: ActorIdentity,
  input: {
    deviceId: string;
    deviceSessionSecret: string;
    osVersion?: string;
    usageAccessStatus?: GuardianUsageAccessStatus;
    now?: Date;
  }
): Promise<{ device: Omit<GuardianDevice, 'deviceSessionHash'> }> {
  return withStoreLock(store, async () => {
    const dev = verifyCompanionDeviceAccess(store, deviceActor, input.deviceId, input.deviceSessionSecret);

    const now = input.now || new Date();
    dev.lastSeenAt = now.toISOString();
    dev.status = 'connected';
    if (input.osVersion && input.osVersion.trim()) {
      dev.osVersion = input.osVersion.trim().slice(0, 48);
    }
    if (input.usageAccessStatus && VALID_USAGE_ACCESS_STATUSES.has(input.usageAccessStatus)) {
      dev.usageAccessStatus = input.usageAccessStatus;
      dev.usageAccessCheckedAt = now.toISOString();
    }

    await mirrorToFirestore('guardianDevices', dev.id, dev);
    const { deviceSessionHash: _s, ...safeDevice } = dev;
    return { device: safeDevice };
  });
}

export async function revokeGuardianDevice(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  deviceId: string,
  now: Date = new Date()
): Promise<{ revoked: true; deviceId: string }> {
  return withStoreLock(store, async () => {
    const dev = store.devices.get(deviceId);
    if (!dev) {
      throw new GuardianServiceError('Device not found.', 404, 'DEVICE_NOT_FOUND');
    }
    const { membership } = requireActiveMembership(store, dev.familyId, actor.uid);
    const isGuardian = membership.role === 'owner' || membership.role === 'guardian';
    if (!isGuardian && dev.ownerUid !== actor.uid) {
      throw new GuardianServiceError('Forbidden: Not authorized to revoke this device.', 403, 'FORBIDDEN');
    }
    if (dev.status === 'revoked') {
      return { revoked: true, deviceId: dev.id };
    }

    const nowIso = now.toISOString();
    dev.status = 'revoked';
    dev.revokedAt = nowIso;
    dev.revokedByUid = actor.uid;
    dev.deviceSessionHash = '';

    const mirrors: Array<Promise<void>> = [mirrorToFirestore('guardianDevices', dev.id, dev)];
    for (const live of store.liveSessions.values()) {
      if (live.deviceId === dev.id && ACTIVE_LIVE_STATUSES.has(live.status)) {
        live.status = 'revoked';
        live.endedAt = nowIso;
        live.terminationReason = 'device_revoked';
        mirrors.push(mirrorToFirestore('guardianLiveSessions', live.sessionId, live));
      }
    }

    const audit = appendAudit(
      store,
      {
        familyId: dev.familyId,
        actorUid: actor.uid,
        action: 'device_revoked',
        targetId: dev.id,
        summary: `Revoked device "${dev.nickname}" (${dev.platform})`,
      },
      now
    );

    mirrors.push(mirrorToFirestore('guardianAuditEvents', audit.id, audit));
    await Promise.all(mirrors);
    return { revoked: true, deviceId: dev.id };
  });
}

export function getGuardianWorkspaceSnapshot(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  now: Date = new Date()
): {
  families: Array<{
    family: GuardianFamily;
    myRole: GuardianRole;
    members: GuardianMembership[];
    devices: Array<Omit<GuardianDevice, 'deviceSessionHash'>>;
    pendingInvitations: Array<Omit<GuardianInvitation, 'tokenHash'>>;
    pendingPairings: Array<Omit<GuardianPairingSession, 'tokenHash' | 'manualCodeHash'>>;
    auditEvents: GuardianAuditEvent[];
  }>;
  incomingInvitations: Array<Omit<GuardianInvitation, 'tokenHash'>>;
} {
  const actorEmail = (actor.email || '').trim().toLowerCase();
  const families: Array<{
    family: GuardianFamily;
    myRole: GuardianRole;
    members: GuardianMembership[];
    devices: Array<Omit<GuardianDevice, 'deviceSessionHash'>>;
    pendingInvitations: Array<Omit<GuardianInvitation, 'tokenHash'>>;
    pendingPairings: Array<Omit<GuardianPairingSession, 'tokenHash' | 'manualCodeHash'>>;
    auditEvents: GuardianAuditEvent[];
  }> = [];

  for (const family of store.families.values()) {
    const myMem = store.memberships.get(`${family.id}_${actor.uid}`);
    if (!myMem || myMem.status !== 'active' || !family.memberUids.includes(actor.uid)) {
      continue;
    }
    const isGuardian = myMem.role === 'owner' || myMem.role === 'guardian';

    const members = Array.from(store.memberships.values()).filter(
      (m) => m.familyId === family.id && m.status === 'active'
    );

    const devices = Array.from(store.devices.values())
      .filter((d) => d.familyId === family.id && (isGuardian || d.ownerUid === actor.uid))
      .map(({ deviceSessionHash: _s, ...safe }) => {
        // Mark connected devices offline if lastSeenAt > 5 minutes ago
        if (safe.status === 'connected' && safe.lastSeenAt) {
          const age = now.getTime() - Date.parse(safe.lastSeenAt);
          if (age > 5 * 60_000) {
            return { ...safe, status: 'offline' as const };
          }
        }
        return safe;
      });

    const pendingInvitations = isGuardian
      ? Array.from(store.invitations.values())
          .filter((i) => i.familyId === family.id && i.status === 'pending' && Date.parse(i.expiresAt) > now.getTime())
          .map(({ tokenHash: _t, ...safe }) => safe)
      : [];

    const pendingPairings = isGuardian
      ? Array.from(store.pairingSessions.values())
          .filter((p) => p.familyId === family.id && p.status === 'pending' && Date.parse(p.expiresAt) > now.getTime())
          .map(({ tokenHash: _t, manualCodeHash: _m, ...safe }) => safe)
      : [];

    const auditEvents = isGuardian
      ? store.auditEvents.filter((a) => a.familyId === family.id).slice(0, 50)
      : [];

    families.push({
      family,
      myRole: myMem.role,
      members,
      devices,
      pendingInvitations,
      pendingPairings,
      auditEvents,
    });
  }

  const incomingInvitations = actorEmail
    ? Array.from(store.invitations.values())
        .filter(
          (i) =>
            i.inviteeEmail === actorEmail &&
            i.status === 'pending' &&
            Date.parse(i.expiresAt) > now.getTime()
        )
        .map(({ tokenHash: _t, ...safe }) => safe)
    : [];

  return { families, incomingInvitations };
}

function sanitizeDailyUsageInput(
  raw: {
    dateStr: string;
    timezone?: string;
    totalForegroundMs: number;
    firstObservedAt?: string | null;
    lastObservedAt?: string | null;
    apps?: Array<{
      packageName: string;
      appName?: string;
      foregroundMs: number;
      category?: GuardianUsageCategory;
      lastUsedAt?: string | null;
    }>;
    idempotencyKey?: string;
    aggregatedAt?: string;
  },
  dev: GuardianDevice,
  now: Date
): GuardianDeviceUsageDaily {
  const dateStr = String(raw.dateStr || '').trim();
  if (!DATE_STR_RE.test(dateStr)) {
    throw new GuardianServiceError('Invalid dateStr format (expected YYYY-MM-DD).', 400, 'INVALID_USAGE_DATE');
  }
  const totalForegroundMs = Math.max(
    0,
    Math.min(MAX_DAILY_FOREGROUND_MS, Math.round(Number(raw.totalForegroundMs) || 0))
  );
  const timezone = String(raw.timezone || 'UTC').trim().slice(0, 64) || 'UTC';
  const rawApps = Array.isArray(raw.apps) ? raw.apps.slice(0, 50) : [];
  const apps: GuardianAppUsageSummary[] = rawApps
    .map((app) => {
      const packageName = String(app.packageName || '').trim().slice(0, 128);
      if (!packageName) return null;
      const appName = String(app.appName || packageName).trim().slice(0, 80) || packageName;
      const foregroundMs = Math.max(0, Math.min(MAX_DAILY_FOREGROUND_MS, Math.round(Number(app.foregroundMs) || 0)));
      const category = app.category && VALID_USAGE_CATEGORIES.has(app.category) ? app.category : 'unknown';
      const lastUsedAt = app.lastUsedAt && !Number.isNaN(Date.parse(app.lastUsedAt)) ? String(app.lastUsedAt) : null;
      return { packageName, appName, foregroundMs, category, lastUsedAt };
    })
    .filter((a): a is GuardianAppUsageSummary => a !== null && a.foregroundMs > 0)
    .sort((a, b) => b.foregroundMs - a.foregroundMs);

  const idempotencyKey =
    String(raw.idempotencyKey || `${dev.id}:${dateStr}:${totalForegroundMs}:${apps.length}`)
      .trim()
      .slice(0, 128);

  const firstObservedAt =
    raw.firstObservedAt && !Number.isNaN(Date.parse(raw.firstObservedAt)) ? String(raw.firstObservedAt) : null;
  const lastObservedAt =
    raw.lastObservedAt && !Number.isNaN(Date.parse(raw.lastObservedAt)) ? String(raw.lastObservedAt) : null;
  const aggregatedAt =
    raw.aggregatedAt && !Number.isNaN(Date.parse(raw.aggregatedAt)) ? String(raw.aggregatedAt) : now.toISOString();

  return {
    id: `${dev.id}_${dateStr}`,
    familyId: dev.familyId,
    deviceId: dev.id,
    ownerUid: dev.ownerUid,
    dateStr,
    timezone,
    totalForegroundMs,
    firstObservedAt,
    lastObservedAt,
    apps,
    idempotencyKey,
    aggregatedAt,
    syncedAt: now.toISOString(),
  };
}

export async function registerDeviceCapabilities(
  store: GuardianMemoryStore,
  deviceActor: ActorIdentity,
  input: {
    deviceId: string;
    deviceSessionSecret: string;
    usageAccessStatus: GuardianUsageAccessStatus;
    capabilities?: string[];
    osVersion?: string;
    appVersion?: string;
    sdkInt?: number;
    now?: Date;
  }
): Promise<{ device: Omit<GuardianDevice, 'deviceSessionHash'> }> {
  return withStoreLock(store, async () => {
    const dev = verifyCompanionDeviceAccess(store, deviceActor, input.deviceId, input.deviceSessionSecret);
    if (!VALID_USAGE_ACCESS_STATUSES.has(input.usageAccessStatus)) {
      throw new GuardianServiceError('Invalid usageAccessStatus.', 400, 'INVALID_USAGE_ACCESS_STATUS');
    }

    const now = input.now || new Date();
    const previousAccess = dev.usageAccessStatus;
    dev.usageAccessStatus = input.usageAccessStatus;
    dev.usageAccessCheckedAt = now.toISOString();
    dev.lastSeenAt = now.toISOString();
    dev.status = 'connected';

    if (Array.isArray(input.capabilities)) {
      dev.capabilities = Array.from(
        new Set(input.capabilities.map((c) => String(c).trim()).filter((c) => VALID_CAPABILITIES.has(c)))
      );
    }
    if (input.osVersion && input.osVersion.trim()) {
      dev.osVersion = input.osVersion.trim().slice(0, 48);
    }
    if (input.appVersion && input.appVersion.trim()) {
      dev.appVersion = input.appVersion.trim().slice(0, 32);
    }
    if (typeof input.sdkInt === 'number' && Number.isFinite(input.sdkInt) && input.sdkInt > 0) {
      dev.sdkInt = Math.round(input.sdkInt);
    }

    const mirrors: Array<Promise<void>> = [mirrorToFirestore('guardianDevices', dev.id, dev)];
    if (previousAccess !== dev.usageAccessStatus) {
      const audit = appendAudit(
        store,
        {
          familyId: dev.familyId,
          actorUid: deviceActor.uid,
          action: 'device_permission_updated',
          targetId: dev.id,
          summary: `Usage Access on "${dev.nickname}" is now ${dev.usageAccessStatus}`,
        },
        now
      );
      mirrors.push(mirrorToFirestore('guardianAuditEvents', audit.id, audit));
    }

    await Promise.all(mirrors);
    const { deviceSessionHash: _s, ...safeDevice } = dev;
    return { device: safeDevice };
  });
}

export async function syncDeviceUsageSummaries(
  store: GuardianMemoryStore,
  deviceActor: ActorIdentity,
  input: {
    deviceId: string;
    deviceSessionSecret: string;
    usageAccessStatus: GuardianUsageAccessStatus;
    summaries: Array<{
      dateStr: string;
      timezone?: string;
      totalForegroundMs: number;
      firstObservedAt?: string | null;
      lastObservedAt?: string | null;
      apps?: Array<{
        packageName: string;
        appName?: string;
        foregroundMs: number;
        category?: GuardianUsageCategory;
        lastUsedAt?: string | null;
      }>;
      idempotencyKey?: string;
      aggregatedAt?: string;
    }>;
    now?: Date;
  }
): Promise<{
  device: Omit<GuardianDevice, 'deviceSessionHash'>;
  syncedCount: number;
  deduplicatedCount: number;
  lastUsageSyncAt: string;
}> {
  return withStoreLock(store, async () => {
    const dev = verifyCompanionDeviceAccess(store, deviceActor, input.deviceId, input.deviceSessionSecret);
    if (!VALID_USAGE_ACCESS_STATUSES.has(input.usageAccessStatus)) {
      throw new GuardianServiceError('Invalid usageAccessStatus.', 400, 'INVALID_USAGE_ACCESS_STATUS');
    }
    if (!Array.isArray(input.summaries) || input.summaries.length === 0 || input.summaries.length > 14) {
      throw new GuardianServiceError(
        'summaries must contain between 1 and 14 daily usage records.',
        400,
        'INVALID_USAGE_BATCH'
      );
    }
    if (input.usageAccessStatus !== 'granted') {
      throw new GuardianServiceError(
        'Usage summaries cannot be synced while Usage Access permission is not granted.',
        403,
        'USAGE_PERMISSION_REQUIRED'
      );
    }

    const now = input.now || new Date();
    const mirrors: Array<Promise<void>> = [];
    let syncedCount = 0;
    let deduplicatedCount = 0;

    for (const rawSummary of input.summaries) {
      const record = sanitizeDailyUsageInput(rawSummary, dev, now);
      const existing = store.dailyUsage.get(record.id);
      if (existing && existing.idempotencyKey === record.idempotencyKey) {
        deduplicatedCount += 1;
        continue;
      }
      store.dailyUsage.set(record.id, record);
      syncedCount += 1;
      mirrors.push(mirrorToFirestore('guardianDeviceUsageDaily', record.id, record));
    }

    dev.usageAccessStatus = input.usageAccessStatus;
    dev.usageAccessCheckedAt = now.toISOString();
    dev.lastSeenAt = now.toISOString();
    dev.lastUsageSyncAt = now.toISOString();
    dev.status = 'connected';
    mirrors.push(mirrorToFirestore('guardianDevices', dev.id, dev));

    await Promise.all(mirrors);
    const { deviceSessionHash: _s, ...safeDevice } = dev;
    return {
      device: safeDevice,
      syncedCount,
      deduplicatedCount,
      lastUsageSyncAt: dev.lastUsageSyncAt,
    };
  });
}

export function getFamilyUsageInsights(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  input: { familyId: string; deviceId?: string; days?: number; now?: Date }
): {
  familyId: string;
  todayDateStr: string;
  todayTotalMs: number;
  previousDayTotalMs: number;
  trendDeltaMs: number;
  lastSyncAt: string | null;
  dailySeries: GuardianDeviceUsageDaily[];
  topApps: Array<{
    packageName: string;
    appName: string;
    foregroundMs: number;
    sharePercent: number;
    category: GuardianUsageCategory;
  }>;
  devices: Array<Omit<GuardianDevice, 'deviceSessionHash'>>;
} {
  const { membership } = requireActiveMembership(store, input.familyId, actor.uid);
  const isGuardian = membership.role === 'owner' || membership.role === 'guardian';
  const now = input.now || new Date();
  const days = Math.max(1, Math.min(30, Math.round(Number(input.days) || 7)));

  const visibleDevices = Array.from(store.devices.values())
    .filter((d) => d.familyId === input.familyId && (isGuardian || d.ownerUid === actor.uid))
    .map(({ deviceSessionHash: _s, ...safe }) => {
      if (safe.status === 'connected' && safe.lastSeenAt) {
        const age = now.getTime() - Date.parse(safe.lastSeenAt);
        if (age > 5 * 60_000) {
          return { ...safe, status: 'offline' as const };
        }
      }
      return safe;
    });

  if (input.deviceId && !visibleDevices.some((d) => d.id === input.deviceId)) {
    throw new GuardianServiceError('Device not found in this family or access denied.', 403, 'DEVICE_ACCESS_DENIED');
  }

  const visibleDeviceIds = new Set(input.deviceId ? [input.deviceId] : visibleDevices.map((d) => d.id));
  const cutoffMs = now.getTime() - days * 24 * 60 * 60 * 1000;

  const dailySeries = Array.from(store.dailyUsage.values())
    .filter(
      (u) =>
        u.familyId === input.familyId &&
        visibleDeviceIds.has(u.deviceId) &&
        Date.parse(`${u.dateStr}T23:59:59Z`) >= cutoffMs
    )
    .sort((a, b) => a.dateStr.localeCompare(b.dateStr));

  const todayDateStr = now.toISOString().slice(0, 10);
  const prevDateStr = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const todayTotalMs = dailySeries
    .filter((d) => d.dateStr === todayDateStr)
    .reduce((sum, d) => sum + d.totalForegroundMs, 0);
  const previousDayTotalMs = dailySeries
    .filter((d) => d.dateStr === prevDateStr)
    .reduce((sum, d) => sum + d.totalForegroundMs, 0);

  const appAgg = new Map<
    string,
    { packageName: string; appName: string; foregroundMs: number; category: GuardianUsageCategory }
  >();
  let windowTotalMs = 0;
  let lastSyncAt: string | null = null;

  for (const day of dailySeries) {
    windowTotalMs += day.totalForegroundMs;
    if (!lastSyncAt || day.syncedAt > lastSyncAt) {
      lastSyncAt = day.syncedAt;
    }
    for (const app of day.apps) {
      const existing = appAgg.get(app.packageName);
      if (existing) {
        existing.foregroundMs += app.foregroundMs;
      } else {
        appAgg.set(app.packageName, {
          packageName: app.packageName,
          appName: app.appName,
          foregroundMs: app.foregroundMs,
          category: app.category,
        });
      }
    }
  }

  const topApps = Array.from(appAgg.values())
    .sort((a, b) => b.foregroundMs - a.foregroundMs)
    .slice(0, 20)
    .map((app) => ({
      ...app,
      sharePercent: windowTotalMs > 0 ? Math.round((app.foregroundMs / windowTotalMs) * 1000) / 10 : 0,
    }));

  return {
    familyId: input.familyId,
    todayDateStr,
    todayTotalMs,
    previousDayTotalMs,
    trendDeltaMs: todayTotalMs - previousDayTotalMs,
    lastSyncAt,
    dailySeries,
    topApps,
    devices: visibleDevices,
  };
}

export async function deleteDeviceUsageHistory(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  deviceId: string,
  now: Date = new Date()
): Promise<{ deletedCount: number; deviceId: string }> {
  return withStoreLock(store, async () => {
    const dev = store.devices.get(deviceId);
    if (!dev) {
      throw new GuardianServiceError('Device not found.', 404, 'DEVICE_NOT_FOUND');
    }
    const { membership } = requireActiveMembership(store, dev.familyId, actor.uid);
    const canDelete =
      dev.ownerUid === actor.uid || membership.role === 'owner' || membership.role === 'guardian';
    if (!canDelete) {
      throw new GuardianServiceError('Unauthorized to delete usage data for this device.', 403, 'FORBIDDEN');
    }

    const keysToDelete: string[] = [];
    for (const [key, rec] of store.dailyUsage.entries()) {
      if (rec.deviceId === deviceId && rec.familyId === dev.familyId) {
        keysToDelete.push(key);
      }
    }
    for (const key of keysToDelete) {
      store.dailyUsage.delete(key);
    }
    dev.lastUsageSyncAt = null;

    const audit = appendAudit(
      store,
      {
        familyId: dev.familyId,
        actorUid: actor.uid,
        action: 'device_usage_deleted',
        targetId: dev.id,
        summary: `Deleted ${keysToDelete.length} daily usage records for "${dev.nickname}"`,
      },
      now
    );

    const ops: Array<Promise<void>> = [
      mirrorToFirestore('guardianDevices', dev.id, dev),
      mirrorToFirestore('guardianAuditEvents', audit.id, audit),
    ];
    if (hasServiceAccountCredentials()) {
      const db = getAdminFirestore();
      if (db) {
        for (const key of keysToDelete) {
          ops.push(
            db
              .collection('guardianDeviceUsageDaily')
              .doc(key)
              .delete()
              .then(() => undefined)
              .catch(() => undefined)
          );
        }
      }
    }
    await Promise.all(ops);
    return { deletedCount: keysToDelete.length, deviceId: dev.id };
  });
}

// ==========================================
// STAGE 3.3 — LIVE SCREEN SHARE & CAMERA VIEW
// ==========================================

const VALID_LIVE_TYPES: ReadonlySet<GuardianLiveSessionType> = new Set([
  'screen_share',
  'camera_view',
  'microphone_audio',
  'screenshot',
]);
const ACTIVE_LIVE_STATUSES: ReadonlySet<GuardianLiveSessionStatus> = new Set([
  'requested',
  'accepted',
  'connecting',
  'live',
]);
const LIVE_REQUEST_TTL_MS = 2 * 60_000; // 2 minutes for user to accept
const LIVE_MAX_DURATION_MS = 30 * 60_000; // 30 minutes max active stream
const LIVE_HEARTBEAT_TIMEOUT_MS = 90_000; // 90s keepalive timeout
const LIVE_CONSENT_VERSION = 'v1-explicit-per-session';

export function createEphemeralTurnCredentials(
  subjectUid: string,
  now: Date = new Date()
): GuardianIceServer[] {
  const servers: GuardianIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
  const turnUrl = (process.env.TURN_URL || '').trim();
  const turnSecret = (process.env.TURN_SECRET || '').trim();
  if (turnUrl && turnSecret) {
    const ttlSeconds = 15 * 60;
    const expiry = Math.floor(now.getTime() / 1000) + ttlSeconds;
    const username = `${expiry}:${subjectUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'guardian'}`;
    const credential = crypto.createHmac('sha1', turnSecret).update(username).digest('base64');
    servers.push({
      urls: turnUrl.split(',').map((u) => u.trim()).filter(Boolean),
      username,
      credential,
    });
  }
  return servers;
}

function expireStaleLiveSessions(store: GuardianMemoryStore, now: Date): void {
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  for (const session of store.liveSessions.values()) {
    if (!ACTIVE_LIVE_STATUSES.has(session.status)) continue;
    const dev = store.devices.get(session.deviceId);
    if (!dev || dev.status === 'revoked') {
      session.status = 'revoked';
      session.endedAt = nowIso;
      session.terminationReason = 'device_revoked';
      continue;
    }
    if (Date.parse(session.expiresAt) <= nowMs) {
      const wasRequested = session.status === 'requested';
      session.status = 'expired';
      session.endedAt = nowIso;
      session.terminationReason = wasRequested ? 'request_expired' : 'max_duration_reached';
      continue;
    }
    if (
      (session.status === 'connecting' || session.status === 'live') &&
      session.lastHeartbeatAt &&
      nowMs - Date.parse(session.lastHeartbeatAt) > LIVE_HEARTBEAT_TIMEOUT_MS
    ) {
      session.status = 'expired';
      session.endedAt = nowIso;
      session.terminationReason = 'heartbeat_timeout';
    }
  }
}

export async function createLiveSession(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  input: {
    familyId: string;
    deviceId: string;
    sessionType: GuardianLiveSessionType;
    cameraFacing?: 'front' | 'back';
    now?: Date;
  }
): Promise<{ session: GuardianLiveSession; iceServers: GuardianIceServer[] }> {
  if (!VALID_LIVE_TYPES.has(input.sessionType)) {
    throw new GuardianServiceError('Invalid live sessionType.', 400, 'INVALID_LIVE_SESSION_TYPE');
  }
  return withStoreLock(store, async () => {
    const now = input.now || new Date();
    expireStaleLiveSessions(store, now);

    requireGuardianOrOwner(store, input.familyId, actor.uid);
    const dev = store.devices.get(input.deviceId);
    if (!dev || dev.familyId !== input.familyId) {
      throw new GuardianServiceError('Device not found in this family.', 404, 'DEVICE_NOT_FOUND');
    }
    if (dev.status === 'revoked') {
      throw new GuardianServiceError('Revoked devices cannot host live sessions.', 403, 'DEVICE_REVOKED');
    }
    if (dev.platform !== 'android') {
      throw new GuardianServiceError(
        `Live View (${input.sessionType}) requires a paired Android companion, not "${dev.platform}".`,
        400,
        'UNSUPPORTED_PLATFORM_FOR_LIVE_VIEW'
      );
    }
    if (dev.status !== 'connected' || !dev.lastSeenAt || now.getTime() - Date.parse(dev.lastSeenAt) > 5 * 60_000) {
      throw new GuardianServiceError(
        'Android device is offline or awaiting heartbeat. Open the companion app before requesting Live View.',
        409,
        'DEVICE_OFFLINE'
      );
    }

    for (const existing of store.liveSessions.values()) {
      if (
        existing.deviceId === dev.id &&
        existing.sessionType === input.sessionType &&
        ACTIVE_LIVE_STATUSES.has(existing.status)
      ) {
        throw new GuardianServiceError(
          `An active ${input.sessionType} session already exists for this device.`,
          409,
          'LIVE_SESSION_ALREADY_ACTIVE'
        );
      }
    }

    const sessionId = `glive_${now.getTime().toString(36)}_${crypto.randomBytes(8).toString('hex')}`;
    const session: GuardianLiveSession = {
      sessionId,
      familyId: dev.familyId,
      deviceId: dev.id,
      requesterUid: actor.uid,
      requesterName: (actor.name || actor.email || 'Guardian').slice(0, 64),
      deviceOwnerUid: dev.ownerUid,
      deviceNickname: dev.nickname,
      sessionType: input.sessionType,
      cameraFacing: input.sessionType === 'camera_view' ? (input.cameraFacing === 'front' ? 'front' : 'back') : undefined,
      status: 'requested',
      requestedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + LIVE_REQUEST_TTL_MS).toISOString(),
      consentVersion: LIVE_CONSENT_VERSION,
      signals: [],
    };
    store.liveSessions.set(sessionId, session);

    const audit = appendAudit(
      store,
      {
        familyId: dev.familyId,
        actorUid: actor.uid,
        action: 'live_session_requested',
        targetId: sessionId,
        summary: `Requested ${input.sessionType} on "${dev.nickname}"`,
      },
      now
    );

    await Promise.all([
      mirrorToFirestore('guardianLiveSessions', sessionId, session),
      mirrorToFirestore('guardianAuditEvents', audit.id, audit),
    ]);

    return {
      session,
      iceServers: createEphemeralTurnCredentials(actor.uid, now),
    };
  });
}

export function listLiveSessions(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  input: { familyId?: string; deviceId?: string; now?: Date } = {}
): { sessions: GuardianLiveSession[] } {
  const now = input.now || new Date();
  expireStaleLiveSessions(store, now);

  const sessions: GuardianLiveSession[] = [];
  for (const s of store.liveSessions.values()) {
    if (input.familyId && s.familyId !== input.familyId) continue;
    if (input.deviceId && s.deviceId !== input.deviceId) continue;

    const fam = store.families.get(s.familyId);
    const mem = store.memberships.get(`${s.familyId}_${actor.uid}`);
    if (!fam || !mem || mem.status !== 'active' || !fam.memberUids.includes(actor.uid)) {
      continue;
    }
    const isGuardian = mem.role === 'owner' || mem.role === 'guardian';
    if (!isGuardian && s.deviceOwnerUid !== actor.uid) {
      continue;
    }
    sessions.push(s);
  }

  sessions.sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  return { sessions: sessions.slice(0, 50) };
}

function authorizeLiveSessionParticipant(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  sessionId: string,
  deviceSessionSecret?: string
): { session: GuardianLiveSession; role: 'requester' | 'device' } {
  const session = store.liveSessions.get(sessionId);
  if (!session) {
    throw new GuardianServiceError('Live session not found.', 404, 'LIVE_SESSION_NOT_FOUND');
  }
  const { membership } = requireActiveMembership(store, session.familyId, actor.uid);

  if (deviceSessionSecret !== undefined) {
    verifyCompanionDeviceAccess(store, actor, session.deviceId, deviceSessionSecret);
    return { session, role: 'device' };
  }

  const isGuardian = membership.role === 'owner' || membership.role === 'guardian';
  if (isGuardian) {
    return { session, role: 'requester' };
  }
  if (session.deviceOwnerUid === actor.uid) {
    return { session, role: 'device' };
  }
  throw new GuardianServiceError('Unauthorized to access this live session.', 403, 'LIVE_SESSION_FORBIDDEN');
}

export function getLiveSessionDetails(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  input: { sessionId: string; deviceSessionSecret?: string; now?: Date }
): { session: GuardianLiveSession; iceServers: GuardianIceServer[] } {
  const now = input.now || new Date();
  expireStaleLiveSessions(store, now);
  const { session } = authorizeLiveSessionParticipant(store, actor, input.sessionId, input.deviceSessionSecret);
  return {
    session,
    iceServers: createEphemeralTurnCredentials(actor.uid, now),
  };
}

export async function respondToLiveSession(
  store: GuardianMemoryStore,
  deviceActor: ActorIdentity,
  input: {
    sessionId: string;
    deviceSessionSecret: string;
    action: 'accept' | 'reject' | 'permission_required';
    cameraFacing?: 'front' | 'back';
    now?: Date;
  }
): Promise<{ session: GuardianLiveSession; iceServers: GuardianIceServer[] }> {
  return withStoreLock(store, async () => {
    const now = input.now || new Date();
    expireStaleLiveSessions(store, now);

    const session = store.liveSessions.get(input.sessionId);
    if (!session) {
      throw new GuardianServiceError('Live session not found.', 404, 'LIVE_SESSION_NOT_FOUND');
    }
    verifyCompanionDeviceAccess(store, deviceActor, session.deviceId, input.deviceSessionSecret);

    if (session.status !== 'requested') {
      throw new GuardianServiceError(
        `Cannot respond to live session in "${session.status}" state.`,
        409,
        'LIVE_SESSION_NOT_REQUESTED'
      );
    }

    const nowIso = now.toISOString();
    if (input.action === 'accept') {
      session.status = 'accepted';
      session.acceptedAt = nowIso;
      session.lastHeartbeatAt = nowIso;
      session.expiresAt = new Date(now.getTime() + LIVE_MAX_DURATION_MS).toISOString();
      if (session.sessionType === 'camera_view' && input.cameraFacing) {
        session.cameraFacing = input.cameraFacing === 'front' ? 'front' : 'back';
      }
    } else if (input.action === 'reject') {
      session.status = 'rejected';
      session.endedAt = nowIso;
      session.terminationReason = 'device_user_rejected';
    } else if (input.action === 'permission_required') {
      session.status = 'permission_required';
      session.endedAt = nowIso;
      session.terminationReason = 'os_permission_denied';
    } else {
      throw new GuardianServiceError('Invalid response action.', 400, 'INVALID_LIVE_RESPONSE');
    }

    const audit = appendAudit(
      store,
      {
        familyId: session.familyId,
        actorUid: deviceActor.uid,
        action: `live_session_${input.action}`,
        targetId: session.sessionId,
        summary: `Device "${session.deviceNickname}" ${input.action}ed ${session.sessionType}`,
      },
      now
    );

    await Promise.all([
      mirrorToFirestore('guardianLiveSessions', session.sessionId, session),
      mirrorToFirestore('guardianAuditEvents', audit.id, audit),
    ]);

    return {
      session,
      iceServers: createEphemeralTurnCredentials(deviceActor.uid, now),
    };
  });
}

export async function postLiveSessionSignal(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  input: {
    sessionId: string;
    deviceSessionSecret?: string;
    kind: 'offer' | 'answer' | 'ice_candidate';
    payload: string;
    now?: Date;
  }
): Promise<{ session: GuardianLiveSession }> {
  return withStoreLock(store, async () => {
    const now = input.now || new Date();
    expireStaleLiveSessions(store, now);

    const { session, role } = authorizeLiveSessionParticipant(
      store,
      actor,
      input.sessionId,
      input.deviceSessionSecret
    );
    if (!ACTIVE_LIVE_STATUSES.has(session.status) || session.status === 'requested') {
      throw new GuardianServiceError(
        `Signaling not allowed while session is "${session.status}".`,
        409,
        'LIVE_SIGNAL_NOT_ALLOWED'
      );
    }

    const payload = String(input.payload || '');
    if (!payload || payload.length > 32_768) {
      throw new GuardianServiceError('Invalid signaling payload size.', 400, 'INVALID_SIGNAL_PAYLOAD');
    }
    if (input.kind !== 'offer' && input.kind !== 'answer' && input.kind !== 'ice_candidate') {
      throw new GuardianServiceError('Invalid signaling kind.', 400, 'INVALID_SIGNAL_KIND');
    }

    const msg: GuardianLiveSignalMessage = {
      id: `sig_${now.getTime().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      senderRole: role,
      kind: input.kind,
      payload,
      createdAt: now.toISOString(),
    };
    session.signals.push(msg);
    if (session.signals.length > 200) {
      session.signals.splice(0, session.signals.length - 200);
    }
    if (session.status === 'accepted' && (input.kind === 'offer' || input.kind === 'answer')) {
      session.status = 'connecting';
    }
    session.lastHeartbeatAt = now.toISOString();

    await mirrorToFirestore('guardianLiveSessions', session.sessionId, session);
    return { session };
  });
}

export async function heartbeatLiveSession(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  input: {
    sessionId: string;
    deviceSessionSecret?: string;
    markLive?: boolean;
    now?: Date;
  }
): Promise<{ session: GuardianLiveSession }> {
  return withStoreLock(store, async () => {
    const now = input.now || new Date();
    expireStaleLiveSessions(store, now);

    const { session } = authorizeLiveSessionParticipant(
      store,
      actor,
      input.sessionId,
      input.deviceSessionSecret
    );
    if (!ACTIVE_LIVE_STATUSES.has(session.status)) {
      throw new GuardianServiceError(
        `Heartbeat rejected: session is "${session.status}".`,
        409,
        'LIVE_SESSION_ENDED'
      );
    }
    const nowIso = now.toISOString();
    session.lastHeartbeatAt = nowIso;
    if (input.markLive && (session.status === 'accepted' || session.status === 'connecting')) {
      session.status = 'live';
      if (!session.connectedAt) session.connectedAt = nowIso;
    }

    await mirrorToFirestore('guardianLiveSessions', session.sessionId, session);
    return { session };
  });
}

export async function endLiveSession(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  input: {
    sessionId: string;
    deviceSessionSecret?: string;
    reason?: string;
    failed?: boolean;
    now?: Date;
  }
): Promise<{ session: GuardianLiveSession }> {
  return withStoreLock(store, async () => {
    const now = input.now || new Date();
    const { session } = authorizeLiveSessionParticipant(
      store,
      actor,
      input.sessionId,
      input.deviceSessionSecret
    );
    if (!ACTIVE_LIVE_STATUSES.has(session.status)) {
      return { session };
    }

    session.status = input.failed ? 'failed' : 'ended';
    session.endedAt = now.toISOString();
    session.terminationReason = (input.reason || (input.failed ? 'webrtc_failed' : 'user_ended')).slice(0, 64);

    const audit = appendAudit(
      store,
      {
        familyId: session.familyId,
        actorUid: actor.uid,
        action: 'live_session_ended',
        targetId: session.sessionId,
        summary: `Ended ${session.sessionType} on "${session.deviceNickname}" (${session.terminationReason})`,
      },
      now
    );

    await Promise.all([
      mirrorToFirestore('guardianLiveSessions', session.sessionId, session),
      mirrorToFirestore('guardianAuditEvents', audit.id, audit),
    ]);
    return { session };
  });
}

export async function clearFamilyLiveSessionHistory(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  familyId: string,
  now: Date = new Date()
): Promise<{ deletedCount: number }> {
  return withStoreLock(store, async () => {
    requireGuardianOrOwner(store, familyId, actor.uid);
    const toDelete: string[] = [];
    for (const [id, s] of store.liveSessions.entries()) {
      if (s.familyId === familyId && !ACTIVE_LIVE_STATUSES.has(s.status)) {
        toDelete.push(id);
      }
    }
    for (const id of toDelete) {
      store.liveSessions.delete(id);
      store.screenshots.delete(id);
      void deleteFromFirestore('guardianLiveSessions', id).catch(() => {});
      void deleteFromFirestore('guardianLiveScreenshots', id).catch(() => {});
    }

    const audit = appendAudit(
      store,
      {
        familyId,
        actorUid: actor.uid,
        action: 'live_session_history_cleared',
        summary: `Cleared ${toDelete.length} historical Live View session metadata record(s)`,
      },
      now
    );
    await mirrorToFirestore('guardianAuditEvents', audit.id, audit);
    return { deletedCount: toDelete.length };
  });
}

const SCREENSHOT_TTL_MS = 5 * 60_000; // 5 minutes ephemeral delivery
const MAX_SCREENSHOT_BASE64_LEN = 2_800_000; // ~2MB binary image

function purgeExpiredScreenshots(store: GuardianMemoryStore, now: Date): void {
  const nowMs = now.getTime();
  for (const [id, shot] of store.screenshots.entries()) {
    const dev = store.devices.get(shot.deviceId);
    if (!dev || dev.status === 'revoked' || Date.parse(shot.expiresAt) <= nowMs) {
      store.screenshots.delete(id);
      void deleteFromFirestore('guardianLiveScreenshots', id).catch(() => {});
    }
  }
}

export async function submitLiveScreenshot(
  store: GuardianMemoryStore,
  deviceActor: ActorIdentity,
  input: {
    sessionId: string;
    deviceSessionSecret: string;
    captureBlocked?: boolean;
    blockReason?: string;
    mimeType?: string;
    imageBase64?: string;
    now?: Date;
  }
): Promise<{ session: GuardianLiveSession; delivered: boolean }> {
  return withStoreLock(store, async () => {
    const now = input.now || new Date();
    expireStaleLiveSessions(store, now);
    purgeExpiredScreenshots(store, now);

    const session = store.liveSessions.get(input.sessionId);
    if (!session) {
      throw new GuardianServiceError('Screenshot session not found.', 404, 'LIVE_SESSION_NOT_FOUND');
    }
    verifyCompanionDeviceAccess(store, deviceActor, session.deviceId, input.deviceSessionSecret);

    if (session.sessionType !== 'screenshot') {
      throw new GuardianServiceError('Session is not a screenshot request.', 400, 'INVALID_LIVE_SESSION_TYPE');
    }
    // Single-use screenshot upload: must be in 'accepted' state
    if (session.status !== 'accepted') {
      throw new GuardianServiceError(
        `Screenshot upload rejected while session is "${session.status}".`,
        409,
        'SCREENSHOT_ALREADY_CONSUMED_OR_INVALID'
      );
    }

    const nowIso = now.toISOString();
    if (input.captureBlocked) {
      session.status = 'capture_blocked';
      session.endedAt = nowIso;
      session.terminationReason = (input.blockReason || 'flag_secure_or_protected').slice(0, 64);

      const audit = appendAudit(
        store,
        {
          familyId: session.familyId,
          actorUid: deviceActor.uid,
          action: 'screenshot_capture_blocked',
          targetId: session.sessionId,
          summary: `Screenshot blocked by OS/FLAG_SECURE on "${session.deviceNickname}"`,
        },
        now
      );
      await Promise.all([
        mirrorToFirestore('guardianLiveSessions', session.sessionId, session),
        mirrorToFirestore('guardianAuditEvents', audit.id, audit),
      ]);
      return { session, delivered: false };
    }

    const mimeType = input.mimeType === 'image/jpeg' ? 'image/jpeg' : input.mimeType === 'image/png' ? 'image/png' : null;
    if (!mimeType) {
      throw new GuardianServiceError('Unsupported screenshot mimeType (expected image/png or image/jpeg).', 400, 'INVALID_SCREENSHOT_MIME');
    }
    const cleanB64 = String(input.imageBase64 || '').trim();
    if (!cleanB64 || cleanB64.length > MAX_SCREENSHOT_BASE64_LEN || !/^[A-Za-z0-9+/=]+$/.test(cleanB64)) {
      throw new GuardianServiceError('Invalid or oversized screenshot payload.', 400, 'INVALID_SCREENSHOT_PAYLOAD');
    }

    const shot: GuardianEphemeralScreenshot = {
      sessionId: session.sessionId,
      familyId: session.familyId,
      deviceId: session.deviceId,
      deviceNickname: session.deviceNickname,
      mimeType,
      imageBase64: cleanB64,
      capturedAt: nowIso,
      expiresAt: new Date(now.getTime() + SCREENSHOT_TTL_MS).toISOString(),
    };
    store.screenshots.set(session.sessionId, shot);

    session.status = 'ended';
    session.connectedAt = nowIso;
    session.endedAt = nowIso;
    session.terminationReason = 'screenshot_delivered';

    const audit = appendAudit(
      store,
      {
        familyId: session.familyId,
        actorUid: deviceActor.uid,
        action: 'screenshot_delivered',
        targetId: session.sessionId,
        summary: `One-shot screenshot delivered from "${session.deviceNickname}" (ephemeral, not persisted)`,
      },
      now
    );

    await Promise.all([
      mirrorToFirestore('guardianLiveSessions', session.sessionId, session),
      mirrorToFirestore('guardianLiveScreenshots', session.sessionId, shot),
      mirrorToFirestore('guardianAuditEvents', audit.id, audit),
    ]);
    return { session, delivered: true };
  });
}

export function getLiveScreenshot(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  sessionId: string,
  now: Date = new Date()
): { screenshot: GuardianEphemeralScreenshot } {
  purgeExpiredScreenshots(store, now);
  const session = store.liveSessions.get(sessionId);
  if (!session) {
    throw new GuardianServiceError('Screenshot session not found.', 404, 'LIVE_SESSION_NOT_FOUND');
  }
  requireGuardianOrOwner(store, session.familyId, actor.uid);

  const shot = store.screenshots.get(sessionId);
  if (!shot) {
    throw new GuardianServiceError('Screenshot has expired, been cleared, or not yet delivered.', 404, 'SCREENSHOT_NOT_AVAILABLE');
  }
  return { screenshot: shot };
}

export async function clearLiveScreenshot(
  store: GuardianMemoryStore,
  actor: ActorIdentity,
  sessionId: string,
  now: Date = new Date()
): Promise<{ cleared: boolean }> {
  return withStoreLock(store, async () => {
    const session = store.liveSessions.get(sessionId);
    if (!session) {
      throw new GuardianServiceError('Screenshot session not found.', 404, 'LIVE_SESSION_NOT_FOUND');
    }
    const { membership } = requireActiveMembership(store, session.familyId, actor.uid);
    const isGuardian = membership.role === 'owner' || membership.role === 'guardian';
    if (!isGuardian && session.deviceOwnerUid !== actor.uid) {
      throw new GuardianServiceError('Unauthorized to clear this screenshot.', 403, 'FORBIDDEN');
    }

    const existed = store.screenshots.delete(sessionId);
    if (existed) {
      const audit = appendAudit(
        store,
        {
          familyId: session.familyId,
          actorUid: actor.uid,
          action: 'screenshot_cleared',
          targetId: sessionId,
          summary: `Cleared ephemeral screenshot for "${session.deviceNickname}"`,
        },
        now
      );
      await Promise.all([
        deleteFromFirestore('guardianLiveScreenshots', sessionId),
        mirrorToFirestore('guardianAuditEvents', audit.id, audit),
      ]);
    }
    return { cleared: existed };
  });
}

