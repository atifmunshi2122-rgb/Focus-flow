/**
 * Son Gemini AI — Gemini Provider Abstraction
 *
 * ZERO-FAKE POLICY:
 * - No hardcoded API key, no VITE_* secret key, no invented endpoint.
 * - Default status is NOT_CONFIGURED until the owner configures an approved
 *   integration (e.g., Firebase AI Logic or an authorized backend proxy).
 * - While deactivated OR not configured, zero network requests are ever made.
 */

import type { SonGeminiProviderStatus } from '../types/sonGemini.ts';

export interface GeminiToolDeclaration {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, { type: string; description: string; enum?: string[] }>;
    required?: string[];
  };
}

export interface GeminiToolCallRequest {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface GeminiProviderMessage {
  role: 'user' | 'model' | 'tool';
  text?: string;
  toolCalls?: GeminiToolCallRequest[];
  toolResults?: Array<{
    toolCallId: string;
    name: string;
    result: unknown;
  }>;
}

export interface GeminiUsageMetadata {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface GeminiProviderResponse {
  ok: boolean;
  text?: string;
  toolCalls?: GeminiToolCallRequest[];
  usage?: GeminiUsageMetadata;
  error?: string;
  status: SonGeminiProviderStatus;
}

export interface GeminiProviderConfig {
  mode: 'none' | 'firebase_ai_logic' | 'approved_proxy';
  modelName?: string;
  endpointUrl?: string;
}

export interface GeminiProvider {
  readonly status: SonGeminiProviderStatus;
  readonly modelName: string | null;
  getStatus(): SonGeminiProviderStatus;
  sendMessage(params: {
    messages: GeminiProviderMessage[];
    tools: GeminiToolDeclaration[];
    systemInstruction: string;
    signal: AbortSignal;
    isActivated: boolean;
  }): Promise<GeminiProviderResponse>;
  abortActive?(): void;
}

export const DEFAULT_GEMINI_PROVIDER_CONFIG: GeminiProviderConfig = {
  mode: 'none',
};

/**
 * Unconfigured provider returned by default.
 * Never makes network calls and never fabricates AI responses.
 */
export function createUnconfiguredGeminiProvider(): GeminiProvider {
  return {
    status: 'NOT_CONFIGURED',
    modelName: null,
    getStatus() {
      return 'NOT_CONFIGURED';
    },
    async sendMessage({ isActivated }) {
      if (!isActivated) {
        return {
          ok: false,
          status: 'DISABLED',
          error: 'Son Gemini AI is deactivated. Activate it in Settings before sending requests.',
        };
      }
      return {
        ok: false,
        status: 'NOT_CONFIGURED',
        error:
          'Gemini API provider is not configured yet. Waiting for the owner to configure Firebase AI Logic or an approved backend proxy.',
      };
    },
  };
}

/**
 * Validates a model response shape defensively before the agent acts on it.
 */
export function validateGeminiResponse(raw: unknown): GeminiProviderResponse {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      status: 'ERROR',
      error: 'Malformed provider response: expected an object.',
    };
  }
  const obj = raw as Record<string, unknown>;
  const text = typeof obj.text === 'string' ? obj.text : undefined;
  let toolCalls: GeminiToolCallRequest[] | undefined;

  if (Array.isArray(obj.toolCalls)) {
    toolCalls = [];
    for (const tc of obj.toolCalls) {
      if (!tc || typeof tc !== 'object') continue;
      const item = tc as Record<string, unknown>;
      if (typeof item.name !== 'string' || !item.name.trim()) continue;
      if (item.args !== undefined && (typeof item.args !== 'object' || item.args === null || Array.isArray(item.args))) {
        return {
          ok: false,
          status: 'ERROR',
          error: `Malformed tool call arguments for tool "${item.name}".`,
        };
      }
      toolCalls.push({
        id: typeof item.id === 'string' && item.id.trim() ? item.id : `tc_${toolCalls.length + 1}`,
        name: item.name.trim(),
        args: (item.args as Record<string, unknown>) ?? {},
      });
    }
  }

