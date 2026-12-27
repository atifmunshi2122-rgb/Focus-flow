/**
 * FocusFlow — Browser Client for Local AI Companion Mode
 *
 * Security Rules:
 * - ZERO automatic localhost probes at startup (strictly user-initiated!).
 * - Keeps the short-lived session token in memory ONLY (never localStorage/Firestore/Vercel).
 * - Uses Chrome Local Network Access `targetAddressSpace: 'loopback'` when supported.
 * - Distinct honest statuses: COMPANION NOT CONNECTED | LOCAL AI OFFLINE | LOCAL AI ONLINE.
 */

import type { IntelligenceProtocol } from './intelligenceTypes.ts';
import { AI_FEATURES_ENABLED } from '../../config/aiFeatureFlag.ts';

export const LOCAL_AI_BRIDGE_URL = 'http://127.0.0.1:31416';

export type LocalAiConnectionStatus =
  | 'disconnected'
  | 'companion_not_connected'
  | 'local_ai_offline'
  | 'connected';

export interface LocalAiStatusSnapshot {
  status: LocalAiConnectionStatus;
  label: string;
  modelsCount?: number;
  error?: string;
}

// Pure in-memory session token (never persisted to localStorage/Firestore/Vercel).
let activeSessionToken: string | null = null;
let activeSessionExpiresAt = 0;

function withLoopbackOption(init: RequestInit = {}): RequestInit {
  // Chrome Local Network Access supports targetAddressSpace: 'loopback'.
  return { ...init, targetAddressSpace: 'loopback' } as RequestInit;
}

export function getLocalAiSessionState(): { connected: boolean; expiresAt: number } {
  if (!activeSessionToken || Date.now() > activeSessionExpiresAt) {
    activeSessionToken = null;
    activeSessionExpiresAt = 0;
    return { connected: false, expiresAt: 0 };
  }
  return { connected: true, expiresAt: activeSessionExpiresAt };
}

export async function testLocalAiConnection(): Promise<LocalAiStatusSnapshot> {
  if (!AI_FEATURES_ENABLED) {
    return {
      status: 'disconnected',
      label: 'AI TEMPORARILY LOCKED',
      error: 'ai_features_disabled',
    };
  }
  try {
    const res = await fetch(`${LOCAL_AI_BRIDGE_URL}/health`, withLoopbackOption({ method: 'GET' }));
    if (!res.ok) {
      return {
        status: 'companion_not_connected',
        label: 'COMPANION NOT CONNECTED',
        error: `http_${res.status}`,
      };
    }
    const json = (await res.json()) as { gatewayReachable?: boolean; modelsCount?: number };
    if (!json.gatewayReachable) {
      return {
        status: 'local_ai_offline',
        label: 'LOCAL AI OFFLINE',
      };
    }
    const paired = getLocalAiSessionState().connected;
    return {
      status: paired ? 'connected' : 'disconnected',
      label: paired ? 'LOCAL AI ONLINE' : 'COMPANION READY — ENTER CODE',
      modelsCount: json.modelsCount,
    };
  } catch {
    return {
      status: 'companion_not_connected',
      label: 'COMPANION NOT CONNECTED',
    };
  }
}

export async function connectLocalAi(pairingCode: string): Promise<LocalAiStatusSnapshot> {
  if (!AI_FEATURES_ENABLED) {
    return {
      status: 'disconnected',
      label: 'AI TEMPORARILY LOCKED',
      error: 'ai_features_disabled',
    };
  }
  const code = pairingCode.trim();
  if (!/^\d{6}$/.test(code)) {
    return {
      status: 'disconnected',
      label: 'INVALID CODE',
      error: 'Enter the 6-digit pairing code shown in your Mac companion terminal.',
    };
  }
  try {
    const res = await fetch(
      `${LOCAL_AI_BRIDGE_URL}/pair/exchange`,
      withLoopbackOption({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      })
    );
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      return {
        status: 'disconnected',
        label: 'PAIRING FAILED',
        error: err.error || `http_${res.status}`,
      };
    }
    const data = (await res.json()) as { sessionToken?: string; expiresAt?: number };
    if (!data.sessionToken) {
      return { status: 'disconnected', label: 'PAIRING FAILED', error: 'missing_session_token' };
    }
    activeSessionToken = data.sessionToken;
    activeSessionExpiresAt = data.expiresAt || Date.now() + 2 * 60 * 60 * 1000;
    return await testLocalAiConnection();
  } catch {
    return {
      status: 'companion_not_connected',
      label: 'COMPANION NOT CONNECTED',
    };
  }
}

export async function disconnectLocalAi(): Promise<LocalAiStatusSnapshot> {
  const token = activeSessionToken;
  activeSessionToken = null;
  activeSessionExpiresAt = 0;
  if (token) {
    try {
      await fetch(
        `${LOCAL_AI_BRIDGE_URL}/pair/revoke`,
        withLoopbackOption({
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        })
      );
    } catch {
      // Ignore if companion already stopped.
    }
  }
  return { status: 'disconnected', label: 'COMPANION NOT CONNECTED' };
}

export async function sendLocalAiRequest(params: {
  protocol: IntelligenceProtocol;
  model: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  stream?: boolean;
  signal?: AbortSignal;
}): Promise<Response> {
  if (!AI_FEATURES_ENABLED) {
    throw new Error('ai_features_disabled');
  }
  if (!activeSessionToken || Date.now() > activeSessionExpiresAt) {
    throw new Error('COMPANION NOT CONNECTED');
  }
  const route =
    params.protocol === 'responses'
      ? '/ai/responses'
      : params.protocol === 'messages'
        ? '/ai/messages'
        : '/ai/chat/completions';

  const body =
    params.protocol === 'responses'
      ? {
          model: params.model,
          input: params.messages.filter((m) => m.role !== 'system'),
          instructions: params.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n'),
        }
      : params.protocol === 'messages'
        ? {
            model: params.model,
            max_tokens: 1024,
            system: params.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n'),
            messages: params.messages.filter((m) => m.role !== 'system'),
          }
        : {
            model: params.model,
            messages: params.messages,
            stream: params.stream === true,
          };

  return fetch(
    `${LOCAL_AI_BRIDGE_URL}${route}`,
    withLoopbackOption({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeSessionToken}`,
      },
      body: JSON.stringify(body),
      signal: params.signal,
    })
  );
}
