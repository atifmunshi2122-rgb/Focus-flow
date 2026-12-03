import { auth } from './firebase.ts';
import type { GuardianPlatform } from '../components/guardian/types.ts';

export type GuardianRole = 'owner' | 'guardian' | 'child';
export type GuardianDeviceStatus = 'pending' | 'paired' | 'connected' | 'offline' | 'revoked' | 'error';

export interface GuardianFamilyDto {
  id: string;
  name: string;
  ownerUid: string;
  memberUids: string[];
  guardianUids: string[];
  createdAt: string;
  updatedAt: string;
}

export interface GuardianMembershipDto {
  id: string;
  familyId: string;
  userId: string;
  displayName: string;
  email: string;
  role: GuardianRole;
  status: 'active' | 'removed' | 'left';
  joinedAt: string;
  updatedAt: string;
}

export interface GuardianInvitationDto {
  id: string;
  familyId: string;
  familyName: string;
  inviterUid: string;
  inviterName: string;
  inviteeEmail: string;
  targetRole: 'guardian' | 'child';
  status: 'pending' | 'accepted' | 'rejected' | 'revoked' | 'expired';
  expiresAt: string;
  createdAt: string;
}

export interface GuardianPairingSessionDto {
  id: string;
  familyId: string;
  createdByUid: string;
  deviceNickname: string;
  targetPlatform: GuardianPlatform;
  consentConfirmedByGuardian: boolean;
  status: 'pending' | 'approved' | 'cancelled' | 'expired';
  expiresAt: string;
  createdAt: string;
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

export interface GuardianAppUsageSummaryDto {
  packageName: string;
  appName: string;
  foregroundMs: number;
  category: GuardianUsageCategory;
  lastUsedAt: string | null;
}

export interface GuardianDeviceUsageDailyDto {
  id: string;
  familyId: string;
  deviceId: string;
  ownerUid: string;
  dateStr: string;
  timezone: string;
  totalForegroundMs: number;
  firstObservedAt: string | null;
  lastObservedAt: string | null;
  apps: GuardianAppUsageSummaryDto[];
  idempotencyKey: string;
  aggregatedAt: string;
  syncedAt: string;
}

export interface GuardianFamilyUsageResponse {
  familyId: string;
  todayDateStr: string;
  todayTotalMs: number;
  previousDayTotalMs: number;
  trendDeltaMs: number;
  lastSyncAt: string | null;
  dailySeries: GuardianDeviceUsageDailyDto[];
  topApps: Array<{
    packageName: string;
    appName: string;
    foregroundMs: number;
    sharePercent: number;
    category: GuardianUsageCategory;
  }>;
  devices: GuardianDeviceDto[];
}

export interface GuardianDeviceDto {
  id: string;
  familyId: string;
  ownerUid: string;
  devicePublicId: string;
  nickname: string;
  platform: GuardianPlatform;
  osVersion: string;
  status: GuardianDeviceStatus;
  consentAccepted: boolean;
  consentAcceptedAt: string;
  pairedAt: string;
  lastSeenAt: string | null;
  revokedAt?: string;
  usageAccessStatus?: GuardianUsageAccessStatus;
  usageAccessCheckedAt?: string | null;
  lastUsageSyncAt?: string | null;
  capabilities?: string[];
  appVersion?: string;
  sdkInt?: number;
}

export interface GuardianAuditEventDto {
  id: string;
  familyId: string;
  actorUid: string;
  action: string;
  targetId?: string;
  summary: string;
  createdAt: string;
}

export interface GuardianFamilyBundle {
  family: GuardianFamilyDto;
  myRole: GuardianRole;
  members: GuardianMembershipDto[];
  devices: GuardianDeviceDto[];
  pendingInvitations: GuardianInvitationDto[];
  pendingPairings: GuardianPairingSessionDto[];
  auditEvents: GuardianAuditEventDto[];
}

export interface GuardianWorkspaceResponse {
  families: GuardianFamilyBundle[];
  incomingInvitations: GuardianInvitationDto[];
}

async function guardianFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in with Google to use FocusFlow Guardian.');
  }
  const token = await user.getIdToken();
  const res = await fetch(`/api/guardian${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Guardian request failed (${res.status})`);
  }
  return data as T;
}

