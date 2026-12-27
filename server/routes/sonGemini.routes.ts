import { rateLimiter, rateLimitPresets } from '../security.js';
import {
  Router,
  asyncHandler,
  getAuth,
  DEFAULT_TIMEZONE,
  getTodayDateString,
} from './shared.js';
import type { Request, Response } from './shared.js';

export const sonGeminiRouter = Router();

// Server-side enforcement of the temporary AI lock (mirrors src/config/aiFeatureFlag.ts).
// Set `FOCUSFLOW_AI_SERVER_ENABLED=true` ONLY when intentionally re-enabling AI.
sonGeminiRouter.use((req: Request, res: Response, next) => {
  const reqPath = typeof req.path === 'string' ? req.path : String(req.url || '').split('?')[0];
  if (!reqPath.startsWith('/son-gemini')) {
    next();
    return;
  }
  const serverEnabled = String(process.env.FOCUSFLOW_AI_SERVER_ENABLED || '').toLowerCase() === 'true';
  if (!serverEnabled) {
    res.status(503).json({
      error: 'AI_TEMPORARILY_LOCKED',
      message: 'AI features are temporarily unavailable.',
    });
    return;
  }
  const auth = getAuth(req);
  if (!auth?.userId || auth.isGuest) {
    res.status(403).json({ error: 'Authenticated account required for AI endpoints.' });
    return;
  }
  next();
});

// ----------------------------------------------------
// FocusFlow AI (Son Gemini AI) — Server-Side Multi-Provider Proxy
// Supports TWO deliberate providers (never silently switching on error):
//   1. Google Gemini (preserved): GEMINI_API_KEY .. GEMINI_API_KEY_5, GEMINI_MODEL
//   2. FreeAI (OpenAI-compatible): FREEAI_API_KEY, FREEAI_MODEL (default: auto/coding:free),
//      FREEAI_BASE_URL (default: https://www.freeai.com/api/v1)
//   Optional: SON_AI_DEFAULT_PROVIDER ('gemini' | 'freeai', default: 'gemini')
// Never exposes API keys or authorization headers to the frontend or logs.
// ----------------------------------------------------
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_FREEAI_BASE_URL = 'https://www.freeai.com/api/v1';
const DEFAULT_FREEAI_MODEL = 'auto/coding:free';
const UPSTREAM_TIMEOUT_MS = 25_000;
const MAX_TRANSIENT_RETRIES = 2;

export type ServerSonAiProviderId = 'gemini' | 'freeai';

export function getDefaultServerProvider(): ServerSonAiProviderId {
  const raw = (process.env.SON_AI_DEFAULT_PROVIDER || 'gemini').trim().toLowerCase();
  return raw === 'freeai' ? 'freeai' : 'gemini';
}

export function getServerGeminiKeys(): string[] {
  return [
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEY_2,
    process.env.GEMINI_API_KEY_3,
    process.env.GEMINI_API_KEY_4,
    process.env.GEMINI_API_KEY_5,
  ]
    .map((k) => (typeof k === 'string' ? k.trim() : ''))
    .filter((k) => k.length > 0);
}

