import { Router, type NextFunction, type Request, type Response } from 'express';
import type { AuthenticatedRequest } from '../auth.js';
import { rateLimiter } from '../security.js';
import {
  assertGuardianDurableBackendReady,
  resolveGuardianRepository,
} from '../guardianRuntime.js';
import {
  GuardianServiceError,
  type ActorIdentity,
} from '../guardianService.js';

export const guardianRouter = Router();

function requireAuthenticatedUser(req: Request, res: Response, next: NextFunction): void {
  const auth = (req as AuthenticatedRequest).auth;
  if (!auth || auth.isGuest || auth.userId.startsWith('gst_')) {
    res.status(403).json({
      error: 'Guardian requires a signed-in FocusFlow account. Guest sessions are not permitted.',
      code: 'GUARDIAN_AUTH_REQUIRED',
    });
    return;
  }
  next();
}

function toActor(req: Request): ActorIdentity {
  const auth = (req as AuthenticatedRequest).auth;
  return {
    uid: auth.userId,
    name: auth.name || auth.email?.split('@')[0] || 'FocusFlow User',
    email: auth.email || '',
  };
}

function handleGuardianError(res: Response, err: unknown): void {
  if (err instanceof GuardianServiceError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  res.status(500).json({
    error: err instanceof Error ? err.message : 'Guardian service error',
    code: 'INTERNAL_ERROR',
  });
}

guardianRouter.use('/guardian', requireAuthenticatedUser);
guardianRouter.use('/guardian', (_req: Request, res: Response, next: NextFunction) => {
  try {
    assertGuardianDurableBackendReady();
    next();
  } catch (err) {
    handleGuardianError(res, err);
  }
});

const pairingRateLimit = rateLimiter({
  windowMs: 60_000,
  maxRequests: 25,
  message: 'Too many Guardian pairing or invitation attempts. Please wait a minute.',
});

// Workspace overview (families, memberships, devices, pending invites/pairings, audit events)
guardianRouter.get('/guardian/workspace', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const snapshot = await repo.getWorkspaceSnapshot(toActor(req));
    res.status(200).json(snapshot);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

// Family Circle endpoints
guardianRouter.post('/guardian/families', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await repo.createFamily(toActor(req), {
      name: String(body.name || ''),
    });
    res.status(201).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.post('/guardian/families/:familyId/invitations', pairingRateLimit, async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await repo.createInvitation(toActor(req), {
      familyId: String(req.params.familyId || ''),
      inviteeEmail: String(body.inviteeEmail || ''),
      targetRole: body.targetRole === 'guardian' ? 'guardian' : 'child',
    });
    res.status(201).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.post('/guardian/invitations/respond', pairingRateLimit, async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await repo.respondToInvitation(toActor(req), {
      inviteToken: typeof body.inviteToken === 'string' ? body.inviteToken : '',
      action: body.action === 'reject' ? 'reject' : 'accept',
    });
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.delete('/guardian/families/:familyId/members/:targetUid', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const result = await repo.removeMember(toActor(req), {
      familyId: String(req.params.familyId || ''),
      targetUid: String(req.params.targetUid || ''),
    });
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.post('/guardian/families/:familyId/leave', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const result = await repo.leaveFamily(toActor(req), {
      familyId: String(req.params.familyId || ''),
    });
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.post('/guardian/families/:familyId/transfer-ownership', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await repo.transferOwnership(toActor(req), {
      familyId: String(req.params.familyId || ''),
      newOwnerUid: String(body.newOwnerUid || ''),
    });
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

// Device Pairing & Management endpoints
guardianRouter.post('/guardian/families/:familyId/pairing-sessions', pairingRateLimit, async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await repo.createPairingSession(toActor(req), {
      familyId: String(req.params.familyId || ''),
      deviceNickname: String(body.deviceNickname || ''),
      targetPlatform: body.targetPlatform,
      consentConfirmed: body.consentConfirmed === true,
    });
    res.status(201).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.post('/guardian/pairing/approve', pairingRateLimit, async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await repo.approvePairing(toActor(req), {
      pairingToken: typeof body.pairingToken === 'string' ? body.pairingToken : undefined,
      manualCode: typeof body.manualCode === 'string' ? body.manualCode : undefined,
      devicePublicId: String(body.devicePublicId || ''),
      deviceNickname: typeof body.deviceNickname === 'string' ? body.deviceNickname : undefined,
      platform: body.platform,
      osVersion: String(body.osVersion || ''),
      consentAccepted: body.consentAccepted === true,
    });
    res.status(201).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.post('/guardian/pairing-sessions/:sessionId/cancel', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const result = await repo.cancelPairing(
      toActor(req),
      String(req.params.sessionId || '')
    );
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

const usageSyncRateLimit = rateLimiter({
  windowMs: 60_000,
  maxRequests: 60,
  message: 'Too many Guardian usage sync requests. Please wait a minute.',
});

guardianRouter.post('/guardian/devices/:deviceId/heartbeat', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await repo.recordHeartbeat(toActor(req), {
      deviceId: String(req.params.deviceId || ''),
      deviceSessionSecret: String(body.deviceSessionSecret || ''),
      osVersion: typeof body.osVersion === 'string' ? body.osVersion : undefined,
      usageAccessStatus: typeof body.usageAccessStatus === 'string' ? (body.usageAccessStatus as any) : undefined,
    });
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.post('/guardian/devices/:deviceId/capabilities', usageSyncRateLimit, async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await repo.registerCapabilities(toActor(req), {
      deviceId: String(req.params.deviceId || ''),
      deviceSessionSecret: String(body.deviceSessionSecret || ''),
      usageAccessStatus: body.usageAccessStatus,
      capabilities: Array.isArray(body.capabilities) ? body.capabilities : [],
      osVersion: typeof body.osVersion === 'string' ? body.osVersion : undefined,
      appVersion: typeof body.appVersion === 'string' ? body.appVersion : undefined,
      sdkInt: typeof body.sdkInt === 'number' ? body.sdkInt : undefined,
    });
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.post('/guardian/devices/:deviceId/usage-sync', usageSyncRateLimit, async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await repo.syncUsageSummaries(toActor(req), {
      deviceId: String(req.params.deviceId || ''),
      deviceSessionSecret: String(body.deviceSessionSecret || ''),
      usageAccessStatus: body.usageAccessStatus,
      summaries: Array.isArray(body.summaries) ? body.summaries : [],
    });
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.get('/guardian/families/:familyId/usage', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const daysRaw = req.query.days ? Number(req.query.days) : undefined;
    const deviceId = typeof req.query.deviceId === 'string' && req.query.deviceId.trim() ? req.query.deviceId.trim() : undefined;
    const result = await repo.getUsageInsights(toActor(req), {
      familyId: String(req.params.familyId || ''),
      deviceId,
      days: daysRaw,
    });
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.delete('/guardian/devices/:deviceId/usage', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const result = await repo.deleteUsageHistory(
      toActor(req),
      String(req.params.deviceId || '')
    );
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.post('/guardian/devices/:deviceId/revoke', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const result = await repo.revokeDevice(
      toActor(req),
      String(req.params.deviceId || '')
    );
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

// ==========================================
// STAGE 3.3 — LIVE SCREEN SHARE & CAMERA VIEW
// ==========================================

const liveSessionRequestRateLimit = rateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
  message: 'Too many Live View session requests. Please wait a minute.',
});

const signalingRateLimit = rateLimiter({
  windowMs: 60_000,
  maxRequests: 120,
  message: 'Too many WebRTC signaling messages. Please slow down.',
});

guardianRouter.post('/guardian/live-sessions', liveSessionRequestRateLimit, async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await repo.createLiveSession(toActor(req), {
      familyId: String(body.familyId || ''),
      deviceId: String(body.deviceId || ''),
      sessionType: body.sessionType,
      cameraFacing: body.cameraFacing === 'front' ? 'front' : body.cameraFacing === 'back' ? 'back' : undefined,
    });
    res.status(201).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.get('/guardian/live-sessions', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const familyId = typeof req.query.familyId === 'string' && req.query.familyId.trim() ? req.query.familyId.trim() : undefined;
    const deviceId = typeof req.query.deviceId === 'string' && req.query.deviceId.trim() ? req.query.deviceId.trim() : undefined;
    const result = await repo.listLiveSessions(toActor(req), { familyId, deviceId });
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.get('/guardian/live-sessions/:sessionId', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const deviceSecretHeader = typeof req.headers['x-guardian-device-secret'] === 'string'
      ? req.headers['x-guardian-device-secret']
      : undefined;
    const result = await repo.getLiveSessionDetails(toActor(req), {
      sessionId: String(req.params.sessionId || ''),
      deviceSessionSecret: deviceSecretHeader,
    });
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.post('/guardian/live-sessions/:sessionId/respond', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await repo.respondToLiveSession(toActor(req), {
      sessionId: String(req.params.sessionId || ''),
      deviceSessionSecret: String(body.deviceSessionSecret || ''),
      action: body.action,
      cameraFacing: body.cameraFacing === 'front' ? 'front' : body.cameraFacing === 'back' ? 'back' : undefined,
    });
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.post('/guardian/live-sessions/:sessionId/signal', signalingRateLimit, async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await repo.postLiveSessionSignal(toActor(req), {
      sessionId: String(req.params.sessionId || ''),
      deviceSessionSecret: typeof body.deviceSessionSecret === 'string' ? body.deviceSessionSecret : undefined,
      kind: body.kind,
      payload: String(body.payload || ''),
    });
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.post('/guardian/live-sessions/:sessionId/heartbeat', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await repo.heartbeatLiveSession(toActor(req), {
      sessionId: String(req.params.sessionId || ''),
      deviceSessionSecret: typeof body.deviceSessionSecret === 'string' ? body.deviceSessionSecret : undefined,
      markLive: body.markLive === true,
    });
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.post('/guardian/live-sessions/:sessionId/end', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await repo.endLiveSession(toActor(req), {
      sessionId: String(req.params.sessionId || ''),
      deviceSessionSecret: typeof body.deviceSessionSecret === 'string' ? body.deviceSessionSecret : undefined,
      reason: typeof body.reason === 'string' ? body.reason : undefined,
      failed: body.failed === true,
    });
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.delete('/guardian/families/:familyId/live-sessions', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const result = await repo.clearLiveSessionHistory(
      toActor(req),
      String(req.params.familyId || '')
    );
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.post('/guardian/live-sessions/:sessionId/screenshot', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await repo.submitScreenshot(toActor(req), {
      sessionId: String(req.params.sessionId || ''),
      deviceSessionSecret: String(body.deviceSessionSecret || ''),
      captureBlocked: body.captureBlocked === true,
      blockReason: typeof body.blockReason === 'string' ? body.blockReason : undefined,
      mimeType: typeof body.mimeType === 'string' ? (body.mimeType as 'image/png' | 'image/jpeg') : undefined,
      imageBase64: typeof body.imageBase64 === 'string' ? body.imageBase64 : undefined,
    });
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.get('/guardian/live-sessions/:sessionId/screenshot', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const result = await repo.getScreenshot(
      toActor(req),
      String(req.params.sessionId || '')
    );
    res.setHeader('Cache-Control', 'no-store, private');
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});

guardianRouter.delete('/guardian/live-sessions/:sessionId/screenshot', async (req: Request, res: Response) => {
  try {
    const repo = resolveGuardianRepository();
    const result = await repo.clearScreenshot(
      toActor(req),
      String(req.params.sessionId || '')
    );
    res.status(200).json(result);
  } catch (err) {
    handleGuardianError(res, err);
  }
});
