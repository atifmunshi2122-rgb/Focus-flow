import { rateLimiter, rateLimitPresets } from '../security.js';
import { smartNotificationService } from '../services/smartNotificationService.js';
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

export const vaultRouter = Router();

// ----------------------------------------------------
// JOINT VAULTS (COUPLE SHARED SAVINGS)
// ----------------------------------------------------
vaultRouter.get('/joint-vaults', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const vaults = dbService.getJointVaultsForUser(userId);
  res.json(vaults);
});

vaultRouter.get('/joint-vaults/:vaultId', asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  const { vaultId } = req.params;
  const summary = await vaultBackendService.getVaultSummary(vaultId, auth.userId);
  if (!summary) {
    res.status(404).json({ error: 'Vault not found or access denied' });
    return;
  }
  res.json(summary);
}));

vaultRouter.post('/joint-vaults', asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  const body = req.body || {};

  if (!body.name || typeof body.name !== 'string' || !body.name.trim()) {
    res.status(400).json({ error: 'Vault name is required' });
    return;
  }
  if (!body.targetPaise || !Number.isInteger(body.targetPaise) || body.targetPaise <= 0) {
    res.status(400).json({ error: 'Target amount must be a positive integer in minor units (paise)' });
    return;
  }

  const allowedCurrencies = ['INR', 'USD', 'EUR', 'GBP'];
  const currency = allowedCurrencies.includes(body.currency) ? body.currency : 'INR';

  try {
    const vault = dbService.createJointVault(
      {
        name: body.name,
        description: body.description,
        targetPaise: body.targetPaise,
        monthlyTargetPaise: body.monthlyTargetPaise,
        currency,
        targetRatio: body.targetRatio,
      },
      { id: auth.userId, email: auth.email, name: auth.name }
    );
    await dbService.flush();
    const summary = dbService.getVaultSummary(vault.id, auth.userId);
    res.status(201).json(summary || vault);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to create joint vault';
    res.status(400).json({ error: msg });
  }
}));

vaultRouter.get('/joint-vaults/:vaultId', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const { vaultId } = req.params;
  const summary = dbService.getVaultSummary(vaultId, userId);
  if (!summary) {
    res.status(404).json({ error: 'Vault not found or access denied' });
    return;
  }
  res.json(summary);
});

vaultRouter.post('/joint-vaults/:vaultId/invitations', asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  const { vaultId } = req.params;
  const body = req.body || {};
  const { invitedEmail, id, inviteCode } = body;

  try {
    const invitation = dbService.createVaultInvitation(
      vaultId,
      { id: auth.userId, name: auth.name },
      invitedEmail,
      { id, inviteCode }
    );
    await dbService.flush();
    res.status(201).json(invitation);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to create invitation';
    res.status(400).json({ error: msg });
  }
}));

vaultRouter.post(
  '/joint-vaults/invitations/accept',
  rateLimiter(rateLimitPresets.inviteAccept),
  asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  const { inviteCode } = req.body || {};
  if (!inviteCode || typeof inviteCode !== 'string') {
    res.status(400).json({ error: 'Invite code is required' });
    return;
  }

  try {
    const result = await vaultBackendService.acceptVaultInvitation(inviteCode, {
      id: auth.userId,
      email: auth.email,
      name: auth.name,
      isGuest: auth.isGuest,
    });
    if (auth.isGuest) {
      await dbService.flush();
    }
    const summary = await vaultBackendService.getVaultSummary(result.vault.id, auth.userId);
    res.json(summary || result);
  } catch (err: any) {
    const status = err?.status || 400;
    const code = err?.code || (status === 503 ? 'FIREBASE_ADMIN_NOT_CONFIGURED' : 'VAULT_ERROR');
    const msg = err instanceof Error ? err.message : 'Failed to accept invitation';
    res.status(status).json({ error: msg, code });
  }
}));

