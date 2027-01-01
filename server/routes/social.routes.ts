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

export const socialRouter = Router();

// ----------------------------------------------------
// Phase 6 — Social, Friends, Squads, Timer, Chat & Notifications
// ----------------------------------------------------
socialRouter.get('/social/overview', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const db = dbService.getRawDatabase();
  const friends = socialService.getFriendsOverview(db, userId);
  const squads = socialService.getUserSquadsOverview(db, userId);
  const privacy = socialService.getUserPrivacy(db, userId);
  const acceptedFriendIds = new Set(friends.friends.map((f) => f.userId));
  const mySquadIds = new Set(squads.squads.map((s) => s.id));
  const roomInvitations = (db.roomInvitations || []).filter(
    (r) => r.recipientId === userId && r.status === 'pending' && r.expiresAt > Date.now()
  );
  const notifications = (db.socialNotifications || []).filter((n) => n.userId === userId).slice(0, 30);
  const activities = (db.socialActivities || [])
    .filter((a) => {
      if (socialService.isBlockedBetween(db, userId, a.actorId)) return false;
      if (a.actorId === userId) return true;
      if (a.visibility === 'private') return false;
      if (a.squadId) return mySquadIds.has(a.squadId);
      return acceptedFriendIds.has(a.actorId);
    })
    .slice(0, 30);
  const activeSessions = (db.groupSessions || []).filter((s) => {
    if (s.status !== 'scheduled' && s.status !== 'running' && s.status !== 'paused') {
      return false;
    }
    if (socialService.isBlockedBetween(db, userId, s.hostId)) return false;
    if (s.squadId) {
      return mySquadIds.has(s.squadId);
    }
    if (s.hostId === userId) return true;
    if (Array.isArray(s.participantIds) && s.participantIds.includes(userId)) return true;
    return acceptedFriendIds.has(s.hostId);
  });
  res.json({
    ...friends,
    ...squads,
    privacy,
    roomInvitations,
    notifications,
    activities,
    activeSessions,
  });
});

socialRouter.get('/social/users/search', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const page = Number(req.query.page || 1);
  const limit = Number(req.query.limit || 10);
  res.json(socialService.searchSocialUsers(dbService.getRawDatabase(), userId, q, page, limit));
});

socialRouter.post('/social/friends/request', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  try {
    const f = socialService.sendFriendRequest(dbService.getRawDatabase(), userId, String(req.body?.recipientId || ''));
    await dbService.save();
    res.json(f);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to send friend request' });
  }
}));

socialRouter.post('/social/friends/:id/respond', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const action = req.body?.action;
  if (!['accept', 'reject', 'cancel', 'remove'].includes(action)) {
    res.status(400).json({ error: 'Invalid friend response action' });
    return;
  }
  try {
    const f = socialService.respondFriendRequest(dbService.getRawDatabase(), userId, String(req.params.id), action);
    await dbService.save();
    res.json(f);
  } catch (err: any) {
    res.status(403).json({ error: err?.message || 'Unauthorized' });
  }
}));

socialRouter.post('/social/users/:id/block', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  try {
    const blk = socialService.blockSocialUser(dbService.getRawDatabase(), userId, String(req.params.id));
    await dbService.save();
    res.json(blk);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to block user' });
  }
}));

socialRouter.post('/social/users/:id/report', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  try {
    const rep = socialService.reportSocialUser(dbService.getRawDatabase(), userId, String(req.params.id), String(req.body?.reason || ''));
    await dbService.save();
    res.json(rep);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to report user' });
  }
}));

socialRouter.put('/social/privacy', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const next = socialService.updateUserPrivacy(dbService.getRawDatabase(), userId, req.body || {});
    await dbService.save();
    res.json(next);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to update privacy settings' });
  }
}));

socialRouter.post('/social/squads', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  try {
    const squad = socialService.createSocialSquad(dbService.getRawDatabase(), userId, req.body || {});
    await dbService.save();
    res.json(squad);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to create squad' });
  }
}));

socialRouter.post('/social/squads/:id/invite', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  try {
    const inv = socialService.inviteToSocialSquad(
      dbService.getRawDatabase(),
      userId,
      String(req.params.id),
      String(req.body?.recipientId || '')
    );
    await dbService.save();
    res.json(inv);
  } catch (err: any) {
    res.status(403).json({ error: err?.message || 'Unable to invite to squad' });
  }
}));

socialRouter.post('/social/squad-invitations/:id/respond', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const action = req.body?.action;
  if (action !== 'accept' && action !== 'reject') {
    res.status(400).json({ error: 'Invalid action' });
    return;
  }
  try {
    const out = socialService.respondSquadInvitation(dbService.getRawDatabase(), userId, String(req.params.id), action);
    await dbService.save();
    res.json(out);
  } catch (err: any) {
    res.status(403).json({ error: err?.message || 'Unable to respond to squad invitation' });
  }
}));

