import crypto from 'crypto';
import type { Firestore } from 'firebase-admin/firestore';
import {
  getAdminFirestore,
  hasServiceAccountCredentials,
  lookupFirebaseUserWithServiceAccount,
  revokeRefreshTokensWithServiceAccount,
} from '../firebaseAdmin.js';
import { emailNotificationService } from './emailNotificationService.js';

export type ProfileVisibility = 'public' | 'squadmates' | 'private';
export type DmPermission = 'everyone' | 'squadmates' | 'friends' | 'nobody';
export type ActivityVisibility = 'public' | 'squadmates' | 'private';

export interface PrivacySettingsRecord {
  userId: string;
  profileVisibility: ProfileVisibility;
  allowDmsFrom: DmPermission;
  showOnlineStatus: boolean;
  showStudyProgress: boolean;
  showActivity: ActivityVisibility;
  showPersonalInfo: boolean;
  allowFriendRequests: boolean;
  allowRoomInvites: boolean;
  updatedAt: string;
}

export interface BlockedUserRecord {
  blockedUid: string;
  reason?: string;
  createdAt: string;
}

export interface UserSessionRecord {
  sessionId: string;
  userId: string;
  deviceLabel: string;
  platform: string;
  authMethod: 'google' | 'focusflow_id' | 'email' | 'unknown';
  ipPrefix: string;
  userAgent: string;
  createdAt: string;
  lastActiveAt: string;
  revokedAt?: string | null;
}

export type SecurityEventType =
  | 'login_success'
  | 'login_failure'
  | 'focusflow_id_lockout'
  | 'focusflow_id_rotated'
  | 'focusflow_id_revoked'
  | 'session_revoked'
  | 'all_sessions_revoked'
  | 'password_changed'
  | 'password_reset_requested'
  | 'privacy_updated'
  | 'user_blocked'
  | 'user_unblocked'
  | 'suspicious_login'
  | 'account_deletion_requested'
  | 'account_deleted';

export interface SecurityEventRecord {
  id: string;
  userId: string;
  eventType: SecurityEventType;
  summary: string;
  authMethod?: string;
  ipPrefix?: string;
  userAgent?: string;
  severity: 'info' | 'warning' | 'critical';
  createdAt: string;
}

export function defaultPrivacySettings(userId: string): PrivacySettingsRecord {
  return {
    userId,
    profileVisibility: 'squadmates',
    allowDmsFrom: 'squadmates',
    showOnlineStatus: true,
    showStudyProgress: true,
    showActivity: 'squadmates',
    showPersonalInfo: false,
    allowFriendRequests: true,
    allowRoomInvites: true,
    updatedAt: new Date().toISOString(),
  };
}

function maskIpPrefix(ip?: string): string {
  if (!ip) return '';
  const trimmed = ip.trim();
  if (trimmed.includes(':')) {
    return `${trimmed.split(':').slice(0, 3).join(':')}::*`;
  }
  const parts = trimmed.split('.');
  if (parts.length === 4) {
    return `${parts[0]}.${parts[1]}.${parts[2]}.*`;
  }
  return 'unknown';
}

function sanitizeUserAgent(ua?: string): string {
  return String(ua || '').replace(/[\r\n\t]+/g, ' ').slice(0, 180);
}

const memPrivacy = new Map<string, PrivacySettingsRecord>();
const memBlocked = new Map<string, Map<string, BlockedUserRecord>>();
const memSessions = new Map<string, Map<string, UserSessionRecord>>();
const memEvents = new Map<string, SecurityEventRecord[]>();

export class SecurityPrivacyService {
  constructor(
    private readonly dbProvider: () => Firestore | null = () => {
      if (!hasServiceAccountCredentials()) return null;
      try {
        return getAdminFirestore();
      } catch {
        return null;
      }
    }
  ) {}

  async getPrivacySettings(uid: string): Promise<PrivacySettingsRecord> {
    const db = this.dbProvider();
    if (!db) {
      return memPrivacy.get(uid) ?? defaultPrivacySettings(uid);
    }
    const snap = await db.collection('users').doc(uid).collection('privacy_settings').doc('state').get();
    if (!snap.exists) {
      return defaultPrivacySettings(uid);
    }
    return { ...defaultPrivacySettings(uid), ...(snap.data() as Partial<PrivacySettingsRecord>), userId: uid };
  }