vaultRouter.post('/joint-vaults/invitations/reject', asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  const { inviteCode } = req.body || {};
  if (!inviteCode || typeof inviteCode !== 'string') {
    res.status(400).json({ error: 'Invite code is required' });
    return;
  }

  try {
    const invitation = await vaultBackendService.rejectVaultInvitation(inviteCode, {
      id: auth.userId,
      email: auth.email,
      isGuest: auth.isGuest,
    });
    if (auth.isGuest) {
      await dbService.flush();
    }
    res.json(invitation);
  } catch (err: any) {
    const status = err?.status || 400;
    const code = err?.code || 'VAULT_ERROR';
    const msg = err instanceof Error ? err.message : 'Failed to reject invitation';
    res.status(status).json({ error: msg, code });
  }
}));

vaultRouter.post('/joint-vaults/:vaultId/invitations/:inviteId/revoke', asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  const { vaultId, inviteId } = req.params;

  try {
    const result = await vaultBackendService.revokeVaultInvitation(vaultId, inviteId, {
      id: auth.userId,
      isGuest: auth.isGuest,
    });
    if (auth.isGuest) {
      await dbService.flush();
    }
    res.json(result);
  } catch (err: any) {
    const status = err?.status || 400;
    const code = err?.code || 'VAULT_ERROR';
    const msg = err instanceof Error ? err.message : 'Failed to revoke invitation';
    res.status(status).json({ error: msg, code });
  }
}));

vaultRouter.post('/joint-vaults/:vaultId/contributions', asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  const { vaultId } = req.params;
  const body = req.body || {};

  try {
    const contribution = dbService.addVaultContribution(
      vaultId,
      { id: auth.userId, name: auth.name },
      {
        amountPaise: body.amountPaise,
        date: body.date,
        description: body.description,
      }
    );
    await dbService.flush();
    const summary = dbService.getVaultSummary(vaultId, auth.userId);
    const partnerUids = (summary?.members || [])
      .map((m: { userId?: string; uid?: string }) => m.userId || m.uid || '')
      .filter((id: string) => id && id !== auth.userId);
    for (const pUid of partnerUids) {
      void smartNotificationService
        .dispatchNotification({
          ownerUid: pUid,
          actorUid: auth.userId,
          actorName: auth.name || 'Your partner',
          category: 'finance',
          eventType: 'couple_vault_deposit',
          title: 'Couple Vault Deposit',
          body: `${auth.name || 'Your partner'} added a deposit of ₹${(Number(contribution.amountPaise || 0) / 100).toFixed(2)} to your Couple Vault.`,
          highlightValue: `₹${(Number(contribution.amountPaise || 0) / 100).toFixed(2)}`,
          severity: 'success',
          targetTab: 'vaults',
          targetSubId: vaultId,
          idempotencyKey: `vault_dep:${contribution.id}:${pUid}`,
        })
        .catch(() => {});
    }
    res.status(201).json({ contribution, summary });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to add contribution';
    res.status(400).json({ error: msg });
  }
}));

vaultRouter.post('/joint-vaults/:vaultId/contributions/:id/reverse', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const { vaultId, id } = req.params;
  const { reason } = req.body || {};

  try {
    const contribution = dbService.reverseVaultContribution(vaultId, id, userId, reason || 'Reversed by member');
    await dbService.flush();
    const summary = dbService.getVaultSummary(vaultId, userId);
    res.json({ contribution, summary });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to reverse contribution';
    res.status(400).json({ error: msg });
  }
}));

vaultRouter.post('/joint-vaults/:vaultId/expenses', asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  const { vaultId } = req.params;
  const body = req.body || {};

  try {
    const expense = dbService.addVaultExpense(
      vaultId,
      { id: auth.userId, name: auth.name },
      {
        amountPaise: body.amountPaise,
        description: body.description,
        date: body.date,
        splitMode: body.splitMode,
        customShares: body.customShares,
      }
    );
    await dbService.flush();
    const summary = dbService.getVaultSummary(vaultId, auth.userId);
    const expPartnerUids = (summary?.members || [])
      .map((m: { userId?: string; uid?: string }) => m.userId || m.uid || '')
      .filter((id: string) => id && id !== auth.userId);
    for (const pUid of expPartnerUids) {
      void smartNotificationService
        .dispatchNotification({
          ownerUid: pUid,
          actorUid: auth.userId,
          actorName: auth.name || 'Your partner',
          category: 'finance',
          eventType: 'couple_vault_expense',
          title: 'Couple Vault Transaction',
          body: `${auth.name || 'Your partner'} logged a shared expense of ₹${(Number(expense.amountPaise || 0) / 100).toFixed(2)}.`,
          highlightValue: `₹${(Number(expense.amountPaise || 0) / 100).toFixed(2)}`,
          severity: 'warning',
          targetTab: 'vaults',
          targetSubId: vaultId,
          idempotencyKey: `vault_exp:${expense.id}:${pUid}`,
        })
        .catch(() => {});
    }
    res.status(201).json({ expense, summary });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to add joint expense';
    res.status(400).json({ error: msg });
  }
}));

