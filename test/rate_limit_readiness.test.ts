import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateReadiness } from '../server/version.ts';
import { _resetRateLimitStoreForTests } from '../server/security.ts';

test('Readiness: REQUIRE_SHARED_RATE_LIMIT=true fails closed (503) in production when Upstash is unconfigured', async () => {
  const prevEnv = {
    NODE_ENV: process.env.NODE_ENV,
    FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID,
    FIREBASE_SERVICE_ACCOUNT_JSON: process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
    REQUIRE_SHARED_RATE_LIMIT: process.env.REQUIRE_SHARED_RATE_LIMIT,
  };

  try {
    process.env.NODE_ENV = 'production';
    process.env.FIREBASE_PROJECT_ID = 'demo-project';
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
      project_id: 'demo-project',
      client_email: 'svc@demo-project.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\\nTEST\\n-----END PRIVATE KEY-----\\n',
    });
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    process.env.REQUIRE_SHARED_RATE_LIMIT = 'true';
    _resetRateLimitStoreForTests();

    const notReady = await evaluateReadiness({ probeFirestore: async () => undefined });
    const notReadyChecks = notReady.payload.checks as Record<string, unknown>;
    assert.equal(notReady.httpStatus, 503);
    assert.equal(notReady.payload.status, 'not_ready');
    assert.equal(notReadyChecks.sharedRateLimitConfigured, false);

    process.env.UPSTASH_REDIS_REST_URL = 'https://example-redis.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';
    _resetRateLimitStoreForTests();

    const ready = await evaluateReadiness({ probeFirestore: async () => undefined });
    const readyChecks = ready.payload.checks as Record<string, unknown>;
    assert.equal(readyChecks.sharedRateLimitConfigured, true);
    assert.equal(readyChecks.rateLimitStore, 'shared');
  } finally {
    Object.assign(process.env, prevEnv);
    for (const key of Object.keys(prevEnv) as Array<keyof typeof prevEnv>) {
      if (prevEnv[key] === undefined) delete process.env[key];
    }
    _resetRateLimitStoreForTests();
  }
});

test('Production Readiness & FocusFlow ID Login fail closed (503) without shared Redis store even without REQUIRE_SHARED_RATE_LIMIT', async () => {
  const { createFocusFlowIdRouters } = await import('../server/routes/focusFlowId.routes.ts');
  const { default: express } = await import('express');
  const { createServer } = await import('node:http');

  const prevEnv = {
    NODE_ENV: process.env.NODE_ENV,
    VERCEL: process.env.VERCEL,
    FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID,
    FIREBASE_SERVICE_ACCOUNT_JSON: process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
    REQUIRE_SHARED_RATE_LIMIT: process.env.REQUIRE_SHARED_RATE_LIMIT,
  };

  try {
    process.env.NODE_ENV = 'production';
    process.env.FIREBASE_PROJECT_ID = 'demo-project';
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
      project_id: 'demo-project',
      client_email: 'svc@demo-project.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\\nTEST\\n-----END PRIVATE KEY-----\\n',
    });
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.REQUIRE_SHARED_RATE_LIMIT;
    _resetRateLimitStoreForTests();

    const readiness = await evaluateReadiness({ probeFirestore: async () => undefined });
    assert.equal(readiness.httpStatus, 503);
    assert.equal(readiness.payload.status, 'not_ready');

    // FocusFlow ID login with unconfigured Redis -> 503
    const { publicRouter: noStoreRouter } = createFocusFlowIdRouters({ rateLimitStore: null });
    const app1 = express();
    app1.use(express.json());
    app1.use('/api', noStoreRouter);
    const s1 = createServer(app1);
    await new Promise<void>((r) => s1.listen(0, '127.0.0.1', () => r()));
    try {
      const port = (s1.address() as any).port;
      const res = await fetch(`http://127.0.0.1:${port}/api/auth/focusflow-id/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ focusFlowId: 'ABC123' }),
      });
      assert.equal(res.status, 503);
    } finally {
      await new Promise<void>((r) => s1.close(() => r()));
    }

    // FocusFlow ID login when shared Redis throws -> 503 (never local fallback in production)
    const { publicRouter: brokenStoreRouter } = createFocusFlowIdRouters({
      rateLimitStore: {
        increment: async () => {
          throw new Error('Redis connection refused');
        },
      },
    });
    const app2 = express();
    app2.use(express.json());
    app2.use('/api', brokenStoreRouter);
    const s2 = createServer(app2);
    await new Promise<void>((r) => s2.listen(0, '127.0.0.1', () => r()));
    try {
      const port = (s2.address() as any).port;
      const res = await fetch(`http://127.0.0.1:${port}/api/auth/focusflow-id/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ focusFlowId: 'ABC123' }),
      });
      assert.equal(res.status, 503);
    } finally {
      await new Promise<void>((r) => s2.close(() => r()));
    }
  } finally {
    Object.assign(process.env, prevEnv);
    for (const key of Object.keys(prevEnv) as Array<keyof typeof prevEnv>) {
      if (prevEnv[key] === undefined) delete process.env[key];
    }
    _resetRateLimitStoreForTests();
  }
});