export function getServerGeminiModel(): string {
  return (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
}

export function getServerFreeAIConfig(): { apiKey: string; baseUrl: string; model: string } | null {
  const apiKey = (process.env.FREEAI_API_KEY || '').trim();
  if (!apiKey) return null;
  const rawBase = (process.env.FREEAI_BASE_URL || DEFAULT_FREEAI_BASE_URL).trim();
  const baseUrl = rawBase.replace(/\/+$/, '') || DEFAULT_FREEAI_BASE_URL;
  const model = (process.env.FREEAI_MODEL || DEFAULT_FREEAI_MODEL).trim() || DEFAULT_FREEAI_MODEL;
  return { apiKey, baseUrl, model };
}

/**
 * Sanitizes FocusFlow tool names (e.g. `personal_memory.create`) into OpenAI/Gemini
 * function identifiers while maintaining a deterministic bijective restoration map
 * so underscored tool names are NEVER corrupted by naive `.replace(/_/g, '.')`.
 */
export function buildToolSanitizationMaps(
  tools: ReadonlyArray<{ name: string }>
): {
  toSanitized: Map<string, string>;
  toOriginal: Map<string, string>;
} {
  const toSanitized = new Map<string, string>();
  const toOriginal = new Map<string, string>();
  for (const t of tools) {
    if (!t || typeof t.name !== 'string' || !t.name.trim()) continue;
    const orig = t.name.trim();
    let sanitized = orig.replace(/[^a-zA-Z0-9_-]/g, '__');
    if (toOriginal.has(sanitized) && toOriginal.get(sanitized) !== orig) {
      let idx = 2;
      while (toOriginal.has(`${sanitized}_${idx}`)) idx += 1;
      sanitized = `${sanitized}_${idx}`;
    }
    toSanitized.set(orig, sanitized);
    toOriginal.set(sanitized, orig);
  }
  return { toSanitized, toOriginal };
}

export function restoreOriginalToolName(
  sanitizedName: string,
  toOriginal: Map<string, string>
): string {
  const exact = toOriginal.get(sanitizedName);
  if (exact) return exact;
  return sanitizedName.replace(/__/g, '.');
}

export interface ParsedSseToolCall {
  id: string;
  name: string;
  argumentsRaw: string;
}

export interface ParsedSseStreamResult {
  completed: boolean;
  text: string;
  toolCalls: Array<{ id: string; name: string; args: Record<string, unknown>; malformed?: boolean }>;
  model?: string;
  usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
  error?: string;
}

/**
 * Parses an OpenAI-compatible Server-Sent Events (SSE) payload into assembled
 * text, indexed tool calls, usage, and completion status.
 * Guarantees:
 * - Ignores comments/heartbeats (`: ...`).
 * - Never marks `completed = true` unless `[DONE]` or a terminal `finish_reason` is received.
 * - Never returns incomplete/truncated tool calls when stream was interrupted.
 */
export function parseOpenAISsePayload(
  rawSse: string,
  toOriginalToolName: Map<string, string>
): ParsedSseStreamResult {
  const lines = rawSse.split(/\r?\n/);
  const textParts: string[] = [];
  const toolMap = new Map<number, ParsedSseToolCall>();
  let completed = false;
  let sawFinishReason = false;
  let model: string | undefined;
  let usage: ParsedSseStreamResult['usage'];
  let streamError: string | undefined;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith(':')) continue;
    if (!line.startsWith('data:')) continue;
    const dataStr = line.slice(5).trim();
    if (!dataStr) continue;
    if (dataStr === '[DONE]') {
      completed = true;
      break;
    }

    let chunk: Record<string, unknown>;
    try {
      chunk = JSON.parse(dataStr) as Record<string, unknown>;
    } catch {
      continue;
    }

    if (chunk.error && typeof chunk.error === 'object') {
      const errObj = chunk.error as { message?: string };
      streamError = errObj.message || 'Upstream stream error event.';
      break;
    }

    if (typeof chunk.model === 'string' && chunk.model.trim()) {
      model = chunk.model.trim();
    }

    if (chunk.usage && typeof chunk.usage === 'object') {
      const u = chunk.usage as {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
      usage = {
        promptTokens: u.prompt_tokens,
        completionTokens: u.completion_tokens,
        totalTokens: u.total_tokens,
      };
    }

    const choices = Array.isArray(chunk.choices) ? chunk.choices : [];
    const first = choices[0] as
      | {
          finish_reason?: string | null;
          delta?: {
            content?: string | null;
            tool_calls?: Array<{
              index?: number;
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
          };
        }
      | undefined;

    if (first?.finish_reason) {
      sawFinishReason = true;
    }

    const delta = first?.delta;
    if (!delta) continue;

    if (typeof delta.content === 'string') {
      textParts.push(delta.content);
    }

    if (Array.isArray(delta.tool_calls)) {
      for (const tc of delta.tool_calls) {
        const idx = typeof tc.index === 'number' ? tc.index : 0;
        const existing = toolMap.get(idx) || {
          id: tc.id || `tc_${Date.now()}_${idx}`,
          name: '',
          argumentsRaw: '',
        };
        if (typeof tc.id === 'string' && tc.id.trim()) {
          existing.id = tc.id.trim();
        }
        if (typeof tc.function?.name === 'string') {
          existing.name += tc.function.name;
        }
        if (typeof tc.function?.arguments === 'string') {
          existing.argumentsRaw += tc.function.arguments;
        }
        toolMap.set(idx, existing);
      }
    }
  }

  const isComplete = completed || sawFinishReason;
  if (streamError) {
    return {
      completed: false,
      text: textParts.join('').trim(),
      toolCalls: [],
      model,
      usage,
      error: streamError,
    };
  }

  if (!isComplete) {
    return {
      completed: false,
      text: textParts.join('').trim(),
      toolCalls: [], // Never execute incomplete tool calls from an interrupted stream
      model,
      usage,
      error: 'Stream interrupted before completion ([DONE] not received).',
    };
  }

  const assembledToolCalls: ParsedSseStreamResult['toolCalls'] = [];
  for (const [, tc] of Array.from(toolMap.entries()).sort((a, b) => a[0] - b[0])) {
    if (!tc.name.trim()) continue;
    let args: Record<string, unknown> = {};
    let malformed = false;
    if (tc.argumentsRaw.trim()) {
      try {
        const parsed = JSON.parse(tc.argumentsRaw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          args = parsed as Record<string, unknown>;
        } else {
          malformed = true;
        }
      } catch {
        malformed = true;
      }
    }
    assembledToolCalls.push({
      id: tc.id,
      name: restoreOriginalToolName(tc.name.trim(), toOriginalToolName),
      args,
      ...(malformed ? { malformed: true } : {}),
    });
  }

  return {
    completed: true,
    text: textParts.join('').trim(),
    toolCalls: assembledToolCalls,
    model,
    usage,
  };
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(3000, Math.round(seconds * 1000));
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.min(3000, Math.max(0, dateMs - Date.now()));
  }
  return null;
}

const TRANSIENT_STATUS_CODES = new Set([429, 502, 503, 504]);

