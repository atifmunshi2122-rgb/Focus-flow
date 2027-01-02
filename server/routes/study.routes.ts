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

export const studyRouter = Router();

// ----------------------------------------------------
// STUDY MANAGEMENT (NEXTSTUDY INTEGRATION)
// ----------------------------------------------------
studyRouter.get('/study/tiers', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const tiers = dbService.getStudyTiers(userId);
  res.json(tiers);
});

studyRouter.post('/study/tiers', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const name = parseNonEmptyString(body.name, 128);
  if (!name) {
    res.status(400).json({ error: 'Tier name is required (max 128 chars)' });
    return;
  }
  const shortTitle = parseNonEmptyString(body.shortTitle, 64) || name.slice(0, 24);
  const description = parseOptionalString(body.description, 256) || '';
  try {
    const tier = dbService.saveStudyTier(userId, {
      id: parseOptionalString(body.id, 128) || undefined,
      name,
      shortTitle,
      description,
    });
    await dbService.flush();
    res.json(tier);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Forbidden')) {
      res.status(403).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

studyRouter.delete('/study/tiers/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = getAuth(req);
    const success = dbService.deleteStudyTier(userId, req.params.id);
    if (!success) {
      res.status(404).json({ error: 'Tier not found' });
      return;
    }
    await dbService.flush();
    res.json({ success: true, message: 'Tier deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

studyRouter.delete('/study/all', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = getAuth(req);
    dbService.clearStudyData(userId);
    await dbService.flush();
    res.json({ success: true, message: 'All study subjects and topics cleared' });
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

studyRouter.get('/study/subjects', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const subjects = dbService.getStudySubjects(userId);
  res.json(subjects);
});

studyRouter.post('/study/subjects', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const code = parseNonEmptyString(body.code, 64);
  if (!code || !/^[A-Za-z0-9_-]+$/.test(code)) {
    res.status(400).json({ error: 'Valid subject code is required (alphanumeric, underscore, hyphen, max 64 chars)' });
    return;
  }
  const name = parseNonEmptyString(body.name, 256);
  if (!name) {
    res.status(400).json({ error: 'Subject name is required and must not exceed 256 characters' });
    return;
  }
  const tierId = parseOptionalString(body.tierId, 64) || 'custom';
  const semesterOrDomain = parseOptionalString(body.semesterOrDomain, 128) || undefined;
  const targetExam = parseOptionalString(body.targetExam, 128) || undefined;
  const color = parseOptionalString(body.color, 32) || '#3b82f6';

  try {
    const subject = dbService.saveStudySubject(userId, {
      id: parseOptionalString(body.id, 128) || undefined,
      code,
      name,
      tierId,
      semesterOrDomain,
      targetExam,
      color,
      totalSubtopics: parseNonNegativeInt(body.totalSubtopics, 10000) ?? 0,
      completedSubtopics: parseNonNegativeInt(body.completedSubtopics, 10000) ?? 0,
    });
    await dbService.flush();
    res.json(subject);
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

studyRouter.delete('/study/subjects/:code', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  try {
    const result = dbService.deleteStudySubject(userId, req.params.code);
    if (!result.success) {
      res.status(404).json({ error: 'Subject not found' });
      return;
    }
    await dbService.flush();
    res.json({
      success: true,
      deletedCount: result.deletedCount,
      subjectCode: result.subjectCode,
      message: 'Subject and associated topics deleted',
    });
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

studyRouter.post('/study/cleanup-overview-import', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  try {
    const result = dbService.cleanupOverviewImportData(userId);
    await dbService.flush();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Failed to clean overview data' });
  }
}));

studyRouter.post('/study/undo-import-session', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const { sessionId, force } = (req.body && typeof req.body === 'object' ? req.body : {}) as { sessionId?: string; force?: boolean };
  if (!sessionId) {
    return res.status(400).json({ error: 'sessionId is required' });
  }
  try {
    const result = dbService.undoImportSession(userId, sessionId, Boolean(force));
    await dbService.flush();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Failed to undo import session' });
  }
}));

studyRouter.get('/study/topics', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const subjectCode = typeof req.query.subjectCode === 'string' ? req.query.subjectCode : undefined;
  const topics = dbService.getStudyTopics(userId, subjectCode);
  res.json(topics);
});

studyRouter.post('/study/topics', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const topicId = parseOptionalString(body.id, 128) || undefined;
  const existingTopic = topicId
    ? dbService.getStudyTopics(userId).find((t) => t.id === topicId)
    : undefined;

  const subjectCode = existingTopic
    ? existingTopic.subjectCode
    : parseNonEmptyString(body.subjectCode, 64);
  if (!subjectCode) {
    res.status(400).json({ error: 'subjectCode is required' });
    return;
  }
  const unit = body.unit !== undefined ? parseNonEmptyString(body.unit, 128) : existingTopic?.unit;
  if (!unit) {
    res.status(400).json({ error: 'unit is required (max 128 characters)' });
    return;
  }
  const subtopic = body.subtopic !== undefined ? parseNonEmptyString(body.subtopic, 256) : existingTopic?.subtopic;
  if (!subtopic) {
    res.status(400).json({ error: 'subtopic is required (max 256 characters)' });
    return;
  }
  const topic = body.topic !== undefined ? (parseOptionalString(body.topic, 256) || unit) : (existingTopic?.topic || unit);
  const priority =
    (body.priority ? parseEnum(body.priority, ALLOWED_STUDY_PRIORITIES) : existingTopic?.priority || 'Medium') || 'Medium';
  const notes = body.notes !== undefined ? (parseOptionalString(body.notes, 2000) || '') : existingTopic?.notes;
  const rowIndex = body.rowIndex !== undefined ? (parseNonNegativeInt(body.rowIndex, 100000) ?? 0) : existingTopic?.rowIndex;

  try {
    const topicRecord = dbService.saveStudyTopic(userId, {
      id: topicId,
      subjectCode,
      unit,
      topic,
      subtopic,
      priority,
      theory: body.theory !== undefined ? Boolean(body.theory) : existingTopic?.theory,
      practice: body.practice !== undefined ? Boolean(body.practice) : existingTopic?.practice,
      pyq: body.pyq !== undefined ? Boolean(body.pyq) : existingTopic?.pyq,
      revisionCount:
        body.revisionCount !== undefined
          ? (parseNonNegativeInt(body.revisionCount, 1000) ?? 0)
          : existingTopic?.revisionCount,
      notes,
      rowIndex,
    });
    await dbService.flush();
    const justCompletedChapter = Boolean(topicRecord.theory) && !existingTopic?.theory;
    if (justCompletedChapter) {
      void smartNotificationService
        .dispatchNotification({
          ownerUid: userId,
          category: 'study',
          eventType: 'study_chapter_completed',
          title: 'Chapter Completed',
          body: `You completed ${topicRecord.subtopic} (${topicRecord.subjectCode}).`,
          severity: 'success',
          targetTab: 'study',
          targetSubId: topicRecord.subjectCode,
          idempotencyKey: `study_ch:${topicRecord.id}:done`,
          bypassSelfGuard: true,
        })
        .catch(() => {});

      const subjectTopics = dbService.getStudyTopics(userId, topicRecord.subjectCode);
      if (subjectTopics.length > 0) {
        const doneCount = subjectTopics.filter((t) => Boolean(t.theory)).length;
        const pct = Math.floor((doneCount / subjectTopics.length) * 100);
        for (const threshold of [25, 50, 75, 100] as const) {
          if (pct >= threshold) {
            void smartNotificationService
              .dispatchNotification({
                ownerUid: userId,
                category: 'study',
                eventType: `study_syllabus_${threshold}`,
                title:
                  threshold === 100
                    ? `100% Syllabus Completed — ${topicRecord.subjectCode}!`
                    : `${threshold}% Syllabus Milestone — ${topicRecord.subjectCode}`,
                body:
                  threshold === 100
                    ? `Congratulations! You finished 100% of your syllabus for ${topicRecord.subjectCode} (${doneCount}/${subjectTopics.length} topics).`
                    : `Great momentum! You reached ${threshold}% completion in ${topicRecord.subjectCode} (${doneCount}/${subjectTopics.length} topics).`,
                highlightValue: `${threshold}% Complete`,
                severity: 'success',
                targetTab: 'study',
                targetSubId: topicRecord.subjectCode,
                idempotencyKey: `study_syllabus_ms:${topicRecord.subjectCode}:${threshold}`,
                bypassSelfGuard: true,
              })
              .catch(() => {});
          }
        }
      }
    }
    res.json(topicRecord);
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

studyRouter.delete('/study/topics/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = getAuth(req);
    const success = dbService.deleteStudyTopic(userId, req.params.id);
    if (!success) {
      res.status(404).json({ error: 'Topic not found' });
      return;
    }
    await dbService.flush();
    res.json({ success: true, message: 'Topic deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

studyRouter.get('/study/revisions', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const revisions = dbService.getStudyRevisions(userId);
  res.json(revisions);
});

studyRouter.post('/study/revisions', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const topicId = parseNonEmptyString(body.topicId, 128);
  if (!topicId) {
    res.status(400).json({ error: 'topicId is required' });
    return;
  }
  const subjectCode = parseNonEmptyString(body.subjectCode, 64);
  if (!subjectCode) {
    res.status(400).json({ error: 'subjectCode is required' });
    return;
  }
  const topicTitle = parseNonEmptyString(body.topicTitle, 256);
  if (!topicTitle) {
    res.status(400).json({ error: 'topicTitle is required' });
    return;
  }
  const lastStudiedAt = parseIsoDate(body.lastStudiedAt) || getTodayDateString(DEFAULT_TIMEZONE);
  const nextRevisionAt = parseIsoDate(body.nextRevisionAt) || lastStudiedAt;
  const difficulty = (body.difficulty ? parseEnum(body.difficulty, ALLOWED_REVISION_DIFFICULTIES) : 'medium') || 'medium';
  const status = (body.status ? parseEnum(body.status, ALLOWED_REVISION_STATUSES) : 'scheduled') || 'scheduled';
  const intervalDays = parsePositiveInt(body.intervalDays, 1, 365) || 1;
  const repetition = parseNonNegativeInt(body.repetition, 100) || 0;
  const notes = parseOptionalString(body.notes, 2000) || undefined;

  try {
    const revision = dbService.saveStudyRevision(userId, {
      id: parseOptionalString(body.id, 128) || undefined,
      topicId,
      subjectCode,
      topicTitle,
      lastStudiedAt,
      nextRevisionAt,
      intervalDays,
      repetition,
      difficulty,
      status,
      notes,
    });
    await dbService.flush();
    res.json(revision);
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

studyRouter.post('/study/revisions/:id/recall', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const difficulty = req.body.difficulty as 'easy' | 'medium' | 'hard';
  if (!difficulty || !['easy', 'medium', 'hard'].includes(difficulty)) {
    res.status(400).json({ error: 'Invalid difficulty. Must be easy, medium, or hard' });
    return;
  }
  try {
    const updated = dbService.recordStudyRecall(userId, req.params.id, difficulty);
    if (!updated) {
      res.status(404).json({ error: 'Revision not found' });
      return;
    }
    await dbService.flush();
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

studyRouter.delete('/study/revisions/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = getAuth(req);
    const success = dbService.deleteStudyRevision(userId, req.params.id);
    if (!success) {
      res.status(404).json({ error: 'Revision not found' });
      return;
    }
    await dbService.flush();
    res.json({ success: true, message: 'Revision deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

studyRouter.get('/study/mistakes', (req: Request, res: Response) => {
  const { userId } = getAuth(req);
  const mistakes = dbService.getStudyMistakes(userId);
  res.json(mistakes);
});

studyRouter.post('/study/mistakes', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const { userId } = getAuth(req);
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const subjectCode = parseNonEmptyString(body.subjectCode, 64);
  if (!subjectCode) {
    res.status(400).json({ error: 'subjectCode is required' });
    return;
  }
  const topic = parseNonEmptyString(body.topic, 256);
  if (!topic) {
    res.status(400).json({ error: 'topic is required' });
    return;
  }
  const trap = parseNonEmptyString(body.trap, 1024);
  if (!trap) {
    res.status(400).json({ error: 'trap (what went wrong) is required' });
    return;
  }
  const goldenRule = parseNonEmptyString(body.goldenRule, 1024);
  if (!goldenRule) {
    res.status(400).json({ error: 'goldenRule (corrective takeaway) is required' });
    return;
  }
  const date = parseIsoDate(body.date) || getTodayDateString(DEFAULT_TIMEZONE);
  const severity = (body.severity ? parseEnum(body.severity, ALLOWED_MISTAKE_SEVERITIES) : 'Medium') || 'Medium';
  const source = parseOptionalString(body.source, 128) || 'Mock / PYQ';
  const rootCause = parseOptionalString(body.rootCause, 1024) || '';
  const subjectName = parseOptionalString(body.subjectName, 128) || undefined;

  try {
    const mistake = dbService.saveStudyMistake(userId, {
      id: parseOptionalString(body.id, 128) || undefined,
      date,
      subjectCode,
      subjectName,
      topic,
      source,
      severity,
      trap,
      rootCause,
      goldenRule,
      resolved: Boolean(body.resolved),
    });
    await dbService.flush();
    res.json(mistake);
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

studyRouter.delete('/study/mistakes/:id', asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = getAuth(req);
    const success = dbService.deleteStudyMistake(userId, req.params.id);
    if (!success) {
      res.status(404).json({ error: 'Mistake not found' });
      return;
    }
    await dbService.flush();
    res.json({ success: true, message: 'Mistake deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

// -------------------------------------------------------------
// 1. Skill Tree Nodes
// -------------------------------------------------------------
studyRouter.get('/skill-nodes', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const nodes = await v18StorageService.getSkillNodes(auth.userId);
    res.json(nodes);
  } catch {
    res.status(500).json({ error: 'Failed to retrieve skill nodes' });
  }
}));

studyRouter.get('/skill-nodes/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const node = await v18StorageService.getSkillNode(auth.userId, req.params.id);
    if (!node) {
      res.status(404).json({ error: 'Skill node not found', code: 'NOT_FOUND' });
      return;
    }
    res.json(node);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Failed to retrieve skill node' });
  }
}));

studyRouter.post('/skill-nodes', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  const body = req.body || {};
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 128) : '';
  if (!title) {
    res.status(400).json({ error: 'title is required and must be a non-empty string' });
    return;
  }
  const allowedStatuses = ['locked', 'available', 'in_progress', 'completed'];
  const status = allowedStatuses.includes(body.status) ? body.status : 'available';
  const tier = typeof body.tier === 'number' && body.tier >= 1 && body.tier <= 10 ? Math.floor(body.tier) : 1;
  const xpPoints = typeof body.xpPoints === 'number' && body.xpPoints >= 0 ? Math.floor(body.xpPoints) : 10;

  const recordId = typeof body.id === 'string' && body.id ? body.id.slice(0, 128) : `sn_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;

  const node: SkillNode = {
    id: recordId,
    userId: auth.userId,
    trackId: typeof body.trackId === 'string' ? body.trackId.slice(0, 128) : 'default',
    title,
    description: typeof body.description === 'string' ? body.description.slice(0, 1000) : '',
    tier,
    prerequisites: Array.isArray(body.prerequisites) ? body.prerequisites.filter((p: unknown) => typeof p === 'string').slice(0, 20) : [],
    status,
    category: typeof body.category === 'string' ? body.category.slice(0, 64) : 'General',
    xpPoints,
    completedAt: body.completedAt ? String(body.completedAt) : null,
    notes: typeof body.notes === 'string' ? body.notes.slice(0, 2000) : undefined,
    icon: typeof body.icon === 'string' ? body.icon.slice(0, 64) : undefined,
    tags: Array.isArray(body.tags) ? body.tags.filter((t: unknown) => typeof t === 'string').slice(0, 10) : undefined,
  };

  try {
    const saved = await v18StorageService.saveSkillNode(auth.userId, node);
    await dbService.flush();
    res.status(201).json(saved);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

studyRouter.put('/skill-nodes/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const updated = await v18StorageService.updateSkillNode(auth.userId, req.params.id, req.body || {});
    await dbService.flush();
    res.json(updated);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof StorageNotFoundError) {
      res.status(404).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Failed to update skill node' });
  }
}));

studyRouter.delete('/skill-nodes/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const success = await v18StorageService.deleteSkillNode(auth.userId, req.params.id);
    await dbService.flush();
    if (!success) {
      res.status(404).json({ error: 'Skill node not found', code: 'NOT_FOUND' });
      return;
    }
    res.json({ success: true });
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

// -------------------------------------------------------------
// 2. Whiteboard Rough-Work Drawings
// -------------------------------------------------------------
studyRouter.get('/whiteboard', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const drawings = await v18StorageService.getWhiteboardDrawings(auth.userId);
    res.json(drawings);
  } catch {
    res.status(500).json({ error: 'Failed to retrieve whiteboard drawings' });
  }
}));

studyRouter.get('/whiteboard/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const drawing = await v18StorageService.getWhiteboardDrawing(auth.userId, req.params.id);
    if (!drawing) {
      res.status(404).json({ error: 'Whiteboard drawing not found', code: 'NOT_FOUND' });
      return;
    }
    res.json(drawing);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Failed to retrieve whiteboard drawing' });
  }
}));

studyRouter.post('/whiteboard', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  const body = req.body || {};
  const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl.trim() : '';

  const isDataUrl =
    /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(dataUrl) &&
    dataUrl.length <= 2 * 1024 * 1024;

  if (!isDataUrl) {
    res.status(400).json({
      error: 'Invalid whiteboard dataUrl: must be a valid base64 image data URL under 2MB',
      code: 'INVALID_PAYLOAD',
    });
    return;
  }

  const recordId = typeof body.id === 'string' && body.id ? body.id.slice(0, 128) : `wb_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;

  const drawing: WhiteboardDrawing = {
    id: recordId,
    userId: auth.userId,
    title: typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 128) : 'Rough Sketch',
    dataUrl,
    sizeBytes: typeof body.sizeBytes === 'number' && body.sizeBytes > 0 ? body.sizeBytes : dataUrl.length,
    width: typeof body.width === 'number' && body.width > 0 && body.width <= 4096 ? body.width : 800,
    height: typeof body.height === 'number' && body.height > 0 && body.height <= 4096 ? body.height : 600,
    topicId: typeof body.topicId === 'string' ? body.topicId.slice(0, 128) : undefined,
    topicTitle: typeof body.topicTitle === 'string' ? body.topicTitle.slice(0, 128) : undefined,
    createdAt: typeof body.createdAt === 'string' ? body.createdAt : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  try {
    const saved = await v18StorageService.saveWhiteboardDrawing(auth.userId, drawing);
    await dbService.flush();
    res.status(201).json(saved);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

studyRouter.put('/whiteboard/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const updated = await v18StorageService.updateWhiteboardDrawing(auth.userId, req.params.id, req.body || {});
    await dbService.flush();
    res.json(updated);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof StorageNotFoundError) {
      res.status(404).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Failed to update whiteboard drawing' });
  }
}));

studyRouter.delete('/whiteboard/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const success = await v18StorageService.deleteWhiteboardDrawing(auth.userId, req.params.id);
    await dbService.flush();
    if (!success) {
      res.status(404).json({ error: 'Whiteboard drawing not found', code: 'NOT_FOUND' });
      return;
    }
    res.json({ success: true });
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

// -------------------------------------------------------------
// 3. Exam Hall Simulator Sessions
// -------------------------------------------------------------
studyRouter.get('/exam-simulations', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const sims = await v18StorageService.getExamSimulations(auth.userId);
    res.json(sims);
  } catch {
    res.status(500).json({ error: 'Failed to retrieve exam simulations' });
  }
}));

studyRouter.get('/exam-simulations/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const sim = await v18StorageService.getExamSimulation(auth.userId, req.params.id);
    if (!sim) {
      res.status(404).json({ error: 'Exam simulation not found', code: 'NOT_FOUND' });
      return;
    }
    res.json(sim);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Failed to retrieve exam simulation' });
  }
}));

studyRouter.post('/exam-simulations', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  const body = req.body || {};
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 128) : '';
  if (!title) {
    res.status(400).json({ error: 'title is required and must be a non-empty string' });
    return;
  }
  const totalDurationMinutes = typeof body.totalDurationMinutes === 'number' && body.totalDurationMinutes > 0
    ? Math.min(body.totalDurationMinutes, 1440)
    : 180;
  const allowedStatuses = ['idle', 'running', 'paused', 'completed', 'in_progress'];
  const status = allowedStatuses.includes(body.status) ? body.status : 'idle';

  const recordId = typeof body.id === 'string' && body.id ? body.id.slice(0, 128) : `sim_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;

  const sim: ExamSimulationState = {
    id: recordId,
    title,
    totalDurationMinutes,
    sections: Array.isArray(body.sections) ? body.sections.slice(0, 20) : [],
    currentSectionIndex: typeof body.currentSectionIndex === 'number' ? Math.max(0, body.currentSectionIndex) : 0,
    status,
    sectionElapsedSeconds: typeof body.sectionElapsedSeconds === 'object' && body.sectionElapsedSeconds !== null ? body.sectionElapsedSeconds : {},
    totalElapsedSeconds: typeof body.totalElapsedSeconds === 'number' ? Math.max(0, body.totalElapsedSeconds) : 0,
    startedAt: typeof body.startedAt === 'string' ? body.startedAt : undefined,
    completedAt: typeof body.completedAt === 'string' ? body.completedAt : undefined,
  };

  try {
    const saved = await v18StorageService.saveExamSimulation(auth.userId, sim);
    await dbService.flush();
    res.status(201).json(saved);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

studyRouter.put('/exam-simulations/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const updated = await v18StorageService.updateExamSimulation(auth.userId, req.params.id, req.body || {});
    await dbService.flush();
    res.json(updated);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof StorageNotFoundError) {
      res.status(404).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Failed to update exam simulation' });
  }
}));

studyRouter.delete('/exam-simulations/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const success = await v18StorageService.deleteExamSimulation(auth.userId, req.params.id);
    await dbService.flush();
    if (!success) {
      res.status(404).json({ error: 'Exam simulation not found', code: 'NOT_FOUND' });
      return;
    }
    res.json({ success: true });
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

// -------------------------------------------------------------
// 4. Decision Journal
// -------------------------------------------------------------
studyRouter.get('/decisions', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const decisions = await v18StorageService.getDecisionEntries(auth.userId);
    res.json(decisions);
  } catch {
    res.status(500).json({ error: 'Failed to retrieve decision entries' });
  }
}));

studyRouter.get('/decisions/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const decision = await v18StorageService.getDecisionEntry(auth.userId, req.params.id);
    if (!decision) {
      res.status(404).json({ error: 'Decision entry not found', code: 'NOT_FOUND' });
      return;
    }
    res.json(decision);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Failed to retrieve decision entry' });
  }
}));

studyRouter.post('/decisions', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  const body = req.body || {};
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 256) : '';
  if (!title) {
    res.status(400).json({ error: 'title is required and must be a non-empty string' });
    return;
  }

  const allowedCategories = ['career', 'academic', 'financial', 'personal', 'health'];
  const category = allowedCategories.includes(body.category) ? body.category : 'personal';
  const confidenceScore = typeof body.confidenceScore === 'number' && body.confidenceScore >= 1 && body.confidenceScore <= 10
    ? Math.floor(body.confidenceScore)
    : 5;

  const recordId = typeof body.id === 'string' && body.id ? body.id.slice(0, 128) : `dec_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;

  const decision: DecisionEntry = {
    id: recordId,
    userId: auth.userId,
    title,
    category,
    rationale: typeof body.rationale === 'string' ? body.rationale.slice(0, 2000) : '',
    expectedOutcome: typeof body.expectedOutcome === 'string' ? body.expectedOutcome.slice(0, 2000) : '',
    confidenceScore,
    expectedReviewDate: typeof body.expectedReviewDate === 'string' ? body.expectedReviewDate.slice(0, 32) : getTodayDateString(DEFAULT_TIMEZONE),
    reviewIntervalDays: typeof body.reviewIntervalDays === 'number' ? body.reviewIntervalDays : 30,
    status: body.status === 'reviewed' ? 'reviewed' : 'pending_review',
    actualOutcome: typeof body.actualOutcome === 'string' ? body.actualOutcome.slice(0, 2000) : undefined,
    successRating: typeof body.successRating === 'number' ? Math.max(1, Math.min(5, Math.floor(body.successRating))) : undefined,
    reflection: typeof body.reflection === 'string' ? body.reflection.slice(0, 2000) : undefined,
    lessonsLearned: typeof body.lessonsLearned === 'string' ? body.lessonsLearned.slice(0, 2000) : undefined,
    createdAt: typeof body.createdAt === 'string' ? body.createdAt : new Date().toISOString(),
    reviewedAt: typeof body.reviewedAt === 'string' ? body.reviewedAt : undefined,
  };

  try {
    const saved = await v18StorageService.saveDecisionEntry(auth.userId, decision);
    await dbService.flush();
    res.status(201).json(saved);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

studyRouter.put('/decisions/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const updated = await v18StorageService.updateDecisionEntry(auth.userId, req.params.id, req.body || {});
    await dbService.flush();
    res.json(updated);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof StorageNotFoundError) {
      res.status(404).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Failed to update decision entry' });
  }
}));

studyRouter.delete('/decisions/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const success = await v18StorageService.deleteDecisionEntry(auth.userId, req.params.id);
    await dbService.flush();
    if (!success) {
      res.status(404).json({ error: 'Decision entry not found', code: 'NOT_FOUND' });
      return;
    }
    res.json({ success: true });
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));


// -------------------------------------------------------------
// 6. Time Capsule Letters (Date-Restricted Reflections)
// -------------------------------------------------------------
// Never trust client-controlled req.query.tz or x-timezone for lock enforcement.
function getTrustedServerToday(): string {
  return getTodayDateString(DEFAULT_TIMEZONE);
}

function isTimeCapsuleUnlockedOnServer(capsule: { unlockDate?: string }, serverToday: string): boolean {
  if (!capsule.unlockDate) return true;
  return capsule.unlockDate <= serverToday;
}

function sanitizeTimeCapsuleForResponse(capsule: TimeCapsuleLetter, serverToday: string): TimeCapsuleLetter {
  const isUnlocked = isTimeCapsuleUnlockedOnServer(capsule, serverToday);
  if (isUnlocked) {
    return {
      ...capsule,
      isUnlocked: true,
      isSealed: false,
      openedAt: capsule.openedAt || new Date().toISOString(),
    };
  }

  // Strictly redact content for locked letters; return only safe metadata
  return {
    id: capsule.id,
    userId: capsule.userId,
    title: capsule.title,
    content: '', // Redacted on server! Content never leaves server until unlock date
    unlockDate: capsule.unlockDate,
    isUnlocked: false,
    isSealed: true,
    sealedAt: capsule.sealedAt || capsule.createdAt,
    createdAt: capsule.createdAt,
    tags: capsule.tags,
  };
}

studyRouter.get('/time-capsules', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const serverToday = getTrustedServerToday();
    const capsules = await v18StorageService.getTimeCapsules(auth.userId);
    const sanitized = capsules.map((c) => sanitizeTimeCapsuleForResponse(c, serverToday));
    res.json(sanitized);
  } catch {
    res.status(500).json({ error: 'Failed to retrieve time capsules' });
  }
}));

studyRouter.get('/time-capsules/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const serverToday = getTrustedServerToday();
    const capsule = await v18StorageService.getTimeCapsule(auth.userId, req.params.id);
    if (!capsule) {
      res.status(404).json({ error: 'Time capsule not found', code: 'NOT_FOUND' });
      return;
    }
    if (capsule.userId !== auth.userId) {
      res.status(403).json({ error: 'Cross-user access forbidden', code: 'FORBIDDEN' });
      return;
    }
    res.json(sanitizeTimeCapsuleForResponse(capsule, serverToday));
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Failed to retrieve time capsule' });
  }
}));

