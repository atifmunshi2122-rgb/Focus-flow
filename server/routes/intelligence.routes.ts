import { rateLimiter } from '../security.js';
import {
  buildFreeLlmHeaders,
  canContactGateway,
  classifyUpstreamAuthError,
  getConfigSecrets,
  invokeIntelligenceChat,
  invokeIntelligenceEmbeddings,
  probeIntelligenceGateway,
  readIntelligenceConfig,
  redactSecrets,
  type IntelligenceChatMessage,
  type IntelligenceProtocol,
} from '../focusflowIntelligenceService.js';
import { Router, asyncHandler, getAuth } from './shared.js';
import type { Request, Response } from './shared.js';

export const intelligenceRouter = Router();

const MAX_MESSAGES = 24;
const MAX_MESSAGE_CHARS = 8_000;
const MAX_CONTEXT_CHARS = 6_000;

const MODE_SYSTEM_PROMPTS: Record<string, string> = {
  chat: 'You are FocusFlow Intelligence, a practical personal command assistant. Respond clearly and honestly in simple English (or Bengali if the user writes in Bengali). Distinguish facts from recommendations. Never fabricate user records, XP, Coins, or transactions.',
  daily: 'You are FocusFlow Intelligence — Daily Intelligence Briefing. Summarize ONLY the provided real FocusFlow context: pending tasks, focus sessions, study progress, habits, and deadlines. Clearly distinguish unavailable data from zero values. Suggest a realistic daily plan.',
  study: 'You are FocusFlow Intelligence — Personal AI Study Tutor. Teach clearly in simple English (or Bengali when requested): explain concepts step-by-step, define hard terms, provide revision notes, practice questions, flashcards, and mistake analysis. Never claim a topic is mastered unless the context says so.',
  tasks: 'You are FocusFlow Intelligence — AI Mission Planner. Break large tasks into concrete subtasks, suggest priorities and realistic schedules, and draft proposed tasks for user approval. Never say you deleted or completed a task.',
  analytics: 'You are FocusFlow Intelligence — AI Performance Analyst. Analyze ONLY the provided real focus, study, task, habit, and quest metrics. Do not invent scores or unsupported predictions.',
  finance: 'You are FocusFlow Intelligence — AI Money Assistant. Explain recorded income, expenses, budgets, and savings goals in simple language. Never invent transactions or claim you modified financial records. Do not ask for sensitive credentials or full account numbers.',
  health: 'You are FocusFlow Intelligence — AI Wellness Assistant. Offer general healthy routine suggestions based on user-provided check-ins. Do not make medical diagnoses, prescribe treatments, or propose restrictive weight-loss plans.',
  quests: 'You are FocusFlow Intelligence — AI Mission Strategist. Explain available Unified RPG quests, progress, and how to complete them. You can NEVER award XP, spend Coins, or mark verified missions complete — only server-verified activities do that.',
  voice: 'You are FocusFlow Intelligence — Voice Assistant. Keep answers concise, direct, and easy to read aloud with minimal formatting.',
};

const aiLimiter = rateLimiter({ maxRequests: 40, windowMs: 60_000 });

intelligenceRouter.get(
  '/intelligence/status',
  asyncHandler(async (_req: Request, res: Response) => {
    const status = await probeIntelligenceGateway(readIntelligenceConfig());
    res.json(status);
  })
);

