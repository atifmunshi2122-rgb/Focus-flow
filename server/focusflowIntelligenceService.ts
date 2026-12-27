/**
 * FocusFlow Intelligence — Server-Side Unified AI Gateway Service
 *
 * Security & Architecture Rules:
 * - Reads credentials strictly from server-side environment variables.
 * - NEVER logs, prints, or returns the raw API key to clients.
 * - Supports OpenAI Chat Completions (`/v1/chat/completions`),
 *   OpenAI Responses (`/v1/responses`), Anthropic-compatible Messages (`/v1/messages`),
 *   and Embeddings (`/v1/embeddings`).
 * - Explicitly separates local loopback (`127.0.0.1` / `localhost`) from production
 *   (Vercel serverless cannot reach a user's Mac localhost).
 * - Never returns fabricated fallback AI responses.
 */

export type IntelligenceProtocol = 'chat' | 'responses' | 'messages';

export interface IntelligenceGatewayConfig {
  baseUrl: string;
  apiKey: string;
  defaultModel: string;
  fastModel: string;
  embeddingModel: string;
  timeoutMs: number;
  isLoopback: boolean;
  isProduction: boolean;
}

export interface IntelligenceChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface IntelligenceStatus {
  configured: boolean;
  available: boolean;
  isLoopback: boolean;
  isProduction: boolean;
  reason?: string;
  defaultModel: string;
  fastModel: string;
  embeddingModel: string;
  supportedProtocols: readonly IntelligenceProtocol[];
  endpoints: {
    chat: string;
    responses: string;
    messages: string;
    embeddings: string;
  };
  modelsCount?: number;
}