export async function fetchWithBoundedRetry(
  url: string,
  init: RequestInit,
  options?: {
    fetchImpl?: typeof fetch;
    maxRetries?: number;
    timeoutMs?: number;
  }
): Promise<globalThis.Response> {
  const fetchFn = options?.fetchImpl ?? fetch;
  const maxRetries = Math.max(0, options?.maxRetries ?? MAX_TRANSIENT_RETRIES);
  const timeoutMs = options?.timeoutMs ?? UPSTREAM_TIMEOUT_MS;
  let lastErr: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const parentSignal = init.signal;
    const onParentAbort = () => controller.abort();
    if (parentSignal) {
      if (parentSignal.aborted) {
        clearTimeout(timer);
        throw new Error('Request cancelled.');
      }
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }

    try {
      const response = await fetchFn(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParentAbort);

      if (!TRANSIENT_STATUS_CODES.has(response.status) || attempt === maxRetries) {
        return response;
      }

      const retryAfter = parseRetryAfterMs(response.headers.get('retry-after'));
      const delayMs = retryAfter ?? Math.min(2000, 350 * Math.pow(2, attempt));
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    } catch (err) {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParentAbort);
      lastErr = err;
      if (parentSignal?.aborted || attempt === maxRetries) {
        throw err;
      }
      const delayMs = Math.min(2000, 350 * Math.pow(2, attempt));
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Upstream request failed.');
}

function mapHttpErrorToMessage(providerLabel: string, status: number, upstreamMsg?: string): string {
  const detail = upstreamMsg ? ` (${upstreamMsg})` : '';
  switch (status) {
    case 400:
      return `${providerLabel} rejected the request as invalid (400)${detail}.`;
    case 401:
      return `${providerLabel} authentication failed — check the server API key (401).`;
    case 403:
      return `${providerLabel} denied access to this model or endpoint (403)${detail}.`;
    case 404:
      return `${providerLabel} endpoint or model was not found (404)${detail}.`;
    case 413:
      return `Request payload is too large for ${providerLabel} (413).`;
    case 429:
      return `${providerLabel} rate limit reached (429). Please retry shortly.`;
    case 502:
    case 503:
      return `${providerLabel} model is temporarily unavailable (${status}).`;
    case 504:
      return `${providerLabel} timed out before responding (504).`;
    default:
      return upstreamMsg || `${providerLabel} returned HTTP ${status}.`;
  }
}

const GEMINI_DAILY_REQUEST_LIMIT = Math.max(
  1,
  Number(process.env.GEMINI_DAILY_REQUEST_LIMIT || 120)
);
const GEMINI_DAILY_TOKEN_LIMIT = Math.max(
  1000,
  Number(process.env.GEMINI_DAILY_TOKEN_LIMIT || 250_000)
);
const GEMINI_MAX_CONCURRENT_PER_USER = Math.max(
  1,
  Number(process.env.GEMINI_MAX_CONCURRENT_PER_USER || 2)
);

interface GeminiDailyUsageRecord {
  dateKey: string;
  requests: number;
  tokens: number;
}

const geminiDailyUsage = new Map<string, GeminiDailyUsageRecord>();
const geminiActiveRequests = new Map<string, number>();

function getUsageDateKey(): string {
  return getTodayDateString(DEFAULT_TIMEZONE);
}

export function checkAndReserveGeminiBudget(userId: string): {
  allowed: boolean;
  statusCode?: number;
  error?: string;
} {
  const active = geminiActiveRequests.get(userId) ?? 0;
  if (active >= GEMINI_MAX_CONCURRENT_PER_USER) {
    return {
      allowed: false,
      statusCode: 429,
      error: `Too many concurrent AI requests (max ${GEMINI_MAX_CONCURRENT_PER_USER}). Wait for the current response to finish.`,
    };
  }

  const today = getUsageDateKey();
  const existing = geminiDailyUsage.get(userId);
  const record: GeminiDailyUsageRecord =
    existing && existing.dateKey === today
      ? existing
      : { dateKey: today, requests: 0, tokens: 0 };

  if (record.requests >= GEMINI_DAILY_REQUEST_LIMIT) {
    return {
      allowed: false,
      statusCode: 429,
      error: `Daily AI request limit (${GEMINI_DAILY_REQUEST_LIMIT}) reached for your account. Resets tomorrow.`,
    };
  }
  if (record.tokens >= GEMINI_DAILY_TOKEN_LIMIT) {
    return {
      allowed: false,
      statusCode: 429,
      error: `Daily AI token budget (${GEMINI_DAILY_TOKEN_LIMIT.toLocaleString()}) reached for your account. Resets tomorrow.`,
    };
  }

  if (geminiDailyUsage.size >= 5000) {
    for (const [uid, rec] of geminiDailyUsage.entries()) {
      if (rec.dateKey !== today) geminiDailyUsage.delete(uid);
    }
  }

  record.requests += 1;
  geminiDailyUsage.set(userId, record);
  geminiActiveRequests.set(userId, active + 1);
  return { allowed: true };
}

export function releaseGeminiConcurrency(userId: string, tokensUsed = 0): void {
  const active = geminiActiveRequests.get(userId) ?? 0;
  if (active <= 1) {
    geminiActiveRequests.delete(userId);
  } else {
    geminiActiveRequests.set(userId, active - 1);
  }

  if (tokensUsed > 0 && Number.isFinite(tokensUsed)) {
    const safeTokens = Math.min(Math.floor(tokensUsed), 2_000_000);
    const today = getUsageDateKey();
    const existing = geminiDailyUsage.get(userId);
    if (existing && existing.dateKey === today) {
      existing.tokens += safeTokens;
    }
  }
}