  async updatePrivacySettings(
    uid: string,
    patch: Partial<Omit<PrivacySettingsRecord, 'userId' | 'updatedAt'>>
  ): Promise<PrivacySettingsRecord> {
    const current = await this.getPrivacySettings(uid);
    const allowedVisibility = new Set<ProfileVisibility>(['public', 'squadmates', 'private']);
    const allowedDm = new Set<DmPermission>(['everyone', 'squadmates', 'friends', 'nobody']);
    const allowedActivity = new Set<ActivityVisibility>(['public', 'squadmates', 'private']);

    const next: PrivacySettingsRecord = {
      userId: uid,
      profileVisibility:
        patch.profileVisibility && allowedVisibility.has(patch.profileVisibility)
          ? patch.profileVisibility
          : current.profileVisibility,
      allowDmsFrom:
        patch.allowDmsFrom && allowedDm.has(patch.allowDmsFrom) ? patch.allowDmsFrom : current.allowDmsFrom,
      showOnlineStatus:
        typeof patch.showOnlineStatus === 'boolean' ? patch.showOnlineStatus : current.showOnlineStatus,
      showStudyProgress:
        typeof patch.showStudyProgress === 'boolean' ? patch.showStudyProgress : current.showStudyProgress,
      showActivity:
        patch.showActivity && allowedActivity.has(patch.showActivity)
          ? patch.showActivity
          : current.showActivity,
      showPersonalInfo:
        typeof patch.showPersonalInfo === 'boolean' ? patch.showPersonalInfo : current.showPersonalInfo,
      allowFriendRequests:
        typeof patch.allowFriendRequests === 'boolean' ? patch.allowFriendRequests : current.allowFriendRequests,
      allowRoomInvites:
        typeof patch.allowRoomInvites === 'boolean' ? patch.allowRoomInvites : current.allowRoomInvites,
      updatedAt: new Date().toISOString(),
    };

    const db = this.dbProvider();
    if (!db) {
      memPrivacy.set(uid, next);
    } else {
      await db.collection('users').doc(uid).collection('privacy_settings').doc('state').set(next, { merge: true });
      // Sync leaderboard profile public flag if present
      const lbRef = db.collection('leaderboard_profiles').doc(uid);
      const lbSnap = await lbRef.get().catch(() => null);
      if (lbSnap?.exists) {
        await lbRef.set({ isPublic: next.profileVisibility === 'public', updatedAt: next.updatedAt }, { merge: true }).catch(() => {});
      }
    }

    await this.recordSecurityEvent({
      userId: uid,
      eventType: 'privacy_updated',
      summary: 'Updated privacy and visibility preferences.',
      severity: 'info',
    });

    return next;
  }