  return {
    ok: true,
    status: 'AVAILABLE',
    text,
    toolCalls,
  };
}

export function getProviderStatusLabel(status: SonGeminiProviderStatus): string {
  switch (status) {
    case 'NOT_CONFIGURED':
      return 'Not Configured';
    case 'CONFIGURED':
      return 'Configured';
    case 'AVAILABLE':
      return 'Available';
    case 'ERROR':
      return 'Error';
    case 'DISABLED':
      return 'Disabled';
  }
}

export interface ProxyProviderStatusResponse {
  configured: boolean;
  status: SonGeminiProviderStatus;
  keySlotsConfigured: number;
  model: string;
}

/**
 * Checks whether server-side GEMINI_API_KEY env vars are configured on the proxy.
 * Never returns any key values.
 */
export async function fetchProxyProviderStatus(
  getIdToken?: () => Promise<string | null>
): Promise<ProxyProviderStatusResponse> {
  try {
    const headers: Record<string, string> = {};
    if (getIdToken) {
      const token = await getIdToken().catch(() => null);
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch('/api/son-gemini/status', {
      method: 'GET',
      headers,
      cache: 'no-store',
    });
    if (!res.ok) {
      return { configured: false, status: 'NOT_CONFIGURED', keySlotsConfigured: 0, model: '' };
    }
    const data = (await res.json()) as Partial<ProxyProviderStatusResponse>;
    return {
      configured: data.configured === true,
      status: data.configured ? 'CONFIGURED' : 'NOT_CONFIGURED',
      keySlotsConfigured: typeof data.keySlotsConfigured === 'number' ? data.keySlotsConfigured : 0,
      model: typeof data.model === 'string' ? data.model : '',
    };
  } catch {
    return { configured: false, status: 'NOT_CONFIGURED', keySlotsConfigured: 0, model: '' };
  }
}

/**
 * Server-side proxy Gemini provider.
 * Sends requests ONLY to /api/son-gemini/chat with the user's Firebase ID token.
 * Zero API keys ever touch the browser bundle.
 */
export function createProxyGeminiProvider(
  getIdToken?: () => Promise<string | null>
): GeminiProvider {
  let activeStatus: SonGeminiProviderStatus = 'CONFIGURED';
  return {
    get status() {
      return activeStatus;
    },
    modelName: 'server-managed',
    getStatus() {
      return activeStatus;
    },
    async sendMessage({ messages, tools, systemInstruction, signal, isActivated }) {
      if (!isActivated) {
        activeStatus = 'DISABLED';
        return {
          ok: false,
          status: 'DISABLED',
          error: 'Son Gemini AI is deactivated. Activate it in Settings before sending requests.',
        };
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (getIdToken) {
        const token = await getIdToken().catch(() => null);
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
      }

      try {
        const res = await fetch('/api/son-gemini/chat', {
          method: 'POST',
          headers,
          body: JSON.stringify({ messages, tools, systemInstruction }),
          signal,
        });
        const raw = await res.json().catch(() => null);
        if (!res.ok) {
          const obj = (raw && typeof raw === 'object' ? raw : {}) as {
            status?: SonGeminiProviderStatus;
            error?: string;
          };
          activeStatus = obj.status === 'NOT_CONFIGURED' ? 'NOT_CONFIGURED' : 'ERROR';
          return {
            ok: false,
            status: activeStatus,
            error: obj.error || `Server proxy returned HTTP ${res.status}.`,
          };
        }
        const validated = validateGeminiResponse(raw);
        activeStatus = validated.status;
        return validated;
      } catch (err) {
        if (signal.aborted) {
          return { ok: false, status: activeStatus, error: 'Request cancelled.' };
        }
        activeStatus = 'ERROR';
        return {
          ok: false,
          status: 'ERROR',
          error: err instanceof Error ? err.message : 'Network error contacting proxy.',
        };
      }
    },
  };
}
