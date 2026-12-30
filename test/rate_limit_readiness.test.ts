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