studyRouter.post('/time-capsules', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  const body = req.body || {};
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 256) : '';
  const content = typeof body.content === 'string' ? body.content.trim().slice(0, 20000) : '';
  const rawUnlockDate = typeof body.unlockDate === 'string' ? body.unlockDate.trim() : '';

  if (!title || !content || !rawUnlockDate) {
    res.status(400).json({ error: 'title, content, and unlockDate are required' });
    return;
  }

  const unlockDate = parseIsoDate(rawUnlockDate);
  if (!unlockDate) {
    res.status(400).json({ error: 'unlockDate must be a valid YYYY-MM-DD date' });
    return;
  }

  const serverToday = getTrustedServerToday();
  // Never trust client-provided isUnlocked. Calculate strictly using trusted server time!
  const isUnlocked = isTimeCapsuleUnlockedOnServer({ unlockDate }, serverToday);

  const recordId = typeof body.id === 'string' && body.id ? body.id.slice(0, 128) : `cap_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;

  const capsule: TimeCapsuleLetter = {
    id: recordId,
    userId: auth.userId,
    title,
    content, // Stored safely in authoritative database
    unlockDate,
    isUnlocked,
    isSealed: !isUnlocked,
    sealedAt: typeof body.sealedAt === 'string' ? body.sealedAt : new Date().toISOString(),
    createdAt: typeof body.createdAt === 'string' ? body.createdAt : new Date().toISOString(),
    openedAt: isUnlocked ? (typeof body.openedAt === 'string' ? body.openedAt : new Date().toISOString()) : undefined,
    tags: Array.isArray(body.tags) ? body.tags.filter((t: unknown) => typeof t === 'string').slice(0, 10) : undefined,
  };

  try {
    const saved = await v18StorageService.saveTimeCapsule(auth.userId, capsule);
    await dbService.flush();
    // Return sanitized response: if locked, content is redacted
    res.status(201).json(sanitizeTimeCapsuleForResponse(saved, serverToday));
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

studyRouter.put('/time-capsules/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const serverToday = getTrustedServerToday();
    const existing = await v18StorageService.getTimeCapsule(auth.userId, req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Time capsule not found', code: 'NOT_FOUND' });
      return;
    }
    if (existing.userId !== auth.userId) {
      res.status(403).json({ error: 'Cross-user write forbidden', code: 'FORBIDDEN' });
      return;
    }

    const wasUnlocked = isTimeCapsuleUnlockedOnServer(existing, serverToday);
    const body = req.body || {};

    let effectiveUnlockDate = existing.unlockDate;
    if (body.unlockDate !== undefined) {
      const parsedUnlockDate = parseIsoDate(body.unlockDate);
      if (!parsedUnlockDate) {
        res.status(400).json({ error: 'unlockDate must be a valid YYYY-MM-DD date' });
        return;
      }
      if (!wasUnlocked && (parsedUnlockDate < existing.unlockDate || parsedUnlockDate <= serverToday)) {
        res.status(403).json({
          error: 'Cannot shorten or bypass unlockDate on a sealed time capsule',
          code: 'CAPSULE_SEALED',
        });
        return;
      }
      effectiveUnlockDate = parsedUnlockDate;
    }

    const isUnlocked = wasUnlocked && isTimeCapsuleUnlockedOnServer({ unlockDate: effectiveUnlockDate }, serverToday);

    const updates: Partial<TimeCapsuleLetter> = {
      unlockDate: effectiveUnlockDate,
      isUnlocked,
      isSealed: !isUnlocked,
    };
    if (typeof body.title === 'string') updates.title = body.title.trim().slice(0, 256);
    if (Array.isArray(body.tags)) updates.tags = body.tags.filter((t: unknown) => typeof t === 'string').slice(0, 10);

    // If client sent non-empty content, update it; otherwise preserve existing content
    if (typeof body.content === 'string' && body.content.trim()) {
      updates.content = body.content.trim().slice(0, 20000);
    }

    const updated = await v18StorageService.updateTimeCapsule(auth.userId, req.params.id, updates);
    await dbService.flush();
    res.json(sanitizeTimeCapsuleForResponse(updated, serverToday));
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof StorageNotFoundError) {
      res.status(404).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Failed to update time capsule' });
  }
}));

studyRouter.delete('/time-capsules/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const existing = await v18StorageService.getTimeCapsule(auth.userId, req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Time capsule not found', code: 'NOT_FOUND' });
      return;
    }
    if (existing.userId !== auth.userId) {
      res.status(403).json({ error: 'Cross-user delete forbidden', code: 'FORBIDDEN' });
      return;
    }

    const success = await v18StorageService.deleteTimeCapsule(auth.userId, req.params.id);
    await dbService.flush();
    if (!success) {
      res.status(404).json({ error: 'Time capsule not found', code: 'NOT_FOUND' });
      return;
    }
    res.json({ success: true });
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

// -------------------------------------------------------------
// 7. Life Milestones (Life-in-Weeks Grid)
// -------------------------------------------------------------
studyRouter.get('/life-milestones', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const milestones = await v18StorageService.getLifeMilestones(auth.userId);
    res.json(milestones);
  } catch {
    res.status(500).json({ error: 'Failed to retrieve life milestones' });
  }
}));

studyRouter.get('/life-milestones/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const milestone = await v18StorageService.getLifeMilestone(auth.userId, req.params.id);
    if (!milestone) {
      res.status(404).json({ error: 'Life milestone not found', code: 'NOT_FOUND' });
      return;
    }
    res.json(milestone);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Failed to retrieve life milestone' });
  }
}));

studyRouter.post('/life-milestones', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  const body = req.body || {};
  const label = typeof body.label === 'string' ? body.label.trim().slice(0, 128) : '';
  if (!label) {
    res.status(400).json({ error: 'label is required and must be a non-empty string' });
    return;
  }
  const allowedCategories = ['education', 'career', 'personal', 'health', 'target'];
  const category = allowedCategories.includes(body.category) ? body.category : 'personal';
  const age = typeof body.age === 'number' && body.age >= 0 && body.age <= 120 ? Math.floor(body.age) : 25;
  const weekIndex = typeof body.weekIndex === 'number' && body.weekIndex >= 0 ? Math.floor(body.weekIndex) : age * 52;

  const recordId = typeof body.id === 'string' && body.id ? body.id.slice(0, 128) : `m_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;

  const milestone: LifeMilestone = {
    id: recordId,
    weekIndex,
    age,
    label,
    title: typeof body.title === 'string' ? body.title.trim().slice(0, 128) : label,
    category,
    date: typeof body.date === 'string' ? body.date.slice(0, 32) : undefined,
    color: typeof body.color === 'string' ? body.color.slice(0, 32) : undefined,
  };

  try {
    const saved = await v18StorageService.saveLifeMilestone(auth.userId, milestone);
    await dbService.flush();
    res.status(201).json(saved);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

studyRouter.put('/life-milestones/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const updated = await v18StorageService.updateLifeMilestone(auth.userId, req.params.id, req.body || {});
    await dbService.flush();
    res.json(updated);
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof StorageNotFoundError) {
      res.status(404).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Failed to update life milestone' });
  }
}));

studyRouter.delete('/life-milestones/:id', asyncHandler(async (req: Request, res: Response) => {
  const auth = requireAuthUser(req, res);
  if (!auth) return;
  try {
    const success = await v18StorageService.deleteLifeMilestone(auth.userId, req.params.id);
    await dbService.flush();
    if (!success) {
      res.status(404).json({ error: 'Life milestone not found', code: 'NOT_FOUND' });
      return;
    }
    res.json({ success: true });
  } catch (err) {
    if (err instanceof StorageOwnershipError) {
      res.status(403).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: 'Database persistence failed' });
  }
}));

