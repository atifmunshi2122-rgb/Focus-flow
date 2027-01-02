import { app, getFirebaseIdToken } from './firebase.ts';
import { getMessaging, getToken, deleteToken, onMessage, isSupported as isMessagingSupported } from 'firebase/messaging';

const INSTALLATION_ID_STORAGE_KEY = 'ff_fcm_installation_id_v1';

export function getOrCreateDeviceInstallationId(): string {
  if (typeof localStorage === 'undefined') return 'web_default';
  try {
    const existing = localStorage.getItem(INSTALLATION_ID_STORAGE_KEY);
    if (existing && existing.trim()) return existing.trim();
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `web_${crypto.randomUUID()}`
        : `web_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(INSTALLATION_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return 'web_default';
  }
}

export type PushErrorCode =
  | 'UNSUPPORTED'
  | 'PERMISSION_DENIED'
  | 'MISSING_VAPID_KEY'
  | 'SW_REGISTRATION_FAILED'
  | 'TOKEN_GENERATION_FAILED'
  | 'AUTH_REQUIRED'
  | 'SERVICE_UNAVAILABLE'
  | 'NO_REGISTERED_DEVICE'
  | 'TOKEN_REJECTED'
  | 'BACKEND_ERROR';

export interface DeviceStatusResult {
  enabled: boolean;
  deviceCount: number;
  devices: Array<{ installationId: string; platform?: string; userAgent?: string; lastSeenAt: string }>;
  error?: string;
  errorCode?: PushErrorCode;
  statusCode?: number;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isPushSupported()) return 'unsupported';
  return Notification.permission;
}

export function resolveVapidKey(): string {
  let key: string | undefined;
  try {
    key = import.meta.env?.VITE_FIREBASE_VAPID_KEY;
  } catch {
    // Non-Vite runtime
  }
  if (!key) {
    try {
      key = process.env?.VITE_FIREBASE_VAPID_KEY;
    } catch {
      // Ignore
    }
  }
  return key?.trim() || '';
}

/**
 * Requests browser notification permission and registers device with Firebase Cloud Messaging.
 */
export async function enablePushNotifications(vapidKeyOverride?: string): Promise<{
  success: boolean;
  token?: string;
  error?: string;
  errorCode?: PushErrorCode;
}> {
  if (!isPushSupported()) {
    return {
      success: false,
      error: 'Push notifications are not supported in this browser.',
      errorCode: 'UNSUPPORTED',
    };
  }

  const supported = await isMessagingSupported().catch(() => false);
  if (!supported) {
    return {
      success: false,
      error: 'Firebase Cloud Messaging is not supported in this environment.',
      errorCode: 'UNSUPPORTED',
    };
  }

  const vapidKey = (vapidKeyOverride ?? resolveVapidKey()).trim();
  if (!vapidKey) {
    return {
      success: false,
      error: 'Missing Web Push VAPID public key (VITE_FIREBASE_VAPID_KEY). Configure it in Firebase Cloud Messaging and Vercel environment variables.',
      errorCode: 'MISSING_VAPID_KEY',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      success: false,
      error: 'Notification permission was denied. Allow notifications in your browser settings and retry.',
      errorCode: 'PERMISSION_DENIED',
    };
  }

  try {
    let swReg: ServiceWorkerRegistration;
    try {
      swReg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Service worker registration timed out')), 10_000)
        ),
      ]);
    } catch (swErr) {
      return {
        success: false,
        error: swErr instanceof Error ? swErr.message : 'Service worker failed to register.',
        errorCode: 'SW_REGISTRATION_FAILED',
      };
    }

    const messaging = getMessaging(app);
    let token: string;
    try {
      token = await getToken(messaging, {
        vapidKey,
        serviceWorkerRegistration: swReg,
      });
    } catch (tokErr) {
      const msg = tokErr instanceof Error ? tokErr.message : 'Failed to generate FCM token';
      return {
        success: false,
        error: msg,
        errorCode: /vapid|applicationServerKey/i.test(msg) ? 'MISSING_VAPID_KEY' : 'TOKEN_GENERATION_FAILED',
      };
    }

    if (!token) {
      return {
        success: false,
        error: 'Failed to retrieve FCM device registration token.',
        errorCode: 'TOKEN_GENERATION_FAILED',
      };
    }

    // Register with FocusFlow backend
    const idToken = await getFirebaseIdToken();
    if (!idToken) {
      return {
        success: false,
        error: 'Sign in required to register device for push notifications.',
        errorCode: 'AUTH_REQUIRED',
      };
    }

    const res = await fetch('/api/devices/fcm/register', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        token,
        installationId: getOrCreateDeviceInstallationId(),
        platform: 'web',
      }),
    });

    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
      const isUnavailable = res.status === 503 || errData.code === 'SERVICE_UNAVAILABLE';
      const isAuthErr = res.status === 401 || res.status === 403;
      return {
        success: false,
        error:
          errData.error ||
          (isUnavailable
            ? 'Push notification server is missing Firebase Admin credentials.'
            : isAuthErr
              ? 'Authentication required to register push device.'
              : `Backend registration failed (HTTP ${res.status}).`),
        errorCode: isUnavailable ? 'SERVICE_UNAVAILABLE' : isAuthErr ? 'AUTH_REQUIRED' : 'BACKEND_ERROR',
      };
    }

    return { success: true, token };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown push activation error';
    console.error('[FCM] Activation failed:', err);
    return { success: false, error: msg, errorCode: 'BACKEND_ERROR' };
  }
}

/**
 * Unregisters the current device from push notifications.
 */
export async function disablePushNotifications(): Promise<boolean> {
  try {
    let currentToken: string | undefined;
    const supported = await isMessagingSupported().catch(() => false);
    if (supported) {
      const messaging = getMessaging(app);
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const swReg = await navigator.serviceWorker?.ready.catch(() => undefined);
        const vapidKey = resolveVapidKey();
        if (swReg) {
          currentToken = await getToken(messaging, {
            vapidKey: vapidKey || undefined,
            serviceWorkerRegistration: swReg,
          }).catch(() => undefined);
        }
      }
      await deleteToken(messaging).catch(() => undefined);
    }

    const idToken = await getFirebaseIdToken();
    if (idToken) {
      await fetch('/api/devices/fcm/unregister', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          installationId: getOrCreateDeviceInstallationId(),
          ...(currentToken ? { token: currentToken } : {}),
        }),
      }).catch(() => undefined);
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Checks server registration status for the authenticated user.
 * Preserves actionable HTTP / auth / 503 service-unavailable errors instead of
 * silently masking them as "no registered device".
 */
export async function fetchPushDeviceStatus(): Promise<DeviceStatusResult> {
  try {
    const idToken = await getFirebaseIdToken();
    if (!idToken) {
      return {
        enabled: false,
        deviceCount: 0,
        devices: [],
        error: 'Sign in required to check registered push devices.',
        errorCode: 'AUTH_REQUIRED',
        statusCode: 401,
      };
    }

    const res = await fetch('/api/devices/fcm/status', {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
      const isUnavailable = res.status === 503 || errData.code === 'SERVICE_UNAVAILABLE';
      const isAuthErr = res.status === 401 || res.status === 403;
      return {
        enabled: false,
        deviceCount: 0,
        devices: [],
        statusCode: res.status,
        errorCode: isUnavailable ? 'SERVICE_UNAVAILABLE' : isAuthErr ? 'AUTH_REQUIRED' : 'BACKEND_ERROR',
        error:
          errData.error ||
          (isUnavailable
            ? 'Push notification server is missing Firebase Admin credentials.'
            : isAuthErr
              ? 'Authentication required to check push device status.'
              : `Unable to load push device status (HTTP ${res.status}).`),
      };
    }
    return await res.json();
  } catch (err) {
    return {
      enabled: false,
      deviceCount: 0,
      devices: [],
      errorCode: 'BACKEND_ERROR',
      error: err instanceof Error ? err.message : 'Network error checking push device status.',
    };
  }
}

/**
 * Triggers a test push notification.
 * Never reports success when delivered === 0.
 */
export async function sendTestPushNotification(): Promise<{
  success: boolean;
  delivered: number;
  failed?: number;
  error?: string;
  errorCode?: PushErrorCode;
}> {
  try {
    const idToken = await getFirebaseIdToken();
    if (!idToken) {
      return {
        success: false,
        delivered: 0,
        error: 'Sign in required to send a test notification.',
        errorCode: 'AUTH_REQUIRED',
      };
    }

    const res = await fetch('/api/notifications/test', {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}` },
    });

    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
      const isUnavailable = res.status === 503 || err.code === 'SERVICE_UNAVAILABLE';
      const isAuthErr = res.status === 401 || res.status === 403;
      return {
        success: false,
        delivered: 0,
        errorCode: isUnavailable ? 'SERVICE_UNAVAILABLE' : isAuthErr ? 'AUTH_REQUIRED' : 'BACKEND_ERROR',
        error:
          err.error ||
          (isUnavailable
            ? 'Push notification server is missing Firebase Admin credentials.'
            : isAuthErr
              ? 'Authentication required to send test push.'
              : `Test notification failed (HTTP ${res.status}).`),
      };
    }

    const data = (await res.json().catch(() => ({}))) as {
      delivered?: number;
      failed?: number;
      skipped?: boolean;
      error?: string;
    };
    const delivered = Number(data.delivered || 0);
    const failed = Number(data.failed || 0);

    if (delivered <= 0) {
      if (failed > 0) {
        return {
          success: false,
          delivered: 0,
          failed,
          errorCode: 'TOKEN_REJECTED',
          error: `Test push was rejected by FCM (${failed} failed device token(s)). Disable and re-enable notifications on this device.`,
        };
      }
      return {
        success: false,
        delivered: 0,
        failed,
        errorCode: 'NO_REGISTERED_DEVICE',
        error: 'No registered push device received the test notification. Enable notifications on this device first.',
      };
    }

    return { success: true, delivered, failed };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to send test notification.';
    return { success: false, delivered: 0, error: msg, errorCode: 'BACKEND_ERROR' };
  }
}

/**
 * Subscribes to foreground push notifications.
 */
export async function setupForegroundNotificationListener(
  onNotification: (payload: any) => void
): Promise<(() => void) | null> {
  if (!isPushSupported()) return null;
  const supported = await isMessagingSupported().catch(() => false);
  if (!supported) return null;

  try {
    const messaging = getMessaging(app);
    return onMessage(messaging, (payload) => {
      onNotification(payload);
    });
  } catch {
    return null;
  }
}

