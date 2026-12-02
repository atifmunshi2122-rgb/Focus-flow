import { auth } from './firebase.ts';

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

export interface GuardianEphemeralScreenshotDto {
  sessionId: string;
  familyId: string;
  deviceId: string;
  deviceNickname: string;
  mimeType: 'image/png' | 'image/jpeg';
  imageBase64: string;
  capturedAt: string;
  expiresAt: string;
}

export interface GuardianLiveSignalMessageDto {
  id: string;
  senderRole: 'requester' | 'device';
  kind: 'offer' | 'answer' | 'ice_candidate';
  payload: string;
  createdAt: string;
}

export interface GuardianLiveSessionDto {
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
  signals: GuardianLiveSignalMessageDto[];
}

export interface GuardianIceServerDto {
  urls: string | string[];
  username?: string;
  credential?: string;
}

async function liveFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in with your FocusFlow account to use Guardian Live View.');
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
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new Error(data?.error || `Guardian Live View request failed (${res.status})`);
  }
  return data as T;
}

export const guardianLiveApi = {
  requestSession: (payload: {
    familyId: string;
    deviceId: string;
    sessionType: GuardianLiveSessionType;
    cameraFacing?: 'front' | 'back';
  }) =>
    liveFetch<{ session: GuardianLiveSessionDto; iceServers: GuardianIceServerDto[] }>('/live-sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listSessions: (familyId?: string, deviceId?: string) => {
    const params = new URLSearchParams();
    if (familyId) params.set('familyId', familyId);
    if (deviceId) params.set('deviceId', deviceId);
    const qs = params.toString();
    return liveFetch<{ sessions: GuardianLiveSessionDto[] }>(`/live-sessions${qs ? `?${qs}` : ''}`);
  },

  getSession: (sessionId: string) =>
    liveFetch<{ session: GuardianLiveSessionDto; iceServers: GuardianIceServerDto[] }>(
      `/live-sessions/${encodeURIComponent(sessionId)}`
    ),

  sendSignal: (
    sessionId: string,
    payload: { kind: 'offer' | 'answer' | 'ice_candidate'; payload: string }
  ) =>
    liveFetch<{ session: GuardianLiveSessionDto }>(
      `/live-sessions/${encodeURIComponent(sessionId)}/signal`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  heartbeat: (sessionId: string, markLive = false) =>
    liveFetch<{ session: GuardianLiveSessionDto }>(
      `/live-sessions/${encodeURIComponent(sessionId)}/heartbeat`,
      { method: 'POST', body: JSON.stringify({ markLive }) }
    ),

  endSession: (sessionId: string, reason = 'guardian_ended') =>
    liveFetch<{ session: GuardianLiveSessionDto }>(
      `/live-sessions/${encodeURIComponent(sessionId)}/end`,
      { method: 'POST', body: JSON.stringify({ reason }) }
    ),

  clearHistory: (familyId: string) =>
    liveFetch<{ deletedCount: number }>(
      `/families/${encodeURIComponent(familyId)}/live-sessions`,
      { method: 'DELETE' }
    ),

  getScreenshot: (sessionId: string) =>
    liveFetch<{ screenshot: GuardianEphemeralScreenshotDto }>(
      `/live-sessions/${encodeURIComponent(sessionId)}/screenshot`
    ),

  clearScreenshot: (sessionId: string) =>
    liveFetch<{ cleared: boolean }>(
      `/live-sessions/${encodeURIComponent(sessionId)}/screenshot`,
      { method: 'DELETE' }
    ),
};