function sanitizeToolParameters(params: unknown): Record<string, unknown> {
  if (!params || typeof params !== 'object') {
    return { type: 'object', properties: {} };
  }
  const p = params as {
    properties?: Record<string, { type?: string; description?: string; enum?: string[] }>;
    required?: string[];
  };
  const cleanProps: Record<string, Record<string, unknown>> = {};
  if (p.properties && typeof p.properties === 'object') {
    for (const [key, val] of Object.entries(p.properties)) {
      if (!val || typeof val !== 'object') continue;
      const propObj: Record<string, unknown> = {
        type: typeof val.type === 'string' ? val.type : 'string',
        description: typeof val.description === 'string' ? val.description : '',
      };
      if (Array.isArray(val.enum) && val.enum.length > 0) {
        propObj.enum = val.enum;
      }
      cleanProps[key] = propObj;
    }
  }
  const out: Record<string, unknown> = { type: 'object', properties: cleanProps };
  if (Array.isArray(p.required) && p.required.length > 0) {
    out.required = p.required;
  }
  return out;
}

// ----------------------------------------------------
// GET /son-gemini/status — Safe server-side provider readiness
// ----------------------------------------------------
sonGeminiRouter.get('/son-gemini/status', asyncHandler(async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const keys = getServerGeminiKeys();
  const freeai = getServerFreeAIConfig();
  const geminiModel = getServerGeminiModel();
  const defaultProvider = getDefaultServerProvider();

  const providersConfigured: ServerSonAiProviderId[] = [];
  if (keys.length > 0) providersConfigured.push('gemini');
  if (freeai) providersConfigured.push('freeai');

  const configured = providersConfigured.length > 0;
  const totalSlots = keys.length + (freeai ? 1 : 0);
  const activeModel =
    defaultProvider === 'freeai' && freeai
      ? freeai.model
      : keys.length > 0
        ? geminiModel
        : freeai
          ? freeai.model
          : geminiModel;

  res.json({
    configured,
    status: configured ? 'CONFIGURED' : 'NOT_CONFIGURED',
    defaultProvider,
    keySlotsConfigured: totalSlots,
    geminiKeySlotsConfigured: keys.length,
    freeaiConfigured: Boolean(freeai),
    freeaiModel: freeai ? freeai.model : DEFAULT_FREEAI_MODEL,
    providersConfigured,
    model: activeModel,
    gemini: {
      configured: keys.length > 0,
      keySlots: keys.length,
      model: geminiModel,
    },
    freeai: {
      configured: Boolean(freeai),
      model: freeai ? freeai.model : DEFAULT_FREEAI_MODEL,
      baseUrl: freeai ? freeai.baseUrl : DEFAULT_FREEAI_BASE_URL,
    },
    limits: {
      scope: 'per_instance_best_effort',
      dailyRequestsPerUser: GEMINI_DAILY_REQUEST_LIMIT,
      dailyTokensPerUser: GEMINI_DAILY_TOKEN_LIMIT,
      maxConcurrentPerUser: GEMINI_MAX_CONCURRENT_PER_USER,
    },
  });
}));

