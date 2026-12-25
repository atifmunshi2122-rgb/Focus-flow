/**
 * FocusFlow AI (internal: son_gemini) — Multi-Provider Abstraction (Google Gemini + FreeAI)
 *
 * ZERO-FAKE POLICY:
 * - No hardcoded API key, no VITE_* secret key, no invented endpoint.
 * - Default status is NOT_CONFIGURED until the owner configures server-side
 *   GEMINI_API_KEY and/or FREEAI_API_KEY env vars.
 * - While deactivated OR not configured, zero network requests are ever made.
 * - No silent fallback between providers: the user explicitly chooses Gemini or FreeAI.
 */

import type {
  SonGeminiConnectionTestResult,
  SonGeminiModelInfo,
  SonGeminiProviderId,
  SonGeminiProviderPreference,
  SonGeminiProviderStatus,
} from '../types/sonGemini.ts';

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
  provider?: SonGeminiProviderId;
  model?: string;
  error?: string;
  status: SonGeminiProviderStatus;
}

export interface GeminiProviderConfig {
  mode: 'none' | 'firebase_ai_logic' | 'approved_proxy';
  provider?: SonGeminiProviderId;
  modelName?: string;
  endpointUrl?: string;
}

export interface GeminiProvider {
  readonly status: SonGeminiProviderStatus;
  readonly modelName: string | null;
  readonly providerId?: SonGeminiProviderId;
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

export const DEFAULT_FREEAI_MODEL_ID = 'auto/coding:free';

export const DEFAULT_PROVIDER_PREFERENCE: SonGeminiProviderPreference = {
  provider: 'gemini',
  freeaiModel: DEFAULT_FREEAI_MODEL_ID,
};

function providerPrefKey(uid: string): string {
  return `focusflow:son_gemini:provider_pref:v1:${uid}`;
}

export function loadProviderPreference(uid: string | null): SonGeminiProviderPreference {
  if (!uid || typeof localStorage === 'undefined') {
    return { ...DEFAULT_PROVIDER_PREFERENCE };
  }
  try {
    const raw = localStorage.getItem(providerPrefKey(uid));
    if (!raw) return { ...DEFAULT_PROVIDER_PREFERENCE };
    const parsed = JSON.parse(raw) as Partial<SonGeminiProviderPreference>;
    const provider: SonGeminiProviderId =
      parsed.provider === 'freeai' ? 'freeai' : 'gemini';
    const freeaiModel =
      typeof parsed.freeaiModel === 'string' && parsed.freeaiModel.trim()
        ? parsed.freeaiModel.trim()
        : DEFAULT_FREEAI_MODEL_ID;
    const geminiModel =
      typeof parsed.geminiModel === 'string' && parsed.geminiModel.trim()
        ? parsed.geminiModel.trim()
        : undefined;
    return { provider, freeaiModel, geminiModel };
  } catch {
    return { ...DEFAULT_PROVIDER_PREFERENCE };
  }
}

export function saveProviderPreference(
  uid: string | null,
  pref: SonGeminiProviderPreference
): void {
  if (!uid || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(providerPrefKey(uid), JSON.stringify(pref));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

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
          error: 'FocusFlow AI is deactivated. Activate it in Settings before sending requests.',
        };
      }
      return {
        ok: false,
        status: 'NOT_CONFIGURED',
        error:
          'AI provider is not configured yet. Configure Google Gemini or FreeAI environment variables on the server.',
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

  const provider: SonGeminiProviderId | undefined =
    obj.provider === 'gemini' || obj.provider === 'freeai' ? obj.provider : undefined;
  const model = typeof obj.model === 'string' ? obj.model : undefined;
  const usage =
    obj.usage && typeof obj.usage === 'object' && !Array.isArray(obj.usage)
      ? (obj.usage as GeminiUsageMetadata)
      : undefined;

  return {
    ok: true,
    status: 'AVAILABLE',
    text,
    toolCalls,
    usage,
    provider,
    model,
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

export function getProviderDisplayName(provider: SonGeminiProviderId): string {
  return provider === 'freeai' ? 'FreeAI' : 'Google Gemini';
}

export interface ProxyProviderStatusResponse {
  configured: boolean;
  status: SonGeminiProviderStatus;
  keySlotsConfigured: number;
  model: string;
  defaultProvider: SonGeminiProviderId;
  gemini: {
    configured: boolean;
    keySlotsConfigured: number;
    model: string;
  };
  freeai: {
    configured: boolean;
    model: string;
    baseUrl?: string;
  };
}

export const EMPTY_PROXY_STATUS: ProxyProviderStatusResponse = {
  configured: false,
  status: 'NOT_CONFIGURED',
  keySlotsConfigured: 0,
  model: '',
  defaultProvider: 'gemini',
  gemini: { configured: false, keySlotsConfigured: 0, model: '' },
  freeai: { configured: false, model: DEFAULT_FREEAI_MODEL_ID },
};

async function buildAuthHeaders(
  getIdToken?: () => Promise<string | null>,
  json = false
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (json) headers['Content-Type'] = 'application/json';
  if (getIdToken) {
    const token = await getIdToken().catch(() => null);
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

/**
 * Checks whether server-side GEMINI_API_KEY and/or FREEAI_API_KEY env vars are configured.
 * Never returns any key values.
 */
export async function fetchProxyProviderStatus(
  getIdToken?: () => Promise<string | null>
): Promise<ProxyProviderStatusResponse> {
  try {
    const headers = await buildAuthHeaders(getIdToken, false);
    const res = await fetch('/api/son-gemini/status', {
      method: 'GET',
      headers,
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ...EMPTY_PROXY_STATUS };
    }
    const data = (await res.json()) as Partial<ProxyProviderStatusResponse>;
    const geminiInfo = data.gemini ?? {
      configured: data.configured === true && (data.keySlotsConfigured ?? 0) > 0,
      keySlotsConfigured: typeof data.keySlotsConfigured === 'number' ? data.keySlotsConfigured : 0,
      model: typeof data.model === 'string' ? data.model : '',
    };
    const freeaiInfo = data.freeai ?? {
      configured: false,
      model: DEFAULT_FREEAI_MODEL_ID,
    };
    return {
      configured: data.configured === true || geminiInfo.configured || freeaiInfo.configured,
      status:
        data.configured || geminiInfo.configured || freeaiInfo.configured
          ? 'CONFIGURED'
          : 'NOT_CONFIGURED',
      keySlotsConfigured: typeof data.keySlotsConfigured === 'number' ? data.keySlotsConfigured : 0,
      model: typeof data.model === 'string' ? data.model : '',
      defaultProvider: data.defaultProvider === 'freeai' ? 'freeai' : 'gemini',
      gemini: geminiInfo,
      freeai: freeaiInfo,
    };
  } catch {
    return { ...EMPTY_PROXY_STATUS };
  }
}

export interface ProviderModelsResponse {
  ok: boolean;
  provider: SonGeminiProviderId;
  configured: boolean;
  defaultModel: string;
  models: SonGeminiModelInfo[];
  error?: string;
}

/**
 * Manual-trigger model listing via /api/son-gemini/models.
 * Never called automatically on app load.
 */
export async function fetchProviderModels(
  provider: SonGeminiProviderId,
  getIdToken?: () => Promise<string | null>
): Promise<ProviderModelsResponse> {
  try {
    const headers = await buildAuthHeaders(getIdToken, false);
    const res = await fetch(`/api/son-gemini/models?provider=${encodeURIComponent(provider)}`, {
      method: 'GET',
      headers,
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => null)) as Partial<ProviderModelsResponse> | null;
    if (!res.ok || !data) {
      return {
        ok: false,
        provider,
        configured: false,
        defaultModel: provider === 'freeai' ? DEFAULT_FREEAI_MODEL_ID : '',
        models: [],
        error: data?.error || `Model list request failed (HTTP ${res.status}).`,
      };
    }
    return {
      ok: data.ok === true,
      provider,
      configured: data.configured === true,
      defaultModel: typeof data.defaultModel === 'string' ? data.defaultModel : '',
      models: Array.isArray(data.models) ? data.models : [],
      error: typeof data.error === 'string' ? data.error : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      provider,
      configured: false,
      defaultModel: provider === 'freeai' ? DEFAULT_FREEAI_MODEL_ID : '',
      models: [],
      error: err instanceof Error ? err.message : 'Network error loading models.',
    };
  }
}

/**
 * Manual-trigger connection test via /api/son-gemini/test-connection.
 */
export async function testProviderConnection(params: {
  provider: SonGeminiProviderId;
  model?: string;
  getIdToken?: () => Promise<string | null>;
}): Promise<SonGeminiConnectionTestResult> {
  try {
    const headers = await buildAuthHeaders(params.getIdToken, true);
    const res = await fetch('/api/son-gemini/test-connection', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        provider: params.provider,
        model: params.model,
      }),
    });
    const data = (await res.json().catch(() => null)) as Partial<SonGeminiConnectionTestResult> | null;
    if (!data) {
      return {
        ok: false,
        provider: params.provider,
        configured: false,
        configuredModel: params.model || '',
        error: `Connection test failed (HTTP ${res.status}).`,
      };
    }
    return {
      ok: data.ok === true && res.ok,
      provider: params.provider,
      configured: data.configured === true,
      configuredModel: typeof data.configuredModel === 'string' ? data.configuredModel : params.model || '',
      returnedModel: typeof data.returnedModel === 'string' ? data.returnedModel : undefined,
      modelsCount: typeof data.modelsCount === 'number' ? data.modelsCount : undefined,
      latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
      error: typeof data.error === 'string' ? data.error : !res.ok ? `HTTP ${res.status}` : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      provider: params.provider,
      configured: false,
      configuredModel: params.model || '',
      error: err instanceof Error ? err.message : 'Network error testing provider connection.',
    };
  }
}

export interface CreateProxyProviderOptions {
  getIdToken?: () => Promise<string | null>;
  provider?: SonGeminiProviderId;
  model?: string;
  stream?: boolean;
}

/**
 * Server-side proxy AI provider (supports both Google Gemini and FreeAI).
 * Sends requests ONLY to /api/son-gemini/chat with the user's Firebase ID token.
 * Zero API keys ever touch the browser bundle.
 */
export function createProxyGeminiProvider(
  optionsOrTokenFn?: (() => Promise<string | null>) | CreateProxyProviderOptions
): GeminiProvider {
  const options: CreateProxyProviderOptions =
    typeof optionsOrTokenFn === 'function'
      ? { getIdToken: optionsOrTokenFn }
      : optionsOrTokenFn ?? {};

  let activeStatus: SonGeminiProviderStatus = 'CONFIGURED';
  const selectedProvider = options.provider;
  const selectedModel = options.model;

  return {
    get status() {
      return activeStatus;
    },
    providerId: selectedProvider,
    modelName: selectedModel || 'server-managed',
    getStatus() {
      return activeStatus;
    },
    async sendMessage({ messages, tools, systemInstruction, signal, isActivated }) {
      if (!isActivated) {
        activeStatus = 'DISABLED';
        return {
          ok: false,
          status: 'DISABLED',
          error: 'FocusFlow AI is deactivated. Activate it in Settings before sending requests.',
        };
      }

      const headers = await buildAuthHeaders(options.getIdToken, true);

      try {
        const res = await fetch('/api/son-gemini/chat', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            messages,
            tools,
            systemInstruction,
            provider: selectedProvider,
            model: selectedModel,
            stream: options.stream,
          }),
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
            provider: selectedProvider,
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
          provider: selectedProvider,
          error: err instanceof Error ? err.message : 'Network error contacting proxy.',
        };
      }
    },
  };
}
