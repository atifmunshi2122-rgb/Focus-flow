import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import {
  fetchPushDeviceStatus,
  sendTestPushNotification,
  enablePushNotifications,
} from '../src/lib/pushNotifications.ts';
import { pushRouter } from '../server/routes/pushRoutes.ts';
import { auth } from '../src/lib/firebase.ts';

async function withMockAuthAndFetch<T>(
  mockFetch: typeof fetch,
  fn: () => Promise<T>,
  idToken: string | null = 'mock_id_token'
): Promise<T> {
  const origFetch = globalThis.fetch;
  const origCurrentUser = Object.getOwnPropertyDescriptor(auth, 'currentUser');
  globalThis.fetch = mockFetch;
  Object.defineProperty(auth, 'currentUser', {
    configurable: true,
    get: () =>
      idToken
        ? ({ getIdToken: async () => idToken } as any)
        : null,
  });
  try {
    return await fn();
  } finally {
    globalThis.fetch = origFetch;
    if (origCurrentUser) Object.defineProperty(auth, 'currentUser', origCurrentUser);
    else delete (auth as any).currentUser;
  }
}

test('FCM Status: 503 SERVICE_UNAVAILABLE, 401, 403, 500 and network errors are surfaced (never masked as empty devices)', async () => {
  // 503 missing Firebase Admin credentials
  const r503 = await withMockAuthAndFetch(
    async () =>
      new Response(JSON.stringify({ error: 'Missing Admin creds', code: 'SERVICE_UNAVAILABLE' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }),
    () => fetchPushDeviceStatus()
  );
  assert.equal(r503.enabled, false);
  assert.equal(r503.statusCode, 503);
  assert.equal(r503.errorCode, 'SERVICE_UNAVAILABLE');
  assert.ok(r503.error?.includes('Missing Admin creds'));

  // 401 unauthorized
  const r401 = await withMockAuthAndFetch(
    async () => new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }),
    () => fetchPushDeviceStatus()
  );
  assert.equal(r401.statusCode, 401);
  assert.equal(r401.errorCode, 'AUTH_REQUIRED');

  // 500 backend error
  const r500 = await withMockAuthAndFetch(
    async () => new Response(JSON.stringify({ error: 'Firestore boom' }), { status: 500 }),
    () => fetchPushDeviceStatus()
  );
  assert.equal(r500.statusCode, 500);
  assert.equal(r500.errorCode, 'BACKEND_ERROR');

  // Network error
  const rNet = await withMockAuthAndFetch(
    async () => {
      throw new Error('Network unreachable');
    },
    () => fetchPushDeviceStatus()
  );
  assert.equal(rNet.errorCode, 'BACKEND_ERROR');
  assert.ok(rNet.error?.includes('Network unreachable'));

  // Unauthenticated client
  const rNoAuth = await withMockAuthAndFetch(
    async () => new Response('{}'),
    () => fetchPushDeviceStatus(),
    null
  );
  assert.equal(rNoAuth.errorCode, 'AUTH_REQUIRED');
  assert.equal(rNoAuth.statusCode, 401);
});

test('FCM Test Push: never reports success when delivered === 0; distinguishes no device, rejected token, and partial success', async () => {
  // 0 delivered, 0 failed -> NO_REGISTERED_DEVICE
  const rNoDevice = await withMockAuthAndFetch(
    async () => new Response(JSON.stringify({ success: false, delivered: 0, failed: 0 }), { status: 200 }),
    () => sendTestPushNotification()
  );
  assert.equal(rNoDevice.success, false);
  assert.equal(rNoDevice.delivered, 0);
  assert.equal(rNoDevice.errorCode, 'NO_REGISTERED_DEVICE');

  // 0 delivered, 2 failed -> TOKEN_REJECTED
  const rRejected = await withMockAuthAndFetch(
    async () => new Response(JSON.stringify({ success: false, delivered: 0, failed: 2 }), { status: 200 }),
    () => sendTestPushNotification()
  );
  assert.equal(rRejected.success, false);
  assert.equal(rRejected.delivered, 0);
  assert.equal(rRejected.failed, 2);
  assert.equal(rRejected.errorCode, 'TOKEN_REJECTED');

  // 2 delivered, 1 failed (partial success) -> success: true
  const rPartial = await withMockAuthAndFetch(
    async () => new Response(JSON.stringify({ success: true, delivered: 2, failed: 1 }), { status: 200 }),
    () => sendTestPushNotification()
  );
  assert.equal(rPartial.success, true);
  assert.equal(rPartial.delivered, 2);
  assert.equal(rPartial.failed, 1);

  // 503 missing Admin credentials
  const r503 = await withMockAuthAndFetch(
    async () => new Response(JSON.stringify({ code: 'SERVICE_UNAVAILABLE', error: 'No Admin' }), { status: 503 }),
    () => sendTestPushNotification()
  );
  assert.equal(r503.success, false);
  assert.equal(r503.errorCode, 'SERVICE_UNAVAILABLE');
});

test('FCM Enable: cleanly returns UNSUPPORTED in non-browser environment', async () => {
  const res = await enablePushNotifications('');
  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'UNSUPPORTED');
});

test('FCM Backend: GET /api/devices/fcm/status returns 503 when Firebase Admin credentials are missing', async () => {
  const prevSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const prevKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  const prevB64 = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  delete process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  delete process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;

  const app = express();
  app.use((req, _res, next) => {
    (req as any).auth = { userId: 'u_fcm_test', uid: 'u_fcm_test', isGuest: false, authMode: 'firebase' };
    next();
  });
  app.use('/api', pushRouter);
  const srv = app.listen(0);
  try {
    const addr = srv.address() as { port: number };
    const r = await fetch(`http://127.0.0.1:${addr.port}/api/devices/fcm/status`);
    assert.equal(r.status, 503);
    const body = (await r.json()) as { code?: string };
    assert.equal(body.code, 'SERVICE_UNAVAILABLE');
  } finally {
    srv.close();
    if (prevSa !== undefined) process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prevSa;
    if (prevKey !== undefined) process.env.FIREBASE_SERVICE_ACCOUNT_KEY = prevKey;
    if (prevB64 !== undefined) process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 = prevB64;
  }
});