export interface NormalizedIntelligenceResponse {
  text: string;
  model: string;
  protocol: IntelligenceProtocol;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export function isLoopbackUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

export function redactSecrets(input: string, apiKey?: string): string {
  let out = String(input || '');
  if (apiKey && apiKey.length >= 6) {
    out = out.split(apiKey).join('[REDACTED]');
  }
  out = out.replace(/freellmapi-[A-Za-z0-9_-]+/gi, '[REDACTED_KEY]');
  out = out.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
  return out;
}

export function readIntelligenceConfig(
  env: Record<string, string | undefined> = process.env
): IntelligenceGatewayConfig {
  const baseUrl = (env.FOCUSFLOW_AI_BASE_URL || 'http://127.0.0.1:31415/v1').trim().replace(/\/+$/, '');
  const apiKey = (env.FOCUSFLOW_AI_API_KEY || '').trim();
  const defaultModel = (env.FOCUSFLOW_AI_DEFAULT_MODEL || 'auto').trim() || 'auto';
  const fastModel = (env.FOCUSFLOW_AI_FAST_MODEL || 'auto:fast').trim() || 'auto:fast';
  const embeddingModel = (env.FOCUSFLOW_AI_EMBEDDING_MODEL || 'auto').trim() || 'auto';
  const rawTimeout = Number(env.FOCUSFLOW_AI_TIMEOUT_MS || 30_000);
  const timeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout >= 1000 && rawTimeout <= 120_000
      ? Math.floor(rawTimeout)
      : 30_000;
  const isLoopback = isLoopbackUrl(baseUrl);
  const isProduction = env.VERCEL === '1' || env.NODE_ENV === 'production';

  return {
    baseUrl,
    apiKey,
    defaultModel,
    fastModel,
    embeddingModel,
    timeoutMs,
    isLoopback,
    isProduction,
  };
}

export function canContactGateway(cfg: IntelligenceGatewayConfig): {
  ok: boolean;
  reason?: string;
} {
  if (!cfg.apiKey) {
    return { ok: false, reason: 'api_key_not_configured' };
  }
  if (cfg.isProduction && cfg.isLoopback) {
    return { ok: false, reason: 'local_gateway_not_reachable_in_production' };
  }
  return { ok: true };
}

export async function probeIntelligenceGateway(
  cfg: IntelligenceGatewayConfig = readIntelligenceConfig(),
  fetchImpl: typeof fetch = fetch
): Promise<IntelligenceStatus> {
  const base: IntelligenceStatus = {
    configured: Boolean(cfg.apiKey),
    available: false,
    isLoopback: cfg.isLoopback,
    isProduction: cfg.isProduction,
    defaultModel: cfg.defaultModel,
    fastModel: cfg.fastModel,
    embeddingModel: cfg.embeddingModel,
    supportedProtocols: ['chat', 'responses', 'messages'],
    endpoints: {
      chat: '/v1/chat/completions',
      responses: '/v1/responses',
      messages: '/v1/messages',
      embeddings: '/v1/embeddings',
    },
  };

  const gate = canContactGateway(cfg);
  if (!gate.ok) {
    return { ...base, reason: gate.reason };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(cfg.timeoutMs, 5000));
  try {
    const res = await fetchImpl(`${cfg.baseUrl}/models`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ...base,
        reason: res.status === 401 || res.status === 403 ? 'invalid_api_key' : `gateway_http_${res.status}`,
      };
    }
    const json = (await res.json()) as { data?: unknown[] };
    return {
      ...base,
      available: true,
      modelsCount: Array.isArray(json?.data) ? json.data.length : undefined,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ...base,
      reason: isAbort ? 'gateway_timeout' : 'gateway_unreachable',
    };
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeProtocolResponse(
  protocol: IntelligenceProtocol,
  payload: unknown,
  requestedModel: string
): NormalizedIntelligenceResponse {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Malformed gateway response: expected JSON object.');
  }
  const obj = payload as Record<string, unknown>;

  if (protocol === 'chat') {
    const choices = Array.isArray(obj.choices) ? obj.choices : [];
    const first = choices[0] as { message?: { content?: unknown } } | undefined;
    const text = typeof first?.message?.content === 'string' ? first.message.content : '';
    if (!text) {
      throw new Error('Malformed chat completion response: missing assistant message content.');
    }
    const usage = obj.usage as
      | { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
      | undefined;
    return {
      text,
      model: typeof obj.model === 'string' ? obj.model : requestedModel,
      protocol,
      usage: usage
        ? {
            promptTokens: usage.prompt_tokens,
            completionTokens: usage.completion_tokens,
            totalTokens: usage.total_tokens,
          }
        : undefined,
    };
  }

  if (protocol === 'responses') {
    let text = typeof obj.output_text === 'string' ? obj.output_text : '';
    if (!text && Array.isArray(obj.output)) {
      const chunks: string[] = [];
      for (const item of obj.output) {
        const content = (item as { content?: unknown[] })?.content;
        if (!Array.isArray(content)) continue;
        for (const c of content) {
          const ct = (c as { text?: unknown })?.text;
          if (typeof ct === 'string') chunks.push(ct);
        }
      }
      text = chunks.join('\n').trim();
    }
    if (!text) {
      throw new Error('Malformed responses payload: missing output text.');
    }
    return {
      text,
      model: typeof obj.model === 'string' ? obj.model : requestedModel,
      protocol,
    };
  }

  // Anthropic-compatible Messages API
  const contentBlocks = Array.isArray(obj.content) ? obj.content : [];
  const text = contentBlocks
    .filter((b) => (b as { type?: string })?.type === 'text' && typeof (b as { text?: unknown })?.text === 'string')
    .map((b) => (b as { text: string }).text)
    .join('\n')
    .trim();
  if (!text) {
    throw new Error('Malformed messages payload: missing text content block.');
  }
  const usage = obj.usage as { input_tokens?: number; output_tokens?: number } | undefined;
  return {
    text,
    model: typeof obj.model === 'string' ? obj.model : requestedModel,
    protocol,
    usage: usage
      ? {
          promptTokens: usage.input_tokens,
          completionTokens: usage.output_tokens,
          totalTokens: (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0),
        }
      : undefined,
  };
}

export async function invokeIntelligenceChat(params: {
  protocol: IntelligenceProtocol;
  model: string;
  messages: IntelligenceChatMessage[];
  temperature?: number;
  maxTokens?: number;
  config?: IntelligenceGatewayConfig;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<NormalizedIntelligenceResponse> {
  const cfg = params.config ?? readIntelligenceConfig();
  const gate = canContactGateway(cfg);
  if (!gate.ok) {
    throw new Error(gate.reason || 'gateway_unavailable');
  }

  const fetchImpl = params.fetchImpl ?? fetch;
  const model = (params.model || cfg.defaultModel).trim();
  const controller = new AbortController();
  if (params.signal?.aborted) {
    throw new Error('request_cancelled');
  }
  const onExternalAbort = () => controller.abort();
  params.signal?.addEventListener('abort', onExternalAbort);
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);

  try {
    let url = `${cfg.baseUrl}/chat/completions`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    };
    let body: Record<string, unknown>;

    if (params.protocol === 'chat') {
      url = `${cfg.baseUrl}/chat/completions`;
      body = {
        model,
        messages: params.messages,
        stream: false,
        ...(typeof params.temperature === 'number' ? { temperature: params.temperature } : {}),
        ...(typeof params.maxTokens === 'number' ? { max_tokens: params.maxTokens } : {}),
      };
    } else if (params.protocol === 'responses') {
      url = `${cfg.baseUrl}/responses`;
      const sys = params.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
      const nonSys = params.messages.filter((m) => m.role !== 'system');
      body = {
        model,
        ...(sys ? { instructions: sys } : {}),
        input: nonSys.map((m) => ({ role: m.role, content: m.content })),
        ...(typeof params.maxTokens === 'number' ? { max_output_tokens: params.maxTokens } : {}),
      };
    } else {
      url = `${cfg.baseUrl}/messages`;
      headers['anthropic-version'] = '2023-06-01';
      const sys = params.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
      const nonSys = params.messages.filter((m) => m.role !== 'system');
      body = {
        model,
        max_tokens: params.maxTokens ?? 1024,
        ...(sys ? { system: sys } : {}),
        messages: nonSys.map((m) => ({ role: m.role, content: m.content })),
      };
    }

    const res = await fetchImpl(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const clean = redactSecrets(errText.slice(0, 300), cfg.apiKey);
      throw new Error(
        res.status === 401 || res.status === 403
          ? 'invalid_api_key'
          : `gateway_http_${res.status}: ${clean || res.statusText}`
      );
    }

    const json = await res.json();
    return normalizeProtocolResponse(params.protocol, json, model);
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(params.signal?.aborted ? 'request_cancelled' : 'gateway_timeout');
    }
    const msg = err instanceof Error ? err.message : 'gateway_error';
    throw new Error(redactSecrets(msg, cfg.apiKey));
  } finally {
    clearTimeout(timer);
    params.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function invokeIntelligenceEmbeddings(params: {
  input: string | string[];
  model?: string;
  config?: IntelligenceGatewayConfig;
  fetchImpl?: typeof fetch;
}): Promise<{ model: string; embeddings: number[][] }> {
  const cfg = params.config ?? readIntelligenceConfig();
  const gate = canContactGateway(cfg);
  if (!gate.ok) {
    throw new Error(gate.reason || 'gateway_unavailable');
  }
  const fetchImpl = params.fetchImpl ?? fetch;
  const model = (params.model || cfg.embeddingModel).trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);

  try {
    const res = await fetchImpl(`${cfg.baseUrl}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({ model, input: params.input }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(res.status === 401 || res.status === 403 ? 'invalid_api_key' : `gateway_http_${res.status}`);
    }
    const json = (await res.json()) as {
      model?: string;
      data?: Array<{ embedding?: number[] }>;
    };
    const embeddings = (json.data || [])
      .map((d) => (Array.isArray(d.embedding) ? d.embedding : []))
      .filter((arr) => arr.length > 0);
    if (embeddings.length === 0) {
      throw new Error('Malformed embeddings response: no vectors returned.');
    }
    return {
      model: typeof json.model === 'string' ? json.model : model,
      embeddings,
    };
  } finally {
    clearTimeout(timer);
  }
}
