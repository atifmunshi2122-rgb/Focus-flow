import { Router, Request, Response, NextFunction } from 'express';
import {
  dbService,
  Task,
  FocusSession,
  IncomeTransaction,
  ExpenseTransaction,
  RecurringExpense,
  Bill,
  SavingsGoal,
} from '../db.js';
import { vaultBackendService } from '../vaultBackendService.js';
import {
  awardAuthoritativeXP,
  getGamificationSnapshot,
  getPaginatedGamificationLeaderboard,
} from '../gamificationService.js';
import * as socialService from '../socialService.js';
import { validateAndSanitizeAvatarConfig } from '../../src/features/avatar/avatar-catalog.ts';
import type { GamificationLeaderboardCategory, XPSource } from '../../src/features/gamification/types.ts';
import { buildDefaultStudyWorkspace } from '../../src/data/studySeedData.ts';
import { AuthenticatedRequest, requireUserContext } from '../auth.js';
import { rateLimiter, sanitizeForLogging } from '../security.js';
import {
  DEFAULT_TIMEZONE,
  getTodayDateString,
  getStartOfWeek,
  getEndOfWeek,
  getStartOfMonth,
  getEndOfMonth,
  formatDateInTimezone,
} from '../dateTime.js';
import {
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
} from '../validation.js';
import {
  verifySpreadsheet,
  createMasterWorkbook,
  applyWorkbookFormatting,
  syncAllData,
  historicalResync,
  flushQueueOperations,
} from '../sheetsWorker.js';
import {
  inspectSpreadsheet,
  inspectPublicSpreadsheet,
  pullSpreadsheetTabs,
  pullPublicSpreadsheetTabs,
  SheetHubWorkerError,
} from '../universalSheetsWorker.ts';
import { isValidGoogleSpreadsheetId } from '../../src/lib/sheetHub/urlParser.ts';
import type {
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
} from '../../src/types/features15.ts';
import crypto from 'crypto';
import { v18StorageService, StorageOwnershipError, StorageNotFoundError } from '../v18StorageService.js';
import { pushSheetHubCellUpdates } from '../sheetHubWriteWorker.ts';
import { duplicateGoogleDriveFile } from '../driveWorker.ts';
import { defaultIdempotencyLedger } from '../durableIdempotencyLedger.ts';
import {
  isSpreadsheetAllowlisted,
  dispatchAppsScriptWriteback,
  AppsScriptBridgeError,
} from '../appsScriptBridgeWorker.ts';
import type { SheetsSnapshotPayload } from '../../src/lib/sheetsSpec.js';
import { googleCalendarOAuthCallbackRouter } from './googleCalendarOAuthCallback.js';
import { googleCalendarRouter } from './googleCalendarRoutes.js';
import { pushRouter } from './pushRoutes.js';
import { cronNotificationRouter } from './cronNotificationRoutes.js';
import {
  wellbeingConnectOwnerRouter,
  wellbeingConnectPublicRouter,
} from './wellbeingConnect.js';
import { getAdminFirestore, hasServiceAccountCredentials } from '../firebaseAdmin.js';

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

export const getAuth = (req: Request) => (req as AuthenticatedRequest).auth;

export const canAccess = (itemUserId: string, authUserId: string) => itemUserId === authUserId;

export function requireAuthUser(req: Request, res: Response) {
  const auth = getAuth(req);
  if (!auth || !auth.userId || auth.isGuest) {
    res.status(401).json({
      error: 'Signed-in FocusFlow authentication is required for this resource.',
      code: 'AUTH_REQUIRED',
    });
    return null;
  }
  return auth;
}

export {
  Router,
  dbService,
  vaultBackendService,
  awardAuthoritativeXP,
  getGamificationSnapshot,
  getPaginatedGamificationLeaderboard,
  socialService,
  validateAndSanitizeAvatarConfig,
  buildDefaultStudyWorkspace,
  requireUserContext,
  rateLimiter,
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
  googleCalendarOAuthCallbackRouter,
  googleCalendarRouter,
  pushRouter,
  cronNotificationRouter,
  wellbeingConnectOwnerRouter,
  wellbeingConnectPublicRouter,
  getAdminFirestore,
  hasServiceAccountCredentials,
};
export type {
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
  AuthenticatedRequest,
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
};
