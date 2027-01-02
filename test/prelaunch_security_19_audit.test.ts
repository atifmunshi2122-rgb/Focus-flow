import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  corsHandler,
  enforceHttps,
  requireAdmin,
  securityHeaders,
  verifyHmacWebhookSignature,
} from '../server/security.ts';
import { buildExamCheatSheetHtml } from '../src/lib/studyCheatSheetExporter.ts';

function mockReqRes(opts: {
  headers?: Record<string, string>;
  method?: string;
  path?: string;
  originalUrl?: string;
  auth?: { userId?: string; isGuest?: boolean; claims?: Record<string, unknown> };
}) {
  const headersSet: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = null;
  let redirectUrl = '';
  let ended = false;
  let nextCalled = false;

  const req: any = {
    method: opts.method || 'GET',
    path: opts.path || '/api/test',
    originalUrl: opts.originalUrl || opts.path || '/api/test',
    headers: opts.headers || {},
    app: { get: () => false },
    auth: opts.auth,
  };
  const res: any = {
    setHeader: (k: string, v: string) => {
      headersSet[k.toLowerCase()] = v;
    },
    status: (code: number) => {
      statusCode = code;
      return res;
    },
    json: (data: unknown) => {
      body = data;
      return res;
    },
    redirect: (code: number, url: string) => {
      statusCode = code;
      redirectUrl = url;
      return res;
    },
    end: () => {
      ended = true;
      return res;
    },
  };
  const next = () => {
    nextCalled = true;
  };
  return { req, res, next, getState: () => ({ headersSet, statusCode, body, redirectUrl, ended, nextCalled }) };
}

test('Security #7 & #17: Production CSP omits unsafe-eval & CORS refuses wildcard/evil origins in prod', () => {
  const prevEnv = process.env.NODE_ENV;
  const prevAllowed = process.env.ALLOWED_ORIGINS;
  process.env.NODE_ENV = 'production';
  delete process.env.ALLOWED_ORIGINS;

  try {
    // CSP check
    const sec = mockReqRes({ headers: { host: 'focus-flow-by-atif.vercel.app' } });
    securityHeaders(sec.req, sec.res, sec.next);
    const csp = sec.getState().headersSet['content-security-policy'];
    assert.ok(csp, 'CSP header must be set');
    assert.ok(!csp.includes("'unsafe-eval'"), 'CSP must not allow unsafe-eval in production');
    assert.ok(csp.includes("object-src 'none'"));
    assert.ok(csp.includes("base-uri 'self'"));
    assert.equal(sec.getState().headersSet['x-frame-options'], 'SAMEORIGIN');
    assert.equal(sec.getState().headersSet['x-content-type-options'], 'nosniff');

    // CORS rejects attacker origin
    const evil = mockReqRes({ headers: { origin: 'https://evil-attacker.example', host: 'focus-flow-by-atif.vercel.app' } });
    corsHandler(evil.req, evil.res, evil.next);
    assert.equal(evil.getState().headersSet['access-control-allow-origin'], undefined);

    // CORS allows production origin
    const prod = mockReqRes({ headers: { origin: 'https://focus-flow-by-atif.vercel.app', host: 'api.example.com' } });
    corsHandler(prod.req, prod.res, prod.next);
    assert.equal(prod.getState().headersSet['access-control-allow-origin'], 'https://focus-flow-by-atif.vercel.app');

    // CORS ignores wildcard '*' in production
    process.env.ALLOWED_ORIGINS = '*';
    const wild = mockReqRes({ headers: { origin: 'https://evil-attacker.example', host: 'api.example.com' } });
    corsHandler(wild.req, wild.res, wild.next);
    assert.equal(wild.getState().headersSet['access-control-allow-origin'], undefined);
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevAllowed !== undefined) process.env.ALLOWED_ORIGINS = prevAllowed;
    else delete process.env.ALLOWED_ORIGINS;
  }
});

test('Security #8: enforceHttps redirects plain HTTP requests to HTTPS in production', () => {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const httpReq = mockReqRes({
      headers: { host: 'focus-flow-by-atif.vercel.app', 'x-forwarded-proto': 'http' },
      originalUrl: '/api/tasks?a=1',
    });
    enforceHttps(httpReq.req, httpReq.res, httpReq.next);
    assert.equal(httpReq.getState().statusCode, 308);
    assert.equal(httpReq.getState().redirectUrl, 'https://focus-flow-by-atif.vercel.app/api/tasks?a=1');
    assert.equal(httpReq.getState().nextCalled, false);

    const httpsReq = mockReqRes({
      headers: { host: 'focus-flow-by-atif.vercel.app', 'x-forwarded-proto': 'https' },
    });
    enforceHttps(httpsReq.req, httpsReq.res, httpsReq.next);
    assert.equal(httpsReq.getState().nextCalled, true);
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});

test('Security #14: requireAdmin rejects guests and regular users regardless of request body role', () => {
  const prevAdmins = process.env.ADMIN_UIDS;
  process.env.ADMIN_UIDS = 'uid_real_admin';
  try {
    const guest = mockReqRes({ auth: { userId: 'gst_1', isGuest: true } });
    requireAdmin(guest.req, guest.res, guest.next);
    assert.equal(guest.getState().statusCode, 401);

    const attacker = mockReqRes({ auth: { userId: 'uid_attacker', isGuest: false } });
    attacker.req.body = { role: 'admin', isAdmin: true };
    requireAdmin(attacker.req, attacker.res, attacker.next);
    assert.equal(attacker.getState().statusCode, 403);
    assert.equal(attacker.getState().nextCalled, false);

    const admin = mockReqRes({ auth: { userId: 'uid_real_admin', isGuest: false } });
    requireAdmin(admin.req, admin.res, admin.next);
    assert.equal(admin.getState().nextCalled, true);
  } finally {
    if (prevAdmins !== undefined) process.env.ADMIN_UIDS = prevAdmins;
    else delete process.env.ADMIN_UIDS;
  }
});

test('Security #18: verifyHmacWebhookSignature validates HMAC-SHA256 signatures and blocks replays', () => {
  const secret = 'test_webhook_secret_key';
  const rawBody = JSON.stringify({ event: 'payment.succeeded', id: 'evt_1' });
  const nowSec = String(Math.floor(Date.now() / 1000));
  const goodSig = crypto.createHmac('sha256', secret).update(`${nowSec}.${rawBody}`).digest('hex');

  assert.equal(
    verifyHmacWebhookSignature({ rawBody, signatureHeader: goodSig, secret, timestampHeader: nowSec }).valid,
    true
  );
  assert.equal(
    verifyHmacWebhookSignature({ rawBody, signatureHeader: 'deadbeef', secret, timestampHeader: nowSec }).valid,
    false
  );
  assert.equal(
    verifyHmacWebhookSignature({ rawBody, signatureHeader: goodSig, secret, timestampHeader: '1000000' }).valid,
    false
  );
  assert.equal(
    verifyHmacWebhookSignature({ rawBody, signatureHeader: goodSig, secret: '' }).valid,
    false
  );
});

test('Security #5: buildExamCheatSheetHtml escapes script tags and single quotes against XSS', () => {
  const { html } = buildExamCheatSheetHtml({
    topics: [],
    notes: [
      {
        id: 'n1',
        subjectId: 'MATH',
        title: `<img src=x onerror="alert('xss')">`,
        content: `<script>alert(1)</script>`,
        isBookmarked: true,
        tags: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as any,
    ],
    flashcards: [],
    subjects: [],
  });
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('&#39;xss&#39;'));
});
