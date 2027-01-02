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

export const sheetsRouter = Router();

// ----------------------------------------------------
// DURABLE SYNC QUEUE
// ----------------------------------------------------
sheetsRouter.get('/sync/queue', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const queue = dbService.getSyncQueue(userId);
  res.json(queue);
});

sheetsRouter.post('/sync/queue/enqueue', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const body = req.body || {};
  if (!body.entityType || !body.action || !body.sheetName) {
    res.status(400).json({ error: 'entityType, action, and sheetName are required' });
    return;
  }
  try {
    const item = dbService.enqueueSync(userId, body);
    await dbService.flush();
    res.status(201).json(item);
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

sheetsRouter.post('/sync/queue/:id/status', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const { id } = req.params;
  const { status, errorMessage, nextRetryAt, attempts } = req.body || {};
  const updates: Record<string, unknown> = {
    status,
    errorMessage,
    nextRetryAt,
    lastAttemptAt: new Date().toISOString(),
  };
  if (typeof attempts === 'number' && Number.isFinite(attempts) && attempts >= 0) {
    updates.attempts = Math.floor(attempts);
  }
  try {
    const item = dbService.updateSyncOp(userId, id, updates);
    if (!item) {
      res.status(404).json({ error: 'Queue item not found' });
      return;
    }
    await dbService.flush();
    res.json(item);
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

// ----------------------------------------------------
// SECURE BACKEND GOOGLE SHEETS WORKER ENDPOINTS
// ----------------------------------------------------
function extractGoogleAccessToken(req: Request): string | null {
  const raw = req.headers['x-google-access-token'];
  if (typeof raw === 'string' && raw.trim().length > 10) {
    return raw.trim();
  }
  return null;
}

function sendSheetsError(res: Response, err: unknown, fallbackMessage: string, defaultStatus = 502): void {
  const message = err instanceof Error ? err.message : fallbackMessage;
  const isAuthError =
    /\b401\b|UNAUTHENTICATED|invalid authentication credentials|Invalid Credentials/i.test(
      message
    );
  if (isAuthError) {
    res.status(401).json({ error: message, code: 'SHEETS_AUTH_REQUIRED' });
    return;
  }
  const isPermissionError =
    /\b403\b|PERMISSION_DENIED|The caller does not have permission|insufficient authentication scopes/i.test(
      message
    );
  if (isPermissionError) {
    res.status(403).json({ error: message, code: 'SHEETS_PERMISSION_DENIED' });
    return;
  }
  res.status(defaultStatus).json({ error: message });
}

sheetsRouter.post('/sheets/verify', asyncHandler(async (req: Request, res: Response) => {
  if (!requireAuthUser(req, res)) return;
  const accessToken = extractGoogleAccessToken(req);
  if (!accessToken) {
    res.status(401).json({ error: 'Google authorization token header is required.', code: 'SHEETS_AUTH_REQUIRED' });
    return;
  }
  const spreadsheetId = typeof req.body?.spreadsheetId === 'string' ? req.body.spreadsheetId.trim() : '';
  if (!spreadsheetId) {
    res.status(400).json({ error: 'spreadsheetId is required.' });
    return;
  }
  try {
    const meta = await verifySpreadsheet(spreadsheetId, accessToken);
    res.json({
      spreadsheetId: meta.spreadsheetId,
      title: meta.title,
      sheetsCount: meta.sheets.length,
    });
  } catch (err) {
    sendSheetsError(res, err, 'Spreadsheet verification failed.', 400);
  }
}));

sheetsRouter.post('/sheets/create-workbook', asyncHandler(async (req: Request, res: Response) => {
  if (!requireAuthUser(req, res)) return;
  const accessToken = extractGoogleAccessToken(req);
  if (!accessToken) {
    res.status(401).json({ error: 'Google authorization token header is required.', code: 'SHEETS_AUTH_REQUIRED' });
    return;
  }
  try {
    const created = await createMasterWorkbook(accessToken);
    res.status(201).json(created);
  } catch (err) {
    sendSheetsError(res, err, 'Workbook creation failed.');
  }
}));

sheetsRouter.post('/sheets/sync', asyncHandler(async (req: Request, res: Response) => {
  if (!requireAuthUser(req, res)) return;
  const accessToken = extractGoogleAccessToken(req);
  if (!accessToken) {
    res.status(401).json({ error: 'Google authorization token header is required.', code: 'SHEETS_AUTH_REQUIRED' });
    return;
  }
  const spreadsheetId = typeof req.body?.spreadsheetId === 'string' ? req.body.spreadsheetId.trim() : '';
  const data = req.body?.data as SheetsSnapshotPayload | undefined;
  if (!spreadsheetId || !data || typeof data !== 'object') {
    res.status(400).json({ error: 'spreadsheetId and snapshot data are required.' });
    return;
  }
  try {
    const result = await syncAllData(spreadsheetId, accessToken, data);
    res.json({ success: true, ...result });
  } catch (err) {
    sendSheetsError(res, err, 'Google Sheets sync failed.');
  }
}));

sheetsRouter.post('/sheets/apply-formatting', asyncHandler(async (req: Request, res: Response) => {
  if (!requireAuthUser(req, res)) return;
  const accessToken = extractGoogleAccessToken(req);
  if (!accessToken) {
    res.status(401).json({ error: 'Google authorization token header is required.', code: 'SHEETS_AUTH_REQUIRED' });
    return;
  }
  const spreadsheetId = typeof req.body?.spreadsheetId === 'string' ? req.body.spreadsheetId.trim() : '';
  if (!spreadsheetId) {
    res.status(400).json({ error: 'spreadsheetId is required.' });
    return;
  }
  try {
    await applyWorkbookFormatting(spreadsheetId, accessToken, {
      includeHeaders: Boolean(req.body?.includeHeaders),
      includeAutoResize: req.body?.includeAutoResize !== false,
      verifyFirst: true,
    });
    res.json({ success: true });
  } catch (err) {
    sendSheetsError(res, err, 'Formatting update failed.');
  }
}));

sheetsRouter.post('/sheets/historical-resync', asyncHandler(async (req: Request, res: Response) => {
  if (!requireAuthUser(req, res)) return;
  const accessToken = extractGoogleAccessToken(req);
  if (!accessToken) {
    res.status(401).json({ error: 'Google authorization token header is required.', code: 'SHEETS_AUTH_REQUIRED' });
    return;
  }
  const spreadsheetId = typeof req.body?.spreadsheetId === 'string' ? req.body.spreadsheetId.trim() : '';
  const data = req.body?.data as SheetsSnapshotPayload | undefined;
  const confirmed = req.body?.confirmed === true;

  if (!confirmed) {
    res.status(400).json({ error: 'Explicit user confirmation (confirmed: true) is required for historical resync.' });
    return;
  }
  if (!spreadsheetId || !data || typeof data !== 'object') {
    res.status(400).json({ error: 'spreadsheetId and snapshot data are required.' });
    return;
  }

  try {
    const result = await historicalResync(spreadsheetId, accessToken, data, true);
    res.json({ success: true, ...result });
  } catch (err) {
    sendSheetsError(res, err, 'Historical resync failed.');
  }
}));

sheetsRouter.post('/sheets/flush-queue', asyncHandler(async (req: Request, res: Response) => {
  if (!requireAuthUser(req, res)) return;
  const { userId } = getAuth(req);
  const accessToken = extractGoogleAccessToken(req);
  if (!accessToken) {
    res.status(401).json({ error: 'Google authorization token header is required.', code: 'SHEETS_AUTH_REQUIRED' });
    return;
  }
  const spreadsheetId = typeof req.body?.spreadsheetId === 'string' ? req.body.spreadsheetId.trim() : '';
  if (!spreadsheetId) {
    res.status(400).json({ error: 'spreadsheetId is required.' });
    return;
  }

  const incomingOps = Array.isArray(req.body?.operations) ? req.body.operations : dbService.getSyncQueue(userId);
  try {
    const summary = await flushQueueOperations(spreadsheetId, accessToken, incomingOps);
    for (const r of summary.results) {
      dbService.updateSyncOp(userId, r.id, {
        status: r.status,
        attempts: r.attempts,
        nextRetryAt: r.nextRetryAt ?? null,
        errorMessage: r.errorMessage ?? null,
        lastAttemptAt: new Date().toISOString(),
      });
    }
    await dbService.flush();
    res.json(summary);
  } catch (err) {
    sendSheetsError(res, err, 'Queue flush failed.');
  }
}));

// ----------------------------------------------------
// UNIVERSAL SHEET SYNC HUB — PHASE 1 READ-ONLY ENDPOINTS
// ----------------------------------------------------
function sendSheetHubError(res: Response, err: unknown, fallbackMessage: string): void {
  const sanitized = sanitizeForLogging(
    err instanceof Error ? { message: err.message, stack: err.stack } : { error: err }
  );
  console.error('[SheetHub Error]', JSON.stringify(sanitized));

  if (err instanceof SheetHubWorkerError) {
    res.status(err.status).json({
      error: err.message,
      code: err.code,
      status: err.status,
      timestamp: new Date().toISOString(),
    });
    return;
  }

  const rawMessage = err instanceof Error ? err.message : fallbackMessage;
  const isAuthError =
    /\b401\b|UNAUTHENTICATED|invalid authentication credentials|Invalid Credentials/i.test(
      rawMessage
    );
  if (isAuthError) {
    res.status(401).json({
      error: rawMessage,
      code: 'SHEETS_AUTH_REQUIRED',
      status: 401,
      timestamp: new Date().toISOString(),
    });
    return;
  }

  const isPermissionError =
    /\b403\b|PERMISSION_DENIED|The caller does not have permission|insufficient authentication scopes/i.test(
      rawMessage
    );
  if (isPermissionError) {
    res.status(403).json({
      error: rawMessage,
      code: 'SHEETS_PERMISSION_DENIED',
      status: 403,
      timestamp: new Date().toISOString(),
    });
    return;
  }

  const isNotFound = /\b404\b|not found|inaccessible/i.test(rawMessage);
  if (isNotFound) {
    res.status(404).json({
      error: rawMessage,
      code: 'SPREADSHEET_NOT_FOUND',
      status: 404,
      timestamp: new Date().toISOString(),
    });
    return;
  }

  const isRateLimited = /\b429\b|RESOURCE_EXHAUSTED|rate limit/i.test(rawMessage);
  if (isRateLimited) {
    res.status(429).json({
      error: rawMessage,
      code: 'SHEETS_RATE_LIMITED',
      status: 429,
      timestamp: new Date().toISOString(),
    });
    return;
  }

  const isUpstreamNetwork =
    /fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network|socket|getaddrinfo/i.test(rawMessage);
  if (isUpstreamNetwork) {
    res.status(502).json({
      error: `Upstream network communication failed: ${rawMessage}`,
      code: 'SHEETS_UPSTREAM_NETWORK_ERROR',
      status: 502,
      timestamp: new Date().toISOString(),
    });
    return;
  }

  res.status(500).json({
    error: rawMessage,
    code: 'INTERNAL_ERROR',
    status: 500,
    timestamp: new Date().toISOString(),
  });
}

sheetsRouter.post('/sheet-hub/inspect', asyncHandler(async (req: Request, res: Response) => {
  const publicAccess = req.body?.publicAccess === true;
  const authCtx = getAuth(req);
  const accessToken = extractGoogleAccessToken(req);

  if (!publicAccess) {
    if (!authCtx || authCtx.isGuest) {
      res.status(401).json({
        error: 'Signed-in FocusFlow authentication is required for private Google Sheets.',
        code: 'AUTH_REQUIRED',
      });
      return;
    }

    if (!accessToken) {
      res.status(401).json({
        error: 'Google authorization token header is required.',
        code: 'SHEETS_AUTH_REQUIRED',
      });
      return;
    }
  }

  const spreadsheetId =
    typeof req.body?.spreadsheetId === 'string' ? req.body.spreadsheetId.trim() : undefined;
  const spreadsheetUrl =
    typeof req.body?.spreadsheetUrl === 'string' ? req.body.spreadsheetUrl.trim() : undefined;
  const previewRows =
    typeof req.body?.previewRows === 'number' && Number.isFinite(req.body.previewRows)
      ? req.body.previewRows
      : undefined;

  if (!spreadsheetId && !spreadsheetUrl) {
    res.status(400).json({
      error: 'spreadsheetId or spreadsheetUrl is required.',
      code: 'INVALID_SPREADSHEET_ID',
    });
    return;
  }

  try {
    const inspected = publicAccess
      ? await inspectPublicSpreadsheet({ spreadsheetId, spreadsheetUrl, previewRows })
      : await inspectSpreadsheet(
          { spreadsheetId, spreadsheetUrl, previewRows },
          accessToken!
        );
    res.json(inspected);
  } catch (err) {
    sendSheetHubError(res, err, 'Spreadsheet inspection failed.');
  }
}));

sheetsRouter.post('/sheet-hub/pull', asyncHandler(async (req: Request, res: Response) => {
  const publicAccess = req.body?.publicAccess === true;
  const authCtx = getAuth(req);
  const accessToken = extractGoogleAccessToken(req);

  if (!publicAccess) {
    if (!authCtx || authCtx.isGuest) {
      res.status(401).json({
        error: 'Signed-in FocusFlow authentication is required for private Google Sheets.',
        code: 'AUTH_REQUIRED',
      });
      return;
    }

    if (!accessToken) {
      res.status(401).json({
        error: 'Google authorization token header is required.',
        code: 'SHEETS_AUTH_REQUIRED',
      });
      return;
    }
  }

  const spreadsheetId =
    typeof req.body?.spreadsheetId === 'string' ? req.body.spreadsheetId.trim() : '';
  const tabs = Array.isArray(req.body?.tabs) ? req.body.tabs : [];

  if (!spreadsheetId || !isValidGoogleSpreadsheetId(spreadsheetId)) {
    res.status(400).json({
      error: 'Valid spreadsheetId is required.',
      code: 'INVALID_SPREADSHEET_ID',
    });
    return;
  }
  if (tabs.length === 0) {
    res.status(400).json({
      error: 'At least one tab selection is required.',
      code: 'INVALID_PULL_REQUEST',
    });
    return;
  }

  try {
    const pulled = publicAccess
      ? await pullPublicSpreadsheetTabs({ spreadsheetId, tabs })
      : await pullSpreadsheetTabs({ spreadsheetId, tabs }, accessToken!);
    res.json(pulled);
  } catch (err) {
    sendSheetHubError(res, err, 'Spreadsheet pull failed.');
  }
}));

sheetsRouter.post('/sheet-hub/push-cells', asyncHandler(async (req: Request, res: Response) => {
  const authCtx = getAuth(req);
  if (!authCtx || authCtx.isGuest) {
    res.status(401).json({
      error: 'Signed-in FocusFlow authentication is required to sync changes to Google Sheets.',
      code: 'AUTH_REQUIRED',
    });
    return;
  }

  const accessToken = extractGoogleAccessToken(req);
  if (!accessToken) {
    res.status(401).json({
      error: 'Google Sheets edit authorization token header is required.',
      code: 'SHEETS_AUTH_REQUIRED',
    });
    return;
  }

  const spreadsheetId =
    typeof req.body?.spreadsheetId === 'string' ? req.body.spreadsheetId.trim() : '';
  const updates = Array.isArray(req.body?.updates) ? req.body.updates : [];

  if (!spreadsheetId || !isValidGoogleSpreadsheetId(spreadsheetId)) {
    res.status(400).json({
      error: 'Valid spreadsheetId is required.',
      code: 'INVALID_SPREADSHEET_ID',
    });
    return;
  }

  if (updates.length === 0) {
    res.status(400).json({
      error: 'At least one cell update is required.',
      code: 'INVALID_PUSH_REQUEST',
    });
    return;
  }

  try {
    const result = await pushSheetHubCellUpdates({ spreadsheetId, updates }, accessToken);
    res.json({ success: true, ...result });
  } catch (err) {
    sendSheetHubError(res, err, 'Failed to push cell updates to Google Sheets.');
  }
}));

sheetsRouter.post('/sheet-hub/drive-duplicate', asyncHandler(async (req: Request, res: Response) => {
  const authCtx = getAuth(req);
  if (!authCtx || authCtx.isGuest) {
    res.status(401).json({
      error: 'Signed-in FocusFlow authentication is required to create a Google Drive duplicate.',
      code: 'AUTH_REQUIRED',
    });
    return;
  }

  const accessToken = extractGoogleAccessToken(req);
  if (!accessToken) {
    res.status(401).json({
      error: 'Google Drive authorization token header is required.',
      code: 'DRIVE_AUTH_REQUIRED',
    });
    return;
  }

  const { sourceSpreadsheetId, title, idempotencyKey, operationId, topics, ownerUid: bodyOwnerUid } = req.body || {};
  if (bodyOwnerUid && typeof bodyOwnerUid === 'string' && bodyOwnerUid.trim() !== authCtx.userId) {
    res.status(403).json({
      error: 'Security violation: Request body ownerUid does not match authenticated user.',
      code: 'FORGED_OWNER_UID',
    });
    return;
  }

  if (!sourceSpreadsheetId || typeof sourceSpreadsheetId !== 'string') {
    res.status(400).json({
      error: 'sourceSpreadsheetId is required.',
      code: 'INVALID_SPREADSHEET_ID',
    });
    return;
  }

  const effectiveOpId = (operationId || idempotencyKey || '').trim();

  try {
    const result = await duplicateGoogleDriveFile(
      {
        sourceSpreadsheetId,
        title,
        operationId: effectiveOpId,
        idempotencyKey: effectiveOpId,
        ownerUid: authCtx.userId,
        topics,
      },
      accessToken
    );
    res.json({ success: true, ...result });
  } catch (err) {
    sendSheetHubError(res, err, 'Failed to duplicate spreadsheet in Google Drive.');
  }
}));

sheetsRouter.post('/sheet-hub/drive-duplicate/reconcile', asyncHandler(async (req: Request, res: Response) => {
  const authCtx = getAuth(req);
  if (!authCtx || authCtx.isGuest) {
    res.status(401).json({
      error: 'Signed-in FocusFlow authentication is required.',
      code: 'AUTH_REQUIRED',
    });
    return;
  }

  const { operationId, status, driveFileId, nativeSheetId, errorMessage, ownerUid: bodyOwnerUid } = req.body || {};
  if (bodyOwnerUid && typeof bodyOwnerUid === 'string' && bodyOwnerUid.trim() !== authCtx.userId) {
    res.status(403).json({
      error: 'Security violation: Request body ownerUid does not match authenticated user.',
      code: 'FORGED_OWNER_UID',
    });
    return;
  }

  if (!operationId || typeof operationId !== 'string') {
    res.status(400).json({
      error: 'operationId is required.',
      code: 'INVALID_OPERATION_ID',
    });
    return;
  }

  try {
    const record = await defaultIdempotencyLedger.reconcileOperation({
      operationId,
      status: status || 'COMPLETED',
      ownerUid: authCtx.userId,
      driveFileId,
      nativeSheetId,
      errorMessage,
    });
    res.json({ success: true, record });
  } catch (err) {
    sendSheetHubError(res, err, 'Failed to reconcile operation.');
  }
}));

async function verifyAppsScriptConnectionOwnership(
  userId: string,
  connectionId: string,
  spreadsheetId?: string
): Promise<boolean> {
  const rawDb = dbService.getRawDatabase() as any;
  const localConns: any[] = [
    ...(Array.isArray(rawDb.sheetHubConnections) ? rawDb.sheetHubConnections : []),
    ...(Array.isArray(rawDb.sheetConnections) ? rawDb.sheetConnections : []),
  ];
  const localMatch = localConns.find((c) => c && c.id === connectionId);
  if (localMatch) {
    if (localMatch.userId !== userId) return false;
    if (spreadsheetId && localMatch.spreadsheetId && localMatch.spreadsheetId !== spreadsheetId) {
      return false;
    }
    return true;
  }

  if (hasServiceAccountCredentials()) {
    try {
      const adminDb = getAdminFirestore();
      const canonicalSnap = await adminDb
        .collection('users')
        .doc(userId)
        .collection('sheet_hub_connections')
        .doc(connectionId)
        .get();
      const snap = canonicalSnap.exists
        ? canonicalSnap
        : await adminDb
            .collection('users')
            .doc(userId)
            .collection('sheet_connections')
            .doc(connectionId)
            .get();

      if (snap.exists) {
        const data = snap.data() || {};
        if (data.userId && data.userId !== userId) return false;
        if (spreadsheetId && data.spreadsheetId && data.spreadsheetId !== spreadsheetId) {
          return false;
        }
        return true;
      }
    } catch (err) {
      console.warn('[AppsScriptWriteback] Connection ownership verification failed:', err);
    }
  }

  return false;
}

sheetsRouter.post('/sheet-hub/apps-script-writeback', asyncHandler(async (req: Request, res: Response) => {
  const authCtx = getAuth(req);
  if (!authCtx || authCtx.isGuest) {
    res.status(401).json({
      error: 'Signed-in FocusFlow authentication is required for Apps Script write-back.',
      code: 'AUTH_REQUIRED',
    });
    return;
  }

  const { connectionId, spreadsheetId, sheetTitle, rowNumber, colLetter, value, expectedIdentity } = req.body || {};

  if (!connectionId || typeof connectionId !== 'string') {
    res.status(400).json({
      error: 'connectionId is required.',
      code: 'INVALID_CONNECTION_ID',
    });
    return;
  }

  // Connection ownership verification
  // Rejects spoofed userId and verifies connectionId actually belongs to authCtx.userId
  const requestedUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
  if (requestedUserId && requestedUserId !== authCtx.userId) {
    res.status(403).json({
      error: 'Tenant isolation violation: connection does not belong to the authenticated user.',
      code: 'TENANT_ISOLATION_VIOLATION',
    });
    return;
  }

  // Verify spreadsheet allowlist (protects production spreadsheets)
  if (!isSpreadsheetAllowlisted(spreadsheetId)) {
    res.status(403).json({
      error: `Spreadsheet "${spreadsheetId}" is not allowlisted for Apps Script write-back. Only the dedicated test spreadsheet is permitted.`,
      code: 'SPREADSHEET_NOT_ALLOWLISTED',
    });
    return;
  }

  const isOwner = await verifyAppsScriptConnectionOwnership(
    authCtx.userId,
    connectionId.trim(),
    typeof spreadsheetId === 'string' ? spreadsheetId.trim() : undefined
  );
  if (!isOwner) {
    res.status(403).json({
      error: 'Tenant isolation violation: connection does not belong to the authenticated user.',
      code: 'TENANT_ISOLATION_VIOLATION',
    });
    return;
  }

  try {
    const result = await dispatchAppsScriptWriteback({
      spreadsheetId,
      sheetTitle,
      rowNumber,
      colLetter,
      value,
      expectedIdentity,
    });
    res.json(result);
  } catch (err) {
    if (err instanceof AppsScriptBridgeError) {
      res.status(err.status).json({
        error: err.message,
        code: err.code,
      });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Apps Script write-back failed',
      code: 'APPS_SCRIPT_ERROR',
    });
  }
}));

sheetsRouter.get('/sheet-hub/sample-semester3', asyncHandler(async (_req: Request, res: Response) => {
  try {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { parseLocalXlsxFixture } = await import('../localXlsxParser.js');
    const { detectWorkbookSchema } = await import('../../src/lib/sheetHub/schemaDetector.js');
    const candidatePaths = [
      path.resolve(process.cwd(), 'test/fixtures/Semester 3 - Syllabus & Topic Tracker.xlsx'),
      path.resolve(process.cwd(), 'Semester 3 - Syllabus & Topic Tracker.xlsx'),
    ];
    const fixturePath = candidatePaths.find((p) => fs.existsSync(p));
    if (!fixturePath) {
      res.status(404).json({ error: 'Sample workbook fixture not found', code: 'FIXTURE_NOT_FOUND' });
      return;
    }
    const parsedTabs = parseLocalXlsxFixture(fixturePath);
    const inspectedWorkbook = detectWorkbookSchema(parsedTabs);
    const inspectedTabs = inspectedWorkbook.tabs;

    const pullTabs = parsedTabs.map((pt) => {
      const detected = inspectedTabs.find((it) => it.sheetId === pt.sheetId);
      const headerRowIndex = detected?.headerRowIndex || 1;
      const headers = (detected?.columns || []).map((c) => c.headerName);
      const rows = (pt.rows || []).slice(headerRowIndex).map((cellArr, rIdx) => {
        const values: any[] = [];
        const formulaColumns: number[] = [];
        for (let c = 0; c < cellArr.length; c++) {
          values.push(cellArr[c]?.value ?? null);
          if (cellArr[c]?.formula) formulaColumns.push(c);
        }
        return {
          sheetRowNumber: (detected?.dataStartRow || 2) + rIdx,
          values,
          formulaColumns,
        };
      });
      return {
        sheetTitle: pt.sheetTitle,
        sheetId: pt.sheetId,
        range: `'${pt.sheetTitle}'!A1:Z1000`,
        headers,
        headerRowIndex,
        rows,
        totalRows: rows.length,
      };
    });

    res.json({
      inspect: {
        spreadsheetId: 'sem3-syllabus-sample',
        spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sem3-syllabus-sample/edit',
        title: 'Semester 3 - Syllabus & Topic Tracker',
        tabs: inspectedTabs,
      },
      pull: {
        spreadsheetId: 'sem3-syllabus-sample',
        title: 'Semester 3 - Syllabus & Topic Tracker',
        tabs: pullTabs,
        pulledAt: new Date().toISOString(),
      },
    });
  } catch {
    res.status(500).json({ error: 'Failed to load sample workbook fixture', code: 'FIXTURE_LOAD_ERROR' });
  }
}));