vaultRouter.post('/joint-vaults/:vaultId/expenses/:id/reverse', asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  const { vaultId, id } = req.params;
  const { reason } = req.body || {};

  try {
    const result = await vaultBackendService.reverseVaultExpense(
      vaultId,
      id,
      { id: auth.userId, isGuest: auth.isGuest },
      reason
    );
    if (auth.isGuest) {
      await dbService.flush();
    }
    const summary = await vaultBackendService.getVaultSummary(vaultId, auth.userId);
    res.json({ success: true, ...result, summary });
  } catch (err: any) {
    const status = err?.status || 400;
    const code = err?.code || 'VAULT_ERROR';
    const msg = err instanceof Error ? err.message : 'Failed to reverse expense';
    res.status(status).json({ error: msg, code });
  }
}));

vaultRouter.post('/joint-vaults/:vaultId/settlements', asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  const { vaultId } = req.params;
  const body = req.body || {};

  try {
    const { settlement, idempotent } = await vaultBackendService.recordVaultSettlement(
      vaultId,
      { id: auth.userId, name: auth.name, isGuest: auth.isGuest },
      {
        toUid: body.toUid,
        toName: body.toName,
        amountPaise: body.amountPaise,
        date: body.date,
        notes: body.notes,
        requestId: body.requestId,
      }
    );
    if (auth.isGuest) {
      await dbService.flush();
    }
    const summary = await vaultBackendService.getVaultSummary(vaultId, auth.userId);
    res.status(idempotent ? 200 : 201).json({ settlement, summary, idempotent });
  } catch (err: any) {
    const status = err?.status || 400;
    const code = err?.code || 'SETTLEMENT_ERROR';
    const msg = err instanceof Error ? err.message : 'Failed to record settlement';
    res.status(status).json({ error: msg, code });
  }
}));

vaultRouter.post('/joint-vaults/:vaultId/withdrawals', asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  const { vaultId } = req.params;
  const body = req.body || {};

  try {
    const { request: withdrawalRequest, idempotent } = await vaultBackendService.createWithdrawalRequest(
      vaultId,
      { id: auth.userId, name: auth.name, isGuest: auth.isGuest },
      {
        amountPaise: body.amountPaise,
        reason: body.reason,
        requestId: body.requestId,
      }
    );
    if (auth.isGuest) {
      await dbService.flush();
    }
    const summary = await vaultBackendService.getVaultSummary(vaultId, auth.userId);
    res.status(idempotent ? 200 : 201).json({ withdrawalRequest, summary, idempotent });
  } catch (err: any) {
    const status = err?.status || 400;
    const code = err?.code || 'WITHDRAWAL_ERROR';
    const msg = err instanceof Error ? err.message : 'Failed to create withdrawal request';
    res.status(status).json({ error: msg, code });
  }
}));

vaultRouter.post('/joint-vaults/:vaultId/withdrawals/:requestId/approve', asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  const { vaultId, requestId } = req.params;
  const body = req.body || {};

  try {
    const { request: withdrawalRequest, idempotent } = await vaultBackendService.approveWithdrawalRequest(
      vaultId,
      requestId,
      { id: auth.userId, name: auth.name, isGuest: auth.isGuest },
      { requestId: body.requestId }
    );
    if (auth.isGuest) {
      await dbService.flush();
    }
    const summary = await vaultBackendService.getVaultSummary(vaultId, auth.userId);
    res.json({ withdrawalRequest, summary, idempotent });
  } catch (err: any) {
    const status = err?.status || 400;
    const code = err?.code || 'WITHDRAWAL_ERROR';
    const msg = err instanceof Error ? err.message : 'Failed to approve withdrawal request';
    res.status(status).json({ error: msg, code });
  }
}));

