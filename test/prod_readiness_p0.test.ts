import './test_bootstrap.ts';
import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';

import {
  DEFAULT_API_TIMEOUT_MS,
  INTEGRATION_API_TIMEOUT_MS,
  fetchWithPolicy,
  resolveEndpointTimeoutMs,
  type ApiRequestError,
} from '../src/lib/apiRequestPolicy.ts';
import {
  createUpstashRedisStore,
  getRateLimitStoreStatus,
  rateLimiter,
  rateLimitPresets,
  errorHandler,
  _resetRateLimitMap,
  _resetRateLimitStoreForTests,
} from '../server/security.ts';
import {
  createRequestContextMiddleware,
  normalizeRouteLabel,
  resolveOrGenerateRequestId,
  type RequestCompletionLogEvent,
} from '../server/observability.ts';
import {
  getCanonicalAppVersion,
  buildHealthPayload,
  buildReadinessPayload,
  _resetCanonicalVersionForTests,
} from '../server/version.ts';
import serverlessApp from '../server/serverless.ts';

function startLocalServer(handler: http.RequestListener): Promise<{ server: http.Server; baseUrl: string }> {
  const server = http.createServer(handler);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

describe('Production Readiness P0 — API Timeout, Rate Limiting, Observability & Health', () => {
  const originalFetch = globalThis.fetch;
  const origEnv = { ...process.env };

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = { ...origEnv };
    _resetRateLimitMap();
    _resetRateLimitStoreForTests();
    _resetCanonicalVersionForTests();
  });

  describe('1. Frontend API Timeout & Cancellation Policy', () => {
    it('resolves 10s default timeout for standard JSON routes and 20s+ for long integrations', () => {
      assert.equal(resolveEndpointTimeoutMs('/tasks'), DEFAULT_API_TIMEOUT_MS);
      assert.equal(resolveEndpointTimeoutMs('/finance/summary'), 10_000);
      assert.equal(resolveEndpointTimeoutMs('/sheets/sync'), INTEGRATION_API_TIMEOUT_MS);
      assert.equal(resolveEndpointTimeoutMs('/sheet-hub/push-cells'), INTEGRATION_API_TIMEOUT_MS);
      assert.ok(resolveEndpointTimeoutMs('/sheet-hub/push-cells') >= 15_000);
      assert.equal(resolveEndpointTimeoutMs('/tasks', 4500), 4500);
    });

    it('rejects hanging fetch at configured deadline with typed TIMEOUT error', async () => {
      globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        })) as typeof fetch;

      await assert.rejects(
        () => fetchWithPolicy('/api/slow', { method: 'GET' }, { timeoutMs: 40 }),
        (err: unknown) => {
          const apiErr = err as ApiRequestError;
          assert.equal(apiErr.category, 'TIMEOUT');
          assert.equal(apiErr.code, 'API_TIMEOUT');
          assert.equal(apiErr.timeoutMs, 40);
          return true;
        }
      );
    });

    it('classifies caller abort before deadline as ABORTED, never TIMEOUT', async () => {
      globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        })) as typeof fetch;

      const caller = new AbortController();
      setTimeout(() => caller.abort(), 20);

      await assert.rejects(
        () =>
          fetchWithPolicy(
            '/api/slow',
            { method: 'GET', signal: caller.signal },
            { timeoutMs: 500 }
          ),
        (err: unknown) => {
          const apiErr = err as ApiRequestError;
          assert.equal(apiErr.category, 'ABORTED');
          assert.equal(apiErr.code, 'API_ABORTED');
          return true;
        }
      );
    });

    it('rejects immediately if caller signal is already aborted without invoking fetch', async () => {
      let called = false;
      globalThis.fetch = (async () => {
        called = true;
        return new Response('{}', { status: 200 });
      }) as typeof fetch;

      const caller = new AbortController();
      caller.abort();

      await assert.rejects(
        () => fetchWithPolicy('/api/test', { signal: caller.signal }, { timeoutMs: 100 }),
        (err: unknown) => (err as ApiRequestError).category === 'ABORTED'
      );
      assert.equal(called, false);
    });

    it('cleans up caller abort listeners and timers after a fast success', async () => {
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch;

      let removed = false;
      const controller = new AbortController();
      const originalRemove = controller.signal.removeEventListener.bind(controller.signal);
      controller.signal.removeEventListener = ((...args: Parameters<typeof originalRemove>) => {
        removed = true;
        return originalRemove(...args);
      }) as typeof controller.signal.removeEventListener;

      const res = await fetchWithPolicy(
        '/api/fast',
        { method: 'GET', signal: controller.signal },
        { timeoutMs: 5000 }
      );
      assert.equal(res.status, 200);
      assert.equal(removed, true);
    });

    it('never auto-retries non-idempotent POST writes on timeout even if retry policy is passed', async () => {
      let fetchAttempts = 0;
      globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
        fetchAttempts += 1;
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
      }) as typeof fetch;

      await assert.rejects(
        () =>
          fetchWithPolicy(
            '/api/finance/expenses',
            { method: 'POST', body: JSON.stringify({ amountPaise: 500 }) },
            { timeoutMs: 30, retry: 'safe-read-only' }
          ),
        (err: unknown) => (err as ApiRequestError).category === 'TIMEOUT'
      );
      assert.equal(fetchAttempts, 1, 'POST mutation must never be automatically retried');
    });

    it('retries safe GET once on 503 when retry=safe-read-only, and never retries 400', async () => {
      let get503Attempts = 0;
      globalThis.fetch = (async () => {
        get503Attempts += 1;
        if (get503Attempts === 1) {
          return new Response('unavailable', { status: 503 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch;

      const resOk = await fetchWithPolicy(
        '/api/tasks',
        { method: 'GET' },
        { timeoutMs: 2000, retry: 'safe-read-only' }
      );
      assert.equal(resOk.status, 200);
      assert.equal(get503Attempts, 2);

      let get400Attempts = 0;
      globalThis.fetch = (async () => {
        get400Attempts += 1;
        return new Response('bad request', { status: 400 });
      }) as typeof fetch;

      const res400 = await fetchWithPolicy(
        '/api/tasks',
        { method: 'GET' },
        { timeoutMs: 2000, retry: 'safe-read-only' }
      );
      assert.equal(res400.status, 400);
      assert.equal(get400Attempts, 1);
    });
  });

  describe('2. Shared Rate Limiter (Upstash Atomic EVAL, Status & Route-Class Failure Policies)', () => {
    it('reports truthful not_configured status when Upstash credentials are missing', () => {
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
      _resetRateLimitStoreForTests();

      const status = getRateLimitStoreStatus();
      assert.equal(status.status, 'not_configured');
      assert.equal(status.configured, false);
    });

    it('executes single atomic Lua EVAL via Upstash pipeline for concurrent first hits', async () => {
      const counts = new Map<string, { count: number; ttlMs: number }>();
      let pipelineCalls = 0;

      const mockRedisApp = express();
      mockRedisApp.use(express.json());
      mockRedisApp.post('/pipeline', (req: Request, res: Response) => {
        assert.equal(req.headers.authorization, 'Bearer test_secret_token');
        pipelineCalls += 1;
        const body = req.body as unknown[][];
        assert.equal(body.length, 1);
        assert.equal(body[0][0], 'EVAL');
        const key = String(body[0][3]);
        const windowMs = Number(body[0][4]);

        const existing = counts.get(key);
        const nextCount = (existing?.count ?? 0) + 1;
        const nextTtl = existing ? existing.ttlMs : windowMs;
        counts.set(key, { count: nextCount, ttlMs: nextTtl });
        res.json([{ result: [nextCount, nextTtl] }]);
      });

      const { server, baseUrl } = await startLocalServer(mockRedisApp);
      try {
        const store = createUpstashRedisStore(`${baseUrl}/`, 'test_secret_token');
        const [r1, r2] = await Promise.all([
          store.increment('rl:test:concurrent', 60_000),
          store.increment('rl:test:concurrent', 60_000),
        ]);

        assert.equal(pipelineCalls, 2);
        assert.deepEqual([r1.count, r2.count].sort((a, b) => a - b), [1, 2]);
        assert.ok(r1.resetAt > Date.now() + 30_000);
        assert.ok(r2.resetAt > Date.now() + 30_000);
      } finally {
        server.close();
      }
    });

    it('rejects malformed or non-2xx Upstash responses cleanly', async () => {
      let mode: '500' | 'malformed' = '500';
      const mockRedisApp = express();
      mockRedisApp.post('/pipeline', (_req: Request, res: Response) => {
        if (mode === '500') {
          res.status(500).send('server error');
          return;
        }
        res.status(200).json([{ result: 'invalid' }]);
      });

      const { server, baseUrl } = await startLocalServer(mockRedisApp);
      try {
        const store = createUpstashRedisStore(baseUrl, 'tok');
        await assert.rejects(() => store.increment('rl:err', 60_000), /Redis REST status 500/);

        mode = 'malformed';
        await assert.rejects(() => store.increment('rl:malformed', 60_000), /malformed EVAL tuple/);
      } finally {
        server.close();
      }
    });

    it('applies local_fallback, strict_local_fallback, and fail_closed policies truthfully', async () => {
      const failingStore = {
        async increment(): Promise<{ count: number; resetAt: number }> {
          throw new Error('Upstash connection timeout');
        },
      };

      const app = express();
      app.get(
        '/general',
        rateLimiter({ maxRequests: 4, windowMs: 60_000, store: failingStore, failurePolicy: 'local_fallback' }),
        (_req: Request, res: Response) => res.json({ ok: true })
      );
      app.get(
        '/sensitive-strict',
        rateLimiter({
          maxRequests: 4,
          windowMs: 60_000,
          keyPrefix: 'rl:sens',
          store: failingStore,
          routeClass: 'sensitive',
          failurePolicy: 'strict_local_fallback',
        }),
        (_req: Request, res: Response) => res.json({ ok: true })
      );
      app.get(
        '/sensitive-closed',
        rateLimiter({
          maxRequests: 4,
          windowMs: 60_000,
          keyPrefix: 'rl:closed',
          store: failingStore,
          routeClass: 'sensitive',
          failurePolicy: 'fail_closed',
        }),
        (_req: Request, res: Response) => res.json({ ok: true })
      );

      const { server, baseUrl } = await startLocalServer(app);
      try {
        // 1. General route uses local_fallback with full quota (4)
        const gen1 = await fetch(`${baseUrl}/general`);
        assert.equal(gen1.status, 200);
        assert.equal(gen1.headers.get('X-RateLimit-Store'), 'local_fallback');
        assert.equal(gen1.headers.get('X-RateLimit-Limit'), '4');

        // 2. Sensitive strict fallback halves quota to 2
        const s1 = await fetch(`${baseUrl}/sensitive-strict`);
        assert.equal(s1.status, 200);
        assert.equal(s1.headers.get('X-RateLimit-Store'), 'local_fallback_strict');
        assert.equal(s1.headers.get('X-RateLimit-Limit'), '2');

        const s2 = await fetch(`${baseUrl}/sensitive-strict`);
        assert.equal(s2.status, 200);
        const s3 = await fetch(`${baseUrl}/sensitive-strict`);
        assert.equal(s3.status, 429);

        // 3. Fail-closed returns 503 with RATE_LIMIT_STORE_UNAVAILABLE
        const closed = await fetch(`${baseUrl}/sensitive-closed`);
        assert.equal(closed.status, 503);
        assert.equal(closed.headers.get('X-RateLimit-Store'), 'unavailable');
        const closedBody = (await closed.json()) as { code?: string };
        assert.equal(closedBody.code, 'RATE_LIMIT_STORE_UNAVAILABLE');
      } finally {
        server.close();
      }

      assert.equal(rateLimitPresets.auth.failurePolicy, 'strict_local_fallback');
      assert.equal(rateLimitPresets.inviteAccept.failurePolicy, 'strict_local_fallback');
    });
  });

  describe('3. Request ID Propagation, Structured Timing & Zero-Secret Logging', () => {
    it('accepts valid bounded incoming request IDs and replaces invalid/oversized ones', () => {
      assert.equal(resolveOrGenerateRequestId('req_abc-1234.5678'), 'req_abc-1234.5678');

      const generatedFromEmpty = resolveOrGenerateRequestId('');
      assert.match(generatedFromEmpty, /^[0-9a-f-]{36}$/i);

      const generatedFromBadChars = resolveOrGenerateRequestId('bad id with spaces; DROP TABLE');
      assert.notEqual(generatedFromBadChars, 'bad id with spaces; DROP TABLE');
      assert.match(generatedFromBadChars, /^[0-9a-f-]{36}$/i);

      const generatedFromOversized = resolveOrGenerateRequestId('a'.repeat(200));
      assert.match(generatedFromOversized, /^[0-9a-f-]{36}$/i);
    });

    it('emits one allowlisted structured completion event without leaking query params, IDs, or tokens', async () => {
      const events: RequestCompletionLogEvent[] = [];
      const middleware = createRequestContextMiddleware({
        sink: (entry) => events.push(entry),
        environment: 'test',
      });

      const app = express();
      app.use(middleware);
      app.use(middleware);
      app.get('/api/users/:userId/tasks/:taskId', (_req: Request, res: Response) => {
        res.status(200).json({ ok: true });
      });
      app.get('/api/boom', () => {
        throw new Error('boom');
      });
      app.use(errorHandler);

      const { server, baseUrl } = await startLocalServer(app);
      try {
        const res = await fetch(
          `${baseUrl}/api/users/usr_secret12345/tasks/tsk_98765?token=supersecret&email=test@example.com`,
          {
            headers: {
              'x-request-id': 'req_valid_12345678',
              Authorization: 'Bearer eyJhbGciOiJSUzI1NiJ9.secret.sig',
              Cookie: 'session=secret_cookie_val',
            },
          }
        );
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('x-request-id'), 'req_valid_12345678');

        await new Promise((r) => setTimeout(r, 10));
        assert.equal(events.length, 1, 'must emit exactly one event even when mounted twice');

        const evt = events[0];
        assert.equal(evt.event, 'http.server.request.completed');
        assert.equal(evt.requestId, 'req_valid_12345678');
        assert.equal(evt.method, 'GET');
        assert.equal(evt.route, '/api/users/:userId/tasks/:taskId');
        assert.equal(evt.status, 200);
        assert.equal(evt.outcome, 'success');
        assert.ok(typeof evt.durationMs === 'number' && evt.durationMs >= 0);

        const serialized = JSON.stringify(evt);
        assert.equal(serialized.includes('supersecret'), false);
        assert.equal(serialized.includes('test@example.com'), false);
        assert.equal(serialized.includes('usr_secret12345'), false);
        assert.equal(serialized.includes('secret_cookie_val'), false);
        assert.equal(serialized.includes('eyJhbGci'), false);

        const errRes = await fetch(`${baseUrl}/api/boom`, {
          headers: { 'x-request-id': 'req_error_87654321' },
        });
        assert.equal(errRes.status, 500);
        assert.equal(errRes.headers.get('x-request-id'), 'req_error_87654321');
        const errBody = (await errRes.json()) as { requestId?: string };
        assert.equal(errBody.requestId, 'req_error_87654321');
      } finally {
        server.close();
      }
    });

    it('normalizes unmatched fallback paths to avoid leaking IDs or query strings', () => {
      const fakeReq = {
        originalUrl: '/api/tasks/tsk_123456/items/550e8400-e29b-41d4-a716-446655440000?secret=abc',
        url: '/api/tasks/tsk_123456/items/550e8400-e29b-41d4-a716-446655440000?secret=abc',
        path: '/api/tasks/tsk_123456/items/550e8400-e29b-41d4-a716-446655440000',
      } as unknown as Request;
      assert.equal(normalizeRouteLabel(fakeReq), '/api/tasks/:id/items/:id');
    });
  });

  describe('4. Canonical Health & Readiness Version Source', () => {
    it('derives health version from package.json with zero hardcoded 1.8.0 drift', () => {
      const pkg = JSON.parse(
        fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')
      ) as { version: string };
      assert.equal(getCanonicalAppVersion(), pkg.version);

      const health = buildHealthPayload({ platform: 'local' });
      assert.equal(health.version, pkg.version);
      assert.equal(health.status, 'healthy');
      assert.ok(['shared', 'not_configured', 'degraded', 'unavailable'].includes(String(health.rateLimitStore)));

      const readiness = buildReadinessPayload({ platform: 'local' });
      assert.equal(readiness.version, pkg.version);
      assert.ok(readiness.checks && typeof readiness.checks === 'object');
    });

    it('serves /health, /api/health, /ready and /api/ready on serverless app with x-request-id and no secrets', async () => {
      const { server, baseUrl } = await startLocalServer(serverlessApp);
      process.env.UPSTASH_REDIS_REST_URL = baseUrl;
      process.env.UPSTASH_REDIS_REST_TOKEN = 'super_secret_upstash_token_value';
      _resetRateLimitStoreForTests();

      try {
        const healthRes = await fetch(`${baseUrl}/api/health`);
        assert.equal(healthRes.status, 200);
        assert.ok(healthRes.headers.get('x-request-id'));
        const healthBody = (await healthRes.json()) as Record<string, unknown>;
        assert.equal(healthBody.version, getCanonicalAppVersion());
        assert.equal(healthBody.rateLimitStore, 'shared');
        assert.equal(JSON.stringify(healthBody).includes('super_secret_upstash_token_value'), false);

        const readyRes = await fetch(`${baseUrl}/api/ready`);
        assert.equal(readyRes.status, 200);
        assert.ok(readyRes.headers.get('x-request-id'));
        const readyBody = (await readyRes.json()) as {
          status: string;
          version: string;
          checks: { sharedRateLimitConfigured: boolean; rateLimitStore: string };
        };
        assert.equal(readyBody.status, 'ready');
        assert.equal(readyBody.version, getCanonicalAppVersion());
        assert.equal(readyBody.checks.sharedRateLimitConfigured, true);
        assert.equal(readyBody.checks.rateLimitStore, 'shared');
        assert.equal(JSON.stringify(readyBody).includes('super_secret_upstash_token_value'), false);
      } finally {
        server.close();
      }
    });
  });
});
