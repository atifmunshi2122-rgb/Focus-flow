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
// Son Gemini AI — Server-Side Gemini Proxy (Key Rotation)
// Reads ONLY server-side env vars (never exposed to browser):
//   GEMINI_API_KEY .. GEMINI_API_KEY_5
//   Optional: GEMINI_MODEL (defaults to gemini-3.5-flash-lite)
// ----------------------------------------------------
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

sonGeminiRouter.get('/son-gemini/status', asyncHandler(async (_req: Request, res: Response) => {
  const keys = getServerGeminiKeys();
  const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
  res.json({
    configured: keys.length > 0,
    status: keys.length > 0 ? 'CONFIGURED' : 'NOT_CONFIGURED',
    keySlotsConfigured: keys.length,
    model,
  });
}));

sonGeminiRouter.post('/son-gemini/chat', asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  if (!auth?.userId) {
    res.status(401).json({ ok: false, status: 'DISABLED', error: 'Authentication required.' });
    return;
  }

  const keys = getServerGeminiKeys();
  if (keys.length === 0) {
    res.status(503).json({
      ok: false,
      status: 'NOT_CONFIGURED',
      error:
        'No server-side GEMINI_API_KEY configured. Add GEMINI_API_KEY (and optional GEMINI_API_KEY_2 / GEMINI_API_KEY_3) in Vercel Environment Variables.',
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

  let lastError = 'Gemini request failed.';
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
    try {
      const upstream = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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
        res.status(upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502).json({
          ok: false,
          status: 'ERROR',
          error: lastError,
        });
        return;
      }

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

  res.status(502).json({ ok: false, status: 'ERROR', error: lastError });
}));