vaultRouter.post('/joint-vaults/:vaultId/withdrawals/:requestId/reject', asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  const { vaultId, requestId } = req.params;
  const body = req.body || {};

  try {
    const withdrawalRequest = await vaultBackendService.rejectWithdrawalRequest(
      vaultId,
      requestId,
      { id: auth.userId, name: auth.name, isGuest: auth.isGuest },
      { reason: body.reason }
    );
    if (auth.isGuest) {
      await dbService.flush();
    }
    const summary = await vaultBackendService.getVaultSummary(vaultId, auth.userId);
    res.json({ withdrawalRequest, summary });
  } catch (err: any) {
    const status = err?.status || 400;
    const code = err?.code || 'WITHDRAWAL_ERROR';
    const msg = err instanceof Error ? err.message : 'Failed to reject withdrawal request';
    res.status(status).json({ error: msg, code });
  }
}));

vaultRouter.post('/joint-vaults/:vaultId/withdrawals/:requestId/cancel', asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  const { vaultId, requestId } = req.params;

  try {
    const withdrawalRequest = await vaultBackendService.cancelWithdrawalRequest(
      vaultId,
      requestId,
      { id: auth.userId, name: auth.name, isGuest: auth.isGuest }
    );
    if (auth.isGuest) {
      await dbService.flush();
    }
    const summary = await vaultBackendService.getVaultSummary(vaultId, auth.userId);
    res.json({ withdrawalRequest, summary });
  } catch (err: any) {
    const status = err?.status || 400;
    const code = err?.code || 'WITHDRAWAL_ERROR';
    const msg = err instanceof Error ? err.message : 'Failed to cancel withdrawal request';
    res.status(status).json({ error: msg, code });
  }
}));

vaultRouter.patch('/joint-vaults/:vaultId/ratio', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const { vaultId } = req.params;
  const { targetRatio } = req.body || {};

  try {
    const vault = dbService.updateVaultRatio(vaultId, userId, targetRatio);
    await dbService.flush();
    const summary = dbService.getVaultSummary(vaultId, userId);
    res.json(summary || vault);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to update target ratio';
    res.status(400).json({ error: msg });
  }
}));

vaultRouter.post('/joint-vaults/:vaultId/leave', asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  const { vaultId } = req.params;

  try {
    const result = await vaultBackendService.leaveVault(vaultId, {
      id: auth.userId,
      email: auth.email,
      name: auth.name,
      isGuest: auth.isGuest,
    });
    if (auth.isGuest) {
      await dbService.flush();
    }
    res.json(result);
  } catch (err: any) {
    const status = err?.status || (err?.code === 'LAST_MEMBER_MUST_ARCHIVE' ? 409 : 400);
    const code = err?.code || (status === 409 ? 'LAST_MEMBER_MUST_ARCHIVE' : 'VAULT_ERROR');
    const msg = err instanceof Error ? err.message : 'Failed to leave vault';
    res.status(status).json({ error: msg, code });
  }
}));

vaultRouter.post('/joint-vaults/:vaultId/archive', asyncHandler(async (req: Request, res: Response) => {
  const auth = getAuth(req);
  const { vaultId } = req.params;

  try {
    const vault = await vaultBackendService.archiveVault(vaultId, {
      id: auth.userId,
      email: auth.email,
      name: auth.name,
      isGuest: auth.isGuest,
    });
    if (auth.isGuest) {
      await dbService.flush();
    }
    res.json({ success: true, vault });
  } catch (err: any) {
    const status = err?.status || 400;
    const code = err?.code || 'VAULT_ERROR';
    const msg = err instanceof Error ? err.message : 'Failed to archive vault';
    res.status(status).json({ error: msg, code });
  }
}));