// ----------------------------------------------------
// GET /son-gemini/models — Explicit manual model catalogue refresh
// Never called automatically on app startup.
// ----------------------------------------------------
sonGeminiRouter.get('/son-gemini/models', rateLimiter({ maxRequests: 10, windowMs: 60_000, keyPrefix: 'son_gemini_models' }), asyncHandler(async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = getAuth(req);
  if (!auth?.userId) {
    res.status(401).json({ ok: false, error: 'Authentication required.' });
    return;
  }

  const requested = String(req.query.provider || getDefaultServerProvider()).trim().toLowerCase();
  const provider: ServerSonAiProviderId = requested === 'freeai' ? 'freeai' : 'gemini';

  if (provider === 'gemini') {
    const keys = getServerGeminiKeys();
    const model = getServerGeminiModel();
    res.json({
      ok: keys.length > 0,
      provider: 'gemini',
      defaultModel: model,
      models: [{ id: model, ownedBy: 'google', supportsTools: true }],
      ...(keys.length === 0 ? { error: 'GEMINI_API_KEY is not configured on the server.' } : {}),
    });
    return;
  }

  const freeai = getServerFreeAIConfig();
  if (!freeai) {
    res.status(503).json({
      ok: false,
      provider: 'freeai',
      defaultModel: DEFAULT_FREEAI_MODEL,
      models: [],
      error: 'FREEAI_API_KEY is not configured on the server.',
    });
    return;
  }

  try {
    const upstream = await fetchWithBoundedRetry(`${freeai.baseUrl}/models`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${freeai.apiKey}`,
        Accept: 'application/json',
      },
    });
    const data = (await upstream.json().catch(() => ({}))) as {
      data?: Array<{
        id?: string;
        owned_by?: string;
        supported_parameters?: string[];
        capabilities?: { tools?: boolean; function_calling?: boolean };
      }>;
      error?: { message?: string };
    };

    if (!upstream.ok) {
      res.status(upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502).json({
        ok: false,
        provider: 'freeai',
        defaultModel: freeai.model,
        models: [],
        error: mapHttpErrorToMessage('FreeAI', upstream.status, data?.error?.message),
      });
      return;
    }

    const models = Array.isArray(data?.data)
      ? data.data
          .filter((m) => m && typeof m.id === 'string' && m.id.trim().length > 0)
          .slice(0, 100)
          .map((m) => ({
            id: m.id!.trim(),
            ownedBy: typeof m.owned_by === 'string' ? m.owned_by : undefined,
            supportsTools:
              Boolean(m.capabilities?.tools || m.capabilities?.function_calling) ||
              (Array.isArray(m.supported_parameters) && m.supported_parameters.includes('tools')),
          }))
      : [];

    res.json({
      ok: true,
      provider: 'freeai',
      defaultModel: freeai.model,
      models,
    });
  } catch (err) {
    res.status(502).json({
      ok: false,
      provider: 'freeai',
      defaultModel: freeai.model,
      models: [],
      error: err instanceof Error ? err.message : 'Failed to fetch FreeAI models.',
    });
  }
}));

// ----------------------------------------------------
// POST /son-gemini/test-connection — Deliberate provider connectivity test
// Never auto-enables Son AI and never returns secret keys.
// ----------------------------------------------------
sonGeminiRouter.post('/son-gemini/test-connection', rateLimiter({ maxRequests: 10, windowMs: 60_000, keyPrefix: 'son_gemini_test' }), asyncHandler(async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = getAuth(req);
  if (!auth?.userId) {
    res.status(401).json({ ok: false, error: 'Authentication required.' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    provider?: string;
    model?: string;
  };
  const provider: ServerSonAiProviderId =
    String(body.provider || getDefaultServerProvider()).trim().toLowerCase() === 'freeai'
      ? 'freeai'
      : 'gemini';
  const startedAt = Date.now();

  if (provider === 'gemini') {
    const keys = getServerGeminiKeys();
    const configuredModel = getServerGeminiModel();
    if (keys.length === 0) {
      res.status(503).json({
        ok: false,
        provider: 'gemini',
        configuredModel,
        latencyMs: Date.now() - startedAt,
        error: 'GEMINI_API_KEY is not configured on the server.',
        testedAt: new Date().toISOString(),
      });
      return;
    }

    let lastErr = 'Gemini connection test failed.';
    for (let i = 0; i < keys.length; i++) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(configuredModel)}:generateContent`;
        const upstream = await fetchWithBoundedRetry(
          url,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': keys[i],
            },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
              generationConfig: { maxOutputTokens: 8 },
            }),
          },
          { maxRetries: 0, timeoutMs: 12_000 }
        );
        const data = (await upstream.json().catch(() => ({}))) as {
          modelVersion?: string;
          error?: { message?: string };
        };
        if (upstream.ok) {
          res.json({
            ok: true,
            provider: 'gemini',
            configuredModel,
            returnedModel: data.modelVersion || configuredModel,
            latencyMs: Date.now() - startedAt,
            message: `Gemini connected (${data.modelVersion || configuredModel}).`,
            testedAt: new Date().toISOString(),
          });
          return;
        }
        lastErr = mapHttpErrorToMessage('Gemini', upstream.status, data?.error?.message);
        if ((upstream.status === 429 || upstream.status === 403) && i < keys.length - 1) {
          continue;
        }
        res.status(upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502).json({
          ok: false,
          provider: 'gemini',
          configuredModel,
          latencyMs: Date.now() - startedAt,
          error: lastErr,
          testedAt: new Date().toISOString(),
        });
        return;
      } catch (err) {
        lastErr = err instanceof Error ? err.message : 'Network error calling Gemini.';
      }
    }

    res.status(502).json({
      ok: false,
      provider: 'gemini',
      configuredModel,
      latencyMs: Date.now() - startedAt,
      error: lastErr,
      testedAt: new Date().toISOString(),
    });
    return;
  }

  // FreeAI connection test: 1) check key, 2) GET /models, 3) minimal POST /chat/completions
  const freeai = getServerFreeAIConfig();
  const configuredModel =
    typeof body.model === 'string' && body.model.trim()
      ? body.model.trim()
      : freeai?.model || DEFAULT_FREEAI_MODEL;

  if (!freeai) {
    res.status(503).json({
      ok: false,
      provider: 'freeai',
      configuredModel,
      latencyMs: Date.now() - startedAt,
      error: 'FREEAI_API_KEY is not configured on the server.',
      testedAt: new Date().toISOString(),
    });
    return;
  }

  try {
    const modelsRes = await fetchWithBoundedRetry(
      `${freeai.baseUrl}/models`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${freeai.apiKey}`,
          Accept: 'application/json',
        },
      },
      { maxRetries: 0, timeoutMs: 12_000 }
    );
    const modelsJson = (await modelsRes.json().catch(() => ({}))) as {
      data?: Array<{ id?: string }>;
      error?: { message?: string };
    };
    if (!modelsRes.ok) {
      res.status(modelsRes.status >= 400 && modelsRes.status < 600 ? modelsRes.status : 502).json({
        ok: false,
        provider: 'freeai',
        configuredModel,
        latencyMs: Date.now() - startedAt,
        error: mapHttpErrorToMessage('FreeAI', modelsRes.status, modelsJson?.error?.message),
        testedAt: new Date().toISOString(),
      });
      return;
    }

    const modelsCount = Array.isArray(modelsJson?.data) ? modelsJson.data.length : 0;

    const chatRes = await fetchWithBoundedRetry(
      `${freeai.baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${freeai.apiKey}`,
        },
        body: JSON.stringify({
          model: configuredModel,
          messages: [{ role: 'user', content: 'Reply with OK' }],
          max_tokens: 16,
        }),
      },
      { maxRetries: 0, timeoutMs: 15_000 }
    );
    const chatJson = (await chatRes.json().catch(() => ({}))) as {
      model?: string;
      error?: { message?: string };
    };

    if (!chatRes.ok) {
      res.status(chatRes.status >= 400 && chatRes.status < 600 ? chatRes.status : 502).json({
        ok: false,
        provider: 'freeai',
        configuredModel,
        modelsCount,
        latencyMs: Date.now() - startedAt,
        error: mapHttpErrorToMessage('FreeAI', chatRes.status, chatJson?.error?.message),
        testedAt: new Date().toISOString(),
      });
      return;
    }

    res.json({
      ok: true,
      provider: 'freeai',
      configuredModel,
      returnedModel: chatJson.model || configuredModel,
      modelsCount,
      latencyMs: Date.now() - startedAt,
      message: `FreeAI connected (${chatJson.model || configuredModel}; ${modelsCount} models available).`,
      testedAt: new Date().toISOString(),
    });
  } catch (err) {
    res.status(502).json({
      ok: false,
      provider: 'freeai',
      configuredModel,
      latencyMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : 'Network error testing FreeAI.',
      testedAt: new Date().toISOString(),
    });
  }
}));

// ----------------------------------------------------
// POST /son-gemini/chat — Strict deliberate provider routing
// NEVER silently falls back from Gemini to FreeAI or vice versa.
// ----------------------------------------------------
sonGeminiRouter.post(
  '/son-gemini/chat',
  rateLimiter(rateLimitPresets.aiChat),
  asyncHandler(async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = getAuth(req);
  if (!auth?.userId) {
    res.status(401).json({ ok: false, status: 'DISABLED', error: 'Authentication required.' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    provider?: string;
    model?: string;
    maxTokens?: number;
    stream?: boolean;
    messages?: Array<{
      role?: string;
      text?: string;
      toolCalls?: Array<{ id?: string; name: string; args?: Record<string, unknown> }>;
      toolResults?: Array<{ toolCallId?: string; name: string; result: unknown }>;
    }>;
    systemInstruction?: string;
    tools?: Array<{ name: string; description: string; parameters?: unknown }>;
  };

  const requestedProviderRaw =
    typeof body.provider === 'string' && body.provider.trim()
      ? body.provider.trim().toLowerCase()
      : getDefaultServerProvider();
  const provider: ServerSonAiProviderId = requestedProviderRaw === 'freeai' ? 'freeai' : 'gemini';

  const keys = getServerGeminiKeys();
  const freeai = getServerFreeAIConfig();

  if (provider === 'gemini' && keys.length === 0) {
    res.status(503).json({
      ok: false,
      status: 'NOT_CONFIGURED',
      provider: 'gemini',
      error:
        'Google Gemini API key is not configured on the server. Add GEMINI_API_KEY in environment variables or switch provider to FreeAI in settings.',
    });
    return;
  }

  if (provider === 'freeai' && !freeai) {
    res.status(503).json({
      ok: false,
      status: 'NOT_CONFIGURED',
      provider: 'freeai',
      error:
        'FreeAI API key is not configured on the server. Add FREEAI_API_KEY in environment variables or switch provider to Google Gemini in settings.',
    });
    return;
  }

  const messages = Array.isArray(body.messages) ? body.messages.slice(-24) : [];
  if (messages.length === 0) {
    res.status(400).json({ ok: false, status: 'ERROR', provider, error: 'At least one message is required.' });
    return;
  }

  const rawTools = Array.isArray(body.tools)
    ? body.tools
        .filter((t) => t && typeof t.name === 'string' && typeof t.description === 'string')
        .slice(0, 32)
    : [];
  const { toSanitized, toOriginal } = buildToolSanitizationMaps(rawTools);

  const functionDeclarations = rawTools.map((t) => ({
    name: toSanitized.get(t.name.trim()) || t.name.trim(),
    description: t.description.slice(0, 500),
    parameters: sanitizeToolParameters(t.parameters),
  }));

  const budgetCheck = checkAndReserveGeminiBudget(auth.userId);
  if (!budgetCheck.allowed) {
    res.status(budgetCheck.statusCode ?? 429).json({
      ok: false,
      status: 'ERROR',
      provider,
      error: budgetCheck.error || 'AI usage limit reached.',
    });
    return;
  }

  let tokensUsed = 0;

  try {
    // --------------------------------------------------
    // PROVIDER 1: Google Gemini (Preserved Intact)
    // --------------------------------------------------
    if (provider === 'gemini') {
      const contents = messages
        .map((m) => {
          if (!m || typeof m !== 'object') return null;
          if (m.role === 'tool' && Array.isArray(m.toolResults) && m.toolResults.length > 0) {
            return {
              role: 'user',
              parts: m.toolResults.map((tr) => ({
                functionResponse: {
                  name: toSanitized.get(String(tr.name || '').trim()) || String(tr.name || '').replace(/[^a-zA-Z0-9_-]/g, '__'),
                  response: { result: tr.result ?? null },
                },
              })),
            };
          }
          if (m.role === 'model' && Array.isArray(m.toolCalls) && m.toolCalls.length > 0) {
            const parts: Array<Record<string, unknown>> = [];
            if (typeof m.text === 'string' && m.text.trim()) {
              parts.push({ text: m.text.slice(0, 8000) });
            }
            for (const tc of m.toolCalls) {
              parts.push({
                functionCall: {
                  name: toSanitized.get(String(tc.name || '').trim()) || String(tc.name || '').replace(/[^a-zA-Z0-9_-]/g, '__'),
                  args: tc.args && typeof tc.args === 'object' ? tc.args : {},
                },
              });
            }
            return { role: 'model', parts };
          }
          if (typeof m.text === 'string' && m.text.trim().length > 0) {
            return {
              role: m.role === 'model' ? 'model' : 'user',
              parts: [{ text: String(m.text).slice(0, 8000) }],
            };
          }
          return null;
        })
        .filter((c): c is NonNullable<typeof c> => c !== null);

      if (contents.length === 0) {
        res.status(400).json({ ok: false, status: 'ERROR', provider: 'gemini', error: 'Message text cannot be empty.' });
        return;
      }

      const model = getServerGeminiModel();
      const payload: Record<string, unknown> = { contents };
      if (typeof body.systemInstruction === 'string' && body.systemInstruction.trim()) {
        payload.systemInstruction = {
          parts: [{ text: body.systemInstruction.trim().slice(0, 2000) }],
        };
      }
      if (functionDeclarations.length > 0) {
        payload.tools = [{ functionDeclarations }];
      }

      let lastError = 'Gemini request failed.';
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
        try {
          const upstream = await fetchWithBoundedRetry(
            url,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': key,
              },
              body: JSON.stringify(payload),
            },
            { maxRetries: 1 }
          );

          if (upstream.status === 429 && i < keys.length - 1) {
            lastError = `Key slot ${i + 1} hit rate/quota limit; rotated to next key.`;
            continue;
          }

          const data = (await upstream.json().catch(() => ({}))) as {
            modelVersion?: string;
            candidates?: Array<{
              content?: {
                parts?: Array<{
                  text?: string;
                  functionCall?: { name?: string; args?: Record<string, unknown> };
                }>;
              };
            }>;
            usageMetadata?: {
              promptTokenCount?: number;
              candidatesTokenCount?: number;
              totalTokenCount?: number;
            };
            error?: { message?: string };
          };

          if (!upstream.ok) {
            lastError = mapHttpErrorToMessage('Gemini', upstream.status, data?.error?.message);
            if ((upstream.status === 403 || upstream.status === 400) && i < keys.length - 1) {
              continue;
            }
            res.status(upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502).json({
              ok: false,
              status: 'ERROR',
              provider: 'gemini',
              error: lastError,
            });
            return;
          }

          tokensUsed = Number(data?.usageMetadata?.totalTokenCount || 0);
          const parts = data?.candidates?.[0]?.content?.parts ?? [];
          const textParts = parts
            .filter((p) => typeof p.text === 'string')
            .map((p) => p.text as string);
          const toolCalls = parts
            .filter((p) => p.functionCall && typeof p.functionCall.name === 'string')
            .map((p, idx) => ({
              id: `tc_${Date.now()}_${idx}`,
              name: restoreOriginalToolName(String(p.functionCall!.name), toOriginal),
              args: p.functionCall!.args ?? {},
            }));

          res.json({
            ok: true,
            status: 'AVAILABLE',
            provider: 'gemini',
            model: data?.modelVersion || model,
            text: textParts.join('\n').trim() || undefined,
            toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
            usage: data?.usageMetadata
              ? {
                  promptTokens: data.usageMetadata.promptTokenCount,
                  completionTokens: data.usageMetadata.candidatesTokenCount,
                  totalTokens: data.usageMetadata.totalTokenCount,
                }
              : undefined,
          });
          return;
        } catch (err) {
          lastError = err instanceof Error ? err.message : 'Network error calling Gemini.';
          if (i < keys.length - 1) continue;
        }
      }

      res.status(502).json({ ok: false, status: 'ERROR', provider: 'gemini', error: lastError });
      return;
    }

    // --------------------------------------------------
    // PROVIDER 2: FreeAI (OpenAI-Compatible Chat Completions)
    // --------------------------------------------------
    const openAiMessages: Array<Record<string, unknown>> = [];
    if (typeof body.systemInstruction === 'string' && body.systemInstruction.trim()) {
      openAiMessages.push({
        role: 'system',
        content: body.systemInstruction.trim().slice(0, 2000),
      });
    }
    for (const m of messages) {
      if (!m || typeof m !== 'object') continue;
      if (m.role === 'tool' && Array.isArray(m.toolResults)) {
        for (const tr of m.toolResults) {
          openAiMessages.push({
            role: 'tool',
            tool_call_id: String(tr.toolCallId || `tc_${Date.now()}`),
            content: JSON.stringify(tr.result ?? null),
          });
        }
      } else if (m.role === 'model' && Array.isArray(m.toolCalls) && m.toolCalls.length > 0) {
        openAiMessages.push({
          role: 'assistant',
          content: typeof m.text === 'string' && m.text.trim() ? m.text.slice(0, 8000) : null,
          tool_calls: m.toolCalls.map((tc, idx) => ({
            id: String(tc.id || `tc_${idx}`),
            type: 'function',
            function: {
              name: toSanitized.get(String(tc.name || '').trim()) || String(tc.name || '').replace(/[^a-zA-Z0-9_-]/g, '__'),
              arguments: JSON.stringify(tc.args && typeof tc.args === 'object' ? tc.args : {}),
            },
          })),
        });
      } else if (typeof m.text === 'string' && m.text.trim().length > 0) {
        openAiMessages.push({
          role: m.role === 'model' ? 'assistant' : 'user',
          content: String(m.text).slice(0, 8000),
        });
      }
    }

    if (openAiMessages.length === 0) {
      res.status(400).json({ ok: false, status: 'ERROR', provider: 'freeai', error: 'Message text cannot be empty.' });
      return;
    }

    const selectedModel =
      typeof body.model === 'string' && body.model.trim()
        ? body.model.trim().slice(0, 120)
        : freeai!.model;

    const openAiPayload: Record<string, unknown> = {
      model: selectedModel,
      messages: openAiMessages,
    };
    if (functionDeclarations.length > 0) {
      openAiPayload.tools = functionDeclarations.map((fn) => ({
        type: 'function',
        function: fn,
      }));
      openAiPayload.tool_choice = 'auto';
    }
    // Single output-token limit field only (never both max_tokens and max_completion_tokens)
    if (typeof body.maxTokens === 'number' && Number.isFinite(body.maxTokens) && body.maxTokens > 0) {
      openAiPayload.max_tokens = Math.min(4096, Math.floor(body.maxTokens));
    }
    if (body.stream === true) {
      openAiPayload.stream = true;
    }

    const upstream = await fetchWithBoundedRetry(`${freeai!.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freeai!.apiKey}`,
      },
      body: JSON.stringify(openAiPayload),
    });

    if (!upstream.ok) {
      const errData = (await upstream.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      res.status(upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502).json({
        ok: false,
        status: 'ERROR',
        provider: 'freeai',
        error: mapHttpErrorToMessage('FreeAI', upstream.status, errData?.error?.message),
      });
      return;
    }

    const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
    if (body.stream === true || contentType.includes('text/event-stream')) {
      const sseText = await upstream.text();
      const parsed = parseOpenAISsePayload(sseText, toOriginal);
      tokensUsed = Number(parsed.usage?.totalTokens || 0);
      if (!parsed.completed || parsed.error) {
        res.status(502).json({
          ok: false,
          status: 'ERROR',
          provider: 'freeai',
          model: parsed.model || selectedModel,
          partialText: parsed.text || undefined,
          error: parsed.error || 'FreeAI stream was interrupted before completion.',
        });
        return;
      }
      const malformedCall = parsed.toolCalls.find((tc) => tc.malformed);
      if (malformedCall) {
        res.status(502).json({
          ok: false,
          status: 'ERROR',
          provider: 'freeai',
          error: `FreeAI returned malformed JSON arguments for tool "${malformedCall.name}".`,
        });
        return;
      }
      res.json({
        ok: true,
        status: 'AVAILABLE',
        provider: 'freeai',
        model: parsed.model || selectedModel,
        text: parsed.text || undefined,
        toolCalls:
          parsed.toolCalls.length > 0
            ? parsed.toolCalls.map(({ id, name, args }) => ({ id, name, args }))
            : undefined,
        usage: parsed.usage,
      });
      return;
    }

    const data = (await upstream.json().catch(() => ({}))) as {
      model?: string;
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            id?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
    };

    tokensUsed = Number(data?.usage?.total_tokens || 0);
    const msg = data?.choices?.[0]?.message;
    const toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }> = [];

    if (Array.isArray(msg?.tool_calls)) {
      for (let idx = 0; idx < msg!.tool_calls.length; idx++) {
        const tc = msg!.tool_calls[idx];
        if (!tc?.function || typeof tc.function.name !== 'string') continue;
        const originalName = restoreOriginalToolName(tc.function.name.trim(), toOriginal);
        let parsedArgs: Record<string, unknown> = {};
        if (typeof tc.function.arguments === 'string' && tc.function.arguments.trim()) {
          try {
            const rawArgs = JSON.parse(tc.function.arguments);
            if (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs)) {
              res.status(502).json({
                ok: false,
                status: 'ERROR',
                provider: 'freeai',
                error: `FreeAI returned non-object tool arguments for "${originalName}".`,
              });
              return;
            }
            parsedArgs = rawArgs as Record<string, unknown>;
          } catch {
            res.status(502).json({
              ok: false,
              status: 'ERROR',
              provider: 'freeai',
              error: `FreeAI returned malformed JSON arguments for "${originalName}".`,
            });
            return;
          }
        }
        toolCalls.push({
          id: String(tc.id || `tc_${Date.now()}_${idx}`),
          name: originalName,
          args: parsedArgs,
        });
      }
    }

    res.json({
      ok: true,
      status: 'AVAILABLE',
      provider: 'freeai',
      model: data?.model || selectedModel,
      text: typeof msg?.content === 'string' && msg.content.trim() ? msg.content.trim() : undefined,
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      usage: data?.usage
        ? {
            promptTokens: data.usage.prompt_tokens,
            completionTokens: data.usage.completion_tokens,
            totalTokens: data.usage.total_tokens,
          }
        : undefined,
    });
  } catch (err) {
    res.status(502).json({
      ok: false,
      status: 'ERROR',
      provider,
      error: err instanceof Error ? err.message : `Network error calling ${provider}.`,
    });
  } finally {
    releaseGeminiConcurrency(auth.userId, tokensUsed);
  }
}));