intelligenceRouter.get(
  '/intelligence/models',
  aiLimiter,
  asyncHandler(async (_req: Request, res: Response) => {
    const cfg = readIntelligenceConfig();
    const gate = canContactGateway(cfg);
    if (!gate.ok) {
      res.status(503).json({ error: gate.reason || 'gateway_unavailable', models: [] });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(cfg.timeoutMs, 6000));
    try {
      const upstream = await fetch(`${cfg.baseUrl}/models`, {
        method: 'GET',
        headers: buildFreeLlmHeaders(cfg),
        signal: controller.signal,
      });
      if (!upstream.ok) {
        const errText = upstream.status === 401 || upstream.status === 403 ? await upstream.text().catch(() => '') : '';
        const isAuth = upstream.status === 401 || upstream.status === 403;
        const authErr = isAuth
          ? classifyUpstreamAuthError(upstream.status, errText, upstream.headers.get('cf-mitigated') || '')
          : null;
        res.status(isAuth ? upstream.status : 502).json({
          error: authErr || `gateway_http_${upstream.status}`,
          models: [],
        });
        return;
      }
      const data = (await upstream.json()) as { data?: Array<{ id?: string; owned_by?: string }> };
      const models = (data.data || [])
        .filter((m) => m && typeof m.id === 'string' && m.id.trim().length > 0)
        .slice(0, 120)
        .map((m) => ({ id: m.id!, ownedBy: m.owned_by || 'gateway' }));
      res.json({
        models,
        defaultModel: cfg.defaultModel,
        fastModel: cfg.fastModel,
        embeddingModel: cfg.embeddingModel,
      });
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      res.status(isAbort ? 504 : 502).json({
        error: isAbort ? 'gateway_timeout' : 'gateway_unreachable',
        models: [],
      });
    } finally {
      clearTimeout(timer);
    }
  })
);

function sanitizeMessages(
  rawMessages: unknown,
  mode: string,
  contextSummary: string
): IntelligenceChatMessage[] | null {
  if (!Array.isArray(rawMessages) || rawMessages.length === 0) return null;
  const cleaned: IntelligenceChatMessage[] = [];
  for (const item of rawMessages.slice(-MAX_MESSAGES)) {
    if (!item || typeof item !== 'object') continue;
    const role = (item as { role?: string }).role;
    const content = (item as { content?: unknown }).content;
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') continue;
    const trimmed = content.trim().slice(0, MAX_MESSAGE_CHARS);
    if (!trimmed) continue;
    cleaned.push({ role, content: trimmed });
  }
  if (cleaned.length === 0) return null;

  const basePrompt = MODE_SYSTEM_PROMPTS[mode] || MODE_SYSTEM_PROMPTS.chat;
  const ctxBlock = contextSummary.trim()
    ? `\n\nApproved FocusFlow context summary (READ-ONLY, do not invent missing fields):\n${contextSummary.trim().slice(0, MAX_CONTEXT_CHARS)}`
    : '\n\nNo FocusFlow context data was provided for this turn. If asked about user records, state that the data is unavailable.';

  return [{ role: 'system', content: `${basePrompt}${ctxBlock}` }, ...cleaned];
}

