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

export interface GuardianMemoryStore {
  families: Map<string, GuardianFamily>;
  memberships: Map<string, GuardianMembership>;
  invitations: Map<string, GuardianInvitation>;
  pairingSessions: Map<string, GuardianPairingSession>;
  devices: Map<string, GuardianDevice>;
  auditEvents: GuardianAuditEvent[];
}

export function createGuardianMemoryStore(): GuardianMemoryStore {
  return {
    families: new Map(),
    memberships: new Map(),
    invitations: new Map(),
    pairingSessions: new Map(),
    devices: new Map(),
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

async function mirrorToFirestore(collection: string, docId: string, data: unknown): Promise<void> {
  if (!hasServiceAccountCredentials()) return;
  try {
    const db = getAdminFirestore();
    await db.collection(collection).doc(docId).set(data as Record<string, unknown>, { merge: true });
  } catch (err) {
    console.warn(`[Guardian] Firestore mirror skipped for ${collection}/${docId}:`, err);
  }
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

export async function recordDeviceHeartbeat(
  store: GuardianMemoryStore,
  deviceActor: ActorIdentity,
  input: { deviceId: string; deviceSessionSecret: string; osVersion?: string; now?: Date }
): Promise<{ device: Omit<GuardianDevice, 'deviceSessionHash'> }> {
  return withStoreLock(store, async () => {
    const dev = store.devices.get(input.deviceId);
    if (!dev) {
      throw new GuardianServiceError('Device not found.', 404, 'DEVICE_NOT_FOUND');
    }
    if (dev.status === 'revoked') {
      throw new GuardianServiceError('Device has been revoked and cannot send heartbeats.', 403, 'DEVICE_REVOKED');
    }
    if (dev.ownerUid !== deviceActor.uid) {
      throw new GuardianServiceError('Device ownership mismatch.', 403, 'DEVICE_OWNER_MISMATCH');
    }
    const providedHash = hashGuardianToken(input.deviceSessionSecret || '');
    if (!dev.deviceSessionHash || !timingSafeEqualHex(dev.deviceSessionHash, providedHash)) {
      throw new GuardianServiceError('Invalid device session secret.', 401, 'INVALID_DEVICE_SECRET');
    }

    const now = input.now || new Date();
    dev.lastSeenAt = now.toISOString();
    dev.status = 'connected';
    if (input.osVersion && input.osVersion.trim()) {
      dev.osVersion = input.osVersion.trim().slice(0, 48);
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

    await Promise.all([
      mirrorToFirestore('guardianDevices', dev.id, dev),
      mirrorToFirestore('guardianAuditEvents', audit.id, audit),
    ]);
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