  async listBlockedUsers(uid: string): Promise<BlockedUserRecord[]> {
    const db = this.dbProvider();
    if (!db) {
      const m = memBlocked.get(uid);
      return m ? [...m.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : [];
    }
    const snap = await db.collection('users').doc(uid).collection('blocked_users').orderBy('createdAt', 'desc').get();
    return snap.docs.map((d) => d.data() as BlockedUserRecord);
  }

  async blockUser(uid: string, targetUid: string, reason?: string): Promise<BlockedUserRecord> {
    const cleanTarget = targetUid.trim();
    if (!cleanTarget || cleanTarget === uid) {
      throw new Error('Cannot block self or empty user ID.');
    }
    const rec: BlockedUserRecord = {
      blockedUid: cleanTarget,
      ...(reason ? { reason: String(reason).slice(0, 200) } : {}),
      createdAt: new Date().toISOString(),
    };
    const db = this.dbProvider();
    if (!db) {
      if (!memBlocked.has(uid)) memBlocked.set(uid, new Map());
      memBlocked.get(uid)!.set(cleanTarget, rec);
    } else {
      await db.collection('users').doc(uid).collection('blocked_users').doc(cleanTarget).set(rec);
    }
    await this.recordSecurityEvent({
      userId: uid,
      eventType: 'user_blocked',
      summary: 'Blocked a user from messaging and interactions.',
      severity: 'info',
    });
    return rec;
  }

  async unblockUser(uid: string, targetUid: string): Promise<{ unblocked: boolean }> {
    const cleanTarget = targetUid.trim();
    const db = this.dbProvider();
    if (!db) {
      memBlocked.get(uid)?.delete(cleanTarget);
    } else {
      await db.collection('users').doc(uid).collection('blocked_users').doc(cleanTarget).delete();
    }
    await this.recordSecurityEvent({
      userId: uid,
      eventType: 'user_unblocked',
      summary: 'Unblocked a user.',
      severity: 'info',
    });
    return { unblocked: true };
  }

  async isBlockedBetween(uidA: string, uidB: string): Promise<boolean> {
    const db = this.dbProvider();
    if (!db) {
      return Boolean(memBlocked.get(uidA)?.has(uidB) || memBlocked.get(uidB)?.has(uidA));
    }
    const [aSnap, bSnap] = await Promise.all([
      db.collection('users').doc(uidA).collection('blocked_users').doc(uidB).get(),
      db.collection('users').doc(uidB).collection('blocked_users').doc(uidA).get(),
    ]);
    return aSnap.exists || bSnap.exists;
  }

  async registerOrTouchSession(params: {
    userId: string;
    sessionId?: string;
    deviceLabel?: string;
    platform?: string;
    authMethod?: UserSessionRecord['authMethod'];
    ip?: string;
    userAgent?: string;
  }): Promise<UserSessionRecord> {
    const nowIso = new Date().toISOString();
    const sessionId =
      params.sessionId && /^[a-zA-Z0-9_-]{8,80}$/.test(params.sessionId)
        ? params.sessionId
        : `ses_${crypto.randomBytes(12).toString('hex')}`;
    const db = this.dbProvider();
    const existing = db
      ? await db
          .collection('users')
          .doc(params.userId)
          .collection('sessions')
          .doc(sessionId)
          .get()
          .then((s) => (s.exists ? (s.data() as UserSessionRecord) : null))
      : memSessions.get(params.userId)?.get(sessionId) ?? null;

    const record: UserSessionRecord = {
      sessionId,
      userId: params.userId,
      deviceLabel: String(params.deviceLabel || existing?.deviceLabel || 'Web Browser').slice(0, 80),
      platform: String(params.platform || existing?.platform || 'Web').slice(0, 40),
      authMethod: params.authMethod || existing?.authMethod || 'unknown',
      ipPrefix: maskIpPrefix(params.ip) || existing?.ipPrefix || 'unknown',
      userAgent: sanitizeUserAgent(params.userAgent) || existing?.userAgent || '',
      createdAt: existing?.createdAt ?? nowIso,
      lastActiveAt: nowIso,
      revokedAt: null,
    };

    if (!db) {
      if (!memSessions.has(params.userId)) memSessions.set(params.userId, new Map());
      memSessions.get(params.userId)!.set(sessionId, record);
    } else {
      await db.collection('users').doc(params.userId).collection('sessions').doc(sessionId).set(record);
    }

    if (!existing) {
      await this.recordSecurityEvent({
        userId: params.userId,
        eventType: 'login_success',
        summary: `New session signed in via ${record.authMethod} on ${record.deviceLabel}.`,
        authMethod: record.authMethod,
        ipPrefix: record.ipPrefix,
        userAgent: record.userAgent,
        severity: 'info',
      });
    }
    return record;
  }

  async listSessions(uid: string): Promise<UserSessionRecord[]> {
    const db = this.dbProvider();
    if (!db) {
      const m = memSessions.get(uid);
      return m ? [...m.values()].sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt)) : [];
    }
    const snap = await db
      .collection('users')
      .doc(uid)
      .collection('sessions')
      .orderBy('lastActiveAt', 'desc')
      .limit(50)
      .get();
    return snap.docs.map((d) => d.data() as UserSessionRecord);
  }

  async revokeSession(uid: string, sessionId: string): Promise<{ revoked: boolean }> {
    const nowIso = new Date().toISOString();
    const db = this.dbProvider();
    if (!db) {
      const s = memSessions.get(uid)?.get(sessionId);
      if (s) memSessions.get(uid)!.set(sessionId, { ...s, revokedAt: nowIso });
    } else {
      await db
        .collection('users')
        .doc(uid)
        .collection('sessions')
        .doc(sessionId)
        .set({ revokedAt: nowIso }, { merge: true });
    }
    await this.recordSecurityEvent({
      userId: uid,
      eventType: 'session_revoked',
      summary: `Revoked session ${sessionId.slice(0, 12)}….`,
      severity: 'warning',
    });
    return { revoked: true };
  }

  async revokeAllSessions(uid: string): Promise<{ revokedCount: number; authTokensRevoked: boolean }> {
    const nowIso = new Date().toISOString();
    const sessions = await this.listSessions(uid);
    const active = sessions.filter((s) => !s.revokedAt);
    const db = this.dbProvider();

    if (!db) {
      for (const s of active) {
        memSessions.get(uid)?.set(s.sessionId, { ...s, revokedAt: nowIso });
      }
    } else {
      const batch = db.batch();
      for (const s of active) {
        batch.set(
          db.collection('users').doc(uid).collection('sessions').doc(s.sessionId),
          { revokedAt: nowIso },
          { merge: true }
        );
      }
      await batch.commit();
    }

    let authTokensRevoked = false;
    try {
      await revokeRefreshTokensWithServiceAccount(uid);
      authTokensRevoked = true;
    } catch {
      authTokensRevoked = false;
    }

    await this.recordSecurityEvent({
      userId: uid,
      eventType: 'all_sessions_revoked',
      summary: `Signed out all active devices (${active.length} sessions revoked).`,
      severity: 'critical',
      notifyEmail: true,
    });
    return { revokedCount: active.length, authTokensRevoked };
  }

  async recordSecurityEvent(params: {
    userId: string;
    eventType: SecurityEventType;
    summary: string;
    authMethod?: string;
    ipPrefix?: string;
    userAgent?: string;
    severity: 'info' | 'warning' | 'critical';
    notifyEmail?: boolean;
  }): Promise<SecurityEventRecord> {
    const id = `sec_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    const rec: SecurityEventRecord = {
      id,
      userId: params.userId,
      eventType: params.eventType,
      summary: params.summary.slice(0, 300),
      ...(params.authMethod ? { authMethod: params.authMethod.slice(0, 40) } : {}),
      ...(params.ipPrefix ? { ipPrefix: params.ipPrefix.slice(0, 40) } : {}),
      ...(params.userAgent ? { userAgent: sanitizeUserAgent(params.userAgent) } : {}),
      severity: params.severity,
      createdAt: new Date().toISOString(),
    };
    const db = this.dbProvider();
    if (!db) {
      if (!memEvents.has(params.userId)) memEvents.set(params.userId, []);
      memEvents.get(params.userId)!.unshift(rec);
    } else {
      await db.collection('users').doc(params.userId).collection('security_events').doc(id).set(rec);
    }

    // Mandatory security email for critical security events (cannot be disabled)
    if (params.notifyEmail || params.severity === 'critical') {
      void (async () => {
        try {
          const authUser = await lookupFirebaseUserWithServiceAccount(params.userId).catch(() => null);
          if (authUser?.email) {
            await emailNotificationService.sendEmail({
              ownerUid: params.userId,
              toEmail: authUser.email,
              emailVerified: Boolean(authUser.emailVerified),
              templateKey: 'security_alert',
              context: {
                title: 'Security Alert on Your FocusFlow Account',
                message: rec.summary,
                categoryLabel: 'Account Security',
                highlightValue: params.eventType.replace(/_/g, ' ').toUpperCase(),
                deepLinkUrl: '/?tab=settings&section=security#settings',
              },
              idempotencyKey: `sec_email:${id}`,
              mandatory: true,
            });
          }
        } catch {
          // non-fatal best-effort security alert email
        }
      })();
    }

    return rec;
  }

  async listSecurityEvents(uid: string, limitCount = 50): Promise<SecurityEventRecord[]> {
    const db = this.dbProvider();
    if (!db) {
      return (memEvents.get(uid) ?? []).slice(0, limitCount);
    }
    const snap = await db
      .collection('users')
      .doc(uid)
      .collection('security_events')
      .orderBy('createdAt', 'desc')
      .limit(Math.min(100, Math.max(1, limitCount)))
      .get();
    return snap.docs.map((d) => d.data() as SecurityEventRecord);
  }
}

export const securityPrivacyService = new SecurityPrivacyService();