export const guardianApi = {
  getWorkspace: () => guardianFetch<GuardianWorkspaceResponse>('/workspace'),

  createFamily: (name: string) =>
    guardianFetch<{ family: GuardianFamilyDto; membership: GuardianMembershipDto }>('/families', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  inviteMember: (familyId: string, inviteeEmail: string, targetRole: 'guardian' | 'child') =>
    guardianFetch<{ invitation: GuardianInvitationDto; inviteToken: string }>(
      `/families/${encodeURIComponent(familyId)}/invitations`,
      {
        method: 'POST',
        body: JSON.stringify({ inviteeEmail, targetRole }),
      }
    ),

  respondToInvitation: (params: {
    inviteToken?: string;
    invitationId?: string;
    action: 'accept' | 'reject';
  }) =>
    guardianFetch<{ status: 'accepted' | 'rejected'; familyId: string; role: GuardianRole }>(
      '/invitations/respond',
      {
        method: 'POST',
        body: JSON.stringify(params),
      }
    ),

  removeMember: (familyId: string, targetUid: string) =>
    guardianFetch<{ removedUid: string }>(
      `/families/${encodeURIComponent(familyId)}/members/${encodeURIComponent(targetUid)}`,
      { method: 'DELETE' }
    ),

  leaveFamily: (familyId: string) =>
    guardianFetch<{ left: true }>(`/families/${encodeURIComponent(familyId)}/leave`, {
      method: 'POST',
    }),

  transferOwnership: (familyId: string, newOwnerUid: string) =>
    guardianFetch<{ family: GuardianFamilyDto }>(
      `/families/${encodeURIComponent(familyId)}/transfer-ownership`,
      {
        method: 'POST',
        body: JSON.stringify({ newOwnerUid }),
      }
    ),

  createPairingSession: (
    familyId: string,
    payload: {
      deviceNickname: string;
      targetPlatform: GuardianPlatform;
      consentConfirmed: boolean;
    }
  ) =>
    guardianFetch<{
      session: GuardianPairingSessionDto;
      pairingToken: string;
      manualCode: string;
    }>(`/families/${encodeURIComponent(familyId)}/pairing-sessions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  approvePairing: (payload: {
    pairingToken?: string;
    manualCode?: string;
    devicePublicId: string;
    deviceNickname?: string;
    platform: GuardianPlatform;
    osVersion: string;
    consentAccepted: boolean;
  }) =>
    guardianFetch<{ device: GuardianDeviceDto; deviceSessionSecret: string }>('/pairing/approve', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  cancelPairingSession: (sessionId: string) =>
    guardianFetch<{ cancelled: true }>(
      `/pairing-sessions/${encodeURIComponent(sessionId)}/cancel`,
      { method: 'POST' }
    ),

  revokeDevice: (deviceId: string) =>
    guardianFetch<{ revoked: true; deviceId: string }>(
      `/devices/${encodeURIComponent(deviceId)}/revoke`,
      { method: 'POST' }
    ),

  getFamilyUsage: (familyId: string, options?: { deviceId?: string; days?: number }) => {
    const params = new URLSearchParams();
    if (options?.deviceId) params.set('deviceId', options.deviceId);
    if (options?.days) params.set('days', String(options.days));
    const qs = params.toString();
    return guardianFetch<GuardianFamilyUsageResponse>(
      `/families/${encodeURIComponent(familyId)}/usage${qs ? `?${qs}` : ''}`
    );
  },

  deleteDeviceUsage: (deviceId: string) =>
    guardianFetch<{ deletedCount: number; deviceId: string }>(
      `/devices/${encodeURIComponent(deviceId)}/usage`,
      { method: 'DELETE' }
    ),
};