socialRouter.post('/social/squads/:id/members', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const { targetUserId, action } = req.body || {};
  if (!['remove', 'promote', 'demote', 'transfer_ownership', 'leave'].includes(action)) {
    res.status(400).json({ error: 'Invalid member action' });
    return;
  }
  try {
    const squad = socialService.manageSocialSquadMember(
      dbService.getRawDatabase(),
      userId,
      String(req.params.id),
      String(targetUserId || userId),
      action
    );
    await dbService.save();
    res.json(squad);
  } catch (err: any) {
    res.status(403).json({ error: err?.message || 'Unauthorized' });
  }
}));

socialRouter.delete('/social/squads/:id', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  try {
    const deleted = socialService.deleteSocialSquad(dbService.getRawDatabase(), userId, String(req.params.id));
    await dbService.save();
    res.json({ success: deleted });
  } catch (err: any) {
    res.status(403).json({ error: err?.message || 'Unauthorized' });
  }
}));

socialRouter.get('/social/squads/:id/challenges', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  try {
    const list = socialService.getSquadWeeklyChallenges(dbService.getRawDatabase(), userId, String(req.params.id));
    res.json({ challenges: list });
  } catch (err: any) {
    res.status(403).json({ error: err?.message || 'Unauthorized' });
  }
});

socialRouter.post('/social/room-invitations', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  try {
    const inv = socialService.sendRoomInvitation(dbService.getRawDatabase(), userId, req.body || {});
    await dbService.save();
    res.json(inv);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to send room invite' });
  }
}));

socialRouter.post('/social/room-invitations/:id/respond', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const action = req.body?.action;
  if (action !== 'accept' && action !== 'reject') {
    res.status(400).json({ error: 'Invalid action' });
    return;
  }
  try {
    const inv = socialService.respondRoomInvitation(dbService.getRawDatabase(), userId, String(req.params.id), action);
    await dbService.save();
    res.json(inv);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to respond to room invite' });
  }
}));

socialRouter.post('/social/sessions', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  try {
    const sess = socialService.createGroupStudySession(dbService.getRawDatabase(), userId, req.body || {});
    await dbService.save();
    res.json(sess);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to create group session' });
  }
}));

socialRouter.post('/social/sessions/:id/transition', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const action = req.body?.action;
  if (!['start', 'pause', 'resume', 'end', 'join'].includes(action)) {
    res.status(400).json({ error: 'Invalid session action' });
    return;
  }
  try {
    const sess = socialService.transitionGroupStudySession(dbService.getRawDatabase(), userId, String(req.params.id), action);
    await dbService.save();
    res.json(sess);
  } catch (err: any) {
    res.status(403).json({ error: err?.message || 'Unable to update session' });
  }
}));

socialRouter.get('/social/chat', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  try {
    const messages = socialService.getChatMessages(dbService.getRawDatabase(), userId, {
      squadId: typeof req.query.squadId === 'string' ? req.query.squadId : undefined,
      roomId: typeof req.query.roomId === 'string' ? req.query.roomId : undefined,
      limit: Number(req.query.limit || 25),
      before: req.query.before ? Number(req.query.before) : undefined,
    });
    res.json({ messages });
  } catch (err: any) {
    res.status(403).json({ error: err?.message || 'Unauthorized' });
  }
});

socialRouter.post('/social/chat', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  try {
    const msg = socialService.sendChatMessage(dbService.getRawDatabase(), userId, req.body || {});
    await dbService.save();
    res.json(msg);
  } catch (err: any) {
    const status = String(err?.message || '').includes('Rate limit') ? 429 : 400;
    res.status(status).json({ error: err?.message || 'Unable to send message' });
  }
}));

socialRouter.post('/social/chat/:id/react', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  try {
    const msg = socialService.reactToChatMessage(dbService.getRawDatabase(), userId, String(req.params.id), String(req.body?.emoji || ''));
    await dbService.save();
    res.json(msg);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to react' });
  }
}));

socialRouter.delete('/social/chat/:id', asyncHandler(async (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  try {
    const msg = socialService.deleteChatMessage(dbService.getRawDatabase(), userId, String(req.params.id));
    await dbService.save();
    res.json(msg);
  } catch (err: any) {
    res.status(403).json({ error: err?.message || 'Unauthorized' });
  }
}));

socialRouter.post('/social/notifications/:id/read', asyncHandler(async (req: Request, res: Response) => {
  try {
    const { userId } = getAuth(req);
    const db = dbService.getRawDatabase();
    const n = (db.socialNotifications || []).find((x) => x.id === req.params.id && x.userId === userId);
    if (n) {
      n.read = true;
      await dbService.save();
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to mark notification read' });
  }
}));

