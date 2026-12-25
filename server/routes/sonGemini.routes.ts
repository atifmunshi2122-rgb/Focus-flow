import {
  Router,
  asyncHandler,
  getAuth,
  canAccess,
  requireAuthUser,
  dbService,
  vaultBackendService,
  awardAuthoritativeXP,
  getGamificationSnapshot,
  getPaginatedGamificationLeaderboard,
  socialService,
  validateAndSanitizeAvatarConfig,
  buildDefaultStudyWorkspace,
  sanitizeForLogging,
  DEFAULT_TIMEZONE,
  getTodayDateString,
  getStartOfWeek,
  getEndOfWeek,
  getStartOfMonth,
  getEndOfMonth,
  formatDateInTimezone,
  ALLOWED_CATEGORY_TYPES,
  ALLOWED_CURRENCIES,
  ALLOWED_FOCUS_MODES,
  ALLOWED_PAYMENT_METHODS,
  ALLOWED_RECURRENCES,
  ALLOWED_TASK_PRIORITIES,
  ALLOWED_TASK_RECURRENCES,
  ALLOWED_TASK_STATUSES,
  ALLOWED_THEMES,
  ALLOWED_STUDY_PRIORITIES,
  ALLOWED_REVISION_DIFFICULTIES,
  ALLOWED_REVISION_STATUSES,
  ALLOWED_MISTAKE_SEVERITIES,
  ALLOWED_HABIT_FREQUENCIES,
  calculateBoundedStreakDays,
  computeBestStreakDays,
  computeNextRecurrenceDueDate,
  parseEnum,
  parseIsoDate,
  parseNonEmptyString,
  parseNonNegativeInt,
  parseOptionalString,
  parsePositiveInt,
  parseSubtasks,
  verifySpreadsheet,
  createMasterWorkbook,
  applyWorkbookFormatting,
  syncAllData,
  historicalResync,
  flushQueueOperations,
  inspectSpreadsheet,
  inspectPublicSpreadsheet,
  pullSpreadsheetTabs,
  pullPublicSpreadsheetTabs,
  SheetHubWorkerError,
  isValidGoogleSpreadsheetId,
  crypto,
  v18StorageService,
  StorageOwnershipError,
  StorageNotFoundError,
  pushSheetHubCellUpdates,
  duplicateGoogleDriveFile,
  defaultIdempotencyLedger,
  isSpreadsheetAllowlisted,
  dispatchAppsScriptWriteback,
  AppsScriptBridgeError,
  getAdminFirestore,
  hasServiceAccountCredentials,
} from './shared.js';
import type {
  Request,
  Response,
  NextFunction,
  Task,
  FocusSession,
  IncomeTransaction,
  ExpenseTransaction,
  RecurringExpense,
  Bill,
  SavingsGoal,
  GamificationLeaderboardCategory,
  XPSource,
  SkillNode,
  WhiteboardDrawing,
  ExamSimulationState,
  DecisionEntry,
  DoomscrollTaxEntry,
  LifeMilestone,
  TimeCapsuleLetter,
  EmergencyAssetProfile,
  MaskedAccountRecord,
  InsurancePolicyRecord,
  NomineeContactRecord,
  SheetsSnapshotPayload,
} from './shared.js';

export const sonGeminiRouter = Router();

// ----------------------------------------------------
// Son Gemini AI — Server-Side AI Proxy (Gemini + FreeAI)
// Reads ONLY server-side env vars (never exposed to browser):
//   GEMINI_API_KEY .. GEMINI_API_KEY_5
//   Optional: GEMINI_MODEL (defaults to gemini-3.5-flash-lite)
//   FREEAI_API_KEY (OpenAI-compatible FreeAI fallback/primary when Gemini unset)
//   Optional: FREEAI_BASE_URL (defaults to https://www.freeai.com/api/v1)
//   Optional: FREEAI_MODEL (defaults to auto/chat:free)
// ----------------------------------------------------
const DEFAULT_FREEAI_BASE_URL = 'https://www.freeai.com/api/v1';
const DEFAULT_FREEAI_MODEL = 'auto/chat:free';