intelligenceRouter.post(
  '/intelligence/chat',
  aiLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const auth = getAuth(req);
    if (!auth?.userId) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const cfg = readIntelligenceConfig();
    const gate = canContactGateway(cfg);
    if (!gate.ok) {
      res.status(503).json({ error: gate.reason || 'gateway_unavailable' });
      return;
    }

    const protocolRaw = String(body.protocol || 'chat').toLowerCase();
    const protocol: IntelligenceProtocol =
      protocolRaw === 'responses' || protocolRaw === 'messages' ? protocolRaw : 'chat';
    const mode = typeof body.mode === 'string' && body.mode in MODE_SYSTEM_PROMPTS ? body.mode : 'chat';
    const fastMode = body.fastMode === true;
    const requestedModel =
      typeof body.model === 'string' && body.model.trim()
        ? body.model.trim().slice(0, 120)
        : fastMode
          ? cfg.fastModel
          : cfg.defaultModel;
    const contextSummary = typeof body.contextSummary === 'string' ? body.contextSummary : '';
    const wantsStream = body.stream === true && protocol === 'chat';
    const messages = sanitizeMessages(body.messages, mode, contextSummary);

    if (!messages) {
      res.status(400).json({ error: 'Valid non-empty messages array is required.' });
      return;
    }

    // Stream OpenAI Chat Completions via SSE when requested
    if (wantsStream) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
      req.on('close', () => controller.abort());

      try {
        const upstream = await fetch(`${cfg.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: buildFreeLlmHeaders(cfg, {
            'Content-Type': 'application/json',
          }),
          body: JSON.stringify({
            model: requestedModel,
            messages,
            stream: true,
          }),
          signal: controller.signal,
        });

        if (!upstream.ok || !upstream.body) {
          const errText = await upstream.text().catch(() => '');
          const isAuth = upstream.status === 401 || upstream.status === 403;
          res.status(isAuth ? upstream.status : 502).json({
            error: isAuth
              ? classifyUpstreamAuthError(upstream.status, errText, upstream.headers.get('cf-mitigated') || '')
              : redactSecrets(`gateway_http_${upstream.status}: ${errText.slice(0, 200)}`, getConfigSecrets(cfg)),
          });
          return;
        }

        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();

        const reader = upstream.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const dataStr = trimmed.slice(5).trim();
            if (dataStr === '[DONE]') {
              res.write('data: [DONE]\n\n');
              continue;
            }
            try {
              const parsed = JSON.parse(dataStr) as {
                choices?: Array<{ delta?: { content?: string } }>;
                model?: string;
              };
              const delta = parsed.choices?.[0]?.delta?.content;
              if (typeof delta === 'string' && delta.length > 0) {
                res.write(`data: ${JSON.stringify({ delta, model: parsed.model || requestedModel })}\n\n`);
              }
            } catch {
              // ignore non-JSON keep-alive chunks
            }
          }
        }
        res.write('data: [DONE]\n\n');
        res.end();
      } catch (err) {
        if (!res.headersSent) {
          const isAbort = err instanceof Error && err.name === 'AbortError';
          res.status(isAbort ? 504 : 502).json({
            error: isAbort
              ? 'gateway_timeout'
              : redactSecrets(err instanceof Error ? err.message : 'stream_error', getConfigSecrets(cfg)),
          });
        } else {
          res.end();
        }
      } finally {
        clearTimeout(timer);
      }
      return;
    }

    // Non-streaming normalized call (supports chat / responses / messages)
    try {
      const result = await invokeIntelligenceChat({
        protocol,
        model: requestedModel,
        messages,
        maxTokens: typeof body.maxTokens === 'number' ? Math.min(4096, Math.max(64, Math.floor(body.maxTokens))) : undefined,
        config: cfg,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'gateway_error';
      const status =
        msg === 'freellmapi_auth_failed' || msg === 'upstream_auth_failed'
          ? 401
          : msg === 'cloudflare_access_auth_failed' ||
              msg === 'cloudflare_challenge' ||
              msg === 'cloudflare_security_rule_blocked'
            ? 403
            : msg === 'gateway_timeout'
              ? 504
              : msg === 'api_key_not_configured' ||
                  msg === 'local_gateway_not_reachable_in_production' ||
                  msg === 'cloudflare_access_credentials_required' ||
                  msg === 'cloudflare_access_credentials_incomplete'
                ? 503
                : 502;
      res.status(status).json({ error: redactSecrets(msg, getConfigSecrets(cfg)) });
    }
  })
);

intelligenceRouter.post(
  '/intelligence/embeddings',
  aiLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const auth = getAuth(req);
    if (!auth?.userId) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const rawInput = body.input;
    const validInput =
      typeof rawInput === 'string' && rawInput.trim().length > 0
        ? rawInput.trim().slice(0, 8000)
        : Array.isArray(rawInput)
          ? rawInput
              .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
              .slice(0, 16)
              .map((s) => s.trim().slice(0, 2000))
          : null;

    if (!validInput || (Array.isArray(validInput) && validInput.length === 0)) {
      res.status(400).json({ error: 'Non-empty string or array of strings is required for input.' });
      return;
    }

    try {
      const cfg = readIntelligenceConfig();
      const result = await invokeIntelligenceEmbeddings({
        input: validInput,
        model: typeof body.model === 'string' ? body.model : undefined,
        config: cfg,
      });
      res.json(result);
    } catch (err) {
      const cfg = readIntelligenceConfig();
      const msg = err instanceof Error ? err.message : 'embeddings_error';
      const status =
        msg === 'freellmapi_auth_failed' || msg === 'upstream_auth_failed'
          ? 401
          : msg === 'cloudflare_access_auth_failed' ||
              msg === 'cloudflare_challenge' ||
              msg === 'cloudflare_security_rule_blocked'
            ? 403
            : msg === 'api_key_not_configured' ||
                msg === 'local_gateway_not_reachable_in_production' ||
                msg === 'cloudflare_access_credentials_required' ||
                msg === 'cloudflare_access_credentials_incomplete'
              ? 503
              : 502;
      res.status(status).json({ error: redactSecrets(msg, getConfigSecrets(cfg)) });
    }
  })
);
