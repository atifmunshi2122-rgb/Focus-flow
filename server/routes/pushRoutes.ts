import { Router, Request, Response, NextFunction } from 'express';
import { pushNotificationService } from '../integrations/pushNotificationService.js';
import { smartNotificationService } from '../services/smartNotificationService.js';
import type { AuthenticatedRequest } from '../auth.js';
import { hasServiceAccountCredentials } from '../firebaseAdmin.js';
import type { SmartNotificationCategory } from '../../src/types/notifications.js';

export const pushRouter = Router();

function requireRealUser(req: Request, res: Response, next: NextFunction): void {
  const authReq = req as AuthenticatedRequest;
  if (!authReq.auth || authReq.auth.isGuest || authReq.auth.userId.startsWith('gst_')) {
    res.status(403).json({
      error: 'Authenticated user account required. Guest sessions are not permitted.',
      code: 'GUEST_ACCESS_DENIED',
    });
    return;
  }
  next();
}

pushRouter.use('/devices/fcm', requireRealUser);
pushRouter.use('/notifications', requireRealUser);

function requireServiceAccount(req: Request, res: Response, next: NextFunction): void {
  // GET /devices/fcm/status is safe to check without credentials (returns enabled: false, deviceCount: 0)
  if (req.path === '/status' || req.path === '/status/') {
    return next();
  }
  if (!hasServiceAccountCredentials()) {
    res.status(503).json({
      error: 'Push notification service requires configured Firebase Admin credentials.',
      code: 'SERVICE_UNAVAILABLE',
    });
    return;
  }
  next();
}

pushRouter.use('/devices/fcm', requireServiceAccount);

// 1. POST /devices/fcm/register
pushRouter.post('/devices/fcm/register', async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const { token, installationId, platform } = req.body;

    if (!token) {
      res.status(400).json({ error: 'token is required' });
      return;
    }

    const installation = await pushNotificationService.registerDevice(authReq.auth.userId, {
      token,
      installationId,
      platform,
      userAgent: req.headers['user-agent'],
    });

    res.status(200).json({ success: true, installation });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to register device';
    res.status(500).json({ error: msg });
  }
});

// 2. POST /devices/fcm/unregister
pushRouter.post('/devices/fcm/unregister', async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const { installationId, token } = req.body;
    const target = installationId || token;

    if (!target) {
      res.status(400).json({ error: 'installationId or token is required' });
      return;
    }

    const success = await pushNotificationService.unregisterDevice(authReq.auth.userId, target);
    res.json({ success });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to unregister device';
    res.status(500).json({ error: msg });
  }
});

// 3. GET /devices/fcm/status
pushRouter.get('/devices/fcm/status', async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const status = await pushNotificationService.getDeviceStatus(authReq.auth.userId);
    res.json(status);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to get device status';
    res.status(500).json({ error: msg });
  }
});

// 4. POST /notifications/test
pushRouter.post('/notifications/test', requireServiceAccount, async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const result = await pushNotificationService.sendTestNotification(authReq.auth.userId);
    res.json({ success: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to send test notification';
    res.status(500).json({ error: msg });
  }
});

// 5. GET /notifications
pushRouter.get('/notifications', async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const limit = req.query.limit ? Number(req.query.limit) : 25;
    const category = typeof req.query.category === 'string' ? (req.query.category as SmartNotificationCategory | 'all' | 'unread') : 'all';
    const unreadOnly = req.query.unreadOnly === 'true';
    const beforeCreatedAt = typeof req.query.beforeCreatedAt === 'string' ? req.query.beforeCreatedAt : undefined;
    const result = await smartNotificationService.listNotifications(authReq.auth.userId, {
      limit,
      category,
      unreadOnly,
      beforeCreatedAt,
    });
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to list notifications';
    res.status(500).json({ error: msg });
  }
});

// 6. PATCH /notifications/:id/read
pushRouter.patch('/notifications/:id/read', async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const ok = await smartNotificationService.markAsRead(authReq.auth.userId, req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    res.json({ success: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to mark notification read';
    res.status(500).json({ error: msg });
  }
});

// 7. POST /notifications/mark-all-read
pushRouter.post('/notifications/mark-all-read', async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const count = await smartNotificationService.markAllAsRead(authReq.auth.userId);
    res.json({ success: true, count });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to mark all notifications read';
    res.status(500).json({ error: msg });
  }
});

// 8. DELETE /notifications/:id
pushRouter.delete('/notifications/:id', async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const ok = await smartNotificationService.deleteNotification(authReq.auth.userId, req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    res.json({ success: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to delete notification';
    res.status(500).json({ error: msg });
  }
});

// 9. DELETE /notifications
pushRouter.delete('/notifications', async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const count = await smartNotificationService.clearAllNotifications(authReq.auth.userId);
    res.json({ success: true, count });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to clear notifications';
    res.status(500).json({ error: msg });
  }
});

// 10. GET /notifications/preferences
pushRouter.get('/notifications/preferences', async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const preferences = await smartNotificationService.getPreferences(authReq.auth.userId);
    res.json({ preferences });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to fetch notification preferences';
    res.status(500).json({ error: msg });
  }
});

// 11. PUT /notifications/preferences
pushRouter.put('/notifications/preferences', async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const preferences = await smartNotificationService.updatePreferences(authReq.auth.userId, req.body ?? {});
    res.json({ preferences });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to update notification preferences';
    res.status(500).json({ error: msg });
  }
});

// 12. POST /notifications/:id/open
pushRouter.post('/notifications/:id/open', async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const ok = await smartNotificationService.markAsOpened(authReq.auth.userId, req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    res.json({ success: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to record notification open';
    res.status(500).json({ error: msg });
  }
});

// 13. POST /notifications/:id/snooze
pushRouter.post('/notifications/:id/snooze', async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const option = req.body?.option;
    if (option !== '10m' && option !== '30m' && option !== 'tomorrow') {
      res.status(400).json({ error: 'option must be 10m, 30m, or tomorrow' });
      return;
    }
    const updated = await smartNotificationService.snoozeNotification(
      authReq.auth.userId,
      req.params.id,
      option
    );
    if (!updated) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    res.json({ success: true, notification: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to snooze notification';
    res.status(500).json({ error: msg });
  }
});

// 14. GET /notifications/analytics
pushRouter.get('/notifications/analytics', async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const analytics = await smartNotificationService.getAnalytics(authReq.auth.userId);
    res.json({ analytics });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to load notification analytics';
    res.status(500).json({ error: msg });
  }
});