function getServerGeminiKeys(): string[] {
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

function getServerFreeAIConfig(): { apiKey: string; baseUrl: string; model: string } | null {
  const apiKey = (process.env.FREEAI_API_KEY || '').trim();
  if (!apiKey) return null;
  const rawBase = (process.env.FREEAI_BASE_URL || DEFAULT_FREEAI_BASE_URL).trim();
  const baseUrl = rawBase.replace(/\/+$/, '') || DEFAULT_FREEAI_BASE_URL;
  const model = (process.env.FREEAI_MODEL || DEFAULT_FREEAI_MODEL).trim() || DEFAULT_FREEAI_MODEL;
  return { apiKey, baseUrl, model };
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

sonGeminiRouter.get('/son-gemini/status', asyncHandler(async (_req: Request, res: Response) => {
  const keys = getServerGeminiKeys();
  const freeai = getServerFreeAIConfig();
  const geminiModel = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
  const providersConfigured: string[] = [];
  if (keys.length > 0) providersConfigured.push('gemini');
  if (freeai) providersConfigured.push('freeai');
  const configured = providersConfigured.length > 0;
  const totalSlots = keys.length + (freeai ? 1 : 0);
  const activeModel =
    keys.length > 0 ? geminiModel : freeai ? freeai.model : geminiModel;

  res.json({
    configured,
    status: configured ? 'CONFIGURED' : 'NOT_CONFIGURED',
    keySlotsConfigured: totalSlots,
    geminiKeySlotsConfigured: keys.length,
    freeaiConfigured: Boolean(freeai),
    freeaiModel: freeai ? freeai.model : undefined,
    providersConfigured,
    model: activeModel,
    limits: {
      scope: 'per_instance_best_effort',
      dailyRequestsPerUser: GEMINI_DAILY_REQUEST_LIMIT,
      dailyTokensPerUser: GEMINI_DAILY_TOKEN_LIMIT,
      maxConcurrentPerUser: GEMINI_MAX_CONCURRENT_PER_USER,
    },
  });
}));

sonGeminiRouter.post('/son-gemini/chat', asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  if (!auth?.userId) {
    res.status(401).json({ ok: false, status: 'DISABLED', error: 'Authentication required.' });
    return;
  }

  const keys = getServerGeminiKeys();
  const freeai = getServerFreeAIConfig();
  if (keys.length === 0 && !freeai) {
    res.status(503).json({
      ok: false,
      status: 'NOT_CONFIGURED',
      error:
        'No server-side AI key configured. Add FREEAI_API_KEY or GEMINI_API_KEY in Vercel Environment Variables.',
    });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    messages?: Array<{
      role?: string;
      text?: string;
      toolCalls?: Array<{ id?: string; name: string; args?: Record<string, unknown> }>;
      toolResults?: Array<{ toolCallId?: string; name: string; result: unknown }>;
    }>;
    systemInstruction?: string;
    tools?: Array<{ name: string; description: string; parameters?: unknown }>;
  };

  const messages = Array.isArray(body.messages) ? body.messages.slice(-24) : [];
  if (messages.length === 0) {
    res.status(400).json({ ok: false, status: 'ERROR', error: 'At least one message is required.' });
    return;
  }

  const contents = messages
    .map((m) => {
      if (!m || typeof m !== 'object') return null;
      if (m.role === 'tool' && Array.isArray(m.toolResults) && m.toolResults.length > 0) {
        return {
          role: 'user',
          parts: m.toolResults.map((tr) => ({
            functionResponse: {
              name: String(tr.name || '').replace(/\./g, '_'),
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
              name: String(tc.name || '').replace(/\./g, '_'),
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
    res.status(400).json({ ok: false, status: 'ERROR', error: 'Message text cannot be empty.' });
    return;
  }

  const sanitizeGeminiParameters = (params: unknown): Record<string, unknown> => {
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
  };

  const functionDeclarations = Array.isArray(body.tools)
    ? body.tools
        .filter((t) => t && typeof t.name === 'string' && typeof t.description === 'string')
        .slice(0, 32)
        .map((t) => ({
          name: t.name.replace(/\./g, '_'),
          description: t.description.slice(0, 500),
          parameters: sanitizeGeminiParameters(t.parameters),
        }))
    : [];

  const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
  const payload: Record<string, unknown> = { contents };
  if (typeof body.systemInstruction === 'string' && body.systemInstruction.trim()) {
    payload.systemInstruction = {
      parts: [{ text: body.systemInstruction.trim().slice(0, 2000) }],
    };
  }
  if (functionDeclarations.length > 0) {
    payload.tools = [{ functionDeclarations }];
  }

  const budgetCheck = checkAndReserveGeminiBudget(auth.userId);
  if (!budgetCheck.allowed) {
    res.status(budgetCheck.statusCode ?? 429).json({
      ok: false,
      status: 'ERROR',
      error: budgetCheck.error || 'AI usage limit reached.',
    });
    return;
  }

  let tokensUsed = 0;
  let lastError = 'Gemini request failed.';
  try {
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    try {
      const upstream = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key,
        },
        body: JSON.stringify(payload),
      });

      if (upstream.status === 429 && i < keys.length - 1) {
        lastError = `Key slot ${i + 1} hit rate/quota limit; rotated to next key.`;
        continue;
      }

      const data = (await upstream.json().catch(() => ({}))) as {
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
        lastError = data?.error?.message || `Gemini API returned HTTP ${upstream.status}.`;
        if ((upstream.status === 403 || upstream.status === 400) && i < keys.length - 1) {
          continue;
        }
        if (freeai) {
          break;
        }
        res.status(upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502).json({
          ok: false,
          status: 'ERROR',
          error: lastError,
        });
        return;
      }

      tokensUsed = Number(data?.usageMetadata?.totalTokenCount || 0);
      const parts = data?.candidates?.[0]?.content?.parts ?? [];
      const textParts = parts.filter((p) => typeof p.text === 'string').map((p) => p.text as string);
      const toolCalls = parts
        .filter((p) => p.functionCall && typeof p.functionCall.name === 'string')
        .map((p, idx) => ({
          id: `tc_${Date.now()}_${idx}`,
          name: String(p.functionCall!.name).replace(/_/g, '.'),
          args: p.functionCall!.args ?? {},
        }));

      res.json({
        ok: true,
        status: 'AVAILABLE',
        provider: 'gemini',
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

  // Fallback / Primary OpenAI-compatible FreeAI call
  if (freeai) {
    try {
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
                name: String(tc.name || '').replace(/\./g, '_'),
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

      const openAiPayload: Record<string, unknown> = {
        model: freeai.model,
        messages: openAiMessages,
      };
      if (functionDeclarations.length > 0) {
        openAiPayload.tools = functionDeclarations.map((fn) => ({
          type: 'function',
          function: fn,
        }));
      }

      const upstream = await fetch(`${freeai.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${freeai.apiKey}`,
        },
        body: JSON.stringify(openAiPayload),
      });

      const data = (await upstream.json().catch(() => ({}))) as {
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
        error?: { message?: string };
      };

      if (!upstream.ok) {
        lastError = data?.error?.message || `FreeAI API returned HTTP ${upstream.status}.`;
        res.status(upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502).json({
          ok: false,
          status: 'ERROR',
          error: lastError,
        });
        return;
      }

      tokensUsed = Number(data?.usage?.total_tokens || 0);
      const msg = data?.choices?.[0]?.message;
      const toolCalls = Array.isArray(msg?.tool_calls)
        ? msg!.tool_calls
            .filter((tc) => tc?.function && typeof tc.function.name === 'string')
            .map((tc, idx) => {
              let parsedArgs: Record<string, unknown> = {};
              if (typeof tc.function?.arguments === 'string' && tc.function.arguments.trim()) {
                try {
                  const rawArgs = JSON.parse(tc.function.arguments);
                  if (rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)) {
                    parsedArgs = rawArgs as Record<string, unknown>;
                  }
                } catch {
                  parsedArgs = {};
                }
              }
              return {
                id: String(tc.id || `tc_${Date.now()}_${idx}`),
                name: String(tc.function!.name).replace(/_/g, '.'),
                args: parsedArgs,
              };
            })
        : [];

      res.json({
        ok: true,
        status: 'AVAILABLE',
        provider: 'freeai',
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
      return;
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error calling FreeAI.';
    }
  }

  res.status(502).json({ ok: false, status: 'ERROR', error: lastError });
  } finally {
    releaseGeminiConcurrency(auth.userId, tokensUsed);
  }
}));

